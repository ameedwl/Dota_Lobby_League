// Continuous scene mix and short-lived voices. The same graph can be scheduled
// against an OfflineAudioContext for a frame-accurate tour export.
const clamp=x=>Math.max(0,Math.min(1,x))
const range=(a,b)=>a+Math.random()*(b-a)
const stereo=x=>Math.max(-1,Math.min(1,x))
export class Atmosphere{
 enabled=false
 level=.52
 bed=.70
 effects=.85
 heat=0
 lastFlash=-10
 lastDrop=-10
 lastMix=-10
 nextWild=0
 nextBubble=0
 get now(){return this.clock??this.ctx.currentTime}
 gain(value,destination){
  const g=this.ctx.createGain()
  g.gain.value=value
  if(destination)g.connect(destination)
  return g
 }
 init(ctx){
  this.ctx=ctx
  const master=this.master=this.gain(0,ctx.destination)
  const limiter=ctx.createDynamicsCompressor()
  limiter.threshold.value=-13
  limiter.knee.value=11
  limiter.ratio.value=6
  limiter.attack.value=.003
  limiter.release.value=.27
  limiter.connect(master)
  const cut=ctx.createBiquadFilter()
  cut.type='highpass';cut.frequency.value=29;cut.Q.value=.6;cut.connect(limiter)
  this.ambient=this.gain(this.bed,cut)
  this.focus=this.gain(1,this.ambient)
  this.fx=this.gain(this.effects,cut)
  // Two independent reflection tails for the stone banks, with a short
  // pre-delay to keep the dry transients of small ripples clear.
  const room=ctx.createConvolver(),sr=ctx.sampleRate
  const ir=ctx.createBuffer(2,Math.floor(sr*2.65),sr)
  for(let c=0;c<2;c++){
   const d=ir.getChannelData(c)
   let low=0
   for(let i=0;i<d.length;i++){
    const t=i/sr
    low=.77*low+.23*range(-1,1)
    if(t>.027)d[i]=low*Math.exp(-t*2.76)*Math.min(1,(t-.027)*28)
   }
   for(const t of [.043,.076,.13,.22])d[Math.round((t+range(0,.011))*sr)]=.7
  }
  room.buffer=ir
  this.fx.connect(this.gain(.32,room))
  this.focus.connect(this.gain(.20,room))
  room.connect(cut)
  this.noiseBuffer=ctx.createBuffer(1,Math.round(sr*6.7),sr)
  const data=this.noiseBuffer.getChannelData(0)
  for(let i=0;i<data.length;i++)data[i]=range(-1,1)
  this.layers={}
  // Band-limited sources are normalized independently. Each shore has a
  // different spectral shape, drift speed and stereo location.
  for(const spec of [
   ['air',218,.85,-.25,.072],['mist',760,.62,.38,.105],
   ['falls',2020,.78,-.77,.174],['surf',455,1.6,-.43,.206],
   ['hollow',94,3.8,.12,.048],['canopy',3640,1.3,-.55,.158],
   ['night',492,5.1,.48,.083],['deep',60,3.2,.26,.234],
   ['vent',132,.87,.59,.279],['steam',3420,.73,.65,.35]
  ])this.layer(...spec)
  // Air resonating in the ruins. Slow beating and detuning keep the low
  // pressure audible on small speakers without a repeating soundtrack.
  for(const [hz,amp,x,depth] of [[56,.065,-.4,.47],[112.26,.032,.42,.8],[113.04,.019,-.65,.4],[227.4,.009,.67,1.18]]){
   const o=ctx.createOscillator(),drift=ctx.createOscillator(),gain=this.gain(amp)
   const pan=ctx.createStereoPanner()
   pan.pan.value=x;o.frequency.value=hz;drift.frequency.value=range(.036,.104)
   drift.connect(this.gain(depth,o.frequency));drift.connect(this.gain(amp*.56,gain.gain))
   o.connect(gain).connect(pan).connect(this.focus)
   drift.start();o.start()
  }
  this.mixLevels()
 }
 layer(name,hz,q,x,speed){
  const ctx=this.ctx,src=ctx.createBufferSource(),filter=ctx.createBiquadFilter()
  src.buffer=this.noiseBuffer;src.loop=true;src.playbackRate.value=range(.78,1.25)
  filter.type='bandpass';filter.frequency.value=hz;filter.Q.value=q
  const pan=ctx.createStereoPanner();pan.pan.value=x
  const gain=this.layers[name]=this.gain(0,this.focus)
  const drift=ctx.createOscillator(),pulse=this.gain(1)
  drift.frequency.value=speed
  drift.connect(this.gain(.33,pulse.gain))
  drift.connect(this.gain(.13*hz,filter.frequency))
  const scale=Math.sqrt(ctx.sampleRate*q/hz)*.91
  src.connect(filter).connect(this.gain(scale)).connect(pulse).connect(pan).connect(gain)
  drift.start();src.start(0,range(0,5))
 }
 async toggle(value){
  if(value&&!this.ctx)this.init(new AudioContext())
  this.enabled=value
  clearTimeout(this.sleep)
  if(!this.ctx)return
  this.mixLevels()
  if(value){
   try{await this.ctx.resume()}catch(e){this.enabled=false;this.mixLevels();throw e}
  }else this.sleep=setTimeout(()=>{if(!this.enabled)this.ctx.suspend().catch(()=>{})},220)
 }
 mixLevels(){
  if(!this.ctx)return
  const t=this.now
  this.master.gain.setTargetAtTime(this.enabled?this.level:0,t,.027)
  this.fx.gain.setTargetAtTime(this.effects,t,.025)
  this.ambient.gain.setTargetAtTime(this.bed,t,.025)
 }
 volume(value,channel='level'){this[channel]=clamp(value);this.mixLevels()}
 // The envelope owns the voice lifetime, including echoes scheduled in advance.
 voice(src,node,at,len,attack,level,x,bus){
  const a=this.gain(0),pan=this.ctx.createStereoPanner()
  pan.pan.value=stereo(x)
  a.gain.setValueAtTime(0,at)
  a.gain.linearRampToValueAtTime(level,at+attack)
  a.gain.exponentialRampToValueAtTime(level*.12,at+attack+(len-attack)*.44)
  a.gain.exponentialRampToValueAtTime(.00001,at+len)
  node.connect(a).connect(pan).connect(bus||this.fx)
  src.stop(at+len+.01)
 }
 tone(hz,end,delay,len,amp,x=0,attack=.004,bus){
  const at=this.now+delay,o=this.ctx.createOscillator()
  o.frequency.setValueAtTime(hz,at)
  o.frequency.exponentialRampToValueAtTime(end,at+len*.64)
  o.start(at);this.voice(o,o,at,len,attack,amp,x,bus)
 }
 rush(hz,end,delay,len,amp,x=0,attack=.018,q=.72,bus){
  const at=this.now+delay,ctx=this.ctx,f=ctx.createBiquadFilter(),src=ctx.createBufferSource()
  src.buffer=this.noiseBuffer;src.loop=true
  f.type='bandpass';f.Q.value=q
  f.frequency.setValueAtTime(hz,at);f.frequency.exponentialRampToValueAtTime(end,at+len*.77)
  src.connect(f);src.start(at,range(0,6))
  this.voice(src,f,at,len,attack,amp*Math.sqrt(ctx.sampleRate*q/hz)*.53,x,bus)
 }
 // Surface tension makes a small air pocket ring upward as it collapses.
 bubble(hz,delay,amp,x,bus){
  const len=range(.068,.145)*Math.min(2.2,Math.sqrt(1100/hz))
  const at=this.now+delay,o=this.ctx.createOscillator()
  o.frequency.setValueAtTime(hz*.75,at)
  o.frequency.exponentialRampToValueAtTime(hz*range(1.25,1.64),at+len*.19)
  o.frequency.exponentialRampToValueAtTime(hz*1.86,at+len*.6)
  o.start(at)
  this.voice(o,o,at,len,.002,amp,x,bus)
  this.rush(hz*2.4,hz*.8,delay,len*.86,amp*.16,x,.002,1.1,bus)
 }
 water(u,v,force=false,speed=.5){
  if(!this.enabled||this.now-this.lastDrop<(force?.045:.145))return
  const skimming=!force&&this.now-this.lastDrop<.48
  this.lastDrop=this.now
  const x=(u-.5)*1.74,level=(force?.44:.15+speed*.09)*(.69+.38*v)
  const amp=level*(skimming?range(.48,.83):1)*(1-.72*this.heat)
  if(this.heat>.05){
   this.rush(5200,850,0,force?1.24:.51,level*this.heat*.63,x,.034)
   for(let j=0;j<4;j++)this.bubble(range(105,255),j*.046,level*this.heat*.52,x)
  }
  const hz=range(460,1020)*(force?.48:1)
  this.rush(1190,380,0,force?.91:.48,amp*.27,x,.029)
  this.rush(4500,1300,.016,force?.56:.3,amp*.096,x,.037)
  this.bubble(hz,skimming?range(0,.065):0,amp*(skimming?.39:.74),x)
  for(let j=0;j<(force?26:10);j++){
   const d=range(.009,force?.54:skimming?.31:.19)
   this.bubble(range(430,2100),d,amp*range(.11,.47)*Math.exp(-3*d),x+range(-.14,.14))
  }
  if(force){this.tone(175,68,0,.58,.18,x);this.rush(610,290,.08,.85,.175,x,.105)}
 }
 thunder(){
  const x=range(-.51,.51)
  this.rush(2800,330,.035,.41,.30,x,.002)
  for(let i=0;i<8;i++){
   const d=.038+i*.037+range(0,.021)
   this.rush(range(390,1700),160,d,range(.11,.6),.32/(1+i*.32),x+range(-.4,.4),.003)
  }
  this.rush(168,51,.086,3.9,.77,x,.073)
  this.tone(97,34,.1,2.36,.43,x,.05)
  for(let i=0;i<7;i++)this.rush(range(70,185),46,.24+i*.25,range(1.5,3.7),.42/(1+i*.4),i%2?.74:-.72,.19)
 }
 shimmer(x){
  for(const [i,f] of [456,912.3,1381,2264].entries()){
   this.tone(f*.99,f,range(.02,.19),3.6-i*.35,.087/(1+i*.84),x,.22)
  }
 }
 cue(id){
  if(!this.enabled)return
  if(id===0||id===4){
   this.shimmer(-.46)
   this.rush(540,2240,0,3.9,.077,-.57,1.24)
   if(id===4){this.rush(920,280,.25,3.4,.29,-.25,.56);this.water(.4,.8,true)}
  }
  if(id===1||id===5){
   this.rush(250,66,0,3.2,.42,.45,.09)
   this.tone(123,39,0,1.98,.29,.24,.04)
   for(let i=0;i<11;i++)this.rush(range(510,1750),160,i*.041,range(.17,.52),range(.05,.16),range(.1,.78),.004)
   if(id===5)this.rush(3400,620,.13,2.9,.19,.2,.42)
  }
  if(id===2||id===3)for(let i=0;i<18;i++){
   const leaf=id===2
   this.rush(range(2200,5600),leaf?930:2100,range(0,3.2),leaf?.59:.12,leaf?.023:.084,(leaf?-1:1)*range(.16,.93),leaf?.11:.003)
  }
  if(id===6)this.rush(370,86,0,1.6,.23,.18,.42)
  if(id===7){
   this.rush(142,640,0,3.1,.21,-.34,1.24,2)
   this.tone(110,42,0,3.35,.21,.24,.87)
   this.rush(78,43,1.18,3.6,.43,.16,.15)
  }
 }
 // Drive the mix from the exact camera and weather uniforms used by WebGL.
 update(a,s){
  if(!this.enabled)return
  const t=this.now,{elapsed:e,clip,time}=s
  const crossed=at=>e>=at&&(clip!==this.clip||this.elapsed<at)
  if(clip==='tour'){
   for(const [at,id] of [[0,0],[4,2],[5.36,7],[8.08,5],[12.6,4],[17.8,2]])if(crossed(at))this.cue(id)
  }
  if(clip==='intro'&&crossed(.05))this.cue(0)
  if(clip==='tour'||clip==='full'){
   for(let i=0;i<5;i++)if(crossed((clip==='tour'?5.75:.56)+i*.41)){
    this.rush(132,47,0,1.55,.27,0,.056)
    this.rush(1200,280,.08,1.36,.12,-.6,.13)
    this.rush(1050,290,.12,1.25,.12,.6,.11)
   }
  }
  if((clip==='tour'&&crossed(14))||(clip==='victory'&&crossed(1.55))){
   this.shimmer(.45);this.tone(82,52,0,3,.27,0,.075)
  }
  this.elapsed=e;this.clip=clip
  const flash=a.storm*Math.pow(Math.max(0,Math.sin(time*13.6)),8)
  if(a.storm>.16&&t-this.lastFlash>3.6&&(flash>.115||a.storm>.92)){
   this.thunder();this.lastFlash=t
  }
  if(!s.reduced&&t-this.lastMix<.048)return
  this.lastMix=t
  const day=clamp(a.sun+a.g*.73),night=clamp(.32+a.pulse*.88-day),heat=clamp(a.f+a.embers*.19)
  this.heat=heat
  const tide=clamp(a.wave[1]+a.g*.37)
  const values={
   air:.018+.03*a.storm,mist:.006+.006*day,falls:.007+.006*day,
   surf:.018+.042*tide,hollow:.025+.033*night,canopy:.006*day,
   night:.016*night,deep:.017+.032*night+.047*heat,
   vent:.095*heat,steam:.018*heat
  }
  for(const [name,v] of Object.entries(values))this.layers[name].gain.setTargetAtTime(v,t,.22)
  this.focus.gain.setTargetAtTime((1-.29*night)*(1-.32*a.storm)*(1-.32*s.scroll/3),t,.21)
  if(t>=this.nextBubble){
   if(heat>.08){
    const x=range(.08,.92)
    this.bubble(range(88,205),0,.23*heat,x,this.focus)
    this.rush(range(1600,5100),800,.02,.19,.09*heat,x,.003,.86,this.focus)
    this.nextBubble=t+range(.07,.26)
   }else{
    this.bubble(range(520,1500),0,range(.025,.058),range(-.9,-.25),this.focus)
    this.nextBubble=t+range(.28,1.12)
   }
  }
  if(t>=this.nextWild&&heat<.12){
   const x=range(-.9,-.46)
   if(day>.4){
    for(let i=0;i<3;i++)this.tone(1530+i*170,range(1960,2670),i*.18,.32,.022,x,.064,this.focus)
   }else if(night>.24){
    for(let i=0;i<9;i++)this.tone(3370,3460,.065*i,.075,.012*night,-x,.021,this.focus)
   }
   this.nextWild=t+range(3.7,7.8)
  }
 }
}
