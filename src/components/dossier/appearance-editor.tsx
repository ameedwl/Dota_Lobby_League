import {useEffect, useState, type ReactNode} from "react";
import {useLeague} from "@/lib/store";
import {getSupabase} from "@/lib/supabase";
import {artPath,bucket,defaults,effects,modes,realmKeys,realms,resolveWorld,type Settings,type UniverseState} from "@/lib/universes";
import type {Preview} from "./universe-banner";

type Kind="banner"|"emblem";
const kinds:Kind[]=["banner","emblem"];

async function optimize(file:File,kind:Kind) {
  if (!["image/webp","image/jpeg","image/png"].includes(file.type) || !file.size || file.size>12*1024*1024)
    throw new Error("Choose a JPG, PNG or WebP up to 12 MB.");
  const image=await createImageBitmap(file);
  try {
    const {width,height}=image;
    if(width*height>32000000) throw new Error("Use an image below 32 megapixels.");
    if(kind==="banner" && (width<960 || height<320 || width/height<1.5 || width/height>5))
      throw new Error("Choose a wide banner of at least 960 × 320. A 3:1 crop works best.");
    if(kind==="emblem" && (Math.min(width,height)<96 || Math.max(width,height)>2*Math.min(width,height)))
      throw new Error("Choose a nearly square emblem of at least 96 × 96.");
    const canvas=document.createElement("canvas");
    const scale=Math.min(1,(kind==="banner"?2160:384)/Math.max(width,height));
    canvas.width=Math.round(width*scale);
    canvas.height=Math.round(height*scale);
    const ctx=canvas.getContext("2d");
    if(!ctx) throw new Error("Image conversion unavailable.");
    ctx.drawImage(image,0,0,canvas.width,canvas.height);
    const result=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,"image/webp",.88));
    if(!result || result.type!=="image/webp" || result.size>5242880) throw new Error("Could not prepare a WebP below 5 MB.");
    return result;
  } finally { image.close(); }
}

function useImage(blob?:Blob) {
  const [url,set]=useState<string>();
  useEffect(()=>{
    if(!blob) {set(undefined);return;}
    const next=URL.createObjectURL(blob);
    set(next);
    return ()=>URL.revokeObjectURL(next);
  },[blob]);
  return blob ? url : undefined;
}

export function AppearanceEditor({id,state,close,children}:{
  id:string;state:UniverseState;close:()=>void;children:(preview:Preview)=>ReactNode;
}) {
  const {refresh}=useLeague();
  // Keep the original revision and draft through focus changes and league polling.
  const [initial]=useState(state);
  const [config,set]=useState<Settings>(()=>{
    const w=resolveWorld(initial);
    return {...w.config,realm:w.key,mobileX:w.mobileX,generation:initial.generation};
  });
  const [files,change]=useState<Partial<Record<Kind,Blob>>>({});
  const [mobile,setMobile]=useState(false);
  const [reset,restore]=useState(false);
  const [busy,lock]=useState(false);
  const [message,report]=useState("");
  const banner=useImage(files.banner),emblem=useImage(files.emblem);
  const stale=state.revision!==initial.revision || state.generation!==initial.generation;

  function patch(values:Partial<Settings>) {
    restore(false);
    set(prev=>({...prev,...values}));
    report("");
  }
  async function choose(kind:Kind,file?:File) {
    if(!file || busy) return;
    lock(true);
    try {
      const blob=await optimize(file,kind);
      change(prev=>({...prev,[kind]:blob}));
      patch(kind==="banner"?{mode:"custom",auto:false}:{});
    } catch(e) {report(e instanceof Error?e.message:"Image unavailable.");}
    finally {lock(false);}
  }
  async function save() {
    const client=getSupabase();
    if(!client || busy || stale) return;
    const storage=client.storage.from(bucket);
    const uploads:string[]=[];
    const next={...config,title:config.title.trim()};
    if(next.mode==="evolving") next.banner=null;
    lock(true);
    report("");
    try {
      for(const kind of kinds) {
        const blob=files[kind];
        if(!blob || (kind==="banner" && next.mode==="evolving")) continue;
        const path=artPath(id,kind,crypto.randomUUID());
        const {error}=await storage.upload(path,blob,{contentType:"image/webp",cacheControl:"31536000",upsert:false});
        if(error) throw error;
        uploads.push(path);
        next[kind]=path;
      }
      const result=await client.rpc("save_profile_appearance",{p_player:id,p_revision:initial.revision,p_settings:reset?null:next});
      if(result.error) throw result.error;
    } catch(error) {
      // Never delete previously committed assets on a failed write. RLS also protects referenced uploads.
      if(uploads.length) await storage.remove(uploads).catch(()=>{});
      report((error as {message?:string})?.message || "Save failed. Your draft is still available.");
      lock(false);
      return;
    }
    const removed=kinds.map(k=>initial.settings?.[k]).filter((p):p is string=>!!p && p!==next.banner && p!==next.emblem);
    if(removed.length) await storage.remove(removed).catch(()=>{});
    await refresh();
    close();
  }
  const sliders=[
    ["intensity","Atmosphere intensity"],["desktopX","Desktop horizontal"],["desktopY","Desktop vertical"],
    ["mobileX","Mobile horizontal"],["mobileY","Mobile vertical"],
  ] as const;
  return <>
    {children({config,banner:config.mode==="evolving"?undefined:banner,emblem,mobile})}
    <form className="lu-editor" onSubmit={e=>{e.preventDefault();void save();}}>
      <div className="ld-row"><h2>Profile appearance</h2>
        <button type="button" className="ld-action" aria-pressed={mobile} onClick={()=>setMobile(!mobile)}>
          {mobile ? "Full preview" : "Mobile preview"}</button>
      </div>
      {state.persona && <p>Permanent Persona · Restoring defaults brings back the original eclipse knight and its signature colors.</p>}
      <fieldset disabled={busy}>
        <label>Appearance mode
          <select value={config.mode} onChange={e=>{
            const mode=e.target.value as Settings["mode"];
            patch({mode,auto:mode==="evolving"});
          }}>{Object.entries(modes).map(([v,label])=><option key={v} value={v}>{label}</option>)}</select>
        </label>
        <label>Active universe
          <select value={config.realm} onChange={e=>{
            const realm=e.target.value as Settings["realm"];
            patch({realm,mobileX:realms[realm].focus});
          }}>{realmKeys.map(key=><option value={key} key={key}>{realms[key].name}</option>)}</select>
        </label>
        <label>Atmospheric effect
          <select value={config.effect} onChange={e=>patch({effect:e.target.value as Settings["effect"]})}>
            {["auto",...effects].map(k=><option key={k} value={k}>{k==="auto"?"Follow universe":k}</option>)}
          </select>
        </label>
        <label>Personal title
          <input maxLength={48} value={config.title} onChange={e=>patch({title:e.target.value})} placeholder={realms[config.realm].name}/>
        </label>
        <div>Accent color<div className="ld-row">
          <input type="color" aria-label="Accent color" value={config.accent || realms[config.realm].accent} onChange={e=>patch({accent:e.target.value})}/>
          <button type="button" className="ld-action" onClick={()=>patch({accent:""})}>Use automatic</button>
        </div></div>
        <label>Automatic evolution
          <span><input type="checkbox" checked={config.mode==="evolving" && config.auto}
            disabled={config.mode!=="evolving"} onChange={e=>patch({auto:e.target.checked})}/> Change at a three-game lead</span>
        </label>
        {sliders.map(([key,label])=><label key={key}>{label} · {config[key]}%
          <input type="range" min={0} max={100} value={config[key]} onChange={e=>patch({[key]:Number(e.target.value)})}/>
        </label>)}
        {kinds.map(kind=><div className="lu-upload" key={kind} onDragOver={e=>e.preventDefault()}
          onDrop={e=>{e.preventDefault();void choose(kind,e.dataTransfer.files[0]);}}>
          <label>{kind==="banner"?"Cinematic banner":"Personal emblem"}
            <span>Drop or select a JPG, PNG or WebP · 12 MB max</span>
            <input type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>{void choose(kind,e.target.files?.[0]);e.target.value="";}}/>
          </label>
          {(files[kind] || config[kind]) && <button type="button" className="ld-action"
            onClick={()=>{change(prev=>({...prev,[kind]:undefined}));patch({[kind]:null});}}>Remove {kind}</button>}
        </div>)}
      </fieldset>
      <p>Uploading a banner selects Custom Universe. In Evolving Universe, the selected scene stays until the next qualifying change. The live preview is above.</p>
      {stale && <p role="alert">This appearance changed while you were editing. Cancel and reopen to see the latest version.</p>}
      {message && <p role="alert">{message}</p>}
      <div className="ld-row">
        <button className="button" disabled={busy || stale}>{busy?"Working…":reset?"Save defaults":"Save appearance"}</button>
        <button className="ld-action" disabled={busy} type="button" onClick={close}>Cancel</button>
        <button className="ld-action" disabled={busy} type="button" onClick={()=>{
          set(defaults(initial));change({});restore(true);report("");
        }}>Restore default appearance</button>
      </div>
    </form>
  </>;
}
