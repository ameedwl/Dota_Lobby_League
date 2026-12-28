import {mat,move,ry,rz,scale,clamp,random,cos,sin,smooth,mix} from './math.js'
import {screen,sky} from './sky.js'
import {water} from './water.js'
import {solidVertex,solidPixel,pillar,jewel,crown,dial} from './relics.js'
import {spriteV,spriteF} from './spirit.js'

const profiles={Low:[960,135],Medium:[1440,345],High:[2048,620],Ultra:[2880,1000]}
const arc=(x,a,b,c,d)=>smooth((x-a)/(b-a))*(1-smooth((x-c)/(d-c)))
export function direction(s,aspect){
 const {effect,impact,clip,elapsed:e,scroll,time,phase,reduced}=s
 const tour=clip==='tour',full=clip==='full'
 const beat=id=>effect===id?impact:0
 const show=(a,b,c,d)=>tour?arc(e,a,b,c,d):0
 const intro=tour?1-smooth(e/4.8):s.intro
 const march=full?arc(e,0,2.3,5,7.1):show(4,7,11,14)
 const win=Math.max(s.win,show(12,14,16.7,19.8))
 const legacy=smooth(scroll-2)
 const award=Math.max(legacy,win)
 const council=arc(scroll,.12,1,1.02,1.98)
 const war=arc(scroll,1,2,2.03,3)
 const victory=tour?show(12,14,16.8,20)-.67*show(8,10,11,13):s.lead*(.44+.54*win+.02*legacy)
 const sun=clamp(beat(0)*.48+beat(4)*.54+show(2.8,4,5,6)*.62+win*max0(victory)+(phase===0?.86:0)+intro*.83)
 const lightning=beat(6)+show(9.7,10.3,11.3,12.34)
 const eclipse=Math.max(.21*s.charge,beat(7),show(5,7,9,11),.32*intro)
 const g=clamp(.1*s.charge+beat(0)+beat(4)+show(2,4,5,7)+max0(victory))
 const f=clamp(.08*s.charge+beat(1)+beat(5)+show(8,10,12,14)+max0(-victory))
 const tall=1-smooth((aspect-.64)/.8)
 const forward=council*2.4+war*3.7+legacy*3.4+march*1.53+win*3.6
 const mx=reduced?0:s.mouse[0],my=reduced?0:s.mouse[1]
 const x=(mx*.54+.047*sin(time*.37)+council*.54-war*.47+march*1.26*sin(e*.89)+intro*1.14)*Math.min(1,aspect)
 const eyeY=1.03+.24*council+war*.49+intro*1.56+.85*march+.2*win+.039*sin(time*.47)
 const h=.544+.008*tall+.013*my+.003*sin(time*.33)+.17*intro+.03*award+.045*march
 const focal=1.03+forward*.024
 const zoom=.905-.096*tall+forward*.023+intro*.15
 const split=full?e-.32:tour?e-5.5:9
 const rise=tour?1-smooth((e-16.5)/3.45):s.count===10?1:0
 const tidal=full?e:tour?e-5.5:clip==='victory'?e:s.age
 const waveOn=(full||tour||clip==='victory'||[4,5,7].includes(effect))&&!reduced
 return {h,focal,aspect,eye:[x,eyeY,12-forward],shift:x*.13/Math.max(1,aspect),
  zoom,pan:x*.017+mx*.017,victory,sun,g,f,storm:lightning,pulse:eclipse,leaf:beat(2)+g,embers:beat(3)+f,
  split,rise,award,tall,front:forward,wave:[Math.max(0,tidal)*3.4,waveOn?arc(tidal,0,.65,3.9,5.1):0,0,0]}
}
function max0(a){return Math.max(0,a)}
export async function createWorld(canvas){
 const gl=canvas.getContext('webgl2',{alpha:false,antialias:false,powerPreference:'high-performance'})
 if(!gl)throw Error('No WebGL 2')
 const image=new Image();image.src='/veil/kingdoms.png'
 await image.decode()
 const stats={calls:0,triangles:0,w:0,h:0,quality:''}
 function compile(vs,fs){
  const p=gl.createProgram()
  for(const [type,code] of [[gl.VERTEX_SHADER,vs],[gl.FRAGMENT_SHADER,fs]]){
   const sh=gl.createShader(type)
   gl.shaderSource(sh,'#version 300 es\nprecision highp float;\n'+code);gl.compileShader(sh)
   if(!gl.getShaderParameter(sh,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(sh))
   gl.attachShader(p,sh)
  }
  gl.linkProgram(p)
  if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(p))
  gl.useProgram(p)
  const u={}
  for(let i=0;i<gl.getProgramParameter(p,gl.ACTIVE_UNIFORMS);i++){
   const name=gl.getActiveUniform(p,i).name
   u[name.split('[')[0]]=gl.getUniformLocation(p,name)
  }
  for(const [j,n] of ['kingdoms','noiseTex','reflection'].entries())if(u[n])gl.uniform1i(u[n],j)
  return {p,u}
 }
 const skyProg=compile(screen,sky),lakeProg=compile(screen,water),solid=compile(solidVertex,solidPixel),sprites=compile(spriteV,spriteF)
 const rand=random(378)
 function texture(unit,wrap=gl.CLAMP_TO_EDGE){
  const a=gl.createTexture()
  gl.activeTexture(gl.TEXTURE0+unit);gl.bindTexture(gl.TEXTURE_2D,a)
  for(const axis of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,axis,wrap)
  for(const mode of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(gl.TEXTURE_2D,mode,gl.LINEAR)
  return a
 }
 texture(0)
 gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,image)
 gl.generateMipmap(gl.TEXTURE_2D)
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR)
 texture(1,gl.REPEAT)
 const noise=new Uint8Array(256*256*2)
 for(let i=0;i<noise.length;i++)noise[i]=rand()*256
 gl.texImage2D(gl.TEXTURE_2D,0,gl.RG8,256,256,0,gl.RG,gl.UNSIGNED_BYTE,noise)
 const reflect=texture(2),fbo=gl.createFramebuffer(),depth=gl.createRenderbuffer()
 function resize(q){
  const factor=Math.min(profiles[q][0]/Math.max(innerWidth,innerHeight),devicePixelRatio*(q==='Ultra'?1.5:q==='High'?1.2:1))
  const w=Math.round(innerWidth*factor)||1,h=Math.round(innerHeight*factor)||1
  stats.quality=q
  if(stats.w===w&&stats.h===h)return
  canvas.width=stats.w=w;canvas.height=stats.h=h
  gl.viewport(0,0,w,h)
  gl.bindFramebuffer(gl.FRAMEBUFFER,fbo)
  gl.bindTexture(gl.TEXTURE_2D,reflect)
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,w,h,0,gl.RGBA,gl.UNSIGNED_BYTE,null)
  gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,reflect,0)
  gl.bindRenderbuffer(gl.RENDERBUFFER,depth)
  gl.renderbufferStorage(gl.RENDERBUFFER,gl.DEPTH_COMPONENT16,w,h)
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.RENDERBUFFER,depth)
  if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw Error('Reflection target unavailable')
 }
 function vertexBuffer(v){
  const vao=gl.createVertexArray()
  gl.bindVertexArray(vao);gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER,Float32Array.from(v),gl.STATIC_DRAW)
  return vao
 }
 function upload(m){
  const vao=vertexBuffer(m.v)
  for(const [loc,size,offset] of [[0,3,0],[1,3,12],[2,4,24]]){
   gl.enableVertexAttribArray(loc);gl.vertexAttribPointer(loc,size,gl.FLOAT,false,48,offset)
  }
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,gl.createBuffer())
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,new Uint32Array(m.i),gl.STATIC_DRAW)
  return (model,side)=>{
   gl.uniform1f(solid.u.side,side);gl.uniformMatrix4fv(solid.u.model,false,model)
   gl.bindVertexArray(vao)
   gl.drawElements(gl.TRIANGLES,m.i.length,gl.UNSIGNED_INT,0)
   stats.calls++;stats.triangles+=m.i.length/3
  }
 }
 const columns=[upload(pillar(-1)),upload(pillar(1))],gem=upload(jewel()),regalia=upload(crown()),halo=upload(dial())
 const dust=vertexBuffer(Array.from({length:4000},rand))
 gl.enableVertexAttribArray(0);gl.vertexAttribPointer(0,4,gl.FLOAT,false,0,0)
 const rings=new Float32Array(32)
 let cam,last=0,index=0,amount=0,init=false
 function ripple(x,y,power){
  if(!cam||y<=cam.h+.012)return
  const z=cam.eye[1]*cam.focal/(y-cam.h)
  rings.set([cam.eye[0]+(x-.5-.5*cam.shift)*z*cam.aspect/cam.focal,cam.eye[2]-z,last,power],index*4)
  index=(index+1)%8
 }
 function draw(s){
  resize(s.quality)
  stats.calls=stats.triangles=0
  const {w,h}=stats,time=s.time
  const a=cam=direction(s,w/h)
  amount=!init||s.reduced||s.clip==='full'||s.clip==='tour'?a.rise:mix(amount,a.rise,1-Math.exp(-3*(time-last)))
  init=true;last=time
  function use({p,u}){
   gl.useProgram(p)
   gl.uniform4f(u.frame,time,w/h,a.h,a.focal)
   if(u.weather)gl.uniform4f(u.weather,a.victory,a.storm,a.g,a.f)
   if(u.act)gl.uniform4f(u.act,a.sun,a.leaf,a.embers,a.pulse)
   if(u.lens)gl.uniform4f(u.lens,a.zoom,a.pan,h,s.quality==='Low'?0:1)
   if(u.view)gl.uniform4f(u.view,...a.eye,a.shift)
   if(u.wave)gl.uniform4fv(u.wave,a.wave)
  }
  function full(){gl.bindVertexArray(null);gl.drawArrays(gl.TRIANGLES,0,3);stats.calls++;stats.triangles++}
  gl.bindFramebuffer(gl.FRAMEBUFFER,fbo)
  gl.clear(gl.DEPTH_BUFFER_BIT)
  gl.disable(gl.DEPTH_TEST)
  use(skyProg);full()
  const draws=[],lights=[]
  a.pillars=[]
  if(amount>.005)for(const side of [-1,1])for(let i=0;i<5;i++){
   const rise=amount*smooth((a.split-i*.41)/2.08)
   if(rise<=.001)continue
   const x=side*(4.6+i*.018)*Math.min(1,w/h*.67)
   const z=-5.8+i*2.55,sz=(.82+.025*i)*Math.min(1,.26+.47*w/h)
   const y=-4.6*sz*(1-rise)
   const power=1+Math.max(0,-a.victory*side)*.15
   const model=mat(move(x,y,z),scale(sz,sz*power,sz))
   draws.push([columns[side>0?1:0],model,side])
   const top=y+sz*power*3.95+sin(time*1.5+i*1.3)*.069
   const depth=a.eye[2]-z
   a.pillars.push({slot:(side<0?0:5)+i,x:.5+.5*a.shift+a.focal*(x-a.eye[0])/(depth*a.aspect),
    y:a.h-a.focal*(top-a.eye[1])/depth,bottom:a.h+a.focal*a.eye[1]/depth,width:sz*.87*a.focal/(depth*a.aspect)})
   draws.push([gem,mat(move(x,top,z),ry(time*.7+i),scale(sz)),side])
   if(top>0)lights.push([x,top,z,sz*(s.phase>=4?3.9:3.5),side<0?[.19,.72,.54]:[.91,.21,.045]])
  }
  if(a.award>.012){
   const size=(1.12-.43*a.tall)*a.award,y=2.01+.25*a.tall+sin(time*1.2)*.074
   const obj=move(0,y,-1.)
   draws.push([regalia,mat(obj,ry(time*.53),scale(size)),a.victory>0?-1:1])
   draws.push([halo,mat(obj,rz(time*.075),scale(size)),a.victory>0?-1:1])
   lights.push([0,y,-1.55,4.8*size,[.81,.49,.13]])
  }
  if(draws.length){
   gl.enable(gl.DEPTH_TEST);use(solid)
   // Reflect all geometry across the lake, then draw the above-water view into
   // the same depth target. Geometry crossing the surface is clipped per pixel.
   for(const sign of [-1,1]){
    gl.uniform1f(solid.u.mirror,sign)
    for(const [mesh,matrix,side] of draws)mesh(matrix,side)
   }
  }
  use(sprites);gl.bindVertexArray(dust)
  gl.depthMask(false);gl.enable(gl.BLEND);gl.blendFuncSeparate(gl.ONE,gl.ONE,gl.ZERO,gl.ONE)
  for(const sign of [-1,1]){
   gl.uniform1f(sprites.u.mirror,sign)
   gl.uniform4f(sprites.u.beacon,0,0,0,0)
   gl.drawArrays(gl.POINTS,0,Math.floor(profiles[s.quality][1]*(1-a.tall*.56)));stats.calls++
   for(const [x,y,z,r,col] of lights){
    gl.uniform4f(sprites.u.beacon,x,y,z,r)
    gl.uniform3fv(sprites.u.glow,col)
    gl.drawArrays(gl.POINTS,0,1);stats.calls++
   }
  }
  gl.depthMask(true);gl.disable(gl.BLEND);gl.disable(gl.DEPTH_TEST)
  gl.bindFramebuffer(gl.FRAMEBUFFER,null)
  use(lakeProg)
  gl.uniform4fv(lakeProg.u.rings,rings)
  gl.uniform2f(lakeProg.u.pixel,1/w,1/h)
  full()
  return a
 }
 return {draw,stats,ripple,get horizon(){return cam?.h??.55}}
}
