import {afterEach,beforeEach,describe,expect,it,vi} from "vitest"
import {checkConnection,deliver,webhook} from "./transport"
import {announcement,type Delivery} from "./message"
import {POST as worker} from "../../app/api/discord/worker/route"
import {POST as owner} from "../../app/api/discord/route"

const event="a0000000-0000-0000-0000-000000000000"
const url="https://dota-lobby-league.vercel.app/events/"+event
const id="9".repeat(18),secret="mock".repeat(15)
const job:Delivery={lease:"lease",event,kind:"event",method:"POST",message:null,data:{
 name:"The Sundered Veil",description:"@everyone <@"+id+"> foo@example.org @here",
 rewards:"Champion",theme:"veil",starts:"2027-01-02T14:30:00Z",status:"open",
 count:7,waiting:0,capacity:10,best:3,registration:"Open",confirmed:false,wins:[0,0],winner:null,names:null}}
const edit:Delivery={...job,method:"PATCH",message:id}
beforeEach(()=>vi.stubEnv("DISCORD_WEBHOOK_URL",["https://discord.com","api","webhooks",id,secret].join("/")))
afterEach(()=>vi.unstubAllEnvs())

describe("Incoming Discord webhook",()=>{
 it("rejects unsigned workers and anonymous dashboard commands",async()=>{
   vi.stubEnv("DISCORD_WORKER_SECRET",secret)
   for(const post of [worker,owner]) expect((await post(new Request(url,{method:"POST"}))).status).toBe(403)
 })
 it("validates using GET only and refuses arbitrary targets",async()=>{
   const mock=vi.fn(async()=>({status:200,type:1,id,wait:0}))
   expect(await checkConnection(mock)).toBe("Connected")
   expect(mock).toHaveBeenCalledExactlyOnceWith("GET",webhook()!.path)
   vi.stubEnv("DISCORD_WEBHOOK_URL","https://discord.com.invalid/path")
   expect(await checkConnection(mock)).toBe("Not configured")
   expect(mock).toHaveBeenCalledTimes(1)
 })
 it("creates a localized embed with a URL button, fallback, no mentions or private values",async()=>{
   const mock=vi.fn(async(method:string,path:string,body?:string)=>{
     expect(method).toBe("POST")
     expect(path.endsWith("?wait=true&with_components=true")).toBe(true)
     expect(body).not.toMatch(/@|example.org|99999999999999999|mockmock/)
     const dto=JSON.parse(body!)
     expect(dto.allowed_mentions.parse).toEqual([])
     expect(dto.components[0].components[0]).toEqual({type:2,style:5,label:"Register Now",url})
     expect(dto.embeds[0].image.url).toContain("/veil/kingdoms.png")
     expect(body).toContain("]("+url+")")
     expect(body).toMatch(/<t:\d+:F>/)
     expect(body).toContain("▰▰▰▰▰▰▰▱▱▱")
     return {status:200,id,wait:0}
   })
   expect((await deliver(job,mock)).p_message).toBe(id)
 })
 it("edits the recorded receipt and never posts proposed names",async()=>{
   const teams:Delivery={...edit,kind:"teams",data:{...job.data!,names:Array(10).fill("Hidden")}}
   expect(JSON.stringify(announcement(teams))).not.toContain("Hidden")
   teams.data!.confirmed=true
   const result=await deliver(teams,async(method,path,body)=>{
     expect(method).toBe("PATCH")
     expect(path.endsWith("/messages/"+id+"?with_components=true")).toBe(true)
     expect(body).toMatch(/RADIANT.*Position 5.*DIRE.*Hidden/)
     return {status:200,id,wait:0}
   })
   expect(result.p_result).toBe("ok")
   expect(JSON.stringify(announcement({...edit,data:{...job.data!,status:"completed",winner:"dire",wins:[1,2]}}))).toContain("Radiant 1 – 2 Dire")
 })
 it("backs off, distinguishes unknown webhooks and deleted posts, suppresses ambiguous POST retries",async()=>{
   const mock=(status:number,code?:number)=>async()=>({status,code,wait:17})
   expect(await deliver(job,mock(429))).toMatchObject({p_result:"limit",p_wait:17})
   expect((await deliver(job,mock(500))).p_result).toBe("uncertain")
   expect((await deliver(job,mock(204))).p_result).toBe("uncertain")
   expect((await deliver(edit,mock(500))).p_result).toBe("temporary")
   expect((await deliver(edit,mock(404,10015))).p_result).toBe("credentials")
   expect((await deliver(edit,mock(404,10008))).p_result).toBe("missing")
   expect((await deliver({...edit,method:"DELETE"},mock(404,10008))).p_result).toBe("ok")
   expect(await deliver(job,async()=>{throw Error(secret)})).toEqual({p_result:"uncertain",p_wait:0,p_message:null})
 })
})
