import { useState, type CSSProperties } from "react";
import { Axe, BowArrow, Flame, Leaf, MoonStar, Orbit, Skull, Snowflake, Swords, Waves, Zap, Sun } from "lucide-react";
import type { Player } from "@/lib/types";

// Cosmetic affinities only. They never determine position or performance.
const affinities = [
  {ids:[2,4,14,18,38,54,59,70,77,81,95,96,104,129,137], icon:Axe, color:"#ff9275", hue:-22},
  {ids:[5,6,31,64,68,100,112], icon:Snowflake, color:"#96d9ff", hue:168},
  {ids:[11,25,37,49,56,65,69,106,110,128], icon:Flame, color:"#ffa160", hue:-12},
  {ids:[3,13,33,41,46,50,55,61,67,74,75,79,119,126], icon:Orbit, color:"#c4a3ff", hue:228},
  {ids:[9,20,32,44,48,60,88,102,109,121], icon:MoonStar, color:"#85e7e5", hue:146},
  {ids:[10,23,28,29,89,93,94], icon:Waves, color:"#76d4ff", hue:158},
  {ids:[21,35,62,123], icon:BowArrow, color:"#bfe991", hue:55},
  {ids:[26,30,36,39,42,43,45,85,92,108,138], icon:Skull, color:"#96e4bc", hue:110},
  {ids:[27,40,47,53,58,73,80,83,86,107,155], icon:Leaf, color:"#a9e892", hue:74},
  {ids:[15,17,22,34,51,52,71,84,87,91,101,113], icon:Zap, color:"#9bbcff", hue:198},
  {ids:[57,66,90,111,135], icon:Sun, color:"#ffe494", hue:8},
];
function affinity(id?: number) {
  return affinities.find(a => id && a.ids.includes(id)) ?? {icon:Swords,color:"#efbe78",hue:0};
}
export function palette(id?: number) {
  const {color,hue} = affinity(id);
  return {"--sigil":color, "--tint":hue + "deg"} as CSSProperties;
}
export function Sigil({id}: {id:number}) {
  const Icon = affinity(id).icon;
  return <span className="ld-sigil" aria-hidden="true">
    <svg viewBox="0 0 120 120" fill="none" stroke="currentColor">
      <circle cx="60" cy="60" r="51" strokeDasharray="1 4.34" strokeWidth="4"/>
      <circle cx="60" cy="60" r="46"/><circle cx="60" cy="60" r="38" opacity=".5"/>
      {[0,90,180,270].map(a => <path key={a} transform={`rotate(${a} 60 60)`} d="M40 20 60 2 80 20 60 11Z M57 17l3 -4 3 4 -3 5Z" fill="currentColor"/>)}
      <path d="M29 29 91 29 91 91 29 91Z" opacity=".5" transform={`rotate(${id * 13} 60 60)`}/>
    </svg>
    <Icon strokeWidth={1.35}/>
  </span>;
}

const marks = [
  "M24 3 29 13 26 32H22L19 13Z M13 27 24 33 35 27 32 34 26 36 24 45 22 36 16 34Z M5 12 16 19 17 25 8 20Z M43 12 32 19 31 25 40 20Z",
  "M24 2 33 22 24 36 15 22Z M5 12 12 16 10 23 19 37 19 43 4 24Z M43 12 36 16 38 23 29 37 29 43 44 24Z",
  "M4 7 20 12 24 5 28 12 44 7 39 31 24 44 9 31Z M12 16 16 29 24 36 32 29 36 16 27 20 24 29 21 20Z",
  "M24 4 30 14 24 19 18 14Z M2 9 19 20 21 28 9 22Z M46 9 29 20 27 28 39 22Z M6 25 24 33 42 25 35 36 28 37 24 45 20 37 13 36Z",
  "M24 2 30 18 45 24 30 30 24 46 18 30 3 24 18 18Z M24 16 19 24 24 32 29 24Z M6 6 17 11 12 16Z M42 6 31 11 36 16Z",
];
export function Emblem({role}: {role:number}) {
  return <svg viewBox="0 0 48 48" width="48" height="48" aria-hidden="true">
    <path d={marks[role-1]} fill="currentColor" fillRule="evenodd"/>
  </svg>;
}

export function Portrait({player}: {player:Player}) {
  const [failed,setFailed] = useState("");
  const url = player.avatarUrl;
  return <span className="ld-face" aria-hidden="true">
    {url && url !== failed && /^(data:image\/jpeg;base64,|https?:\/\/|\/(?!\/))/i.test(url) ?
      // eslint-disable-next-line @next/next/no-img-element -- user avatars can use arbitrary external hosts
      <img src={url} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(url)}/> :
      Array.from(player.nickname).slice(0,2).join("").toUpperCase()}
  </span>;
}
