"use client";
import {useCallback,useEffect,useRef,useState} from "react"
import {useAuth} from "@/lib/auth"
import {getSupabase} from "@/lib/supabase"
import {eventPath,type WorldData} from "@/lib/worlds"

export function useWorlds<T extends WorldData=WorldData>(id:string|null=null,manage=false){
 const {user}=useAuth()
 const [data,setData]=useState<T>(),[error,setError]=useState(""),[busy,setBusy]=useState(false),[notice,setNotice]=useState("")
 const version=useRef(0),running=useRef(false)
 const invalidate=useCallback(()=>{version.current++},[])
 const load=useCallback(async()=>{
  const n=++version.current
  try{
   const db=getSupabase()
   if(!db)throw Error()
   const r=await db.rpc("world_read",{p_id:id,p_manage:manage})
   if(n!==version.current)return
   if(r.error)throw Error()
   setError("");setData(r.data)
  }catch{if(n===version.current)setError("Events are unavailable. Check the connection and World Events migration.")}
 },[id,manage])
 useEffect(()=>{
  setData(undefined);void load()
  if(!getSupabase())return
  const poll=()=>{if(!document.hidden&&!running.current)void load()}
  const timer=setInterval(poll,manage?15000:8000)
  window.addEventListener("focus",poll)
  return()=>{invalidate();clearInterval(timer);window.removeEventListener("focus",poll)}
 },[load,user?.id,manage,invalidate])
 useEffect(()=>{
  if(notice!=="Saved"&&notice!=="Event deleted.")return
  const clear=setTimeout(()=>setNotice(""),2600)
  return()=>clearTimeout(clear)
 },[notice])
 async function act(action:string,event:string|null,fields:object={}){
  if(running.current)return false
  running.current=true;setBusy(true);setNotice("")
  try{
   const db=getSupabase()
   if(!db||!(await db.auth.getUser()).data.user)throw Error("Please sign in again.")
   const r=action==="delete"
    ?await db.rpc("delete_world_event",{p_event:event,...fields})
    :await db.rpc("world_action",{p_action:action,p_event:event,p_data:fields})
   if(r.error)throw Error(r.error.code==="23505"?"This identity, registration or game is already assigned.":r.error.code==="P0001"?r.error.message:"Unable to save. Check permissions, dates and required fields.")
   if(action==="delete"){
    invalidate()
    setData(previous=>previous&&({...previous,events:previous.events.filter(e=>e.id!==event)}))
   }
   await load();setNotice(action==="delete"?"Event deleted.":"Saved")
   return true
  }catch(e){setNotice(e instanceof Error?e.message:"Unable to save.");return false}
  finally{running.current=false;setBusy(false)}
 }
 return {data,busy,error,notice,load,act}
}
export type Action=ReturnType<typeof useWorlds>["act"]
export function DiscordButton(){
 const [error,setError]=useState("")
 async function begin(){
  try{
   const client=getSupabase()
   if(!client)throw Error()
   sessionStorage.setItem("world-return",eventPath(location.pathname))
   const r=await client.auth.signInWithOAuth({provider:"discord",options:{redirectTo:location.origin+"/auth/discord"}})
   if(r.error)throw Error()
  }catch{setError("Discord sign-in unavailable. Please contact the Owner.")}
 }
 return <><button type="button" className="button discord-signin" onClick={begin}>Continue with Discord</button>{error&&<p role="alert">{error}</p>}</>
}
