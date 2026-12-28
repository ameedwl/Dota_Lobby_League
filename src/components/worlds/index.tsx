"use client"
import {useAuth} from "@/lib/auth"
import {joining,localTime,status} from "@/lib/worlds"
import {useWorlds} from "./data"
import Link from "next/link"
import {eventClick} from "./sound"
import {PageHeader} from "@/components/ui"
export function WorldIndex({tab}:{tab:string}){
 const {data,error}=useWorlds(),{isAdmin}=useAuth()
 const now=Date.now()
 const list=data?.events.filter(e=>{
  const archived=["completed","cancelled"].includes(e.status)
  const active=!archived&&(joining(e,now)||e.confirmed||["open","proposed","full"].includes(e.status))
  return tab==="all"|| (tab==="history"?archived:tab==="completed"?e.status==="completed":tab==="active"?active:!active&&!archived)
 })
 return <div className="worlds"><PageHeader eyebrow="Lobby Legends" title="World Events" description="Five positions. Two teams. One series."/>
 <div className="filters">{["all","upcoming","active","completed","history"].map(t=><Link className={"filter "+(tab===t?"active":"")} key={t} href={t==="all"?"/events":"/events/"+t}>{t}</Link>)}{isAdmin&&<Link className="button" href="/admin/events">Manage events</Link>}</div>
 {error||(!list?"Loading events…":!list.length?"No events here yet.":list.map(e=><Link className={"world-row "+e.theme} onClick={ev=>eventClick(ev,e)} href={"/events/"+e.id} key={e.id}>
 <div><div className="eyebrow">{status(e,now)} · Best of {e.best}</div><h2>{e.name}</h2><p>{localTime(e.starts)}</p><p>{e.description}</p></div>
 <strong>{e.winner?e.winner+" victory":e.confirmed?e.wins.join(" – "):e.count+" / "+e.capacity}　→</strong></Link>))}
 </div>
}
