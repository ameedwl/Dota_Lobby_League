-- Run after 202612280001. No event is enrolled by this migration.
begin;
set local lock_timeout='5s';
create table private.discord_settings (
 singleton boolean primary key default true check(singleton),
 enabled boolean not null default false,
 synced timestamptz, cooldown timestamptz, last_wake timestamptz
);
insert into private.discord_settings default values;
-- No event FK: message references survive event deletion until Discord confirms cleanup.
create table private.discord_delivery (
 event uuid not null,
 kind text not null check(kind in ('event','ready','teams','test')),
 primary key(event,kind),
 message_id text unique check(message_id ~ '^[0-9]{17,20}$'),
 due timestamptz, lease uuid unique, expires timestamptz, operation text,
 attempts int not null default 0, failure text, stopped boolean not null default false,
 delivered boolean not null default false,
 check ((kind='test')=(event='00000000-0000-0000-0000-000000000000'))
);
alter table private.discord_settings enable row level security;
alter table private.discord_delivery enable row level security;
revoke all on private.discord_settings,private.discord_delivery from public,anon,authenticated,service_role;

create function private.discord_dirty() returns trigger
language plpgsql security definer set search_path='' as $$
declare target uuid;
begin
 if tg_table_name='worlds' then target:=old.id;
 elsif tg_op='DELETE' then target:=old.event;
 else target:=new.event;
 end if;
 -- Use the same event-first lock order as a creation receipt.
 perform 1 from private.discord_delivery where event=target order by kind for update;
 if tg_table_name='worlds' and tg_op='DELETE' then
  update private.discord_delivery set stopped=false,failure=null,attempts=0,due=now()
   where event=target and failure is distinct from 'uncertain' and lease is null;
 end if;
 -- Keep the first deadline during bursts. Never shorten a failure backoff.
 update private.discord_delivery set
  due=case when attempts>0 and lease is null then due else least(due,clock_timestamp()+interval '2 seconds') end
 where event=target and kind<>'test' and not stopped;
 return null;
end $$;
revoke all on function private.discord_dirty() from public,anon,authenticated;
create trigger discord_world after update or delete on private.worlds
 for each row execute function private.discord_dirty();
create trigger discord_entries after insert or update of state or delete on private.world_entries
 for each row execute function private.discord_dirty();

create function public.discord_control(p_action text default 'status',p_event uuid default null,
 p_kind text default null,p_version int default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare cfg private.discord_settings; e private.worlds;
begin
 if private.is_admin() is not true then raise exception 'Owner required' using errcode='42501'; end if;
 perform 1 from public.profiles where id=auth.uid() and role='admin' for share;
 if not found then raise exception 'Owner required' using errcode='42501'; end if;
 select * into cfg from private.discord_settings for update;
 if p_action in ('enable','disable') then
  update private.discord_settings set enabled=p_action='enable' returning * into cfg;
 elsif p_action is distinct from 'status' then
  if not cfg.enabled then raise exception 'Integration disabled'; end if;
  if p_action='announce' then
   select * into e from private.worlds where id=p_event for update;
   if not found or not e.visible or e.version is distinct from p_version or
    e.status in ('draft','cancelled','completed') then raise exception 'Refresh event'; end if;
   insert into private.discord_delivery(event,kind,due)
    select e.id,k,now() from unnest(array['event','ready','teams']) k
    on conflict do nothing;
  elsif p_action='send_confirmed_test' then
   insert into private.discord_delivery(event,kind,due)
    values('00000000-0000-0000-0000-000000000000','test',now()) on conflict do nothing;
   if not found then raise exception 'Test already pending'; end if;
  elsif p_action in ('retry','verified_absent') then
   update private.discord_delivery set stopped=false,attempts=0,failure=null,due=now(),
    message_id=case when failure='missing' then null else message_id end,
    delivered=case when failure='missing' then false else delivered end
   where event=p_event and kind=p_kind and stopped and lease is null
    and (failure='uncertain')=(p_action='verified_absent');
   if not found then raise exception 'Refresh delivery status'; end if;
  else raise exception 'Unknown command';
  end if;
 end if;
 return jsonb_build_object('enabled',cfg.enabled,'synced',cfg.synced,
  'overdue',exists(select from private.discord_delivery where not stopped and lease is null and due<now()-interval '2 minutes'),
  'jobs',coalesce((select jsonb_agg(jsonb_build_object('event',d.event,'kind',kind,
    'failure',failure,'stopped',stopped,'attempts',attempts,'name',coalesce(w.name,'Deleted event'),
    'pending',lease is not null or coalesce(due<=now()+interval '3 seconds',false),'posted',message_id is not null))
    from private.discord_delivery d left join private.worlds w on w.id=d.event
    where kind='event' or failure is not null or kind='test' or lease is not null or due<=now()+interval '3 seconds'),'[]'));
end $$;
revoke all on function public.discord_control(text,uuid,text,int) from public,anon,authenticated;
grant execute on function public.discord_control(text,uuid,text,int) to authenticated;

-- Serialize Discord requests, but never hold a database transaction across HTTP.
-- Clearing due at claim time lets concurrent changes set a fresh deadline.
create function public.discord_claim() returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 cfg private.discord_settings; d private.discord_delivery; e private.worlds;
 payload jsonb; op text; n int; waiting int; wake timestamptz; ticket uuid;
begin
 select * into cfg from private.discord_settings for update;
 if not cfg.enabled or cfg.cooldown>now() then return null; end if;
 update private.discord_settings set last_wake=null where last_wake is not null;
 if exists(select from private.discord_delivery where expires>now()) then return null; end if;
 -- An expired POST could already be visible. Never auto-replay it.
 update private.discord_delivery set lease=null,expires=null,
  stopped=operation='POST' or attempts>=4,
  failure=case when operation='POST' then 'uncertain' else 'timeout' end,
  attempts=attempts+1,due=now()
 where expires<=now();
 for d in select * from private.discord_delivery where not stopped and due<=now()
  order by due,event,kind for update skip locked loop
  payload:=null; wake:=null; op:=null;
  if d.kind='test' then op:='POST';
  else
   select * into e from private.worlds where id=d.event;
   if not found or not e.visible or e.status='draft' then
    if d.message_id is not null then op:='DELETE';
    else
     if e.id is null then delete from private.discord_delivery where event=d.event and kind=d.kind;
     else update private.discord_delivery set due=null where event=d.event and kind=d.kind; end if;
     continue;
    end if;
   else
    if d.kind<>'event' and not exists(select from private.discord_delivery
        where event=d.event and kind='event' and message_id is not null) then
     update private.discord_delivery set due=null where event=d.event and kind=d.kind;
     continue;
    end if;
    select count(*) filter(where state='joined'),count(*) filter(where state='waiting')
     into n,waiting from private.world_entries where event=d.event;
    if d.kind='event' and not e.confirmed and e.status in ('open','full','proposed','upcoming') then
     wake:=case when e.opens>now() then e.opens when e.closes>now() then e.closes end;
    end if;
    if d.message_id is null and (
      (d.kind='ready' and (d.delivered or n<>e.capacity or e.confirmed or e.status not in ('open','full','proposed','upcoming')))
      or (d.kind='teams' and (not e.confirmed or e.status in ('cancelled','postponed')))
      or (d.kind='event' and e.status='cancelled')) then
     update private.discord_delivery set due=null,attempts=0,failure=null where event=d.event and kind=d.kind;
     continue;
    end if;
    op:=case when d.message_id is null then 'POST' else 'PATCH' end;
    payload:=jsonb_build_object('name',e.name,'description',left(e.description,600),'rewards',left(e.rewards,350),
     'status',e.status,'theme',e.theme,'starts',e.starts,'best',e.best,'capacity',e.capacity,
     'count',n,'waiting',waiting,'confirmed',e.confirmed,'wins',e.wins,'winner',e.winner,
     'registration',case when e.confirmed or e.status in ('postponed','cancelled','playing','completed')
       or now()>=e.closes then 'Closed' when now()<e.opens then 'Upcoming'
       when n>=e.capacity then 'Waitlist open' else 'Open' end,
     'names',case when d.kind='teams' and e.confirmed and e.status<>'cancelled' then
       (select jsonb_agg(left(p.nickname,48) order by u.pos) from unnest(e.lineup)
        with ordinality u(pid,pos) join public.players p on p.id=u.pid) end);
   end if;
  end if;
  ticket:=gen_random_uuid();
  update private.discord_delivery set due=wake,lease=ticket,expires=now()+interval '90 seconds',operation=op
    where event=d.event and kind=d.kind;
  return jsonb_build_object('lease',ticket,'event',d.event,'kind',d.kind,'method',op,
    'message',d.message_id,'data',payload);
 end loop;
 return null;
end $$;

create function public.discord_finish(p_lease uuid,p_result text,p_message text default null,p_wait int default 0)
returns boolean language plpgsql security definer set search_path='' as $$
declare d private.discord_delivery; delay int;
begin
 perform 1 from private.discord_settings for update;
 select * into d from private.discord_delivery where lease=p_lease for update;
 if not found then return false; end if;
 if p_wait>0 then
  update private.discord_settings set cooldown=greatest(cooldown,now()+make_interval(secs=>p_wait));
 end if;
 if p_result='ok' then
  if d.operation='POST' and p_message is null then raise exception 'Missing receipt'; end if;
  update private.discord_settings set synced=now();
  if d.kind='test' or (d.operation='DELETE' and not exists(select from private.worlds where id=d.event)) then
   delete from private.discord_delivery where lease=p_lease;
  else
   update private.discord_delivery set lease=null,expires=null,attempts=0,failure=null,delivered=true,
    message_id=case when d.operation='DELETE' then null else coalesce(d.message_id,p_message) end
   where lease=p_lease;
   if d.kind='event' and d.operation='POST' then
    update private.discord_delivery set due=now() where event=d.event and kind<>'event' and not stopped;
   end if;
  end if;
 else
  delay:=greatest(p_wait,5*(1<<least(5,d.attempts)));
  update private.discord_delivery set attempts=attempts+1,failure=p_result,lease=null,expires=null,
   stopped=p_result not in ('limit','temporary','timeout') or attempts>=4,
   due=now()+make_interval(secs=>delay) where lease=p_lease;
 end if;
 return true;
end $$;
revoke all on function public.discord_claim(),public.discord_finish(uuid,text,text,int) from public,anon,authenticated;
grant execute on function public.discord_claim(),public.discord_finish(uuid,text,text,int) to service_role;
notify pgrst,'reload schema';
commit;
