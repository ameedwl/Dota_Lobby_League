-- Repair PR #7 in place. No changes to data, function grants, Vault or cron jobs.
begin;
set local lock_timeout='5s';

-- Do not accidentally create a new privileged RPC with default grants.
do $check$
begin
 if to_regprocedure('public.discord_control(text,uuid,text,integer)') is null
    or to_regprocedure('public.discord_finish(uuid,text,text,integer)') is null then
  raise exception 'Apply the Discord outbox migration first.';
 end if;
end $check$;

create or replace function public.discord_control(p_action text default 'status',p_event uuid default null,
 p_kind text default null,p_version int default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare cfg private.discord_settings; e private.worlds;
begin
 if private.is_admin() is not true then raise exception 'Owner required' using errcode='42501'; end if;
 perform 1 from public.profiles where id=auth.uid() and role='admin' for share;
 if not found then raise exception 'Owner required' using errcode='42501'; end if;
 select * into cfg from private.discord_settings for update;
 if p_action in ('enable','disable') then
  update private.discord_settings set enabled=p_action='enable' where singleton = true returning * into cfg;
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

create or replace function public.discord_finish(p_lease uuid,p_result text,p_message text default null,p_wait int default 0)
returns boolean language plpgsql security definer set search_path='' as $$
declare d private.discord_delivery; delay int;
begin
 perform 1 from private.discord_settings for update;
 select * into d from private.discord_delivery where lease=p_lease for update;
 if not found then return false; end if;
 if p_wait>0 then
  update private.discord_settings set cooldown=greatest(cooldown,now()+make_interval(secs=>p_wait)) where singleton = true;
 end if;
 if p_result='ok' then
  if d.operation='POST' and p_message is null then raise exception 'Missing receipt'; end if;
  update private.discord_settings set synced=now() where singleton = true;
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

-- New installations may not have run discord-scheduler.sql yet.
-- Only replace the existing function here. The setup script handles first install.
do $scheduler$
begin
 if to_regprocedure('private.wake_discord()') is not null then
create or replace function private.wake_discord() returns void
language plpgsql set search_path='' as $$
declare token text;
begin
 if not exists(select from private.discord_settings where enabled and
   (cooldown is null or cooldown<=now()) and (last_wake is null or last_wake<now()-interval '2 minutes')) or
   exists(select from private.discord_delivery where expires>now()) or
   not exists(select from private.discord_delivery where not stopped and (due<=now() or expires<=now()))
 then return; end if;
 select decrypted_secret into strict token from vault.decrypted_secrets where name='lobby_discord_worker';
 perform net.http_post(
  url:='https://dota-lobby-league.vercel.app/api/discord/worker',
  headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||token),
  body:='{}'::jsonb, timeout_milliseconds:=30000);
 update private.discord_settings set last_wake=now() where singleton = true;
end $$;
 end if;
end $scheduler$;
commit;
