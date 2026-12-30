import { timingSafeEqual } from "node:crypto"
import { createClient } from "@supabase/supabase-js"
import { deliver } from "../../../../lib/discord/transport"

export const maxDuration = 30

export async function POST(request:Request) {
  const secret=process.env.DISCORD_WORKER_SECRET
  const expected=Buffer.from("Bearer "+secret)
  const actual=Buffer.from(request.headers.get("authorization")??"")
  if(!secret || secret.length<32 || expected.length!==actual.length || !timingSafeEqual(expected,actual)
     || (process.env.VERCEL && process.env.VERCEL_ENV!=="production"))
    return new Response(null,{status:403})
  try {
    const db=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!,process.env.SUPABASE_SECRET_KEY!,
      {auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}})
    const start=Date.now()
    for(let i=0;i<5 && Date.now()-start<16000;i++){
      const {data:job,error}=await db.rpc("discord_claim")
      if(error) throw Error()
      if(!job) break
      const result=await deliver(job)
      const receipt=await db.rpc("discord_finish",{p_lease:job.lease,...result})
      if(receipt.error || !receipt.data) throw Error()
      if(result.p_wait || result.p_result==="credentials") break
    }
    return new Response(null,{status:204})
  } catch { return new Response(null,{status:503}) }
}
