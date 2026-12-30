-- Run after the migration and production deployment. Requires Vault, pg_cron and pg_net.
begin;
do $$ begin
 if not exists(select from vault.decrypted_secrets where name='lobby_discord_worker'
               and length(decrypted_secret)>=32) then raise exception 'Set the worker secret in Vault first'; end if;
end $$;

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
revoke all on function private.wake_discord() from public,anon,authenticated,service_role;
select cron.schedule('lobby-discord','15 seconds','select private.wake_discord()');
-- Bound scheduler history on small projects. Never touch another job's rows.
select cron.schedule('lobby-discord-history','17 3 * * *',$job$
 delete from cron.job_run_details where jobid in
 (select jobid from cron.job where jobname in ('lobby-discord','lobby-discord-history'))
 and end_time<now()-interval '3 days'
$job$);
commit;
