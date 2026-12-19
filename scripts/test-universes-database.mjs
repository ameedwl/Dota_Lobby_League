import {readFile} from "node:fs/promises";
import {randomUUID} from "node:crypto";
import assert from "node:assert/strict";

export async function testUniverses({db,role,test,admin,viewer}) {
 const players=Array.from({length:10},()=>randomUUID());
 const [id]=players;
 for (const [i,p] of players.entries()) await db.query("insert into public.players(id,name,nickname,dota_account_id) values($1,'Dossier','Fixture',$2)",[p,i?null:1268324585]);
 const snapshot=async()=> (await role("anon",tx=>tx.query("select public.league_snapshot() as s"))).rows[0].s;
 const before=await snapshot();
 await db.exec(await readFile(new URL("../supabase/migrations/202612180001_living_universes.sql",import.meta.url),"utf8"));
 const row=async()=> (await snapshot()).universes[id];
 await test("universe migration preserves history and binds the account to its immutable UUID",async()=>{
   const after=await snapshot();
   delete after.universes;
   assert.deepEqual(after,before);
   await db.query("update public.players set nickname='Renamed',dota_account_id=null where id=$1",[id]);
   assert.equal((await row()).persona,true);
 });
 const path=id+"/banner/"+randomUUID()+".webp";
 const insert=(who,name=path)=>role(who,tx=>tx.query("insert into storage.objects(bucket_id,name) values('profile-art',$1)",[name]));
 const save=(who,version,settings)=>role(who,tx=>tx.query("select public.save_profile_appearance($1,$2,$3)",[id,version,settings]));
 const denied=e=>e.code==="42501";
 for(const who of ["anon",viewer])await test("profile and upload writes denied for "+(who==="anon"?"public":"viewer"),async()=>{
   await assert.rejects(insert(who),denied);
   await assert.rejects(save(who,0,null),denied);
   await assert.rejects(role(who,tx=>tx.query("update public.player_universes set persona=false")),denied);
 });
 await test("admin appearance saves persist, referenced files cannot be removed and stale edits fail",async()=>{
   await assert.rejects(insert(admin,"x.svg"),denied);
   await insert(admin);
   const config={mode:"custom",realm:"archive",generation:0,auto:false,desktopX:55,desktopY:10,mobileX:82,mobileY:0,
     title:"Chronicler",banner:path,emblem:null,effect:"mist",intensity:45,accent:"#aaccff"};
   await save(admin,0,config);
   assert.deepEqual((await row()).settings,config);
   await assert.rejects(save(admin,0,null),e=>e.code==="40001");
   await assert.rejects(save(admin,1,{...config,accent:"url(bad)"}));
   const remove=who=>role(who,tx=>tx.query("delete from storage.objects where bucket_id='profile-art' returning name"));
   assert.equal((await remove(admin)).rows.length,0);
   await save(admin,1,null);
   assert.equal((await remove(viewer)).rows.length,0);
   assert.equal((await remove(admin)).rows.length,1);
   assert.equal((await row()).persona,true);
 });
 const payload=hero=>({id:randomUUID(),winner_team:"radiant",played_at:"2026-12-01T12:00:00Z",
   participants:players.map((player_id,i)=>({player_id,team:i<5?"radiant":"dire",hero_id:i?i+2:hero}))});
 const add=async hero=>{
   const match=payload(hero);
   await role(admin,tx=>tx.query("select public.save_match($1,true,null)",[match]));
   return match;
 };
 await test("active art stays through ties and a two-game lead and advances exactly at three",async()=>{
   await add(128);await add(128);
   for(let i=0;i<4;i++)await add(2);
   const old=await row();
   assert.equal(old.hero,128);
   await add(2);
   const current=await row();
   assert.equal(current.hero,2);
   assert.equal(current.previous,128);
   assert.equal(current.generation,old.generation+1);
   assert.deepEqual(await row(),current);
 });
 await test("saved corrections and deletions recompute complete drafts without false mid-edit events",async()=>{
   const before=await row();
   const added=await add(2);
   const v=(await db.query("select updated_at from public.matches where id=$1",[added.id])).rows[0].updated_at;
   added.participants[0].hero_id=128;
   await role(admin,tx=>tx.query("select public.save_match($1,false,$2)",[added,v]));
   assert.equal((await row()).generation,before.generation);
   await role(admin,tx=>tx.query("delete from public.matches where id in (select match_id from public.match_players where player_id=$1 and hero_id=2)",[id]));
   assert.equal((await row()).hero,128);
   await role(admin,tx=>tx.query("delete from public.matches where id in (select match_id from public.match_players where player_id=$1)",[id]));
   assert.equal((await row()).hero,null);
 });
}
