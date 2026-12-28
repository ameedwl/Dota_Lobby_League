// Distant scenery is sampled in angular coordinates. The lower half is rendered
// from the sky above the waterline, so the eclipse, clouds and effects reflect live.
export const common=`
precision highp float;
uniform vec4 frame, weather, act, lens, view, wave;
uniform sampler2D noiseTex;
#define t frame.x
#define aspect frame.y
#define horizon frame.z
#define focal frame.w
#define victory weather.x
#define storm weather.y
#define light weather.z
#define fire weather.w
#define sun act.x
#define frost act.y
#define sparks act.z
#define pulse act.w
#define eye view.xyz
#define tau 6.28318530718
float n(vec2 uv){return texture(noiseTex,uv/256.).r;}
float sat(float v){return clamp(v,0.,1.);}
float sq(float v){return v*v;}
float halo(vec2 d,float a){return exp(-dot(d,d)*a);}
vec3 faction(float side){return side<0.?vec3(.34,1.,.84):vec3(1.,.23,.045);}
`
export const screen=`
out vec2 uv;
void main(){
 vec2 q=vec2(gl_VertexID==1?2.:0.,gl_VertexID==2?2.:0.);
 uv=vec2(q.x,1.-q.y);
 gl_Position=vec4(q*2.-1.,0,1);
}`
export const sky=common+`
in vec2 uv;
out vec4 color;
uniform sampler2D kingdoms;
float shafts(vec2 p){
 vec2 ray=p-vec2(.139,-.068);
 float slope=ray.x/max(.04,ray.y);
 float mask=smoothstep(.08,.24,slope)*(1.-smoothstep(.72,1.31,slope));
 float f=n(vec2(44.*slope+.23*t,12.))*.57+n(vec2(104.*slope-.38*t,7.))*.32+n(vec2(176.*slope+t*.5,8.))*.11;
 return mask*max(0.,f-.31)*smoothstep(-.04,.14,p.y)*(1.-smoothstep(.32,.74,p.y));
}
float bolt(vec2 p,float dir){
 float y=p.y;
 float k=floor(t*6.);
 float x=p.x-.5-dir*(.14+.13*y);
 x+=.062*(n(vec2(y*13.,k))-.5)+.022*(n(vec2(y*47.,k))-.5)+.007*(n(vec2(y*186.,k))-.5);
 return exp(-abs(x)*1600.)*(1.-smoothstep(.36,.53,y));
}
void main(){
 float reflected=max(uv.y-horizon,0.);
 float height=horizon-uv.y+reflected*2.+.123*smoothstep(0.,.24,reflected);
 float u=uv.x-.5;
 // Preserve the disk's aspect on phones while fitting both banks beyond it.
 float zoom=lens.x;
 float localScale=min(1.63,aspect*.5628/zoom);
 float w=abs(u)*2.;
 float phone=1.-smoothstep(.41,1.32,aspect);
 float edgeZoom=mix(clamp(.92/zoom,.76,.965),.58,phone);
 float x=u*edgeZoom+clamp(u,-.08,.08)*(localScale-edgeZoom)*(1.-smoothstep(.09,1.,w));
 if(phone>.0)x=mix(x,u*mix(localScale,edgeZoom,smoothstep(.115+.19*phone,.98,w)),phone);
 float skyY=.598-height/zoom;
 vec2 p=vec2(.5+x+lens.y*(.22+.22*w*w),skyY);
 vec2 d=(p-vec2(.4975,.159))*vec2(1.777,1.);
 float r=length(d);
 float angle=atan(d.y,d.x);
 float horizonFog=exp(-height*37.);
 vec3 c=texture(kingdoms,vec2(p.x,skyY<0.?min(-skyY*.35,.085):skyY)).rgb;
 c*=smoothstep(-.24,.0,skyY)*.95+.05;
 float l=dot(c,vec3(.28,.59,.13));
 // Moving light passing through layered haze
 float cloud=n(p*vec2(9.,13.)+vec2(.13*t,0.))*.66+n(p*vec2(22.,28.)-vec2(.25*t,.05*t))*.34;
 vec3 glow=mix(vec3(1.,.56,.19),vec3(.55,1.,.77),sat(victory));
 glow=mix(glow,vec3(1.,.15,.024),sat(-victory));
 float skyMask=(1.-smoothstep(.12,.215,abs(x)))*(1.-smoothstep(.37,.56,p.y));
 float ray=n(vec2(cos(angle),sin(angle))*36.+t*.115)+.35*n(vec2(angle*55.,t*.15));
 float ring=exp(-abs(r-.055)*144.);
 c*=1.+skyMask*(cloud-.5)*.32;
 c+=glow*(ring*(.15+.18*ray)+exp(-r*16.)*(.08+.22*ray)*smoothstep(.052,.063,r))*(1.+pulse);
 c+=glow*(sun+abs(victory)*.27)*(1.04*exp(-r*13.)+.21*ray*exp(-r*6.));
 c+=vec3(1.,.83,.48)*shafts(p)*(.42+light*.46+sun*.17);
 float left=1.-smoothstep(.36,.51,p.x);
 float right=smoothstep(.58,.77,p.x);
 float flicker=n(vec2(31.*p.x,t*7.4))*.4+.3*n(vec2(62.*p.x,t*12.));
 float hot=smoothstep(.47,.97,c.r)*smoothstep(.19,.54,c.r-c.b)*right;
 float flow=n(p*vec2(340.,38.)-vec2(.1,4.4)*t);
 float thin=n(p*vec2(680.,74.)-vec2(0.,8.7)*t);
 float falls=left*smoothstep(.34,.46,p.y)*smoothstep(.34,.72,l)*(1.-smoothstep(.12,.38,abs(c.r-c.b)));
 c+=vec3(.75,.92,1.)*falls*((thin+flow-1.)*.34+.12*light);
 c+=vec3(1.,.53,.09)*hot*(flicker+.57*flow+.35*thin-.62+fire*.87);
 c+=vec3(1.,.32,.045)*right*exp(-abs(p.y-.54)*6.)*(.02+.08*flicker+.23*fire);
 float mist=n(p*vec2(14.,55.)-vec2(.45*t,.29*t))*.63+n(p*vec2(52.,86.)-vec2(.63*t,.36*t))*.37;
 c=mix(c,vec3(.95,.77,.65),right*smoothstep(.37,.87,mist)*exp(-abs(p.y-.531)*16.)*(.44+.23*fire));
 c=mix(c,vec3(.85,.93,.87),(.25+.8*mist)*horizonFog*.32);
 c+=vec3(.48,.9,.8)*light*left*(.054+.14*horizonFog);
 if(storm>.001){
  float flash=pow(max(0.,sin(t*13.6)),8.)*storm;
  c+=vec3(.68,.8,1.)*(flash*skyMask*(.55+cloud*.7)+flash*1.8*(bolt(p,-1.)+bolt(p,1.)));
 }
 vec3 tone=victory>=0.?vec3(.68,1.,.78):vec3(1.,.34,.12);
 float strength=abs(victory);
 c=mix(c,vec3(dot(c,vec3(.25,.65,.1)))*tone*1.5,strength*.48);
 c+=tone*strength*(.01+.045*skyMask+.12*exp(-height*11.));
 c*=1.-.38*pulse*smoothstep(.09,.35,r);
 // In totality two illuminated orbits cross the cloud layer.
 if(pulse>.004){
  float radius=.071+.051*pulse;
  float track=abs(r-radius);
  float arc=angle+t*.32;
  float moon=pow(.5+.5*cos(arc*10.),76.);
  float star=pow(.5+.5*cos(arc*5.),68.);
  float bead=exp(-track*254.)*moon;
  float tick=pow(.5+.5*cos(arc*100.),6.)*exp(-abs(track-.006)*620.);
  float glint=exp(-track*97.)*star;
  float inner=exp(-abs(r-radius*.766)*1030.)*smoothstep(-.2,.5,cos(3.*angle-t*.83));
  c+=vec3(1.,.77,.39)*pulse*(.7*exp(-track*915.)+1.7*bead+.6*tick+.85*glint+.54*inner);
  c+=vec3(.4,.8,1.)*pulse*exp(-track*36.)*.13;
 }
 // Keep detail in the illuminated stone and canopy at dawn.
 c*=1.-max(0.,victory)*(.27*skyMask+.12);
 c=mix(c,vec3(.73)+.27*(1.-exp(-max(c-.73,vec3(0.))*3.7)),smoothstep(.72,.98,c));
 // Radial occultation and bright beads along the corona
 float eclipse=1.-smoothstep(.052,.057,r);
 float occult=1.-smoothstep(.052,.055,length(d+vec2(-.123*sun,.017*sun)));
 c=mix(c,vec3(.065,.056,.066)+.035*cloud,occult*eclipse);
 c+=glow*eclipse*(1.-occult)*min(1.,sun*7.)*1.66;
 c+=glow*ring*pow(max(.0,cos(angle-1.9*t)),38.)*.58;
 color=vec4(c,1.);
}`
