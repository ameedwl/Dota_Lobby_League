"use client"
import Link from "next/link"
import {eventClick} from "./sound"
import {useWorlds} from "./data"
import {localTime} from "@/lib/worlds"
export function EventHistory({id}:{id:string}){
 const {data}=useWorlds()
 const history=data?.events.filter(e=>e.honors[id])
 return !history?.length?null:<section className="panel" style={{marginTop:18}}><h3>World Events</h3>{history.map(e=><p key={e.id}><Link onClick={ev=>eventClick(ev,e)} href={"/events/"+e.id}>{e.name} · {e.honors[id]} · {localTime(e.starts)}</Link></p>)}</section>
}
