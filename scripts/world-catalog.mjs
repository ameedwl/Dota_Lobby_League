// Produce SELECT-only release checks from the disposable fixture. No remote connections.
import {readFile,writeFile,mkdir} from "node:fs/promises"
import assert from "node:assert/strict"
const folder=new URL("../supabase/checks/",import.meta.url)
const catalog=`select 'function '||n.nspname||'.'||p.proname||'('||oidvectortypes(p.proargtypes)||')' as item,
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
 where not t.tgisinternal and (n.nspname in ('public','private') or (n.nspname='auth' and c.relname='users' and t.tgname='auth_user_profile'))`
export async function verifyCatalog(q,phase){
 const rows=await q("select * from ("+catalog+") as catalog order by item collate \"C\"")
 const expected=rows.map(({item,sig})=>" ('"+item.replaceAll("'","''")+"','"+sig+"')").join(",\n")
 const sql=`-- ${phase} World Events. Read-only. Compare with the repository baseline.
-- Only metadata digests and object names are used. Investigate ANY differences.
-- Differences in server versions, schema search paths or default grants can require review.
with actual(item,sig) as (
${catalog}
), expected(item,sig) as (values
${expected}
), differences as (
 select item,case when a.sig is null then 'missing' when e.sig is null then 'extra' else 'different' end as finding
 from actual a full join expected e using(item) where a.sig is distinct from e.sig
 union all select 'auth.identities.'||required.name,'check type or availability' from
 (values ('user_id','uuid'),('provider','text'),('provider_id','text')) required(name,typ)
 where not exists(select from information_schema.columns where table_schema='auth' and table_name='identities'
 and column_name=required.name and udt_name=required.typ)
 union all select 'supabase_auth_admin','missing' where to_regrole('supabase_auth_admin') is null
 union all select 'profiles_one_admin','missing' where to_regclass('public.profiles_one_admin') is null
)
select ${rows.length} as expected_objects, count(*) as review_count,
 coalesce(jsonb_object_agg(item,finding),'{}'::jsonb) as review from differences;
`
 const file=new URL("world-events-"+phase+".sql",folder)
 if(process.env.WRITE_WORLD_CHECKS==="1"){
   await mkdir(folder,{recursive:true})
   await writeFile(file,sql)
 }
 const result=(await q(await readFile(file,"utf8")))[0]
 assert.equal(result.review_count,0,JSON.stringify(result.review))
 console.log("PASS",phase,rows.length,"catalog definitions and grants")
}
