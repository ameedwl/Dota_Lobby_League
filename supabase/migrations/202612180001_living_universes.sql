-- Apply once after 202610160001. Does not change the league's match or reward RPCs.
begin;

create table public.player_universes (
 player_id uuid primary key references public.players on delete cascade,
 persona boolean not null default false,
 hero integer,
 previous integer,
 generation integer not null default 0,
 revision integer not null default 0,
 settings jsonb,
 constraint valid_settings check (settings is null or (
   jsonb_typeof(settings)='object' and pg_column_size(settings)<4096
   and settings ?& array['mode','realm','auto','generation','effect','intensity','title','accent',
     'desktopX','desktopY','mobileX','mobileY','banner','emblem']
   and (settings->>'mode') in ('custom','evolving','permanent')
   and settings->>'realm' ~ '^[a-z]{1,32}$'
   and settings->>'accent' ~ '^(#[0-9a-fA-F]{6})?$'
   and length(settings->>'title')<=48
   and jsonb_typeof(settings->'auto')='boolean'
   and (settings->>'effect') in ('auto','still','embers','runes','leaves','shadows','stars','storm','tide','mist')
   and (settings->>'intensity')::int between 0 and 100
   and (settings->>'desktopX')::int between 0 and 100
   and (settings->>'desktopY')::int between 0 and 100
   and (settings->>'mobileX')::int between 0 and 100
   and (settings->>'mobileY')::int between 0 and 100
   and ((settings->>'banner') is null or settings->>'banner' ~ ('^'||player_id||'/banner/[a-f0-9-]{36}\.webp$'))
   and ((settings->>'emblem') is null or settings->>'emblem' ~ ('^'||player_id||'/emblem/[a-f0-9-]{36}\.webp$'))
 ) is true)
);
create unique index single_knight on public.player_universes(persona) where persona;
alter table public.player_universes enable row level security;
revoke all on public.player_universes from public, anon, authenticated;
grant select on public.player_universes to anon,authenticated;
create policy universe_public on public.player_universes for select to anon,authenticated using (true);

-- The account number is used once to bind the persona to a permanent UUID.
-- A renamed player or a later Steam ID edit cannot move that binding.
insert into public.player_universes(player_id,persona)
 select id,coalesce(dota_account_id=1268324585,false) from public.players;

do $$
declare linked uuid; historical uuid;
begin
 select player_id into linked from public.player_universes where persona;
 -- Verified Dire Medusa in the 40 Minutes in the Dark tribute.
 select player_id into historical from public.match_players
 where match_id='34fa3a02-c5c4-40d0-bf0d-43ce77513e7b' and team='dire' and hero_id=94;
 if linked is null and historical is not null then
   if exists(select 1 from public.players where id=historical and dota_account_id is not null) then
     raise exception 'Check the Dota account mapping for the permanent persona.';
   end if;
   update public.player_universes set persona=true where player_id=historical;
 elsif linked is not null and historical is not null and linked<>historical then
   raise exception 'Permanent persona identifiers disagree. Verify the account mapping.';
 end if;
end $$;

create function private.initialize_universe() returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into public.player_universes(player_id) values(new.id) on conflict do nothing;
 if new.dota_account_id=1268324585 and not exists(select 1 from public.player_universes where persona) then
   update public.player_universes set persona=true,settings=null,revision=revision+1 where player_id=new.id;
 end if;
 return new;
end $$;
revoke all on function private.initialize_universe() from public,anon,authenticated;
create trigger initialize_universe after insert or update of dota_account_id on public.players
 for each row execute function private.initialize_universe();

-- The row lock serializes competing corrections. Only complete, unique drafts count.
create function private.refresh_universe(pid uuid) returns void language plpgsql security definer set search_path='' as $$
declare incumbent int; leader int; margin int;
begin
 select hero into incumbent from public.player_universes where player_id=pid for update;
 if not found then return; end if;
 with counts as (
   select p.hero_id,count(*)::int as games from public.match_players p
   where p.player_id=pid and p.hero_id is not null and exists (
     select 1 from public.match_players t where t.match_id=p.match_id
     having count(*)=10 and count(distinct t.hero_id)=10
   ) group by p.hero_id
 )
 select hero_id,games-coalesce((select games from counts where hero_id=incumbent),0)
 into leader,margin from counts order by games desc,hero_id limit 1;
 if leader is distinct from incumbent and (incumbent is null or leader is null or margin>=3) then
   update public.player_universes set hero=leader,previous=incumbent,generation=generation+1 where player_id=pid;
 end if;
end $$;
revoke all on function private.refresh_universe(uuid) from public,anon,authenticated;
select private.refresh_universe(player_id) from public.player_universes order by player_id;

-- Defer until save_match has finished replacing all ten slots, including on edits.
create function private.on_universe_change() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op <> 'INSERT' then perform private.refresh_universe(old.player_id); end if;
 if tg_op='INSERT' or (tg_op='UPDATE' and new.player_id<>old.player_id) then
   perform private.refresh_universe(new.player_id);
 end if;
 return null;
end $$;
revoke all on function private.on_universe_change() from public,anon,authenticated;
create constraint trigger refresh_universe after insert or update or delete on public.match_players
 deferrable initially deferred for each row execute function private.on_universe_change();

-- Admin writes only through this revision-checked function. Never trust a client role.
create function public.save_profile_appearance(p_player uuid,p_revision integer,p_settings jsonb)
 returns void language plpgsql security definer set search_path='' as $$
declare path text;
begin
 if not private.is_admin() then raise exception 'Administrator access required.' using errcode='42501'; end if;
 foreach path in array array[p_settings->>'banner',p_settings->>'emblem'] loop
   if path is not null and not exists(
     select 1 from storage.objects where bucket_id='profile-art' and name=path
   ) then raise exception 'Artwork is missing.' using errcode='23514'; end if;
 end loop;
 update public.player_universes set settings=p_settings,revision=revision+1
 where player_id=p_player and revision=p_revision and
   (p_settings is null or (p_settings->>'generation')::integer=generation);
 if not found then raise exception 'Appearance changed. Reopen the editor.' using errcode='40001'; end if;
end $$;
revoke all on function public.save_profile_appearance(uuid,integer,jsonb) from public,anon;
grant execute on function public.save_profile_appearance(uuid,integer,jsonb) to authenticated;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 values('profile-art','profile-art',true,5242880,array['image/webp']);
create policy art_public on storage.objects for select to anon,authenticated using (bucket_id='profile-art');
create policy art_insert on storage.objects for insert to authenticated
 with check(bucket_id='profile-art' and (select private.is_admin()));
create policy art_delete on storage.objects for delete to authenticated
 using(bucket_id='profile-art' and (select private.is_admin()));
-- Guard even if other buckets have broad permissive policies. Assets are immutable.
create policy art_insert_guard on storage.objects as restrictive for insert to authenticated
 with check(bucket_id<>'profile-art' or ((select private.is_admin())
   and name ~ '^[a-f0-9-]{36}/(banner|emblem)/[a-f0-9-]{36}\.webp$'
   and exists(select 1 from public.players p where p.id::text=split_part(storage.objects.name,'/',1))));
create policy art_delete_guard on storage.objects as restrictive for delete to authenticated
 using(bucket_id<>'profile-art' or ((select private.is_admin()) and not exists(
   select 1 from public.player_universes u where storage.objects.name in (u.settings->>'banner',u.settings->>'emblem')
 )));
create policy art_update_guard on storage.objects as restrictive for update to authenticated,anon
 using(bucket_id<>'profile-art') with check(bucket_id<>'profile-art');
create policy art_anon_insert on storage.objects as restrictive for insert to anon with check(bucket_id<>'profile-art');
create policy art_anon_delete on storage.objects as restrictive for delete to anon using(bucket_id<>'profile-art');

-- Add the state to the same atomic, read-only snapshot used by background polling.
alter function public.league_snapshot() rename to league_snapshot_before_universes;
create function public.league_snapshot() returns jsonb language sql stable security invoker set search_path='' as $$
 select public.league_snapshot_before_universes() || jsonb_build_object(
   'universes',coalesce((select jsonb_object_agg(u.player_id,to_jsonb(u)-'player_id') from public.player_universes u),'{}'::jsonb)
 )
$$;
revoke all on function public.league_snapshot() from public;
grant execute on function public.league_snapshot() to anon,authenticated;
notify pgrst,'reload schema';
commit;
