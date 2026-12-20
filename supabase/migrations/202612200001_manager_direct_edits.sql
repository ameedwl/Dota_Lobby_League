-- Apply after 202612190002_match_managers.sql. No data reset or role changes.
begin;
-- Retain historic requests in match_activity. Retire the write endpoint.
revoke execute on function public.request_match_correction(uuid,text) from public,anon,authenticated;

-- Same serialized save as before, including optimistic revision checks and
-- replay identity protection. Both authorized roles can now correct history.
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
 -- The reward ledger is immutable on edit. Surface possible discrepancies for
 -- review without granting the editor any ability to issue or cancel a roll.
 if not p_create and (existing.winner_team is distinct from p_match->>'winner_team'
     or existing.played_at is distinct from (p_match->>'played_at')::timestamptz
     or previous->'Teams' is distinct from private.match_state(mid)->'Teams') then
   perform private.record_activity('Reward review',mid,external_id,
     jsonb_build_object('Reason','Result, lineup or chronology corrected. Check affected milestones and used rewards. Existing rolls were preserved.'));
 end if;
 return mid;
end; $$;

revoke all on function public.save_match(jsonb,boolean,timestamptz) from public,anon;
grant execute on function public.save_match(jsonb,boolean,timestamptz) to authenticated;

-- Treat whitespace the same way as the browser, regardless of the database locale.
create function private.player_identity_key(value text) returns text
language sql immutable strict set search_path='' as $$
 select lower(btrim(regexp_replace(value,
   U&'[[:space:]\00A0\1680\2000-\200A\2028\2029\202F\205F\3000\FEFF]+',' ','g')));
$$;
revoke all on function private.player_identity_key(text) from public,anon,authenticated;

-- Player registration never accepts a player UUID, profile settings or Auth role.
-- Do not grant managers direct INSERT, UPDATE or DELETE rights on players.
create function public.register_community_player(
 p_name text, p_nickname text, p_steam_id text default null,
 p_dota_account_id bigint default null, p_avatar text default null
) returns uuid language plpgsql security definer set search_path='' as $$
declare pid uuid; photo bytea;
begin
 if not private.can_manage_matches() then raise exception 'Registration access required.' using errcode='42501'; end if;
 if p_dota_account_id=1268324585 and not private.is_admin() then
   raise exception 'The permanent persona account is reserved for the Owner.';
 end if;
 -- Serialize with imports so a previously mapped replay account cannot be
 -- registered as a second community player under a different alias.
 if p_dota_account_id is not null and not private.is_admin() then
   perform pg_advisory_xact_lock(61004,1);
   if exists(select from private.replay_accounts where account_id=p_dota_account_id) then
     raise exception 'This Dota account has replay history. Ask the Owner to verify the existing player.';
   end if;
 end if;
 if p_name is null or p_nickname is null or length(btrim(p_name)) not between 1 and 120
   or length(btrim(p_nickname)) not between 1 and 60 or length(p_steam_id)>120
   or concat(p_name,p_nickname,p_steam_id) ~ '[[:cntrl:]]' then
   raise exception 'Check the display name, username and Steam ID.';
 end if;
 -- A small, inline raster thumbnail avoids granting artwork bucket access.
 if p_avatar is not null then
   if octet_length(p_avatar)>32768 or p_avatar !~ '^data:image/jpeg;base64,/9j/[A-Za-z0-9+/]+=*$' then
     raise exception 'Invalid profile picture.';
   end if;
   photo=decode(substr(p_avatar,24),'base64');
   -- Browser JPEGs have a baseline or progressive 8-bit 160 x 160 frame.
   if octet_length(photo)<100 or right(encode(photo,'hex'),4)<>'ffd9'
      or encode(photo,'hex') !~ 'ffc[02]00110800a000a003' then
     raise exception 'Invalid profile picture.';
   end if;
 end if;
 insert into public.players(name,nickname,steam_id,dota_account_id,avatar_url)
 values(btrim(p_name),btrim(p_nickname),nullif(btrim(p_steam_id),''),p_dota_account_id,p_avatar)
 returning id into pid;
 return pid;
end; $$;
revoke all on function public.register_community_player(text,text,text,bigint,text) from public,anon;
grant execute on function public.register_community_player(text,text,text,bigint,text) to authenticated;

-- Existing leagues may have repeated nicknames. Do not re-key or rewrite them.
-- Serialize checks on new identities across both the RPC and Owner table writes.
-- The existing unique constraint independently enforces Dota account identity.
create function private.check_player_identity() returns trigger
language plpgsql security definer set search_path='' as $$
declare username text=private.player_identity_key(new.nickname);
 steam text=nullif(private.player_identity_key(new.steam_id),'');
begin
 if username='' or private.player_identity_key(new.name)='' then raise exception 'Enter a username and display name.'; end if;
 perform pg_advisory_xact_lock(61004,2);
 if (tg_op='INSERT' or new.nickname is distinct from old.nickname) and exists(
   select from public.players where id<>new.id and private.player_identity_key(nickname)=username
 ) then raise exception 'This username is already registered.' using errcode='23505'; end if;
 if steam is not null and (tg_op='INSERT' or new.steam_id is distinct from old.steam_id) and exists(
   select from public.players where id<>new.id and private.player_identity_key(steam_id)=steam
 ) then raise exception 'This Steam ID is already registered.' using errcode='23505'; end if;
 return new;
end; $$;
revoke all on function private.check_player_identity() from public,anon,authenticated;
create trigger player_identity before insert or update of nickname,steam_id on public.players
 for each row execute function private.check_player_identity();

create function private.audit_player_registration() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is not null then
   perform private.record_activity('Player created',null,null,
    jsonb_build_object('Player',new.id,'Username',new.nickname,'Display name',new.name,
      'Dota account ID',new.dota_account_id,'Picture included',new.avatar_url is not null));
 end if;
 return new;
end; $$;
revoke all on function private.audit_player_registration() from public,anon,authenticated;
create trigger audit_player_registration after insert on public.players
 for each row execute function private.audit_player_registration();

-- Use a fresh object and ID, never an overwrite. The existing insert guard
-- validates the Storage object and consumes the caller's reservation on update.
-- Existing path/slot constraints and the cleanup queue also apply to replacements.
create trigger replacement_object_required before update on public.match_screenshots
 for each row execute function private.check_screenshot_object();
create trigger queue_replaced_screenshot after update on public.match_screenshots
 for each row execute function private.queue_deleted_screenshot();

create function public.replace_match_screenshot(p_match_id uuid,p_old_id uuid,p_new_id uuid,p_path text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare replacement public.match_screenshots; dota text;
begin
 if not private.can_manage_matches() then raise exception 'Match access required.' using errcode='42501'; end if;
 if p_new_id is null or p_new_id=p_old_id or p_path is null or not private.screenshot_path_valid(p_path)
   or split_part(p_path,'/',2)<>p_match_id::text or split_part(split_part(p_path,'/',3),'.',1)<>p_new_id::text then
   raise exception 'Invalid replacement path.' using errcode='23514';
 end if;
 select dota_match_id into dota from public.matches where id=p_match_id for key share;
 if not found then raise exception 'Match no longer exists.'; end if;
 perform 1 from public.screenshot_cleanup where storage_path=p_path and prepared_by=auth.uid()
  and upload_pending and cleanup_after>now() for update;
 if not found then raise exception 'Reserve a new screenshot first.' using errcode='42501'; end if;
 update public.match_screenshots set id=p_new_id,storage_path=p_path,created_at=clock_timestamp()
  where id=p_old_id and match_id=p_match_id returning * into replacement;
 if not found then raise exception 'Screenshot changed. Refresh the gallery before replacing it.' using errcode='40001'; end if;
 perform private.record_activity('Screenshot replaced',p_match_id,dota,
  jsonb_build_object('Slot',replacement.sort_order,'Screenshot',jsonb_build_object('previous',p_old_id,'updated',p_new_id)));
 insert into private.match_attribution(match_id,updated_by,last_source) values(p_match_id,auth.uid(),'Screenshots')
 on conflict(match_id) do update set updated_by=excluded.updated_by,last_source=excluded.last_source;
 return to_jsonb(replacement);
end; $$;
revoke all on function public.replace_match_screenshot(uuid,uuid,uuid,text) from public,anon;
grant execute on function public.replace_match_screenshot(uuid,uuid,uuid,text) to authenticated;
notify pgrst,'reload schema';
commit;
