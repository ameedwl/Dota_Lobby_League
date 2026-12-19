import { useState } from "react";
import Link from "next/link";
import { Activity, Crosshair, Gem, Eye, Pentagon } from "lucide-react";
import { axes, byGroup, metrics, roleRadar, roles, series, summarize, trends, type Game, type Trend } from "@/lib/dossier";
import { useLeague } from "@/lib/store";
import { heroName } from "@/lib/heroes";
import { date, format } from "./format";

function TrendChart({games,metric}: {games:Game[];metric:Trend}) {
  const [cursor,move] = useState<number>();
  const data = series(games,metric);
  const valid = data.flatMap(({value},i) => value === null ? [] : [i]);
  if (!valid.length) return <p>No {trends[metric].toLowerCase()} recorded for these matches.</p>;
  const last = games.length-1;
  const active = Math.min(cursor ?? valid[valid.length-1],last);
  const point = data[active];
  const max = Math.max(metric === "rate" || metric === "participation" ? 100 : 1,...valid.map(i => data[i].value!));
  const x = (i:number) => last ? 100*i/last : 50;
  const y = (i:number) => 100 - data[i].value! / max * 100;
  const line = valid.map(i => `${i && data[i-1].value !== null ? "L" : "M"}${x(i)} ${y(i)}`).join(" ");
  const tip = `${date(point.game.match.playedAt)} · ${point.game.hero ? heroName(point.game.hero)+" · " : ""}${point.game.won ? "Win" : "Loss"}`;
  const reading = point.value === null ? "Unavailable" : format(point.value,metric);
  return <>
    <Link className="ld-tip" href={`/matches/${point.game.match.id}`}>
      <span>{tip}</span><b>{trends[metric]} · {reading} ↗</b>
    </Link>
    <div className="ld-plot">
      {[0,50,100].map(pos => <div className="ld-gridline" key={pos} style={{top:pos+"%"}}>
        <span>{format((100-pos)*max/100,metric)}</span></div>)}
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        <path d={line} stroke="currentColor" fill="none" strokeWidth="2.5" vectorEffect="non-scaling-stroke"/>
      </svg>
      {valid.map(i => (last < 70 || i === active || (data[i-1]?.value == null && data[i+1]?.value == null)) &&
        <i key={i} style={{left:x(i)+"%",top:y(i)+"%"}}/>)}
      <div className="ld-cursor" style={{left:x(active)+"%"}}/>
      <input type="range" aria-label={trends[metric]+" by match"} min={0} max={last} value={active}
        aria-valuetext={tip+" · "+reading} onChange={e => move(e.target.valueAsNumber)}
        onPointerMove={e => {
          if (e.pointerType !== "mouse") return;
          const box = e.currentTarget.getBoundingClientRect();
          move(Math.max(0,Math.min(last,Math.round(last*(e.clientX-box.left)/box.width))));
        }}/>
    </div>
    <div className="ld-row ld-dates"><span>{date(data[0].game.match.playedAt)}</span>
      {last > 0 && <span>{date(data[last].game.match.playedAt)}</span>}</div>
    <p>{valid.length} of {games.length} matches · {metric === "rate" ? "Cumulative win rate within this selection." : "Gaps indicate missing values."} Tap or use arrow keys to inspect a match.</p>
  </>;
}

const groups = [
  ["Combat",Crosshair,["kills","deaths","assists","kda","participation","heroDamage","towerDamage","heroHealing","rawHeroDamageReceived","received","reduction","secondsDead","buybacks"]],
  ["Economy",Gem,["gpm","xpm","netWorth","lastHits","denies","level","earnedGold","earnedXp","goldLostOnDeath","bountyRunesCollected"]],
  ["Support",Eye,["placed","observerWardsPlaced","sentryWardsPlaced","wardsPurchased","destroyed","observerWardsDestroyed","sentryWardsDestroyed","outpostsCaptured","campsStacked","goldSpentOnSupport"]],
] as const;

function Averages({games}: {games:Game[]}) {
  const {samples,overallKda,detailed} = summarize(games);
  if (!detailed) return <p>Detailed player statistics aren’t available for these matches yet. Recorded results still count toward win rate.</p>;
  return <>
    <p>{detailed} of {games.length} matches with detailed statistics. Each average uses only its recorded games (shown in parentheses).</p>
    <div className="ld-cards">
      {groups.map(([title,Icon,keys]) => keys.some(key => samples[key].n) && <section key={title} className="ld-panel">
        <h2><Icon/>{title}</h2>
        {title === "Combat" && samples.kda.n > 0 && <div className="ld-line"><span>Average KDA <small>({samples.kda.n})</small></span>
          <b>{format(samples.kda.mean,"kda")}</b></div>}
        {keys.map(key => samples[key].n > 0 && <div key={key} className="ld-line">
          <span>{key === "kda" ? "Overall KDA" : metrics[key]} <small>({samples[key].n})</small></span>
          <b>{format(key === "kda" ? overallKda : samples[key].mean,key)}</b></div>)}
      </section>)}
    </div>
    <details><summary>How these statistics work</summary>
      <p>Overall KDA divides total kills plus assists by total deaths across complete K/D/A rows. The minimum divisor is one. Average KDA uses each match’s kills plus assists divided by deaths, with a minimum divisor of one. Kill participation divides kills plus assists by the team score when positive.</p>
      <p>Damage received is after reduction. Reduction is the mean recorded percentage. Wards placed requires both observer and sentry counts. Missing fields are excluded independently.</p>
    </details>
  </>;
}

function vertex(i:number, radius:number) {
  const angle = i * Math.PI * 2 / axes.length;
  return [160+Math.sin(angle)*radius,115-Math.cos(angle)*radius];
}
function Radar({id,positions}: {id:string;positions:number[]}) {
  const {matches} = useLeague();
  const [chosen,set] = useState(0);
  const role = positions.includes(chosen) ? chosen : positions[0];
  const radar = roleRadar(id,role,matches);
  return <section className="ld-panel ld-radar">
    <div className="ld-row"><h2><Pentagon/> Position radar</h2>
      {role && <select aria-label="Radar position" value={role} onChange={e => set(+e.target.value)}>
        {positions.map(i => <option key={i} value={i}>{roles[i-1]}</option>)}</select>}</div>
    {radar && <>
      <svg viewBox="0 0 320 230" fill="none" stroke="#ffffff39" role="img" aria-label={axes.map((name,i) => name+" "+Math.round(100*radar.values[i])+"%").join(", ")}>
        {[20,40,60,80].map(r => <polygon key={r} points={axes.map((_,i) => vertex(i,r).join(",")).join(" ")}/>)}
        {axes.map((name,i) => {
          const [x,y] = vertex(i,110);
          return <g key={name}>
            <path d={`M160 115L${vertex(i,80).join(" ")}`}/>
            <text x={x} y={y+6} stroke="none" fill="#ede5d7" fontSize="12" textAnchor="middle">
              {name}<tspan x={x} dy="15">{Math.round(radar.values[i]*100)}%</tspan></text>
          </g>;
        })}
        <polygon points={radar.values.map((v,i) => vertex(i,80*v).join(",")).join(" ")}
          stroke="var(--sigil)" strokeWidth="2" fill="var(--sigil)" fillOpacity=".25"/>
      </svg>
      <p>{radar.n} games · {radar.peers} peers · All-time {roles[role-1]}</p>
    </>}
    {!radar && <p>Waiting for enough data in one confirmed position. This player and at least three peers each need five games with all five measures and duration.</p>}
    <details><summary>How players are compared</summary>
      <p>Each axis shows the share of other eligible players behind this player’s career average in the same position. Ties count half. Measures are match KDA, GPM, fewer deaths per minute, kill participation and wards placed per minute. Only complete games count.</p>
    </details>
  </section>;
}

export function Performance({games,id}: {games:Game[];id:string}) {
  const [hero,setHero] = useState(0), [position,setPosition] = useState(0), [limit,setLimit] = useState(10);
  const [metric,setMetric] = useState<Trend>("rate");
  const heroes = byGroup(games,"hero"), positions = byGroup(games,"role").map(g => g.id);
  const picked = heroes.some(h => h.id === hero) ? hero : 0;
  const role = positions.includes(position) ? position : 0;
  const selection = games.filter(g => (!picked || g.hero === picked) && (!role || g.role === role)).slice(0,limit || undefined);
  const available = (Object.keys(trends) as Trend[]).filter(k => k === "rate" || games.some(g => g.values[k] !== null));
  const current = available.includes(metric) ? metric : "rate";
  if (!games.length) return <p>Performance history begins with the first match.</p>;
  return <>
    <div className="ld-filters">
      <select value={limit} aria-label="Match range" onChange={e => setLimit(+e.target.value)}>
        {[5,10,20,0].map(n => <option key={n} value={n}>{n ? "Last "+n+" matches" : "All matches"}</option>)}</select>
      <select value={picked} aria-label="Filter by hero" onChange={e => setHero(+e.target.value)} disabled={!heroes.length}>
        <option value={0}>All heroes</option>{heroes.map(h => <option key={h.id} value={h.id}>{heroName(h.id)}</option>)}</select>
      <select value={role} aria-label="Filter by confirmed position" onChange={e => setPosition(+e.target.value)} disabled={!positions.length}>
        <option value={0}>All positions</option>{positions.map(i => <option key={i} value={i}>{roles[i-1]}</option>)}</select>
    </div>
    <div className="ld-pair">
      <section className="ld-panel">
        <div className="ld-row"><h2><Activity/> Match trends</h2>
          <select aria-label="Trend metric" value={current} onChange={e => setMetric(e.target.value as Trend)}>
            {available.map(k => <option key={k} value={k}>{trends[k]}</option>)}</select></div>
        {selection.length ? <TrendChart key={[picked,role,limit,current].join("-")} metric={current} games={selection}/> : <p>No matches fit these filters.</p>}
      </section>
      <Radar id={id} positions={positions}/>
    </div>
    {!!selection.length && <Averages games={selection}/>}
  </>;
}
