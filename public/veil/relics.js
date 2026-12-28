import {Mesh,pigment} from './mesh.js'
import {sin,cos,tau} from './math.js'
import {common} from './sky.js'
const gold=pigment('b07a39',1),edge=pigment('e9bd75',1),black=pigment('302932'),rock=pigment('554b41'),rune=pigment('ffe39c',2),marble=pigment('b2a285')
export function pillar(side){
 const m=new Mesh(),stone=side<0?marble:black
 const band=(y,r,h,R,c)=>m.drum([0,y,0],r,R,h,c,8,Math.PI/8)
 for(const [y,r,h,R,c] of [
 [-.24,.59,.43,.59,black],[.19,.6,.052,.6,gold],[.24,.59,.26,.45,stone],
 [.5,.47,.092,.47,edge],[.59,.46,.14,.38,rock],[.73,.38,1.98,.285,stone],
 [.76,.388,.049,.388,gold],[2.61,.313,.054,.313,gold],[2.7,.31,.17,.427,rock],
 [2.86,.433,.063,.433,gold],[2.93,.446,.1,.446,stone],[3.03,.45,.038,.45,edge],[3.07,.41,.19,.26,black],[3.26,.29,.05,.29,gold]
 ])band(y,r,h,R,c)
 for(let i=0;i<8;i++){
  const a=i*tau/8+Math.PI/8
  const line=(r,h,w)=>[r*cos(a),h,r*sin(a),w]
  m.tube([line(.41,.65,.023),line(.36,1.33,.018),line(.29,2.64,.012)],gold,5,4)
  m.tube([line(.385,3.1,.053),line(.425,3.38,.041),line(.4,3.65,0)],gold,5,4)
 }
 // A fluted inset and a gold diamond down each face
 for(let i=0;i<4;i++){
  const theta=i*tau/4,pt=(u,y,d=0)=>[u*cos(theta)+d*sin(theta),y,d*cos(theta)-u*sin(theta)]
  m.quad(pt(-.104,.9,.35),pt(.104,.9,.35),pt(.08,2.57,.278),pt(-.08,2.57,.278),black)
  const v=[pt(0,1,.36),pt(.102,1.9,.325),pt(0,2.5,.3),pt(-.102,1.9,.325)]
  for(let k=0;k<4;k++)m.tube([[...v[k],.012],[...v[(k+1)%4],.012]],gold,5,1)
  m.tube([[...pt(0,1.45,.346),0],[...pt(0,1.91,.331),.036],[...pt(0,2.28,.32),0]],rune,5,4)
 }
 return m
}
export function jewel(){
 const m=new Mesh()
 m.drum([0,-.32,0],0,.17,.33,rune,5)
 m.drum([0,.01,0],.17,0,.26,rune,5)
 m.ring([0,0,0],.39,.016,gold,40,true)
 m.ring([0,0,0],.43,.006,edge,40,true)
 for(let i=0;i<4;i++){
  let a=i*tau/4
  m.oval([.41*cos(a),.41*sin(a),0],[.071,.043,.043],edge,a,8)
 }
 return m
}
export function crown(){
 const m=new Mesh()
 for(let j=0;j<6;j++){
  m.ring([0,-.24+j*.044,0],.64+.032*cos(j*1.3),.034,j%2?edge:gold,64)
 }
 for(let i=0;i<12;i++){
  const a=i*tau/12,h=i%2?.38:.68
  const pt=(d,y,r)=>[r*cos(a+d),y,r*sin(a+d)]
  const p=pt(-.265,-.1,.65),q=pt(.265,-.1,.65),v=pt(0,h,.87),f=pt(0,.09,.78)
  m.tri(p,q,f,gold);m.tri(p,v,f,edge);m.tri(f,v,q,gold)
  m.tube([[...p,.036],[...v,.01],[...q,.036]],gold,7,2)
  m.oval(v,[.037,.069,.037],edge,0,8)
  m.oval(pt(0,.08,.776),[.063,.12,.063],rune,0,10)
 }
 return m
}
export function dial(){
 const m=new Mesh()
 for(let r of [1.16,1.19,1.32,1.36])m.ring([0,0,0],r,.008,gold,100,true)
 for(let i=0;i<80;i++){
  const a=i*tau/80,L=i%10===0?1.64:i%5===0?1.44:1.29
  m.tube([[1.2*cos(a),1.2*sin(a),0,.012],[L*cos(a),L*sin(a),0,.002]],i%5?gold:edge,4,1)
  if(i%10===0)m.oval([1.32*cos(a),1.32*sin(a),0],[.08,.046,.046],rune,a,7)
 }
 return m
}
export const solidVertex=common+`
layout(location=0) in vec3 pos;
layout(location=1) in vec3 normal;
layout(location=2) in vec4 material;
uniform mat4 model;
uniform float mirror;
out vec3 world,N,P;
out vec4 base;
void main(){
 vec3 p=(model*vec4(pos,1.)).xyz;
 world=p;P=pos;N=normalize(mat3(model)*normal);base=material;
 p.y*=mirror;
 vec3 d=p-eye;
 float z=-d.z;
 gl_Position=vec4(2.*focal*d.x/aspect+view.w*z,2.*focal*d.y+(1.-2.*horizon)*z,z*1.002-.2,z);
}`
export const solidPixel=common+`
in vec3 world,N,P;
in vec4 base;
out vec4 color;
uniform float side, mirror;
void main(){
 if(world.y<0.||((1.-gl_FragCoord.y/lens.z)-horizon)*mirror>.0001&&mirror<0.)discard;
 vec3 V=normalize(eye-world);
 vec3 normal=dot(N,V)<0.?-N:N;
 vec2 uv=vec2(P.x+.83*P.z,P.y+.58*P.z);
 float grain=.46*n(uv*8.)+.36*n(uv*38.)+.18*n(uv*192.);
 float gold=1.-step(.1,abs(base.a-1.));
 normal=normalize(normal+.15*(vec3(n(uv*17.),grain,n(uv*42.))-.5));
 vec3 L=normalize(vec3(-.6,.85,.4));
 float key=max(0.,dot(normal,L));
 float rim=pow(1.-abs(dot(normal,V)),3.);
 float spec=pow(max(0.,dot(reflect(-L,normal),V)),21.);
 vec3 R=reflect(-V,normal);
 float gloss=pow(max(0.,1.-abs(R.y-.17)),13.);
 float sunlit=max(0.,dot(normal,normalize(vec3(-side,.6,-.3))));
 vec3 col=base.rgb*(.30+.66*key+.32*sunlit)*(.41+grain*.97);
 col+=vec3(1.,.76,.43)*(rim*.24+spec*.48+gold*(.58*gloss+.11*sunlit));
 col+=faction(side)*(.11*rim+.22*exp(-abs(P.y-3.68)*3.));
 if(base.a>1.5){
   float facet=.24+.67*abs(normal.x)+.7*key;
   col=faction(side)*facet+vec3(.97,.8,.53)*(.14+spec+.4*rim);
 }
 col*=.74+.26*smoothstep(.0,.5,world.y);
 col=mix(col,vec3(.46,.4,.35),smoothstep(7.,24.,distance(eye,world))*.37);
 color=vec4(col,mirror<0.?1.:0.);
}`
