-- Run after 202612190002. All writes use the caller's verified Supabase JWT.
begin;
set local lock_timeout='5s';
-- Fail before touching league objects if this is the wrong baseline.
do $$ begin
 if to_regprocedure('public.set_match_manager(uuid,boolean)') is null or
    to_regprocedure('public.save_match(jsonb,boolean,timestamptz)') is null or
    to_regprocedure('public.import_replay(uuid,jsonb,jsonb,boolean,timestamptz,boolean,boolean,uuid,uuid,text)') is null or
    to_regprocedure('public.league_before_worlds()') is not null or
    not exists(select from pg_trigger where tgrelid='public.matches'::regclass and tgname='new_match_rewards'
               and tgdeferrable and tginitdeferred and tgenabled in ('O','A')) then
   raise exception 'Unexpected league baseline. Stop and review preflight.';
 end if;
end $$;
create table private.discord_links (
 player uuid primary key references public.players on delete restrict,
 discord text unique not null check(discord ~ '^[1-9][0-9]{16,19}$')
);
create table private.discord_requests (
 discord text primary key, player uuid not null references public.players on delete cascade,
 requested timestamptz not null default now()
);
create table private.worlds (
 id uuid primary key default gen_random_uuid(),
 name text not null check(length(trim(name)) between 1 and 90),
 theme text not null check(theme in ('veil','classic')),
 description text not null, rules text not null, rewards text not null, eligibility text not null,
 minimum integer not null check(minimum between 0 and 10000),
 starts timestamptz not null, opens timestamptz not null, closes timestamptz not null,
 check(isfinite(opens) and isfinite(starts) and opens<closes and closes<=starts),
 visible boolean not null, ranked boolean not null,
 capacity integer not null check(capacity between 10 and 50),
 best integer not null check(best between 1 and 99 and best%2=1),
 status text not null default 'draft' check(status in
 ('draft','upcoming','open','full','proposed','confirmed','playing','completed','postponed','cancelled')),
 version int not null default 1, revision int not null default 0,
 lineup uuid[], locks jsonb not null default '{}', ratings jsonb not null default '{}',
 manual boolean not null default false, review boolean not null default false,
 confirmed boolean not null default false, wins int[] not null default '{0,0}',
 winner text check(winner in ('radiant','dire')), completed_at timestamptz
);
create table private.world_entries (
 event uuid references private.worlds, player uuid references public.players,
 state text not null check(state in ('joined','waiting','left')),
 pref int check(pref between 1 and 5), alt int check(alt between 1 and 5),
 check(pref is distinct from alt or pref is null),
 joined timestamptz not null default clock_timestamp(), changed timestamptz not null default clock_timestamp(),
 primary key(event,player)
);
create index world_player_history on private.world_entries(player,event);
create table private.world_log (
 id bigint generated always as identity primary key, event uuid references private.worlds,
 at timestamptz not null default clock_timestamp(), actor uuid default auth.uid(),
 action text not null, details jsonb not null default '{}'
);
create index world_timeline on private.world_log(event,id desc);
create table private.world_games (
 match_id uuid primary key references public.matches on delete restrict,
 event uuid not null references private.worlds, slot int not null check(slot>0),
 swapped boolean not null, review boolean not null, approved_roster jsonb,
 unique(event,slot)
);
create table private.world_honors (
 event uuid references private.worlds,player uuid references public.players,
 title text not null, awarded timestamptz default now(), primary key(event,player)
);
-- Only a match ID is public. No references to private events or identities.
create table public.exhibitions(match_id uuid primary key references public.matches on delete cascade);
alter table public.exhibitions enable row level security;
revoke all on public.exhibitions from public,anon,authenticated;
grant select on public.exhibitions to anon,authenticated;
create policy exhibition_ids on public.exhibitions for select using(true);
do $$ declare n text; begin
 foreach n in array array['discord_links','discord_requests','worlds','world_entries','world_log','world_games','world_honors'] loop
  execute format('alter table private.%I enable row level security',n);
  execute format('revoke all on private.%I from public,anon,authenticated',n);
 end loop;
end $$;

-- Supabase may link an OAuth identity to an existing email. Staff sessions
-- must still have used the existing password method. Never inspect user_metadata.
create function private.world_method(method text) returns boolean language sql stable set search_path='' as $$
 select coalesce(jsonb_typeof(amr)='array' and amr @> jsonb_build_array(jsonb_build_object('method',method)),false)
 from (select nullif(current_setting('request.jwt.claims',true),'')::jsonb->'amr' amr) c
$$;
create or replace function private.is_admin() returns boolean language sql stable security definer set search_path='' as $$
 select private.world_method('password') and not private.world_method('oauth') and
 exists(select from public.profiles where id=auth.uid() and role='admin')
$$;
create or replace function private.can_manage_matches() returns boolean language sql stable security definer set search_path='' as $$
 select private.world_method('password') and not private.world_method('oauth') and
 exists(select from public.profiles where id=auth.uid() and role in ('admin','match_manager'))
$$;
create function private.world_discord() returns text language sql stable security definer set search_path='' as $$
 select case when count(*)=1 and min(provider)='discord' and private.world_method('oauth')
 and not private.world_method('password')
 and exists(select from public.profiles where id=auth.uid() and role='viewer')
 then min(provider_id) end from auth.identities where user_id=auth.uid() and provider<>'email'
$$;
create policy staff_password_only on public.profiles as restrictive for select to authenticated
 using(role='viewer' or (select private.can_manage_matches()));

-- An Owner may still revoke any manager. Keep staff provisioning separate
-- from the Discord account list, including when an account has both providers.
create function private.world_staff_assignment() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.role in ('admin','match_manager') and new.role is distinct from old.role
    and exists(select from auth.identities where user_id=new.id and provider='discord') then
  raise exception 'Use a dedicated password account for staff.' using errcode='42501';
 end if;
 return new;
end $$;
revoke all on function private.world_staff_assignment() from public,anon,authenticated;
create trigger world_staff_assignment before update of role on public.profiles
 for each row execute function private.world_staff_assignment();

-- Dormant until an operator selects this Custom Access Token hook in Auth.
-- Refuse OAuth issuance for a same-email staff identity, before it can use
-- account-management endpoints. The DB gates independently check every call.
create function public.world_staff_auth_guard(event jsonb) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if exists(select from public.profiles where id=(event->>'user_id')::uuid and role in ('admin','match_manager'))
 and (event->>'authentication_method'='oauth' or
      coalesce(event#>'{claims,amr}','[]'::jsonb) @> '[{"method":"oauth"}]'::jsonb) then
  return jsonb_build_object('error',jsonb_build_object('http_code',403,'message','Use a separate player account.'));
 end if;
 return jsonb_build_object('claims',event->'claims');
end $$;
revoke all on function public.world_staff_auth_guard(jsonb) from public,anon,authenticated;
grant execute on function public.world_staff_auth_guard(jsonb) to supabase_auth_admin;
-- Exhibition matches must be designated in their original save transaction.
-- Patch only the three audited predicates. Abort on unexpected upstream changes.
do $$ declare src text; changed text; r record;
begin
 for r in select * from (values
 ('public.reward_streaks()', 'where s.baseline_match_snapshot is not null',
 'where not exists(select from public.exhibitions x where x.match_id=m.id) and s.baseline_match_snapshot is not null'),
 ('private.process_new_match_rewards()', 'if not exists(select 1 from public.matches where id=new.id)',
 'if exists(select from public.exhibitions where match_id=new.id) or not exists(select 1 from public.matches where id=new.id)'),
 ('private.refresh_universe(uuid)','where p.player_id=pid and p.hero_id is not null',
 'where not exists(select from public.exhibitions x where x.match_id=p.match_id) and p.player_id=pid and p.hero_id is not null')
 ) as changes(fn,needle,replacement) loop
  src:=pg_get_functiondef(r.fn::regprocedure);
  if array_length(string_to_array(src,r.needle),1) is distinct from 2 or position('public.exhibitions' in src)>0 then
   raise exception 'Review upstream function % before migrating',r.fn;
  end if;
  changed:=replace(src,r.needle,r.replacement);
  execute changed;
 end loop;
end $$;
alter function public.league_snapshot() rename to league_before_worlds;
create function public.league_snapshot() returns jsonb language sql stable security invoker set search_path='' as $$
 select public.league_before_worlds() || jsonb_build_object('exhibitions',coalesce((select jsonb_agg(match_id) from public.exhibitions),'[]'))
$$;
revoke all on function public.league_snapshot() from public;
grant execute on function public.league_snapshot() to anon,authenticated;

-- Standardize observed metrics against the entire community in the same role.
-- Missing fields do not enter a mean. Shrink each family independently.
create function private.world_ratings(eid uuid) returns jsonb language sql stable set search_path='' as $$
with games as materialized (
 select p.player_id pid,p.confirmed_position pos,p.hero_id hero,
 (p.team=m.winner_team)::int won,(m.mvp_player_id=p.player_id)::int mvp,
 (m.runner_up_mvp_player_id=p.player_id)::int runner,
 row_number() over(partition by p.player_id order by m.played_at desc,m.id) recency,
 nullif(m.duration_minutes,0)::float mins,p.details d,p.assists,p.deaths,
 (p.kills+p.assists)::float/nullif(case p.team when 'radiant' then m.radiant_score else m.dire_score end,0) kp,
 m.id mid
 from public.match_players p join public.matches m on m.id=p.match_id
 where not exists(select from public.exhibitions x where x.match_id=m.id)
), metrics as (
 select pid,mid,pos,k,v,avg(v) over w baseline,stddev_pop(v) over w spread from games
 cross join lateral (values
 ('gpm',(d->>'gpm')::float,pos in (1,2,3)),('xpm',(d->>'xpm')::float,pos=2),
 ('net',(d->>'netWorth')::float/mins,pos=1),('damage',(d->>'heroDamage')::float/mins,pos<=3),
 ('buildings',(d->>'towerDamage')::float/mins,pos=1),
 ('mitigation',(d->>'heroDamageReductionPercent')::float,pos=3),
 ('assists',assists/mins,pos>=4),('kp',kp,true),('survival',-deaths/mins,true),
 ('heal',(d->>'heroHealing')::float/mins,pos>=4),('obs',(d->>'observerWardsPlaced')::float/mins,pos>=4),
 ('sentries',(d->>'sentryWardsPlaced')::float/mins,pos>=4),
 ('deward',coalesce((d->>'wardsDestroyed')::float,(d->>'observerWardsDestroyed')::float+(d->>'sentryWardsDestroyed')::float)/mins,pos>=4),
 ('stacks',(d->>'campsStacked')::float/mins,pos>=4),('spend',(d->>'goldSpentOnSupport')::float/mins,pos=5)
 ) t(k,v,used) where used and pos is not null and v is not null
 window w as (partition by pos,k)
), detail as (
 select pid,pos,mid,avg(greatest(-2,least(2,(v-baseline)/spread))) z from metrics
 where spread>0 group by pid,pos,mid
), career as (
 select pid,count(*) n, sum(won-.5)/(count(*)+12) wr,
 sum(won-.5) filter(where recency<=8)/(least(count(*),8)+12) recent,
 (sum(coalesce(mvp,0))+.55*sum(coalesce(runner,0)))/(count(*)+12) awards,
 least(count(distinct hero),10)::float/10*count(hero)/(count(hero)+12) pool
 from games group by pid
), roles as (
 select g.pid,g.pos,count(*) n,sum(won-.5)/(count(*)+8) wr,
 sum(z)/(count(z)+8) perf from games g left join detail using(pid,pos,mid) group by g.pid,g.pos
), scores as (
 select e.player,i,jsonb_build_object('n',coalesce(r.n,0),'games',coalesce(c.n,0),
 'strength',round((50+24*coalesce(c.wr,0)+12*coalesce(c.recent,0)+14*coalesce(c.awards,0)
 +6*coalesce(c.pool,0)+22*coalesce(r.wr,0)+9*coalesce(r.perf,0))::numeric,2),
 'fit',round(50+24*coalesce(r.n,0)::numeric/(coalesce(r.n,0)+5)
 +case when e.pref=i then 23 when e.alt=i then 12 when e.pref is null then 5 else -12 end,1)) val
 from private.world_entries e cross join generate_series(1,5) i
 left join career c on c.pid=e.player left join roles r on r.pid=e.player and r.pos=i
 where e.event=eid and e.state='joined'
) select jsonb_object_agg(player,items) from
 (select player,jsonb_agg(val order by i) items from scores group by player) x
$$;
-- Enumerate 5-slot permutations on both sides. Keep three strong fits per
-- subset and pair them with complementary subsets (all 126 partitions).
create function private.world_solve(scores jsonb,locks jsonb,seed text) returns uuid[]
language sql stable set search_path='' as $$
with recursive players as materialized (
 select k::uuid pid,1<<(row_number() over(order by k)::int-1) bitval,
 (locks->k->>'team')::int team,(locks->k->>'pos')::int pos,v
 from jsonb_each(scores) as x(k,v)
), choices as materialized (
 select pid,bitval,i,(v->i->>'strength')::float power,(v->i->>'fit')::float fit
 from players cross join generate_series(0,4) i where pos is null or pos=i+1
), required as (
 select coalesce(sum(bitval) filter(where team=0),0)::int rad,
 coalesce(sum(bitval) filter(where team=1),0)::int dire from players
), paths(mask,ids,points,powers,fit,i) as (
 select 0,array[]::uuid[],0::float,array[]::float[],0::float,0
 union all
 select p.mask|c.bitval,array_append(p.ids,c.pid),p.points+c.power,array_append(p.powers,c.power),p.fit+c.fit,p.i+1
 from paths p join choices c on c.i=p.i where p.i<5 and (p.mask&c.bitval)=0
), shortlist as materialized (
 select * from (
  select *,row_number() over(partition by mask order by fit desc,md5(seed||ids::text)) rn from paths where i=5
 ) ranked where rn<=3
), last_teams as (
 select sum(p.bitval)::int mask from players p join public.match_players mp on mp.player_id=p.pid
 where mp.match_id in (select id from public.matches order by played_at desc,id limit 12)
 group by mp.match_id,mp.team having count(*)=5
), pairs as (
 select a.ids||d.ids ids,
 abs(a.points-d.points)*1.5+
 .46*(abs(a.powers[1]-d.powers[1])+abs(a.powers[2]-d.powers[2])+abs(a.powers[3]-d.powers[3])+
 abs(a.powers[4]-d.powers[4])+abs(a.powers[5]-d.powers[5]))-
 .78*(a.fit+d.fit)+case when a.mask in (select mask from last_teams) or d.mask in (select mask from last_teams) then 3 else 0 end cost
 from shortlist a join shortlist d on a.mask=1023-d.mask cross join required r
 where (a.mask&r.rad)=r.rad and (d.mask&r.dire)=r.dire
) select ids from pairs order by round(cost/1.5),md5(seed||ids::text) limit 1
$$;

create function private.world_log_line(e private.worlds,kind text) returns void language sql set search_path='' as $$
 insert into private.world_log(event,action,details) values(e.id,kind,
 jsonb_build_object('revision',e.revision,'lineup',e.lineup,'locks',e.locks,'version',e.version))
$$;
create function private.world_check_line(e private.worlds) returns void language plpgsql set search_path='' as $$
begin
 if coalesce(cardinality(e.lineup),0)<>10 or (select count(*) from private.world_entries
 where event=e.id and state='joined' and player=any(e.lineup))<>10 then
  raise exception 'Choose ten distinct registered players.'; end if;
 if exists(select from jsonb_each(e.locks) x where not x.key::uuid=any(e.lineup)
 or jsonb_typeof(x.value)<>'object'
 or coalesce((x.value->>'team')::int,(array_position(e.lineup,x.key::uuid)-1)/5)<>(array_position(e.lineup,x.key::uuid)-1)/5
 or coalesce((x.value->>'pos')::int,(array_position(e.lineup,x.key::uuid)-1)%5+1)<>(array_position(e.lineup,x.key::uuid)-1)%5+1) then
 raise exception 'An assignment conflicts with its lock.'; end if;
end $$;

create function private.world_roster(mid uuid) returns jsonb language sql stable set search_path='' as $$
 select jsonb_object_agg(player_id,team) from public.match_players where match_id=mid
$$;
create function private.world_recount(eid uuid) returns void language plpgsql set search_path='' as $$
declare e private.worlds; g record; score int[]:='{0,0}'; side int; champ text; roster jsonb; mismatch boolean; pending boolean:=false;
begin
 select * into e from private.worlds where id=eid for update;
 if not found then return; end if;
 for g in select w.*,m.winner_team from private.world_games w join public.matches m on m.id=w.match_id
 where w.event=eid order by w.slot loop
  roster:=private.world_roster(g.match_id);
  select exists(select from unnest(e.lineup) with ordinality t(pid,n)
    where roster->>t.pid::text is distinct from case when (t.n<=5)<>g.swapped then 'radiant' else 'dire' end)
   and roster is distinct from g.approved_roster into mismatch;
  if mismatch is distinct from g.review then update private.world_games set review=mismatch where match_id=g.match_id; end if;
  if mismatch then pending:=true; end if;
  if pending or champ is not null then continue; end if;
  side:=case when (g.winner_team='radiant')<>g.swapped then 1 else 2 end;
  score[side]:=score[side]+1;
  if score[side]>e.best/2 then champ:=case when side=1 then 'radiant' else 'dire' end; end if;
 end loop;
 if score=e.wins and e.winner is not distinct from champ and pending=e.review and champ is null then return; end if;
 update private.worlds set wins=score, winner=champ, review=pending, version=version+1,
 status=case when champ is not null then 'completed' else 'playing' end,
 completed_at=case when champ is not null then coalesce(completed_at,now()) end
 where id=eid;
 delete from private.world_honors where event=eid;
 if champ is not null then
  insert into private.world_honors(event,player,title) select eid,pid,
  case when (t.n<=5)=(champ='radiant') then 'Champion' else 'Participant' end
  from unnest(e.lineup) with ordinality t(pid,n);
  insert into private.world_honors(event,player,title)
  select distinct eid,mp.player_id,'Participant' from private.world_games wg join public.match_players mp on mp.match_id=wg.match_id
  where wg.event=eid and not wg.review on conflict do nothing;
 end if;
 insert into private.world_log(event,action,details) values(eid,case when champ is not null then 'completed'
 when pending then 'substitution review' else 'score changed' end,jsonb_build_object('wins',score,'winner',champ,'previous',e.winner));
end $$;
create function private.world_edited() returns trigger language plpgsql security definer set search_path='' as $$
declare eid uuid;
begin
 select event into eid from private.world_games where match_id=new.id;
 if found then perform private.world_recount(eid); end if;
 return null;
end $$;
create constraint trigger world_edited after update on public.matches deferrable initially deferred
 for each row execute function private.world_edited();

-- One serialized entry point for website writes. Owner drafts carry a version.
create function public.world_action(p_action text,p_event uuid,p_data jsonb default '{}') returns uuid
language plpgsql security definer set search_path='' as $$
declare
 owner_ok boolean:=private.is_admin(); manager_ok boolean:=private.can_manage_matches();
 discord_id text:=private.world_discord(); pid uuid; prev text; val text;
 e private.worlds; prior private.world_entries; n int; old_status text; chosen uuid[];
 mid uuid; side boolean; slot_no int; roster jsonb; payload jsonb; st text; v_now timestamptz;
begin
 if auth.uid() is null or p_action is null or p_data is null or jsonb_typeof(p_data)<>'object' then
  raise exception 'Sign in required.' using errcode='42501'; end if;
 if p_action in ('link','reject','request') then
  if p_action='request' then
   if discord_id is null or exists(select from private.discord_links where discord=discord_id) then raise exception 'An unlinked Discord session is required.' using errcode='42501'; end if;
   insert into private.discord_requests values(discord_id,(p_data->>'player')::uuid,now())
   on conflict(discord) do update set player=excluded.player,requested=excluded.requested;
   return null;
  end if;
  if not owner_ok then raise exception 'Owner required.' using errcode='42501'; end if;
  val:=nullif(trim(p_data->>'discord'),'');
  pid:=(p_data->>'player')::uuid;
  if p_action='link' then
   perform 1 from public.players where id=pid for update;
   if not found then raise exception 'Choose an existing player.'; end if;
   select discord into prev from private.discord_links where player=pid;
   if prev is distinct from nullif(p_data->>'previous','') then raise exception 'Link changed. Reload before replacing it.'; end if;
   delete from private.discord_links where player=pid;
   if val is not null then insert into private.discord_links values(pid,val); end if;
  end if;
  delete from private.discord_requests where discord=val;
  insert into private.world_log(action,details) values(p_action,jsonb_build_object('player',pid,'old',prev,'new',val));
  return null;
 end if;
 if p_action='create' and owner_ok then
  insert into private.worlds(name,description,theme,starts,opens,closes,capacity,best,rules,rewards,eligibility,minimum,visible,ranked)
  values(p_data->>'name',p_data->>'description',p_data->>'theme',(p_data->>'starts')::timestamptz,
   (p_data->>'opens')::timestamptz,(p_data->>'closes')::timestamptz,(p_data->>'capacity')::int,(p_data->>'best')::int,
   p_data->>'rules',p_data->>'rewards',p_data->>'eligibility',(p_data->>'minimum')::int,(p_data->>'visible')::boolean,
   (p_data->>'ranked')::boolean) returning id into p_event;
  insert into private.world_log(event,action) values(p_event,p_action);
  return p_event;
 end if;
 -- Match edits take this lock first too. Keep the same lock order for deferred recounts.
 if manager_ok and p_action in ('attach','record','approve','detach','side') then perform pg_advisory_xact_lock(61004,1); end if;
 select * into e from private.worlds where id=p_event for update;
 if not found or (not owner_ok and (not e.visible or e.status='draft')) then raise exception 'Event unavailable.' using errcode='42501'; end if;
 v_now:=clock_timestamp(); old_status:=e.status;
 if p_action in ('join','change','leave','add','remove','promote') then
  if e.status not in ('upcoming','open','full','proposed') or e.confirmed then raise exception 'Registration is locked.'; end if;
  if p_action in ('add','remove','promote') then
   if not owner_ok then raise exception 'Owner required.' using errcode='42501'; end if;
   pid:=(p_data->>'player')::uuid;
  else
   select player into pid from private.discord_links where discord=discord_id for share;
   if pid is null then raise exception 'Ask the Owner to link your Discord account.' using errcode='42501'; end if;
   if (v_now<e.opens or v_now>=e.closes) and p_action<>'leave' then raise exception 'Registration window is closed.'; end if;
  end if;
  select * into prior from private.world_entries where event=e.id and player=pid;
  select count(*) into n from private.world_entries where event=e.id and state='joined';
  if p_action in ('leave','remove','change','promote') and coalesce(prior.state,'left')='left' then raise exception 'Registration not found.'; end if;
  if p_action in ('leave','remove') then
   st:='left';
   update private.world_entries set state=st,changed=v_now where event=e.id and player=pid;
  elsif p_action='promote' then
   if prior.state<>'waiting' or n>=e.capacity then raise exception 'No available slot.'; end if;
   st:='joined';
   update private.world_entries set state=st,changed=v_now where event=e.id and player=pid;
  else
   if p_action<>'change' and prior.state in ('joined','waiting') then raise exception 'Already registered.'; end if;
   if (select count(*) from public.match_players mp where mp.player_id=pid and not exists(select from public.exhibitions x where x.match_id=mp.match_id))<e.minimum then raise exception 'Minimum league games not reached.'; end if;
   st:=case when p_action='change' then prior.state when n>=e.capacity then 'waiting' else 'joined' end;
   insert into private.world_entries(event,player,state,pref,alt,joined,changed)
   values(e.id,pid,st,(p_data->>'pref')::int,(p_data->>'alt')::int,case when p_action='change' then prior.joined else v_now end,v_now)
   on conflict(event,player) do update set state=excluded.state,pref=excluded.pref,alt=excluded.alt,joined=excluded.joined,changed=v_now;
  end if;
  insert into private.world_log(event,action,details) values(e.id,p_action,jsonb_build_object('player',pid,'state',st));
  if st='joined' or prior.state='joined' then
   select count(*) into n from private.world_entries where event=e.id and state='joined';
   e.revision:=e.revision+1;
   e.review:=e.lineup is not null;
   e.status:=case when n=e.capacity then 'full' when e.status='upcoming' then 'upcoming' else 'open' end;
   if n>=10 then e.ratings:=private.world_ratings(e.id); end if;
   if n=10 and not e.manual then
    e.lineup:=private.world_solve(e.ratings,'{}',e.id::text);
    perform private.world_check_line(e);
    e.status:='proposed';
    perform private.world_log_line(e,'teams proposed');
   elsif n>10 and e.lineup is not null then
    e.status:='proposed';
   elsif not e.manual then e.lineup:=null;
   end if;
   update private.worlds set status=e.status,version=version+1,revision=e.revision,review=e.review,lineup=e.lineup,ratings=e.ratings where id=e.id;
  end if;
  return e.id;
 end if;
 if p_action in ('attach','record','approve','detach','side') then
  if not manager_ok or (not owner_ok and p_action not in ('attach','record')) then raise exception 'Insufficient match access.' using errcode='42501'; end if;
  if not e.confirmed or e.status not in ('confirmed','playing','completed') then raise exception 'Confirm teams before linking games.'; end if;
  if e.status='completed' and (not owner_ok or p_action in ('record','attach')) then raise exception 'Series complete.'; end if;
  mid:=(p_data->>'match')::uuid;
  if p_action in ('record','attach') then
   if e.review then raise exception 'Review substitutions first.'; end if;
   if p_action='record' then
    payload:=p_data->'payload';
    if p_data->>'source'='replay' then
     mid:=public.import_replay((payload->>'p_id')::uuid,payload->'p_replay',payload->'p_mappings',true,null,
      (payload->>'p_confirm')::boolean,(payload->>'p_confirm_date')::boolean,(payload->>'p_mvp')::uuid,(payload->>'p_runner')::uuid,payload->>'p_notes');
    else mid:=public.save_match(payload,true,null); end if;
    if not e.ranked then insert into public.exhibitions values(mid); end if;
   end if;
   perform 1 from public.matches where id=mid for update;
   if not found or e.ranked=exists(select from public.exhibitions where match_id=mid) then raise exception 'Match standings mode differs. Create exhibition games from the event.'; end if;
   select coalesce(max(slot),0)+1 into slot_no from private.world_games where event=e.id;
   roster:=private.world_roster(mid);
   side:=coalesce((p_data->>'swapped')::boolean,false);
   -- A complete inverted roster proves a side switch even if the form missed it.
   if not exists(select from unnest(e.lineup) with ordinality t(pid,n) where roster->>t.pid::text is distinct from
   case when (t.n<=5)=side then 'radiant' else 'dire' end) then side:=not side; end if;
   insert into private.world_games(match_id,event,slot,swapped,review) values(mid,e.id,slot_no,side,false);
  else
   perform 1 from private.world_games where event=e.id and match_id=mid for update;
   if not found then raise exception 'Game not linked.'; end if;
   if p_action='detach' then delete from private.world_games where match_id=mid;
   elsif p_action='approve' then
    perform 1 from public.matches where id=mid for update;
    update private.world_games set approved_roster=private.world_roster(mid) where match_id=mid;
   else update private.world_games set swapped=not swapped,approved_roster=null where match_id=mid;
   end if;
  end if;
  perform private.world_recount(e.id);
  insert into private.world_log(event,action,details) values(e.id,p_action,jsonb_build_object('match',mid));
  return mid;
 end if;
 if not owner_ok then raise exception 'Owner required.' using errcode='42501'; end if;
 if (p_data->>'version')::int is distinct from e.version then raise exception 'Event changed. Reload before applying this edit.'; end if;
 if e.status in ('completed','cancelled') then raise exception 'This event is archived.'; end if;
 if p_action='configure' then
  if e.confirmed and (e.best<>(p_data->>'best')::int or e.ranked<>(p_data->>'ranked')::boolean) then raise exception 'Format and scoring are locked.'; end if;
  if (p_data->>'capacity')::int<(select count(*) from private.world_entries where event=e.id and state='joined') then raise exception 'Remove extra registrations first.'; end if;
  if (p_data->>'minimum')::int<>e.minimum and exists(select from private.world_entries where event=e.id and state<>'left') then raise exception 'Eligibility locked after registration.'; end if;
  update private.worlds set name=p_data->>'name',theme=p_data->>'theme',description=p_data->>'description',
   starts=(p_data->>'starts')::timestamptz,opens=(p_data->>'opens')::timestamptz,closes=(p_data->>'closes')::timestamptz,
   capacity=(p_data->>'capacity')::int,best=(p_data->>'best')::int,minimum=(p_data->>'minimum')::int,
   visible=(p_data->>'visible')::boolean,ranked=(p_data->>'ranked')::boolean,rules=p_data->>'rules',
   rewards=p_data->>'rewards',eligibility=p_data->>'eligibility',version=version+1 where id=e.id;
 elsif p_action='status' then
  st:=p_data->>'status';
  if st in ('upcoming','open') and not e.confirmed then
   if st='open' and (v_now<e.opens or v_now>=e.closes) then raise exception 'Update the registration window first.'; end if;
   if e.lineup is not null then st:='proposed'; end if;
  elsif st='playing' and e.confirmed then null;
  elsif st in ('postponed','cancelled') and not exists(select from private.world_games where event=e.id) then null;
  else raise exception 'Invalid transition.'; end if;
  update private.worlds set status=st,version=version+1 where id=e.id;
 elsif p_action='reopen' then
  if not e.confirmed or exists(select from private.world_games where event=e.id) then raise exception 'Resolve linked games before reopening.'; end if;
  update private.worlds set status='proposed',confirmed=false,review=true,version=version+1 where id=e.id;
 elsif p_action in ('generate','save','confirm') then
  if e.confirmed or e.status not in ('open','upcoming','proposed','full') then raise exception 'Lineup locked.'; end if;
  select array_agg(t::uuid order by i) into chosen from jsonb_array_elements_text(p_data->'lineup') with ordinality x(t,i);
  e.lineup:=chosen;
  e.locks:=coalesce(p_data->'locks','{}');
  perform private.world_check_line(e);
  if p_action='generate' then
   e.ratings:=private.world_ratings(e.id);
   select private.world_solve(jsonb_object_agg(k,v),e.locks,coalesce(p_data->>'seed',e.id::text)) into e.lineup
   from jsonb_each(e.ratings) x(k,v) where k::uuid=any(chosen);
   perform private.world_check_line(e);
  end if;
  e.confirmed:=p_action='confirm';
  update private.worlds set lineup=e.lineup,locks=e.locks,ratings=e.ratings,confirmed=e.confirmed,
   status=case when e.confirmed then 'confirmed' else 'proposed' end,manual=true,review=false,version=version+1 where id=e.id;
  perform private.world_log_line(e,p_action);
  return e.id;
 else raise exception 'Unknown event action.'; end if;
 insert into private.world_log(event,action,details) values(e.id,p_action,jsonb_build_object('from',old_status,'to',st));
 return e.id;
end $$;

-- Explicit public projection. Neither draft teams nor the ratings, login/link
-- records or the waiting list are included for spectators or match managers.
create function public.world_read(p_id uuid default null,p_manage boolean default false)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare owner_ok boolean:=coalesce(p_manage,false) and private.is_admin(); me uuid; did text:=private.world_discord(); result jsonb;
begin
 if p_manage and not owner_ok then raise exception 'Owner required.' using errcode='42501'; end if;
 select player into me from private.discord_links where discord=did;
 select jsonb_build_object('me',me,'discord',did is not null,'requested',exists(select from private.discord_requests where discord=did),
 'events',coalesce(jsonb_agg(
  (to_jsonb(e)-'ratings'-'locks'-'manual'-'lineup'-'revision') ||
  jsonb_build_object(
   'lineup',case when e.confirmed or owner_ok then e.lineup end,
   'count',(select count(*) from private.world_entries r where r.event=e.id and r.state='joined'),
   'waiting',(select count(*) from private.world_entries r where r.event=e.id and r.state='waiting'),
   'mine',(select to_jsonb(r) from private.world_entries r where r.event=e.id and r.player=me and r.state<>'left'),
   'games',coalesce((select jsonb_agg(jsonb_build_object('id',g.match_id,'swapped',g.swapped,'review',g.review,
      'winner',m.winner_team,'radiant',m.radiant_score,'dire',m.dire_score,'slot',g.slot) order by g.slot)
     from private.world_games g join public.matches m on m.id=g.match_id where g.event=e.id),'[]'),
   'honors',coalesce((select jsonb_object_agg(h.player,h.title) from private.world_honors h where h.event=e.id),'{}')
  ) || case when owner_ok then jsonb_build_object('ratings',e.ratings,'locks',e.locks,'manual',e.manual,
   'entries',coalesce((select jsonb_agg(to_jsonb(r) order by r.joined,r.player) from private.world_entries r where r.event=e.id and r.state<>'left'),'[]'),
   'log',coalesce((select jsonb_agg(jsonb_build_object('at',l.at,'action',l.action,'details',l.details) order by l.id desc) from private.world_log l where l.event=e.id),'[]'))
  else '{}'::jsonb end order by e.starts desc),'[]')) into result
 from private.worlds e where (owner_ok or (e.visible and e.status<>'draft')) and (p_id is null or p_id=e.id);
 if owner_ok then result:=result||jsonb_build_object(
  'links',coalesce((select jsonb_object_agg(player,discord) from private.discord_links),'{}'),
  'requests',coalesce((select jsonb_agg(to_jsonb(r) order by requested) from private.discord_requests r),'[]'),
  'audit',coalesce((select jsonb_agg(to_jsonb(l) order by id desc) from private.world_log l where event is null),'[]')); end if;
 return result;
end $$;
revoke all on function private.world_method(text),private.world_discord(),private.world_ratings(uuid),
 private.world_solve(jsonb,jsonb,text),private.world_check_line(private.worlds),
 private.world_log_line(private.worlds,text),private.world_roster(uuid),private.world_recount(uuid),
 private.world_edited() from public,anon,authenticated;
revoke all on function public.world_action(text,uuid,jsonb),public.world_read(uuid,boolean) from public,anon,authenticated;
grant execute on function public.world_action(text,uuid,jsonb) to authenticated;
grant execute on function public.world_read(uuid,boolean) to anon,authenticated;
notify pgrst,'reload schema';
commit;
