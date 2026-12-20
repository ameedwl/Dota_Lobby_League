"use client";
import {FormEvent,useEffect,useState} from "react";
import {useAuth} from "@/lib/auth";
import {PageHeader,Avatar,FormDots,PlayerProfileLink,AnthemCreatorBadge} from "@/components/ui";
import {useLeague} from "@/lib/store";
import {calculatePlayerStats} from "@/lib/stats";
import {Plus} from "@/components/icons";
import type {Player} from "@/lib/types";

// Decode and re-encode a small square JPEG. Originals and EXIF never leave the device.
async function thumbnail(file:File){
  if(!["image/jpeg","image/png","image/webp"].includes(file.type)||!file.size||file.size>5*1024*1024)
    throw new Error("Choose a JPEG, PNG or WebP image up to 5 MB.");
  const image=await createImageBitmap(file);
  try {
    const canvas=document.createElement("canvas");
    canvas.width=canvas.height=160;
    const context=canvas.getContext("2d");
    if(!context)throw new Error("Image processing is unavailable.");
    const side=Math.min(image.width,image.height);
    context.drawImage(image,(image.width-side)/2,(image.height-side)/2,side,side,0,0,160,160);
    const data=canvas.toDataURL("image/jpeg",0.83);
    if(!data.startsWith("data:image/jpeg;base64,")||data.length>32768)throw new Error("Choose a smaller image.");
    return data;
  } finally {image.close();}
}

function PlayerForm({player,onSaved}:{player?:Player;onSaved:()=>void}){
  const {isAdmin,canManageMatches,error}=useAuth(),store=useLeague();
  const [name,setName]=useState(player?.name??""),[nickname,setNick]=useState(player?.nickname??"");
  const [steam,setSteam]=useState(player?.steamId??""),[dotaAccount,setDotaAccount]=useState(player?.dotaAccountId??"");
  const [picture,setPicture]=useState(player?.avatarUrl),[message,setMessage]=useState("");
  const [saving,setSaving]=useState(false),[reading,setReading]=useState(false);

  async function choose(file:File){
    setReading(true);setMessage("");
    try{setPicture(await thumbnail(file));}
    catch(e){setMessage(e instanceof Error?e.message:"Cannot read this image.");}
    finally{setReading(false);}
  }
  async function submit(e:FormEvent){
    e.preventDefault();
    if(saving||reading||error||!canManageMatches||(player&&!isAdmin))return;
    if(!name.trim()||!nickname.trim())return setMessage("Display name and username are required.");
    const p={...player,id:player?.id??crypto.randomUUID(),name:name.trim(),nickname:nickname.trim().toUpperCase(),
      steamId:steam.trim()||undefined,dotaAccountId:dotaAccount.trim()||undefined,avatarUrl:picture,
      createdAt:player?.createdAt??new Date().toISOString()};
    setSaving(true);
    const issue=await(player?store.updatePlayer(p):store.addPlayer(p));
    setSaving(false);
    if(issue)return setMessage(issue);
    onSaved();
  }
  return <form className="panel" onSubmit={submit} style={{marginBottom:20}}>
    <h2>{player?"Edit player":"Add player"}</h2>
    {!isAdmin&&<p className="muted">Check the details carefully. Only the Owner can edit a saved profile.</p>}
    <fieldset disabled={saving} className="grid two-col">
      <div className="field"><label htmlFor="player-name">Display name</label><input id="player-name" required maxLength={120} value={name} onChange={e=>setName(e.target.value)} placeholder="Player name"/></div>
      <div className="field"><label htmlFor="player-nickname">Username (nickname)</label><input id="player-nickname" required maxLength={60} value={nickname} onChange={e=>setNick(e.target.value)} placeholder="In-game alias"/></div>
      <div className="field"><label htmlFor="player-steam">Steam ID (optional)</label><input id="player-steam" maxLength={120} value={steam} onChange={e=>setSteam(e.target.value)}/></div>
      <div className="field"><label htmlFor="player-dota-account">Dota Account ID (optional)</label><input id="player-dota-account" inputMode="numeric" value={dotaAccount} onChange={e=>setDotaAccount(e.target.value)}/><small className="muted">Steam32 account ID used by OpenDota. Each account can belong to one player.</small></div>
      <div className="field"><label htmlFor="player-picture">Profile picture (optional)</label>
        <input id="player-picture" type="file" accept="image/jpeg,image/png,image/webp" disabled={reading}
          onChange={e=>{const file=e.target.files?.[0];e.target.value="";if(file)void choose(file);}}/>
        <small className="muted">JPEG, PNG or WebP up to 5 MB. Centered square crop.</small>
        {picture&&<div className="filters">
          {/* eslint-disable-next-line @next/next/no-img-element -- local preview */}
          <img width="64" height="64" referrerPolicy="no-referrer" src={picture} alt="Player preview"/>
          <button type="button" className="filter" disabled={reading} onClick={()=>setPicture(undefined)}>Remove picture</button>
        </div>}
      </div>
    </fieldset>
    {(message||error)&&<p className="alert" role="alert">{message||error}</p>}
    <button disabled={saving||reading||!!error} className="button">{reading?"Reading image…":saving?"Saving…":player?"Save changes":"Create player"}</button>
  </form>;
}

export default function Page(){
  const {isAdmin,canManageMatches,user}=useAuth(),store=useLeague(),stats=calculatePlayerStats(store.players,store.matches);
  const [open,setOpen]=useState(false),[editing,setEditing]=useState<Player>(),[message,setMessage]=useState("");
  useEffect(()=>{if(new URLSearchParams(window.location.search).get("add")==="1")setOpen(true);},[]);
  function edit(id:string){
    if(!isAdmin)return;
    setEditing(store.players.find(p=>p.id===id));setMessage("");setOpen(true);
  }
  return <><PageHeader eyebrow="The roster" title="Players" description="Meet the competitors fighting for the top of the table."
    action={canManageMatches&&<button className="button" onClick={()=>{setEditing(undefined);setMessage("");setOpen(!open||!!editing);}}><Plus size={15}/> {open&&!editing?"Cancel":"Add player"}</button>}/>
    {message&&<div className={message.includes("success")?"alert success":"alert"}>{message}</div>}
    {canManageMatches&&open&&(!editing||isAdmin)&&<PlayerForm key={String(user?.id)+(editing?.id??"new")} player={editing}
      onSaved={()=>{setEditing(undefined);setOpen(false);setMessage("Player saved successfully.");}}/>}
    <div className="grid players-grid">{stats.map((s,i)=><article className={`player-card competitor-card ${i===0?"rank-1":""}`} key={s.player.id}><div className="competitor-heading"><span className={i===0?"champion-label":"eyebrow"}>{i===0?"Season leader":"Competitor"} · #{i+1}</span></div><PlayerProfileLink playerId={s.player.id} className="inline-player profile-card-link"><Avatar player={s.player}/><span><span className="player-name">{s.player.nickname}</span><span className="muted profile-real-name" style={{display:"block"}}>{s.player.name}</span><AnthemCreatorBadge playerId={s.player.id} compact/></span></PlayerProfileLink><div className="profile-metrics"><div><strong>{s.games}</strong><span>Games</span></div><div><strong>{s.wins}–{s.losses}</strong><span>W–L record</span></div><div><strong>{s.winRate.toFixed(0)}%</strong><span>Win rate</span></div><div><strong>{s.mvps}</strong><span>MVP awards</span></div></div><div className="profile-form"><div><span className="metric-label">Recent form</span><FormDots form={s.recentForm}/>{!s.games&&<span className="muted">Awaiting debut</span>}</div><div className="streak-block"><span className="metric-label">Streak</span><span className={s.streakType==="W"?"badge win":s.streakType==="L"?"badge loss":"badge"}>{s.currentStreak?`${s.currentStreak}${s.streakType}`:"—"}</span></div></div>{isAdmin&&<details className="player-management"><summary aria-label={`Manage ${s.player.nickname}`}>Manage player</summary><div className="filters"><button className="filter" onClick={()=>edit(s.player.id)}>Edit</button><button className="filter" onClick={async()=>{if(confirm(`Delete ${s.player.name}?`)){setMessage((await store.deletePlayer(s.player.id))??"Player deleted successfully.")}}}>Delete</button></div></details>}</article>)}</div></>}
