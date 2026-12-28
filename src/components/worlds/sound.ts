import type {MouseEvent} from "react"

const preference="lobby.veil.muted"
let muted=false
function wantsSound(){
 try{muted=localStorage.getItem(preference)==="1"}catch{}
 return !muted
}
function context(){
 const Audio=window.AudioContext??(window as Window & {webkitAudioContext?:typeof AudioContext}).webkitAudioContext
 try{return Audio?new Audio():undefined}catch{return undefined}
}

// Resume synchronously in the trusted navigation gesture, before Next loads the
// event. No voices are created until the matching immersive scene takes over.
let pending:{id:string;ctx:AudioContext;timer:number}|undefined
function discard(){
 if(!pending)return
 clearTimeout(pending.timer)
 void pending.ctx.close().catch(()=>{})
 pending=undefined
}
export function primeSound(id:string){
 if(!wantsSound())return
 if(pending?.id!==id)discard()
 if(!pending){
  const ctx=context()
  if(!ctx)return
  pending={id,ctx,timer:window.setTimeout(discard,15000)}
 }
 void pending.ctx.resume().catch(()=>{})
}
export function eventClick(e:MouseEvent<HTMLAnchorElement>,event:{id:string;theme:string}){
 if(event.theme==="veil"&&!e.defaultPrevented&&e.button===0&&!e.metaKey&&!e.ctrlKey&&!e.shiftKey&&!e.altKey)primeSound(event.id)
}

export type Playback="starting"|"playing"|"blocked"|"muted"
export function bindSound(id:string,play:(ctx:AudioContext,enabled:boolean)=>void,report:(s:Playback)=>void){
 let ctx:AudioContext|undefined
 if(pending?.id===id){
  ctx=pending.ctx
  clearTimeout(pending.timer)
  pending=undefined
 }
 let wanted=wantsSound(),disposed=false,sleep:number|undefined,playing=false
 const listeners=new AbortController()
 const options={signal:listeners.signal}
 function sync(){
  if(disposed)return
  const running=wanted&&!document.hidden&&ctx?.state==="running"
  if(ctx&&playing!==running){
   try{play(ctx,running);playing=running}catch{playing=false}
  }
  report(!wanted?"muted":playing?"playing":"blocked")
 }
 function start(){
  if(disposed||!wanted||document.hidden)return
  clearTimeout(sleep)
  if(!ctx){
   ctx=context()
   ctx?.addEventListener("statechange",sync,options)
  }
  // Some browsers leave resume() pending indefinitely until a gesture.
  if(ctx&&ctx.state!=="running")void ctx.resume().then(sync,sync)
  sync()
 }
 function toggle(){
  wanted=!playing
  muted=!wanted
  try{localStorage.setItem(preference,muted?"1":"0")}catch{}
  if(wanted)start()
  else{
   sync()
   sleep=window.setTimeout(()=>{if(!wanted)void ctx?.suspend().catch(()=>{})},220)
  }
 }
 function unlock(e:Event){
  if(!wanted||playing||(e.target as Element)?.closest?.("[data-veil-sound]"))return
  if(e instanceof KeyboardEvent&&(e.repeat||e.key.toLowerCase()==="m"))return
  start()
 }
 ctx?.addEventListener("statechange",sync,options)
 for(const name of ["pointerdown","pointerup","touchend","click","keydown"])
  document.addEventListener(name,unlock,{...options,capture:true,passive:true})
 document.addEventListener("visibilitychange",()=>{
  if(document.hidden){sync();void ctx?.suspend().catch(()=>{})}
  else if(wanted)start()
 },options)
 if(wanted)start()
 else sync()
 return {toggle,dispose(){
  disposed=true
  listeners.abort()
  clearTimeout(sleep)
  if(ctx)void ctx.close().catch(()=>{})
 }}
}
