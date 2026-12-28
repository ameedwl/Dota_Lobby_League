"use client";
import {useEffect,useRef,useState} from "react"
import Link from "next/link"
import {eventPath} from "@/lib/worlds"
import {getSupabase} from "@/lib/supabase"
export default function Callback(){
 const once=useRef(false),[failed,setFailed]=useState(false)
 useEffect(()=>{
  if(once.current)return
  once.current=true
  const url=new URL(location.href)
  history.replaceState(null,"","/auth/discord")
  async function finish(){
   const returnTo=eventPath(sessionStorage.getItem("world-return"))
   sessionStorage.removeItem("world-return")
   const code=url.searchParams.get("code"),client=getSupabase()
   if(!client||!code||url.searchParams.has("error"))throw Error()
   const {error}=await client.auth.exchangeCodeForSession(code)
   if(error)throw Error()
   const result=await client.auth.getUser()
   if(!result.data.user?.identities?.some(i=>i.provider==="discord")){
    await client.auth.signOut({scope:"local"});throw Error()
   }
   location.replace(returnTo)
  }
  void finish().catch(()=>setFailed(true))
 },[])
 return <section className="panel">{failed?<><h2>Discord sign-in did not finish</h2><p>Open the event in the browser where you started sign-in and try again.</p><Link className="button" href="/events">Back to events</Link></>:<p role="status">Verifying Discord sign-in…</p>}</section>
}
