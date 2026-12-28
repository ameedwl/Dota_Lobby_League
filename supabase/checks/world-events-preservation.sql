-- SELECT only. Capture before and after in the same quiet window, before real sign-in.
-- These checksums detect row changes without returning private contents. They are not a backup.
with checks as (
 select 'players' as object_name, count(*) as rows_seen, md5(string_agg(h,'' order by h)) as checksum
 from (select md5(to_jsonb(t)::text) h from public.players t) rows
 union all
 select 'profiles' as object_name, count(*) as rows_seen, md5(string_agg(h,'' order by h)) as checksum
 from (select md5(to_jsonb(t)::text) h from public.profiles t) rows
 union all
 select 'matches' as object_name, count(*) as rows_seen, md5(string_agg(h,'' order by h)) as checksum
 from (select md5(to_jsonb(t)::text) h from public.matches t) rows
 union all
 select 'match_players' as object_name, count(*) as rows_seen, md5(string_agg(h,'' order by h)) as checksum
 from (select md5(to_jsonb(t)::text) h from public.match_players t) rows
 union all
 select 'match_bans' as object_name, count(*) as rows_seen, md5(string_agg(h,'' order by h)) as checksum
 from (select md5(to_jsonb(t)::text) h from public.match_bans t) rows
 union all
 select 'match_replays' as object_name, count(*) as rows_seen, md5(string_agg(h,'' order by h)) as checksum
 from (select md5(to_jsonb(t)::text) h from public.match_replays t) rows
 union all
 select 'match_screenshots' as object_name, count(*) as rows_seen, md5(string_agg(h,'' order by h)) as checksum
 from (select md5(to_jsonb(t)::text) h from public.match_screenshots t) rows
 union all
 select 'match_activity' as object_name, count(*) as rows_seen, md5(string_agg(h,'' order by h)) as checksum
 from (select md5(to_jsonb(t)::text) h from public.match_activity t) rows
 union all
 select 'reward_rolls' as object_name, count(*) as rows_seen, md5(string_agg(h,'' order by h)) as checksum
 from (select md5(to_jsonb(t)::text) h from public.reward_rolls t) rows
 union all
 select 'reward_reroll_credits' as object_name, count(*) as rows_seen, md5(string_agg(h,'' order by h)) as checksum
 from (select md5(to_jsonb(t)::text) h from public.reward_reroll_credits t) rows
 union all
 select 'reward_system_settings' as object_name, count(*) as rows_seen, md5(string_agg(h,'' order by h)) as checksum
 from (select md5(to_jsonb(t)::text) h from public.reward_system_settings t) rows
 union all
 select 'reward_admin_audit' as object_name, count(*) as rows_seen, md5(string_agg(h,'' order by h)) as checksum
 from (select md5(to_jsonb(t)::text) h from public.reward_admin_audit t) rows
 union all
 select 'reward_catalog' as object_name, count(*) as rows_seen, md5(string_agg(h,'' order by h)) as checksum
 from (select md5(to_jsonb(t)::text) h from public.reward_catalog t) rows
 union all
 select 'player_universes' as object_name, count(*) as rows_seen, md5(string_agg(h,'' order by h)) as checksum
 from (select md5(to_jsonb(t)::text) h from public.player_universes t) rows
 union all
 select 'league_settings' as object_name, count(*) as rows_seen, md5(string_agg(h,'' order by h)) as checksum
 from (select md5(to_jsonb(t)::text) h from public.league_settings t) rows
 union all
 select 'private.match_attribution' as object_name, count(*) as rows_seen, md5(string_agg(h,'' order by h)) as checksum
 from (select md5(to_jsonb(t)::text) h from private.match_attribution t) rows
 union all
 select 'private.replay_accounts' as object_name, count(*) as rows_seen, md5(string_agg(h,'' order by h)) as checksum
 from (select md5(to_jsonb(t)::text) h from private.replay_accounts t) rows
 union all
 select 'screenshot_cleanup' as object_name, count(*) as rows_seen, md5(string_agg(h,'' order by h)) as checksum
 from (select md5(to_jsonb(t)::text) h from public.screenshot_cleanup t) rows
 union all
 select 'hero_catalog' as object_name, count(*) as rows_seen, md5(string_agg(h,'' order by h)) as checksum
 from (select md5(to_jsonb(t)::text) h from public.hero_catalog t) rows
 union all
 select 'staff auth ids', count(*), md5(string_agg(u.id::text||p.role,'' order by u.id))
 from public.profiles p join auth.users u on u.id=p.id where p.role in ('admin','match_manager')
 union all
 select 'staff with Discord identity',count(*),null from public.profiles p
 where p.role in ('admin','match_manager') and exists(select from auth.identities i where i.user_id=p.id and i.provider='discord')
 union all
 select 'Owner count', count(*),null from public.profiles where role='admin'
 union all
 select 'Managers', count(*),null from public.profiles where role='match_manager'
 union all
 select 'hook public schema usage',has_schema_privilege('supabase_auth_admin','public','usage')::int,null
)
select * from checks order by object_name;
