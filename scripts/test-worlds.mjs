import {PGlite} from '@electric-sql/pglite'
import {verifyCatalog} from './world-catalog.mjs'
import {readFile,readdir} from 'node:fs/promises'
import {randomUUID} from 'node:crypto'
import assert from 'node:assert/strict'
const db=new PGlite()
const q=(sql,args=[])=>db.query(sql,args).then(r=>r.rows)
const admin=randomUUID(),manager=randomUUID(),user=randomUUID(),discord='1234567890123456789'
const root=new URL('../supabase/',import.meta.url)
try{
await db.exec(`
 create role anon nologin; create role authenticated nologin;
 create role supabase_auth_admin nologin; create role service_role nologin;
 create schema storage;
 create table storage.buckets(id text primary key,name text not null,public boolean default false,file_size_limit bigint,allowed_mime_types text[]);
 create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text references storage.buckets(id),name text not null,metadata jsonb default '{}',unique(bucket_id,name));
 alter table storage.objects enable row level security;
 grant usage on schema storage to anon,authenticated;
 grant select,insert,update,delete on storage.objects to anon,authenticated;
 create schema auth;
 create table auth.users(id uuid primary key,email varchar(255),raw_user_meta_data jsonb not null default '{}');
 create function auth.uid() returns uuid language sql stable as $$
 select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
 grant usage on schema auth to anon,authenticated;
 grant execute on function auth.uid() to anon,authenticated;

 create table auth.identities(user_id uuid,provider text,provider_id text);
`)
for(const file of (await readdir(new URL('migrations/',root))).sort()){
 if(!file.endsWith('.sql'))continue
 try{
 const worlds=file.endsWith('_world_events.sql')
 if(worlds){
  for(const [id,role] of [[admin,'admin'],[manager,'match_manager'],[user,'viewer']]){
   await q('insert into auth.users(id) values($1)',[id])
   await q('update public.profiles set role=$2 where id=$1',[id,role])
  }
 }
 const preservation=worlds?await readFile(new URL('checks/world-events-preservation.sql',root),'utf8'):null
 const prior=worlds?await q(preservation):null
 if(worlds)await verifyCatalog(q,"before")
 await db.exec(await readFile(new URL('migrations/'+file,root),'utf8'))
 if(worlds){
  await verifyCatalog(q,"after")
  const [ready]=await q(await readFile(new URL("checks/world-events-activation.sql",root),"utf8"))
  assert.deepEqual(ready,{auth_can_call:true,clients_denied:true,promotion_guard_enabled:true,
   rls_enabled:true,all_eight_empty:true,staff_ready:true})
  console.log("PASS staff hook grants, promotion trigger, event RLS and empty tables")
  assert.deepEqual(await q(preservation),prior)
  console.log("PASS unchanged league rows and staff checksums")
 }
 if(file.includes('shared_league'))await db.exec(await readFile(new URL('seed.sql',root),'utf8'))
 }catch(err){console.log(file,err.message,err.position,err.where);throw err}
}
console.log('Worlds migrated')
await q("insert into auth.identities values($1,'discord',$2)",[user,discord])
const run=(id,sql,args=[],method=id===user?'oauth':'password')=>db.transaction(async tx=>{
 await tx.exec('set local role '+(id?'authenticated':'anon'))
 const amr=(Array.isArray(method)?method:[method]).map(method=>({method}))
 await tx.query("select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claims',$2,true)",[id||'',JSON.stringify({amr,user_metadata:{role:"admin"}})])
 return (await tx.query(sql,args)).rows[0]?.value
})
const read=(id=null,manage=false)=>run(id,'select public.world_read(null,$1) value',[manage])
let eid=null
const act=(id,action,data={},method)=>run(id,'select public.world_action($1,$2,$3) value',[action,eid,data],method)
const owner=(a,d)=>act(admin,a,d)
const event=async()=>(await read(admin,true)).events.find(x=>x.id===eid)
const edit=async(a,d={})=>owner(a,{version:(await event()).version,...d})
const p=(await q('select id from public.players order by id limit 12')).map(r=>r.id)
while(p.length<12){let id=randomUUID();await q("insert into public.players(id,name,nickname) values($1,'Test',$2)",[id,'T'+p.length]);p.push(id)}
const setup={name:'The Sundered Veil',theme:'veil',opens:'2020-01-01Z',closes:'2090-01-01Z',starts:'2091-01-01Z',capacity:10,best:3,minimum:0,ranked:false,visible:true,description:'The mirror lake',rules:'Best of three',rewards:'Sovereign',eligibility:'Community players'}
if(process.env.WORLD_BROWSER==="1"){
 await owner("link",{player:p[0],discord})
 await (await import("./test-world-browser.cjs")).default({user,admin,manager,run,p,owner,setup})
}else{
// A same-email OAuth identity must never inherit password-session powers.
const deny=promise=>assert.rejects(promise,err=>err.code==="42501")
const staffRpcs=[
 "league_accounts()", "set_match_manager(null,true)", "match_credits(null)",
 "request_match_correction(null,'Winner')","save_match('{}',true,null)",
 "replace_match_screenshot(null,null,null,null)","register_community_player('X','X',null,null,null)",
 "import_replay(null,'{}','[]',true)", "prepare_screenshot_upload('x')",
 "discard_screenshot_upload('x')","complete_screenshot_cleanup('x')",
 "save_profile_appearance(null,0,'{}')","roll_reward(null)","grant_reward_roll(null,null,null)",
 "configure_reward(null,'{}')","cancel_reward(null,null)","reroll_reward(null,0,null)",
 "reset_reward_configuration(null,0,null)","use_birthday_reroll(null,null,0,null)",
 "delete_world_event(null,null,null)", "world_read(null,true)","world_action('create',null,'{}')"
]
const checkStaffDenials=async(id,method)=>{
 for(const rpc of staffRpcs){
  try{await deny(run(id,"select public."+rpc+" as value",[],method))}
  catch(err){console.log("Expected staff denial for",rpc);throw err}
 }
}
await checkStaffDenials(user,"oauth")
await deny(run(user,"update public.profiles set role='match_manager' where id=auth.uid()"))
assert.equal(await run(user,"select role value from public.profiles where id=auth.uid()"),"viewer")
for(const staff of [admin,manager]){
 await q("insert into auth.identities values($1,'discord',$2)",[staff,staff===admin?'2345678901234567890':'3456789012345678901'])
 for(const method of ["oauth",["password","oauth"],[],["token_refresh"]]){
  const call=sql=>run(staff,sql,[],method)
  assert.equal(await call("select count(*) value from public.profiles"),0)
  assert.equal(await call("select count(*) value from public.match_activity"),0)
  assert.equal(await call("select count(*) value from public.reward_admin_audit"),0)
  assert.equal(await call("select (public.world_read()->>'discord')::boolean value"),false)
  await deny(call("insert into public.players(name,nickname) values('Denied','Denied')"))
  await deny(call("update public.profiles set role='admin' where id=auth.uid()"))
  await deny(call("insert into storage.objects(bucket_id,name) values('profile-art','denied.png')"))
  await checkStaffDenials(staff,method)
 }
 assert.equal(await run(staff,"select role value from public.profiles where id=auth.uid()",[],["password","token_refresh"]),staff===admin?"admin":"match_manager")
 const hook=async(method,amr)=>db.transaction(async tx=>{
  await tx.exec("set local role supabase_auth_admin")
  return (await tx.query("select public.world_staff_auth_guard($1) v",[{user_id:staff,authentication_method:method,claims:{amr:[{method:amr}]}}])).rows[0].v
 })
 assert.equal((await hook("oauth","oauth")).error.http_code,403)
 assert.equal((await hook("token_refresh","oauth")).error.http_code,403)
 assert.equal((await hook("password","password")).claims.amr[0].method,"password")
 await q("delete from auth.identities where user_id=$1",[staff])
}
await deny(run(user,"select public.world_staff_auth_guard('{}') value"))
const viewerClaims={role:"authenticated",amr:[{method:"oauth"}]}
assert.deepEqual((await q("select public.world_staff_auth_guard($1) v",[{user_id:user,authentication_method:"oauth",claims:viewerClaims}]))[0].v,{claims:viewerClaims})
await deny(run(admin,"select public.set_match_manager($1,true) value",[user]))
await deny(run(null,"select public.world_action('join',null,'{}') value"))
console.log("PASS Discord viewer and staff OAuth collision, mixed/missing claims, "+staffRpcs.length+" RPCs, RLS, password refresh, token hook and Discord promotion denial")
await assert.rejects(act(manager,'create',setup))
await assert.rejects(act(admin,'create',setup,'oauth'))
await assert.rejects(read(manager,true))
await assert.rejects(run(user,'select * from private.discord_links'))
await assert.rejects(act(user,'link',{player:p[0],discord}))
await act(user,'request',{player:p[0]})
assert.equal((await read(user)).me,null)
await owner('link',{player:p[0],discord})
await assert.rejects(owner('link',{player:p[1],discord}))
assert.equal((await read(user)).me,p[0])
assert(!JSON.stringify(await read()).includes(discord))
console.log('PASS private links, unlinked requests, password-only staff, duplicate IDs')
await (await import("./test-discord.mjs")).testDiscord({db,q,run,user,admin,manager,setup,p})
const erase=(id,version,name=setup.name)=>run(id,"select public.delete_world_event($1,$2,$3) value",[eid,version,name])
eid=await owner('create',setup)
for(const who of [null,user,manager])await deny(erase(who,1))
await deny(run(manager,"delete from private.worlds where id=$1",[eid]))
await deny(run(admin,"delete from private.world_deletions"))
await assert.rejects(erase(admin,null),/changed/)
await assert.rejects(erase(admin,1,null),/changed/)
await assert.rejects(erase(admin,1,"Wrong name"),/changed/)
await assert.rejects(act(manager,"delete",{version:1}))
await assert.rejects(act(admin,"delete",{version:1}))
assert.equal(await erase(admin,1),eid)
await assert.rejects(erase(admin,1),/no longer exists/)
assert.equal(await event(),undefined)
eid=await owner("create",setup)
await edit("status",{status:"open"})
await assert.rejects(erase(admin,2),/draft or cancelled/)
for(const player of p)await owner("add",{player})
assert.equal((await event()).waiting,2)
assert.equal((await event()).lineup.length,10)
const stale=(await event()).version
await edit("status",{status:"cancelled"})
const latest=(await event()).version
await assert.rejects(erase(admin,stale),/changed/)
const protectedRows=async()=>Promise.all([
 q(await readFile(new URL('checks/world-events-preservation.sql',root),'utf8')),
 ...["private.discord_links","private.discord_requests","storage.objects","public.exhibitions","private.world_games","private.world_honors"].map(table=>q("select * from "+table))
])
const existing=await protectedRows()
assert((await read()).events.some(x=>x.id===eid))
const attempts=await Promise.allSettled([erase(admin,latest),erase(admin,latest)])
assert.equal(attempts.filter(x=>x.status==="fulfilled").length,1)
assert.deepEqual(await protectedRows(),existing)
assert.equal(await event(),undefined)
for(const who of [null,user,manager,admin])assert(!(await read(who)).events.some(x=>x.id===eid))
for(const table of ["world_entries","world_log"])assert.equal((await q("select * from private."+table+" where event=$1",[eid])).length,0)
const [audit]=await q("select * from private.world_deletions where event=$1",[eid])
assert.equal(audit.actor,admin);assert.equal(audit.name,setup.name);assert.equal(audit.status,"cancelled")
assert(audit.activity.some(x=>x.action==="teams proposed"))
await deny(run(user,"select * from private.world_deletions"))
await assert.rejects(act(user,"join"))
console.log("PASS Owner-only draft and cancelled deletion, audit, waitlist, stale and repeated requests, unchanged league and identities")
eid=await owner('create',setup)
assert.equal((await read()).events.length,0)
await edit('status',{status:'open'})
await act(user,'join',{player:p[2],pref:2})
assert.equal((await read(user)).events[0].mine.player,p[0])
await assert.rejects(act(user,'join'))
await act(user,'leave')
await act(user,'join',{pref:2,alt:1})
console.time('9 registrations including solver')
await Promise.all(p.slice(1,10).map((player,i)=>owner('add',{player,pref:1+i%5})))
console.timeEnd('9 registrations including solver')
let e=await event()
assert.equal(e.count,10);assert.equal(e.status,'proposed')
assert.equal(new Set(e.lineup).size,10)
assert.equal((await read()).events[0].lineup,null)
console.log('PASS registration and automatic teams')
await Promise.all(p.slice(10).map(player=>owner('add',{player})))
e=await event()
assert.equal(e.waiting,2);assert.equal(e.count,10)
assert.equal(e.log.filter(r=>r.action==='teams proposed').length,1)
await assert.rejects(owner("confirm",{lineup:e.lineup,version:e.version-1}),/Event changed/)
const solve=async(seed)=>(await q("select private.world_solve($1,'{}',$2) sol",[e.ratings,seed]))[0].sol
assert.deepEqual(await solve(eid),e.lineup)
const lineup=e.lineup,locks={[lineup[0]]:{team:0,pos:1},[lineup[7]]:{team:1}}
await assert.rejects(act(manager,'confirm',{version:e.version,lineup}))
await assert.rejects(edit('save',{lineup:Array(10).fill(p[0])}))
await edit('generate',{lineup,locks,seed:'winter'})
e=await event()
assert.equal(e.lineup[0],lineup[0]);assert(e.lineup.slice(5).includes(lineup[7]))
await edit('save',{lineup,locks})
await act(user,'change',{pref:3})
assert.deepEqual((await event()).lineup,lineup)
assert.equal((await event()).review,true)
await edit('confirm',{lineup,locks})
await assert.rejects(act(user,'leave'))
assert.deepEqual((await read()).events[0].lineup,lineup)
await edit('reopen')
await edit('confirm',{lineup})
console.log('PASS capacity, wait list, manual edits, locks, stale proposal review and confirmation')
const getRewards=()=>q('select * from public.reward_streaks() order by player_id')
const before=await getRewards()
const game=(winner,swap=false,sub=false)=>({id:randomUUID(),winner_team:winner,played_at:new Date().toISOString(),
 participants:lineup.map((id,i)=>({player_id:sub&&i===1?p[11]:id,team:(i<5)!==swap?'radiant':'dire',confirmed_position:i%5+1}))})
const first=game('radiant')
await act(manager,'record',{payload:first})
assert.deepEqual((await event()).wins,[1,0])
await assert.rejects(erase(admin,(await event()).version),/match history/)
await assert.rejects(act(manager,'attach',{match:first.id}))
const second=game('dire',true,true)
await act(manager,'record',{payload:second,swapped:true})
assert((await event()).review)
await assert.rejects(act(manager,'approve',{match:second.id}))
await owner('approve',{match:second.id})
e=await event()
assert.equal(e.winner,'radiant');assert.equal(e.status,'completed')
assert.equal(e.honors[lineup[1]],'Champion')
assert.equal(e.honors[p[11]],'Participant')
await owner('side',{match:second.id})
await owner('approve',{match:second.id})
assert.deepEqual((await event()).wins,[1,1])
await owner('record',{payload:game('radiant',true)})
e=await event()
assert.equal(e.winner,'dire');assert.deepEqual(e.wins,[1,2])
assert.deepEqual(before,await getRewards())
assert.equal((await q('select * from public.exhibitions')).length,3)
assert.equal((await q('select * from public.reward_rolls r join public.exhibitions e on r.qualifying_match_id=e.match_id')).length,0)
console.log('PASS side switches, substitution review, corrections, champions and exhibition exclusion')
await owner('link',{player:p[0],previous:discord,discord:''})
assert.equal((await read(user)).me,null)
eid=await owner('create',{...setup,best:1,ranked:true,opens:'2019-01-01Z',closes:'2020-01-01Z'})
await edit('status',{status:'upcoming'})
await owner('link',{player:p[0],discord})
await assert.rejects(act(user,'join'),/closed/)
console.log('PASS revocation and closed window')
const fresh=Array.from({length:12},()=>randomUUID())
for(const [i,pid] of fresh.entries())await q("insert into public.players(id,name,nickname) values($1,'Fixture',$2)",[pid,"Fresh"+i])
eid=await owner("create",{...setup,best:1,ranked:true,capacity:12})
await edit("status",{status:"open"})
for(const player of fresh.slice(0,9))await owner("add",{player})
const ratings=async()=>(await q("select private.world_ratings($1) r",[eid]))[0].r
const zero=await ratings()
assert(zero[fresh[0]].every(x=>x.games===0&&x.strength===50&&x.fit===55))
const m={id:randomUUID(),winner_team:"radiant",played_at:new Date().toISOString(),duration_minutes:30,
 participants:fresh.slice(0,10).map((player_id,i)=>({player_id,team:i<5?"radiant":"dire",confirmed_position:i%5+1}))}
await run(admin,"select public.save_match($1,true,null) value",[m])
const basic=await ratings()
assert.equal(basic[fresh[0]][0].n,1)
assert(basic[fresh[0]][0].strength>50&&basic[fresh[0]][0].strength<54)
const detail=(pid,d)=>q("update public.match_players set details=$1 where match_id=$2 and player_id=$3",[d,m.id,pid])
await detail(fresh[0],{gpm:900,observerWardsPlaced:0})
await detail(fresh[4],{gpm:900,observerWardsPlaced:10})
assert.deepEqual(await ratings(),basic)
await detail(fresh[5],{gpm:0,observerWardsPlaced:15})
await detail(fresh[9],{gpm:0,observerWardsPlaced:0})
const detailed=await ratings()
assert(detailed[fresh[0]][0].strength>basic[fresh[0]][0].strength)
assert(detailed[fresh[4]][4].strength>basic[fresh[4]][4].strength)
assert.equal(detailed[fresh[0]][4].strength,basic[fresh[0]][4].strength)
await detail(fresh[9],{gpm:0})
assert.equal((await ratings())[fresh[4]][4].strength,basic[fresh[4]][4].strength)
await owner("add",{player:fresh[9]})
const proposed=(await event()).lineup
await owner("add",{player:fresh[10]})
assert.deepEqual((await event()).lineup,proposed)
await edit("confirm",{lineup:proposed})
const leagueGame={...m,id:randomUUID(),participants:proposed.map((player_id,i)=>({player_id,team:i<5?"radiant":"dire"}))}
await act(manager,"record",{payload:leagueGame})
assert.equal((await event()).winner,"radiant")
assert.equal((await q("select count(*) n from public.exhibitions where match_id=$1",[leagueGame.id]))[0].n,0)
const stamp=(await q("select updated_at::text t from public.matches where id=$1",[leagueGame.id]))[0].t
const reviewCount=async()=>Number((await q("select count(*) n from public.match_activity where action='Reward review'"))[0].n)
const beforeEdit=await reviewCount()
await run(manager,"select public.save_match($1,false,$2) value",[{...leagueGame,winner_team:"dire"},stamp])
assert.equal(await reviewCount(),beforeEdit+1)
console.log("PASS direct manager correction of linked game and reward review")
assert.equal((await event()).winner,"dire")
assert.equal((await event()).honors[proposed[0]],"Participant")
eid=await owner("create",{...setup,best:1})
await edit("status",{status:"open"})
for(const player of fresh.slice(0,10))await owner("add",{player})
await edit("confirm",{lineup:fresh.slice(0,10)})
const replay=JSON.parse(await readFile(new URL("./fixtures/replay.json",import.meta.url),"utf8"))
const replayId=randomUUID()
const mapping=replay.players.map((r,i)=>({playerId:fresh[i],position:i%5+1,link:false}))
await act(manager,"record",{source:"replay",payload:{p_id:replayId,p_replay:replay,p_mappings:mapping,p_confirm:true,p_confirm_date:true}})
assert.equal((await event()).winner,replay.match.winner)
assert.equal((await q("select count(*) n from public.match_players where match_id=$1 and details is not null",[replayId]))[0].n,10)
console.log("PASS replay JSON event save and statistics")
const played=eid
const prior=await protectedRows()
await assert.rejects(erase(admin,(await event()).version),/awarded honors/)
await owner("detach",{match:replayId})
await edit("status",{status:"cancelled"})
await assert.rejects(erase(admin,(await event()).version),/match history/)
assert.equal((await event()).id,played)
eid=await owner("create",setup)
await q("insert into private.world_honors(event,player,title) values ($1,$2,'Champion')",[eid,p[0]])
await assert.rejects(erase(admin,1),/awarded honors/)
assert.equal((await event()).honors[p[0]],"Champion")
const populated=await protectedRows()
assert.deepEqual(populated[0],prior[0])
eid=await owner("create",setup)
await erase(admin,1)
assert.deepEqual(await protectedRows(),populated)
console.log("PASS protected game, detached history, standalone honor and populated league preservation")
console.log("PASS seeded repeatability, empty and limited history, position metrics, zero vs missing, reserves, ranked single game and result correction")
}
}catch(e){console.error(e.message,e.where,e.detail,e.stack?.slice(0,500));process.exitCode=1}finally{await db.close()}
