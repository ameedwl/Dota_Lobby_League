import assert from "node:assert/strict"
import {randomUUID} from "node:crypto"
import {readFile} from "node:fs/promises"

export async function testDiscord({db,q,run,user,admin,manager,setup,p}){
 const owner=(a,id,data={})=>run(admin,"select public.world_action($1,$2,$3) value",[a,id,data])
 // Exercise the actual wake predicate against local doubles. No external requests.
 await db.exec(`
   create schema vault;
   create view vault.decrypted_secrets as select 'lobby_discord_worker' as name, repeat('x',40) as decrypted_secret;
   create schema net;
   create table net.calls(path text);
   create function net.http_post(url text, headers jsonb, body jsonb, timeout_milliseconds int)
    returns void language sql as $$insert into net.calls values(url)$$;
   create schema cron;
   create function cron.schedule(text,text,text) returns int language sql as $$select 1$$;
 `)
 await db.exec(await readFile(new URL("../supabase/discord-scheduler.sql",import.meta.url),"utf8"))
 const wakes=async()=>{
  await q("select private.wake_discord()")
  return (await q("select * from net.calls")).length
 }
 const id=await owner("create",null,setup)
 const event=async()=>(await run(admin,"select public.world_read($1,true) value",[id])).events[0]
 const edit=async(a,data)=>owner(a,id,{version:(await event()).version,...data})
 const control=(action,who=admin,kind=null,version=2,method)=>run(who,"select public.discord_control($1,$2,$3,$4) value",[action,id,kind,version],method)
 const server=(sql,args=[])=>db.transaction(async tx=>{
   await tx.exec("set local role service_role")
   return (await tx.query("select public."+sql+" value",args)).rows[0].value
 })
 const claim=()=>server("discord_claim()")
 const finish=(j,result="ok",wait=0)=>server("discord_finish($1,$2,$3,$4)",[j.lease,result,
  result==="ok" && j.method==="POST"?({event:"110000000000000001",ready:"110000000000000002",teams:"110000000000000003"})[j.kind]:null,wait])
 const advance=async()=>{
  await q("update private.discord_delivery set due=now() where due < now()+interval '10 minutes'")
  await q("update private.discord_settings set cooldown=null")
 }
 const drain=async()=>{
  await advance()
  const jobs=[]
  for(let i=0;i<8;i++){
   const j=await claim()
   if(!j)return jobs
   jobs.push(j)
   assert(await finish(j))
  }
  assert.fail("queue did not drain")
 }
 for(const who of [null,user,manager]){
  for(const a of ["enable","status","send_confirmed_test","announce","retry"])await assert.rejects(control(a,who),{code:"42501"})
  await assert.rejects(run(who,"select * from private.discord_delivery"))
 }
 await assert.rejects(control("enable",admin,null,2,"oauth"),{code:"42501"})
 await assert.rejects(run(admin,"select public.discord_claim()"))
 await assert.rejects(run(user,"select public.discord_finish(null,'ok')"))
 assert.equal((await control("status")).enabled,false)
 await control("enable")
 assert.equal(await wakes(),0)
 await assert.rejects(control("announce",admin,null,1))
 await edit("status",{status:"open"})
 assert.equal(await claim(),null)
 await Promise.all([control("announce"),control("announce")])
 assert.equal(await wakes(),1)
 assert.equal(await wakes(),1)
 const started=await Promise.all([claim(),claim()])
 assert.equal(started.filter(Boolean).length,1)
 const first=started.find(Boolean)
 assert.equal(first.method,"POST");assert.equal(first.data.count,0)
 await finish(first,"uncertain")
 await advance()
 assert.equal(await claim(),null)
 await assert.rejects(control("retry",admin,"event"))
 await control("verified_absent",admin,"event")
 const creating=await claim()
 const second=randomUUID(),discord="6789012345678901234"
 await q("insert into auth.users(id) values($1)",[second])
 await q("insert into auth.identities values($1,'discord',$2)",[second,discord])
 await owner("link",null,{player:p[1],discord})
 const join=who=>run(who,"select public.world_action('join',$1) value",[id],"oauth")
 await Promise.all([join(user),join(second)])
 assert.equal(await finish(first),false)
 await finish(creating)
 const [update]=await drain()
 assert.equal(update.method,"PATCH");assert.equal(update.message,"110000000000000001")
 assert.equal(update.data.count,2)
 assert(!JSON.stringify(update).includes(discord))
 await Promise.all(p.slice(2,10).map(player=>owner("add",id,{player})))
 await edit("configure",{...setup,capacity:11})
 assert(!(await drain()).some(j=>j.kind==="ready"))
 await edit("configure",setup)
 const full=await drain()
 assert.equal(full.filter(j=>j.kind==="ready"&&j.method==="POST").length,1)
 assert(full.every(j=>j.kind!=="teams"&&!j.data.names))
 await owner("add",id,{player:p[10]})
 assert.equal((await drain()).find(j=>j.kind==="event").data.waiting,1)
 await run(user,"select public.world_action('leave',$1) value",[id])
 await owner("promote",id,{player:p[10]})
 const again=await drain()
 assert(again.every(j=>j.method==="PATCH"))
 assert.equal(again.find(j=>j.kind==="event").data.waiting,0)
 const lineup=(await event()).lineup??p.slice(1,11)
 await edit("confirm",{lineup})
 const teams=(await drain()).find(j=>j.kind==="teams")
 assert.equal(teams.method,"POST");assert.equal(teams.data.names.length,10)
 await edit("reopen",{})
 assert.equal((await drain()).find(j=>j.kind==="teams").data.names,null)
 await edit("confirm",{lineup:[...lineup].reverse()})
 const correction=(await drain()).find(j=>j.kind==="teams")
 assert.equal(correction.method,"PATCH")
 assert.deepEqual(correction.data.names,[...teams.data.names].reverse())
 await edit("status",{status:"postponed"})
 await advance()
 const limited=await claim()
 assert.equal(limited.data.status,"postponed")
 await finish(limited,"limit",35)
 assert.equal(await claim(),null)
 await drain()
 await edit("status",{status:"cancelled"})
 await advance()
 const cancelled=await claim()
 assert.equal(cancelled.data.status,"cancelled")
 await finish(cancelled,"credentials")
 await control("retry",admin,cancelled.kind)
 await drain()
 await control("disable")
 await run(admin,"select public.delete_world_event($1,$2,$3) value",[id,(await event()).version,setup.name])
 assert.equal(await claim(),null)
 await control("enable")
 const removed=await drain()
 assert.deepEqual(removed.map(j=>j.message).sort(),["110000000000000001","110000000000000002","110000000000000003"])
 assert(removed.every(j=>j.method==="DELETE"))
 assert.equal((await control("status")).jobs.length,0)
 await control("send_confirmed_test")
 await assert.rejects(control("send_confirmed_test"))
 const test=await claim()
 assert.equal(test.kind,"test")
 await q("update private.discord_delivery set expires=now()")
 assert.equal(await claim(),null)
 assert.equal((await control("status")).jobs[0].failure,"uncertain")
 const zero="00000000-0000-0000-0000-000000000000"
 await run(admin,"select public.discord_control('verified_absent',$1,'test') value",[zero])
 for(let i=0;i<5;i++){
   await advance()
   await finish(await claim(),"limit",10)
 }
 await advance()
 assert.equal(await claim(),null)
 assert.equal((await control("status")).jobs[0].stopped,true)
 await run(admin,"select public.discord_control('retry',$1,'test') value",[zero])
 await server("discord_finish($1,'ok','110000000000000009')",[(await claim()).lease])
 assert.equal((await control("disable")).jobs.length,0)
 console.log("PASS empty scheduler, wake throttle, test deduplication, expired POST quarantine and bounded retries")
 await owner("link",null,{player:p[1],discord:"",previous:discord})
 console.log("PASS private Discord outbox, concurrent enrollment and claims, two player sessions, waitlist, capacity, ready once, corrected teams, retries, cancellation and scoped deletion")
}
