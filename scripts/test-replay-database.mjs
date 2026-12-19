import {readFile} from "node:fs/promises";
import {randomUUID} from "node:crypto";
import assert from "node:assert/strict";

export async function testReplay({db,role,test,admin,viewer}) {
 const read=async file=>readFile(new URL("../"+file,import.meta.url),"utf8");
 const parser="tools/dota-replay-parser/";
 const schema=JSON.parse(await read(parser+"match.schema.json"));
 const load=async path=>{
   try{return JSON.parse(await read(parser+"output/"+path+".json"));}
   catch(error){if(error.code!=="ENOENT")throw error;}
 };
 const supportLobby=await load("support-check/match-9073626519");
 const local=supportLobby??await load("private-test/match-9073626519");
 const supportKeys=["observerWardsPlaced","sentryWardsPlaced","observerWardsDestroyed","sentryWardsDestroyed","buybacks"];
 function checkSupport(match,source,map,totals){
   const rows=map.map(x=>match.participants.find(p=>p.player_id===x.playerId));
   for(const [i,row] of rows.entries()){
     for(const k of supportKeys){
       assert.ok(Number.isInteger(row.details[k]),k);
       assert.equal(row.details[k],source.players[i][k],k);
     }
     assert.equal(row.details.wardsDestroyed,row.details.observerWardsDestroyed+row.details.sentryWardsDestroyed);
   }
   assert.deepEqual(supportKeys.map(k=>rows.reduce((n,p)=>n+p.details[k],0)),totals);
 }
 const replay=local??JSON.parse(await read("scripts/fixtures/replay.json"));
 const ids=replay.players.map(()=>randomUUID()), id=randomUUID();
 const snapshot=async()=> (await role("anon",tx=>tx.query("select public.league_snapshot() as s"))).rows[0].s;
 const before=await snapshot();
 await db.exec(await read("supabase/migrations/202612190001_replay_import.sql"));
 await test("replay schema matches parser v1, signed-off history, catalog and persona survive migration",async()=>{
   assert.deepEqual((await db.query("select private.replay_schema() as s")).rows[0].s,schema);
   assert.deepEqual((await db.query("select hero_id as id,name,slug from public.hero_catalog order by hero_id")).rows,JSON.parse(await read("src/lib/hero-catalog.json")));
   const after=await snapshot();
   for(const m of after.matches){
     delete m.notes;delete m.replay_imported;
     for(const p of m.participants){delete p.confirmed_position;delete p.details;}
   }
   assert.deepEqual(after,before);
 });
 for(const pid of ids)await db.query("insert into public.players(id,name,nickname) values($1,'Fixture','Replay')",[pid]);
 const mappings=ids.map((playerId,i)=>({playerId,link:i===0,position:i===0?4:null}));
 const get=async(mid=id)=>(await snapshot()).matches.find(m=>m.id===mid);
 const save=({who=admin,mid=id,json=replay,map=mappings,version=null,confirm=false,date=false,mvp=ids[5]}={})=>
   role(who,tx=>tx.query("select public.import_replay($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)",
     [mid,json,JSON.stringify(map),!version,version,confirm,date,mvp,ids[0],"From replay"]));
 const denied=e=>e.code==="42501";
 await test("replay RPC, private accounts and protected columns reject unauthorized access",async()=>{
   for(const who of [viewer,"anon"]){
     await assert.rejects(save({who}),denied);
     await assert.rejects(role(who,tx=>tx.query("select * from private.replay_accounts")),denied);
     await assert.rejects(role(who,tx=>tx.query("delete from public.match_replays")),denied);
   }
   await assert.rejects(role(admin,tx=>tx.query("update public.match_players set details='{}'")),denied);
 });
 await test("database rejects invalid schema, duplicate mappings, duplicate accounts, invalid positions and awards atomically",async()=>{
   for(const mutate of [
     r=>r.schemaVersion=2,r=>delete r.players[0].kills,r=>r.players[1].inventory=[1],
     r=>r.players[2].gpm="1",r=>r.players[2].kills=-1,r=>r.players[3].evil=true,
     r=>r.players[2].accountId=r.players[0].accountId,r=>r.players[2].fieldSources.gpm="fake"
   ]){
     const json=structuredClone(replay);mutate(json);await assert.rejects(save({json}),/replay|Duplicate/i);
   }
   await assert.rejects(save({map:mappings.slice(1)}),/mapping/i);
   await assert.rejects(save({map:[mappings[1],...mappings.slice(1)]}),/duplicate/i);
   await assert.rejects(save({map:[...mappings.slice(0,9),{...mappings[9],position:6}]}),/position/i);
   await assert.rejects(save({mvp:ids[1]}),/MVP/);
   assert.equal(await get(),undefined);
   assert.equal((await snapshot()).players.find(p=>p.id===ids[0]).dota_account_id,null);
 });
 const extra=async(mid=id)=>(await role("anon",tx=>tx.query("select * from public.match_replays where match_id=$1",[mid]))).rows[0];
 await test((local?"real 9073626519":"offline fixture")+" imports all ten scoreboards, items, sources, draft and confirmed links",async()=>{
   await save();
   const s=await snapshot(),match=await get(),data=await extra();
   assert.equal(match.dota_match_id,replay.match.matchId);
   assert.equal(match.notes,"From replay");
   assert.equal(match.bans.length,replay.draft.filter(d=>!d.isPick).length);
   assert.deepEqual(data.draft,replay.draft);
   for(const [i,p] of replay.players.entries()){
     const row=match.participants.find(x=>x.player_id===ids[i]);
     assert.equal(row.hero_id,p.heroId);
     for(const [k,v] of Object.entries(p))if(typeof v==="number"&&!["playerSlot","resourceIndex","teamSlot","heroId","neutralItem"].includes(k))assert.equal(row[k]??row.details[k],v,k);
     assert.deepEqual(data.player_data[ids[i]].fieldSources,p.fieldSources);
     assert.deepEqual(data.player_data[ids[i]].inventory,p.inventory);
     assert.equal(s.universes[ids[i]].hero,p.heroId);
     assert.equal(s.players.find(x=>x.id===ids[i]).dota_account_id,i===0?Number(p.accountId):null);
   }
   assert.equal(data.player_data[ids[0]].accountId,undefined);
   if(supportLobby)checkSupport(match,replay,mappings,[54,77,27,34,19]);
   await assert.rejects(save({mid:randomUUID()}),/already recorded/);
 });
 await test("position and note edits retain statistics by identity. Stale edits fail. Deletion cascades",async()=>{
   const match=await get();const a=match.participants.find(x=>x.player_id===ids[0]);
   a.confirmed_position=2;match.notes="Updated";match.participants.reverse();
   const update=()=>role(admin,tx=>tx.query("select public.save_match($1,false,$2)",[match,match.updated_at]));
   await update();
   const next=await get();assert.equal(next.notes,"Updated");
   assert.deepEqual(next.participants.find(x=>x.player_id===ids[0]),a);
   await assert.rejects(update(),e=>e.code==="40001");
   await role(admin,tx=>tx.query("delete from public.matches where id=$1",[id]));
   assert.equal(await get(),undefined);assert.equal(await extra(),undefined);
   assert.equal((await snapshot()).universes[ids[0]].hero,null);
 });
 const manual={id,played_at:"2026-11-01T21:00:00Z",winner_team:"dire",notes:"Original",
   mvp_player_id:ids[6],runner_up_mvp_player_id:ids[1],participants:ids.map((player_id,i)=>({player_id,team:replay.players[i].team}))};
 await role(admin,tx=>tx.query("select public.save_match($1,true)",[manual]));
 const shot=randomUUID(),path="matches/"+id+"/"+shot+".png";
 await role(admin,async tx=>{
   await tx.query("select public.prepare_screenshot_upload($1)",[path]);
   await tx.query("insert into storage.objects(bucket_id,name) values('match-screenshots',$1)",[path]);
   await tx.query("insert into public.match_screenshots(id,match_id,storage_path,sort_order) values($1,$2,$3,1)",[shot,id,path]);
 });
 await test("enrich by internal ID, reject conflicts, retain awards, date, notes, screenshot and rewards across repeated imports",async()=>{
   const baseline=await snapshot(),old=await get();
   const opts={version:old.updated_at,confirm:true,date:true};
   await assert.rejects(save({...opts,confirm:false}),/confirm/i);
   await assert.rejects(save({...opts,date:false}),/date/i);
   await assert.rejects(save({...opts,json:{...replay,match:{...replay.match,winner:"radiant"}}}),/winner/);
   const map=[...mappings];[map[1],map[6]]=[map[6],map[1]];
   await assert.rejects(save({...opts,map}),/team/);
   await save(opts);
   await assert.rejects(save(opts),e=>e.code==="40001");
   const enriched=await get(),partial=structuredClone(replay);
   if(supportLobby)for(const p of partial.players)for(const k of supportKeys){
     p[k]=null;delete p.fieldSources[k];
   }
   partial.players[0].gpm=null;partial.players[0].inventory[0]=null;partial.match.durationSeconds=null;partial.draft=[];partial.status="partial";
   const conflict=structuredClone(partial);[conflict.players[1].heroId,conflict.players[2].heroId]=[conflict.players[2].heroId,conflict.players[1].heroId];
   await assert.rejects(save({...opts,version:enriched.updated_at,json:conflict}),/hero/);
   await save({...opts,version:enriched.updated_at,json:partial});
   const final=await get(),after=await snapshot();
   for(const key of ["id","played_at","winner_team","notes","mvp_player_id","runner_up_mvp_player_id"])assert.equal(final[key],old[key]);
   assert.deepEqual(final.participants,enriched.participants);
   assert.deepEqual((await extra()).draft,replay.draft);
   assert.deepEqual((await extra()).player_data[ids[0]].inventory,replay.players[0].inventory);
   assert.equal((await extra()).metadata.match.durationSeconds,replay.match.durationSeconds);
   assert.equal(after.matches.length,baseline.matches.length);
   assert.deepEqual(after.rewards,baseline.rewards);
   assert.deepEqual(after.reward_streaks,baseline.reward_streaks);
   assert.equal((await db.query("select id from public.match_screenshots where match_id=$1",[id])).rows[0].id,shot);
   assert.equal(after.universes[ids[0]].hero,replay.players[0].heroId);
 });
 await test("partial replay with missing measurements stores nulls, zeroes and partial heroes without a fabricated draft",async()=>{
   const mid=randomUUID(),json=structuredClone(replay);
   json.match.matchId="123456789032";json.match.direScore=null;json.match.durationSeconds=null;
   json.status="partial";json.draft=[];json.players[0].heroId=null;json.players[0].gpm=null;json.players[0].heroHealing=0;
   await save({mid,json});const result=await get(mid),data=await extra(mid);
   const first=result.participants.find(p=>p.player_id===ids[0]);
   assert.equal(first.details.gpm,null);assert.equal(first.details.heroHealing,0);
   assert.equal(result.duration_minutes,null);assert.equal(result.dire_score,null);
   assert.ok(result.participants.every(p=>p.hero_id===null));
   assert.equal(data.player_data[ids[1]].partialHeroId,json.players[1].heroId);
   assert.deepEqual(data.draft,[]);
 });
 const supportRanked=await load("support-check/match-9146505303");
 const ranked=supportRanked??await load("retest/match-9146505303");
 if(ranked)await test("real ranked 9146505303 imports Bex & Bogg with exact score, duration and complete draft",async()=>{
   const mid=randomUUID(),map=mappings.map(m=>({...m,link:false}));
   const fresh=randomUUID();await db.query("insert into public.players(id,name,nickname) values($1,'Ranked','Ranked')",[fresh]);
   map[0].playerId=fresh;
   await role(admin,tx=>tx.query("select public.import_replay($1,$2,$3,true)",[mid,ranked,JSON.stringify(map)]));
   const result=await get(mid);
   if(supportRanked)checkSupport(result,ranked,map,[31,45,9,19,3]);
   assert.equal(result.radiant_score,46);assert.equal(result.duration_minutes*60,2052);
   assert.ok(result.participants.some(p=>p.hero_id===150));
   assert.deepEqual((await extra(mid)).draft,ranked.draft);
   const expected=JSON.parse(await read(parser+"fixtures/ranked-scoreboard.json"));
   for(const row of expected.players){
     const i=ranked.players.findIndex(p=>p.playerSlot===row.slot);
     const dbPlayer=result.participants.find(p=>p.player_id===map[i].playerId);
     assert.deepEqual(expected.statFields.map(field=>dbPlayer[field]??dbPlayer.details[field]),row.stats);
   }
 });
}
