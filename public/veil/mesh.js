import {add,sub,mul,cross,unit,dot,cos,sin,PI,tau,spline} from './math.js'
// Vertex format: position, normal, pigment, surface type, two parametric coordinates.
export const pigment=(hex,type=0)=>[...hex.match(/../g).map(x=>parseInt(x,16)/255),type]
export class Mesh{
 v=[]; i=[]
 vertex(p,n,c,u=0,v=0){this.v.push(...p,...n,...c,u,v)}
 tri(a,b,c,color){
  const n=unit(cross(sub(b,a),sub(c,a))),j=this.v.length/12
  for(const p of [a,b,c])this.vertex(p,n,color)
  this.i.push(j,j+1,j+2)
 }
 quad(a,b,c,d,color){this.tri(a,b,c,color);this.tri(a,c,d,color)}
 grid(w,h,sample,color,wrap=false){
  const base=this.v.length/12,rows=[]
  for(let y=0;y<=h;y++){
   const row=[]
   for(let x=0;x<=w;x++)row.push(sample(x/w,y/h,x,y))
   rows.push(row)
  }
  for(let y=0;y<=h;y++)for(let x=0;x<=w;x++){
   const row=rows[y],p=row[x]
   const dx=sub(row[x+1]??row[wrap?1:x],row[x-1]??row[wrap?w-1:0])
   const dy=sub(rows[Math.min(h,y+1)][x],rows[Math.max(0,y-1)][x])
   const n=unit(cross(dx,dy)),k=base+y*(w+1)+x
   this.vertex(p,n,color,x/w,y/h)
   if(y<h&&x<w)this.i.push(k,k+1,k+w+1,k+w+1,k+1,k+w+2)
  }
 }
 oval([x,y,z],[a,b,c],col,roll=0,n=14){
  this.grid(n,Math.ceil(n*.62),(u,v)=>{
   const t=(v-.5)*3.139,r=cos(t),xx=a*cos(tau*u)*r,yy=b*sin(t)
   return [x+xx*cos(roll)-yy*sin(roll),y+xx*sin(roll)+yy*cos(roll),z+c*sin(tau*u)*r]
  },col,true)
 }
 // Sweep an elliptical cross-section along a cubic spine via parallel transport.
 tube(points,col,n=10,steps=(points.length-1)*3,ref=[0,0,1],rib=0){
  let bin=ref
  const rows=[]
  for(let i=0;i<=steps;i++){
   const t=i/steps,p=spline(points,t),dir=unit(sub(spline(points,t+.001),spline(points,t-.001)).slice(0,3))
   if(Math.abs(dot(bin,dir))>.999)bin=Math.abs(dir[1])<.9?[0,1,0]:[1,0,0]
   const normal=unit(cross(bin,dir))
   bin=unit(cross(dir,normal))
   const f=1+rib*sin(t*95)
   rows.push([p.slice(0,3),mul(normal,Math.max(.002,p[3])*f),mul(bin,Math.max(.002,p[4]??p[3])*f)])
  }
  this.grid(n,steps,(u,v,x,j)=>{
   const [p,a,b]=rows[j]
   return add(p,add(mul(a,cos(tau*u)),mul(b,sin(tau*u))))
  },col,true)
 }
 ring([x,y,z],r,h,col,n=64,vertical=false,start=0,end=tau){
  this.grid(n,6,(u,v)=>{
    const a=start+(end-start)*u,b=tau*v,d=r+h*cos(b)
    return vertical?[x+d*cos(a),y+d*sin(a),z+h*sin(b)]:[x+d*cos(a),y+h*sin(b),z+d*sin(a)]
  },col,end-start===tau)
 }
 drum([x,y,z],r,R,h,col,n=12,offset=0){
  const p=(i,a,b)=>[x+cos(tau*i/n+offset)*a,y+b,z+sin(tau*i/n+offset)*a]
  for(let i=0;i<n;i++){
   this.quad(p(i,r,0),p(i,R,h),p(i+1,R,h),p(i+1,r,0),col)
   this.tri(p(i,R,h),[x,y+h,z],p(i+1,R,h),col)
  }
 }
}
