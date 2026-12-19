import {readFile} from "node:fs/promises";
import {randomUUID} from "node:crypto";
import assert from "node:assert/strict";

export async function testManagers({db,role,test,admin,viewer}) {
 const manager=randomUUID(),id=randomUUID();
 const read=path=>readFile(new URL(path,import.meta.url),"utf8");
 const replay=JSON.parse(await read("fixtures/replay.json"));
 replay.match.matchId="90199100011";
 // Avoid collisions with accounts already linked by optional real-replay tests.
 replay.players.forEach((p,i)=>{
   p.accountId=String(30201000+i);
   p.steamId64=String(76561197960265728n+BigInt(p.accountId));
 });
 const run=(who,sql,args=[])=>role(who,tx=>tx.query(sql,args)).then(r=>r.rows);
 const denied=promise=>assert.rejects(promise,e=>e.code==="42501");
 const snapshot=async()=> (await run("anon","select public.league_snapshot() as s"))[0].s;
 const before=await snapshot();
 const get=async(mid=id)=>(await snapshot()).matches.find(m=>m.id===mid);
 const access=(enabled,who=admin,target=manager)=>run(who,"select public.set_match_manager($1,$2)",[target,enabled]);
 const accounts=()=>run(admin,"select * from public.league_accounts()");
 const credits=async(mid,who=manager)=>(await run(who,"select public.match_credits($1) c",[mid]))[0].c;
 await db.exec(await read("../supabase/migrations/202612190002_match_managers.sql"));
 await db.query("insert into auth.users(id,email) values($1,'manager@example.invalid')",[manager]);
 await test("manager migration leaves snapshot, lone Owner and unattributed history intact",async()=>{
   assert.deepEqual(await snapshot(),before);
   assert.deepEqual((await accounts()).filter(a=>a.assigned_role==="admin").map(a=>a.user_id),[admin]);
   await denied(access(false,admin,admin));
   await denied(access(true,admin,admin));
   await access(true);
   assert.equal(await credits(before.matches[0].id),null);
 });
 const ids=replay.players.map(()=>randomUUID());
 for(const pid of ids)await run(admin,"insert into public.players(id,name,nickname) values($1,'Manager test','M')",[pid]);
 const map=ids.map((playerId,i)=>({playerId,link:false,position:i%5+1}));
 const manual={id,played_at:"2026-11-01T21:00:00Z",winner_team:"dire",
   participants:ids.map((player_id,i)=>({player_id,team:replay.players[i].team}))};
 const save=(m,who=manager)=>run(who,"select public.save_match($1,$2,$3)",[m,!m.updated_at,m.updated_at??null]);
 const load=(mid,version=null,mappings=map,who=manager,data=replay)=>run(who,
   "select public.import_replay($1,$2,$3,$4,$5,true,true)",[mid,data,JSON.stringify(mappings),!version,version]);
 await test("manager publishes manual and OpenDota entries, edits awards, positions and notes",async()=>{
   await save({...manual,actor_id:admin});
   const m=await get();
   m.participants[0].confirmed_position=3;
   await save({...m,mvp_player_id:ids[5],runner_up_mvp_player_id:ids[0],notes:"Good game"});
   const edited=await get();
   assert.equal(edited.mvp_player_id,ids[5]);assert.equal(edited.runner_up_mvp_player_id,ids[0]);
   assert.equal(edited.participants[0].confirmed_position,3);assert.equal(edited.notes,"Good game");
   assert.equal((await credits(id)).registered,"You");
   await assert.rejects(save(m),e=>e.code==="40001");
   const open={...manual,id:randomUUID(),entry_method:"opendota",dota_match_id:"90199100013"};
   await save(open);
   assert.equal((await credits(open.id)).source,"OpenDota Import");
   await denied(save({...await get(open.id),dota_match_id:null}));
   await assert.rejects(save({...open,id:randomUUID(),dota_match_id:"0"+open.dota_match_id}),e=>e.code==="23505");
 });
 await test("published winner, date, team swaps and replacements require Owner. Requests do not edit history",async()=>{
   const m=await get();
   for(const patch of [{winner_team:"radiant",mvp_player_id:null,runner_up_mvp_player_id:null},
     {played_at:"2026-11-02"}, {participants:m.participants.map(p=>({...p,team:p.team==="dire"?"radiant":"dire"}))},
     {participants:m.participants.map((p,i)=>i?p:{...p,player_id:before.players[0].id})}])await denied(save({...m,...patch}));
   await run(manager,"select public.request_match_correction($1,'Winner')",[id]);
   assert.deepEqual(await get(),m);
   await assert.rejects(save({...m,mvp_player_id:ids[1]}),/MVP/);
   const copy={...manual,id:randomUUID()};await save(copy,admin);
   await save({...await get(copy.id),winner_team:"radiant"},admin);
   assert.equal((await get(copy.id)).winner_team,"radiant");
   await run(admin,"delete from public.matches where id=$1",[copy.id]);
   assert.equal(await get(copy.id),undefined);
 });
 await test("manager cannot link accounts. Replay enrichment keeps wins, awards, rewards and streaks",async()=>{
   const old=await snapshot(),m=await get();
   await denied(load(id,m.updated_at,map.map((p,i)=>({...p,link:i===9}))));
   assert.deepEqual(await get(),m);
   await load(id,m.updated_at);
   await load(id,(await get()).updated_at);
   const next=await snapshot(),updated=await get();
   assert.equal(updated.replay_imported,true);assert.equal(updated.mvp_player_id,m.mvp_player_id);
   assert.equal(updated.runner_up_mvp_player_id,m.runner_up_mvp_player_id);
   assert.equal(updated.played_at,m.played_at);assert.equal(updated.winner_team,m.winner_team);
   assert.equal(next.matches.length,old.matches.length);assert.deepEqual(next.rewards,old.rewards);
   assert.deepEqual(next.reward_streaks,old.reward_streaks);
   assert.ok(next.players.filter(p=>ids.includes(p.id)).every(p=>p.dota_account_id===null));
   assert.equal((await credits(id)).source,"Manual Entry");
 });
 await test("two competing replay creates yield one registration and one rejection",async()=>{
   const json=structuredClone(replay);json.match.matchId="90199100012";
   const results=await Promise.allSettled([1,2].map(()=>load(randomUUID(),null,map,manager,json)));
   assert.equal(results.filter(r=>r.status==="fulfilled").length,1);
   assert.match(results.find(r=>r.status==="rejected").reason.message,/already recorded/);
   assert.equal((await snapshot()).matches.filter(m=>m.dota_match_id===json.match.matchId).length,1);
 });
 const shot=randomUUID(),path="matches/"+id+"/"+shot+".png";
 const prepare=who=>run(who,"select public.prepare_screenshot_upload($1)",[path]);
 const upload=who=>run(who,"insert into storage.objects(bucket_id,name) values('match-screenshots',$1)",[path]);
 const remove=()=>run(manager,"delete from storage.objects where name=$1 returning id",[path]);
 await test("Storage requires reservation, disallows overwrites, protects attached bytes and permits queued cleanup",async()=>{
   await denied(upload(manager));await prepare(manager);await upload(manager);
   await run(manager,"insert into public.match_screenshots(id,match_id,storage_path,sort_order) values($1,$2,$3,1)",[shot,id,path]);
   assert.deepEqual(await remove(),[]);
   assert.deepEqual(await run(manager,"update storage.objects set name=name where name=$1 returning id",[path]),[]);
   await run(manager,"delete from public.match_screenshots where id=$1",[shot]);
   assert.equal((await remove()).length,1);
   await run(manager,"select public.complete_screenshot_cleanup($1)",[path]);
 });
 await test("direct API privileges deny roles, profile art, rewards, player IDs, raw edits and log tampering",async()=>{
   for(const who of [manager,viewer,"anon"]){
     for(const sql of [
      "select * from public.league_accounts()","update public.profiles set role='admin'",
      "select public.roll_reward(gen_random_uuid())","select public.grant_reward_roll(gen_random_uuid(),'test',gen_random_uuid())",
      "select public.reroll_reward(gen_random_uuid(),1,gen_random_uuid())",
      "select public.use_birthday_reroll(gen_random_uuid(),gen_random_uuid(),1,gen_random_uuid())",
      "select public.configure_reward(gen_random_uuid(),'{}')","select public.cancel_reward(gen_random_uuid(),'x')",
      "select public.reset_reward_configuration(gen_random_uuid(),1,gen_random_uuid())",
      "delete from public.reward_rolls","update public.reward_system_settings set baseline_match_id=null",
      "select public.save_profile_appearance(gen_random_uuid(),0,'{}')",
      "insert into storage.objects(bucket_id,name) values('profile-art','x.png')",
      "insert into public.players(name,nickname) values('X','X')",
      "update public.matches set winner_team='dire'","update public.match_players set team='dire'",
      "delete from public.match_bans","delete from public.match_activity","update public.match_activity set action='x'",
      "insert into public.match_activity(action) values('x')","select * from private.match_attribution",
      "select * from private.replay_accounts","select private.record_activity('x',null,null,'{}')"
     ])await denied(run(who,sql));
     await denied(access(true,who,viewer));
     for(const sql of ["delete from public.matches","delete from public.players","update public.players set dota_account_id=null",
       "update public.players set name='X'","update public.league_settings set name='X'"]){
       const result=run(who,sql+" returning id");
       if(who==="anon")await denied(result);else assert.deepEqual(await result,[]);
     }
     if(who!==manager){
       await denied(save(manual,who));await denied(load(id,null,map,who));await denied(prepare(who));await denied(upload(who));
       await denied(credits(id,who));
     }
   }
 });
 await test("activity is private, immutable, has trusted identity, change details, registration counts and persistent deletions",async()=>{
   const mine=await run(manager,"select * from public.match_activity");
   assert.ok(mine.every(a=>a.actor_id===manager&&a.actor_role==="match_manager"));
   const edit=mine.find(a=>a.action==="Match edited");
   assert.equal(edit.changes.MVP.updated,ids[5]);assert.equal(edit.changes["Runner-up MVP"].updated,ids[0]);
   assert.ok(edit.changes.Positions);
   for(const name of ["Replay imported","Historical match enriched","Screenshot uploaded","Screenshot removed","Correction requested"])
     assert.ok(mine.some(a=>a.action===name),name);
   const all=await run(admin,"select * from public.match_activity");
   assert.ok(all.some(a=>a.action==="Match deleted"&&a.actor_id===admin&&a.changes.previous.Winner==="radiant"));
   assert.ok(all.some(a=>a.changes.Winner?.previous==="dire"&&a.changes.Winner.updated==="radiant"));
   assert.equal(Number((await accounts()).find(a=>a.user_id===manager).registrations),3);
   assert.deepEqual(await run(viewer,"select * from public.match_activity"),[]);
   await denied(run("anon","select * from public.match_activity"));
   await denied(run(admin,"delete from public.match_activity"));
 });
 await test("automatic streak rewards run once on manager creates. Owner retains reward, account and settings controls",async()=>{
   let last;
   for(const day of [1,2,3]){
     last=randomUUID();
     await save({...manual,id:last,played_at:"2099-01-0"+day+"T01:00:00Z"});
   }
   const milestones=async()=> (await snapshot()).rewards.filter(r=>r.qualifying_match_snapshot===last);
   const awards=await milestones();
   assert.equal(awards.length,5);assert.ok(awards.every(r=>r.streak_milestone===3));
   await save({...await get(last),notes:"After recording"});
   assert.deepEqual(await milestones(),awards);
   await run(admin,"select public.grant_reward_roll($1,'Owner test',gen_random_uuid())",[ids[2]]);
   await run(admin,"select public.roll_reward($1)",[awards[0].id]);
   await run(admin,"select public.reroll_reward($1,1,gen_random_uuid())",[awards[0].id]);
   assert.deepEqual(await run(manager,"select * from public.reward_admin_audit"),[]);
   assert.equal((await run(admin,"update public.players set dota_account_id=30201000 where id=$1 returning id",[ids[0]])).length,1);
   assert.equal((await run(admin,"update public.league_settings set season='Managed' returning id")).length,1);
   const legacyMatch=before.matches.find(m=>!m.mvp_player_id||m.participants.some(p=>p.player_id===m.mvp_player_id&&p.team===m.winner_team));
   await save({...legacyMatch,notes:"Historical note"});
   assert.equal((await credits(legacyMatch.id)).registered,null);
   assert.equal((await credits(legacyMatch.id)).updated,"You");
 });
 await test("revocation blocks same-session requests and Storage immediately. Restore works",async()=>{
   await prepare(manager);await access(false);
   await denied(save(manual));await denied(load(id));await denied(upload(manager));await denied(credits(id));
   assert.deepEqual(await run(manager,"select * from public.match_activity"),[]);
   await access(true);assert.equal((await credits(id)).registered,"You");
   await run(admin,"delete from public.matches where id=$1",[id]);
 });
}
