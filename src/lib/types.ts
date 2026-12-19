export type Team = "radiant" | "dire";
export interface Player { id:string; name:string; nickname:string; steamId?:string; dotaAccountId?:string; avatarUrl?:string; createdAt:string; universe?:import("./universes").UniverseState }
// Optional, read-only scoreboard fields use the standalone parser's names and units.
export type PlayerDetails = Partial<Record<
  "kills" | "deaths" | "assists" | "gpm" | "xpm" | "netWorth" | "lastHits" | "denies" |
  "heroDamage" | "towerDamage" | "heroHealing" | "heroDamageReceivedAfterReduction" |
  "heroDamageReductionPercent" | "observerWardsPlaced" | "sentryWardsPlaced" |
  "wardsDestroyed" | "observerWardsDestroyed" | "sentryWardsDestroyed" |
  "level" | "earnedGold" | "earnedXp" | "rawHeroDamageReceived" | "secondsDead" |
  "goldLostOnDeath" | "bountyRunesCollected" | "outpostsCaptured" | "wardsPurchased" |
  "buybacks" | "campsStacked" | "goldSpentOnSupport", number | null
>>;
export interface MatchPlayer {
  playerId:string; team:Team; heroId?:number|null; kills?:number; deaths?:number; assists?:number;
  details?: PlayerDetails | null;
  confirmedPosition?: 1 | 2 | 3 | 4 | 5 | null;
}
export interface MatchBan { team:Team; heroId:number }
export interface LobbyMatch { id:string; notes?:string; replayImported?:boolean; updatedAt?:string; playedAt:string; winner:Team; radiantScore?:number; direScore?:number; durationMinutes?:number; mvpPlayerId?:string|null; runnerUpMvpPlayerId?:string|null; dotaMatchId?:string; bans?:MatchBan[]; participants:MatchPlayer[] }
export interface PlayerStats { player:Player; rank:number; games:number; wins:number; losses:number; winRate:number; currentWinStreak:number; currentLossStreak:number; currentStreak:number; streakType:"W"|"L"|null; bestWinStreak:number; mvps:number; runnerUpMvpCount:number; recentForm:("W"|"L")[] }

export interface MatchScreenshot { id:string; matchId:string; storagePath:string; sortOrder:number; createdAt:string }
