import {common} from './sky.js'
export const water=common+`
in vec2 uv;
out vec4 color;
uniform sampler2D reflection;
uniform vec4 rings[8];
uniform vec2 pixel;
vec3 scene(vec2 p){return texture(reflection,vec2(p.x,1.-p.y)).rgb;}
// Ray/plane hit on y=0, with two travelling capillary waves and older, broader swells.
vec2 slopes(vec2 q){
 vec2 v=vec2(.07,.28)*t;
 vec2 a=texture(noiseTex,(q*vec2(2.1,4.1)+v*3.2)/256.).rg-.5;
 vec2 b=texture(noiseTex,(q*vec2(6.,16.)-v*5.3+2.*a)/256.).rg-.5;
 vec2 c=texture(noiseTex,(q*vec2(20.,57.)+vec2(.53,t*3.3)+b*1.1)/256.).rg-.5;
 return a*.6+b*.8+c*.72;
}
void main(){
 vec3 c;
 float h=uv.y-horizon;
 float x=(uv.x-.5)*aspect;
 if(h>0.&&texture(reflection,vec2(uv.x,1.-uv.y)).a>.5){
  float z=eye.y*focal/max(h,.002);
  vec2 q=vec2(eye.x+(x-.5*view.w*aspect)*z/focal,eye.z-z);
  float near=smoothstep(0.,.18,h);
  vec2 slope=slopes(q);
  float crest=0.;
  for(int i=0;i<8;i++){
   vec4 s=rings[i];
   float age=t-s.z;
   if(age<0.||age>4.1||s.w<=0.)continue;
   vec2 delta=q-s.xy;
   float dist=length(delta);
   float phase=dist-age*(1.65+s.w*.6);
   float f=exp(-sq(phase/(.24+.28*age)))*smoothstep(.0,.14,age)*exp(-age*.79)*s.w;
   slope+=delta/max(.01,dist)*f*sin(phase*18.)*5.;
   crest+=f*max(0.,cos(phase*18.));
  }
  // The tenth seat and victory send a wave outward from the dais.
  if(wave.y>0.){
   float dist=length(q-vec2(0.,-1.));
   float front=(dist-wave.x);
   float band=exp(-sq(front/1.16))*wave.y;
   slope+=normalize(q+vec2(.001,1.))*sin(front*10.)*3.3*band;
   crest+=band*(.55+.45*cos(front*10.));
  }
  float wind=1.+.9*storm+.65*fire+.5*pulse;
  vec2 offset=vec2(.0038/aspect,.012)*slope*wind*near;
  vec2 p=uv+offset;
  p.y=max(horizon+.0003,p.y);
  vec2 blur=vec2(pixel.x*.5,pixel.y+near*.0018);
  vec3 m=scene(p);
  if(lens.w>.4)m=m*.66+.17*scene(p+blur)+.17*scene(p-blur);
  float lum=max(m.r,max(m.g,m.b));
  float fresnel=pow(1.-h/sqrt(h*h+focal*focal+x*x),3.);
  vec3 tint=mix(vec3(.022,.115,.118),vec3(.1,.045,.046),smoothstep(.3,.71,uv.x));
  c=m*(.64+.24*fresnel+.19*smoothstep(.68,1.,lum))+tint*(.44+.64*h);
  float sheen=pow(max(0.,slope.y+.39),3.)*smoothstep(.52,.96,lum)*near;
  c+=m*sheen*.48;
  float line=exp(-abs(x+offset.x*aspect*2.)/(.022+h*.23));
  c+=vec3(1.,.57,.2)*line*near*(.075+.19*abs(slope.y))*(1.+sun);
  vec3 glow=mix(vec3(1.,.86,.53),faction(-victory),abs(victory));
  c+=glow*crest*(.47+wave.y*.65)*near;
  // Warm fissures below the water when the Dire is ascendant
  float heat=max(fire*.7,max(0.,-victory));
  if(heat>.01){
   vec2 v=q*.41;
   float cracks=abs(.5-n(v*2.4+n(v*7.)*.54+n(v*23.)*.15));
   float fissure=exp(-cracks*72.)*.85+exp(-cracks*13.)*.4;
   c+=vec3(1.,.23,.022)*fissure*heat*near*(.43+.57*n(v+t*.14));
  }
  c+=vec3(.23,.89,.68)*max(light*.5,victory)*near*pow(n(q*2.+t*.32),6.)*.67;
  float fog=exp(-h*29.)*n(vec2(x*12.+.39*t,h*87.));
  c=mix(c,vec3(.81,.8,.72),fog*.31);
 }else c=scene(uv);
 float vignette=dot(uv-.5,uv-.5);
 c*=1.-vignette*.49;
 color=vec4(c,1.);
}`
