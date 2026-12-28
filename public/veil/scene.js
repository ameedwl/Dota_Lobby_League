// Ligature between the approved renderer and the current event snapshot.
// No credentials, sample players, result controls or fake clocks enter this module.
import {createWorld} from './world.js'
import {Atmosphere} from './audio.js'
import {smooth,clamp,mix} from './math.js'

export function mount(host,report){
 const canvas=host.querySelector('canvas'),audio=new Atmosphere(),controller=new AbortController()
 const on=(el,name,fn)=>el.addEventListener(name,fn,{signal:controller.signal})
 let world,dead=false,frame,dirty=true,was,wasCount=0,state,clip='',elapsed=0,age=0,fx=-1
 let time=0,prior=performance.now(),start=prior,frames=0,auto=innerWidth<800?'Low':'Medium',cooldown=16
 let lastDrop=0,progress=0,lead=0,target=[0,0],mouse=[0,0],slow=0,fast=0
 const durations=[6,6,7,6,6,6,3.6,8]
 function trigger(id){fx=id;age=0;audio.cue(id)}
 function play(name){
  elapsed=0;clip=state.reduced||!world?'':name;report('clip',clip)
  if(clip==='victory')trigger(state.phase===7?4:5)
  if(clip==='full')trigger(7)
  if(!clip)fx=-1
 }
 function update(next){
  if(!state||JSON.stringify(state)!==JSON.stringify(next))dirty=true
  state=next
  if(next.reduced&&clip)play('')
  if(next.sound!==audio.enabled)audio.toggle(next.sound).catch(()=>report('sound',false))
  for(const k of ['bed','level','effects'])if(audio[k]!==next[k])audio.volume(next[k],k)
  if(!world)return
  if(was!==state.phase){
   const opening=was===undefined
   if(state.phase>=7)play('victory')
   else if(state.phase===3)play('full')
   else if(opening)play('intro')
   else if(state.phase===5||state.phase===6)trigger(state.phase-1)
   else play('')
  }else if(!wasConfirmed&&state.confirmed&&state.phase===3)play('full')
  else if(wasCount<state.count&&!state.reduced){world.ripple(.5,.76,2.5);audio.water(.5,.76,true)}
  was=state.phase;wasCount=state.count;wasConfirmed=state.confirmed
 }
 let wasConfirmed=false
 function touch(e,force){
  if(!world||clip||!state||state.reduced||e.target.closest('button,select,input,a,details,section,dialog'))return
  const x=e.clientX/innerWidth,y=e.clientY/innerHeight
  target=[x-.5,.5-y]
  if(y<world.horizon+.012||(!force&&performance.now()-lastDrop<205))return
  lastDrop=performance.now()
  world.ripple(x,y,force?1:.38)
  audio.water(x,y,force,.55)
 }
 on(host,'pointerdown',e=>touch(e,true))
 on(host,'pointermove',e=>{if(e.pointerType==='mouse')touch(e,false)})
 on(window,'resize',()=>{dirty=true;if(innerWidth<800)auto='Low'})
 on(document,'visibilitychange',()=>{
  prior=performance.now()
  if(audio.enabled)audio.ctx[document.hidden?'suspend':'resume']().catch(()=>{})
 })
 function loop(now){
  if(dead||!world)return
  frame=requestAnimationFrame(loop)
  if(!state||document.hidden||(state.reduced&&!dirty))return
  dirty=false
  const dt=clamp((now-prior)/1000,0,.15);prior=now
  if(!state.reduced){time+=dt;elapsed+=dt;age+=dt;cooldown-=dt}
  if(clip&&elapsed>=(clip==='intro'?4.8:7.15))play('')
  if(!clip&&cooldown<=0&&state.phase>0&&state.phase<7){
   const n=Math.random()*100
   trigger([19,37,53,67,77,87,97,100].findIndex(v=>n<v))
   cooldown=27+29*Math.random()
  }
  const u=age/(durations[fx]||1)
  if(u>=1||state.reduced)fx=-1
  const impact=fx<0?0:smooth(u/.29)*(1-smooth((u-.53)/.47))
  const rate=state.reduced?1:1-Math.exp(-dt*4)
  mouse=mouse.map((x,i)=>mix(x,target[i],rate))
  progress=mix(progress,clip?0:state.chapter,rate)
  const {phase,count,reduced}=state
  lead=mix(lead,phase===5?.54:phase===6?-.54:phase===7?1:phase===8?-1:0,rate)
  const args={phase,count:phase===0?0:Math.min(count,10),charge:phase===0?0:.22+Math.min(count,10)*.071,
   elapsed,clip,time,age,effect:fx,impact,reduced,scroll:progress,mouse,lead,
   win:clip==='victory'?smooth(elapsed/1.5)*(1-smooth((elapsed-5.2)/2)):0,
   intro:clip==='intro'?1-smooth(elapsed/4.8):0,quality:state.quality==='Auto'?auto:state.quality}
  const a=world.draw(args)
  audio.update(a,args)
  for(const p of a.pillars){
   const el=host.querySelector('[data-slot="'+p.slot+'"]')
   if(!el)continue
   el.style.cssText='left:'+100*p.x+'%;top:'+100*p.y+'%;height:'+100*(p.bottom-p.y)+'%;width:'+100*p.width+'%'
  }
  frames++
  if(now-start>=1000){
   const fps=frames*1000/(now-start)
   slow=fps<29?slow+1:0;fast=fps>55?fast+1:0
   if(slow>=2){auto=auto==='High'?'Medium':'Low';slow=0}
   if(fast>=5&&innerWidth>=800){auto=auto==='Low'?'Medium':'High';fast=0}
   host.dataset.fps=String(Math.round(fps));host.dataset.quality=args.quality
   frames=0;start=now
  }
 }
 function still(){
  world=null;canvas.hidden=true
  if(!dead){report('fallback',true);report('clip','')}
 }
 on(canvas,'webglcontextlost',still)
 createWorld(canvas).then(w=>{
  if(dead)return
  world=w;canvas.hidden=false;report('fallback',false)
  if(state)update(state)
  frame=requestAnimationFrame(loop)
 }).catch(still)
 return {update,skip:()=>play(''),replay:()=>play(state.phase>=7?'victory':state.phase===3?'full':'intro'),
  sound:value=>{audio.toggle(value).then(()=>{if(value&&clip&&fx>=0)audio.cue(fx)}).catch(()=>report('sound',false))},
  dispose(){
   dead=true;cancelAnimationFrame(frame);controller.abort()
   clearTimeout(audio.sleep);audio.ctx?.close().catch(()=>{})
   world=null
  }}
}
