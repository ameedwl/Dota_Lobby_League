"use client";

import {EventHistory} from "@/components/worlds/history";
import { useMemo, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { Activity, Award, BookOpen, Crown, Flame, History, Medal, Shield, Swords, Trophy } from "lucide-react";
import { BirthdayCard } from "@/components/events/birthday-event";
import { AnthemCreatorBadge } from "@/components/ui";
import { palette, Portrait } from "@/components/dossier/insignia";
import { Overview, Heroes, Positions, Records, MatchHistory } from "@/components/dossier/career";
import { Performance } from "@/components/dossier/performance";
import { useLeague } from "@/lib/store";
import { calculatePlayerStats } from "@/lib/stats";
import { byGroup, playerGames } from "@/lib/dossier";
import { heroName } from "@/lib/heroes";
import { useAuth } from "@/lib/auth";
import { resolveWorld, universeState } from "@/lib/universes";
import { UniverseBanner, type Preview } from "@/components/dossier/universe-banner";
import { AppearanceEditor } from "@/components/dossier/appearance-editor";

const sections = [
  ["Overview",BookOpen], ["Performance",Activity], ["Heroes",Swords],
  ["Positions",Shield], ["Records",Trophy], ["Match History",History],
] as const;
type Section = typeof sections[number][0];

export default function Page() {
  const {id} = useParams<{id:string}>();
  return <Dossier id={id} key={id}/>;
}

function Dossier({id}: {id:string}) {
  const {players,matches} = useLeague();
  const {isAdmin,error} = useAuth();
  const [editing,edit] = useState(false);
  const [section,select] = useState<Section>("Overview");
  const stat = useMemo(() => calculatePlayerStats(players,matches).find(s => s.player.id === id), [players,matches,id]);
  const games = useMemo(() => playerGames(id,matches), [id,matches]);
  const heroes = useMemo(() => byGroup(games,"hero"), [games]);
  const signature = heroes[0];
  if (!stat) return <div className="empty">Player not found.</div>;
  const {player} = stat;

  const state=universeState(player,games);
  const world=resolveWorld(state,signature?.id);
  const accent=palette(signature?.id);
  if(world.accent) Object.assign(accent,{"--sigil":world.accent});
  const banner=(preview?:Preview)=>(
      <UniverseBanner stat={stat} state={state} signature={signature?.id} preview={preview}>
        <div className="ld-identity">
          <Link className="ld-frame" href="/leaderboard" aria-label={`Leaderboard rank ${stat.rank}`}>
            <Portrait player={player}/>
            <span><Crown size={16}/> #{stat.rank}</span>
          </Link>
          <div>
            <span className="ld-kicker">Legend dossier</span>
            <h1>{player.nickname}</h1>
            <div className="ld-name">{player.name}</div>
            <AnthemCreatorBadge playerId={id}/>
          </div>
        </div>
        <div className="stats-grid ld-tally">
          <span><Swords/><b>{stat.games}</b> Matches</span>
          <span><Trophy/><b>{stat.games ? stat.winRate.toFixed(1)+"%" : "—"}</b> Win rate</span>
          <span><Medal/><b>{stat.mvps}</b> MVP</span>
          <span><Award/><b>{stat.runnerUpMvpCount}</b> Runner-up MVP</span>
          <span><Flame/><b>{stat.currentWinStreak}</b> Win streak</span>
          {signature && <span><Shield/><b>{heroName(signature.id)}</b> Most played</span>}
        </div>
      </UniverseBanner>
  );
  return <>
    <BirthdayCard profileId={id}/>
    <article className="ld" style={accent}>
      {isAdmin && editing && player.universe && !error
        ? <AppearanceEditor id={id} state={state} close={()=>edit(false)}>{banner}</AppearanceEditor>
        : banner()}
      <nav className="ld-tabs" aria-label="Player profile">
        {sections.map(([name,Icon]) => <button key={name} aria-pressed={section === name}
          aria-controls="ld-section" onClick={() => select(name)}><Icon size={18}/>{name}</button>)}
      </nav>
      {isAdmin && !editing && (player.universe
        ? <button type="button" className="ld-action lu-open" onClick={()=>edit(true)}>Edit profile appearance</button>
        : <p>Profile editing requires the Living Universes migration.</p>)}
      <div id="ld-section" role="region" aria-label={section}>
        <div key={section} className="ld-enter">
          {section === "Overview" && <Overview stat={stat} games={games} heroes={heroes} showHeroes={() => select("Heroes")}/>}
          {section === "Performance" && <Performance games={games} id={id}/>}
          {section === "Heroes" && <Heroes groups={heroes} total={games.length}/>}
          {section === "Positions" && <Positions games={games}/>}
          {section === "Records" && <Records games={games} streak={stat.bestWinStreak}/>}
          {section === "Match History" && <MatchHistory games={games}/>}
        </div>
      </div>
      <EventHistory id={id}/>
    </article>
  </>;
}
