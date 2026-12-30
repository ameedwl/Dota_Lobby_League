import { officialOrigin } from "../domain"

export type Snapshot = {
  name: string, description: string, rewards: string, theme: string, status: string,
  registration: string, starts: string, best: number, count: number, waiting: number,
  capacity: number, confirmed: boolean, wins: number[], winner: string | null,
  names: string[] | null
}
export type Delivery = {
  lease: string, event: string, kind: "event" | "ready" | "teams" | "test",
  method: "POST" | "PATCH" | "DELETE", message: string | null, data: Snapshot | null
}

const gold = 0xd6af67, emerald = 0x219878, crimson = 0x94233e
const safe = (value: string, max: number) => value
  .replace(/https?:\/\/\S+|\S+@\S+|[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}|\d{17,}/gi, "[private]")
  .replace(/[@<>*_~|`\\[\]#]/g, "").replace(/\s+/g, " ").trim().slice(0, max)
const brand = { name: "LOBBY LEGENDS   ◆   WORLD EVENTS" }
const mentions = { parse: [], users: [], roles: [], replied_user: false }
const field = (name: string, value: string, inline = false) => ({name, value, inline})

export function announcement(job: Delivery) {
  if (job.kind === "test") return {
    allowed_mentions: mentions,
    embeds: [{author: brand, color: gold, title: "The signal is clear", description: "Discord delivery test · No event has been announced."}]
  }
  const e = job.data!
  const url = officialOrigin + "/events/" + job.event
  const title = safe(e.name, 90).toUpperCase() || "WORLD EVENT"
  const time = Math.floor(Date.parse(e.starts) / 1000)
  const link = "[View event ↗](" + url + ")"
  const active = e.registration === "Open" || e.registration === "Waitlist open"
  const label = job.kind === "event" && active ? (e.count >= e.capacity ? "Join Waitlist" : "Register Now") : "View Event"
  const base = { allowed_mentions: mentions, components: [
    {type: 1, components: [{type: 2, style: 5, label, url}]}
  ]}
  const final = e.status === "completed" && e.winner
  const state = final ? e.winner!.toUpperCase() + " VICTORY  ·  Radiant " + e.wins[0] + " – " + e.wins[1] + " Dire"
    : ({cancelled:"Cancelled",postponed:"Postponed",playing:"Series in progress",confirmed:"Teams confirmed"} as Record<string,string>)[e.status]
      ?? "Registration · " + e.registration
  const color = e.status === "cancelled" || e.winner === "dire" ? crimson : e.winner === "radiant" ? emerald : gold
  const header = {author: brand, title, url, color}
  if (job.kind === "teams") {
    const show = e.confirmed && e.names?.length === 10 && e.status !== "cancelled"
    const side = (start: number) => e.names!.slice(start,start+5)
      .map((name,i) => "**Position " + (i+1) + "**  ·  " + (safe(name,48) || "Player")).join("\n")
    return {...base, embeds: [
      {...header, description: "**" + (show ? "TEAMS CONFIRMED" : e.status==="cancelled" ? "CANCELLED" : "LINEUP UNDER REVIEW") + "**\n" + state + "  ·  " + link},
      ...(show ? [{color: emerald, title:"✦  RADIANT", description:side(0)},
        {color: crimson, title:"◆  DIRE", description:side(5)}] : [])
    ]}
  }
  if (job.kind === "ready") {
    const full = e.count === e.capacity && !e.confirmed && !["postponed","cancelled","completed","playing"].includes(e.status)
    return {...base, embeds: [{...header, color: full ? emerald : color,
      title: full ? "THE BATTLEFIELD IS READY" : title,
      description: (full ? "**" + title + "**\n" + e.count + " players have answered the call.\nTeams are being prepared. Awaiting Owner confirmation." : state) + "\n\n" + link}]}
  }
  const filled = Math.min(10,Math.floor(10*e.count/e.capacity))
  const rewards = safe(e.rewards,350)
  const remaining = Math.max(0,e.capacity-e.count)
  return {...base, embeds: [{...header,
    description: (safe(e.description,600) || "Two kingdoms. Ten players. One battlefield.") + "\n\n**" + state + "**",
    image: {url: officialOrigin + "/veil/kingdoms.png"},
    fields: [
      field("Battle begins", "<t:"+time+":F>  ·  <t:"+time+":R>"),
      field("Format", "5v5  ·  Best of "+e.best, true),
      field("Registration", e.registration, true),
      field("Players  ·  "+e.count+" / "+e.capacity, "▰".repeat(filled)+"▱".repeat(10-filled)+"\n"+remaining+" slots remaining  ·  "+e.waiting+" waiting"),
      ...(rewards ? [field("Spoils of victory", rewards)] : []),
      field("World Events", "["+label+" ↗]("+url+")")
    ]
  }]}
}
