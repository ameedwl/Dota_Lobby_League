import {readFileSync} from "node:fs";
import assert from "node:assert/strict";
import {describe,it} from "vitest";
import {playerGames} from "./dossier";
import {seedPlayers,seedMatches} from "./fixtures";
import {heroes} from "./heroes";
import {decodeSnapshot} from "./backend";
import {defaults,level,podium,realmFor,realms,realmKeys,replayUniverse,resolveWorld,sealSeed,universeState} from "./universes";

function games(ids:number[]) {
  return playerGames("p1",ids.map((heroId,i)=>({
    ...seedMatches[0], id:String(i), playedAt:new Date(2026,0,i+1).toISOString(),
    participants:seedMatches[0].participants.map((p,j)=>({...p,heroId:j ? j+20 : heroId})),
  })));
}

describe("Living Universes",()=>{
  it("holds the first world through ties and narrow leads and reveals only after a lead of three",()=>{
    const snap=Array(10).fill(128), axe=Array(13).fill(2);
    for(const n of [10,11,12]) {
      const state=replayUniverse(games([...snap,...axe.slice(0,n)]));
      assert.equal(state.hero,128);
      assert.equal(resolveWorld(state,2).key,"foundry");
    }
    const state=replayUniverse(games([...snap,...axe]));
    assert.equal(state.hero,2);
    assert.equal(resolveWorld(state,2).reveal,"foundry");
    assert.deepEqual(state,replayUniverse(games([...snap,...axe])));
    assert.equal(replayUniverse(games([...snap,...axe,...Array(6).fill(128)])).hero,128);
  });
  it("uses the bound permanent persona even after nickname and account edits",()=>{
    const state=universeState({...seedPlayers[0],dotaAccountId:"1268324585"},games([86]));
    assert.ok(state.persona);
    const renamed=universeState({...seedPlayers[0],nickname:"Changed",universe:state},games([2]));
    const first=resolveWorld(renamed,86);
    const second=resolveWorld({...renamed,hero:2,previous:86,generation:2},2);
    assert.ok(first.knight && second.knight);
    assert.equal(first.key,"eclipse");
    assert.equal(second.reveal,null);
    assert.equal(second.accent,null);
    assert.notEqual(first.effect,second.effect);
    assert.equal(universeState({...seedPlayers[0],nickname:"TC.Cenky"},[]).persona,false);
  });
  it("keeps uploaded, frozen and permanent worlds independent from hero changes",()=>{
    const state=replayUniverse(games([128]));
    const base=defaults(state);
    const changed={...state,hero:2,previous:128,generation:1};
    const frozen=resolveWorld({...changed,settings:{...base,auto:false}},2);
    assert.equal(frozen.key,"foundry");
    const custom=resolveWorld({...changed,settings:{...base,mode:"custom",realm:"archive",banner:"upload",auto:false}},2);
    assert.equal(custom.banner,"upload");
    assert.equal(custom.reveal,null);
    assert.equal(resolveWorld({...changed,settings:{...base,mode:"permanent"}},2).key,"foundry");
    assert.equal(resolveWorld({...changed,settings:base},2).key,"ironpass");
    assert.notEqual(sealSeed("p1"),sealSeed("p2"));
  });
  it("uses neutral art without picks, ships valid unique WebPs and has no duplicate assignments",()=>{
    assert.equal(realmFor(null),"eclipse");
    assert.equal(realmFor(9000),"eclipse");
    const heroIds=realmKeys.flatMap(k=>realms[k].heroes);
    assert.equal(new Set(heroIds).size,heroIds.length);
    assert.deepEqual(new Set(heroIds),new Set(heroes.map(h=>h.id)));
    const sizes=new Set<number>();
    for(const key of realmKeys) {
      const image=readFileSync("public/dossier/"+key+".webp");
      assert.equal(image.toString("ascii",8,12),"WEBP");
      assert.ok(image.length<300000);
      sizes.add(image.length);
    }
    assert.equal(sizes.size,realmKeys.length);
    assert.equal(new Set([128,86,44,14,71,11,94,60,17,23,2,106].map(realmFor)).size,12);
  });
  it("decodes one shared settings revision and updates visual tiers without changing statistics",()=>{
    const state=replayUniverse(games([2]));
    const raw={players:[{id:"p1",nickname:"Player",name:"Player"}],matches:[],universes:{p1:state}};
    assert.deepEqual(decodeSnapshot(raw).players[0].universe,state);
    assert.deepEqual([0,2,3,5,6,8,9,17,0].map(level),[0,0,3,3,6,6,9,9,0]);
    assert.deepEqual([1,2,3,4].map(podium),[1,2,3,0]);
  });
});
