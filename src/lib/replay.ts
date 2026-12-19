import {clock,statKeys,statLabels} from "./replay-display";
import Ajv from "ajv";
import schema from "../../tools/dota-replay-parser/match.schema.json";
import { heroName, isKnownHero } from "./heroes";
import { validDotaAccountId } from "./opendota";
import type { LobbyMatch, MatchPlayer, Player, PlayerDetails, Team } from "./types";

export const replayLimit = 256 * 1024;
export type Items = { inventory?: (number|null)[] | null; backpack?: (number|null)[] | null; neutralItem?: number | null };
export type ReplayExtra = Items & {
  partialHeroId?: number; derived: Record<string,number|null>; fieldSources: Record<string,string>;
};
export type DraftEvent = {
  team: Team; isPick: boolean; order: number; heroId: number;
  pickOrder?: number|null; banOrder?: number|null; timestampSeconds?: number|null;
};
export type ReplayPlayer = PlayerDetails & ReplayExtra & {
  name: string|null; accountId: string|null; steamId64: string|null; isBot: boolean|null;
  team: Team; teamSlot: number|null; playerSlot: number|null; heroId: number|null;
};
export type Replay = {
  schemaVersion: 1; status: "success"|"partial"; warnings: string[]; parser:{name:string;version:string};
  match: {matchId:string;winner:Team;startTimeUnix:number;durationSeconds:number|null;
    radiantScore:number|null;direScore:number|null;teamCounts:Record<Team,number>};
  players: ReplayPlayer[]; draft: DraftEvent[];
  diagnostics?: {coreScoreboard:string;draft:string;optionalStatsUnavailable:string[]};
};
export type Mapping = { playerId:string; link:boolean; position:NonNullable<MatchPlayer["confirmedPosition"]>|null };
export type ReplayRequest = {
  p_replay:Replay; p_mappings:Mapping[]; p_id:string; p_create:boolean; p_expected_updated_at:string|null;
  p_confirm:boolean; p_confirm_date:boolean; p_mvp:string|null; p_runner:string|null; p_notes:string|null;
};

let validator: Ajv.ValidateFunction | undefined;
function unique(values: (string|number|null)[], label:string) {
  const present = values.filter(x => x !== null);
  if (new Set(present).size !== present.length) throw new Error("Duplicate " + label + " in replay.");
}
export function parseReplay(text:string):Replay {
  if (!text.length || new TextEncoder().encode(text).length > replayLimit) throw new Error("Choose a nonempty JSON file up to 256 KB.");
  let value;
  try { value = JSON.parse(text); } catch { throw new Error("Invalid JSON. Choose the parser’s exported match file."); }
  if (value?.schemaVersion !== 1) throw new Error("Unsupported replay schema. Export version 1 with the local parser.");
  validator ??= new Ajv({ownProperties:true,strictNumbers:true}).compile(schema);
  if (!validator(value)) {
    const error = validator.errors?.[0];
    throw new Error("Invalid replay at " + (error?.dataPath || "root") + " — " + error?.message + ".");
  }
  const replay = value as Replay;
  const {match:m,players,draft} = replay;
  if (players.length!==10 || players.some(p=>p.isBot) || (["radiant","dire"] as const).some(team =>
    m.teamCounts[team]!==5 || players.filter(p=>p.team===team).length!==5)) throw new Error("A 5v5 replay with ten human players is required.");
  if (!m.winner || !m.startTimeUnix || m.startTimeUnix>2147483647 || m.durationSeconds===0)
    throw new Error("The replay must include a valid date and winner. Duration must be positive when supplied.");
  if (players.some(p=>p.name && p.name.length>1024) || replay.warnings.some(w=>w.length>1024) ||
    draft.length>256 || replay.warnings.length>256) throw new Error("Replay text or draft exceeds import limits.");
  unique(players.map(p=>p.accountId),"account ID");
  unique(players.map(p=>p.playerSlot),"slot");
  unique(players.map(p=>p.heroId),"hero");
  unique(draft.map(d=>d.order),"draft event");
  unique(draft.map(d=>d.heroId),"draft hero");
  for (const p of players) {
    if (statKeys.some(key=>{
      const v=p[key];
      return typeof v==="number" && Math.abs(v)>2147483647;
    })) throw new Error("Player statistic exceeds the supported range.");
    const offset = p.team==="dire" ? 128 : 0;
    if ((p.teamSlot!==null && p.teamSlot>4) || (p.playerSlot!==null && (p.playerSlot<offset || p.playerSlot>offset+4)))
      throw new Error("Player slot disagrees with team.");
    if ((p.accountId && !validDotaAccountId(p.accountId)) ||
      p.steamId64!==(p.accountId ? String(BigInt("76561197960265728")+BigInt(p.accountId)) : null))
      throw new Error("Invalid or conflicting Steam account IDs.");
    if (p.heroId!==null && !isKnownHero(p.heroId)) throw new Error("Unknown hero ID " + p.heroId + ". Update the catalog first.");
  }
  for (const d of draft) {
    if (!isKnownHero(d.heroId)) throw new Error("Unknown draft hero ID " + d.heroId + ".");
    if (d.isPick ? !players.some(p=>p.team===d.team && (p.heroId===d.heroId || p.heroId===null))
      : players.some(p=>p.heroId===d.heroId)) throw new Error("Draft disagrees with the roster for " + heroName(d.heroId) + ".");
  }
  return replay;
}

export function mapReplay(replay:Replay, players:Player[]):Mapping[] {
  return replay.players.map(p=>({
    playerId:(p.accountId && players.find(x=>x.dotaAccountId===p.accountId)?.id) || "",
    position:null,link:false,
  }));
}

export function reviewReplay(replay:Replay, mappings:Mapping[], players:Player[], target?:LobbyMatch) {
  const errors:string[] = [], changes:string[] = [];
  const m=replay.match;
  const dateChanged=!!target && Date.parse(target.playedAt)!==m.startTimeUnix*1000;
  if (target) {
    if (target.dotaMatchId && target.dotaMatchId.replace(/^0+/,"")!==m.matchId) errors.push("Dota match IDs differ.");
    if (target.winner!==m.winner) errors.push("Saved winner is " + target.winner + ".");
    for (const k of ["radiantScore","direScore"] as const) if (target[k]!=null && m[k]!=null && target[k]!==m[k])
      errors.push("Saved " + (k==="radiantScore"?"Radiant":"Dire") + " score is " + target[k] + ".");
    if (dateChanged) changes.push("Keep the original date and time of " + new Date(target.playedAt).toLocaleString() + ".");
    if (target.durationMinutes && m.durationSeconds && Math.round(target.durationMinutes*60)!==m.durationSeconds)
      changes.push("Replace the recorded duration of " + clock(Math.round(target.durationMinutes*60)) + " with " + clock(m.durationSeconds) + ".");
    for (const b of target.bans??[]) {
      if (replay.players.some(p=>p.heroId===b.heroId) || replay.draft.some(d=>d.heroId===b.heroId && (d.isPick || d.team!==b.team)))
        errors.push("Saved " + b.team + " ban conflicts with " + heroName(b.heroId) + ".");
    }
    if (target.mvpPlayerId && target.participants.find(p=>p.playerId===target.mvpPlayerId)?.team!==target.winner)
      errors.push("This historical MVP conflicts with the current winner rule. Review the original match first.");
  }
  if (mappings.length!==10 || mappings.some(x=>!x.playerId) || new Set(mappings.map(x=>x.playerId)).size!==10)
    errors.push("Map all ten players to different profiles.");
  mappings.forEach(({playerId,position},i)=>{
    if (!playerId) return;
    const p=replay.players[i], profile=players.find(x=>x.id===playerId);
    if (!profile || (p.accountId && ((profile.dotaAccountId && profile.dotaAccountId!==p.accountId)
      || players.some(x=>x.id!==playerId && x.dotaAccountId===p.accountId)))) {
      errors.push("Check account assignment for " + (p.name??p.accountId??"slot "+(i+1)) + "."); return;
    }
    if (!target) return;
    const old=target.participants.find(x=>x.playerId===playerId);
    if (!old || old.team!==p.team) errors.push(profile.nickname + " was " + (old ? "on "+old.team : "absent") + " in the saved match.");
    else {
      if (old.heroId && p.heroId && old.heroId!==p.heroId)
        errors.push(profile.nickname + " played " + heroName(old.heroId) + " in the saved match.");
      if (old.confirmedPosition && old.confirmedPosition!==position)
        changes.push(profile.nickname + " position " + old.confirmedPosition + " → " + (position??"unassigned") + ".");
      for (const k of statKeys) {
        const previous = k==="kills"||k==="deaths"||k==="assists" ? old[k] : old.details?.[k as keyof PlayerDetails];
        if (previous!=null && p[k]!=null && p[k]!==previous)
          changes.push(profile.nickname+" · "+statLabels[k]+" "+previous+" → "+p[k]+".");
      }
    }
  });
  return {errors,changes,dateChanged};
}
