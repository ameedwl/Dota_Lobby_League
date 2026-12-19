import assert from "node:assert/strict";
import { describe, it } from "vitest";
import { decodeSnapshot, encodeMatch, encodePlayer } from "./backend";
import { byGroup, playerGames, roleRadar, series, streakEnd, summarize, teammates } from "./dossier";
import { seedPlayers } from "./fixtures";
import { applyLeagueAction } from "./league";
import { calculatePlayerStats } from "./stats";
import type { LobbyMatch, MatchPlayer } from "./types";

function game(day:number, player:Partial<MatchPlayer> = {}, won = true):LobbyMatch {
  return {
    id:"m"+day, playedAt:new Date(Date.UTC(2026,1,day)).toISOString(),
    winner:won ? "radiant" : "dire", radiantScore:20, direScore:35, durationMinutes:40,
    mvpPlayerId:won ? "p1" : "p6", runnerUpMvpPlayerId:won ? "p6" : "p1",
    participants:seedPlayers.map(({id},i) => ({
      playerId:id, team:i<5 ? "radiant" : "dire", heroId:i+1, ...(!i ? player : {}),
    })),
  };
}

describe("Legend dossier", () => {
  it("keeps unplayed and manual profiles free of fabricated details or positions", () => {
    const manual = game(1);
    manual.participants.forEach(p => delete p.heroId);
    const empty = playerGames("new",[manual]);
    assert.equal(summarize(empty).rate,null);
    assert.equal(streakEnd(empty),null);
    const games = playerGames("p1",[manual,game(2)]);
    assert.equal(summarize(games).detailed,0);
    assert.equal(summarize(games).overallKda,null);
    assert.equal(byGroup(games,"hero")[0].games,1);
    assert.deepEqual(byGroup(games,"role"),[]);
    assert.deepEqual(series(games,"gpm").map(p => p.value),[null,null]);
  });

  it("counts valid zeroes, excludes missing cells and separates overall KDA from per-match means", () => {
    const games = playerGames("p1",[
      game(1,{kills:0,deaths:0,assists:0,details:{gpm:0,observerWardsPlaced:3}}),
      game(2,{details:{kills:10,assists:4,deaths:2,gpm:600,xpm:712,sentryWardsPlaced:0,observerWardsPlaced:0,
        heroDamageReductionPercent:-10,heroHealing:0,observerWardsDestroyed:2,sentryWardsDestroyed:1}},false),
      game(3,{details:{kills:4,gpm:null}}),game(4),
    ]);
    const {samples,overallKda,detailed} = summarize(games);
    assert.equal(detailed,3);
    assert.equal(samples.gpm.n,2);
    assert.equal(samples.gpm.mean,300);
    assert.equal(samples.xpm.n,1);
    assert.equal(samples.kills.n,3);
    assert.equal(samples.kda.mean,3.5);
    assert.equal(overallKda,7);
    assert.equal(samples.participation.mean,35);
    assert.equal(samples.reduction.mean,-10);
    assert.equal(samples.placed.n,1);
    assert.equal(samples.placed.mean,0);
    assert.equal(samples.destroyed.mean,3);
    assert.equal(samples.heroHealing.best?.match.id,"m2");
    assert.deepEqual(series(games,"rate").map(p => Math.round(p.value!)),[100,50,67,75]);
    assert.deepEqual(series(games,"kda").map(p => p.value),[0,7,null,null]);
    assert.equal(playerGames("p1",[{...game(5,{kills:0,assists:0}),radiantScore:0}])[0].values.participation,null);
  });

  it("uses complete drafts and explicit positions, counts awards and separates allies from rivals", () => {
    const games = playerGames("p1",[game(1,{confirmedPosition:3}),game(2,{heroId:11},false),game(3,{heroId:11})]);
    const [signature] = byGroup(games,"hero");
    assert.deepEqual([signature.id,signature.games,signature.mvps,signature.runners],[11,2,1,1]);
    assert.equal(byGroup(games,"role")[0].games,1);
    const allies = teammates("p1",seedPlayers,games);
    assert.equal(allies.length,4);
    assert.ok(allies.every(a => a.games === 3 && a.wins === 2 && a.player.id !== "p6"));
  });

  it("recalculates tied streak endings and records after addition, editing and deletion", () => {
    const initial = {players:seedPlayers,matches:[game(1,{kills:3}),game(2,{},false)]};
    const added = applyLeagueAction(initial,{type:"addMatch",match:game(3,{kills:10})});
    assert.equal(streakEnd(playerGames("p1",added.matches))?.match.id,"m3");
    const edited = applyLeagueAction(added,{type:"updateMatch",match:game(2)});
    assert.equal(calculatePlayerStats(seedPlayers,edited.matches)[0].bestWinStreak,3);
    assert.equal(summarize(playerGames("p1",edited.matches)).samples.kills.best?.match.id,"m3");
    const deleted = applyLeagueAction(edited,{type:"deleteMatch",id:"m3"});
    const games = playerGames("p1",deleted.matches);
    assert.equal(streakEnd(games)?.match.id,"m2");
    assert.equal(summarize(games).samples.kills.best?.match.id,"m1");
    assert.equal(summarize(games).mvps,2);
  });

  it("preserves optional snapshot data without changing match writes", () => {
    const raw = encodeMatch(game(1,{kills:0}));
    const details = {gpm:520, kills:9,assists:10,deaths:0};
    Object.assign(raw.participants[0],{details,confirmed_position:5});
    const {matches} = decodeSnapshot({players:seedPlayers.map(encodePlayer),matches:[raw]});
    const [g] = playerGames("p1",matches);
    assert.equal(g.role,5);
    assert.equal(g.values.gpm,520);
    assert.equal(g.values.kda,10);
    assert.equal("details" in encodeMatch(matches[0]).participants[0],false);
  });

  it("compares only enough complete same-role histories and gives ties half credit", () => {
    const matches = Array.from({length:10},(_,i) => game(i+1));
    matches.forEach((m,i) => m.participants.forEach((p,j) => {
      p.confirmedPosition = ((i < 5 ? [0,5] : [1,6]).includes(j)) ? 1 : 2;
      p.details = {kills:5,deaths:1,assists:2,gpm:j ? 300 : 600,sentryWardsPlaced:0,observerWardsPlaced:1};
    }));
    assert.equal(roleRadar("p1",1,matches.slice(1)),null);
    const radar = roleRadar("p1",1,matches);
    assert.equal(radar?.peers,3);
    assert.equal(radar?.values[0],0.5);
    assert.equal(radar?.values[1],1);
    matches[6].participants[1].details = null;
    assert.equal(roleRadar("p1",1,matches),null);
  });
});
