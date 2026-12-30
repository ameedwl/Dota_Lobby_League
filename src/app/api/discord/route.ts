import { createClient } from "@supabase/supabase-js"
import { checkConnection, webhook } from "../../../lib/discord/transport"

export async function POST(request:Request) {
  const token=request.headers.get("authorization")
  const denied=()=>new Response(null,{status:403})
  if(!token?.startsWith("Bearer ") || !request.headers.get("content-type")?.startsWith("application/json")) return denied()
  try {
    const db=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!,process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {global:{headers:{Authorization:token}},auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}})
    if(!(await db.auth.getUser(token.slice(7))).data.user) return denied()
    const {action,event,kind,version}=await request.json()
    const configured=!!webhook() && !!process.env.SUPABASE_SECRET_KEY &&
      (process.env.DISCORD_WORKER_SECRET?.length??0)>=32 && (!process.env.VERCEL || process.env.VERCEL_ENV==="production")
    if(!configured && !["status","check","disable"].includes(action)) return denied()
    const {data,error}=await db.rpc("discord_control",{
      p_action:action==="check"?"status":action,p_event:event??null,p_kind:kind??null,p_version:version??null
    })
    if(error) return denied()
    const connection=!configured?"Not configured":action==="check"?await checkConnection():"Configured"
    return Response.json({...data,configured,connection},{headers:{"Cache-Control":"private, no-store"}})
  } catch { return new Response(null,{status:503}) }
}
