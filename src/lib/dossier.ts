import { hasCompleteHeroes } from "./heroes";
import { sortMatches } from "./stats";
import type { LobbyMatch, MatchPlayer, Player } from "./types";

export const roles = ["Carry", "Mid", "Offlane", "Soft Support", "Hard Support"] as const;
export const metrics = {
  kills: "Kills", deaths: "Deaths", assists: "Assists", kda: "KDA",
  participation: "Kill participation", heroDamage: "Hero damage", towerDamage: "Building damage",
  heroHealing: "Hero healing", received: "Damage received", reduction: "Damage reduction",
  gpm: "GPM", xpm: "XPM", netWorth: "Net worth", lastHits: "Last hits", denies: "Denies",
  placed: "Wards placed", destroyed: "Wards destroyed", campsStacked: "Camps stacked",
  goldSpentOnSupport: "Support gold spent", level: "Hero level", earnedGold: "Gold earned", earnedXp: "XP earned",
  rawHeroDamageReceived: "Damage before reduction", secondsDead: "Seconds dead", goldLostOnDeath: "Gold lost on death",
  bountyRunesCollected: "Bounty runes", outpostsCaptured: "Outposts captured", wardsPurchased: "Wards purchased",
  observerWardsPlaced: "Observers placed", sentryWardsPlaced: "Sentries placed", buybacks: "Buybacks",
  observerWardsDestroyed: "Observers destroyed", sentryWardsDestroyed: "Sentries destroyed",
};
export type Metric = keyof typeof metrics;
const keys = Object.keys(metrics) as Metric[];
function count(value?: number | null) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}
function sum(a?: number | null, b?: number | null) {
  const x = count(a), y = count(b);
  return x === null || y === null ? null : x + y;
}
function scoreboard(match: LobbyMatch, p: MatchPlayer) {
  const d = p.details ?? {};
  const kills = count(p.kills ?? d.kills), deaths = count(p.deaths ?? d.deaths), assists = count(p.assists ?? d.assists);
  const contributions = sum(kills, assists);
  const score = count(p.team === "dire" ? match.direScore : match.radiantScore);
  const reduction = d.heroDamageReductionPercent;
  return {
    kills, deaths, assists,
    kda: contributions !== null && deaths !== null ? contributions / Math.max(deaths, 1) : null,
    participation: contributions !== null && score ? 100 * contributions / score : null,
    heroDamage: count(d.heroDamage), towerDamage: count(d.towerDamage), heroHealing: count(d.heroHealing),
    level: count(d.level), earnedGold: count(d.earnedGold), earnedXp: count(d.earnedXp),
    rawHeroDamageReceived: count(d.rawHeroDamageReceived), secondsDead: count(d.secondsDead),
    goldLostOnDeath: count(d.goldLostOnDeath), bountyRunesCollected: count(d.bountyRunesCollected),
    outpostsCaptured: count(d.outpostsCaptured), wardsPurchased: count(d.wardsPurchased), buybacks: count(d.buybacks),
    observerWardsPlaced: count(d.observerWardsPlaced), sentryWardsPlaced: count(d.sentryWardsPlaced),
    observerWardsDestroyed: count(d.observerWardsDestroyed), sentryWardsDestroyed: count(d.sentryWardsDestroyed),
    received: count(d.heroDamageReceivedAfterReduction),
    reduction: reduction != null && Number.isFinite(reduction) && reduction <= 100 ? reduction : null,
    gpm: count(d.gpm), xpm: count(d.xpm), netWorth: count(d.netWorth),
    lastHits: count(d.lastHits), denies: count(d.denies),
    placed: sum(d.observerWardsPlaced, d.sentryWardsPlaced),
    destroyed: count(d.wardsDestroyed) ?? sum(d.observerWardsDestroyed, d.sentryWardsDestroyed),
    campsStacked: count(d.campsStacked), goldSpentOnSupport: count(d.goldSpentOnSupport),
  } satisfies Record<Metric, number | null>;
}

// Input order is never trusted. Every view uses the same newest-first tie breaker as the leaderboard.
export function playerGames(id: string, matches: LobbyMatch[]) {
  return sortMatches(matches).flatMap(match => {
    const p = match.participants.find(x => x.playerId === id);
    if (!p) return [];
    const values = scoreboard(match, p);
    const position = p.confirmedPosition;
    return [{
      match, values, team: p.team, won: p.team === match.winner,
      mvp: match.mvpPlayerId === id, runner: match.runnerUpMvpPlayerId === id,
      hero: hasCompleteHeroes(match) ? p.heroId! : null,
      role: position && Number.isInteger(position) && position >= 1 && position <= 5 ? position : null,
      detailed: keys.some(k => values[k] !== null),
    }];
  });
}
export type Game = ReturnType<typeof playerGames>[number];

export function summarize(games: Game[]) {
  const wins = games.filter(g => g.won).length;
  const samples = {} as Record<Metric, { n: number; mean: number | null; best: Game | null }>;
  for (const key of keys) {
    let n = 0, total = 0, best: Game | null = null;
    for (const g of games) {
      const value = g.values[key];
      if (value === null) continue;
      total += value;
      n++;
      if (!best || value > best.values[key]!) best = g;
    }
    samples[key] = { n, mean: n ? total / n : null, best };
  }
  const complete = games.filter(g => g.values.kda !== null);
  const totals = complete.reduce((t, {values: v}) => ({
    actions: t.actions + v.kills! + v.assists!, deaths: t.deaths + v.deaths!,
  }), { actions: 0, deaths: 0 });
  return {
    games: games.length, wins, losses: games.length - wins, samples,
    rate: games.length ? 100 * wins / games.length : null,
    overallKda: complete.length ? totals.actions / Math.max(1, totals.deaths) : null,
    mvps: games.filter(g => g.mvp).length, runners: games.filter(g => g.runner).length,
    detailed: games.filter(g => g.detailed).length,
  };
}

export function byGroup(games: Game[], key: "role" | "hero") {
  const groups = new Map<number, Game[]>();
  for (const g of games) {
    const id = g[key];
    if (id === null) continue;
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id)!.push(g);
  }
  return [...groups].map(([id, rows]) => ({id, ...summarize(rows)}))
    .sort((a,b) => b.games - a.games || a.id - b.id);
}
export type Group = ReturnType<typeof byGroup>[number];

export function teammates(id: string, players: Player[], games: Game[]) {
  return players.filter(p => p.id !== id).flatMap(player => {
    const shared = games.filter(g => g.match.participants.some(p => p.playerId === player.id && p.team === g.team));
    const wins = shared.filter(g => g.won).length;
    return shared.length ? [{player, games: shared.length, wins, losses: shared.length - wins, rate: 100 * wins / shared.length}] : [];
  }).sort((a,b) => b.games - a.games || a.player.id.localeCompare(b.player.id));
}

export function streakEnd(games: Game[]) {
  let run = 0, longest = 0, end: Game | null = null;
  for (const g of [...games].reverse()) {
    run = g.won ? run + 1 : 0;
    if (run && run >= longest) { longest = run; end = g; }
  }
  return end;
}

export const trends = {
  rate: "Win rate", kda: metrics.kda, gpm: metrics.gpm, xpm: metrics.xpm,
  heroDamage: metrics.heroDamage, participation: metrics.participation,
};
export type Trend = keyof typeof trends;
export function series(games: Game[], key: Trend) {
  let wins = 0;
  return [...games].reverse().map((game, i) => {
    if (game.won) wins++;
    return {game, value: key === "rate" ? wins * 100 / (i + 1) : game.values[key]};
  });
}

// Career percentile within one confirmed role. Each player has equal weight.
// Require five complete observations per player, including three distinct peers.
export const axes = ["KDA", "GPM", "Low deaths", "Participation", "Vision"];
export function roleRadar(id: string, role: number, matches: LobbyMatch[]) {
  const buckets = new Map<string, {sums: number[]; n: number}>();
  if (!Number.isInteger(role) || role < 1 || role > 5) return null;
  for (const m of matches) {
    const minutes = m.durationMinutes;
    if (!minutes || minutes <= 0) continue;
    for (const p of m.participants) {
      if (p.confirmedPosition !== role) continue;
      const v = scoreboard(m,p);
      if (v.kda === null || v.gpm === null || v.participation === null || v.placed === null || v.deaths === null) continue;
      const values = [v.kda, v.gpm, -v.deaths / minutes, v.participation, v.placed / minutes];
      const bucket = buckets.get(p.playerId) ?? {sums: axes.map(() => 0), n: 0};
      values.forEach((value,i) => bucket.sums[i] += value);
      bucket.n++;
      buckets.set(p.playerId, bucket);
    }
  }
  const me = buckets.get(id);
  const peers = [...buckets].filter(([key,b]) => key !== id && b.n >= 5);
  if (!me || me.n < 5 || peers.length < 3) return null;
  const values = me.sums.map((total, i) => {
    const mine = total / me.n;
    return peers.reduce((sum, [,p]) => {
      const diff = mine - p.sums[i] / p.n;
      return sum + (Math.abs(diff) < 1e-9 ? 0.5 : diff > 0 ? 1 : 0);
    }, 0) / peers.length;
  });
  return {values, n: me.n, peers: peers.length};
}
