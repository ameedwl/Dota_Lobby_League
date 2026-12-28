"use client";
import { useRef, useState } from "react";
import type {EventMatch} from "@/lib/worlds";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useLeague } from "@/lib/store";
import { useAuth } from "@/lib/auth";
import { getSupabase } from "@/lib/supabase";
import { existingDotaMatch } from "@/lib/opendota";
import { heroName } from "@/lib/heroes";
import {ScreenshotPicker} from "./match-screenshots";
import { screenshotApi, uploadScreenshots, validateScreenshotFiles } from "@/lib/screenshots";
import { clock } from "@/lib/replay-display";
import { mapReplay, parseReplay, replayLimit, reviewReplay, type Mapping, type Replay } from "@/lib/replay";
import type { LobbyMatch } from "@/lib/types";
import { DraftList, PlayerNumbers, PositionSelect } from "./replay-scoreboard";

export function ReplayImport({roles,event,onCancel,onBusy,enrichFirst=false}:{roles?:Record<string,Mapping["position"]>;event?:EventMatch;enrichFirst?:boolean;onCancel:()=>void;onBusy:(busy:boolean)=>void}) {
  const input=useRef<HTMLInputElement>(null), request=useRef(0);
  const [file,setFile]=useState<{name:string;replay:Replay;key:number}>();
  const [reading,setReading]=useState(false),[saving,setSaving]=useState(false),[error,setError]=useState("");
  const auth=useAuth();
  if (!auth.ready || !auth.canManageMatches) return null;
  async function read(files:FileList) {
    if (saving || !files.length) return;
    const key=++request.current, f=files[0];
    setFile(undefined);setError("");setReading(true);
    try {
      if (files.length!==1 || !/\.json$/i.test(f.name)) throw new Error("Choose one JSON export. Parse .dem and .dem.bz2 files locally first.");
      if (!f.size || f.size>replayLimit) throw new Error("Choose a nonempty JSON file up to 256 KB.");
      const replay=parseReplay(await f.text());
      if (key===request.current) setFile({name:f.name,replay,key});
    } catch (e) { if (key===request.current) setError((e as Error).message); }
    finally { if (key===request.current) setReading(false); }
  }
  return <section aria-label="Replay import" className="replay-import">
    <div className="panel replay-drop" onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();void read(e.dataTransfer.files);}}>
      <div className="eyebrow">Local replay · JSON v1</div>
      <h2>{file?.name??"Drop your match JSON here"}</h2>
      <p className="muted" role="status">{reading?"Checking the replay…":file?"Valid export · Review all ten mappings before saving.":"Use your Windows parser first. Only its JSON export is accepted, up to 256 KB."}</p>
      <input hidden id="replay-file" ref={input} type="file" accept=".json,application/json" disabled={saving}
        onChange={e=>{if(e.target.files)void read(e.target.files);e.target.value="";}}/>
      <div className="filters"><button type="button" className="button secondary" disabled={saving} onClick={()=>input.current?.click()}>{file?"Replace file":"Browse files"}</button>
        <button type="button" className="filter" disabled={saving} onClick={()=>{request.current++;setFile(undefined);setReading(false);setError("");onCancel();}}>Cancel import</button></div>
      {error && <p className="alert" role="alert">{error}</p>}
    </div>
    {file && <ReplayPreview roles={roles} event={event} enrichFirst={enrichFirst} key={file.key} replay={file.replay} busy={saving} setBusy={value=>{setSaving(value);onBusy(value);}}/>}
  </section>;
}

function ReplayPreview({roles,event,replay,busy,setBusy,enrichFirst}:{roles?:Record<string,Mapping["position"]>;event?:EventMatch;enrichFirst:boolean;replay:Replay;busy:boolean;setBusy:(busy:boolean)=>void}) {
  const store=useLeague(),auth=useAuth(),router=useRouter(),inFlight=useRef(false);
  const {allMatches:matches,players}=store, m=replay.match;
  const duplicate=existingDotaMatch(matches,m.matchId);
  // Freeze the chosen revision. Polls can flag a conflict, never reset an admin's draft.
  const [target,setTarget]=useState<LobbyMatch|undefined>(duplicate);
  const [enrich,setEnrich]=useState(enrichFirst||!!duplicate);
  const [maps,setMaps]=useState<Mapping[]>(()=>mapReplay(replay,players).map(x=>({...x,
    position:duplicate?.participants.find(p=>p.playerId===x.playerId)?.confirmedPosition??null})));
  const [mvp,setMvp]=useState(""),[runner,setRunner]=useState(""),[notes,setNotes]=useState("");
  const [confirmed,setConfirmed]=useState(false),[shots,setShots]=useState<File[]>([]);
  const [error,setError]=useState(""),[progress,setProgress]=useState(""),[saved,setSaved]=useState("");
  const review=reviewReplay(replay,maps,players,target);
  const stale=target && matches.find(x=>x.id===target.id)?.updatedAt!==target.updatedAt;
  const selected=maps.map(x=>x.playerId);
  const eligible=matches.filter(x=>duplicate?x.id===duplicate.id:!x.dotaMatchId);
  const possibleMatches=!enrich && !duplicate && !review.errors.length ? eligible.filter(x=>
    Math.abs(Date.parse(x.playedAt)-m.startTimeUnix*1000)<86400000 && x.winner===m.winner &&
    maps.every(({playerId},i)=>x.participants.some(p=>p.playerId===playerId && p.team===replay.players[i].team))) : [];
  const blocked=!!auth.error || !store.hasSnapshot || busy || !!saved || !!stale ||
    !!review.errors.length || (enrich && (!target || !confirmed)) || (!!duplicate && duplicate.id!==target?.id);
  const name=(id?:string|null)=>players.find(p=>p.id===id)?.nickname??"None";
  function choose(next?:LobbyMatch,mode=true) {
    if (target===next && enrich===mode) return;
    setTarget(next);setEnrich(mode);setConfirmed(false);setError("");
    setMaps(old=>old.map(x=>({...x,position:next?.participants.find(p=>p.playerId===x.playerId)?.confirmedPosition??null})));
  }
  function patch(i:number,change:Partial<Mapping>) {
    setConfirmed(false);setError("");
    if (change.playerId!==undefined) {
      if (maps[i].playerId===mvp) setMvp("");
      if (maps[i].playerId===runner) setRunner("");
      if (target) change.position=target.participants.find(p=>p.playerId===change.playerId)?.confirmedPosition??null;
      change.link=false;
    }
    setMaps(old=>old.map((x,n)=>n===i?{...x,...change}:x));
  }
  async function save() {
    const client=getSupabase();
    if (blocked || inFlight.current || !client) return;
    inFlight.current=true;setBusy(true);setError("");
    const id=target?.id??crypto.randomUUID();
    let committed=false;
    try {
      if (shots.length) {
        setProgress("Checking screenshot slots…");
        const count=target?(await screenshotApi(client).list(id)).length:0;
        const issue=validateScreenshotFiles(shots,count);
        if (issue) throw new Error(issue);
      }
      setProgress(enrich?"Updating saved statistics…":"Saving match and statistics…");
      const issue=await store.importReplay({p_id:id,p_replay:replay,p_mappings:maps,p_create:!enrich,
        p_expected_updated_at:target?.updatedAt??null,p_confirm:confirmed,p_confirm_date:confirmed && review.dateChanged,
        p_mvp:target?null:mvp||null,p_runner:target?null:runner||null,p_notes:target?null:notes||null},event);
      if (issue) throw new Error(issue);
      committed=true;setSaved(id);
      if (shots.length) await uploadScreenshots(screenshotApi(client),id,shots,()=>{},(n,total)=>setProgress("Screenshots "+n+" / "+total));
      setProgress("Saved. Opening match…");router.push("/matches/"+id);
    } catch(e) {
      setProgress("");setError((committed?"Match and statistics saved. Check screenshots on the match page. ":"")+(e as Error).message);
    } finally { inFlight.current=false;setBusy(false); }
  }
  return <>
    <fieldset disabled={busy || !!saved}>
      <section className="panel">
        <div className="eyebrow">Dota {m.matchId} · {replay.status} · {replay.parser.name} {replay.parser.version}</div>
        <h2>Radiant {m.radiantScore??"—"} – {m.direScore??"—"} Dire</h2>
        <p>{m.winner.toUpperCase()} VICTORY · {new Date(m.startTimeUnix*1000).toLocaleString()} · {clock(m.durationSeconds)}</p>
        {replay.diagnostics && <p className="muted">Scoreboard {replay.diagnostics.coreScoreboard} · Draft {replay.diagnostics.draft}
          {!!replay.diagnostics.optionalStatsUnavailable.length && " · Unavailable for some or all players — "+replay.diagnostics.optionalStatsUnavailable.join(", ")}</p>}
        {replay.warnings.map((w,i)=><p key={i} className="alert">{w}</p>)}
        {replay.players.some(p=>!p.heroId) && <p className="alert">Incomplete hero roster. Missing heroes stay unassigned. Hero history requires all ten picks.</p>}
        <DraftList events={replay.draft}/>
        {event&&!enrich&&roles&&Object.keys(roles).length===10&&<button type="button" className="filter" onClick={()=>{
          setMaps(prev=>prev.map(row=>({...row,position:row.position??roles[row.playerId]??null})));
        }}>Fill missing positions for mapped event players</button>}
        {duplicate && <p className="alert">This Dota ID already belongs to <Link href={"/matches/"+duplicate.id}>a saved match</Link>. Only enrichment is available.</p>}
        <div className="filters">
          <button type="button" className={"filter"+(!enrich?" active":"")} aria-pressed={!enrich} disabled={!!duplicate} onClick={()=>choose(undefined,false)}>Create New Match</button>
          <button type="button" className={"filter"+(enrich?" active":"")} aria-pressed={enrich} onClick={()=>choose(duplicate??target)}>Enrich Existing Match</button>
        </div>
        {enrich && <div className="field"><label htmlFor="replay-target">Saved match</label>
          <select id="replay-target" value={target?.id??""} onChange={e=>choose(eligible.find(x=>x.id===e.target.value))}>
            <option value="">Choose the original match…</option>{eligible.map(x=><option key={x.id} value={x.id}>
              {new Date(x.playedAt).toLocaleString()} · {x.winner} · {x.radiantScore??"—"}–{x.direScore??"—"} · {x.id.slice(0,8)}
            </option>)}
          </select></div>}
        {target && <>
          <p>Keep MVP {name(target.mvpPlayerId)} · Runner-up {name(target.runnerUpMvpPlayerId)}</p>
          <p className="muted">The original result, date, notes, screenshots and rewards stay in place. Existing numbers are updated only where the replay supplies a value.</p>
          {(["radiant","dire"] as const).map(team=><p key={team}>Saved {team} · {target.participants.filter(p=>p.team===team).map(p=>name(p.playerId)).join(", ")}</p>)}
        </>}
      </section>
      <div className="grid two-col">{(["radiant","dire"] as const).map(team=>
        <section key={team} className={"panel team-panel "+(team==="dire"?"dire-panel":"")}>
          <div className="eyebrow">{team}</div>
          {replay.players.map((p,i)=>{
            if (p.team!==team) return null;
            const row=maps[i],profile=players.find(x=>x.id===row.playerId);
            const automatic=!!p.accountId && profile?.dotaAccountId===p.accountId;
            return <div key={i} className="replay-slot">
              <strong>{p.name||"Unnamed player"} · {p.heroId?heroName(p.heroId):"Hero unavailable"}</strong>
              <p className="muted">Account {p.accountId??"unavailable"} · {automatic?"Matched by ID":profile?"Manually mapped":"Unmapped"}</p>
              <p>{p.kills??"—"} / {p.deaths??"—"} / {p.assists??"—"} K/D/A · {p.gpm??"—"} GPM · {p.xpm??"—"} XPM</p>
              <div className="replay-selects">
                <div className="field"><label htmlFor={"replay-player-"+i}>Community player</label>
                  <select id={"replay-player-"+i} value={row.playerId} onChange={e=>patch(i,{playerId:e.target.value})}>
                    <option value="">Choose profile…</option>{players.map(x=><option key={x.id} value={x.id}
                      disabled={(selected.includes(x.id)&&row.playerId!==x.id)||!!(p.accountId&&x.dotaAccountId&&p.accountId!==x.dotaAccountId)}>{x.nickname} · {x.name}</option>)}
                  </select></div>
                <PositionSelect id={"replay-position-"+i} value={row.position} onChange={position=>patch(i,{position})}/>
              </div>
              {auth.isAdmin && profile && p.accountId && !profile.dotaAccountId && <label className="hero-toggle"><input type="checkbox" checked={row.link}
                onChange={e=>patch(i,{link:e.target.checked})}/> Link {p.accountId} permanently to {profile.nickname} when saving</label>}
              <PlayerNumbers row={p}/>
            </div>;
          })}
        </section>)}</div>
      <section className="panel">
        {!enrich && <>
          <div className="grid two-col">{["MVP","Runner-up MVP"].map((label,i)=>
            <div className="field" key={label}><label htmlFor={"replay-award-"+i}>{label} (optional)</label>
              <select id={"replay-award-"+i} value={i?runner:mvp} onChange={e=>(i?setRunner:setMvp)(e.target.value)}>
                <option value="">No award</option>{maps.map(({playerId},n)=>playerId && (replay.players[n].team===m.winner)===!i &&
                  <option key={n} value={playerId}>{name(playerId)}</option>)}
              </select></div>)}</div>
          <div className="field"><label htmlFor="replay-notes">Match notes · visible to everyone</label>
            <textarea id="replay-notes" rows={3} maxLength={2000} value={notes} onChange={e=>setNotes(e.target.value)}/></div>
        </>}
        <ScreenshotPicker id="replay-shots" files={shots} onFiles={files=>{setShots(files);setError("");}} disabled={busy||!!saved}/>
        {possibleMatches.map(x=><div key={x.id} className="alert">
          The same teams and winner were recorded on {new Date(x.playedAt).toLocaleString()} ({x.radiantScore??"—"}–{x.direScore??"—"}).
          {" "}<button type="button" className="filter" onClick={()=>choose(x)}>Enrich this match instead</button>
        </div>)}
        {review.errors.map((message,i)=><p key={i} className="alert">{message}</p>)}
        {stale && <p className="alert">Match changed during review. Reselect the saved match to load the new version.</p>}
        {review.changes.map((message,i)=><p key={i} className="alert">{message}</p>)}
        {target && <label className="hero-toggle"><input id="review-confirm" type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>
          I verified both dates, rosters and any changes above. Update this match in place.</label>}
        <button type="button" className="button" disabled={blocked} onClick={save}>{enrich?"Confirm enrichment":"Save replay match"}</button>
      </section>
    </fieldset>
    <div role="status" aria-live="polite">{busy && <progress aria-label="Import in progress"/>} {progress}</div>
    {error && <p className="alert" role="alert">{error}</p>}
    {saved && <Link className="button secondary" href={"/matches/"+saved}>Open saved match</Link>}
  </>;
}
