"use client";
import { useEffect, useState } from "react";
import { roles } from "@/lib/dossier";
import { heroName } from "@/lib/heroes";
import { statKeys, statLabels } from "@/lib/replay-display";
import type { DraftEvent, Mapping, ReplayExtra } from "@/lib/replay";
import { getSupabase } from "@/lib/supabase";
import type { LobbyMatch, Player, PlayerDetails } from "@/lib/types";

export function PositionSelect({id,value,onChange}:{id:string;value?:Mapping["position"];onChange:(n:Mapping["position"])=>void}) {
  return <div className="field"><label htmlFor={id}>Position</label>
    <select id={id} value={value??""} onChange={e=>onChange((Number(e.target.value)||null) as Mapping["position"])}>
      <option value="">Unassigned</option>{roles.map((role,i)=><option key={i} value={i+1}>{i+1} — {role}</option>)}
    </select></div>;
}

export function DraftList({events}:{events:DraftEvent[]}) {
  if (!events.length) return <p className="muted">No draft sequence available.</p>;
  return <div className="replay-draft">{[...events].sort((a,b)=>a.order-b.order).map(d=>{
    const order=d.isPick?d.pickOrder:d.banOrder;
    return <span key={d.order} className={"replay-event "+d.team}>
      {d.team} · {d.isPick?"Pick":"Ban"} {order??"—"} · <b>{heroName(d.heroId)}</b>
      {d.timestampSeconds!=null && " · "+d.timestampSeconds+"s"}</span>;
  })}</div>;
}

export function PlayerNumbers({row}:{row:PlayerDetails & Partial<ReplayExtra>}) {
  const missing = statKeys.filter(k=>row[k]==null);
  return <details className="replay-stats">
    <summary>{statKeys.length-missing.length} recorded · {missing.length} unavailable</summary>
    <dl>{statKeys.map(k=>{
      const value=row[k];
      return value==null?null:<div key={k}><dt>{statLabels[k]}</dt>
        <dd>{Array.isArray(value)?value.map(x=>x??"—").join(" · "):value}</dd></div>;
    })}</dl>
    {missing.length>0 && <p className="muted">Unavailable — {missing.map(k=>statLabels[k]).join(", ")}</p>}
    <small className="muted">Items use Dota item IDs. A dash marks a missing value.</small>
  </details>;
}

type ReplayData={draft:DraftEvent[];player_data:Record<string,ReplayExtra>;metadata:{parser:{name:string;version:string};status:string}};
export function ReplayScoreboard({match,players}:{match:LobbyMatch;players:Player[]}) {
  const [data,setData]=useState<ReplayData|null>(null),[error,setError]=useState(false);
  useEffect(()=>{
    const client=getSupabase();
    if (!client || !match.replayImported) return;
    let current=true;
    void client.from("match_replays").select("draft,player_data,metadata").eq("match_id",match.id).single()
      .then(result=>{ if(current){setError(!!result.error);setData(result.data as ReplayData|null);} });
    return ()=>{current=false;};
  },[match.id,match.updatedAt,match.replayImported]);
  if (!match.replayImported && !match.participants.some(p=>p.details||p.kills!=null||p.confirmedPosition)) return null;
  return <section className="panel replay-board">
    <div className="eyebrow">Scoreboard</div>
    {data && <p className="muted">{data.metadata.parser.name} {data.metadata.parser.version} · {data.metadata.status} · Expand a player to see all recorded stats.</p>}
    {error && <p role="alert">Items and draft order could not be loaded. Reload to try again.</p>}
    {(["radiant","dire"] as const).map(team=><div key={team}>
      <h3 className="eyebrow">{team}</h3>
      {match.participants.filter(p=>p.team===team).map(p=>{
        const extra=data?.player_data[p.playerId],hero=p.heroId??extra?.partialHeroId;
        return <div key={p.playerId} className="replay-line">
          <div><strong>{players.find(x=>x.id===p.playerId)?.nickname}</strong> · {hero?heroName(hero):"—"}
            {p.confirmedPosition && " · "+roles[p.confirmedPosition-1]}</div>
          <div>{p.kills??"—"} / {p.deaths??"—"} / {p.assists??"—"} K/D/A</div>
          <div>{p.details?.gpm??"—"} GPM · {p.details?.xpm??"—"} XPM</div>
          <PlayerNumbers row={{...extra,...p.details,kills:p.kills,deaths:p.deaths,assists:p.assists}}/>
        </div>;
      })}
    </div>)}
    {data && <details><summary>Replay draft · {data.draft.length} events</summary><DraftList events={data.draft}/></details>}
  </section>;
}
