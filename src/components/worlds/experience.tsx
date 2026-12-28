"use client"
import Link from "next/link"
import {useEffect,useMemo,useRef,useState} from "react"
import {ArrowLeft,Copy,SlidersHorizontal,Volume2,VolumeX,RotateCcw,X} from "lucide-react"
import {DiscordButton,useWorlds,type Action} from "./data"
import {GameLinks} from "./matches"
import {useLeague} from "@/lib/store"
import {officialOrigin} from "@/lib/domain"
import {useAuth} from "@/lib/auth"
import {calculatePlayerStats} from "@/lib/stats"
import {joining,localTime,preferences,roles,scenePhase,status,type World,type WorldData} from "@/lib/worlds"
import {Portrait} from "@/components/dossier/insignia"

import {bindSound,primeSound,type Playback} from "./sound"

type Scene={update:(state:object)=>void;dispose:()=>void;skip:()=>void;replay:()=>void;sound:(ctx:AudioContext,enabled:boolean)=>void}
const chapters=["The Veil","The Gathering","The Series","Legacy"]
export function Experience({id}:{id:string}){
 const source=useWorlds(id)
 const event=source.data?.events[0]
 if(!source.data||!event)return <div className="panel"><p>{source.error||(source.data?"This event is private or unavailable.":"Opening the realm…")}</p><Link href="/events">All events</Link></div>
 return <Realm event={event} data={source.data} act={source.act} busy={source.busy} notice={source.error||source.notice}/>
}
function Realm({event:e,data,act,busy,notice}:{event:World;data:WorldData;act:Action;busy:boolean;notice:string}){
 const {players,matches}=useLeague(),auth=useAuth()
 const host=useRef<HTMLDivElement>(null),scene=useRef<Scene|null>(null)
 const [chapter,setChapter]=useState(0),[clip,setClip]=useState(""),[playback,setPlayback]=useState<Playback>("starting"),[quality,setQuality]=useState("Auto")
 const [reduced,setReduced]=useState(()=>matchMedia("(prefers-reduced-motion: reduce)").matches)
 const [level,master]=useState(.52),[bed,ambient]=useState(.7),[effects,fx]=useState(.85)
 const [now,setNow]=useState(Date.now),[fallback,still]=useState(true),[message,setMessage]=useState("")
 const [panel,open]=useState(""),[focus,select]=useState(-1)
 const [request,ask]=useState("")
 const [choice,choose]=useState<{pref:number|null;alt:number|null}>()
 const user=players.find(p=>p.id===data.me)
 const [first,second]=preferences(matches,data.me??"")
 const pos=choice??(e.mine?{pref:e.mine.pref,alt:e.mine.alt}:{pref:first??null,alt:second??null})
 const phase=scenePhase(e,now),player=(id:string)=>players.find(p=>p.id===id)
 const active=e.lineup?.[focus],subject=active?player(active):null
 const stats=useMemo(()=>active?calculatePlayerStats(players,matches).find(r=>r.player.id===active):null,[players,matches,active])
 const canJoin=joining(e,now),full=e.count>=e.capacity
 const left=Math.max(0,Math.floor((Date.parse(e.starts)-now)/1000))
 const clock=[Math.floor(left/86400),Math.floor(left/3600)%24,Math.floor(left/60)%60,left%60]
 const classic=e.theme!=="veil"
 const sound=playback==="playing"
 const audio=useRef<ReturnType<typeof bindSound>|null>(null)
 const soundIcon=<>{sound?<Volume2 size={18}/>:<VolumeX size={18}/>}{playback==="blocked"&&<span className="we-enable">Enable Sound</span>}</>
 const snapshot={phase,chapter,reduced,level,bed,effects,quality,confirmed:e.confirmed,count:e.count}
 const latest=useRef(snapshot)
 function toggle(){
  audio.current?.toggle()
 }
 useEffect(()=>{
  const timer=setInterval(()=>setNow(Date.now()),1000)
  return()=>clearInterval(timer)
 },[])
 useEffect(()=>{latest.current=snapshot;scene.current?.update(snapshot)})
 useEffect(()=>{
  if(classic)return
  let live=true
  // Keep the very first tap usable even while the scene module is loading.
  const prime=()=>primeSound(e.id)
  window.addEventListener("pointerup",prime)
  window.addEventListener("keydown",prime)
  function stopPriming(){
   window.removeEventListener("pointerup",prime)
   window.removeEventListener("keydown",prime)
  }
  const src="/veil/scene.js"
  import(/* webpackIgnore: true */src).then(mod=>{
   if(!live||!host.current)return
   const renderer:Scene=mod.mount(host.current,(key:string,value:string|boolean)=>{
    if(!live)return
    if(key==="clip")setClip(String(value))
    if(key==="fallback")still(Boolean(value))
   })
   stopPriming()
   scene.current=renderer;renderer.update(latest.current)
   audio.current=bindSound(e.id,renderer.sound,setPlayback)
  }).catch(()=>{stopPriming();if(live)still(true)})
  return()=>{live=false;stopPriming();audio.current?.dispose();audio.current=null;scene.current?.dispose();scene.current=null}
 },[classic,e.id])
 useEffect(()=>{
  function keys(ev:KeyboardEvent){
   if((ev.target as Element)?.matches("input,select,textarea")||ev.repeat)return
   if(ev.key==="Escape"){scene.current?.skip();open("");select(-1)}
   if(ev.key.toLowerCase()==="m"&&!classic&&scene.current)toggle()
  }
  window.addEventListener("keydown",keys)
  return()=>window.removeEventListener("keydown",keys)
 },[classic])
 useEffect(()=>{choose(undefined);ask("")},[data.me])
 async function change(action:string){
  if(await act(action,e.id,pos)){choose(undefined);open("");setChapter(1)}
 }
 function navigate(i:number){setChapter(i);open("");select(-1)}
 function inspect(i:number){select(i);open("profile")}
 async function copy(){
  const link=officialOrigin+"/events/"+e.id
  try{await navigator.clipboard.writeText(link);setMessage("Event link copied")}
  catch{setMessage(link)}
  setTimeout(()=>setMessage(""),3600)
 }
 const action=()=>{
  if(e.confirmed||(!canJoin&&!e.mine))return <button className="we-join" onClick={()=>navigate(e.winner?3:e.confirmed?1:2)}>{e.winner?"View champions":e.confirmed?"See teams":"Event details"}</button>
  if(!auth.user||!data.discord)return <DiscordButton/>
  if(!user)return <button className="we-join" onClick={()=>open("link")}>Connect profile</button>
  return <button className="we-join" disabled={busy} onClick={()=>e.mine?open("seat"):void change("join")}>{e.mine?e.mine.state==="waiting"?"Waiting list":"My registration":full?"Join waiting list":"Join Event"}</button>
 }
 const winners=e.lineup?.slice(e.winner==="dire"?5:0,e.winner==="dire"?10:5)??[]
 return <div ref={host} className={"we-realm "+(classic?"we-classic ":"")+(chapter||panel?"we-dim ":"")+(clip?"we-cinema":"")} data-phase={phase}>
 {!classic&&<canvas aria-hidden="true" hidden={fallback}/>}<div className="we-shade"/>
 {clip?<><button className="we-skip" onClick={()=>scene.current?.skip()}>Skip cinematic</button>
 <button className="we-skip we-mix" data-veil-sound="" disabled={playback==="starting"} onClick={toggle} aria-label={sound?"Mute sound":"Enable sound"}>{soundIcon}</button>
 <div className="we-reveal">{clip==="full"?(e.confirmed?"Teams confirmed":"Ten have answered"):clip==="victory"?e.winner+" victory":""}
 {clip==="victory"&&<small>{winners.map(id=>player(id)?.nickname).filter(Boolean).join("  ✦  ")}</small>}</div></>:<>
 <div className="we-top"><Link href="/events" aria-label="Back to events"><ArrowLeft size={18}/> <span>Lobby Legends</span></Link>
 <div><button title="Copy event link for Discord" aria-label="Copy event link" onClick={copy}><Copy size={18}/></button>
 {!classic&&<><button title="Replay cinematic" aria-label="Replay cinematic" onClick={()=>scene.current?.replay()} disabled={fallback||reduced}><RotateCcw size={17}/></button>
 <button title="Sound (M)" aria-label={sound?"Mute sound":"Enable sound"} aria-pressed={sound} data-veil-sound="" disabled={playback==="starting"} onClick={toggle}>{soundIcon}</button></>}
 <button aria-label="Event settings" onClick={()=>open(panel==="settings"?"":"settings")}><SlidersHorizontal size={18}/></button></div></div>
 {!chapter&&!panel&&e.confirmed&&!fallback&&e.lineup?.map((id,i)=><button className="we-pillar" key={i} data-slot={i} aria-label={"Inspect "+player(id)?.nickname} onMouseEnter={()=>select(i)} onMouseLeave={()=>select(-1)} onFocus={()=>select(i)} onBlur={()=>select(-1)} onClick={()=>inspect(i)}/>)}
 {!panel&&chapter===0&&<div className="we-hero">
 <div>Radiant　✦　Dire</div><h1 className={e.name.length>30?"we-long":undefined}>{e.name}</h1><i/>
 {action()}
 <div className="we-meta">{user&&<span>{user.nickname} · </span>}{localTime(e.starts)}
 {canJoin&&user&&!e.mine&&<button onClick={()=>open("seat")}>Roles · {pos.pref?roles[pos.pref-1]:"Flexible"}{pos.alt?" / "+roles[pos.alt-1]:""}</button>}</div>
 </div>}
 {((chapter>0||panel)&&<section className="we-panel" key={panel||chapter}>
 <button aria-label="Close panel" className="we-close" onClick={()=>{select(-1);if(panel)open("");else navigate(0)}}><X/></button>
 {!panel?<><h2>{chapters[chapter]}</h2>
 {chapter===1&&<>
 <p>{e.count} / {e.capacity} registered · {e.waiting} waiting · {status(e,now)}</p>
 {e.confirmed&&e.lineup?<div className="we-lineup">{["Radiant","Dire"].map((name,j)=><div key={name}><h3>{name}</h3>{e.lineup!.slice(j*5,j*5+5).map((id,i)=>{
 const p=player(id);return <button key={id} className="we-person" onClick={()=>inspect(j*5+i)}>{p&&<Portrait player={p}/>}<span>{p?.nickname}<small>{i+1} · {roles[i]}</small></span></button>
 })}</div>)}</div>:<p>{e.status==="proposed"?"The Owner is reviewing the proposed teams.":"Teams appear here after confirmation."}</p>}
 {!e.confirmed&&(canJoin||e.mine)&&action()}</>}
 {chapter===2&&<><GameLinks event={e} act={act} busy={busy}/><h3>Event details</h3><p>{e.description}</p><p>{e.rules}</p><p>{e.eligibility} · Minimum {e.minimum} league games</p>
 <p>Registration opens {localTime(e.opens)}<br/>Closes {localTime(e.closes)}</p></>}
 {chapter===3&&<><h3>{e.winner?e.winner+" victory · "+e.wins.join(" – "):"Spoils of victory"}</h3><p>{e.rewards||"Event recognition"}</p>{e.winner&&winners.map(id=><Link key={id} href={"/players/"+id}>{player(id)?.nickname} · {e.honors[id]}<br/></Link>)}</>}
 </>:panel==="settings"?<>
 <h2>Event settings</h2>
 {!classic&&<>
 <label>Graphics <select value={quality} onChange={ev=>setQuality(ev.target.value)}>{["Auto","Low","Medium","High","Ultra"].map(q=><option key={q}>{q}</option>)}</select></label>
 <label><input type="checkbox" checked={reduced} onChange={ev=>setReduced(ev.target.checked)}/> Reduced motion</label>
 <button data-veil-sound="" disabled={playback==="starting"} onClick={toggle}>{sound?"Mute":"Enable"} sound</button>
 {[level,bed,effects].map((v,i)=><label key={i}>{["Volume","Ambience","Effects"][i]}<input type="range" value={v*100} onChange={ev=>[master,ambient,fx][i](+ev.target.value/100)}/></label>)}
 {fallback&&<p>Still mode · All event controls are available.</p>}</>}
 {auth.isAdmin&&<Link href="/admin/events">Manage events ↗</Link>}
 {auth.user?<><p>{user?.nickname??(data.discord?"Discord profile not linked":"Staff session")}</p>
 <button onClick={()=>void auth.signOut().then(()=>open(""))}>Sign out</button></>:<DiscordButton/>}
 </>:panel==="link"?<>
 <h2>Connect your profile</h2><p>Your Discord account is not linked yet. Choose your existing profile for Owner review.</p>
 {data.requested?<p>Request pending. Your access begins after approval.</p>:<><select aria-label="Community profile" value={request} onChange={ev=>ask(ev.target.value)}><option value="">Choose your profile</option>{players.map(p=><option key={p.id} value={p.id}>{p.nickname} · {p.name}</option>)}</select>
 <button disabled={busy||!request} onClick={()=>void act("request",e.id,{player:request})}>Request link</button></>}
 </>:panel==="seat"?<>
 <h2>{user?.nickname}</h2><p>{e.mine?(e.mine.state==="waiting"?"On the waiting list":"Registered")+" · "+localTime(e.mine.joined):"Suggested from your recorded positions"}</p>
 {(["pref","alt"] as const).map(k=><label key={k}>{k==="pref"?"Preferred":"Secondary"}<select disabled={!canJoin} value={pos[k]??""} onChange={ev=>choose({...pos,[k]:Number(ev.target.value)||null})}><option value="">{k==="pref"?"Flexible":"None"}</option>{roles.map((r,i)=><option key={r} value={i+1}>{i+1} · {r}</option>)}</select></label>)}
 {canJoin&&<button disabled={busy||!!(pos.pref&&pos.pref===pos.alt)} onClick={()=>void change(e.mine?"change":"join")}>{e.mine?"Save preferences":full?"Join waiting list":"Join Event"}</button>}
 {e.mine&&!e.confirmed&&["open","full","upcoming","proposed"].includes(e.status)&&<button disabled={busy} onClick={()=>void change("leave")}>Leave event</button>}
 </>:subject&&<><h2>{subject.nickname}</h2><div className="we-person"><Portrait player={subject}/>{subject.name} · {focus<5?"Radiant":"Dire"} · {roles[focus%5]}</div><p>{stats?.games} games · {stats?.wins} wins · {stats?.mvps} MVP</p><Link href={"/players/"+subject.id}>Open profile ↗</Link></>}
 </section>)}
 {!chapter&&!panel&&<><div className="we-bottom"><div>{status(e,now)}<small>{e.confirmed?e.wins.join(" – "):e.count+" / "+e.capacity+" · "+(e.capacity-e.count)+" slots left"}</small></div>
 <div>{left&&!e.confirmed?clock.map((v,i)=><span key={i}>{String(v).padStart(2,"0")}<small>{["Days","Hours","Min","Sec"][i]}</small></span>):e.winner?e.winner+" victory":"Best of "+e.best}</div></div>
 {subject&&<div className="we-tip"><Portrait player={subject}/>{subject.nickname} · {focus<5?"Radiant":"Dire"} · {roles[focus%5]} · {stats?.wins} wins</div>}</>}
 <nav aria-label="Event chapters" className="we-nav">{chapters.map((name,i)=><button key={i} aria-current={i===chapter} onClick={()=>navigate(i)}><b><i>{["I","II","III","IV"][i]}</i></b>{name}</button>)}</nav>
 {(message||notice||busy)&&<div className="we-toast" role="status">{message||(busy?"Updating…":notice)}</div>}
 </>}
 </div>
}
