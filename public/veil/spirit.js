import {common} from './sky.js'
// In-world dust, sparks and falling leaves. Point diameters vary with camera distance.
export const spriteV=common+`
layout(location=0) in vec4 seed;
uniform float mirror;
uniform vec4 beacon;
uniform vec3 glow;
out vec3 C;
out float spin,leaf;
void main(){
 float k=seed.x,side=k<.5?-1.:1.;
 float y=seed.y;
 vec3 p;
 if(beacon.w!=0.){
  p=beacon.xyz;
  C=glow;
  spin=leaf=0.;
 }else{
  float lift=side<0.?frost:sparks;
  float speed=.027+.066*seed.z;
  float a=fract(y+t*speed*(side<0.?-.7:1.));
  float z=mix(-8.,8.,seed.w);
  float x=side*(.14+.44*fract(k*45.))*(12.-z)*aspect;
  p=vec3(x+sin(6.*a+6.*seed.x+t*.37)*.54, .06+a*6.1, z);
  p.x*=1.-.21*lift;
  C=mix(vec3(1.,.8,.39),vec3(1.,.22,.018),step(0.,side));
  C*=(.37+seed.y*.65+.56*lift)*sin(a*3.14159)*(.65+.32*sin(k*133.+t*3.));
  spin=k*50.+t*1.42;
  leaf=float(side<0.&&seed.z>.79);
 }
 p.y*=mirror;
 float z=eye.z-p.z;
 gl_Position=vec4(2.*focal*(p.x-eye.x)/aspect+view.w*z,2.*focal*(p.y-eye.y)+(1.-2.*horizon)*z,z*1.002-.2,z);
 gl_PointSize=clamp((beacon.w>0.?beacon.w:(.024+.08*seed.z*seed.z+.11*leaf))*focal*lens.z/max(z,.2),1.,290.);
 if(mirror<0.)C*=.72;
}`
export const spriteF=common+`
in vec3 C;
in float spin,leaf;
out vec4 color;
void main(){
 vec2 p=gl_PointCoord*2.-1.;
 float d=dot(p,p);
 float intensity=(exp(-5.*d)*.31+exp(-38.*d)*.68+exp(-239.*d))*(1.-smoothstep(.6,1.,d));
 if(leaf>.5){
  vec2 q=mat2(cos(spin),-sin(spin),sin(spin),cos(spin))*p;
  q.x*=3.+1.5*cos(spin*1.75);
  intensity=.72*(1.-smoothstep(.44,.57,abs(q.x)+sq(q.y)));
 }
 color=vec4(C*intensity,1.);
}`
