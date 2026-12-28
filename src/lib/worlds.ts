import type {LobbyMatch} from "./types";
export type Entry={player:string;pref:number|null;alt:number|null;state:"joined"|"waiting";joined:string}
export type Lock={pos?:number;team?:number}
export type EventMatch={event:string;swapped:boolean}
export type World={
 id:string;name:string;theme:string;description:string;rules:string;rewards:string;eligibility:string;minimum:number;
 starts:string;opens:string;closes:string;visible:boolean;ranked:boolean;capacity:number;best:number;
 status:string;version:number;confirmed:boolean;count:number;waiting:number;mine:Entry|null;lineup:string[]|null;
 wins:number[];winner:"radiant"|"dire"|null;review:boolean;honors:Record<string,string>;
 games:{id:string;slot:number;swapped:boolean;review:boolean;winner:string;radiant:number|null;dire:number|null}[];
}
export type Managed=World&{entries:Entry[];ratings:Record<string,{strength:number;fit:number;n:number;games:number}[]>;
 locks:Record<string,Lock>;manual:boolean;log:{at:string;action:string;details:{lineup?:string[];revision?:number}}[]}
export type WorldData={events:World[];me:string|null;discord:boolean;requested:boolean}
export type Desk=WorldData&{links:Record<string,string>;requests:{discord:string;player:string}[];
 audit:{at:string;action:string;details:{player:string;old?:string;new?:string}}[]}
export const roles=["Carry","Mid","Offlane","Soft support","Hard support"];
export const labels:Record<string,string>={draft:"Draft",upcoming:"Upcoming",open:"Registration open",full:"Registration full",proposed:"Teams proposed",confirmed:"Teams confirmed",playing:"In progress",completed:"Completed",postponed:"Postponed",cancelled:"Cancelled"}
export const localTime=(s:string)=>new Date(s).toLocaleString("en-GB",{timeZone:"Asia/Beirut",day:"numeric",month:"short",year:"numeric",hour:"2-digit",minute:"2-digit"})+" Beirut"
export function joining(e:World,now:number){
 return !e.confirmed&&["upcoming","open","full","proposed"].includes(e.status)&&now>=Date.parse(e.opens)&&now<Date.parse(e.closes)
}
export function status(e:World,now:number){
 if(e.status==="upcoming"&&joining(e,now))return labels.open
 if(["open","upcoming","full"].includes(e.status)&&now>=Date.parse(e.closes))return "Registration closed"
 if(e.status==="open"&&e.count>=e.capacity)return labels.full
 return labels[e.status]
}
export function preferences(matches:LobbyMatch[],id:string){
 const freq=[0,0,0,0,0]
 for(const m of matches){
  const p=m.participants.find(p=>p.playerId===id)?.confirmedPosition
  if(p)freq[p-1]++
 }
 return freq.map((n,i)=>({n,pos:i+1})).filter(r=>r.n).sort((a,b)=>b.n-a.n).map(r=>r.pos)
}
export function eventPath(path:string|null){
 return path&&/^\/events(?:\/(?:[0-9a-f-]{36}|upcoming|active|history|completed))?$/i.test(path)?path:"/events"
}
export function scenePhase(e:World,now:number){
 if(e.winner)return e.winner==="radiant"?7:8
 if(e.status==="playing")return e.wins[0]===e.wins[1]?4:e.wins[0]>e.wins[1]?5:6
 if(["cancelled","postponed","draft"].includes(e.status)||now<Date.parse(e.opens)&&!e.confirmed)return 0
 return e.confirmed||e.count>=10?3:e.count?2:1
}
