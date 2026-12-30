import { request } from "node:https"
import { announcement, type Delivery } from "./message"

export function webhook() {
  const match = /^https:\/\/discord\.com\/api\/(?:v\d+\/)?webhooks\/(\d{17,20})\/([A-Za-z0-9_-]{30,150})$/.exec(process.env.DISCORD_WEBHOOK_URL?.trim() ?? "")
  return match ? {id:match[1],path:"/api/v10/webhooks/"+match[1]+"/"+match[2]} : null
}
type Reply = {status:number, id?:string, code?:number, wait:number, type?:number}
type Send = (method:string,path:string,body?:string)=>Promise<Reply>

// No fetch cache, redirects, request/error logging or response forwarding.
const send: Send = (method,path,body) => new Promise((resolve,reject)=>{
  const req = request({hostname:"discord.com",method,path,signal:AbortSignal.timeout(6000),
    headers:{"Content-Type":"application/json","User-Agent":"LobbyLegends/1.0"}},res=>{
    let raw=""
    res.setEncoding("utf8")
    res.on("data",part=>{ if(raw.length<128000) raw+=part })
    res.on("error",()=>reject())
    res.on("end",()=>{
      let data
      try { data=JSON.parse(raw) } catch { /* Empty response or proxy error */ }
      const headers=res.headers
      const seconds=Math.max(Number(headers["retry-after"])||0,Number(data?.retry_after)||0,
        headers["x-ratelimit-remaining"]==="0" ? Number(headers["x-ratelimit-reset-after"])||1 : 0)
      resolve({status:res.statusCode??0, code:data?.code, id:data?.id, type:data?.type,wait:Math.ceil(seconds)})
    })
  })
  req.on("error",()=>reject())
  req.end(body)
})

export async function checkConnection(http=send) {
  const hook=webhook()
  if(!hook) return "Not configured"
  try {
    const res=await http("GET",hook.path)
    if(res.status===200 && res.type===1 && res.id===hook.id) return "Connected"
    return res.status===429 ? "Rate limited" : "Check webhook configuration"
  } catch { return "Connection failed" }
}

export async function deliver(job:Delivery,http=send) {
  const hook=webhook()
  const create=job.method==="POST"
  const failure=(result:string,wait=0)=>({p_result:result,p_wait:wait,p_message:null})
  if(!hook) return failure("credentials")
  if(!create && !/^\d{17,20}$/.test(job.message??"")) return failure("invalid")
  const path=hook.path+(create ? "?wait=true&with_components=true" :
    "/messages/"+job.message+(job.method==="PATCH"?"?with_components=true":""))
  const body=job.method==="DELETE"?undefined:JSON.stringify(announcement(job))
  try {
    const {status,code,wait,id}=await http(job.method,path,body)
    if(status===429) return failure("limit",Math.max(1,wait))
    if(status>=500 || status===408 || status<200) return failure(create?"uncertain":"temporary",wait)
    if(status===404 && code===10008 && !create) return failure(job.method==="DELETE"?"ok":"missing",wait)
    if([401,403,404].includes(status)) return failure("credentials",wait)
    if(status>=300) return failure("invalid",wait)
    if(job.method==="DELETE") return failure("ok",wait)
    if(typeof id!=="string" || !/^\d{17,20}$/.test(id) || (!create && id!==job.message))
      return failure(create?"uncertain":"temporary",wait)
    return {p_result:"ok",p_wait:wait,p_message:id}
  } catch { return failure(create?"uncertain":"temporary") }
}
