-- Lobby Legends / World Events. One SELECT, no writes and no application RPC calls.
-- Compare the 14 findings against ameedwl/Dota_Lobby_League main 6c3c799.
-- No credentials, user records or function source are returned.
-- For the two private relations the comparison holds RLS enabled at false
-- and reports the actual enable bit separately. FORCE RLS remains in the comparison.
with reference(item,sig,trigger_definition) as (values
 ('function public.save_match(jsonb, boolean, timestamp with time zone)','296193864f0dd6d7203762a20a745d33',null),
 ('function public.request_match_correction(uuid, text)','a5f137009615571b59e3b8458e30a26c',null),
 ('function private.player_identity_key(text)','ae5a9db40a854f2e64d0c9740db51601',null),
 ('function public.register_community_player(text, text, text, bigint, text)','7a3966d35167507ff656bf0e13ad938b',null),
 ('function private.check_player_identity()','fad4ef228102f0f288f851e3a6b06889',null),
 ('function private.audit_player_registration()','75d13312190b427b081e0fe1434f78ec',null),
 ('function public.replace_match_screenshot(uuid, uuid, uuid, text)','859860338628acbcfd2d70a08e10222e',null),
 ('relation private.match_attribution','6d294ad38e22338085e99d7a9cc944db',null),
 ('relation private.replay_accounts','fcf41289804656bf289299ae18cbea26',null),
 ('trigger public.players.audit_player_registration','734232d31712d80dbb3d58605be9ef06','CREATE TRIGGER audit_player_registration AFTER INSERT ON public.players FOR EACH ROW EXECUTE FUNCTION private.audit_player_registration()'),
 ('trigger public.players.player_identity','9ea41dfd1d13a771546bc85e02877cb1','CREATE TRIGGER player_identity BEFORE INSERT OR UPDATE OF nickname, steam_id ON public.players FOR EACH ROW EXECUTE FUNCTION private.check_player_identity()'),
 ('trigger public.match_screenshots.queue_replaced_screenshot','7e1238321f75f4dbc09d10703f1edb90','CREATE TRIGGER queue_replaced_screenshot AFTER UPDATE ON public.match_screenshots FOR EACH ROW EXECUTE FUNCTION private.queue_deleted_screenshot()'),
 ('trigger public.match_screenshots.replacement_object_required','fbff9cf2e17045a5acc0f286e76e5ef8','CREATE TRIGGER replacement_object_required BEFORE UPDATE ON public.match_screenshots FOR EACH ROW EXECUTE FUNCTION private.check_screenshot_object()')
), actual(item,sig) as (
select 'function '||n.nspname||'.'||p.proname||'('||oidvectortypes(p.proargtypes)||')' as item,
 md5(replace(p.prosrc,chr(13),'')||'|'||p.prosecdef::text||'|'||p.provolatile::text||'|'||
 coalesce(array_to_string(p.proconfig,','),'')||'|'||pg_get_function_result(p.oid)||'|'||
 has_function_privilege('anon',p.oid,'execute')::text||'|'||has_function_privilege('authenticated',p.oid,'execute')::text) sig
 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname in ('public','private') and p.prokind='f'
 and not exists(select from pg_depend d where d.classid='pg_proc'::regclass and d.objid=p.oid and d.deptype='e')
union all
 select 'policy '||schemaname||'.'||tablename||'.'||policyname,
 md5(concat_ws('|',permissive,cmd,roles::text,qual,with_check))
 from pg_policies where schemaname in ('public','private') or (schemaname='storage' and tablename='objects')
union all
 select 'relation '||n.nspname||'.'||c.relname,
 md5(concat_ws('|',c.relkind,false,c.relforcerowsecurity,
 (select string_agg(concat_ws(':',a.attname,format_type(a.atttypid,a.atttypmod),a.attnotnull,
 has_column_privilege('anon',c.oid,a.attnum,'select'),has_column_privilege('authenticated',c.oid,a.attnum,'select'),
 has_column_privilege('authenticated',c.oid,a.attnum,'insert'),has_column_privilege('authenticated',c.oid,a.attnum,'update')),',' order by a.attname)
 from pg_attribute a where a.attrelid=c.oid and a.attnum>0 and not a.attisdropped),
 has_table_privilege('authenticated',c.oid,'delete'),has_table_privilege('anon',c.oid,'delete'),
 has_any_column_privilege('anon',c.oid,'insert,update')))
 from pg_class c join pg_namespace n on n.oid=c.relnamespace
 where n.nspname in ('public','private') and c.relkind in ('r','p','m','v')
union all
 select 'trigger '||n.nspname||'.'||c.relname||'.'||t.tgname,
 md5(concat_ws('|',p.proname,t.tgtype,t.tgenabled,t.tgdeferrable,t.tginitdeferred))
 from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace
 join pg_proc p on p.oid=t.tgfoid
 where not t.tgisinternal and (n.nspname in ('public','private') or (n.nspname='auth' and c.relname='users' and t.tgname='auth_user_profile'))
), checked as (
 select r.item,
 case when a.item is null then 'MISSING'
      when a.sig<>r.sig then 'DIFFERENT - inspect definition, shape or permissions'
      when r.trigger_definition is not null and r.trigger_definition is distinct from pg_get_triggerdef(t.oid) then 'TRIGGER DEFINITION DIFFERS'
      when c.oid is not null and (has_any_column_privilege('anon',c.oid,'select,insert,update,references')
          or has_any_column_privilege('authenticated',c.oid,'select,insert,update,references')
          or has_table_privilege('anon',c.oid,'delete,truncate,trigger')
          or has_table_privilege('authenticated',c.oid,'delete,truncate,trigger')) then 'REVIEW PRIVATE GRANTS'
      when c.oid is not null and c.relrowsecurity then 'RLS ENABLED ONLY IN ORIGINAL COMPARISON'
      when c.oid is not null then 'MATCHES OLD BASELINE NOW'
      else 'MATCHES DIRECT EDITS BASELINE' end as finding,
 case when c.oid is not null then jsonb_build_object(
   'rls',c.relrowsecurity,'forced',c.relforcerowsecurity,'owner',pg_get_userbyid(c.relowner),
   'policies',(select count(*) from pg_policy pol where pol.polrelid=c.oid),
   'columns',(select jsonb_object_agg(attname,format_type(atttypid,atttypmod)) from pg_attribute where attrelid=c.oid and attnum>0 and not attisdropped))
 when p.oid is not null then jsonb_build_object('owner',pg_get_userbyid(p.proowner),'definer',p.prosecdef,
    'anon',has_function_privilege('anon',p.oid,'execute'),'authenticated',has_function_privilege('authenticated',p.oid,'execute'),
    'body_digest',md5(replace(p.prosrc,chr(13),'')),'arg_names',p.proargnames)
 else jsonb_build_object('enabled',t.tgenabled,'target',t.tgfoid::regprocedure::text) end as detail
 from reference r left join actual a using(item)
 left join pg_class c on c.relnamespace=to_regnamespace('private') and r.item='relation private.'||c.relname
 left join pg_trigger t on not t.tgisinternal and r.item='trigger public.'||split_part(r.item,'.',2)||'.'||t.tgname
   and t.tgrelid=to_regclass(case when r.item like 'trigger %' then 'public.'||split_part(r.item,'.',2) end)
 left join pg_proc p on p.oid=to_regprocedure(case when r.item like 'function %' then substr(r.item,10) end)
), auto_rls as (
 select 'function public.rls_auto_enable()' as item,
 case when p.oid is null then 'MISSING'
      when p.prorettype<>'event_trigger'::regtype then 'UNEXPECTED RETURN TYPE'
      when not exists(select from pg_event_trigger e where e.evtfoid=p.oid and e.evtenabled in ('O','A')) then 'NO ACTIVE ORIGIN EVENT TRIGGER'
      else 'INSPECT ACTIVE DDL HOOK' end as finding,
 jsonb_build_object('owner',pg_get_userbyid(p.proowner),'definer',p.prosecdef,'settings',p.proconfig,
    'body_digest',md5(replace(p.prosrc,chr(13),'')),
    'mentions_private',p.prosrc ilike '%private%',
    'mentions_public',p.prosrc ilike '%public%',
    'mentions_enable_rls',p.prosrc ilike '%enable row level security%',
    'event_triggers',(select jsonb_agg(jsonb_build_object('event',e.evtevent,'enabled',e.evtenabled,'tags',e.evttags)) from pg_event_trigger e where e.evtfoid=p.oid)
 ) as detail
 from (values (to_regprocedure('public.rls_auto_enable()'))) as f(id)
 left join pg_proc p on p.oid=f.id
)
select * from checked union all select * from auto_rls order by item;
