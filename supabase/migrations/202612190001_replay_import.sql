-- Apply after 202612180001_living_universes.sql. No historical rows are rewritten.
begin;
insert into public.hero_catalog(hero_id,name,slug) values (150,'Bex & Bogg','bex');

-- league_snapshot already includes to_jsonb(matches) and to_jsonb(match_players).
-- Keep just the frequently queried numbers there. Fetch provenance and items on demand.
alter table public.matches
 add column notes text check (length(notes)<=2000),
 add column replay_imported boolean not null default false;
alter table public.match_players
 add column confirmed_position smallint check (confirmed_position between 1 and 5),
 add column details jsonb check (jsonb_typeof(details)='object');
create table public.match_replays (
 match_id uuid primary key references public.matches on delete cascade,
 metadata jsonb not null,
 draft jsonb not null,
 player_data jsonb not null
);
alter table public.match_replays enable row level security;
revoke all on public.match_replays from public,anon,authenticated;
grant select on public.match_replays to anon,authenticated;
create policy replay_public on public.match_replays for select to anon,authenticated using(true);
-- No new public player identifiers. Keep an unlinked Steam32 private even on repeat imports.
create table private.replay_accounts (
 match_id uuid references public.matches on delete cascade,
 player_id uuid not null references public.players on delete restrict,
 account_id bigint not null,
 primary key(match_id,player_id),unique(match_id,account_id)
);
revoke all on private.replay_accounts from public,anon,authenticated;

-- Keep ordinary admin edits subject to RLS. Only the checked RPC writes replay-specific columns.
revoke insert,update on public.match_players,public.matches from authenticated;
grant insert(id,match_id,player_id,team,hero_id,kills,deaths,assists,confirmed_position),
 update(id,match_id,player_id,team,hero_id,kills,deaths,assists,confirmed_position)
 on public.match_players to authenticated;
grant insert(id,played_at,winner_team,radiant_score,dire_score,duration_minutes,mvp_player_id,
 runner_up_mvp_player_id,dota_match_id,created_at,updated_at,notes),
 update(id,played_at,winner_team,radiant_score,dire_score,duration_minutes,mvp_player_id,
 runner_up_mvp_player_id,dota_match_id,created_at,updated_at,notes)
 on public.matches to authenticated;

-- Same RPC and advisory lock as manual / OpenDota. Update retained participants in place.
create or replace function public.save_match(p_match jsonb,p_create boolean,p_expected_updated_at timestamptz default null)
returns uuid language plpgsql security invoker set search_path='' as $$
declare mid uuid=(p_match->>'id')::uuid; existing public.matches; part jsonb;
begin
 if not private.is_admin() then raise exception 'Administrator access required.' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(61004,1);
 if jsonb_typeof(p_match->'participants') is distinct from 'array' or jsonb_array_length(p_match->'participants')<>10 then
   raise exception 'Exactly ten participants are required.' using errcode='23514';
 end if;
 if p_create then
   insert into public.matches(id,played_at,winner_team,radiant_score,dire_score,duration_minutes,mvp_player_id,runner_up_mvp_player_id,dota_match_id,notes)
   values(mid,(p_match->>'played_at')::timestamptz,p_match->>'winner_team',(p_match->>'radiant_score')::integer,
    (p_match->>'dire_score')::integer,(p_match->>'duration_minutes')::numeric,(p_match->>'mvp_player_id')::uuid,
    (p_match->>'runner_up_mvp_player_id')::uuid,p_match->>'dota_match_id',nullif(p_match->>'notes',''));
 else
   select * into existing from public.matches where id=mid for update;
   if not found then raise exception 'Match no longer exists.' using errcode='P0002'; end if;
   if p_expected_updated_at is distinct from existing.updated_at then raise exception 'Match changed. Reload before editing.' using errcode='40001'; end if;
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
 return mid;
end; $$;

-- Frozen parser v1 schema. Database tests compare it with tools/dota-replay-parser/match.schema.json.
create function private.replay_schema() returns jsonb language sql immutable set search_path='' as $$
 select $schema${"$schema":"http://json-schema.org/draft-07/schema#","title":"Lobby Legends local replay v1","type":"object","additionalProperties":false,"required":["schemaVersion","source","parser","status","match","players","draft","draftSource","fieldSources","warnings"],"properties":{"schemaVersion":{"const":1},"source":{"const":"local_replay"},"parser":{"type":"object","additionalProperties":false,"required":["name","version"],"properties":{"name":{"type":"string"},"version":{"type":"string"}}},"status":{"enum":["success","partial"]},"match":{"type":"object","additionalProperties":false,"required":["matchId","winner","durationSeconds","startTimeUnix","gameMode","lobbyType","radiantScore","direScore","humanParticipants","buildNumber","patchVersion","teamCounts"],"properties":{"matchId":{"type":"string","pattern":"^[1-9][0-9]{0,19}$"},"winner":{"enum":["radiant","dire",null]},"durationSeconds":{"$ref":"#/definitions/nullableCount"},"startTimeUnix":{"$ref":"#/definitions/nullableCount"},"gameMode":{"$ref":"#/definitions/nullableCount"},"lobbyType":{"$ref":"#/definitions/nullableCount"},"radiantScore":{"$ref":"#/definitions/nullableCount"},"direScore":{"$ref":"#/definitions/nullableCount"},"humanParticipants":{"$ref":"#/definitions/nullableCount"},"buildNumber":{"$ref":"#/definitions/nullableCount"},"patchVersion":{"$ref":"#/definitions/nullableCount"},"teamCounts":{"type":"object","additionalProperties":false,"required":["radiant","dire"],"properties":{"radiant":{"type":"integer","minimum":0},"dire":{"type":"integer","minimum":0}}}}},"players":{"type":"array","items":{"type":"object","additionalProperties":false,"required":["accountId","steamId64","name","team","teamSlot","playerSlot","resourceIndex","isBot","heroId","heroName","replayHeroName","position","kills","deaths","assists","lastHits","denies","level","gpm","xpm","earnedGold","earnedXp","netWorth","heroDamage","towerDamage","heroHealing","secondsDead","inventory","backpack","neutralItem","derived","fieldSources"],"properties":{"accountId":{"type":["string","null"],"pattern":"^[1-9][0-9]{0,9}$"},"steamId64":{"type":["string","null"],"pattern":"^[1-9][0-9]{0,16}$"},"name":{"$ref":"#/definitions/nullableString"},"team":{"enum":["radiant","dire"]},"teamSlot":{"$ref":"#/definitions/nullableCount"},"playerSlot":{"$ref":"#/definitions/nullableCount"},"resourceIndex":{"$ref":"#/definitions/nullableCount"},"isBot":{"type":["boolean","null"]},"heroId":{"$ref":"#/definitions/nullableCount"},"heroName":{"$ref":"#/definitions/nullableString"},"replayHeroName":{"$ref":"#/definitions/nullableString"},"position":{"type":"null"},"kills":{"$ref":"#/definitions/nullableCount"},"deaths":{"$ref":"#/definitions/nullableCount"},"assists":{"$ref":"#/definitions/nullableCount"},"lastHits":{"$ref":"#/definitions/nullableCount"},"denies":{"$ref":"#/definitions/nullableCount"},"level":{"$ref":"#/definitions/nullableCount"},"gpm":{"$ref":"#/definitions/nullableCount"},"xpm":{"$ref":"#/definitions/nullableCount"},"earnedGold":{"$ref":"#/definitions/nullableCount"},"earnedXp":{"$ref":"#/definitions/nullableCount"},"netWorth":{"$ref":"#/definitions/nullableCount"},"heroDamage":{"$ref":"#/definitions/nullableCount"},"towerDamage":{"$ref":"#/definitions/nullableCount"},"heroHealing":{"$ref":"#/definitions/nullableCount"},"secondsDead":{"$ref":"#/definitions/nullableCount"},"inventory":{"type":["array","null"],"minItems":6,"maxItems":6,"items":{"$ref":"#/definitions/nullableCount"}},"backpack":{"type":["array","null"],"minItems":3,"maxItems":3,"items":{"$ref":"#/definitions/nullableCount"}},"neutralItem":{"$ref":"#/definitions/nullableCount"},"derived":{"type":"object","additionalProperties":false,"required":["kda","killParticipation","heroDamagePerMinute","towerDamagePerMinute","deathsPerMinute","lastHitsPerMinute"],"properties":{"kda":{"$ref":"#/definitions/nullableRatio"},"killParticipation":{"$ref":"#/definitions/nullableRatio"},"heroDamagePerMinute":{"$ref":"#/definitions/nullableRatio"},"towerDamagePerMinute":{"$ref":"#/definitions/nullableRatio"},"deathsPerMinute":{"$ref":"#/definitions/nullableRatio"},"lastHitsPerMinute":{"$ref":"#/definitions/nullableRatio"}}},"fieldSources":{"$ref":"#/definitions/fieldSources"},"goldLostOnDeath":{"$ref":"#/definitions/nullableCount"},"bountyRunesCollected":{"$ref":"#/definitions/nullableCount"},"outpostsCaptured":{"$ref":"#/definitions/nullableCount"},"observerWardsPlaced":{"$ref":"#/definitions/nullableCount"},"sentryWardsPlaced":{"$ref":"#/definitions/nullableCount"},"wardsDestroyed":{"$ref":"#/definitions/nullableCount"},"observerWardsDestroyed":{"$ref":"#/definitions/nullableCount"},"sentryWardsDestroyed":{"$ref":"#/definitions/nullableCount"},"campsStacked":{"$ref":"#/definitions/nullableCount"},"buybacks":{"$ref":"#/definitions/nullableCount"},"goldSpentOnSupport":{"$ref":"#/definitions/nullableCount"},"wardsPurchased":{"$ref":"#/definitions/nullableCount"},"rawHeroDamageReceived":{"$ref":"#/definitions/nullableCount"},"heroDamageReceivedAfterReduction":{"$ref":"#/definitions/nullableCount"},"heroDamageReductionPercent":{"type":["number","null"],"maximum":100},"inferredPosition":{"type":"null"},"supportItemPurchases":{"type":"null"}}}},"draft":{"type":"array","items":{"type":"object","additionalProperties":false,"required":["order","team","heroId","isPick"],"properties":{"order":{"type":"integer","minimum":0},"team":{"enum":["radiant","dire"]},"heroId":{"type":"integer","minimum":1},"isPick":{"type":"boolean"},"pickOrder":{"$ref":"#/definitions/nullableCount"},"banOrder":{"$ref":"#/definitions/nullableCount"},"timestampSeconds":{"type":["number","null"]}}}},"draftSource":{"enum":["match_summary","replay_footer",null]},"fieldSources":{"$ref":"#/definitions/fieldSources"},"warnings":{"type":"array","items":{"type":"string"}},"diagnostics":{"type":"object","additionalProperties":false,"required":["coreScoreboard","unknownHeroIds","optionalStatsUnavailable","draft"],"properties":{"coreScoreboard":{"enum":["complete","partial"]},"unknownHeroIds":{"type":"array","items":{"type":"integer","minimum":1}},"optionalStatsUnavailable":{"type":"array","items":{"type":"string"}},"draft":{"enum":["available","unavailable","partial","failed"]}}}},"definitions":{"nullableCount":{"type":["integer","null"],"minimum":0},"nullableString":{"type":["string","null"]},"fieldSources":{"type":"object","additionalProperties":{"enum":["replay_footer","match_summary","calculated_game_clock","replay_header","calculated_roster","scoreboard_entity","calculated_rate","hero_catalog_lookup","calculated_match_summary"]}},"nullableRatio":{"type":["number","null"],"minimum":0}}}$schema$::jsonb
$$;
revoke all on function private.replay_schema() from public,anon,authenticated;

-- Implements the subset of draft-07 used by this fixed schema, including strict JSON types,
-- required nullable keys, exact item slot counts and field-source enums. No extension required.
create function private.check_replay_value(v jsonb,rule jsonb,defs jsonb,path text)
returns void language plpgsql immutable set search_path='' as $$
declare kind text=jsonb_typeof(v); child jsonb; k text; n numeric; allowed jsonb;
begin
 if rule ? '$ref' then rule=defs->split_part(rule->>'$ref','/',3); end if;
 if rule ? 'const' and v=rule->'const' then return; end if;
 if rule ? 'enum' and exists(select 1 from jsonb_array_elements(rule->'enum') e where e=v) then return; end if;
 allowed=rule->'type';
 if kind='number' then
   n=v::numeric;
   if abs(n)>2147483647 or n<(rule->>'minimum')::numeric or n>(rule->>'maximum')::numeric then
     raise exception 'Replay number out of range at %',path;
   end if;
   if allowed ? 'integer' and trunc(n)=n then kind='integer'; end if;
 end if;
 if (allowed ? kind) is not true then raise exception 'Invalid replay value at %',path; end if;
 if kind='string' then
   if length(v#>>'{}')>1024 or (v#>>'{}') !~ (rule->>'pattern') then raise exception 'Invalid replay string at %',path; end if;
 elsif kind='array' then
   if jsonb_array_length(v)>coalesce((rule->>'maxItems')::int,256)
     or jsonb_array_length(v)<(rule->>'minItems')::int then raise exception 'Invalid replay list at %',path; end if;
   for child in select value from jsonb_array_elements(v) loop
     perform private.check_replay_value(child,rule->'items',defs,path||'[]');
   end loop;
 elsif kind='object' then
   for k in select jsonb_array_elements_text(rule->'required') loop
     if not v ? k then raise exception 'Missing replay field %.%',path,k; end if;
   end loop;
   for k,child in select * from jsonb_each(v) loop
     if length(k)>80 or (not coalesce(rule->'properties' ? k,false) and rule->'additionalProperties'='false'::jsonb)
       then raise exception 'Unexpected replay field at %',path; end if;
     perform private.check_replay_value(child,coalesce(rule->'properties'->k,rule->'additionalProperties'),defs,path||'.'||k);
   end loop;
 end if;
end; $$;
revoke all on function private.check_replay_value(jsonb,jsonb,jsonb,text) from public,anon,authenticated;

-- Creation and enrichment are distinct operations. Enrichment never inserts a match or
-- changes its chronology, winner, scores, awards, roster, notes or existing screenshots.
create function public.import_replay(p_id uuid,p_replay jsonb,p_mappings jsonb,p_create boolean,
 p_expected_updated_at timestamptz default null,p_confirm boolean default false,p_confirm_date boolean default false,
 p_mvp uuid default null,p_runner uuid default null,p_notes text default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare
 schema_v1 jsonb=private.replay_schema(); m jsonb=p_replay->'match'; roster jsonb=p_replay->'players';
 dota text=m->>'matchId'; played timestamptz; duration numeric; rs int; ds int;
 old_match public.matches; prev public.match_players; old_replay public.match_replays;
 i int; r jsonb; mapping jsonb; pid uuid; account bigint; linked bigint; hero int;
 complete boolean; stats jsonb; extra jsonb; extras jsonb='{}'; info jsonb; event jsonb;
begin
 if not private.is_admin() then raise exception 'Administrator access required.' using errcode='42501'; end if;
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
 return p_id;
end; $$;
revoke all on function public.import_replay(uuid,jsonb,jsonb,boolean,timestamptz,boolean,boolean,uuid,uuid,text) from public,anon;
grant execute on function public.import_replay(uuid,jsonb,jsonb,boolean,timestamptz,boolean,boolean,uuid,uuid,text) to authenticated;
notify pgrst,'reload schema';
commit;
