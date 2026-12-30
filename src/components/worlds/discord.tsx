"use client"
import {useCallback,useEffect,useRef,useState} from "react"
import {getSupabase} from "@/lib/supabase"
import {localTime,type Managed} from "@/lib/worlds"

type Job={event:string,kind:string,name:string,posted:boolean,pending:boolean,stopped:boolean,failure?:string,attempts:number}
type Panel={configured:boolean,connection:string,enabled:boolean,synced:string|null,overdue:boolean,jobs:Job[]}
const issues:Record<string,string>={
  uncertain:"Delivery unconfirmed. Check #general and remove any stray copy before resending.",
  limit:"Discord rate limit",credentials:"Webhook unavailable. Check the Vercel configuration.",
  missing:"Message removed from Discord. Retry will recreate it if still needed.",
  temporary:"Discord unavailable",timeout:"Delivery timed out",invalid:"Discord rejected the message."
}

export function DiscordPanel({event}:{event?:Managed}){
  const [panel,setPanel]=useState<Panel>()
  const [notice,setNotice]=useState("")
  const [busy,setBusy]=useState(false)
  const running=useRef(false)
  const call=useCallback(async(action:string,job?:Job,world?:Managed)=>{
    if(running.current) return
    if(action==="send_confirmed_test" && !confirm("Send a real Lobby Legends test message to #general in The Bat Cave?")) return
    if(action==="verified_absent" && !confirm("Have you checked #general and removed any copy of this delivery? Confirm only if the message is absent.")) return
    running.current=true
    if(action!=="status"){setBusy(true);setNotice("")}
    try {
      const token=(await getSupabase()?.auth.getSession())?.data.session?.access_token
      if(!token) throw Error()
      const res=await fetch("/api/discord",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},
        body:JSON.stringify({action,event:job?.event??world?.id,kind:job?.kind,version:world?.version})})
      if(!res.ok) throw Error()
      const state:Panel=await res.json()
      setPanel(state)
      if(action==="check") setNotice("Connection test · "+state.connection)
      else if(action!=="status") setNotice(action==="enable"?"Integration enabled.":action==="disable"?"Delivery paused.":"Queued for delivery.")
    } catch {
      setNotice("Discord settings unavailable or event changed. Refresh and check Owner access.")
    } finally {running.current=false;setBusy(false)}
  },[])
  useEffect(()=>{
    void call("status")
    const timer=setInterval(()=>{if(!document.hidden)void call("status")},15000)
    return ()=>clearInterval(timer)
  },[call])
  const current=panel?.jobs.find(j=>j.event===event?.id&&j.kind==="event")
  const eligible=event?.visible && !["draft","completed","cancelled"].includes(event.status)
  return <section className="panel">
    <div className="eyebrow">The Bat Cave · #general</div><h2>Discord Integration</h2>
    {panel&&<>
      <p>{panel.connection} · {panel.enabled?"Enabled":"Disabled"} · Last successful sync {panel.synced?localTime(panel.synced):"—"}</p>
      {panel.enabled&&panel.overdue&&<p role="alert">Sync overdue. Check Supabase Cron, Vault and the Vercel worker configuration.</p>}
      <div className="filters">
        <button disabled={busy||!panel.configured} onClick={()=>void call("check")}>Test Connection</button>
        <button disabled={busy||(!panel.enabled&&!panel.configured)} onClick={()=>void call(panel.enabled?"disable":"enable")}>{panel.enabled?"Disable":"Enable"} integration</button>
        <button disabled={busy||!panel.configured||!panel.enabled||panel.jobs.some(j=>j.kind==="test")} onClick={()=>void call("send_confirmed_test")}>Send Test Message</button>
      </div>
      {panel.jobs.filter(j=>j.failure).map(j=><p key={j.event+j.kind}>
        <strong>{j.kind==="test"?"Test":j.name+" · "+j.kind}</strong> — {issues[j.failure!]??"Delivery failed"} · Attempt {j.attempts}{" "}
        {j.stopped?<button disabled={busy||!panel.enabled} onClick={()=>void call(j.failure==="uncertain"?"verified_absent":"retry",j)}>
          {j.failure==="uncertain"?"Verify absence and resend":"Retry delivery"}</button>:"Automatic retry scheduled"}
      </p>)}
      {current?<p>{event?.name} · {current.stopped?"Delivery stopped":current.pending?"Sync pending":current.posted?"Announced":"Tracking enabled"}</p>:
        eligible&&<p>{event.name} <button className="button" disabled={busy||!panel.configured||!panel.enabled} onClick={()=>void call("announce",undefined,event)}>Announce on Discord</button></p>}
    </>}
    <div aria-live="polite">{notice}</div>
  </section>
}
