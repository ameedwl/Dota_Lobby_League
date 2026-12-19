import { useState } from "react";
import Link from "next/link";
import { ArrowUpRight, ChevronRight, Crown, Flame, Gift, Scroll, Sparkles, Trophy, Users } from "lucide-react";
import { useLeague } from "@/lib/store";
import { byGroup, metrics, roles, streakEnd, summarize, teammates, type Game, type Group, type Metric } from "@/lib/dossier";
import { opponentRecords } from "@/lib/stats";
import { rewardDefinition, statusLabel } from "@/lib/rewards";
import { heroName } from "@/lib/heroes";
import { tributeForMatch } from "@/lib/match-tributes";
import type { PlayerStats } from "@/lib/types";
import { Emblem, palette, Portrait, Sigil } from "./insignia";
import { date, format } from "./format";

function Community({id,games}: {id:string; games:Game[]}) {
  const {players,matches} = useLeague();
  const [versus,toggle] = useState(false);
  const [expanded,expand] = useState(false);
  const list = versus ? opponentRecords(id,players,matches) : teammates(id,players,games);
  return <section className="ld-panel">
    <div className="ld-row">
      <h2><Users/> {versus ? "Record vs rivals" : "Teammates"}</h2>
      <button className="ld-action" onClick={() => toggle(!versus)}>{versus ? "Teammates" : "Rivals"} <ChevronRight/></button>
    </div>
    <div className="ld-peer ld-label"><span>Player</span><span>Games</span><span>W / L</span><span>Win rate</span></div>
    {list.slice(0,expanded ? undefined : 5).map(r =>
      <Link className="ld-peer" href={`/players/${r.player.id}`} key={r.player.id}>
        <span><Portrait player={r.player}/>{r.player.nickname}</span><span>{r.games}</span>
        <span>{r.wins} / {r.losses}</span><span>{format(r.games ? r.rate : null,"rate")}</span>
      </Link>)}
    {list.length > 5 && <button className="ld-action" aria-expanded={expanded} onClick={() => expand(!expanded)}>
      {expanded ? "Show fewer" : `View all ${list.length}`}</button>}
  </section>;
}

function Rewards({id}: {id:string}) {
  const {rewards = [],rewardsReady} = useLeague();
  const owned = rewards.filter(r => r.player_id === id);
  return <section className="ld-panel">
    <div className="ld-row"><h2><Gift/> Rewards</h2><Link className="ld-action" href="/rewards">All rewards <ArrowUpRight/></Link></div>
    {!owned.length && <p>{rewardsReady ? "No rewards earned yet." : "Reward history is unavailable."}</p>}
    <div className="ld-scroll">{owned.map(r => <div key={r.id} className="ld-line">
      <strong>{rewardDefinition(r.reward_key)?.name ?? "Reward roll"}</strong>
      <span>{statusLabel[r.status]}</span>
    </div>)}</div>
  </section>;
}

export function Overview({stat,games,heroes,showHeroes}: {stat:PlayerStats;games:Game[];heroes:Group[];showHeroes:()=>void}) {
  const id = stat.player.id, featured = heroes[0];
  const detailed = games.filter(g => g.detailed).length;
  return <div className="ld-pair">
    <section className="ld-panel">
      <h2><Trophy/> Career record</h2>
      {games.length ? <>
        <div className="ld-record">
          <div className="ld-ring">
            <svg viewBox="0 0 120 120" fill="none" strokeWidth="8" aria-hidden="true">
              <circle cx="60" cy="60" r="53" stroke="var(--loss)"/>
              <circle cx="60" cy="60" r="53" stroke="var(--win)" pathLength="100" strokeDasharray={`${stat.winRate} 100`}/>
              <circle cx="60" cy="60" r="44" stroke="#dec89d66" strokeWidth="3" strokeDasharray="1 4.53"/>
            </svg>
            <b>{format(stat.winRate,"rate")}</b><span className="ld-label">Win rate</span>
          </div>
          <div className="ld-form">
            <div><strong className="ld-w">{stat.wins} Wins</strong> <strong className="ld-l">{stat.losses} Losses</strong></div>
            <span className="ld-label">Recent form · newest first</span>
            <div>{games.slice(0,5).map(g => <Link key={g.match.id} href={`/matches/${g.match.id}`}
              title={date(g.match.playedAt)} className={g.won ? "ld-w" : "ld-l"}>{g.won ? "W" : "L"}</Link>)}</div>
          </div>
        </div>
        <div className="ld-streak"><span>Current streak <b>{stat.currentStreak}{stat.streakType}</b></span>
          <span>Best win streak <b>{stat.bestWinStreak}W</b></span></div>
      </> : <p>No matches yet. The first result will start this player’s career record.</p>}
      <p className="ld-coverage"><Scroll size={16}/> {detailed} of {games.length} matches with detailed statistics</p>
    </section>
    {featured ? <button className="ld-panel ld-feature" onClick={showHeroes}>
      <span className="ld-kicker">Signature hero</span>
      <strong>{heroName(featured.id)}</strong>
      <span>{featured.games} {featured.games === 1 ? "game" : "games"} · {featured.wins}W / {featured.losses}L</span>
      <span className="ld-rate">{format(featured.rate,"rate")} win rate</span>
      <Sigil id={featured.id}/>
      <span className="ld-action">Hero Stats <ChevronRight/></span>
    </button> : <section className="ld-panel ld-quiet"><Sparkles/><h2>Hero Stats</h2>
      <p>A signature hero will appear after the first match with all ten heroes recorded.</p></section>}
    {!!games.length && <Community id={id} games={games}/>}
    <Rewards id={id}/>
  </div>;
}

function GroupStats({group,hero=false}: {group:Group;hero?:boolean}) {
  const keys: Metric[] = ["kda","gpm","xpm",hero ? "heroDamage" : "participation"];
  return <>
    <div className="ld-result"><b>{group.games} {group.games === 1 ? "game" : "games"}</b>
      <span>{group.wins}W / {group.losses}L</span><strong>{format(group.rate,"rate")} WR</strong></div>
    <div className="ld-bar"><i style={{width: group.rate+"%"}}/></div>
    {keys.map(key => {
      const sample = group.samples[key];
      return sample.n ? <div className="ld-line" key={key}>
        <span>Avg {metrics[key]} <small>({sample.n})</small></span><b>{format(sample.mean,key)}</b></div> : null;
    })}
    {hero && <div className="ld-line"><span>{group.mvps} MVP</span><span>{group.runners} Runner-up MVP</span></div>}
  </>;
}

const sorting = ["Most played","Most wins","Highest win rate","Highest average KDA","Most MVP awards"];
export function Heroes({groups,total}: {groups:Group[]; total:number}) {
  const [order,set] = useState(0);
  const score = (g:Group) => [g.games,g.wins,g.rate ?? -1,g.samples.kda.mean ?? -1,g.mvps][order];
  return <>
    <div className="ld-row"><h2>Hero mastery</h2>
      <select aria-label="Sort heroes" value={order} onChange={e => set(Number(e.target.value))}>
        {sorting.map((s,i) => <option key={s} value={i}>{s}</option>)}
      </select>
    </div>
    <p>Complete hero data in {groups.reduce((n,g) => n + g.games,0)} of {total} matches. Signature follows pick count. Numbers in parentheses show sample sizes.</p>
    <div className="ld-cards">{[...groups].sort((a,b) => score(b) - score(a)).map(g =>
      <section key={g.id} style={palette(g.id)} className={"ld-panel ld-hero"+(groups[0]===g ? " ld-first" : "")}>
        <div className="ld-hero-head"><Sigil id={g.id}/><div>
          <span className="ld-label">{groups[0]===g ? "Signature hero" : g.games < 5 ? "Small sample" : "Hero record"}</span>
          <h3>{heroName(g.id)}</h3></div></div>
        <GroupStats group={g} hero/>
      </section>)}</div>
    {!groups.length && <p>No complete drafts recorded yet.</p>}
  </>;
}

export function Positions({games}: {games:Game[]}) {
  const groups = byGroup(games,"role");
  return <>
    <h2>Position performance</h2>
    <p>{groups.length ? `${games.filter(g => g.role).length} of ${games.length} matches have confirmed positions. Sample sizes appear in parentheses.`
      : "No confirmed positions yet. A match counts here only when the player’s position is explicitly recorded."}</p>
    <div className="ld-roles">{roles.map((name,i) => {
      const group = groups.find(g => g.id === i+1);
      return <section key={name} className={"ld-panel"+(group ? "" : " ld-muted")}>
        <Emblem role={i+1}/><span className="ld-label">Position {i+1}</span><h3>{name}</h3>
        {group && <GroupStats group={group}/>}
      </section>;
    })}</div>
  </>;
}

const records: Metric[] = ["kills","assists","kda","gpm","xpm","heroDamage","towerDamage","heroHealing","campsStacked","placed","destroyed","netWorth","lastHits","goldSpentOnSupport"];
export function Records({games,streak}: {games:Game[];streak:number}) {
  const {samples} = summarize(games);
  const end = streakEnd(games);
  const entries = records.flatMap(key => {
    const {best} = samples[key];
    return best ? [{label:metrics[key],game:best,value:format(best.values[key],key),Icon:Trophy}] : [];
  });
  if (end) entries.unshift({label:"Longest win streak",game:end,value:streak+"W",Icon:Flame});
  return <>
    <h2><Crown/> Hall of records</h2><p>Personal highs across recorded matches. Open a record to revisit the game.</p>
    <div className="ld-cards">{entries.map(({game,label,value,Icon}) =>
      <Link href={`/matches/${game.match.id}`} className="ld-tablet" key={label}>
        <Icon/><span className="ld-label">{label}</span><b>{value}</b>
        <span>{game.hero && heroName(game.hero)+" · "}{date(game.match.playedAt)} <ArrowUpRight size={15}/></span>
      </Link>)}</div>
    {!entries.length && <p>No personal records yet.</p>}
    {!entries.some(e => e.Icon === Trophy) && <p>Single-match records unlock when detailed statistics are available.</p>}
  </>;
}

export function MatchHistory({games}: {games:Game[]}) {
  const {players} = useLeague();
  const names = new Map(players.map(p => [p.id,p.nickname]));
  return <>
    <h2>Match history · {games.length}</h2>
    {!games.length && <p>No matches played yet.</p>}
    {games.map(({match:m,won,hero,team,mvp,runner,values:v}) => {
      const tribute = tributeForMatch(m.id);
      const seconds = m.durationMinutes && Math.round(m.durationMinutes * 60);
      const opponent = team === "dire" ? "Radiant" : "Dire";
      const roster = (same:boolean) => m.participants.filter(p => (p.team === team) === same).map(p => names.get(p.playerId)).join(", ");
      return <Link className="ld-match" href={`/matches/${m.id}`} key={m.id}>
        <div><b className={won ? "ld-w" : "ld-l"}>{won ? "Victory" : "Defeat"}</b>
          <span>{date(m.playedAt)}</span>{seconds ? <span>{Math.floor(seconds/60)}:{String(seconds%60).padStart(2,"0")}</span> : null}</div>
        <div><b>{hero ? heroName(hero) : team}</b>
          {mvp && <strong>MVP</strong>}{runner && <strong>Runner-up MVP</strong>}
          {tribute && <strong>{tribute.title}</strong>}
          {v.kda !== null ? <span>{v.kills} / {v.deaths} / {v.assists} K/D/A</span> :
            (["kills","deaths","assists"] as const).map(k => v[k] !== null && <span key={k}>{metrics[k]} {v[k]}</span>)}
          {v.gpm !== null && <span>{v.gpm} GPM</span>}{v.xpm !== null && <span>{v.xpm} XPM</span>}
        </div>
        <div><b>vs {opponent}</b>
          {m.radiantScore != null && m.direScore != null && <span>Radiant {m.radiantScore} – {m.direScore} Dire</span>}
          <span>{roster(false)}</span><span>Allies · {roster(true)}</span>
          {m.mvpPlayerId && <span>MVP · {names.get(m.mvpPlayerId)}</span>}
          {m.runnerUpMvpPlayerId && <span>Runner-up · {names.get(m.runnerUpMvpPlayerId)}</span>}
        </div><ChevronRight/>
      </Link>;
    })}
  </>;
}
