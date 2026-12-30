"use client"
import {useState} from "react"
import Link from "next/link"
import {eventClick} from "./sound"
import {useLeague} from "@/lib/store"
import {PageHeader} from "@/components/ui"
import {Portrait} from "@/components/dossier/insignia"
import {labels,localTime,status,type Desk,type Managed} from "@/lib/worlds"
import {useWorlds,type Action} from "./data"
import {Editor} from "./editor"
import {DiscordPanel} from "./discord"
import {GameLinks} from "./matches"

function inputTime(iso:string){
 const d=new Date(iso)
 return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16)
}
function Config({event,act}:{event?:Managed;act:Action}){
 const [revision,setRevision]=useState<number>()
 const [clock]=useState(Date.now)
 return <form className="we-columns" onChange={()=>setRevision(r=>r??event?.version)} onSubmit={async ev=>{
 ev.preventDefault()
 const form=ev.currentTarget
 const values=new FormData(form)
 const read=(name:string)=>String(values.get(name)??"")
 const date=(key:string)=>new Date(read(key)).toISOString()
 const ok=await act(event?"configure":"create",event?.id??null,{...Object.fromEntries(values),version:revision??event?.version,
 visible:values.has("visible"),ranked:values.has("ranked"),starts:date("starts"),opens:date("opens"),closes:date("closes")})
 if(ok){setRevision(undefined);if(!event)form.reset()}
 }}>
 <label>Name<input required name="name" maxLength={90} defaultValue={event?.name??"The Sundered Veil"}/></label>
 <label>Theme<select name="theme" defaultValue={event?.theme}><option value="veil">The Sundered Veil</option><option value="classic">Classic league</option></select></label>
 {(["description","eligibility","rules","rewards"] as const).map(k=><label key={k}>{k}<textarea name={k} maxLength={3000} defaultValue={event?.[k]}/></label>)}
 {(["opens","closes","starts"] as const).map((k,i)=><label key={k}>{["Registration opens","Registration closes","Event starts"][i]}<input name={k} type="datetime-local" required defaultValue={inputTime(event?.[k]??new Date(clock+[-1,47,48][i]*3600000).toISOString())}/></label>)}
 <p>Input times use {Intl.DateTimeFormat().resolvedOptions().timeZone}. Published times use Beirut.</p>
 <label>Registration capacity including reserves<input type="number" name="capacity" min="10" max="50" required defaultValue={event?.capacity??10}/></label>
 <label>Best of · 1, 3, 5 or any odd number<input type="number" name="best" list="formats" min="1" max="99" step="2" required defaultValue={event?.best??3}/><datalist id="formats"><option value="1"/><option value="3"/><option value="5"/></datalist></label>
 <label>Minimum league matches<input type="number" name="minimum" min="0" max="10000" required defaultValue={event?.minimum??0}/></label>
 <div><label><input type="checkbox" name="ranked" defaultChecked={event?.ranked??true}/> Count in league standings</label>
 <label><input type="checkbox" name="visible" defaultChecked={event?.visible??true}/> Public after draft</label></div>
 <button className="button">{event?"Save settings":"Create draft"}</button>
 </form>
}
function Identities({data,act}:{data:Desk;act:Action}){
 const {players}=useLeague()
 const [draft,setDraft]=useState<Record<string,string>>({})
 const playerName=(id:string)=>players.find(p=>p.id===id)?.nickname
 async function link(player:string,discord:string){
  const previous=data.links[player]
  if(previous&&!confirm("Revoke the current Discord link for "+playerName(player)+"?"))return
  if(await act("link",null,{player,discord,previous}))setDraft(d=>{const next={...d};delete next[player];return next})
 }
 return <section id="identities" className="panel"><h2>Discord identities</h2>
 <p>Verify ownership with the player before linking. Unlinking immediately revokes registration access.</p>
 {data.requests.map(r=><div className="filters" key={r.discord}><strong>{playerName(r.player)} · {r.discord}</strong>
 <button onClick={()=>void link(r.player,r.discord)}>Approve request</button><button onClick={()=>void act("reject",null,r)}>Reject</button></div>)}
 {players.map(p=><div className="we-id" key={p.id}>
 <div className="we-person"><Portrait player={p}/><div><strong>{p.nickname} · {p.name}</strong><small>Dota {p.dotaAccountId??"—"} · {data.links[p.id]?"Linked":"Unlinked"}</small></div></div>
 <input inputMode="numeric" aria-label={"Discord ID for "+p.nickname} placeholder="Discord user ID" value={draft[p.id]??data.links[p.id]??""} onChange={ev=>setDraft({...draft,[p.id]:ev.target.value.trim()})}/>
 <button disabled={!/^[1-9]\d{16,19}$/.test(draft[p.id]??"")||draft[p.id]===data.links[p.id]} onClick={()=>void link(p.id,draft[p.id])}>{data.links[p.id]?"Replace":"Link"}</button>
 {data.links[p.id]&&<button onClick={()=>void link(p.id,"")}>Unlink</button>}
 </div>)}
 <details><summary>Identity audit</summary>{data.audit.map((a,i)=><p key={i}>{localTime(a.at)} · {playerName(a.details.player)} · {a.action} · {a.details.old??"—"} → {a.details.new??"—"}</p>)}</details>
 </section>
}
function Manage({event:e,act,busy}:{event:Managed;act:Action;busy:boolean}){
 const {players}=useLeague()
 const [player,setPlayer]=useState("")
 const locked=["cancelled","completed"].includes(e.status)
 const protectedHistory=e.games.length>0||Object.keys(e.honors).length>0||
  e.log.some(r=>["record","attach","detach","completed"].includes(r.action))
 function deleteEvent(){
  if(busy||protectedHistory||!confirm("Permanently delete “"+e.name+"”?\n\nThis removes registrations, the waiting list and proposed teams. This cannot be undone."))return
  void act("delete",e.id,{p_version:e.version,p_confirm_name:e.name})
 }
 const state=(next:string)=>act("status",e.id,{status:next,version:e.version})
 const name=(id:string)=>players.find(p=>p.id===id)?.nickname??"Vacant"
 return <section className="panel">
 <div className="eyebrow">{status(e,Date.now())} · {localTime(e.starts)}</div><h2>{e.name}</h2>
 <div className="filters">
 {e.visible&&e.status!=="draft"&&<Link className="button" onClick={ev=>eventClick(ev,e)} href={"/events/"+e.id}>View event</Link>}
 {!locked&&!e.confirmed&&<><button onClick={()=>void state("upcoming")}>Schedule</button><button onClick={()=>void state("open")}>Open registration</button></>}
 {!locked&&e.confirmed&&!e.games.length&&<><button onClick={()=>void state("playing")}>Start series</button><button onClick={()=>void act("reopen",e.id,{version:e.version})}>Reopen lineup</button></>}
 {!locked&&!e.games.length&&<><button onClick={()=>void state("postponed")}>Postpone</button><button onClick={()=>{if(confirm("Cancel this event permanently?"))void state("cancelled")}}>Cancel event</button></>}
 {!protectedHistory&&["draft","cancelled"].includes(e.status)&&
  <button type="button" className="we-delete" disabled={busy} onClick={deleteEvent}>Delete event</button>}
 </div>
 {protectedHistory&&<p>Permanent deletion is blocked because this event has match history or awarded honors.</p>}
 {!locked&&<details><summary>Event configuration</summary><Config event={e} act={act}/></details>}
 <h3>Registrations · {e.count}/{e.capacity} · {e.waiting} waiting</h3>
 {e.entries.map(r=><div className="we-id" key={r.player}><b>{name(r.player)} · {r.state}</b><small>{localTime(r.joined)} · {r.pref??"Flexible"} {r.alt&&" / "+r.alt}</small>
 {!locked&&!e.confirmed&&<>{r.state==="waiting"&&<button disabled={e.count>=e.capacity} onClick={()=>void act("promote",e.id,{player:r.player})}>Promote</button>}<button onClick={()=>void act("remove",e.id,{player:r.player})}>Remove</button></>}
 </div>)}
 {!locked&&!e.confirmed&&e.status!=="draft"&&<div className="filters"><select aria-label="Add community player" value={player} onChange={ev=>setPlayer(ev.target.value)}><option value="">Select player</option>{players.filter(p=>!e.entries.some(x=>x.player===p.id)).map(p=><option value={p.id} key={p.id}>{p.nickname}</option>)}</select><button disabled={!player} onClick={async()=>{if(await act("add",e.id,{player}))setPlayer("")}}>Add player</button></div>}
 {e.count>=10&&!locked&&<Editor event={e} act={act}/>}
 {e.confirmed&&<GameLinks event={e} act={act} busy={busy}/>}
 <details><summary>Activity and lineup revisions</summary>{e.log.map((r,i)=><p key={i}>{localTime(r.at)} · {r.action} {r.details.revision!=null?" · R"+r.details.revision:""} {r.details.lineup?.map((pid,j)=>(j===5?" / ":" ")+(j%5+1)+" "+name(pid)).join(" · ")}</p>)}</details>
 </section>
}
export function WorldDesk(){
 const {data,error,busy,act,notice}=useWorlds<Desk>(null,true)
 const [selected,setSelected]=useState("")
 const event=(data?.events.find(x=>x.id===selected)??data?.events[0]) as Managed|undefined
 return <div className="worlds we-desk"><PageHeader eyebrow="Owner" title="World Events" description="Schedule series, review teams and connect Discord accounts."/>
 {error&&<p role="alert">{error}</p>}
 {data&&<fieldset disabled={busy}>
 <div className="filters"><Link href="/events">Public events ↗</Link><a href="#identities">Discord identities · {data.requests.length} pending</a></div>
 <div className="we-notice" role="status">{busy?"Saving…":notice}</div>
 {data.events.filter(e=>e.status==="proposed"||e.review).map(e=><button className="we-warning" key={e.id} onClick={()=>setSelected(e.id)}>{e.name} · Review required →</button>)}
 <details className="panel"><summary>Create event</summary><Config act={act}/></details>
 {event&&<><select aria-label="Manage event" value={event.id} onChange={ev=>setSelected(ev.target.value)}>{data.events.map(x=><option key={x.id} value={x.id}>{x.name} · {labels[x.status]}</option>)}</select>
 </>}
 <DiscordPanel event={event}/>
 {event&&<Manage key={event.id} event={event} act={act} busy={busy}/>}
 <Identities data={data} act={act}/>
 </fieldset>}</div>
}
