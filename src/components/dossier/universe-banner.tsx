/* eslint-disable @next/next/no-img-element -- Static WebPs, local object URLs and immutable bucket assets share a fallback. */
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { artUrl, level, podium, realms, resolveWorld, sealSeed, type RealmKey, type Settings, type UniverseState } from "@/lib/universes";
import type {PlayerStats} from "@/lib/types";
import {palette} from "./insignia";

type World=ReturnType<typeof resolveWorld>;
export type Preview = {config:Settings; banner?:string; emblem?:string; mobile?:boolean};
const seen = new Set<string>();
function remember(key:string) {
  seen.add(key);
  try { window.localStorage.setItem(key,"1"); } catch { /* session memory still works */ }
}
function unseen(key:string) {
  if (seen.has(key) || typeof window==="undefined" || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return false;
  try { return !window.localStorage.getItem(key); } catch { return true; }
}

const src = (key:RealmKey) => "/dossier/"+key+".webp";

function Reveal({event,previous,ready}:{event:string;previous:RealmKey;ready:boolean}) {
  const [active,setActive]=useState(()=>unseen(event));
  const [loaded,setLoaded]=useState(false);
  const playing=loaded && ready;
  useEffect(()=>{
    if(!active) return;
    if(playing) remember(event);
    const timer=window.setTimeout(()=>setActive(false),playing?2000:3500);
    return ()=>window.clearTimeout(timer);
  },[event,playing,active]);
  if(!active) return null;
  return <div className={"lu-before"+(playing?" lu-reveal":"")} aria-hidden="true">
    <img alt="" src={src(previous)} style={{"--lu-mobile-x":realms[previous].focus+"%"} as CSSProperties}
      onLoad={()=>setLoaded(true)} onError={()=>setActive(false)}/>
    <i/>
  </div>;
}

function Scene({world,preview,id,generation}:{world:World;preview?:Preview;id:string;generation:number}) {
  const wanted=preview?.banner || artUrl(world.banner) || src(world.key);
  const [failed,fail]=useState<string>();
  const [loaded,ready]=useState<string>();
  const url=failed===wanted ? src("eclipse") : wanted;
  const event=["ll-world",id,generation,world.reveal,world.key].join("-");
  return <>
    <img className={"ld-scene lu-art"+(world.knight?" lu-knight":"")} alt="" src={url}
      onLoad={()=>ready(url)} onError={()=>fail(wanted)} fetchPriority="high"/>
    {!preview && world.config.intensity>0 && world.effect!=="still" && world.reveal && failed!==wanted &&
      <Reveal key={event} event={event} previous={world.reveal} ready={loaded===wanted}/>}
  </>;
}

const glyphs=[
  "M8 9 16 16 24 9 21 21 16 25 11 21Z M16 6V16",
  "M7 12 16 18 25 12 20 21 16 25 12 21Z M10 8 16 13 22 8",
  "M16 5 20 13 26 16 20 19 16 27 12 19 6 16 12 13Z M16 12V20",
  "M6 16 16 7 26 16 16 25Z M12 16 16 12 20 16 16 20Z",
  "M8 8 16 14 24 8 22 15 16 23 10 15Z M16 14V27",
  "M7 20 12 10 16 19 20 10 25 20 16 25Z M16 5V10",
];

function Seal({id,url}:{id:string;url?:string|null}) {
  const seed=sealSeed(id);
  const [failed,fail]=useState("");
  return <span className="lu-seal" aria-hidden="true">
    {url && failed!==url ? <img src={url} alt="" onError={()=>fail(url)}/> :
      <svg viewBox="0 0 32 32" fill="none" stroke="currentColor">
        <circle cx="16" cy="16" r="14" strokeDasharray={1+" "+(1+seed%4)}/>
        <path strokeWidth="1.65" d={glyphs[seed%glyphs.length]}/>
        <path d="M4 10 16 2 28 10 M4 22 16 30 28 22" opacity=".6"/>
      </svg>}
  </span>;
}

export function UniverseBanner({stat,state,signature,preview,children}:{
  stat:PlayerStats;state:UniverseState;signature?:number;preview?:Preview;children:ReactNode;
}) {
  const world=resolveWorld(state,signature,preview?.config);
  const {config:c}=world;
  const style={
    ...palette(signature), ...(world.accent && {"--sigil":world.accent}),
    "--lu-x":c.desktopX+"%", "--lu-y":c.desktopY+"%",
    "--lu-mobile-x":world.mobileX+"%", "--lu-mobile-y":c.mobileY+"%",
    "--lu-power":c.intensity/100,
  } as CSSProperties;
  const seed=sealSeed(stat.player.id);
  return <header className={"profile-head ld-banner lu"+(preview?.mobile?" lu-mobile":"")} style={style}
    data-rank={podium(stat.rank)} data-streak={level(stat.currentWinStreak)}
    data-effect={c.intensity ? world.effect : "still"} data-world={world.key}>
    <Scene world={world} preview={preview} id={stat.player.id} generation={state.generation}/>
    <div className="lu-air" aria-hidden="true">
      {Array.from({length:12},(_,i)=><i key={i} style={{
        left:(31+((seed+i*29)%68))+"%",top:(10+((seed+i*19)%62))+"%",
        animationDelay:-(i*1.73)+"s",animationDuration:(6+i%6)+"s",
      }}/>)}
    </div>
    {children}
    <div className="lu-crest">
      <span>{c.title || world.realm.name}</span>
      <Seal id={stat.player.id} url={preview?.emblem || artUrl(c.emblem)}/>
    </div>
  </header>;
}
