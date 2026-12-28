-- Run once after 202612260001_world_events.sql.
begin;
set local lock_timeout = '5s';

-- No FK to a live event or account. Audit history survives their removal.
create table private.world_deletions (
  event uuid primary key,
  name text not null,
  status text not null check (status in ('draft','cancelled')),
  version integer not null,
  actor uuid not null,
  deleted_at timestamptz not null default clock_timestamp(),
  activity jsonb not null
);
alter table private.world_deletions enable row level security;
revoke all on private.world_deletions from public, anon, authenticated;

create function public.delete_world_event(p_event uuid, p_version integer, p_confirm_name text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  e private.worlds;
begin
  if private.is_admin() is not true then
    raise exception 'Owner required.' using errcode='42501';
  end if;
  -- Hold the staff role and the same event lock used by world_action and recount.
  perform 1 from public.profiles where id=auth.uid() and role='admin' for share;
  if not found then raise exception 'Owner required.' using errcode='42501'; end if;
  select * into e from private.worlds where id=p_event for update;
  if not found then raise exception 'Event no longer exists. Refresh the list.'; end if;
  if p_version is distinct from e.version or p_confirm_name is distinct from e.name then
    raise exception 'Event changed. Refresh and confirm deletion again.';
  end if;

  -- A detached game or a corrected result must not erase evidence of play.
  if exists (select from private.world_games where event=e.id)
     or exists (select from private.world_honors where event=e.id)
     or exists (select from private.world_log where event=e.id
                and action in ('record','attach','detach','completed')) then
    raise exception 'Events with match history or awarded honors cannot be deleted.';
  end if;
  if e.status not in ('draft','cancelled') then
    raise exception 'Only draft or cancelled events can be deleted.';
  end if;

  -- Archive the audit trail separately from the identity audit (event IS NULL).
  insert into private.world_deletions(event,name,status,version,actor,activity)
  select e.id,e.name,e.status,e.version,auth.uid(),
         coalesce(jsonb_agg(to_jsonb(l) order by l.id),'[]'::jsonb)
  from private.world_log l where l.event=e.id;

  delete from private.world_log where event=e.id;
  delete from private.world_entries where event=e.id;
  -- Proposed teams, locks and ratings live on this row. Game and honor FKs
  -- remain restrictive, so unexpected references abort the entire transaction.
  delete from private.worlds where id=e.id;
  return e.id;
end $$;

revoke all on function public.delete_world_event(uuid,integer,text) from public,anon,authenticated;
grant execute on function public.delete_world_event(uuid,integer,text) to authenticated;
notify pgrst, 'reload schema';
commit;
