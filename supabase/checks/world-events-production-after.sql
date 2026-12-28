-- after World Events. Read-only. Lobby Legends, main 6c3c799 + private RLS + Supabase Studio hook.
-- The hook is an event trigger, checked separately for its binding and configuration.
-- Its signature here is the body digest. Other functions include client execute permissions.
-- Only metadata digests and object names are used. Investigate ANY differences.
-- Differences in server versions, schema search paths or default grants can require review.
with actual(item,sig) as (
select 'function '||n.nspname||'.'||p.proname||'('||oidvectortypes(p.proargtypes)||')' as item,
 case when p.oid=to_regprocedure('public.rls_auto_enable()') then md5(replace(p.prosrc,chr(13),'')) else
 md5(replace(p.prosrc,chr(13),'')||'|'||p.prosecdef::text||'|'||p.provolatile::text||'|'||
 coalesce(array_to_string(p.proconfig,','),'')||'|'||pg_get_function_result(p.oid)||'|'||
 has_function_privilege('anon',p.oid,'execute')::text||'|'||has_function_privilege('authenticated',p.oid,'execute')::text) end sig
 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname in ('public','private') and p.prokind='f'
 and not exists(select from pg_depend d where d.classid='pg_proc'::regclass and d.objid=p.oid and d.deptype='e')
union all
 select 'policy '||schemaname||'.'||tablename||'.'||policyname,
 md5(concat_ws('|',permissive,cmd,roles::text,qual,with_check))
 from pg_policies where schemaname in ('public','private') or (schemaname='storage' and tablename='objects')
union all
 select 'relation '||n.nspname||'.'||c.relname,
 md5(concat_ws('|',c.relkind,c.relrowsecurity,c.relforcerowsecurity,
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
), expected(item,sig) as (values
 ('function private.audit_match_deletion()','36873ee5bcf6c2821f6759326f1a360e'),
 ('function private.audit_player_registration()','75d13312190b427b081e0fe1434f78ec'),
 ('function private.audit_screenshot()','a6cd2bcaac3898baeaeaf757178ca17f'),
 ('function private.can_cleanup_screenshot(text)','fc11afbb62eb554535cb0a3ba3a884f4'),
 ('function private.can_manage_matches()','4752f0342e200f16bc37418ae90338f1'),
 ('function private.can_upload_screenshot(text)','4d1d0f25bff1eb09aaaab594503b29dd'),
 ('function private.check_heroes()','96bd5f22c935f2f7f93f542b08a17f6a'),
 ('function private.check_match()','946d9bf18f689af54a83d9d83f694a9c'),
 ('function private.check_player_identity()','fad4ef228102f0f288f851e3a6b06889'),
 ('function private.check_replay_value(jsonb, jsonb, jsonb, text)','a7a7a47ea369efc12e83c778269693e9'),
 ('function private.check_screenshot_object()','5c60646b0860e104219cbe73232bf21a'),
 ('function private.choose_reward(text)','0e9b2c2007d672d9c73f3859f24ef970'),
 ('function private.create_profile()','dd204960e862a79b309ad52faf0aeab5'),
 ('function private.initialize_universe()','c237546c97ca12f0b95d5dce3656a530'),
 ('function private.is_admin()','831075e748ffb750ca863a1cbc81b080'),
 ('function private.lock_match()','4e928fcc9af40c2270026db99ba61622'),
 ('function private.lock_reward_history()','5d1e52ca80ac8558ef1bcadfabc7389a'),
 ('function private.match_state(uuid)','56436c89d9ee0dba261fb82a3f4cf027'),
 ('function private.on_universe_change()','c9f2d00f8e90176e1e24f1a60e00b6ea'),
 ('function private.pending_screenshot(text)','92405c1c403fe1ab9c9b67aa7b915ac5'),
 ('function private.player_identity_key(text)','ae5a9db40a854f2e64d0c9740db51601'),
 ('function private.process_new_match_rewards()','06648e80c9f3d3818641577d076e6942'),
 ('function private.queue_deleted_screenshot()','114a9d0f4c4b10177813b29ae4a1d9a1'),
 ('function private.record_activity(text, uuid, text, jsonb)','b3bf82b273adb7873eb8aa54e46bebeb'),
 ('function private.refresh_universe(uuid)','3f2fe5f33d26242cb96b21a3bf4677a7'),
 ('function private.replay_schema()','46f423e2a1717fa3f13e52ac67e7cf8d'),
 ('function private.screenshot_path_valid(text)','39707bca0a561a060257b8c236068829'),
 ('function private.touch_match()','0085250e56233aa685c0ee7f1d688979'),
 ('function private.track_match(uuid, text, jsonb, boolean)','44bb63fa549b8b70d00485819ca76dee'),
 ('function private.world_check_line(private.worlds)','47536345e17e2458249a502d132a28f4'),
 ('function private.world_discord()','75fc1bb3eaee103c3574561aafb996a8'),
 ('function private.world_edited()','8c201245bb245ebbff75b6502d6fc93e'),
 ('function private.world_log_line(private.worlds, text)','a0935121cb86ddd4c749301d3d8fa445'),
 ('function private.world_method(text)','36913e0f43c3a39bf8b6bdb38584e456'),
 ('function private.world_ratings(uuid)','f23bd8da4b88b83ffa19f155736bb619'),
 ('function private.world_recount(uuid)','502f543123d911c82ae58a9a72e4d4f6'),
 ('function private.world_roster(uuid)','d8141712a01c5f2b03e8549222e40f1d'),
 ('function private.world_solve(jsonb, jsonb, text)','1ba118b7a2e2ffe0fcf1fb1b1779575c'),
 ('function private.world_staff_assignment()','71a0d3983b2a673916a02cf7018f205e'),
 ('function public.cancel_reward(uuid, text)','7cc94825bd2709e63282e7fd3d1f05cf'),
 ('function public.complete_screenshot_cleanup(text)','1d6335754a4c01013696ed16d9ddee57'),
 ('function public.configure_reward(uuid, jsonb)','1a57e018161df4b3fbc16246b56b34ab'),
 ('function public.discard_screenshot_upload(text)','239eeaf0908f2db6ba731cfb9436f555'),
 ('function public.grant_reward_roll(uuid, text, uuid)','a8591e8c77a8e9b69ca5e26661b8f4e4'),
 ('function public.import_replay(uuid, jsonb, jsonb, boolean, timestamp with time zone, boolean, boolean, uuid, uuid, text)','8cfea2fa27c5efc98e159774fa9a8bcc'),
 ('function public.league_accounts()','faa59ae88d163344296130a539753135'),
 ('function public.league_before_worlds()','92252aca0657bad25dbef46f15564a8e'),
 ('function public.league_snapshot()','b7f95be594159b03c7239775388cebde'),
 ('function public.league_snapshot_before_universes()','1250717846009a19d80f73ddeba58210'),
 ('function public.match_credits(uuid)','887e55df0c679c35c5f3e824188188dd'),
 ('function public.prepare_screenshot_upload(text)','99f176df822c1174f08d87cceae73eae'),
 ('function public.register_community_player(text, text, text, bigint, text)','7a3966d35167507ff656bf0e13ad938b'),
 ('function public.replace_match_screenshot(uuid, uuid, uuid, text)','859860338628acbcfd2d70a08e10222e'),
 ('function public.request_match_correction(uuid, text)','a5f137009615571b59e3b8458e30a26c'),
 ('function public.reroll_reward(uuid, integer, uuid)','ec13fcda4ac34601873ff5334bcb5b83'),
 ('function public.reset_reward_configuration(uuid, integer, uuid)','529f51437cc07c526f1bf5f651ac87b8'),
 ('function public.reward_streaks()','f94092ff5ec6c33279cf54ba80a5fafd'),
 ('function public.rls_auto_enable()','99be20677b456ea8d3be47bdd44fb369'),
 ('function public.roll_reward(uuid)','102cd3c82c24a7353b38aad31d725a3b'),
 ('function public.save_match(jsonb, boolean, timestamp with time zone)','296193864f0dd6d7203762a20a745d33'),
 ('function public.save_profile_appearance(uuid, integer, jsonb)','af94b6bb9db7ab78fded0f1cfee9c2bc'),
 ('function public.set_match_manager(uuid, boolean)','ab76018e8d32f685c3bed3692bd210e9'),
 ('function public.use_birthday_reroll(uuid, uuid, integer, uuid)','26ce81bf54e6283abf73a3de6e4aa6ca'),
 ('function public.world_action(text, uuid, jsonb)','8e654f138c953170ff520969fd791195'),
 ('function public.world_read(uuid, boolean)','416015a980344e711ce7fedcdc459240'),
 ('function public.world_staff_auth_guard(jsonb)','e7afef5001a024aac16f67b3055da3f6'),
 ('policy public.exhibitions.exhibition_ids','d991880100152255b1d26d1331196761'),
 ('policy public.hero_catalog.public_hero_catalog','c8ac5332f374a47df39d11e959fd9007'),
 ('policy public.league_settings.admin_settings','3b31b6c317e574d9a5e74e7d6d3c5e39'),
 ('policy public.league_settings.public_settings','c8ac5332f374a47df39d11e959fd9007'),
 ('policy public.match_activity.read_activity','237886462911d72104bffb93dd4a8b0d'),
 ('policy public.match_bans.admin_match_bans','3b31b6c317e574d9a5e74e7d6d3c5e39'),
 ('policy public.match_bans.public_match_bans','c8ac5332f374a47df39d11e959fd9007'),
 ('policy public.match_players.admin_participation','3b31b6c317e574d9a5e74e7d6d3c5e39'),
 ('policy public.match_players.public_participation','c8ac5332f374a47df39d11e959fd9007'),
 ('policy public.match_replays.replay_public','c8ac5332f374a47df39d11e959fd9007'),
 ('policy public.match_screenshots.screenshots_admin_delete','c888bdd7cfe84be4f2330239f84feed6'),
 ('policy public.match_screenshots.screenshots_admin_insert','7b50585b761317466cbb4150b35c6743'),
 ('policy public.match_screenshots.screenshots_public_read','c8ac5332f374a47df39d11e959fd9007'),
 ('policy public.matches.admin_matches','3b31b6c317e574d9a5e74e7d6d3c5e39'),
 ('policy public.matches.public_matches','c8ac5332f374a47df39d11e959fd9007'),
 ('policy public.player_universes.universe_public','c8ac5332f374a47df39d11e959fd9007'),
 ('policy public.players.admin_players','3b31b6c317e574d9a5e74e7d6d3c5e39'),
 ('policy public.players.public_players','c8ac5332f374a47df39d11e959fd9007'),
 ('policy public.profiles.own_profile','3c3432191e8ac6792ffec26e224925bd'),
 ('policy public.profiles.staff_password_only','b3ff5a24e30fde70d745e91acc3f2c42'),
 ('policy public.reward_admin_audit.admin_reward_audit_read','76cb61821ffc35e90d34131816857025'),
 ('policy public.reward_catalog.public_reward_catalog','c8ac5332f374a47df39d11e959fd9007'),
 ('policy public.reward_reroll_credits.public_reroll_credit_read','c8ac5332f374a47df39d11e959fd9007'),
 ('policy public.reward_rolls.public_reward_rolls','c8ac5332f374a47df39d11e959fd9007'),
 ('policy public.reward_system_settings.public_reward_settings','c8ac5332f374a47df39d11e959fd9007'),
 ('policy public.screenshot_cleanup.screenshot_cleanup_admin_read','68e69ed78d24ae31b9b58222688fdf50'),
 ('policy storage.objects.art_anon_delete','ef88485a9136f093bbda67c82285614f'),
 ('policy storage.objects.art_anon_insert','cf50fb5cbed842f702a3799ae60371ed'),
 ('policy storage.objects.art_delete','b21d9cdadb5f31a9c842bc28f710f5e5'),
 ('policy storage.objects.art_delete_guard','65c2861fedd56ba453b58b34e8e635ae'),
 ('policy storage.objects.art_insert','4a0d1bf5e94d78b037d18818910d2c1e'),
 ('policy storage.objects.art_insert_guard','398fffccf82050b28a579036dd4bc1b3'),
 ('policy storage.objects.art_public','06db2feece9e5fc83154c421df7cb44b'),
 ('policy storage.objects.art_update_guard','875c3cf58f6cca76f36f7982f59a68c7'),
 ('policy storage.objects.match_screenshots_storage_anon_delete_guard','5ce0c493e1069d7cedc8af11cc634886'),
 ('policy storage.objects.match_screenshots_storage_anon_insert_guard','777cf5f6c9e05e3d244c81d459874724'),
 ('policy storage.objects.match_screenshots_storage_anon_update_guard','8433d351c4c8e5601376551ce127c3fc'),
 ('policy storage.objects.match_screenshots_storage_delete','0b6e5efb3ce1d8064024e40e5443a045'),
 ('policy storage.objects.match_screenshots_storage_delete_guard','9bb854d42250f8a0bcf39c113708b5e4'),
 ('policy storage.objects.match_screenshots_storage_insert','7a003bb6a3c111d75b2a1698367be6e0'),
 ('policy storage.objects.match_screenshots_storage_insert_guard','bdc65b8d804675b6dc666df5c3fde6b3'),
 ('policy storage.objects.match_screenshots_storage_read','89c45beab9ddc7c7079474a1f36a708b'),
 ('policy storage.objects.match_screenshots_storage_update','e9142ba346f257dc7017708cb84c0748'),
 ('policy storage.objects.match_screenshots_storage_update_guard','8aa637f6939264aca5e6fe89d74a8442'),
 ('relation private.discord_links','76dc22d032ed2d7520346f57e9f4b89e'),
 ('relation private.discord_requests','7d25d7aef6d0b146c735cdf290689224'),
 ('relation private.match_attribution','291d608ed23ba64e914b4c8ab5916d56'),
 ('relation private.replay_accounts','667d6a35a67cfce793bfb766973c3adc'),
 ('relation private.world_entries','ea38e476a42552359b9bfac04ffdc0a4'),
 ('relation private.world_games','e26e3b8877e44cd3440898c17b1f1f49'),
 ('relation private.world_honors','65aa5ffb3e68adef03784fc98aa73312'),
 ('relation private.world_log','d1c7e92bdd342666430f9ef617161718'),
 ('relation private.worlds','f6dbe23b60d4d0bdb382ad8fb11244d2'),
 ('relation public.exhibitions','3df0e65650633a7d73bbc0940bf78504'),
 ('relation public.hero_catalog','7a4e991b116f0cba4a77705026c57a61'),
 ('relation public.league_settings','4f95433469c6266e2afceb235d1e48b4'),
 ('relation public.match_activity','810a40b7bcb060d24f0fe5f9f22a9dbe'),
 ('relation public.match_bans','d8e1224b2e48f570b4b6d0dfec684716'),
 ('relation public.match_players','53ddd02196d18b6a6b4f0331d1e09dc6'),
 ('relation public.match_replays','f8159f50319636d7ebcd17306bed938b'),
 ('relation public.match_screenshots','1d229b396ec4eadb11e060ad702c1f5c'),
 ('relation public.matches','49e22eea800c9b1783e1433ee26e13d7'),
 ('relation public.player_universes','6d65c2779ff3970c24d4fbb9d393d3bd'),
 ('relation public.players','7225f7cd5a980310227bed456bae9a05'),
 ('relation public.profiles','3d95b942322847904cdc1b7614752fc4'),
 ('relation public.reward_admin_audit','84434669e26e320bc5a515a5f7b7278b'),
 ('relation public.reward_catalog','db1e6ad5bf579046eff1d27b5a2ae56e'),
 ('relation public.reward_reroll_credits','bcf3104223e992732a897f629c5b473a'),
 ('relation public.reward_rolls','ae4b84a1c494265a8d1e4fe2245e7d04'),
 ('relation public.reward_system_settings','0ab194558dfdbbd199fd289b7f2f1801'),
 ('relation public.screenshot_cleanup','84a4e441f84907c9ae63d5c3322c4089'),
 ('trigger auth.users.auth_user_profile','7a7ae38f5283e03305caf2f504cad276'),
 ('trigger public.match_bans.ban_hero_complete','9f25e614284a75607ebb26c369996142'),
 ('trigger public.match_bans.lock_bans','662655fd345c70fd21713b07e9175812'),
 ('trigger public.match_players.lock_participation','662655fd345c70fd21713b07e9175812'),
 ('trigger public.match_players.participant_hero_complete','9f25e614284a75607ebb26c369996142'),
 ('trigger public.match_players.participation_complete','471e7e167c0334f19215a3892e840a2b'),
 ('trigger public.match_players.refresh_universe','6f3345dfb08f94ced64a677721f5d342'),
 ('trigger public.match_players.reward_participation_lock','6474aee97c73a7d4df733b3ad8c20a4f'),
 ('trigger public.match_screenshots.audit_screenshots','0707de8592fc9c1b7a59d0bf69a97341'),
 ('trigger public.match_screenshots.queue_replaced_screenshot','7e1238321f75f4dbc09d10703f1edb90'),
 ('trigger public.match_screenshots.replacement_object_required','fbff9cf2e17045a5acc0f286e76e5ef8'),
 ('trigger public.match_screenshots.screenshot_deleted','dafac4beec21cfef52808f17311b7246'),
 ('trigger public.match_screenshots.screenshot_object_required','c026ad9439095ff3177572be9776b361'),
 ('trigger public.matches.audit_match_delete','c6e5b0648c6ab8b4d92b234f4f296f90'),
 ('trigger public.matches.match_hero_complete','459b2c57b093977f4d4095f961e2548a'),
 ('trigger public.matches.matches_complete','3ef3b59f2dd9da0b71d8497187a685c1'),
 ('trigger public.matches.new_match_rewards','38b98fec04f7877b4bb4c680da8fcae0'),
 ('trigger public.matches.reward_history_lock','6474aee97c73a7d4df733b3ad8c20a4f'),
 ('trigger public.matches.touch_match','a520c23d3f21f45e8164c9c6dafe6b1c'),
 ('trigger public.matches.world_edited','ef22e0b240ef993945e11a31de1d3b8f'),
 ('trigger public.players.audit_player_registration','734232d31712d80dbb3d58605be9ef06'),
 ('trigger public.players.initialize_universe','e3efb72e3944fdc2391299f12f664247'),
 ('trigger public.players.player_identity','9ea41dfd1d13a771546bc85e02877cb1'),
 ('trigger public.profiles.world_staff_assignment','b57cbabdfb4c9da94eccd8409b140ec2')
), direct_triggers(item,definition) as (values
 ('trigger public.players.audit_player_registration','CREATE TRIGGER audit_player_registration AFTER INSERT ON public.players FOR EACH ROW EXECUTE FUNCTION private.audit_player_registration()'),
 ('trigger public.players.player_identity','CREATE TRIGGER player_identity BEFORE INSERT OR UPDATE OF nickname, steam_id ON public.players FOR EACH ROW EXECUTE FUNCTION private.check_player_identity()'),
 ('trigger public.match_screenshots.queue_replaced_screenshot','CREATE TRIGGER queue_replaced_screenshot AFTER UPDATE ON public.match_screenshots FOR EACH ROW EXECUTE FUNCTION private.queue_deleted_screenshot()'),
 ('trigger public.match_screenshots.replacement_object_required','CREATE TRIGGER replacement_object_required BEFORE UPDATE ON public.match_screenshots FOR EACH ROW EXECUTE FUNCTION private.check_screenshot_object()')
), differences as (
 select item,case when a.sig is null then 'missing' when e.sig is null then 'extra' else 'different' end as finding
 from actual a full join expected e using(item) where a.sig is distinct from e.sig
 union all select 'auth.identities.'||required.name,'check type or availability' from
 (values ('user_id','uuid'),('provider','text'),('provider_id','text')) required(name,typ)
 where not exists(select from information_schema.columns where table_schema='auth' and table_name='identities'
 and column_name=required.name and udt_name=required.typ)
 union all select 'supabase_auth_admin','missing' where to_regrole('supabase_auth_admin') is null
 union all select 'profiles_one_admin','missing' where to_regclass('public.profiles_one_admin') is null
 union all select 'Studio RLS event trigger','review binding, owner, language or settings'
 where not exists (
   select from pg_proc p join pg_language l on p.prolang=l.oid
   join pg_event_trigger e on e.evtfoid=p.oid
   where p.oid=to_regprocedure('public.rls_auto_enable()') and p.prorettype='event_trigger'::regtype
   and pg_get_userbyid(p.proowner)='postgres' and p.prosecdef and l.lanname='plpgsql'
   and p.proconfig=array['search_path=pg_catalog'] and e.evtevent='ddl_command_end' and e.evtenabled='O'
   and e.evttags @> array['CREATE TABLE','CREATE TABLE AS','SELECT INTO'] and cardinality(e.evttags)=3
   and (select count(*) from pg_event_trigger where evtfoid=p.oid)=1
 )
 union all select d.item||' definition','review direct edits trigger' from direct_triggers d
 where not exists (select from pg_trigger t where t.tgrelid=to_regclass('public.'||split_part(d.item,'.',2))
   and t.tgname=split_part(d.item,'.',3) and pg_get_triggerdef(t.oid)=d.definition)
 union all select 'private.'||c.relname||' protection','review ownership or grants'
 from pg_class c where c.relnamespace=to_regnamespace('private') and c.relname in ('match_attribution','replay_accounts')
 and (pg_get_userbyid(c.relowner)<>'postgres' or exists (select from pg_policy where polrelid=c.oid)
   or has_any_column_privilege('anon',c.oid,'select,insert,update,references')
   or has_any_column_privilege('authenticated',c.oid,'select,insert,update,references')
   or has_table_privilege('anon',c.oid,'delete,truncate,trigger')
   or has_table_privilege('authenticated',c.oid,'delete,truncate,trigger'))
)
select 161 as expected_objects, count(*) as review_count,
 coalesce(jsonb_object_agg(item,finding),'{}'::jsonb) as review from differences;
