import type { Game } from "./dossier";
import type { Player } from "./types";
import { fortyMinutesTribute } from "./match-tributes";

export const cenkyAccount = "1268324585";
export const effects = ["embers","runes","leaves","shadows","stars","storm","tide","mist","still"] as const;
export type Effect = typeof effects[number];
type Realm = { name: string; effect: Effect; accent: string; heroes: number[]; focus: number };

// A realm key is also its permanent WebP filename. The first hero is the art direction.
export const realms = {
  foundry: { name:"The Brass Caldera", effect:"embers", accent:"#ffaf6c", heroes:[128,34,35,51,72,73,98,105,65,150], focus:83 },
  archive: { name:"The Emerald Archive", effect:"runes", accent:"#80edbe", heroes:[86,27,30,45,50,74,75,76,111,131], focus:81 },
  veil: { name:"Veil of Winter", effect:"leaves", accent:"#bcd8ff", heroes:[44,5,6,9,20,21,31,32,46,48,53,58,62,83,112,123,145], focus:84 },
  gaol: { name:"The Iron Gaol", effect:"shadows", accent:"#ed998b", heroes:[14,4,54,85,96,99,108], focus:76 },
  rift: { name:"The Starbreaker", effect:"stars", accent:"#91d5ff", heroes:[71,33,41,52,55,67,91,103,109,113,126], focus:76 },
  cinders: { name:"The Ashen Choir", effect:"embers", accent:"#ff8260", heroes:[11,26,37,39,49,56,69,79,81,110,121], focus:76 },
  basilisk: { name:"Court of Jade", effect:"mist", accent:"#9de4ab", heroes:[94,16,36,40,42,43,47,61,63,88,107,138], focus:76 },
  nocturne: { name:"The Hollow Moon", effect:"shadows", accent:"#9bb7ff", heroes:[60,3,13,77,92,102,119], focus:76 },
  tempest: { name:"The Sky Monastery", effect:"storm", accent:"#bfbbff", heroes:[17,15,22,64,68,78,87,101,114], focus:76 },
  undertow: { name:"The Drowned Fleet", effect:"tide", accent:"#82e2e5", heroes:[23,10,28,29,89,93,155], focus:76 },
  ironpass: { name:"The Iron Pass", effect:"embers", accent:"#ffab79", heroes:[2,7,18,19,38,59,70,80,82,84,95,97,100,104,137], focus:77 },
  sunforge: { name:"The Sun Forge", effect:"embers", accent:"#ffc16a", heroes:[106,1,8,12,25,57,66,90,120,129,135,136], focus:77 },
  eclipse: { name:"Eclipse Sentinel", effect:"stars", accent:"#efbe78", heroes:[], focus:75 },
} satisfies Record<string,Realm>;

export type RealmKey = keyof typeof realms;
export const realmKeys = Object.keys(realms) as RealmKey[];
export const modes = { evolving:"Evolving Universe", permanent:"Permanent Persona", custom:"Custom Universe" };
export type Settings = {
  mode: keyof typeof modes;
  realm: RealmKey;
  auto: boolean;
  generation: number;
  banner: string | null;
  emblem: string | null;
  accent: string;
  effect: Effect | "auto";
  intensity: number;
  title: string;
  desktopX: number;
  desktopY: number;
  mobileX: number;
  mobileY: number;
};
export type UniverseState = {
  hero: number | null;
  previous: number | null;
  generation: number;
  persona: boolean;
  settings: Settings | null;
  revision: number;
};

export function realmFor(hero?: number | null): RealmKey {
  return hero && realmKeys.find(k => (realms[k].heroes as number[]).includes(hero)) || "eclipse";
}

// Before the migration, replay only complete drafts in the league's deterministic order.
export function replayUniverse(games: Game[]): UniverseState {
  const state: UniverseState = {hero:null, previous:null, generation:0, persona:false, settings:null, revision:0};
  const counts = new Map<number,number>();
  for (const {hero} of [...games].reverse()) {
    if (hero == null) continue;
    const total = (counts.get(hero) ?? 0) + 1;
    counts.set(hero, total);
    if (!state.hero) state.hero = hero;
    else if (hero !== state.hero && total >= (counts.get(state.hero) ?? 0) + 3) {
      state.previous = state.hero;
      state.hero = hero;
      state.generation++;
    }
  }
  return state;
}

export function universeState(player:Player, games:Game[]):UniverseState {
  if (player.universe) return player.universe;
  // Compatibility with pre-migration snapshots that have no linked Steam32 yet.
  const recordedMedusa = !player.dotaAccountId && games.some(g =>
    g.match.id === fortyMinutesTribute.matchId && g.team === "dire" && g.hero === 94);
  return {...replayUniverse(games), persona:player.dotaAccountId === cenkyAccount || recordedMedusa};
}

export function defaults(state:UniverseState): Settings {
  return {
    mode:state.persona ? "permanent" : "evolving", realm:state.persona ? "eclipse" : realmFor(state.hero),
    auto:!state.persona, generation:state.generation, banner:null, emblem:null, accent:"",
    effect:"auto", intensity:60, title:"", desktopX:50, desktopY:0,
    mobileX:realms[state.persona ? "eclipse" : realmFor(state.hero)].focus, mobileY:0,
  };
}

export function resolveWorld(state:UniverseState, signature?:number, draft?: Settings) {
  const saved = draft ?? state.settings;
  const config = saved ?? defaults(state);
  const automatic = config.mode === "evolving" && config.auto;
  const overridden = saved && saved.generation === state.generation;
  const key = (automatic && !overridden) || !realmKeys.includes(config.realm) ? realmFor(state.hero) : config.realm;
  const realm = realms[key];
  const knight = config.mode === "permanent" && key === "eclipse" && !config.banner;
  const previous = saved && saved.generation === state.generation - 1 && realmKeys.includes(saved.realm) ? saved.realm : realmFor(state.previous);
  const reveal = automatic && !overridden && state.previous && previous !== key ? previous : null;
  const effect = config.effect === "auto" ? (knight ? realms[realmFor(signature)].effect : realm.effect) : config.effect;
  return {key, realm, knight, effect, reveal, config, automatic,
    accent:config.accent || (knight ? null : realm.accent),
    banner:config.mode === "evolving" ? null : config.banner,
    mobileX:automatic && !overridden ? realm.focus : config.mobileX};
}

export function level(wins:number) { return wins >= 9 ? 9 : wins >= 6 ? 6 : wins >= 3 ? 3 : 0; }
export function podium(rank:number) { return rank >= 1 && rank <= 3 ? rank : 0; }
export function sealSeed(id:string) {
  let seed=2166136261;
  for (const char of id) seed=Math.imul(seed ^ char.charCodeAt(0),16777619);
  return seed >>> 0;
}
export const bucket = "profile-art";
export function artPath(id:string,kind:"banner"|"emblem",file:string) {
  return id+"/"+kind+"/"+file+".webp";
}
export function artUrl(path:string | null) {
  if (!path || !/^[0-9a-f-]{36}\/(banner|emblem)\/[0-9a-f-]{36}\.webp$/.test(path)) return null;
  const base=process.env.NEXT_PUBLIC_SUPABASE_URL;
  return base ? base+"/storage/v1/object/public/"+bucket+"/"+path : null;
}
