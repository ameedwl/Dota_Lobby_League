import type { PlayerDetails } from "./types";
import type { Items } from "./replay";

export const statLabels = {
  kills:"Kills", deaths:"Deaths", assists:"Assists", level:"Hero level", gpm:"GPM", xpm:"XPM",
  lastHits:"Last hits", denies:"Denies", netWorth:"Net worth", earnedGold:"Earned gold", earnedXp:"Earned XP",
  heroDamage:"Hero damage", towerDamage:"Building damage", heroHealing:"Hero healing",
  rawHeroDamageReceived:"Damage before reduction", heroDamageReceivedAfterReduction:"Damage after reduction",
  heroDamageReductionPercent:"Damage reduction (%)", secondsDead:"Seconds dead", goldLostOnDeath:"Gold lost on death",
  bountyRunesCollected:"Bounty runes", outpostsCaptured:"Outposts", observerWardsPlaced:"Observers placed",
  sentryWardsPlaced:"Sentries placed", wardsPurchased:"Wards purchased", wardsDestroyed:"Wards destroyed",
  observerWardsDestroyed:"Observers destroyed", sentryWardsDestroyed:"Sentries destroyed", campsStacked:"Camps stacked",
  goldSpentOnSupport:"Support gold", buybacks:"Buybacks", inventory:"Inventory", backpack:"Backpack", neutralItem:"Neutral item",
} satisfies Record<keyof (PlayerDetails & Items),string>;
export const statKeys = Object.keys(statLabels) as (keyof typeof statLabels)[];

export function clock(seconds:number|null) {
  return seconds==null ? "Unavailable" : Math.floor(seconds/60)+":"+String(seconds%60).padStart(2,"0");
}
