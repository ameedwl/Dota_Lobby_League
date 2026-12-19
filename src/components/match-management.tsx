"use client";

import Link from "next/link";
import {useEffect, useState} from "react";
import {useAuth} from "@/lib/auth";
import {getSupabase} from "@/lib/supabase";
import {useLeague} from "@/lib/store";
import type {LobbyMatch} from "@/lib/types";
import {PageHeader} from "./ui";

type Account = {
  user_id:string; account:string; assigned_role:string; granted_at:string|null; revoked_at:string|null;
  registrations:number; recent_action:string|null; recent_at:string|null;
};
type Activity = {
  id:number; occurred_at:string; actor_id:string; actor_role:string; action:string;
  match_id:string|null; dota_match_id:string|null; changes:Record<string,unknown>;
};
type Credits = {registered:string|null; updated:string; source:string|null; lastSource:string};

const roleName=(role:string)=>role==="admin"?"Owner":role==="match_manager"?"Match Manager":"Visitor";
const date=(value:string)=>new Date(value).toLocaleString();
const pageSize=20;

function ActivityLog({accounts=[],actor=""}:{accounts?:Account[];actor?:string}) {
  const {isAdmin}=useAuth(), {matches,players}=useLeague();
  const [rows,setRows]=useState<Activity[]>([]),[page,setPage]=useState(0);
  const [requests,setRequests]=useState(false),[refresh,setRefresh]=useState(0);
  const [status,setStatus]=useState("Loading activity…");
  useEffect(()=>{
    let live=true;
    async function load(){
      const client=getSupabase();
      if(!client)return;
      setStatus("Loading activity…");
      let query=client.from("match_activity").select("*").order("id",{ascending:false});
      if(actor)query=query.eq("actor_id",actor);
      if(requests)query=query.eq("action","Correction requested");
      const result=await query.range(page*pageSize,(page+1)*pageSize);
      if(!live)return;
      setRows(result.data??[]);
      setStatus(result.error?"Could not load activity. Check access and the migration.":result.data?.length?"":"No activity recorded.");
    }
    void load();
    return ()=>{live=false;};
  },[actor,page,requests,refresh]);

  const accountName=(id:string)=>accounts.find(a=>a.user_id===id)?.account??id;
  const label=(s:string)=>players.find(p=>p.id===s)?.nickname??accountName(s);
  function detail(value:unknown):string {
    if(value===null)return "None";
    if(Array.isArray(value))return value.map(detail).join(" / ");
    if(typeof value==="object" && value){
      if("previous" in value && "updated" in value)return detail(value.previous)+" → "+detail(value.updated);
      return Object.entries(value).map(([key,v])=>label(key)+" · "+detail(v)).join(", ");
    }
    return label(String(value));
  }
  return <section className="panel management">
    <div className="section-row"><h2>{isAdmin?"Administration log":"My Recent Activity"}</h2>
      <button className="filter" onClick={()=>{setPage(0);setRefresh(n=>n+1);}}>Refresh</button></div>
    {actor && <p className="eyebrow">{accountName(actor)}</p>}
    {isAdmin && <label className="hero-toggle"><input type="checkbox" checked={requests}
      onChange={e=>{setPage(0);setRequests(e.target.checked);}}/> Correction requests only</label>}
    {status && <p className="muted" role="status">{status}</p>}
    {!status && rows.slice(0,pageSize).map(row=>{
      const match=matches.find(m=>m.id===row.match_id);
      const fields=Object.keys(row.changes);
      return <details className="activity" key={row.id}>
        <summary><strong>{row.action}</strong> {row.dota_match_id?" · Dota "+row.dota_match_id:row.match_id?" · "+row.match_id.slice(0,8):""}
          <span className="muted">{date(row.occurred_at)} · {isAdmin?accountName(row.actor_id):"You"} · {roleName(row.actor_role)}</span>
          <span>{row.action==="Correction requested"?String(row.changes.field):fields.join(" · ")}</span>
        </summary>
        {fields.map(field=><p key={field}><b>{field}</b> · {detail(row.changes[field])}</p>)}
        {row.match_id && <p className="muted">Match · {row.match_id}</p>}
        {match && <Link className="button secondary" href={"/matches/"+match.id+(isAdmin&&row.action==="Correction requested"?"/edit":"")}>
          {isAdmin&&row.action==="Correction requested"?"Review match":"View match"}</Link>}
      </details>;
    })}
    {(page>0||rows.length>pageSize) && <div className="filters">
      <button className="filter" disabled={!page} onClick={()=>setPage(page-1)}>Newer</button>
      <button className="filter" disabled={rows.length<=pageSize} onClick={()=>setPage(page+1)}>Older</button>
    </div>}
  </section>;
}

export function ManagerDashboard(){
  return <>
    <PageHeader eyebrow="Match Manager" title="Match dashboard" description="Publish a battle, complete a scoreboard or update match history."/>
    <div className="grid two-col">
      <section className="panel team-panel"><h2>Add Match</h2>
        <p className="muted">Choose how to enter the teams and result.</p>
        <div className="filters"><Link className="button" href="/add-match">Manual Entry</Link>
          <Link className="button secondary" href="/add-match?method=opendota">OpenDota Import</Link>
          <Link className="button secondary" href="/add-match?method=replay">Replay Import</Link></div>
      </section>
      <section className="panel"><h2>Match history</h2>
        <p className="muted">Attach replay statistics, assign awards or manage screenshots.</p>
        <div className="filters"><Link className="button" href="/matches">Manage Matches</Link>
          <Link className="button secondary" href="/add-match?method=enrich">Enrich Existing Match</Link></div>
      </section>
    </div>
    <ActivityLog/>
  </>;
}

export function UserManagement(){
  const {isAdmin,error}=useAuth();
  const [accounts,setAccounts]=useState<Account[]>([]),[actor,setActor]=useState("");
  const [version,setVersion]=useState(0),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
  useEffect(()=>{
    let active=true;
    async function load(){
      const client=getSupabase();
      if(!client||!isAdmin)return;
      const result=await client.rpc("league_accounts");
      if(!active)return;
      if(result.error)setMessage("Could not load accounts. Check Owner access and the migration.");
      setAccounts(result.data??[]);
    }
    void load();
    return ()=>{active=false;};
  },[version,isAdmin]);
  async function change(account:Account,enable:boolean){
    const client=getSupabase();
    if(!client||!isAdmin||error||busy||account.assigned_role==="admin")return;
    if(!window.confirm((enable?"Grant Match Manager access to ":"Revoke Match Manager access for ")+account.account+"?"))return;
    setBusy(true);
    try{
      const result=await client.rpc("set_match_manager",{p_user_id:account.user_id,p_enabled:enable});
      setMessage(result.error?"Could not change access. Refresh and check permissions.":enable?"Match Manager access enabled.":"Match Manager access revoked.");
      setVersion(v=>v+1);
    }finally{setBusy(false);}
  }
  if(!isAdmin)return null;
  return <>
    <section className="panel management">
      <div className="section-row"><h2>User Management</h2><button className="filter" disabled={busy}
        onClick={()=>{setMessage("");setVersion(v=>v+1);}}>Refresh accounts</button></div>
      <p className="muted">Create the account in Supabase Auth first. Verify the email and user ID before granting access.</p>
      {message && <p role="status">{message}</p>}
      {accounts.map(a=>{
        const manager=a.assigned_role==="match_manager",owner=a.assigned_role==="admin";
        return <article key={a.user_id} className="account-row">
          <div><strong>{a.account}</strong><small className="muted">{a.user_id}</small>
            <span className="eyebrow">{roleName(a.assigned_role)} · {owner||manager?"Active":a.revoked_at?"Revoked":"Read only"}</span></div>
          <div><b>{a.registrations} registered</b>
            {a.granted_at && <small>Granted {date(a.granted_at)}</small>}
            {a.revoked_at && <small>Revoked {date(a.revoked_at)}</small>}
            <small className="muted">{a.recent_at?a.recent_action+" · "+date(a.recent_at):"No recorded activity"}</small></div>
          <div className="filters">
            {!owner && <button className="button secondary" disabled={busy||!!error} onClick={()=>void change(a,!manager)}>
              {manager?"Revoke access":a.revoked_at?"Restore access":"Grant Match Manager"}</button>}
            <button className="filter" aria-pressed={actor===a.user_id} onClick={()=>setActor(actor===a.user_id?"":a.user_id)}>
              {actor===a.user_id?"Show all activity":"Review activity"}</button>
          </div>
        </article>;
      })}
    </section>
    <ActivityLog key={actor+version} accounts={accounts} actor={actor}/>
  </>;
}

export function CorrectionRequest({id}:{id:string}){
  const [field,setField]=useState("Winner"),[status,setStatus]=useState(""),[busy,setBusy]=useState(false);
  const {isManager,error}=useAuth();
  async function request(){
    const client=getSupabase();
    if(!client||busy||!isManager||error)return;
    setBusy(true);
    try{
      const result=await client.rpc("request_match_correction",{p_match_id:id,p_field:field});
      setStatus(result.error?"Could not request review. Check your access.":"Request recorded in the Owner’s log. The match is unchanged.");
    }finally{setBusy(false);}
  }
  return <details className="panel management">
    <summary>Need to correct the result, roster, date or Dota ID? Request Owner review</summary>
    <div className="filters"><select className="filter" aria-label="Correction category" value={field}
      onChange={e=>{setField(e.target.value);setStatus("");}}>
      {["Winner","Participants or teams","Played date","Dota match ID"].map(item=><option key={item}>{item}</option>)}
    </select>
    <button className="button secondary" disabled={busy||!!error} onClick={()=>void request()}>Request correction</button></div>
    {status && <p role="status">{status}</p>}
  </details>;
}

export function MatchCredits({match,revision}:{match:LobbyMatch;revision:number}){
  const [credits,setCredits]=useState<Credits|null>(),[failed,setFailed]=useState(false);
  useEffect(()=>{
    let live=true;
    async function load(){
      const result=await getSupabase()?.rpc("match_credits",{p_match_id:match.id});
      if(live){setFailed(!result||!!result.error);setCredits(result?.data);}
    }
    void load();
    return ()=>{live=false;};
  },[match.id,match.updatedAt,revision]);
  if(failed)return <p className="muted">Attribution unavailable.</p>;
  if(credits===undefined)return null;
  return <p className="muted match-credits">
    Registered by <b>{credits?.registered??"Unrecorded"}</b> · Source <b>{credits?.source??"Unrecorded"}</b>
    {credits && <> · Last updated by <b>{credits.updated}</b> · {credits.lastSource}</>}
  </p>;
}
