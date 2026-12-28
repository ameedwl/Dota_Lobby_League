"use client"
import Link from "next/link"
import {useEffect,useState} from "react"
import {useLeague} from "@/lib/store"
import {useAuth} from "@/lib/auth"
import {useWorlds,type Action} from "./data"
import {localTime,type EventMatch,type World} from "@/lib/worlds"

export function EventPicker({value,onChange,apply,onRoster}:{onRoster:(ids:string[]|null)=>void;value?:EventMatch;onChange:(event?:EventMatch)=>void;apply:(ids:string[])=>void}){
 const {isAdmin}=useAuth()
 const {data,error}=useWorlds(null,isAdmin)
 const events=data?.events.filter(e=>e.confirmed&&["confirmed","playing"].includes(e.status))??[]
 const current=events.find(e=>e.id===value?.event)
 useEffect(()=>{onRoster(current?.lineup??null)},[onRoster,current?.lineup])
 if(!events.length&&!value)return null
 return <div className="panel" style={{marginBottom:16}}>
 <div className="filters"><label>World Event <select value={value?.event??""} onChange={e=>onChange(e.target.value?{event:e.target.value,swapped:false}:undefined)}>
 <option value="">Regular league match</option>{events.map(e=><option key={e.id} value={e.id}>{e.name}</option>)}
 {value&&!current&&<option value={value.event}>Event unavailable</option>}</select></label>
 {value&&current?.lineup&&<>
 <label><input type="checkbox" checked={value.swapped} onChange={()=>onChange({...value,swapped:!value.swapped})}/> Event Radiant plays Dire</label>
 <button type="button" className="button secondary" onClick={()=>{const ids=current.lineup!;apply(value.swapped?[...ids.slice(5),...ids.slice(0,5)]:ids)}}>Fill manual lineup</button></>}</div>
 {value&&<p>{error||(!current?"Check event availability.":current.ranked?"Counts toward league standings.":"Exhibition. League streaks and rewards are excluded.")} Substitutions require Owner review. Enriching an existing match keeps its current event link.</p>}
 </div>
}
export function GameLinks({event:e,act,busy}:{event:World;act:Action;busy:boolean}){
 const {allMatches,matches,players}=useLeague(),{isAdmin,canManageMatches}=useAuth()
 const [mid,setMid]=useState(""),[swap,setSwap]=useState(false)
 const linked=new Set(e.games.map(g=>g.id))
 const league=new Set(matches.map(m=>m.id))
 const available=canManageMatches?allMatches.filter(m=>!linked.has(m.id)&&league.has(m.id)===e.ranked):[]
 return <>
 <h3>Event Radiant　{e.wins.join(" – ")}　Event Dire</h3>
 <p>Best of {e.best} · {e.ranked?"League standings":"Exhibition"}</p>
 {e.games.map((g,i)=>{
  const actual=allMatches.find(m=>m.id===g.id)
  const victor=(g.winner==="radiant")!==g.swapped?"Radiant":"Dire"
  return <div className="we-game" key={g.id}><Link href={"/matches/"+g.id}>Game {i+1} · {g.radiant??"–"} / {g.dire??"–"} · {g.review?"Under review":victor+" win"} ↗</Link>
   <small>{g.swapped?"Teams switched sides":"Normal sides"}</small>
   {isAdmin&&<details><summary>Review game</summary>
    {["radiant","dire"].map(t=><p key={t}>{t} · {actual?.participants.filter(p=>p.team===t).map(p=>players.find(x=>x.id===p.playerId)?.nickname).join(", ")}</p>)}
    <div className="filters">{g.review&&<button disabled={busy} onClick={()=>void act("approve",e.id,{match:g.id})}>Approve substitution</button>}
    <button disabled={busy} onClick={()=>void act("side",e.id,{match:g.id})}>Reverse sides</button>
    <button disabled={busy} onClick={()=>{if(confirm("Remove this game from the series? The match record remains."))void act("detach",e.id,{match:g.id})}}>Unlink</button></div>
   </details>}</div>
 })}
 {canManageMatches&&e.confirmed&&!e.winner&&!e.review&&<div className="we-game">
 <Link href={"/add-match?event="+e.id}>Record or import an event game ↗</Link>
 <details><summary>Link an existing match</summary><select aria-label="Existing match" value={mid} onChange={ev=>setMid(ev.target.value)}><option value="">Select a game</option>{available.map(m=><option value={m.id} key={m.id}>{localTime(m.playedAt)} · {m.dotaMatchId??m.id.slice(0,8)} · {m.winner}</option>)}</select>
 <label><input type="checkbox" checked={swap} onChange={()=>setSwap(!swap)}/> Event Radiant played Dire</label>
 <button disabled={!mid||busy} onClick={()=>void act("attach",e.id,{match:mid,swapped:swap})}>Link match</button></details></div>}
 </>
}
