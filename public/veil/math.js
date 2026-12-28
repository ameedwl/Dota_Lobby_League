export const {sin,cos,PI,hypot,abs,max,min,sqrt}=Math, tau=PI*2
export const add=(a,b)=>a.map((v,i)=>v+b[i]),sub=(a,b)=>a.map((v,i)=>v-b[i]),mul=(a,n)=>a.map(v=>v*n)
export const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0)
export const cross=([x,y,z],[a,b,c])=>[y*c-z*b,z*a-x*c,x*b-y*a]
export const unit=a=>mul(a,1/(hypot(...a)||1))
export const clamp=(x,l=0,h=1)=>min(h,max(l,x)),mix=(x,y,t)=>x+(y-x)*t
export const smooth=t=>clamp(t)**2*(3-2*clamp(t))
export const lerp=(a,b,t)=>a.map((x,i)=>mix(x,b[i],t))
// Column-major transforms, including mirrored local coordinates for the right bank.
export function product(a,b){
 const out=[]
 for(let i=0;i<16;i++){
  const j=i&12,k=i&3
  out.push(a[k]*b[j]+a[k+4]*b[j+1]+a[k+8]*b[j+2]+a[k+12]*b[j+3])
 }
 return out
}
export const mat=(...m)=>m.reduce(product)
export const move=(x=0,y=0,z=0)=>[1,0,0,0,0,1,0,0,0,0,1,0,x,y,z,1]
export const scale=(x,y=x,z=x)=>[x,0,0,0,0,y,0,0,0,0,z,0,0,0,0,1]
export const rz=t=>[cos(t),sin(t),0,0,-sin(t),cos(t),0,0,0,0,1,0,0,0,0,1]
export const ry=t=>[cos(t),0,-sin(t),0,0,1,0,0,sin(t),0,cos(t),0,0,0,0,1]
export const rx=t=>[1,0,0,0,0,cos(t),sin(t),0,0,-sin(t),cos(t),0,0,0,0,1]
export const pivot=([x,y,z],r)=>mat(move(x,y,z),r,move(-x,-y,-z))
export function camera(pos,aim,fov,aspect){
 const z=unit(sub(pos,aim)),x=unit(cross([0,1,0],z)),y=cross(z,x)
 const view=[x[0],y[0],z[0],0,x[1],y[1],z[1],0,x[2],y[2],z[2],0,-dot(x,pos),-dot(y,pos),-dot(z,pos),1]
 const f=1/Math.tan(fov*PI/360)
 return mat([f/aspect,0,0,0,0,f,0,0,0,0,-1.002,-1,0,0,-.2,0],view)
}
export function spline(points,t){
 const u=clamp(t)*(points.length-1),j=Math.floor(u),k=u-j
 const [a,b,c,d]=[-1,0,1,2].map(i=>points[clamp(j+i,0,points.length-1)])
 return b.map((v,i)=>v+.5*k*((c[i]-a[i])+k*((2*a[i]-5*v+4*c[i]-d[i])+k*(3*(v-c[i])+d[i]-a[i]))))
}
export function random(seed=42){return ()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296)}
