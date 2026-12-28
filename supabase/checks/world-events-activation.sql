-- Read only. Run as postgres after the migration, before sign-in or event activity.
-- All fields must be true. This checks readiness, not selection of the hook in Auth.
with event_tables as (
  select unnest(array[
    'private.discord_links'::regclass, 'private.discord_requests'::regclass,
    'private.worlds'::regclass, 'private.world_entries'::regclass,
    'private.world_log'::regclass, 'private.world_games'::regclass,
    'private.world_honors'::regclass, 'public.exhibitions'::regclass
  ]) as relation
)
select
  has_schema_privilege('supabase_auth_admin','public','usage')
    and has_function_privilege('supabase_auth_admin','public.world_staff_auth_guard(jsonb)','execute') as auth_can_call,
  not has_function_privilege('anon','public.world_staff_auth_guard(jsonb)','execute')
    and not has_function_privilege('authenticated','public.world_staff_auth_guard(jsonb)','execute') as clients_denied,
  exists (select from pg_trigger where tgrelid='public.profiles'::regclass
    and tgname='world_staff_assignment' and tgenabled in ('O','A')
    and tgfoid='private.world_staff_assignment()'::regprocedure) as promotion_guard_enabled,
  (select count(*)=8 and bool_and(c.relrowsecurity)
    from event_tables e join pg_class c on c.oid=e.relation) as rls_enabled,
  not exists (select from private.discord_links)
    and not exists (select from private.discord_requests)
    and not exists (select from private.worlds)
    and not exists (select from private.world_entries)
    and not exists (select from private.world_log)
    and not exists (select from private.world_games)
    and not exists (select from private.world_honors)
    and not exists (select from public.exhibitions) as all_eight_empty,
  (select count(*)=1 from public.profiles where role='admin')
    and not exists (select from public.profiles p where p.role in ('admin','match_manager')
      and (not exists (select from auth.users u where u.id=p.id)
        or exists (select from auth.identities i where i.user_id=p.id and i.provider='discord'))) as staff_ready;
