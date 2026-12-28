"use client"
import {useState} from "react"
import {useLeague} from "@/lib/store"
import {roles,type Lock,type Managed} from "@/lib/worlds"
import type {Action} from "./data"
import {Portrait} from "@/components/dossier/insignia"

export function Editor({event:e,act}:{event:Managed;act:Action}){
 const {players}=useLeague()
 const pool=e.entries.filter(x=>x.state==="joined")
 const initial=e.lineup??pool.slice(0,10).map(p=>p.player)
 const [draft,setDraft]=useState<{ids:string[];locks:Record<string,Lock>;version:number}>()
 const [seed,setSeed]=useState(e.id)
 const ids=draft?.ids??initial,locks=draft?.locks??e.locks
 const stale=draft&&draft.version!==e.version
 function change(next:string[],locked=locks){
  setDraft({ids:next,locks:locked,version:draft?.version??e.version})
 }
 function move(i:number,id:string){
  if(i<0||i>9)return
  const copy=ids.slice(),j=ids.indexOf(id),updated={...locks}
  if(j>=0&&id)copy[j]=copy[i]
  else delete updated[copy[i]]
  copy[i]=id;change(copy,updated)
 }
 const fits=ids.map((id,i)=>e.ratings?.[id]?.[i%5])
 const strength=(side:number)=>fits.slice(5*side,5*side+5).reduce((sum,r)=>sum+(r?.strength??0),0)
 const gap=Math.abs(strength(0)-strength(1))
 const invalid=ids.length!==10||new Set(ids).size!==10||ids.some(id=>!id||!pool.some(p=>p.player===id))
 const conflicts=ids.some((id,i)=>locks[id]&&((locks[id].team!=null&&locks[id].team!==Math.floor(i/5))||(locks[id].pos!=null&&locks[id].pos!==i%5+1)))
 async function save(action:string){
  if(action==="confirm"&&!confirm("Publish both lineups and lock registrations?"))return
  if(await act(action,e.id,{lineup:ids,locks,seed,version:e.version}))setDraft(undefined)
 }
 return <div className="we-editor"><h2>Team review</h2>
 <p>{e.review?"Review required. ":""}Drag to swap or choose a name. Each slot fixes one position. Strength is a relative estimate.</p>
 {stale&&<p role="alert">The roster changed. Your draft is preserved. Reset to load the current roster.</p>}
 <div className="we-columns">{[0,1].map(side=><section key={side}><h3>{side?"Dire":"Radiant"} · {strength(side).toFixed(1)}</h3>
 {roles.map((role,index)=>{
 const i=side*5+index,id=ids[i],p=players.find(p=>p.id===id),lock=locks[id]??{},r=fits[i],reg=pool.find(x=>x.player===id)
 const mismatch=reg?.pref&&reg.pref!==index+1&&reg.alt!==index+1
 return <div key={role} className="we-slot" draggable={!!id&&!e.confirmed} onDragStart={ev=>ev.dataTransfer.setData("text/plain",id)}
 onDragOver={ev=>ev.preventDefault()} onDrop={ev=>{ev.preventDefault();const v=ev.dataTransfer.getData("text/plain");if(!e.confirmed&&ids.includes(v))move(i,v)}}>
 <strong>{i%5+1} · {role}</strong>
 <div className="we-person">{p&&<Portrait player={p}/>}<select disabled={e.confirmed} aria-label={(side?"Dire ":"Radiant ")+role} value={id??""} onChange={ev=>move(i,ev.target.value)}>
 <option value="">Choose player</option>{pool.map(x=><option key={x.player} value={x.player}>{players.find(p=>p.id===x.player)?.nickname}</option>)}</select></div>
 <small>{r?"Fit "+r.fit+" · Strength "+r.strength+" · "+r.n+" role games":"Unassigned"}</small>
 {mismatch&&<small className="we-warning">Outside preferred positions</small>}
 {id&&!e.confirmed&&<div className="filters">{(["team","pos"] as const).map(field=><label key={field}><input type="checkbox" checked={lock[field]!=null} onChange={ev=>change(ids,{...locks,[id]:{...lock,[field]:ev.target.checked?(field==="team"?side:index+1):undefined}})}/> Lock {field==="team"?"team":"role"}</label>)}</div>}
 </div>
 })}</section>)}</div>
 {invalid?<p role="alert">Fill all ten slots with distinct current registrations.</p>:conflicts?<p role="alert">A locked assignment moved. Restore or unlock it.</p>:<p className={gap>16?"we-warning":""}>Estimated strength gap · {gap.toFixed(1)} {gap>16?" · Review this imbalance":""}</p>}
 {!e.confirmed&&<><div className="filters">
 <button type="button" onClick={()=>change([...ids.slice(5),...ids.slice(0,5)])}>Swap sides</button>
 <button type="button" onClick={()=>change(Array(10).fill(""),{})}>Start manually</button>
 <button type="button" onClick={()=>setDraft(undefined)}>Reset draft</button>
 <label>Seed <input maxLength={64} value={seed} onChange={ev=>setSeed(ev.target.value)}/></label></div>
 <div className="filters">{["generate","save","confirm"].map((action,i)=><button type="button" className={i===2?"button":"button secondary"} key={action} disabled={!!(invalid||conflicts||stale)} onClick={()=>void save(action)}>{["Regenerate unlocked","Save proposal","Confirm teams"][i]}</button>)}</div></>}
 </div>
}
