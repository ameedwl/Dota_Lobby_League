import { test } from "vitest";
import assert from "node:assert/strict";
import { existsSync,readFileSync } from "node:fs";
import { seedPlayers } from "./fixtures";
import { byGroup, playerGames, summarize } from "./dossier";
import {clock} from "./replay-display";
import { mapReplay,parseReplay,reviewReplay,replayLimit } from "./replay";
import { decodeSnapshot,encodePlayer } from "./backend";
import { existingDotaMatch } from "./opendota";
import type {LobbyMatch} from "./types";
import fixture from "../../scripts/fixtures/replay.json";

const read=(value:unknown)=>parseReplay(JSON.stringify(value));
const replay=read(fixture);
const players=seedPlayers.map((p,i)=>({...p,dotaAccountId:replay.players[i].accountId!}));
const map=mapReplay(replay,players);
const match:LobbyMatch={id:"local",playedAt:new Date(replay.match.startTimeUnix*1000).toISOString(),winner:replay.match.winner,
  participants:map.map(({playerId},i)=>({playerId,team:replay.players[i].team,heroId:replay.players[i].heroId}))};

test("replay v1: rejects malformed, oversized and structurally unsafe exports",()=>{
  assert.throws(()=>parseReplay("bad"),/Invalid JSON/);
  assert.throws(()=>parseReplay(" ".repeat(replayLimit+1)),/256/);
  assert.throws(()=>read({...fixture,schemaVersion:2}),/Unsupported/);
  for (const bad of [{source:"opendota"},{unknown:true},{players:fixture.players.slice(1)},
    {match:{...fixture.match,matchId:123}},{match:{...fixture.match,winner:null}}])
    assert.throws(()=>read({...fixture,...bad}));
  for(const bad of [{gpm:-1},{name:4},{kills:undefined},{inventory:[1,2]},{position:1},{playerSlot:128},
    {team:"dire"},{steamId64:"1"},{accountId:fixture.players[1].accountId},{heroId:9999},{isBot:true}])
    assert.throws(()=>read({...fixture,players:[{...fixture.players[0],...bad},...fixture.players.slice(1)]}));
});
test("mapping is ID-only, ignores names and detects duplicate or conflicting assignments",()=>{
  assert.deepEqual(map.map(m=>m.playerId),players.map(p=>p.id));
  const unlinked=players.map((p,i)=>i?p:{...p,nickname:replay.players[0].name!,dotaAccountId:undefined});
  const proposed=mapReplay(replay,unlinked);
  assert.equal(proposed[0].playerId,"");assert.ok(proposed.every(x=>!x.link && !x.position));
  assert.ok(reviewReplay(replay,proposed,unlinked).errors.length);
  assert.ok(reviewReplay(replay,[map[1],...map.slice(1)],players).errors.length);
  assert.deepEqual(reviewReplay(replay,map,unlinked).errors,[]);
});
test("historical conflict checks surface date, identity, team, winner, score and hero differences",()=>{
  assert.deepEqual(reviewReplay(replay,map,players,match).errors,[]);
  const changed=reviewReplay(replay,map,players,{...match,winner:"radiant",radiantScore:0,playedAt:"2020-01-01T00:00:00Z",
    participants:match.participants.slice(1).map((p,i)=>i===0?{...p,team:"dire"}:i===1?{...p,heroId:70}:p)});
  assert.equal(changed.errors.length,5);assert.equal(changed.dateChanged,true);
  assert.ok(existingDotaMatch([{...match,dotaMatchId:"00"+replay.match.matchId}],replay.match.matchId));
});
test("partial replay keeps zeroes in performance, role and hero means and excludes missing values independently",()=>{
  const base={id:"first",winner_team:"dire",played_at:match.playedAt,radiant_score:24,replay_imported:true,
    participants:replay.players.map((p,i)=>({player_id:players[i].id,hero_id:p.heroId,team:p.team,
      kills:p.kills,deaths:p.deaths,assists:p.assists,details:{gpm:p.gpm,xpm:p.xpm,heroHealing:null},confirmed_position:i?null:4}))};
  const manual={...base,id:"manual",radiant_score:null,participants:base.participants.map(p=>({...p,details:null}))};
  const {matches}=decodeSnapshot({players:players.map(encodePlayer),matches:[base,manual]});
  const games=playerGames(players[0].id,matches),summary=summarize(games);
  assert.equal(summary.samples.gpm.n,1);assert.equal(summary.samples.gpm.mean,100);
  assert.equal(summary.samples.heroHealing.n,0);assert.equal(summary.samples.xpm.mean,0);
  assert.equal(summary.samples.kda.mean,3);assert.equal(summary.samples.participation.n,1);
  assert.equal(summary.samples.participation.mean,12.5);
  assert.equal(byGroup(games,"role")[0].id,4);assert.equal(byGroup(games,"hero")[0].samples.gpm.mean,100);
});

for (const file of ["support-check/match-9073626519","support-check/match-9146505303"]) {
  const path="tools/dota-replay-parser/output/"+file+".json";
  if(existsSync(path))test("support stats survive replay review, snapshot and dossier for "+file,()=>{
    const r=parseReplay(readFileSync(path,"utf8"));
    const {matches}=decodeSnapshot({players:players.map(encodePlayer),matches:[{
      id:"support",played_at:new Date(r.match.startTimeUnix*1000).toISOString(),winner_team:r.match.winner,
      participants:r.players.map((p,i)=>({player_id:players[i].id,team:p.team,hero_id:p.heroId,details:p})),
    }]});
    r.players.forEach((p,i)=>{
      const games=playerGames(players[i].id,matches);
      const {samples}=summarize(games);
      for(const k of ["observerWardsPlaced","sentryWardsPlaced","observerWardsDestroyed","sentryWardsDestroyed","buybacks"] as const){
        assert.equal(samples[k].n,1);
        assert.equal(samples[k].mean,p[k]);
      }
      assert.equal(samples.placed.mean,p.observerWardsPlaced!+p.sentryWardsPlaced!);
      assert.equal(samples.destroyed.mean,p.observerWardsDestroyed!+p.sentryWardsDestroyed!);
      assert.equal(samples.destroyed.mean,p.wardsDestroyed);
    });
  });
}

for (const file of ["private-test/match-9073626519","retest/match-9146505303","match-9146505303"]) {
  const path="tools/dota-replay-parser/output/"+file+".json";
  if(existsSync(path))test("local parser export "+file,()=>{
    const r=parseReplay(readFileSync(path,"utf8"));
    assert.equal(r.players.length,10);
    assert.equal(r.match.matchId,file.split("-").pop());
    if (file.startsWith("private")) {
      assert.equal(clock(r.match.durationSeconds),"66:38");assert.equal(r.draft.length,24);
      assert.equal(r.players[0].towerDamage,0);assert.equal(r.players[0].rawHeroDamageReceived,31519);
      assert.equal(r.players[0].heroDamageReductionPercent,44.34);
    } else {
      assert.equal(r.players[5].heroId,150);assert.equal(r.match.radiantScore,46);
      assert.equal(r.status,file.startsWith("retest")?"success":"partial");
    }
  });
}
