-- Apply once after 202612190001_replay_import.sql. No historical backfill.
begin;
-- Keep 'admin', profiles_one_admin and private.is_admin() exclusively for the Owner.
alter table public.profiles drop constraint profiles_role_check,
 add constraint profiles_role_check check (role in ('admin','viewer','match_manager')),
 add column manager_granted_at timestamptz,
 add column manager_revoked_at timestamptz;

create function private.can_manage_matches() returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select from public.profiles where id=auth.uid() and role in ('admin','match_manager'));
$$;
revoke all on function private.can_manage_matches() from public,anon;
grant execute on function private.can_manage_matches() to authenticated;

-- Keep identities outside matches: the public snapshot serializes entire match rows.
create table private.match_attribution (
 match_id uuid primary key references public.matches on delete cascade,
 registered_by uuid, registration_source text, updated_by uuid not null, last_source text not null
);
revoke all on private.match_attribution from public,anon,authenticated;

-- No account/match FKs on history. A deletion must not erase its own audit trail.
create table public.match_activity (
 id bigint generated always as identity primary key,
 occurred_at timestamptz not null default clock_timestamp(),
 actor_id uuid not null, actor_role text not null check(actor_role in ('admin','match_manager')),
 action text not null, match_id uuid, dota_match_id text,
 changes jsonb not null default '{}'
);
create index match_activity_actor on public.match_activity(actor_id,id desc);
create index match_activity_match on public.match_activity(match_id,id desc);
alter table public.match_activity enable row level security;
revoke all on public.match_activity from public,anon,authenticated;
grant select on public.match_activity to authenticated;
create policy read_activity on public.match_activity for select to authenticated using (
 (select private.is_admin()) or (actor_id=(select auth.uid()) and (select private.can_manage_matches()))
);

create function private.record_activity(event_name text, mid uuid, dota text, details jsonb)
returns void language plpgsql security definer set search_path='' as $$
begin
 insert into public.match_activity(actor_id,actor_role,action,match_id,dota_match_id,changes)
 values(auth.uid(),(select role from public.profiles where id=auth.uid()),event_name,mid,dota,details);
end; $$;
revoke all on function private.record_activity(text,uuid,text,jsonb) from public,anon,authenticated;

create function public.set_match_manager(p_user_id uuid,p_enabled boolean) returns void
language plpgsql security definer set search_path='' as $$
declare account public.profiles;
begin
 if not private.is_admin() then raise exception 'Owner access required.' using errcode='42501'; end if;
 select * into account from public.profiles where id=p_user_id for update;
 if not found or account.role='admin' or p_enabled is null then
   raise exception 'Select an existing non-owner account.' using errcode='42501';
 end if;
 if (account.role='match_manager')=p_enabled then return; end if;
 update public.profiles set role=case when p_enabled then 'match_manager' else 'viewer' end,
   manager_granted_at=case when p_enabled then clock_timestamp() else manager_granted_at end,
   manager_revoked_at=case when not p_enabled then clock_timestamp() end where id=p_user_id;
 perform private.record_activity(case when not p_enabled then 'Access revoked'
   when account.manager_revoked_at is null then 'Access granted' else 'Access restored' end,null,null,
   jsonb_build_object('account',p_user_id,'previous',account.role,'updated',case when p_enabled then 'match_manager' else 'viewer' end));
end; $$;
revoke all on function public.set_match_manager(uuid,boolean) from public,anon;
grant execute on function public.set_match_manager(uuid,boolean) to authenticated;

create function public.league_accounts()
returns table(user_id uuid,account text,assigned_role text,granted_at timestamptz,revoked_at timestamptz,
 registrations bigint,recent_action text,recent_at timestamptz)
language plpgsql stable security definer set search_path='' as $$
begin
 if not private.is_admin() then raise exception 'Owner access required.' using errcode='42501'; end if;
 return query select p.id,coalesce(nullif(u.email::text,''),nullif(p.display_name,''),p.id::text),p.role,
   p.manager_granted_at,p.manager_revoked_at,
   (select count(*) from public.match_activity a where a.actor_id=p.id and a.action='Match created'),
   last_event.action,last_event.occurred_at
 from public.profiles p join auth.users u on u.id=p.id
 left join lateral (select a.action,a.occurred_at from public.match_activity a where a.actor_id=p.id
                    order by a.id desc limit 1) last_event on true
 order by p.role,p.created_at;
end; $$;
revoke all on function public.league_accounts() from public,anon;
grant execute on function public.league_accounts() to authenticated;

create function public.match_credits(p_match_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if not private.can_manage_matches() then raise exception 'Match access required.' using errcode='42501'; end if;
 return (select jsonb_build_object('registered',case when a.registered_by is not null then
   case when a.registered_by=auth.uid() then 'You' when private.is_admin() then coalesce(r.email,a.registered_by::text)
   when rp.role='admin' then 'Owner' else 'Match Manager' end end,
   'updated',case when a.updated_by=auth.uid() then 'You' when private.is_admin() then coalesce(u.email,a.updated_by::text)
   when up.role='admin' then 'Owner' else 'Match Manager' end,
   'source',a.registration_source,'lastSource',a.last_source)
 from private.match_attribution a left join auth.users r on r.id=a.registered_by
 left join auth.users u on u.id=a.updated_by left join public.profiles rp on rp.id=a.registered_by
 left join public.profiles up on up.id=a.updated_by where a.match_id=p_match_id);
end; $$;
revoke all on function public.match_credits(uuid) from public,anon;
grant execute on function public.match_credits(uuid) to authenticated;

-- Requests cannot execute a correction. The Owner reviews and edits through the usual form.
create function public.request_match_correction(p_match_id uuid,p_field text) returns void
language plpgsql security definer set search_path='' as $$
declare dota text;
begin
 if not private.can_manage_matches() or p_field is null or p_field not in ('Winner','Participants or teams','Played date','Dota match ID') then
   raise exception 'Invalid correction request.' using errcode='42501';
 end if;
 select dota_match_id into dota from public.matches where id=p_match_id;
 if not found then raise exception 'Match no longer exists.'; end if;
 perform private.record_activity('Correction requested',p_match_id,dota,jsonb_build_object('field',p_field));
end; $$;
revoke all on function public.request_match_correction(uuid,text) from public,anon;
grant execute on function public.request_match_correction(uuid,text) to authenticated;

-- Allowlist audit fields. Never copy replay payloads, notes, tokens or request metadata.
create function private.match_state(mid uuid) returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('Winner',winner_team,'Played date',played_at,'Dota match ID',dota_match_id,
   'MVP',mvp_player_id,'Runner-up MVP',runner_up_mvp_player_id,
   'Score',jsonb_build_array(radiant_score,dire_score),'Minutes',duration_minutes,
   'Teams',(select jsonb_object_agg(player_id,team) from public.match_players where match_id=mid),
   'Positions',(select jsonb_object_agg(player_id,confirmed_position) from public.match_players where match_id=mid),
   'Heroes',(select jsonb_object_agg(player_id,hero_id) from public.match_players where match_id=mid),
   'Bans',(select jsonb_object_agg(hero_id,team) from public.match_bans where match_id=mid))
 from public.matches where id=mid;
$$;
revoke all on function private.match_state(uuid) from public,anon,authenticated;

create function private.track_match(mid uuid,source_name text,previous jsonb,notes_changed boolean)
returns void language plpgsql security definer set search_path='' as $$
declare current_state jsonb=private.match_state(mid); delta jsonb; dota text=current_state->>'Dota match ID';
begin
 select coalesce(jsonb_object_agg(k,jsonb_build_object('previous',previous->k,'updated',current_state->k)),'{}')
 into delta from jsonb_object_keys(current_state) k where previous->k is distinct from current_state->k;
 if notes_changed then delta=delta||'{"Notes":"Changed"}'::jsonb; end if;
 insert into private.match_attribution values(mid,case when previous is null then auth.uid() end,
   case when previous is null then source_name end,auth.uid(),source_name)
 on conflict(match_id) do update set updated_by=excluded.updated_by,last_source=excluded.last_source;
 perform private.record_activity(case when previous is null then 'Match created'
   when source_name='Replay Import' then 'Historical match enriched' else 'Match edited' end,
   mid,dota,delta||jsonb_build_object('Source',source_name));
 if source_name='Replay Import' then
   perform private.record_activity('Replay imported',mid,dota,jsonb_build_object('enrichment',previous is not null));
 end if;
end; $$;
revoke all on function private.track_match(uuid,text,jsonb,boolean) from public,anon,authenticated;

create function private.audit_match_deletion() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is not null then
   perform private.record_activity('Match deleted',old.id,old.dota_match_id,jsonb_build_object('previous',private.match_state(old.id)));
 end if;
 return old;
end; $$;
revoke all on function private.audit_match_deletion() from public,anon,authenticated;
create trigger audit_match_delete before delete on public.matches for each row execute function private.audit_match_deletion();

-- Route all app match saves through the audited RPCs. Owner deletion retains existing RLS.
revoke insert,update on public.match_bans from authenticated;
revoke delete on public.match_bans,public.match_players from authenticated;
revoke insert(id,match_id,player_id,team,hero_id,kills,deaths,assists,confirmed_position),
 update(id,match_id,player_id,team,hero_id,kills,deaths,assists,confirmed_position)
 on public.match_players from authenticated;
revoke insert(id,played_at,winner_team,radiant_score,dire_score,duration_minutes,mvp_player_id,
 runner_up_mvp_player_id,dota_match_id,created_at,updated_at,notes),
 update(id,played_at,winner_team,radiant_score,dire_score,duration_minutes,mvp_player_id,
 runner_up_mvp_player_id,dota_match_id,created_at,updated_at,notes)
 on public.matches from authenticated;


-- Carry forward replay v1 validation, revision checks, locks and award constraints.
create or replace function public.save_match(p_match jsonb,p_create boolean,p_expected_updated_at timestamptz default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare mid uuid=(p_match->>'id')::uuid; existing public.matches; part jsonb;
 previous jsonb; source_name text='Manual Entry'; external_id text=p_match->>'dota_match_id';
begin
 if not private.can_manage_matches() then raise exception 'Match access required.' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(61004,1);
 if jsonb_typeof(p_match->'participants') is distinct from 'array' or jsonb_array_length(p_match->'participants')<>10 then
   raise exception 'Exactly ten participants are required.' using errcode='23514';
 end if;
 if p_create is null or mid is null then raise exception 'Invalid match request.'; end if;
 if external_id is not null and exists(select from public.matches
   where id<>mid and ltrim(dota_match_id,'0')=ltrim(external_id,'0')) then
   raise exception 'Dota match already recorded.' using errcode='23505';
 end if;
 if p_create then
   if p_match->>'entry_method'='opendota' and external_id is not null then source_name='OpenDota Import'; end if;
   insert into public.matches(id,played_at,winner_team,radiant_score,dire_score,duration_minutes,mvp_player_id,runner_up_mvp_player_id,dota_match_id,notes)
   values(mid,(p_match->>'played_at')::timestamptz,p_match->>'winner_team',(p_match->>'radiant_score')::integer,
    (p_match->>'dire_score')::integer,(p_match->>'duration_minutes')::numeric,(p_match->>'mvp_player_id')::uuid,
    (p_match->>'runner_up_mvp_player_id')::uuid,p_match->>'dota_match_id',nullif(p_match->>'notes',''));
 else
   select * into existing from public.matches where id=mid for update;
   if not found then raise exception 'Match no longer exists.' using errcode='P0002'; end if;
   if p_expected_updated_at is distinct from existing.updated_at then raise exception 'Match changed. Reload before editing.' using errcode='40001'; end if;
   previous=private.match_state(mid);
   source_name='Match edit';
   if not private.is_admin() and (
      existing.winner_team is distinct from p_match->>'winner_team'
      or existing.played_at is distinct from (p_match->>'played_at')::timestamptz
      or (existing.dota_match_id is not null and existing.dota_match_id is distinct from external_id)
      or exists(select 1 from jsonb_array_elements(p_match->'participants') a where not exists(
        select 1 from public.match_players mp where mp.match_id=mid and mp.player_id=(a->>'player_id')::uuid and mp.team=a->>'team'))) then
     raise exception 'Ask the Owner to correct the winner, teams, date or existing Dota ID.' using errcode='42501';
   end if;
   if existing.replay_imported and (existing.dota_match_id is distinct from p_match->>'dota_match_id'
      or exists(select 1 from jsonb_array_elements(p_match->'participants') a where not exists(
        select 1 from public.match_players mp where mp.match_id=mid and mp.player_id=(a->>'player_id')::uuid and mp.team=a->>'team'))) then
     raise exception 'Replay player identities, teams and Dota match ID must remain attached to their statistics.';
   end if;
   update public.matches set played_at=(p_match->>'played_at')::timestamptz,winner_team=p_match->>'winner_team',
    radiant_score=(p_match->>'radiant_score')::integer,dire_score=(p_match->>'dire_score')::integer,
    duration_minutes=(p_match->>'duration_minutes')::numeric,mvp_player_id=(p_match->>'mvp_player_id')::uuid,
    runner_up_mvp_player_id=case when p_match ? 'runner_up_mvp_player_id' then (p_match->>'runner_up_mvp_player_id')::uuid else existing.runner_up_mvp_player_id end,
    notes=case when p_match ? 'notes' then nullif(p_match->>'notes','') else existing.notes end,
    dota_match_id=p_match->>'dota_match_id' where id=mid;
   delete from public.match_players mp where mp.match_id=mid and not exists (
     select 1 from jsonb_array_elements(p_match->'participants') a where mp.player_id=(a->>'player_id')::uuid);
 end if;
 insert into public.match_players as mp(match_id,player_id,team,hero_id,kills,deaths,assists,confirmed_position)
 select mid,(a->>'player_id')::uuid,a->>'team',
   case when a ? 'hero_id' then (a->>'hero_id')::int else prev.hero_id end,
   case when existing.replay_imported then prev.kills else (a->>'kills')::int end,
   case when existing.replay_imported then prev.deaths else (a->>'deaths')::int end,
   case when existing.replay_imported then prev.assists else (a->>'assists')::int end,
   case when a ? 'confirmed_position' then (a->>'confirmed_position')::smallint else prev.confirmed_position end
 from jsonb_array_elements(p_match->'participants') a left join public.match_players prev
 on prev.match_id=mid and prev.player_id=(a->>'player_id')::uuid
 on conflict (match_id,player_id) do update set team=excluded.team,hero_id=excluded.hero_id,
   kills=excluded.kills,deaths=excluded.deaths,assists=excluded.assists,confirmed_position=excluded.confirmed_position;
 if p_match ? 'bans' then
   if jsonb_typeof(p_match->'bans') is distinct from 'array' then raise exception 'Invalid ban list.' using errcode='23514'; end if;
   delete from public.match_bans where match_id=mid;
   for part in select value from jsonb_array_elements(p_match->'bans') loop
     insert into public.match_bans(match_id,team,hero_id) values(mid,part->>'team',(part->>'hero_id')::int);
   end loop;
 end if;
 perform private.track_match(mid,source_name,previous,existing.notes is distinct from (select notes from public.matches where id=mid));
 return mid;
end; $$;

create or replace function public.import_replay(p_id uuid,p_replay jsonb,p_mappings jsonb,p_create boolean,
 p_expected_updated_at timestamptz default null,p_confirm boolean default false,p_confirm_date boolean default false,
 p_mvp uuid default null,p_runner uuid default null,p_notes text default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare
 schema_v1 jsonb=private.replay_schema(); m jsonb=p_replay->'match'; roster jsonb=p_replay->'players';
 dota text=m->>'matchId'; played timestamptz; duration numeric; rs int; ds int;
 previous jsonb; old_match public.matches; prev public.match_players; old_replay public.match_replays;
 i int; r jsonb; mapping jsonb; pid uuid; account bigint; linked bigint; hero int;
 complete boolean; stats jsonb; extra jsonb; extras jsonb='{}'; info jsonb; event jsonb;
begin
 if not private.can_manage_matches() then raise exception 'Match access required.' using errcode='42501'; end if;
 if p_id is null or p_create is null or p_replay is null or octet_length(p_replay::text)>262144
    or jsonb_typeof(p_mappings) is distinct from 'array' or jsonb_array_length(p_mappings)<>10
    or octet_length(p_mappings::text)>4096 then raise exception 'Invalid replay or player mappings.'; end if;
 perform private.check_replay_value(p_replay,schema_v1,schema_v1->'definitions','replay');
 if jsonb_array_length(roster)<>10 or m->'teamCounts'<>'{"radiant":5,"dire":5}'::jsonb
    or (select count(*) from jsonb_array_elements(roster) a where a->>'team'='dire')<>5
    or exists(select from jsonb_array_elements(roster) a where a->>'isBot'='true')
    or m->>'winner' is null or m->>'startTimeUnix' is null or (m->>'startTimeUnix')::bigint<=0
    or (m->>'durationSeconds')::int=0 then raise exception 'A dated 5v5 replay with a winner is required.'; end if;
 if (select count(distinct (a->>'playerId')::uuid) from jsonb_array_elements(p_mappings) a)<>10
    or exists(select from jsonb_array_elements(roster) a where a->>'accountId' is not null group by a->>'accountId' having count(*)>1)
    or exists(select from jsonb_array_elements(roster) a where a->>'playerSlot' is not null group by a->>'playerSlot' having count(*)>1)
    then raise exception 'Duplicate account, player or slot in replay.'; end if;
 complete=not exists(select from jsonb_array_elements(roster) a where a->>'heroId' is null);
 if exists(select from jsonb_array_elements(roster) a where a->>'heroId' is not null group by a->>'heroId' having count(*)>1)
    or exists(select from jsonb_array_elements(p_replay->'draft') a group by a->>'heroId' having count(*)>1)
    or exists(select from jsonb_array_elements(p_replay->'draft') a group by a->>'order' having count(*)>1)
    then raise exception 'Duplicate hero or draft event.'; end if;
 played=to_timestamp((m->>'startTimeUnix')::bigint);
 duration=(m->>'durationSeconds')::numeric/60;
 rs=(m->>'radiantScore')::int; ds=(m->>'direScore')::int;
 perform pg_advisory_xact_lock(61004,1);
 if exists(select from public.matches where ltrim(dota_match_id,'0')=dota and (p_create or id<>p_id)) then
   raise exception 'Dota match already recorded. Enrich its existing record.';
 end if;
 if p_create then
   insert into public.matches(id,played_at,winner_team,radiant_score,dire_score,duration_minutes,mvp_player_id,
    runner_up_mvp_player_id,dota_match_id,notes,replay_imported)
   values(p_id,played,m->>'winner',rs,ds,duration,p_mvp,p_runner,dota,nullif(btrim(p_notes),''),true);
 else
   select * into old_match from public.matches where id=p_id for update;
   if not found or p_expected_updated_at is distinct from old_match.updated_at then
     raise exception 'Match changed. Reopen the preview.' using errcode='40001'; end if;
   if p_confirm is not true then raise exception 'Review and confirm enrichment, including the recorded and replay dates.'; end if;
   if ltrim(old_match.dota_match_id,'0')<>dota or old_match.winner_team<>m->>'winner'
     or old_match.radiant_score<>rs or old_match.dire_score<>ds then
     raise exception 'Dota match ID, winner or scores disagree with history.'; end if;
   if old_match.played_at<>played and p_confirm_date is not true then raise exception 'Confirm the date difference.'; end if;
   previous=private.match_state(p_id);
   select * into old_replay from public.match_replays where match_id=p_id;
   update public.matches set dota_match_id=coalesce(dota_match_id,dota),replay_imported=true,
    radiant_score=coalesce(radiant_score,rs),dire_score=coalesce(dire_score,ds),
    duration_minutes=coalesce(duration,duration_minutes) where id=p_id;
 end if;

 for i in 0..9 loop
   r=roster->i; mapping=p_mappings->i;
   if jsonb_typeof(mapping) is distinct from 'object' or not mapping ?& array['playerId','position','link']
     or mapping - array['playerId','position','link'] <> '{}'::jsonb or jsonb_typeof(mapping->'link')<>'boolean'
     or mapping->'position' not in ('null','1','2','3','4','5') then raise exception 'Invalid position or account confirmation.'; end if;
   pid=(mapping->>'playerId')::uuid; account=(r->>'accountId')::bigint; hero=(r->>'heroId')::int;
   if account>=4294967295 or (r->>'steamId64')::bigint is distinct from 76561197960265728+account
      or (r->>'teamSlot')::int>4 or (r->>'playerSlot')::int - (case r->>'team' when 'dire' then 128 else 0 end) not between 0 and 4
      then raise exception 'Invalid replay account or team slot.'; end if;
   select dota_account_id into linked from public.players where id=pid for update;
   if not found or linked<>account or exists(select from public.players where dota_account_id=account and id<>pid)
     or exists(select from private.replay_accounts where match_id=p_id and
       ((player_id=pid and account_id<>account) or (account_id=account and player_id<>pid)))
     then raise exception 'Player identity conflicts with the replay account.'; end if;
   if (mapping->>'link')::boolean then
     if not private.is_admin() then raise exception 'Only the Owner may link accounts.' using errcode='42501'; end if;
     if account is null then raise exception 'No account ID to link.'; end if;
     update public.players set dota_account_id=account where id=pid and dota_account_id is null;
   end if;
   if account is not null then
     insert into private.replay_accounts values(p_id,pid,account) on conflict(match_id,player_id) do nothing;
   end if;
   if hero is not null and not exists(select from public.hero_catalog where hero_id=hero) then raise exception 'Unknown replay hero.'; end if;
   select * into prev from public.match_players where match_id=p_id and player_id=pid;
   if not p_create and (not found or prev.team<>r->>'team' or prev.hero_id<>hero
      or (old_replay.player_data->pid::text->>'partialHeroId')::int<>hero)
     then raise exception 'Player, team or hero conflicts with the selected match.'; end if;

   -- Numeric details exclude K/D/A, which already have dedicated nullable columns.
   stats=r-array['accountId','steamId64','name','team','teamSlot','playerSlot','resourceIndex','isBot',
     'heroId','heroName','replayHeroName','position','inferredPosition','supportItemPurchases',
     'kills','deaths','assists','inventory','backpack','neutralItem','derived','fieldSources'];
   if prev.details is not null then stats=prev.details || jsonb_strip_nulls(stats); end if;
   insert into public.match_players(match_id,player_id,team,hero_id,kills,deaths,assists,confirmed_position,details)
   values(p_id,pid,r->>'team',case when complete then hero else prev.hero_id end,
    coalesce((r->>'kills')::int,prev.kills),coalesce((r->>'deaths')::int,prev.deaths),
    coalesce((r->>'assists')::int,prev.assists),(mapping->>'position')::smallint,stats)
   on conflict(match_id,player_id) do update set hero_id=excluded.hero_id,kills=excluded.kills,
    deaths=excluded.deaths,assists=excluded.assists,confirmed_position=excluded.confirmed_position,details=excluded.details;

   -- Preserve values (including zero) and their sources across incomplete reparses.
   extra=coalesce(old_replay.player_data->pid::text,'{}');
   extra=extra || jsonb_strip_nulls(jsonb_build_object('inventory',r->'inventory','backpack',r->'backpack',
     'neutralItem',r->'neutralItem','teamSlot',r->'teamSlot','playerSlot',r->'playerSlot','resourceIndex',r->'resourceIndex',
     'partialHeroId',case when not complete then hero end))
     || jsonb_build_object('fieldSources',coalesce(extra->'fieldSources','{}') || (r->'fieldSources'),
       'derived',coalesce(extra->'derived','{}') || jsonb_strip_nulls(r->'derived'));
   -- An incomplete item list must not remove previously known slots.
   if old_replay.match_id is not null then
     declare item_key text; item_list jsonb;
     begin
       foreach item_key in array array['inventory','backpack'] loop
         if jsonb_typeof(r->item_key)='array' then
           select jsonb_agg(coalesce(nullif(e.value,'null'),old_replay.player_data->pid::text->item_key->(e.ord::int-1))
               order by e.ord) into item_list from jsonb_array_elements(r->item_key) with ordinality as e(value,ord);
           extra=jsonb_set(extra,array[item_key],item_list);
         end if;
       end loop;
     end;
   end if;
   if complete then extra=extra-'partialHeroId'; end if;
   extras=extras||jsonb_build_object(pid::text,extra);
 end loop;

 for event in select value from jsonb_array_elements(p_replay->'draft') loop
   hero=(event->>'heroId')::int;
   if not exists(select from public.hero_catalog where hero_id=hero) then raise exception 'Unknown draft hero.'; end if;
   if (event->>'isPick')::boolean then
     if not exists(select from jsonb_array_elements(roster) a where a->>'team'=event->>'team' and
       ((a->>'heroId')::int=hero or a->>'heroId' is null)) then raise exception 'Draft pick conflicts with team.'; end if;
   else
     if exists(select from public.match_bans where match_id=p_id and hero_id=hero and team<>event->>'team')
       or exists(select from jsonb_array_elements(roster) a where (a->>'heroId')::int=hero) then raise exception 'Draft ban conflicts with history or a pick.'; end if;
     insert into public.match_bans(match_id,team,hero_id) values(p_id,event->>'team',hero) on conflict do nothing;
   end if;
 end loop;
 info=(p_replay-array['players','draft','match']) || jsonb_build_object(
    'match',m-array['matchId','winner','radiantScore','direScore','teamCounts'],
    'fieldSources',coalesce(old_replay.metadata->'fieldSources','{}') || (p_replay->'fieldSources'));
 if old_replay.match_id is not null then
   info=jsonb_set(info,'{match}',(old_replay.metadata->'match') || jsonb_strip_nulls(info->'match'));
   if jsonb_array_length(p_replay->'draft')<jsonb_array_length(old_replay.draft) then
     info=jsonb_set(info,'{draftSource}',old_replay.metadata->'draftSource');
   end if;
 end if;
 insert into public.match_replays(match_id,metadata,draft,player_data)
 values(p_id,info,p_replay->'draft',extras)
 on conflict(match_id) do update set metadata=excluded.metadata,player_data=excluded.player_data,
    draft=case when jsonb_array_length(excluded.draft)>=jsonb_array_length(old_replay.draft) then excluded.draft else old_replay.draft end;
 perform private.track_match(p_id,'Replay Import',previous,p_create and nullif(btrim(p_notes),'') is not null);
 return p_id;
end; $$;
revoke all on function public.import_replay(uuid,jsonb,jsonb,boolean,timestamptz,boolean,boolean,uuid,uuid,text) from public,anon;
grant execute on function public.import_replay(uuid,jsonb,jsonb,boolean,timestamptz,boolean,boolean,uuid,uuid,text) to authenticated;

-- Managers must reserve a valid path for their own session before inserting bytes.
-- UPDATE stays Owner-only. Remove a screenshot through metadata, then the cleanup queue.
alter table public.screenshot_cleanup add column prepared_by uuid;
revoke select on public.screenshot_cleanup from authenticated;
grant select(storage_path,cleanup_after,upload_pending,created_at) on public.screenshot_cleanup to authenticated;
create function private.pending_screenshot(path text) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select from public.screenshot_cleanup
   where storage_path=path and prepared_by=auth.uid() and upload_pending and cleanup_after>now());
$$;
revoke all on function private.pending_screenshot(text) from public,anon;
grant execute on function private.pending_screenshot(text) to authenticated;
alter policy screenshots_admin_insert on public.match_screenshots with check ((select private.can_manage_matches()));
alter policy screenshots_admin_delete on public.match_screenshots using ((select private.can_manage_matches()));
alter policy screenshot_cleanup_admin_read on public.screenshot_cleanup using (
 (select private.is_admin()) or ((select private.can_manage_matches()) and (cleanup_after<=now() or prepared_by=(select auth.uid())))
);
create function private.can_upload_screenshot(path text) returns boolean
language sql stable security definer set search_path='' as $$
 select private.can_manage_matches() and private.screenshot_path_valid(path)
   and exists(select from public.matches where id::text=split_part(path,'/',2))
   and (private.is_admin() or private.pending_screenshot(path));
$$;
create function private.can_cleanup_screenshot(path text) returns boolean
language sql stable security definer set search_path='' as $$
 select private.can_manage_matches()
   and not exists(select from public.match_screenshots where storage_path=path)
   and not exists(select from public.screenshot_cleanup where storage_path=path and cleanup_after>now())
   and (private.is_admin() or exists(select from public.screenshot_cleanup where storage_path=path));
$$;
revoke all on function private.can_upload_screenshot(text),private.can_cleanup_screenshot(text) from public,anon;
grant execute on function private.can_upload_screenshot(text),private.can_cleanup_screenshot(text) to authenticated;
alter policy match_screenshots_storage_insert on storage.objects
 with check(bucket_id='match-screenshots' and private.can_upload_screenshot(name));
alter policy match_screenshots_storage_insert_guard on storage.objects
 with check(bucket_id<>'match-screenshots' or private.can_upload_screenshot(name));
alter policy match_screenshots_storage_delete on storage.objects
 using(bucket_id='match-screenshots' and private.can_cleanup_screenshot(name));
alter policy match_screenshots_storage_delete_guard on storage.objects
 using(bucket_id<>'match-screenshots' or private.can_cleanup_screenshot(name));

create or replace function private.check_screenshot_object() returns trigger
language plpgsql security definer set search_path='' as $$ begin
 if not private.can_manage_matches() then raise exception 'Match access required.' using errcode='42501'; end if;
 if not private.is_admin() and not private.pending_screenshot(new.storage_path) then
   raise exception 'Prepare this upload first.' using errcode='42501';
 end if;
 if exists(select 1 from public.screenshot_cleanup where storage_path=new.storage_path and (not upload_pending or cleanup_after<=now())) then
  raise exception 'This upload is pending cleanup. Upload the file again.' using errcode='23514';
 end if;
 if not exists(select 1 from storage.objects where bucket_id='match-screenshots' and name=new.storage_path) then
  raise exception 'Upload the screenshot to Storage before attaching it.' using errcode='23514';
 end if;
 delete from public.screenshot_cleanup where storage_path=new.storage_path;
 return new;
end; $$;
revoke all on function private.check_screenshot_object() from public,anon,authenticated;
create or replace function public.prepare_screenshot_upload(p_path text) returns void
language plpgsql security definer set search_path='' as $$ begin
 if not private.can_manage_matches() then raise exception 'Match access required.' using errcode='42501'; end if;
 if not private.screenshot_path_valid(p_path) then raise exception 'Invalid screenshot path.' using errcode='23514'; end if;
 if not exists(select 1 from public.matches where id::text=split_part(p_path,'/',2)) then
  raise exception 'This match no longer exists.' using errcode='23503';
 end if;
 if exists(select 1 from public.match_screenshots where storage_path=p_path) then
  raise exception 'Screenshot already attached.' using errcode='23505';
 end if;
 insert into public.screenshot_cleanup(storage_path,cleanup_after,upload_pending,prepared_by)
 values(p_path,now()+interval '1 hour',true,auth.uid());
end; $$;
revoke all on function public.prepare_screenshot_upload(text) from public,anon,authenticated;
grant execute on function public.prepare_screenshot_upload(text) to authenticated;

-- Failed/ambiguous uploads may be queued only when no live screenshot references them.
create or replace function public.discard_screenshot_upload(p_path text) returns boolean
language plpgsql security definer set search_path='' as $$ begin
 if not private.can_manage_matches() then raise exception 'Match access required.' using errcode='42501'; end if;
 if not private.screenshot_path_valid(p_path) then raise exception 'Invalid screenshot path.' using errcode='23514'; end if;
 if exists(select 1 from public.match_screenshots where storage_path=p_path) then return false; end if;
 if not private.is_admin() and not private.pending_screenshot(p_path) then return false; end if;
 insert into public.screenshot_cleanup(storage_path) values(p_path) on conflict(storage_path) do update set cleanup_after=now(),upload_pending=false;
 return true;
end; $$;
revoke all on function public.discard_screenshot_upload(text) from public,anon,authenticated;
grant execute on function public.discard_screenshot_upload(text) to authenticated;

create or replace function public.complete_screenshot_cleanup(p_path text) returns boolean
language plpgsql security definer set search_path='' as $$ begin
 if not private.can_manage_matches() then raise exception 'Match access required.' using errcode='42501'; end if;
 if exists(select 1 from public.screenshot_cleanup where storage_path=p_path and cleanup_after>now()) then return false; end if;
 if exists(select 1 from storage.objects where bucket_id='match-screenshots' and name=p_path) then return false; end if;
 delete from public.screenshot_cleanup where storage_path=p_path;
 return true;
end; $$;
revoke all on function public.complete_screenshot_cleanup(text) from public,anon,authenticated;
grant execute on function public.complete_screenshot_cleanup(text) to authenticated;


create function private.audit_screenshot() returns trigger language plpgsql security definer set search_path='' as $$
declare mid uuid=coalesce(new.match_id,old.match_id); dota text;
begin
 select dota_match_id into dota from public.matches where id=mid for key share;
 -- A parent cascade is already covered by the match deletion event.
 if not found or auth.uid() is null then return null; end if;
 perform private.record_activity(case when tg_op='INSERT' then 'Screenshot uploaded' else 'Screenshot removed' end,
  mid,dota,jsonb_build_object('Screenshot',coalesce(new.id,old.id),'Slot',coalesce(new.sort_order,old.sort_order)));
 insert into private.match_attribution(match_id,updated_by,last_source) values(mid,auth.uid(),'Screenshots')
 on conflict(match_id) do update set updated_by=excluded.updated_by,last_source=excluded.last_source;
 return null;
end; $$;
revoke all on function private.audit_screenshot() from public,anon,authenticated;
create trigger audit_screenshots after insert or delete on public.match_screenshots
 for each row execute function private.audit_screenshot();
notify pgrst,'reload schema';
commit;
