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
   Object.assign(p,{observerWardsPlaced:i,sentryWardsPlaced:2,observerWardsDestroyed:0,sentryWardsDestroyed:1,wardsDestroyed:1,buybacks:1});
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
 await run(manager,"select public.request_match_correction($1,'Winner')",[before.matches[0].id]);
 const prior=await snapshot();
 await db.exec(await read("../supabase/migrations/202612200001_manager_direct_edits.sql"));
 const register=(who,username="Nova",steam="777777",account=3993912,picture=null)=>
   run(who,"select public.register_community_player('New Player',$1,$2,$3,$4) id",[username,steam,account,picture]);
 await test("upgrade preserves history, old requests and Owner. No more request RPC",async()=>{
   assert.deepEqual(await snapshot(),prior);
   assert.deepEqual((await accounts()).filter(a=>a.assigned_role==="admin").map(a=>a.user_id),[admin]);
   await denied(run(manager,"select public.request_match_correction($1,'Winner')",[before.matches[0].id]));
 });
 // Match the reviewed production protections before installing World Events in PGlite.
 await db.exec("alter table private.match_attribution enable row level security; alter table private.replay_accounts enable row level security;");
 const staff=await accounts();
 await db.exec(await read("../supabase/migrations/202612260001_world_events.sql"));
 await db.exec(await read("../supabase/migrations/202612280001_delete_world_event.sql"));
 await test("World Events preserves existing history and staff roles",async()=>{
   assert.deepEqual(await snapshot(),{...prior,exhibitions:[]});
   assert.deepEqual(await accounts(),staff);
   await denied(run(manager,"select public.request_match_correction($1,'Winner')",[before.matches[0].id]));
 });
 await test("player creation only, duplicate identities, reserved persona, photo and role boundaries",async()=>{
   for(const who of ["anon",viewer])await denied(register(who));
   for(const picture of ["javascript:alert(1)","https://example.invalid/track.png","data:image/jpeg;base64,/9j/AA=="]){
     await assert.rejects(register(manager,"Nova",null,null,picture),/picture/);
   }
   await assert.rejects(register(manager,"Nova",null,1268324585),/permanent persona/);
   await assert.rejects(register(manager," ",null,null),/username/);
   await assert.rejects(register(manager,"\u00a0\u2002",null,null),/username/);
   await assert.rejects(register(manager,"Nova",null,4294967295),e=>e.code==="23514");
   // 160x160 solid navy JPEG, matching the registration form's thumbnail dimensions.
   const avatar="data:image/jpeg;base64,/9j/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCACgAKADASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAj/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFgEBAQEAAAAAAAAAAAAAAAAAAAQH/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAwDAQACEQMRAD8AmgBpKQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAB/9k=";
   const [{id:pid}]=await register(manager,"Nova","777777",3993912,avatar);
   for(const args of [["  noVA ",null,null],["New alias","777777",null],["Another",null,3993912]]){
     await assert.rejects(register(manager,...args),e=>e.code==="23505");
   }
   assert.deepEqual(await run(manager,"update public.players set avatar_url='bad',dota_account_id=null where id=$1 returning id",[pid]),[]);
   assert.deepEqual(await run(manager,"delete from public.players where id=$1 returning id",[pid]),[]);
   const created=(await snapshot()).players.find(p=>p.id===pid);
   assert.equal(created.dota_account_id,3993912);
   assert.equal(created.avatar_url,avatar);
   const events=await run(manager,"select * from public.match_activity where action='Player created'");
   assert.equal(events.length,1);assert.equal(events[0].changes.Player,pid);
   assert.equal(events[0].changes["Picture included"],true);
   assert.ok(!JSON.stringify(events).includes("base64"));
   await register(admin,"Owner created",null,null);
   assert.equal((await run(manager,"select * from public.match_activity where action='Player created'")).length,1);
   await denied(run(manager,"update public.player_universes set settings=null"));
   await denied(run(manager,"select public.save_profile_appearance($1,0,'{}')",[pid]));
 });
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
   await save({...await get(open.id),dota_match_id:"90199100013"});
   await assert.rejects(save({...open,id:randomUUID(),dota_match_id:"0"+open.dota_match_id}),e=>e.code==="23505");
 });
 await test("manager edits winner, chronology, lineups, replacements and MVPs without approval",async()=>{
   const m=await get();
   await assert.rejects(save({...m,winner_team:"radiant"}),/MVP/);
   await assert.rejects(save({...m,participants:m.participants.map((p,i)=>i?p:m.participants[1])}));
   const changed=m.participants.map(p=>({...p,player_id:p.player_id===ids[1]?before.players[0].id:p.player_id,
     team:p.player_id===ids[2]?"dire":p.player_id===ids[7]?"radiant":p.team}));
   await save({...m,winner_team:"radiant",mvp_player_id:ids[0],runner_up_mvp_player_id:ids[5],
     played_at:"2026-11-02T21:15:00Z",duration_minutes:50,radiant_score:41,dire_score:24,participants:changed});
   const edited=await get();
   assert.equal(edited.winner_team,"radiant");assert.equal(edited.radiant_score,41);
   assert.equal(edited.duration_minutes,50);assert.equal(edited.mvp_player_id,ids[0]);
   assert.equal(edited.participants.find(p=>p.player_id===ids[7]).team,"radiant");
   assert.ok(!edited.participants.some(p=>p.player_id===ids[1]));
   await assert.rejects(save(m),e=>e.code==="40001");
   const changes=await run(manager,"select changes from public.match_activity where match_id=$1 and action='Match edited' order by id desc limit 1",[id]);
   assert.equal(changes[0].changes.Teams.previous[ids[2]],"radiant");
   assert.equal(changes[0].changes.Teams.updated[ids[2]],"dire");
   assert.equal(changes[0].changes.Winner.updated,"radiant");
   await save({...m,updated_at:edited.updated_at});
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
   await assert.rejects(save({...updated,dota_match_id:null}),/Replay player/);
   await assert.rejects(save({...updated,participants:updated.participants.map((p,i)=>i?p:{...p,player_id:before.players[0].id})}),/Replay player/);
   assert.deepEqual(await get(),updated);
 });
 await test("replay edit keeps original support statistics and KDA after repeat enrichment",async()=>{
   await assert.rejects(register(manager,"Second alias",null,replay.players[0].accountId),/replay history/);
   const m=await get();
   await save({...m,notes:"Checked",participants:m.participants.map(p=>({...p,kills:777}))});
   const edited=await get();
   for(const [i,pid] of ids.entries()){
     const row=edited.participants.find(p=>p.player_id===pid);
     assert.equal(row.kills,replay.players[i].kills);
     for(const key of ["observerWardsPlaced","sentryWardsPlaced","observerWardsDestroyed","sentryWardsDestroyed","buybacks"])
       assert.equal(row.details[key],replay.players[i][key]);
   }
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
 const replace=(who,newId,newPath,oldId=shot)=>run(who,"select public.replace_match_screenshot($1,$2,$3,$4) as shot",[id,oldId,newId,newPath]);
 await test("atomic screenshot replacement at capacity, rollback, old-file cleanup and audit",async()=>{
   for(let i=1;i<=3;i++){
     const sid=i===1?shot:randomUUID(),key="matches/"+id+"/"+sid+".png";
     await run(manager,"select public.prepare_screenshot_upload($1)",[key]);
     await run(manager,"insert into storage.objects(bucket_id,name) values('match-screenshots',$1)",[key]);
     await run(manager,"insert into public.match_screenshots(id,match_id,storage_path,sort_order) values($1,$2,$3,$4)",[sid,id,key,i]);
   }
   const fresh=randomUUID(),next="matches/"+id+"/"+fresh+".webp";
   for(const who of ["anon",viewer,manager])await denied(replace(who,fresh,next));
   await run(manager,"select public.prepare_screenshot_upload($1)",[next]);
   await assert.rejects(replace(manager,fresh,next),/Upload the screenshot/);
   await run(manager,"insert into storage.objects(bucket_id,name) values('match-screenshots',$1)",[next]);
   await assert.rejects(replace(manager,fresh,next,randomUUID()),e=>e.code==="40001");
   await assert.rejects(replace(manager,fresh,"matches/"+randomUUID()+"/"+fresh+".webp"),/path/);
   assert.deepEqual(await remove(),[]);
   const result=(await replace(manager,fresh,next))[0].shot;
   assert.equal(result.id,fresh);assert.equal(result.sort_order,1);
   assert.equal((await run("anon","select * from public.match_screenshots where match_id=$1",[id])).length,3);
   assert.equal((await remove()).length,1);
   await run(manager,"select public.complete_screenshot_cleanup($1)",[path]);
   assert.deepEqual(await run(manager,"delete from storage.objects where name=$1 returning id",[next]),[]);
   await denied(run(manager,"update public.match_screenshots set storage_path='bad'"));
   const log=(await run(manager,"select changes from public.match_activity where action='Screenshot replaced'"))[0];
   assert.deepEqual(log.changes.Screenshot,{previous:shot,updated:fresh});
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
   const edit=mine.find(a=>a.action==="Match edited"&&a.changes.MVP?.updated===ids[5]);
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
   const ledger=(await snapshot()).rewards;
   await save({...await get(last),winner_team:"radiant"});
   const corrected=await snapshot();
   assert.equal(corrected.reward_streaks.find(r=>r.player_id===ids[5]).current_streak,0);
   assert.deepEqual(corrected.rewards,ledger);
   assert.equal((await run(admin,"select id from public.match_activity where action='Reward review' and match_id=$1",[last])).length,1);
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
   await denied(register(manager,"Revoked",null,null));await denied(replace(manager,shot,path));
   await denied(save(manual));await denied(load(id));await denied(upload(manager));await denied(credits(id));
   assert.deepEqual(await run(manager,"select * from public.match_activity"),[]);
   await access(true);assert.equal((await credits(id)).registered,"You");
   await run(admin,"delete from public.matches where id=$1",[id]);
 });
}
