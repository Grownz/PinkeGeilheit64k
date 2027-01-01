// Scene pass: SDF sphere tracing + PBR. Output rgb = linear HDR radiance, a = hit distance.
out vec4 O;
const int S=SC; // one program per scene: the compiler strips every other scene
float trap;     // orbit trap / per-object id written by map()
float gJit,gT,gPix=1.; // gPix: shrinks tolerances while zoomed
vec3 gCam;  // per-pixel jitter; distance of the point being shaded
vec3 gRd;
bool mirror;    // shading a reflection: the race skips what it can
vec3 gDir;float leave(vec2 q,float h){vec2 d=gDir.xz,t=(h-q*sign(d))/max(abs(d),1e-4);return min(t.x,t.y);}
float lim;      // max step before leaving a repetition cell (never used as a distance)
vec3 bulbC;

struct Mat{vec3 alb,emi;float metal,rough,sss,film;};

// ---- per-scene environment (also the IBL source) ------------------------------
const vec3 SUN[10]=vec3[](vec3(.6,.6,.5),vec3(-.35,.55,.75),vec3(.3,.22,.93),vec3(0,1,0),vec3(.89,.39,.22),vec3(.4,.7,-.5),vec3(.25,.93,.27),vec3(.75,.35,-.4),vec3(.82,.52,.22),vec3(.3,.65,.7));
const vec3 SUNC[10]=vec3[](vec3(3.2,2.6,2.2),vec3(1.4,2.2,3.2),vec3(3.5,1.5,.7),vec3(0),vec3(5,3.6,2.2),vec3(1.2,1.4,2.2),vec3(1.1,2.4,2.6),vec3(3.6,3.1,2.6),vec3(5.5,4.6,3.6),vec3(2.4,1.7,2.2));
const vec3 ZEN[10]=vec3[](vec3(.004,.006,.02),vec3(.008,.02,.06),vec3(.02,.04,.12),vec3(.002,.004,.012),vec3(.05,.045,.06),vec3(.004,.003,.015),vec3(.03,.22,.33),vec3(.001,.001,.004),vec3(.03,.03,.055),vec3(0));
const vec3 HOR[10]=vec3[](vec3(.07,.03,.1),vec3(.03,.13,.17),vec3(.55,.16,.12),vec3(.03,.016,.024),vec3(.16,.11,.08),vec3(.09,.02,.11),vec3(.004,.06,.11),vec3(.004,.004,.012),vec3(.09,.07,.075),vec3(.004,0,.003));

// ---- scene 7 backdrop: ringed gas giant, fully analytic (also its own IBL) ---------
const vec3 PC=vec3(-48,-38,135),RN=vec3(.146,.959,-.243);
const float PR=52.;
float ringDens(float r){
 r/=PR;
 return smoothstep(1.3,1.4,r)*smoothstep(2.3,2.1,r)*(.25+.75*vn(vec2(r*23.,.5)))*smoothstep(.02,.05,abs(r-1.78));
}
float sphere(vec3 o,vec3 d,float r){float b=dot(o,d),h=b*b-dot(o,o)+r*r;return h<0.?-1.:-b-sqrt(h);}
vec3 planet(vec3 ro,vec3 d,vec3 c){
 vec3 L=normalize(SUN[7]),o=ro-PC;
 float tp=sphere(o,d,PR);
 float b=dot(o,d),miss=length(o-d*b)-PR;              // closest approach: atmosphere halo
 if(tp>0.){
  vec3 n=normalize(o+d*tp);
  float lat=dot(n,RN),w=vn(n.xz*6.+T*.02)*.6+vn(n.xy*17.)*.4;
  float band=vn(vec2(lat*11.+w*1.6,.3))*.65+vn(vec2(lat*37.+w*3.,2.))*.35;
  vec3 a=mix(vec3(.16,.09,.07),vec3(.75,.55,.36),band);
  a=mix(a,vec3(.25,.42,.55),smoothstep(.55,.9,abs(lat)));
  float tr=-dot(o+d*tp,RN)/dot(L,RN);                 // ring shadow on the cloud tops
  float sh=tr>0.?1.-.85*ringDens(length(o+d*tp+L*tr)):1.;
  float day=smoothstep(-.15,.5,dot(n,L)),rim=pow(1.-sat(dot(n,-d)),3.);
  c=a*day*sh*1.8+vec3(.25,.5,1.)*rim*(day*1.4+.02);
 }else if(b<0.)c+=vec3(.25,.5,1.)*exp(-max(miss,0.)*.55)*sat(dot(normalize(o-d*b),L)+.35)*.8;
 float tr=-dot(o,RN)/dot(d,RN);
 if(tr>0.&&(tp<0.||tr<tp)){
  vec3 q=o+d*tr;float r=length(q),a=ringDens(r);
  float lit=sphere(q,L,PR)>0.?.06:1.;                 // planet shadow on the ring
  c=mix(c,mix(vec3(.5,.4,.3),vec3(.8,.75,.7),vn(vec2(r*.9,3.)))*lit*1.3,a*.9);
 }
 return c;
}

// ---- Gargantua: null geodesics around a Schwarzschild black hole (units of r_s) -----
// Binet's equation u''+u = 3/2 u^2 in vector form: a = -3/2 h^2 x / r^5, h = |x cross v|.
// Shadow edge at impact parameter 3*sqrt(3)/2; disk from the last stable orbit (3 r_s).
// As in Interstellar: a thin disk near 4500 K, without Doppler or gravitational colour shift.
const vec3 BH=normalize(vec3(.1,.23,.97));
vec4 gargantua(inout vec3 d){ // returns disk light and the transmittance; bends d
 float co=dot(d,BH);
 if(co<.78){ // weak field: deflection 2 r_s / b
  float b=30.*sqrt(max(1.-co*co,.05));
  if(co>0.)d=normalize(d+normalize(BH-d*co)*2./b);
  return vec4(0,0,0,1);
 }
 vec3 up=normalize(vec3(.2,1,0)-BH*dot(vec3(.2,1,0),BH)),n=normalize(up-BH*.13);
 vec3 e1=normalize(cross(n,BH)),e2=cross(n,e1);
 vec3 x=-BH*30.,v=d,acc=vec3(0);
 vec3 hv=cross(x,v);float h2=dot(hv,hv),tr=1.,side=dot(x,n),near=99.;
 for(int i=0;i<130;i++){
  float r2=dot(x,x),r=sqrt(r2);
  near=min(near,r);
  if(r<1.){tr=0.;break;}
  if(r>31.&&dot(x,v)>0.)break;
  float dt=clamp(.095*r,.06,3.);
  v-=1.5*h2*x/(r2*r2*r)*dt;
  x+=v*dt;
  float s=dot(x,n);
  if(s*side<0.){ // crossed the disk plane
   vec3 q=x-v*dt*s/(s-side);float rr=length(q);
   if(rr>2.6&&rr<12.5){
    float a=atan(dot(q,e2),dot(q,e1))-T*3.5/(rr*sqrt(rr));
    float tex=vn(vec2(rr*4.2,a*2.))*.55+vn(vec2(rr*11.,a*5.+3.))*.3+vn(vec2(rr*1.7,a*9.))*.15;
    float al=smoothstep(2.6,3.3,rr)*smoothstep(12.5,6.5,rr)*sat(tex*1.7-.25);
    vec3 col=mix(vec3(1,.46,.16),vec3(1,.82,.62),smoothstep(7.5,3.,rr))*7./(1.+(rr-2.6)*.42);
    acc+=tr*col*al;tr*=1.-.88*al;
   }
  }
  side=s;
 }
 acc+=vec3(1,.6,.3)*exp(-abs(near-1.55)*5.)*.5*tr;          // photon ring
 d=normalize(v);
 return vec4(acc,tr);
}

vec3 env(vec3 d,float r){
 if(S==9){
  float a=atan(d.x,d.z);
  vec3 c=vec3(2.6,2.3,2.5)*smoothstep(.22+r,.02,abs(d.y-.62))*smoothstep(-.3,.8,sin(a*3.+1.));
  c+=vec3(2.4,.5,1.5)*smoothstep(.2+r,0.,abs(a-1.35))*smoothstep(-.2,.1,d.y)*smoothstep(.9,.4,d.y);
  c+=vec3(.45,.3,2.2)*smoothstep(.2+r,0.,abs(a+1.5))*smoothstep(-.2,.1,d.y)*smoothstep(.9,.4,d.y);
  c+=vec3(1.1,.7,.95)*smoothstep(.55,1.,d.z)*smoothstep(.55,.05,d.y)*smoothstep(-.3,.05,d.y);
  float up=sat(d.y);
  c+=vec3(.55,.035,.26)*smoothstep(0.,.35,up)*smoothstep(1.,.3,up)*.55;
  c+=vec3(1.6,.35,.95)*smoothstep(.035+r*.3,0.,abs(fract(d.x*2.2+d.z*.7)-.5)*.35)*smoothstep(.08,.3,up)*smoothstep(.75,.4,up);
  float solid=smoothstep(12.,21.,T-SEC*9.);
  c+=vec3(3.4,1.9,2.8)*smoothstep(.09+r,.0,abs(fract(d.x*1.6+d.y*.5-T*.09)-.5)-.035)*smoothstep(.25,.75,d.z)*solid;
  return c+vec3(.012,0,.008);
 }
 vec3 L=normalize(SUN[S]);
 vec3 c=mix(HOR[S],ZEN[S],pow(sat(abs(d.y)),.45+r));
 if(d.y<0.&&S!=7)c*=mix(1.,.3,sat(-d.y*3.));
 float k=max(dot(d,L),0.);
 c+=SUNC[S]*(pow(k,mix(900.,3.,sqrt(r)))*mix(2.,.08,r)+pow(k,6.)*.05);
 if(S==7&&r<.9){c+=vec3(2,1.1,.5)*pow(max(dot(d,BH),0.),60.);c=planet(vec3(0),d,c);}
 if(S==0){ // nebula: magenta and blue cloud banks with dark lanes
  vec3 g=d*2.3;
  float v=vn(g.xy*1.7+g.z)*.5+vn(g.yz*3.7-g.x)*.3+vn(g.zx*9.+g.y*4.)*.2;
  c+=mix(vec3(.55,.05,.3),vec3(.04,.22,.6),vn(g.xz*1.4+4.))*pow(sat(v*2.2-.9),2.)*(.5+.5*vn(g.yx*17.+g.z*9.));
 }
 if(S==0||S==5||S==7){
  // softbox strips: what makes metals read as metal
  if(r>0.&&S!=7)c+=vec3(.5,.2,.9)*smoothstep(.75-r,.95,sin(d.x*4.+1.)*sin(d.y*3.))*.35; // reflections only
  if(r<.2){vec3 g=d*220.;float h=h31(floor(g));c+=step(.996,h)*smoothstep(.5,.1,length(fract(g)-.5))*3.;}
 }
 return c;
}

const int NAMES[30]=int[](15,12,4,11,2,20,4,6,13,2,0,4,11,16,6,5,16,11,2,19,20,13,8,4,6,0,1,2,3,4); // Ocean, Melon, Pearl, Grand, Motel, Pinke
// ---- SDF primitives -------------------------------------------------------------
float box(vec3 p,vec3 b){vec3 q=abs(p)-b;return length(max(q,0.))+min(max(q.x,max(q.y,q.z)),0.);}
float smin(float a,float b,float k){float h=sat(.5+.5*(b-a)/k);return mix(b,a,h)-k*h*(1.-h);}
void U(inout vec2 r,float d,float id){if(d<r.x)r=vec2(d,id);}

// ---- scene 0: Mandelbulb --------------------------------------------------------
vec2 bulb(vec3 p){
 float l=length(p);if(l>1.5)return vec2(l-1.25,1);
 vec3 z=p;float dr=1.,r=0.,n=8.+1.5*sin(T*.13)*smoothstep(4.,20.,T);
 trap=9.;bulbC=vec3(9);
 for(int i=0;i<8;i++){
  r=length(z);if(r>2.)break;
  float th=acos(clamp(z.z/r,-1.,1.))*n+T*.08,ph=atan(z.y,z.x)*n;
  float rn=pow(r,n-1.);dr=rn*n*dr+1.;
  z=rn*r*vec3(sin(th)*cos(ph),sin(ph)*sin(th),cos(th))+p;
  bulbC=min(bulbC,abs(z));trap=min(trap,dot(z,z));
 }
 return vec2(.5*log(r)*r/dr,1);
}

// ---- scene 1: bioluminescent grove -----------------------------------------------
float ground(vec2 x){return vn(x*.23)*1.5+vn(x*.9)*.22-.75;}
vec2 grove(vec3 p){
 float g=ground(p.xz);
 vec2 res=vec2((p.y-g)*.65,2);
 U(res,p.y,3); // still water fills everything below y=0
 for(int k=0;k<2;k++){ // two mushroom lattices: giants and small ones
  float cs=k==0?5.:1.7,sc=k==0?1.:.24;
  vec2 c=floor(p.xz/cs),mid=(c+.5)*cs;
  float h=h21(c+float(k)*17.),h2=h21(c.yx+3.1+float(k));
  if(k==1&&h<.45){continue;}
  lim=min(lim,leave(p.xz-mid,cs*.5)+.05*sc+.01); // never overstep into a neighbour cell
  vec2 q=p.xz-mid-(vec2(h2,fract(h*7.))-.5)*cs*.3;
  float H=(1.3+2.9*h)*sc,Rc=(.55+.75*h2)*sc,base=g*(k==0?.4:1.);
  if((length(q)-Rc-.4*sc)*.55>res.x)continue;
  float y=p.y-base,a=sat(y/H);
  q+=vec2(cos(h*40.),sin(h*40.))*sin(a*2.6+T*.5*(h-.5))*.3*sc;
  float stem=length(vec3(q.x,y-clamp(y,0.,H),q.y))-(.17-.08*a+.1*pow(1.-a,6.))*sc;
  vec3 cq=vec3(q.x,y-H,q.y);
  float rad=length(cq.xz);
  float rr=min(rad,Rc*1.2);cq.y+=rr*rr/Rc*.35; // droop, bounded to keep the SDF honest
  float e=(length(cq/vec3(1,.55,1))-Rc)*.55;
  float gill=.035*sc*abs(sin(atan(q.y,q.x)*26.));
  e=max(e,-cq.y-.08*sc+gill);     // flat underside with gills
  if(min(e,stem)<res.x)trap=h;
  U(res,smin(stem,e,.1*sc),cq.y>.0?4.:5.);
 }
 if(p.y-g<.42&&length(p.xz-gCam.xz)<16.){
  vec2 c=floor(p.xz/.5),mid=c*.5+.25;
  float h=h21(c+71.),h2=fract(h*13.7);
  if(g>.05&&h>.18){
   vec2 q=p.xz-mid-(vec2(h2,fract(h*29.))-.5)*.24;
   float H=.08+.2*h2*h2+.04*h,Rc=.042+.055*fract(h*7.3),y=p.y-g;
   float d=length(vec3(q.x,y-clamp(y,0.,H),q.y))-Rc*.22;
   d=min(d*.8,max((length(vec3(q.x,(y-H)*1.6,q.y))-Rc)*.6,H-Rc*.12-y));
   if(d<res.x){res=vec2(d,27);trap=h;}
  }
  lim=min(lim,leave(p.xz-mid,.25)+.02);
 }else lim=min(lim,max(p.y-g-.36,.3));
 return res;
}

// ---- traffic: The Fifth Element's stacked air lanes, yellow cabs and police cruisers --
vec3 carQ;float carK;
// q: x across, y up, z forward; nose towards +z; about 0.9 units long
float carL; // how far this car's light trail may reach inside its lane cell
void car(vec3 q,float h,inout vec2 res){
 float kind=floor(fract(h*7.13)*5.);
 vec3 b=q;b.x*=1.+.55*smoothstep(.05,.45,q.z);                 // tapered nose
 b.y-=-.02*smoothstep(.1,.45,q.z);
 float d=box(b,vec3(.14,.035,.37))-.065;
 d=min(d,(length((q-vec3(0,.09,-.06))/vec3(.15,.11,.24))-1.)*.1); // bubble canopy
 vec3 s=vec3(abs(q.x)-.21,q.y+.02,q.z+.27);
 d=smin(d,max(length(s.xy)-.062,abs(s.z)-.16),.04);             // thruster pods
 d=min(d,box(vec3(abs(q.x)-.2,q.y-.07-(-q.z-.3)*.4,q.z+.36),vec3(.008,.07,.07))); // fins
 if(kind<2.)d=min(d,box(q-vec3(0,.21,-.08),vec3(.07,.025,.05))-.008); // cab sign or light bar
 d*=1.35;
 if(d<res.x){res=vec2(d,40);carQ=q;carK=kind+fract(h*3.7)*.5;}
 float z=q.z-clamp(q.z,-carL,-.45);                            // light streaks behind
 float tr=length(vec3(abs(q.x)-.12,q.y+.02,z))-.007*(1.-sat((-q.z-.45)/(carL-.45)));
 tr*=1.35;
 if(tr<res.x){res=vec2(tr,41);carQ=q;carK=kind;}
}
// one lane: cars repeat along "along"; side/height are offsets from the lane centre
void lane(vec3 p,float along,float side,float height,float dir,float seed,float speed,float gap,inout vec2 res){
 float tube=length(vec2(side,height));
 if(tube>.95){res.x=min(res.x,tube-.65);return;}
 float s=along*dir-T*speed+h21(vec2(seed,3.))*40.,id=floor(s/gap),z=mod(s,gap)-gap*.5;
 float h=h21(vec2(id,seed));
 lim=min(lim,gap*.5-abs(z)+gap*.12);
 z+=(h-.5)*gap*.5;
 float before=res.x;
 carL=min(2.4,gap*(.75-.5*h)/1.35);
 car(vec3(side*dir,height+sin(T*3.+h*40.)*.025,z)/1.35,h,res);
 if(res.x<before)res.x=max(res.x,.8-length(p-gCam));           // never through the lens
}
void traffic(vec3 p,inout vec2 res){
 float ax=floor(p.x/8.+.5),sx=p.x-ax*8.,side=sign(sx);
 lane(p,p.z,abs(sx)-.55,p.y-.2,side,ax*4.+side,15.,7.,res);    // street level
 float lv=clamp(floor((p.y-3.6)/3.4+.5),0.,3.),yl=3.6+3.4*lv;  // four air levels
 lim=min(lim,max(1.7-abs(p.y-yl),0.)+.35);
 float dir=mod(lv,2.)<1.?side:-side;
 lane(p,p.z,abs(sx)-.85,p.y-yl,dir,ax*9.+side+lv*31.,9.+lv*3.,8.5-lv,res);
 float az=floor(p.z/8.+.5),sz=p.z-az*8.;                       // crossing streets
 float lc=clamp(floor((p.y-5.3)/6.8+.5),0.,1.),yc=5.3+6.8*lc;
 lane(p,p.x,abs(sz)-.6,p.y-yc,sign(sz),az*13.+sign(sz)+lc*57.,11.,9.,res);
}
Mat carPaint(float id){
 Mat m=Mat(vec3(.5),vec3(0),.55,.18,0.,0.);
 vec3 q=carQ;int k=int(carK);
 if(id>40.5){m.alb=vec3(0);m.emi=(k==1?vec3(.5,1.5,6):vec3(7,.7,.12))*sat(1.+(q.z+.45)*.5);return m;}
 vec3 c=k==0?vec3(.95,.62,.01):k==1?vec3(.75,.78,.82):k==2?vec3(.6,.02,.02):k==3?vec3(.55,.57,.62):vec3(.02,.3,.36);
 if(k==0&&abs(q.y+.01)<.03&&q.z<.25)c=mod(floor(q.z*22.)+step(q.y,-.01),2.)<1.?vec3(.01):vec3(.9);  // checker band
 if(k==1&&q.z>-.22&&q.z<.14&&q.y<.04)c=vec3(.012,.015,.05);
 m.alb=c;
 if(k==3){m.metal=1.;m.rough=.08;}
 if(length((q-vec3(0,.09,-.06))/vec3(.15,.11,.24))<1.04&&q.y>.075){m.alb=vec3(.02,.05,.08);m.metal=.9;m.rough=.03;}
 if(q.z>.405&&abs(abs(q.x)-.05)<.035&&abs(q.y+.015)<.03)m.emi=vec3(9,8,6);            // head lamps
 if(q.z<-.405&&abs(q.y)<.05)m.emi=vec3(8,.3,.15);                                     // tail lamps
 if(abs(q.x)>.14&&q.z<-.415)m.emi=vec3(1,3,9)*(1.+J.z);                               // thrusters
 if(q.y<-.065&&abs(q.x)<.11)m.emi+=vec3(.25,1.,2.6)*.7;                                // under-glow
 if(q.y>.19){if(k==0)m.emi=vec3(3,2.2,.5);if(k==1)m.emi=fract(T*3.)<.5==q.x>0.?vec3(12,.2,.2):vec3(.2,.6,14);}
 return m;
}
// ---- scene 2: megacity -----------------------------------------------------------
// height of the advert hanging at z: above the camera's path as it passes, and fixed there
float boardY(float z){return 5.4+smoothstep(8.,28.,z*.25)*15.;}
vec2 city(vec3 p){
 vec2 res=vec2(p.y,6);
 vec2 c=floor(p.xz/8.),q=p.xz-c*8.-4.;
 float h=h21(c),H=4.+20.*h*h+3.*h21(c.yx);
 float w=2.1+.7*fract(h*13.);
 vec3 b=vec3(q.x,p.y,q.y);
 float t=box(b,vec3(w,H,w))-.05;
 t=min(t,box(b-vec3(0,H,0),vec3(w*.65,H*.22,w*.65))-.05);
 t=min(t,box(b-vec3(0,H*1.22,0),vec3(.04,H*.18,.04)));
 t=min(t,min(box(b-vec3(0,H,0),vec3(w+.12,.14,w+.12)),box(b-vec3(0,H*1.22,0),vec3(w*.65+.1,.1,w*.65+.1)))); // cornices
 t=max(t,-(abs(mod(p.y,3.2)-1.6)-.06)-min(abs(abs(q.x)-w),abs(abs(q.y)-w))+.02); // floor grooves
 if(t<res.x){res=vec2(t,7);trap=h;}
 lim=min(lim,4.-max(abs(q.x),abs(q.y))+.15);
 traffic(p,res);
 float zz=mod(p.z-4.,24.)-12.;                          // boards at z = 24k+16
 if(abs(zz)>1.)res.x=min(res.x,abs(zz)-.6);else{
  vec3 q=vec3(p.x,p.y-boardY(p.z-zz),zz);
  float d=max(box(q,vec3(2.6,1.65,.09)),-box(q,vec3(2.34,1.39,.5)));
  vec3 e=vec3(abs(q.x)-1.7,q.y+1.95,q.z);                 // two rocket engines hold it up
  d=min(d,max(length(e.xz)-.24+.3*e.y,abs(e.y)-.3));
  U(res,d,49);
 }
 return res;
}

// ---- scene 3: the night race ------------------------------------------------------------
// The street grid is folded: one octant of one crossing holds every lamp, palm and kerb of the city.
const float FLOW=13.,GAP=15.;           // speed of the ordinary traffic and its spacing, both ways
// solved offline so that nobody drives through anybody: 2 bits per car in our direction (its lane, 3 = none), and
// the cars that jump the red light right in front of us: arc length, time in the middle of the street, direction
const uint LANES[3]=uint[](0x5d3777aeu,0x68157c35u,0xa145c27u);
const vec3 CROSS[4]=vec3[](vec3(96.9,4.95,-1),vec3(282.38,14.27,1),vec3(471.46,22.55,-1),vec3(613.66,25.8,1));
vec4 RP[3];float U_;                    // the racers: position, cosine and sine of the yaw; seconds into the scene
bool paved=true;                        // the road plane is part of map(); primary rays meet it analytically instead
vec3 local(vec3 p,vec4 c){vec2 d=p.xz-c.xy;return vec3(-dot(d,c.zw),p.y,dot(d,vec2(-c.w,c.z)));} // into a racer's frame
float smax(float a,float b,float k){return -smin(-a,-b,k);}
// q: x to the right, y up, z forward; 2.2 long. kind 0-2: racers, 3: taxi, 4 up: ordinary cars, negative: oncoming, +.5: neither
float carD; // distance to the box of the nearest car; only that one is worth its full shape
void offer(vec3 q,float kind){
 float e=max(max(abs(q.x)-.55,abs(q.z)-1.2),q.y-.85);
 if(e<carD){carD=e;carQ=q;carK=kind;}
}
float coupe(vec3 q,float kind){
 vec3 w=vec3(abs(q.x),q.y,q.z),b=w;
 bool racing=abs(kind)<2.5;
 float tall=racing?0.:.07,z=q.z;
 b.x+=.09*smoothstep(.6,1.15,abs(z))+max(q.y-.3,0.)*.2;
 float d=box(b-vec3(0,.255,0),vec3(.37,.1,.99))-.085;
 d=smax(d,q.y-.445+.11*smoothstep(.15,1.1,z)-.02*smoothstep(-.6,-1.,z),.04);          // the bonnet falls away
 float c=smax(dot(vec2(z-.5,q.y-.4),vec2(.5,.87)),dot(vec2(z+(racing?.93:.8),q.y-.44),racing?vec2(-.36,.93):vec2(-.6,.8)),.05);
 c=smax(smax(c-tall*.7,q.y-.62-tall,.05),w.x-.385+(q.y-.42)*.5,.05);
 d=smin(d,max(c,.41-q.y),.025);
 float wz=abs(z)-.67,arch=length(vec2(wz,q.y-.17));
 d=smax(d,-max(arch-.205,.3-w.x),.015);
 d=min(d,max(arch-.17,abs(w.x-.37)-.065));
 d=min(d,length(vec3(w.x-.45,q.y-.46,z-.3)/vec3(1,.7,.7))-.05);                         // mirrors
 if(racing){
  d=min(d,min(box(w-vec3(0,.6,-1.),vec3(.4,.008,.085)),box(w-vec3(.3,.52,-.98),vec3(.012,.08,.05)))-.006); // wing
  d=min(d,box(w-vec3(0,.085,0),vec3(.4,.01,1.04)));                                    // skirts and splitter
 }
 if(int(abs(kind))==3)d=min(d,box(q-vec3(0,.73,-.05),vec3(.11,.035,.05))-.01);
 return d*.85;
}
vec3 crosser(vec3 r,float y){vec3 k=CROSS[U_<8.?0:U_<18.5?1:U_<24.2?2:3];return vec3((k.x-r.x)*k.z,y,r.y*k.z-(U_-k.y)*12.);}
float carKind(float h){return h<.22?3.:4.+floor(h*40.);}
// ordinary traffic near route position r: the car's own frame (w = its hash, or -1 for none). dir +1 with us, -1 against
vec4 flow(vec3 r,float y,float dir){
 float s=(r.x-dir*FLOW*U_)/GAP,id=floor(s),h=h21(vec2(id,dir));
 int i=int(id)+4;
 float lane=dir>0.?(i<0||i>47?3.:float(LANES[i>>4]>>(i&15)*2&3u)):h>.75?3.:floor(h*4.);
 return vec4(dir*(r.y-dir*(.9+1.75*lane)),y,dir*(s-id-.5)*GAP*r.z,lane>2.5?-1.:fract(h*13.));
}
vec2 fold(vec2 q){q=abs(q);return q.x>q.y?q.yx:q;}   // x: from the street's axis, y: along it from the crossing
vec3 blade(vec2 b){b=abs(b)-8.;return b.x>b.y?vec3(b.x,0,b.y):vec3(b.y,0,b.x);}
float kerbDist(vec2 q){return length(max(7.25-abs(q),0.))-2.;} // negative on the pavement
vec2 race3(vec3 p){
 vec2 q=mod(p.xz+24.,48.)-24.,a=fold(q);
 // road, and the pavement with its rounded corners
 vec2 res=vec2(paved?p.y:9.,50);
 U(res,max(kerbDist(q),p.y-.07),51);
 // buildings: four lots to a block
 vec2 c=floor(p.xz/48.),b=p.xz-c*48.-24.,lot=c*2.+step(0.,b);
 float h=h21(lot),h2=fract(h*17.),H=h<.12?.55:5.+26.*h2*h2;
 vec3 l=vec3(abs(b.x)-8.,p.y,abs(b.y)-8.);
 float t=box(l,vec3(7.8,min(H,2.6+2.*h),7.8));
 if(h>.12){
  t=min(t,box(l,vec3(5.+2.7*fract(h*31.),H,5.+2.7*fract(h*47.))));
  t=min(t,box(l-vec3(1,H,-1),vec3(2,1.,1.5)));
 }
 if(t<res.x){res=vec2(t,h<.12?51:52);trap=h;}
 l=blade(b);l.y=p.y;                                                                       // neon signs across the pavement
 if(h>.4)U(res,box(l-vec3(8.35,4.6,-1.5),vec3(.42,1.9,.06)),59);
 float far_=max(abs(b.x),abs(b.y));                                                       // the next lot or block may be nearer
 lim=min(lim,min(30.-far_,max(min(abs(b.x),abs(b.y))+.3,far_-16.9)));
 if(p.y<8.){
  float n=clamp(floor(a.y/12.+.5),1.,2.)*12.,z=a.y-n;
  float d=length(vec2(a.x-5.8,z))-.05-.05*step(p.y,.6);                                // lamp post, arm and head
  d=min(max(d,p.y-4.7),length(vec3(a.x-clamp(a.x,3.6,5.8),p.y-4.7-(5.8-clamp(a.x,3.6,5.8))*.08,z))-.03);
  U(res,d,53);U(res,box(vec3(a.x-3.6,p.y-4.85,z),vec3(.3,.03,.1))-.02,54);
  // palms
  vec3 m=vec3(a.x-6.4,p.y,a.y-18.);
  float ph=4.6;
  m.x+=.05*sin(p.y*.6);
  float tr=length(m.xz)-.09-.05*smoothstep(1.,0.,p.y);
  U(res,max(tr,p.y-ph)*.9,55);
  m.y-=ph;
  float cr=length(m)-1.75;
  if(cr>.2)res.x=min(res.x,cr);else{
   float an=atan(m.z,m.x)*1.75,k=floor(an+.5),r=length(m.xz),up=.35*sin(k*2.6);
   an=(an-k)/1.75*r;
   float yy=m.y-(.75+up)*r+(.62+.25*up)*r*r-.05,wd=.17*sat(r*5.)*smoothstep(1.7,.6,r)*(.6+.4*abs(sin(r*34.)));
   U(res,max(length(vec2(max(abs(an)-wd,0.),yy+abs(an)*.7))-.012,r-1.65)*.5,56);
  }
  vec3 w=vec3(a.x-6.9,p.y,a.y-10.2);                                                      // somebody waits to cross
  if(p.y<1.2&&h21(floor((p.xz+24.)/48.)*2.+step(0.,q)+9.)>.45){
   float leg=length(vec3(abs(w.x)-.055,w.y-clamp(w.y,0.,.42),w.z))-.045;
   leg=smin(leg,length(w*vec3(1,.5,1.3)-vec3(0,.3,0))-.125,.05);
   U(res,min(leg,length(w-vec3(0,.84,0))-.065),60);
  }
  // signal mast at every corner: an arm with two heads and the street's name
  vec2 e=q.x*q.y>0.?vec2(-q.y,q.x):q;if(e.x>0.)e=-e;
  vec3 g=vec3(e.x+5.95,p.y,e.y-5.95);
  d=min(max(length(g.xz)-.07,p.y-3.7),length(vec3(g.x-clamp(g.x,0.,4.4),p.y-3.5,g.z))-.035);
  U(res,d,53);
  U(res,min(box(vec3(abs(g.x-3.2)-1.,p.y-3.4,g.z+.06),vec3(.1,.27,.07)),box(vec3(g.x-1.1,p.y-3.62,g.z+.05),vec3(.74,.13,.015))),58);
 }else res.x=min(res.x,p.y-6.7);
 // everything on wheels
 if(p.y>1.1)res.x=min(res.x,p.y-.9);else{
  carD=9.;
  for(int i=0;i<3;i++)offer(local(p,RP[i]),float(i));
  vec3 r=route(p.xz);
  offer(crosser(r,p.y),3.5);
  // the side streets wait at the red light. e: to the right of the route and along it, from the crossing
  vec2 cr=floor((p.xz+24.)/48.),e=abs(p.z-192.)<24.&&abs(p.x+96.)<89.?-q.yx:vec2(-q.x,q.y);
  float sg=sign(e.x),n=clamp(floor((e.x*sg-8.)/2.9),0.,2.),hw=h21(cr*7.+vec2(n,sg)),z;e*=sg;z=9.2+2.9*n-e.x;
  if(hw<.65&&!(cr.y==4.&&abs(cr.x+2.)==2.))offer(vec3(e.y-2.65-1.75*step(.33,hw),p.y,z),carKind(fract(hw*13.))+.5);
  if(abs(z)<1.7)lim=min(lim,max(1.75-abs(z),abs(e.y-3.5)-2.));
  if(abs(r.y)>6.)carD=min(carD,abs(r.y)-5.2);else{
   vec4 f=flow(r,p.y,1.);if(f.w>=0.)offer(f.xyz,carKind(f.w));
   lim=min(lim,max(GAP*.5-abs(f.z),-2.)+3.);
   f=flow(r,p.y,-1.);if(f.w>=0.)offer(f.xyz,-carKind(f.w));
   lim=min(lim,max(GAP*.5-abs(f.z),-2.)+3.);
  }
  if(carD>.15)res.x=min(res.x,carD);else U(res,coupe(carQ,carK),57);
 }
 return res;
}
vec3 lampAt(vec3 p,int i,out float on){ // from p to one of the four street lamps around it
 vec2 q=mod(p.xz+24.,48.)-24.;bool sw=abs(q.x)>abs(q.y);if(sw)q=q.yx;
 float n=floor(q.y/12.)+float(i&1);
 vec2 d=vec2(float(i&2)*3.6-3.6-q.x,n*12.-q.y);
 on=mod(n,4.)==0.?0.:pow(1.-d.y*d.y/144.,2.);              // gone before the next one takes over
 return vec3(sw?d.yx:d,4.75-p.y).xzy;
}
const vec3 SODIUM=vec3(1,.66,.34);
// headlight pool in front of a car and the red of its tail lamps, for a point in the car's frame
vec3 carGlow(vec3 q,float brake){
 float z=max(q.z-1.,0.),x=abs(q.x);
 vec3 c=vec3(1,.93,.8)*3.*smoothstep(0.,1.2,z)*exp(-x*x/(.2+.05*z*z)-z*.13);
 z=max(-1.05-q.z,-.2);
 return c+vec3(1,.03,.015)*brake*smoothstep(-.2,.15,z)*exp(-x*x*1.4-z*1.3);
}
vec3 allGlow(vec3 p){
 vec3 r=route(p.xz),c=vec3(0);float br=race(U_-.05).y-race(U_+.05).y;
 for(int i=0;i<3;i++){
  vec3 q=local(p,RP[i]);
  c+=carGlow(q,br>.1?3.:1.);
  q=max(abs(q)-vec3(.3,0,.8),0.);
  c+=(i==0?vec3(1,.05,.45):i==1?vec3(.05,.7,1):vec3(.2,1,.1))*1.6*exp(-dot(q,q)*9.); // neon under the sills
 }
 c+=carGlow(crosser(r,p.y),1.);
 if(abs(r.y)<6.){vec4 f=flow(r,p.y,1.);c+=carGlow(f.xyz,1.)*step(0.,f.w)*smoothstep(7.5,4.,abs(f.z));f=flow(r,p.y,-1.);c+=carGlow(f.xyz,1.)*step(0.,f.w)*smoothstep(7.5,4.,abs(f.z));}
 return c;
}
// glyph() plus the letters the artwork lacks: 21 y, 22 s, 23 H, 24 C, 25 w, 26 full stop, 27 g
float bar(vec2 e,vec2 h){e=abs(e)-h;return max(e.x,e.y)/80.;}
float sg(int c,vec2 e){
 if(c<0)return 1.;
 if(c==21||c==27)return min(glyph(c==21?18:13,e),min(bar(e-vec2(25,60),vec2(9,22)),bar(e-vec2(5,76),vec2(29,7))));
 if(c==22)return glyph(9,(e-vec2(0,16))/.69)*.69;
 if(c==23)return min(bar(vec2(abs(e.x)-28.,e.y),vec2(9,51)),bar(e,vec2(28,8)));
 if(c==24)return glyph(12,e/1.46+vec2(0,16))*1.46;
 if(c==25)return glyph(18,vec2(abs(e.x*1.2)-27.,e.y))/1.2;
 if(c==26)return bar(e-vec2(0,40),vec2(12));
 return glyph(c,e);
}
const int STD[48]=int[](-1,23,4,16,10,4,22,-1,9,8,-1,-1, 9,21,10,7,1,6,1,22,-1,9,8,-1, 5,13,2,13,16,16,7,4,11,-1,9,8, 24,7,6,11,14,21,19,1,11,-1,9,8); // the streets
const int URL[13]=int[](8,16,11,12,3,27,6,13,25,26,2,4,8);                                            // trackglow.net
Mat raceMat(int k,vec3 p,inout vec3 n){
 Mat m=Mat(vec3(.05),vec3(0),0.,.6,0.,0.);
 vec2 q=mod(p.xz+24.,48.)-24.,a=fold(q);
 if(k==50){
  float w=vn(p.xz*.35)*.6+vn(p.xz*1.3)*.4,g=vn(p.xz*23.),far_=smoothstep(60.,10.,gT);
  m.alb=vec3(.045,.045,.05)*(.6+.5*g*far_+.5*vn(vec2(a.x*2.,.5)));
  m.rough=mix(.4,.04,smoothstep(.38,.62,w));                                           // damp, with puddles
  float line=0.,z=a.y;
  if(z>7.8){
   line=step(abs(abs(a.x)-.11),.035);                                                    // double centre line
   m.alb=mix(m.alb,vec3(.55,.33,.03),line);
   line=max(step(abs(abs(a.x-2.6)-.875),.045)*step(fract(z/3.),.5),step(abs(a.x-5.),.04));
  }else if(z>5.6)line=step(.5,fract(a.x*1.4))*step(5.8,z)*step(z,7.2);                   // zebra
  if(z>7.5&&z<7.8)line=1.;
  if(kerbDist(q)<.35)line=0.;
  m.alb=mix(m.alb,vec3(.5),line*(.55+.45*g));m.rough=mix(m.rough,.35,line*.7);
  n=normalize(n+vec3(vn(p.xz*31.)-.5,0,vn(p.xz*31.+9.)-.5)*.05*far_);
  vec3 r=route(p.xz);float d=bump(r.x,179.,204.,7.)-bump(r.x,365.,391.,7.);        // rubber left in the two corners,
  if(d!=0.){                                                      // once a car has been there
   float sk=smoothstep(.11,.05,abs(abs(r.y-2.65+.33*d)-.36))*abs(d)*(.75+.25*vn(p.xz*9.))*max(step(r.x,race(U_).x-.6),.5*step(r.x,race(U_+lead(U_,2)).x-.6));
   m.alb*=1.-.92*sk;m.metal=sk;m.rough=mix(m.rough,.6,sk); // "metal" black: no sheen left
  }
 }else if(k==51){
  vec2 g=abs(fract(p.xz*1.2)-.5);
  m.alb=vec3(.16,.15,.14)*(.7+.5*vn(p.xz*9.))*(1.-.5*step(.47,max(g.x,g.y)));
  if(a.x>5.75&&a.x<6.9&&a.y>8.5||p.y>.5)m.alb=vec3(.035,.075,.02)*(.4+1.2*vn(p.xz*21.));         // verge
 }else if(k==54)m.emi=n.y<0.?SODIUM*14.:vec3(0);
 else if(k==60)m.alb=p.y>.78?vec3(.3,.18,.12):p.y>.42?.4*fract(vec3(3,7,11)*h21(floor(p.xz/9.))):vec3(.02);
 else if(k==55)m.alb=vec3(.16,.11,.07)*(.6+.4*sin(p.y*40.));
 else if(k==56){m.alb=vec3(.05,.13,.03);m.rough=.4;m.sss=.6;m.emi=m.alb*SODIUM*.3;}
 else if(k==59){
  vec2 b=p.xz-floor(p.xz/48.)*48.-24.;vec3 l=blade(b);float h=h21(floor(p.xz/48.)*2.+step(0.,b));
  vec2 g=vec2((l.x-8.35)*(abs(b.x)>abs(b.y)?sign(b.x)*n.z:-sign(b.y)*n.x),6.5-p.y);
  vec3 e=.5+.5*cos(h*50.+vec3(0,2,4));
  m.emi=e*.06+(e+.15)*(4.+3.*J.z)*smoothstep(.03,-.03,glyph(NAMES[int(h*77.)%6*5+clamp(int(g.y/.76),0,4)],vec2(g.x*170.,(fract(g.y/.76)-.5)*150.)));
  if(max(abs(g.x)-.38,abs(g.y-1.9)-1.86)>0.)m.emi=e.zxy*4.;
 }
 else if(k==58){
  vec2 e=q.x*q.y>0.?vec2(-q.y,q.x):q;if(e.x>0.)e=-e;
  vec2 g=vec2(e.x+5.95,p.y);
  m.alb=vec3(.01);
  if(g.x<1.9){
   g=vec2((e.y<5.9?1.:-1.)*(1.1-g.x),g.y-3.62);
   m.alb=vec3(.01,.03,.35);m.emi=vec3(.01,.04,.4);
   if(abs(abs(g.y)-.115)<.006||abs(abs(g.x)-.72)<.006)m.emi=vec3(.5);
   int i=int(floor(g.x/.11+6.)),c=int(mod(dot(floor((p.xz+24.)/48.),vec2(1,2))+(q.x*q.y>0.?0.:1.),4.));
   if(i>=0&&i<12)m.emi+=smoothstep(.02,-.02,sg(STD[c*12+i],vec2((fract(g.x/.11)-.5)*117.,-g.y*680.)));
  }else{
   bool stop=fract(T*.07+(q.x*q.y>0.?.5:0.))<.6;
   float y=(g.y-3.4)/.17;
   if(e.y<5.95&&length(vec2(abs(g.x-3.2)-1.,g.y-3.4-(stop?.17:-.17)))<.075)m.emi=stop?vec3(14,.5,.2):vec3(.4,12,4);
  }
 }else if(k==57){
  q=vec2(abs(carQ.x),carQ.z);float y=carQ.y,h=floor(abs(carK));
  bool racing=h<2.5;
  m.alb=h==0.?vec3(.13,.12,.17):h==1.?vec3(.04,.2,.6):h==2.?vec3(.7,.26,.02):h==3.?vec3(.75,.42,.01):.04+.4*vec3(h21(vec2(h,1)));
  m.metal=racing?.7:.3;m.rough=.13;
  vec2 wh=vec2(abs(q.y)-.67,y-.17);float r=length(wh);
  if(y>.47&&y<(racing?.585:.645)&&(abs(n.x)<.6||abs(q.y+.12+.05)<.42&&abs(q.y+.1)>.025)){m.alb=vec3(.01);m.metal=0.;m.rough=.03;}
  if(y<.14&&r>.2){m.alb=vec3(.01);m.rough=.5;m.metal=0.;}
  if(r<.172&&q.x>.29){                                                                    // tyre, spinning rim
   m.alb=vec3(.012);m.metal=0.;m.rough=.7;
   if(r<.125){float an=atan(wh.y,wh.x)-race(U_).x/.17;m.alb=vec3(.6)*smoothstep(-.3,.3,cos(an*5.))+.02;m.metal=1.;m.rough=.25;}
  }
  float br=racing&&race(U_-.05).y-race(U_+.05).y>.1?3.:1.;
  if(q.y<-1.02&&y>.28&&y<.4){
   if(racing?min(length(vec2(q.x-.31,y-.34)),length(vec2(q.x-.2,y-.34)))<.045:q.x>.2)m.emi=vec3(7,.12,.06)*br;
   else if(racing)m.alb=vec3(.01);
  }
  if(h==0.&&q.y<-.99&&n.z*n.z+n.x*n.x>.5&&q.x<.19&&y<.286&&y>.19){          // the hero's winged plate
   float t=textureLod(X,vec2((9.+(carQ.x/.38+.5)*814.)/832.,(474.-(.286-y)/.096*205.5)/576.),0.).a;
   vec3 c=mix(vec3(0),vec3(.3,0,.13),sat(t/.35));c=mix(c,vec3(1,0,.36),sat((t-.35)/.25));c=mix(c,vec3(.85),sat((t-.6)/.4));
   vec2 d=vec2(q.x-.095,.293-y);                           // lit by the two lamps: bright pools at the top
   float l=.05+1./(1.+700.*d.x*d.x+450.*d.y*d.y)+1./(1.+700.*(q.x+.095)*(q.x+.095)+450.*d.y*d.y);
   m.alb=c*.15;m.emi=c*l*.75;m.metal=0.;m.rough=.4;
  }else if(q.y<-.99&&n.z*n.z+n.x*n.x>.5&&q.x<(racing?.19:.13)&&y<(racing?.286:.27)&&y>.19){m.alb=vec3(.6);m.metal=0.;m.rough=.5;
   if(racing){ // the rivals advertise trackglow.net: white and violet-to-blue on the site's night blue
    int i=int(floor(carQ.x/.028+6.5));
    vec3 c=mix(vec3(.5,.2,1),vec3(.08,.35,1),sat(carQ.x/.3+.3));
    float ink=i<0||i>12?0.:smoothstep(.02,-.02,sg(URL[i],vec2((fract(carQ.x/.028+.5)-.5)*100.,(.24-y)*2100.+16.)));
    m.alb=vec3(.005);m.emi=mix(vec3(.012,.008,.035),i<5?vec3(1.3,1.25,1.5):c*2.2,ink)+c*step(y,.198)*2.;
   }
  }
  if(h==0.&&q.y<-.99&&abs(q.x-.095)<.02&&abs(y-.294)<.007)m.emi=vec3(9,9.5,10); // the plate lamps
  if(q.y>.98&&y>.26&&y<.36&&q.x>.18)m.emi=vec3(10,9.4,8.2);
  if(h==3.&&y>.7)m.emi=vec3(3,2.2,.8);
 }
 return m;
}

// ---- scene 4: cathedral ----------------------------------------------------------
// the hall's windows: one outline for the stone (geometry), the glass and the light shafts
float archD(float z,float y,float spring,float w,float off){ // pointed arch, open downwards
 return y<spring?abs(z)-w:length(vec2(abs(z)+off,y-spring))-w-off;
}
float winOpening(float y,float zc){return max(archD(zc,y,3.15,1.25,.5),.95-y);}
float winGlass(float y,float zc){ // negative where there is glass: two lancets under a quatrefoil
 vec2 q=abs(vec2(zc,y-4.12));
 float lancet=max(archD(abs(zc)-.59,y,2.95,.5,.35),.045-abs(y-2.2)); // with a transom
 float foil=min(length(q-vec2(.2,0)),length(q-vec2(0,.2)))-.21;
 return max(winOpening(y,zc)+.09,min(lancet,foil));
}
float window_(float y,float z){
 float zc=mod(z,6.)-3.;
 vec2 d=.5-abs(fract(vec2(y+zc,y-zc)*2.8)-.5);            // lead cames, a diamond lattice
 return smoothstep(.012,-.012,winGlass(y,zc))*smoothstep(.02,.07,min(d.x,d.y));
}
vec3 hallGlass(float y,float z){ // one hue per window, small variation per pane
 float zc=mod(z,6.)-3.;
 vec2 g=floor(vec2(y+zc,y-zc)*2.8);
 return .5+.5*cos(floor(z/6.)*2.4+h21(g)*1.7+vec3(0,2.1,4.2));
}
vec2 cathedral(vec3 p){
 vec2 res=vec2(p.y,10);
 float zc=mod(p.z,6.)-3.,x=abs(p.x);
 vec2 q=vec2(x-5.,abs(zc)-3.);
 float ang=atan(q.y,q.x);
 float col=length(q)-.45-.035*abs(sin(ang*10.))-.2*smoothstep(.7,.3,p.y)-.2*smoothstep(4.6,5.2,p.y);
 U(res,max(col,p.y-5.4),11);
 float vault=6.2-length(vec2(p.x,max(p.y-5.,0.)*1.15));
 // ribs are solids of their own: a displaced surface this steep broke the distance bound and flickered
 float shell=max(vault,5.-p.y)*.8;
 float rib=max(min(abs(abs(zc)-3.)-.22,abs(abs(zc)-x*.48)*.9-.1),5.3-p.y); // above the ledge
 U(res,min(shell,max(rib,shell-.17)),11);
 if(x<7.1)res.x=min(res.x,7.2-x);else{                    // the window wall
  float o=winOpening(p.y,zc);
  U(res,max(7.65-x,min(-o,8.2-x)),12);                     // thick masonry with a deep reveal
  U(res,max(max(o,-winGlass(p.y,zc)),abs(x-8.03)-.1),11);  // stone tracery
  U(res,max(abs(o-.1)-.08,abs(x-7.64)-.1)-.015,11);        // moulded surround
  U(res,box(vec3(x-7.55,p.y-.83,zc),vec3(.24,.06,1.5))-.02,11); // sill
 }
 U(res,box(vec3(x-6.6,p.y-5.25,p.z),vec3(1.5,.3,1e5)),11); // gallery ledge
 // chessmen on the marble squares: one side hops on the kick, the other on the snare
 vec3 b=vec3(x-3.333,p.y-.3*(p.x>0.?J.w:J.z),mod(p.z+.667,2.667)-1.333);float r=length(b.xz);
 U(res,.7*min(min(length(vec2(r,b.y-1.2))-.25,max(r-.24,abs(b.y-.95)-.04)),min(max(r-.42,abs(b.y-.08)-.08),max(r-.34+.2*sat(b.y*1.3),abs(b.y-.5)-.5))),44);
 // suspended Menger sponge
 vec3 m=vec3(p.x,p.y-4.9,mod(p.z,24.)-12.);
 float bound=length(m)-2.;
 if(bound<.3){
  m.xz*=rot(T*.35);m.xy*=rot(T*.23);
  float d=box(m,vec3(.95)),sc=1.;
  for(int i=0;i<3;i++){
   vec3 a=mod(m*sc,2.)-1.;sc*=3.;vec3 r=abs(1.-3.*abs(a));
   d=max(d,(min(max(r.x,r.y),min(max(r.y,r.z),max(r.z,r.x)))-1.)/sc);
  }
  U(res,d,13);
 }else U(res,bound,13);
 return res;
}

// ---- scene 5: the core -------------------------------------------------------------
vec3 LP[3],MS[6];mat2 CR[5]; // turning parts of the core, worked out once per pixel by main()
vec3 lightPos(int i){float a=T*.6+float(i)*2.094;return vec3(cos(a)*4.,2.2+sin(a*1.7)*1.2,sin(a)*4.);}
vec3 lightCol(int i){return (i==0?vec3(9,1.5,.5):i==1?vec3(.5,3,9):vec3(6,.6,7))*(1.+J.z*1.5);}
vec2 core(vec3 p){
 vec2 res=vec2(p.y,14);
 vec3 c=p-vec3(0,2.1,0);
 float b=length(c)-2.;
 if(b<.3){
  vec3 q=c;q.xz*=CR[0];q.xy*=CR[1];
  float s=1.;
  for(int i=0;i<5;i++){
   q=abs(q);
   if(q.x<q.y)q.xy=q.yx;if(q.x<q.z)q.xz=q.zx;
   q=q*1.9-vec3(1.5,.55,.4)*(1.+.06*J.z);
   q.yz*=CR[2];s*=1.9;
  }
  float f=box(q,vec3(1.1,.35,.25))/s;
  U(res,f,15);
  U(res,length(c)-.35-.12*J.z,16);
 }else U(res,b,15);
 // liquid-metal satellites
 float m=9.;
 for(int i=0;i<6;i++){
  m=smin(m,length(c-MS[i])-.28-.1*sin(T*2.+float(i)*2.),.9);
 }
 vec3 r=c;r.yz*=CR[3];r.xy*=CR[4];
 m=smin(m,length(vec2(length(r.xz)-2.9,r.y))-.035,.35);
 U(res,m,17);
 for(int i=0;i<3;i++)U(res,length(p-LP[i])-.13,18.+float(i));
 return res;
}

// ---- scene 6: abyssal reef -----------------------------------------------------------
float bed(vec2 x){return vn(x*.23)*1.4+vn(x*.81)*.35-.8;}
float seg(vec3 p,float h,float r){p.y-=clamp(p.y,0.,h);return length(p)-r;}
// Five reef species at true scale against the jellyfish (bell 1.24 units = a 31 cm moon jelly,
// so 1 unit = 25 cm): clownfish 10 cm, blue tang 28 cm, Moorish idol 23 cm,
// emperor angelfish 36 cm, red lionfish 33 cm.
const float FLEN[5]=float[](.42,1.1,.92,1.42,1.3),FHGT[5]=float[](.17,.27,.36,.3,.17);
vec3 fishQ;int fishS;
float fin(vec3 q,float d2,float th){return max(d2,abs(q.z)-th);}
float fishSdf(vec3 q,int k,float phase){ // local, body from x=-.5 to .5, nose towards +x
 float h=FHGT[k];
 q.z+=sin(T*(k==0?11.:6.)+q.x*5.+phase)*.07*max(.35-q.x,0.);   // swimming wave, strongest at the tail
 vec3 r=vec3(.4,h,.085);
 float k0=length(q/r),k1=length(q/(r*r));
 float d=k0*(k0-1.)/k1;
 d=min(d,fin(q,max(abs(q.y)-(-.3-q.x)*.95-.025,max(q.x+.3,-.56-q.x)),.008));    // tail
 d=min(d,fin(q,(length((q.xy+vec2(.07,0))/vec2(.29,h*1.42))-1.)*h,.006));        // dorsal + anal
 d=min(d,length(vec3(q.x-.27,q.y-.035,abs(q.z)-.062))-.03);                      // eyes
 if(k==2){ // Moorish idol: long white streamer and pointed snout
  float u=sat((.02-q.x)/.75);
  d=min(d,length(vec3(q.x-.02+u*.75,q.y-h*1.1-sin(u*2.2)*.3,q.z))-.012*(1.-u)-.003);
  d=min(d,length(q-vec3(clamp(q.x,.3,.47),-.01,0))-.035);
 }
 if(k==4){ // lionfish: venomous dorsal spines and fan-like pectoral fins
  float i=clamp(floor((q.x+.22)/.085+.5),0.,5.),x=i*.085-.22;
  vec2 a=vec2(x,h*.8),b=vec2(-.13,.24),w=q.xy-a;
  d=min(d,length(vec3(w-b*sat(dot(w,b)/dot(b,b)),q.z))-.007);
  vec3 m=vec3(q.x-.1,q.y+.06,abs(q.z)-.07);
  m.z-=max(-m.x,0.)*.5+max(-m.y,0.)*.3;
  float ang=atan(m.y,m.x),ray=abs(fract(ang*4.+.5)-.5)/4.*length(m.xy);
  if(ang<-.9&&ang>-3.1)d=min(d,max(max(ray-.009,abs(m.z)-.008),length(m.xy)-.38));
  else d=min(d,max(length(m)-.1,abs(m.z)-.008));
 }
 return d*.8;
}
vec3 FC[5];vec2 FW[5]; // school centres and headings, computed once per pixel
void fishSetup(){
 float u=T-SEC*float(SLOT[6]);
 for(int k=0;k<5;k++){ // one school per species, circling ahead of the camera
  float phi=u*(k==0?.34:.22)+float(k)*2.1;
  float zc=k==0?9.:k==1?15.:k==2?20.:k==3?27.:32.,yc=k==0?1.7:k==1?3.1:k==2?2.:k==3?3.95:1.5;
  float ax=k==0?1.8:k==4?2.2:3.1;
  FC[k]=vec3(ax*sin(phi),yc+.25*sin(phi*2.3),zc+1.6*cos(phi));
  FW[k]=normalize(vec2(ax*cos(phi),-1.6*sin(phi)));
 }
}
void fishes(vec3 p,inout vec2 res){
 for(int k=0;k<5;k++){
  vec3 c=FC[k];
  float L=FLEN[k],b=length(p-c)-1.2-L;
  if(b>.3){res.x=min(res.x,b);continue;}
  vec2 fw=FW[k],sd=vec2(-fw.y,fw.x);
  int n=k==0?4:k==4?1:3;
  for(int j=0;j<n;j++){
   float fj=float(j);
   vec3 o=c+vec3(fw.x,0,fw.y)*(-fj*L*.8)+vec3(sd.x,0,sd.y)*(mod(fj,2.)*2.-1.)*L*.45*step(.5,fj)
          +vec3(0,sin(T*1.3+fj*2.4)*.12+(fj-1.5)*L*.22*step(.5,fj),0);
   vec3 q=p-o;
   float fb=length(q)-L*.78-.05;
   if(fb>.1){res.x=min(res.x,fb);continue;}
   q=vec3(dot(q.xz,fw),q.y,dot(q.xz,sd))/L;
   float d=fishSdf(q,k,fj*1.7)*L;
   if(d<res.x){res=vec2(d,28);fishQ=q;fishS=k;}
  }
 }
}
Mat fishSkin(){
 Mat m=Mat(vec3(.5),vec3(0),.1,.32,.35,0.);
 vec3 q=fishQ;int k=fishS;float h=FHGT[k];
 float edge=length(vec2(q.x/.4,q.y/h));     // >1 on the fins
 vec3 c;
 if(k==0){ // clownfish: orange, three white bars rimmed in black
  c=vec3(.95,.2,.004);
  float bar=min(min(abs(q.x-.2),abs(q.x+.04+q.y*.1)-.012),abs(q.x+.33)+.006);
  if(bar<.05)c=vec3(.85);if(abs(bar-.052)<.012)c=vec3(.005);
  if(edge>1.18||q.x<-.5)c=vec3(.01);
 }else if(k==1){ // blue tang: royal blue, black palette mark, yellow tail
  c=vec3(.008,.06,.62);
  float mark=length((q.xy-vec2(-.06,.055))/vec2(.27,.13)),hole=length((q.xy-vec2(-.1,.02))/vec2(.13,.065));
  if((mark<1.&&hole>1.)||(edge>1.25&&q.x>-.34))c=vec3(.004,.004,.012);
  if(q.x<-.34&&abs(q.y)<.14)c=vec3(.95,.66,.01);
 }else if(k==2){ // Moorish idol: two broad black bars, yellow wash, black tail
  c=mix(vec3(.85,.86,.8),vec3(.92,.68,.04),smoothstep(.02,-.2,q.x)*smoothstep(-.34,-.2,q.x));
  if((q.x>.1&&q.x<.27)||(q.x<-.04&&q.x>-.2)||q.x<-.38)c=vec3(.006);
  if(q.x>.33&&q.y<.04&&q.y>-.05)c=vec3(.95,.38,.01);
  if(q.y>h*1.2)c=vec3(.92);
 }else if(k==3){ // emperor angelfish: slanted yellow stripes on blue, blue-black mask, yellow tail
  float w=sin((q.y-q.x*.22)*105.);
  c=mix(vec3(.01,.025,.28),vec3(.9,.62,.015),smoothstep(-.1,.25,w));
  float mask=abs(q.x-.25+q.y*.25)-.062;
  if(mask<0.)c=vec3(.004,.006,.03);if(abs(mask)<.012||abs(q.x-.12+q.y*.3)<.012)c=vec3(.06,.35,.85);
  if(q.x>.31&&mask>.012)c=vec3(.55,.66,.75);
  if(q.x<-.36)c=vec3(.95,.66,.01);
 }else{ // red lionfish: maroon and cream banding, fins included
  float w=sin(q.x*62.+q.y*14.+sin(q.y*30.)*1.2);
  c=mix(vec3(.3,.022,.012),vec3(.85,.72,.6),smoothstep(.1,.55,w));
 }
 if(length(vec2(q.x-.27,q.y-.035))<.026&&abs(q.z)>.05){c=vec3(.004);m.rough=.05;}
 m.alb=c;m.emi=c*.06;
 return m;
}

// Jellyfish: translucent, so they are integrated along the ray instead of being hit.
vec4 jellies(vec3 ro,vec3 rd,float tmax,float jit){
 vec3 acc=vec3(0);float tr=1.,t=.3+jit*.04,first=0.;
 for(int i=0;i<110&&t<tmax&&tr>.06;i++){
  vec3 p=ro+rd*t;
  if(p.y<2.4){if(rd.y<=0.)break;t=max(t+.05,(2.45-ro.y)/rd.y);continue;}
  if(p.y>7.8&&rd.y>=0.)break;
  vec2 c=floor(p.xz/7.),mid=c*7.+3.5;float h=h21(c+53.);
  float edge=3.5-max(abs(p.x-mid.x),abs(p.z-mid.y));
  vec3 j=p-vec3(mid.x+sin(T*.3+h*9.)*.8,4.6+h*2.+sin(T*.9+h*30.)*.35,mid.y);
  float far_=length(j.xz)-1.;
  if(far_>.2){t+=max(min(far_,edge),0.)+.06;continue;}
  float pulse=1.+.14*sin(T*4.19+h*6.);
  vec3 b=j/vec3(pulse,1./pulse,pulse);
  float outer=length(b*vec3(1,1.35,1))-.62,bell=max(outer,-(length(b+vec3(0,.3,0))-.58));
  float a=atan(j.z,j.x),k=floor(a*1.91+.5)/1.91;
  vec2 q=rot(k)*j.xz;
  q=vec2(q.x-.36-sin(j.y*4.-T*3.+k)*.07,q.y);
  float tent=max(length(q)-.016,max(j.y+.05,-j.y-1.8));
  float arm=max(length(j.xz-vec2(sin(j.y*7.+T*2.),cos(j.y*6.-T*2.3))*.07)-.05,max(j.y,-j.y-1.1));
  vec2 g=abs(b.xz)-.14;
  float gonad=length(vec2(length(g)-.09,b.y-.17))-.022;       // four rings, as in moon jellies
  float d=min(min(bell,tent),min(arm,gonad));
  float step_=clamp(d*.6,.022,.3);
  if(d<.012){
   vec3 col=.5+.5*cos(6.283*(h+vec3(.55,.75,.95)));
   float al; vec3 e;
   if(gonad<.012){al=.3;e=col*1.3+.35;}
   else if(tent<.012){al=.3;e=col*.9;}
   else if(arm<.012){al=.12;e=col*.6+.15;}
   else{float rim=smoothstep(-.035,.0,outer);al=.035+.09*rim;e=col*(.45+.5*rim)+rim*.25+vec3(.1,.25,.3)*sat(j.y*2.);}
   e*=(.75+.6*J.z)*exp(-t*vec3(.09,.035,.02));
   acc+=tr*e*al;tr*=1.-al;
   if(first==0.&&tr<.75)first=t;
  }
  t+=step_;
 }
 return vec4(acc,tr);
}

// a whale crossing overhead from right to left, keeping pace with the camera
vec3 whalePos(){float u=T-SEC*2.;return vec3((u-17.)*1.1,6.5+sin(u*.4)*.3,u+10.5);}
float whale(vec3 p){
 vec3 q=p-whalePos();
 float far_=length(q)-6.; if(far_>.5)return far_;
 float back=sat((2.-q.x)/6.);
 q.y+=sin(q.x*.55+T*2.2)*.45*back*back;                  // the tail beats up and down
 float h=sat((q.x+4.2)/7.4),r=mix(.16,1.15,sin(h*1.9))*(1.-.25*smoothstep(.85,1.,h));
 float d=length(vec3(q.x-clamp(q.x,-4.2,3.2),q.y,q.z*1.12))-r;
 vec3 k=vec3(q.x+4.6+abs(q.z)*.35,q.y,abs(q.z)-.6);      // fluke
 d=smin(d,(length(k/vec3(.45,.09,.95))-1.)*.09,.25);
 vec3 w=vec3(q.x-.7,q.y+.55,abs(q.z)-1.35);              // long flippers, angled down and back
 w.x+=w.z*.55;w.y+=w.z*.45;
 return smin(d,(length(w/vec3(.42,.08,.95))-1.)*.08,.2)*.85;
}
vec2 reef(vec3 p){
 float g=bed(p.xz); // evaluated once: objects stand on the local floor
 vec2 res=vec2((p.y-g)*.7,23);
 if(p.y>3.4)lim=min(lim,p.y-3.2);else{ // corals: brain domes and IFS branches
  vec2 c=floor(p.xz/3.),mid=c*3.+1.5;float h=h21(c+7.),h2=h21(c.yx+31.);
  vec2 o=p.xz-mid-vec2(h-.5,h2-.5);float far_=length(o)-1.6;
  if(h<.85&&far_>.4)res.x=min(res.x,far_);else{
  vec3 q=vec3(o.x,p.y-g+.15,o.y);
  float d=9.;
  if(h<.4){
   float R_=.35+h2*.55;
   d=(length(q*vec3(1,1.3,1))-R_-.035*sin(q.x*17.)*sin(q.y*19.+q.z*7.)*sin(q.z*17.))*.5;
  }else if(h<.85){
   float b=length(q-vec3(0,.7,0))-1.3;
   if(b<.2){
    float s=1.,L=.42+.3*h2;q.xz*=rot(h*40.);
    for(int i=0;i<4;i++){
     d=min(d,seg(q,L,.13-.018*float(i))/s);
     q.y-=L;q.xz*=rot(1.7+h2);q.x=abs(q.x);
     q.xy*=rot(-.6-.05*sin(T*.8+h*30.));q*=1.3;s*=1.3;
    }
   }else d=b;
  }
  if(d<res.x){res=vec2(d,24);trap=h2;}
  }
  lim=min(lim,1.5-max(abs(p.x-mid.x),abs(p.z-mid.y))+.12);
 }
 { // kelp forest, parted along the camera corridor
  vec2 c=floor(p.xz/2.2),mid=c*2.2+1.1;float h=h21(c+91.);
  float far_=length(p.xz-mid)-.85;
  if(h>.45&&abs(mid.x)>2.5){if(far_>.3)res.x=min(res.x,far_);else{
   float y=p.y-g+.2,H=2.+5.*fract(h*7.);
   vec2 q=p.xz-mid+vec2(sin(y*1.1+T*.9+h*20.),cos(y*.8+T*.7+h*9.))*.06*y;
   q*=rot(y*.8+h*6.);
   float d=max(length(q*vec2(1,5))-.13-.05*sin(y*9.),y-H)*.2;
   if(d<res.x){res=vec2(d,25);trap=h;}
  }}
  lim=min(lim,1.1-max(abs(p.x-mid.x),abs(p.z-mid.y))+.12);
 }
 fishes(p,res);
 U(res,whale(p),29);
 return res;
}
float caustic(vec2 x){
 return pow(1.-abs(sin(vn(x+T*.35)*5.+vn(x*1.7-T*.3)*5.)),5.);
}
vec3 surface(vec3 o,vec3 d,out float t){ // water seen from below: Snell's window
 t=40.;
 vec3 c=env(d,.3);
 if(d.y<.02)return c;
 t=min((10.-o.y)/d.y,40.);
 vec2 x=(o+d*t).xz;
 float w=vn(x*.9+T*.5)+vn(x*2.3-T*.7)*.5-.75;
 float win=smoothstep(.62,.72,d.y+w*.14);
 vec3 sky=vec3(.35,.8,.9)+SUNC[6]*pow(sat(dot(d+vec3(w,0,w)*.1,normalize(SUN[6]))),60.)*2.;
 return mix(c+vec3(.0,.08,.11)*sat(w*3.),sky,win);
}

// ---- scene 7: orbital station -----------------------------------------------------
vec2 station(vec3 p){
 float bound=length(p)-5.6;
 if(bound>.5)return vec2(bound,20);
 vec3 q=p;q.xy*=rot(T*.14);
 float a=atan(q.y,q.x),r=length(q.xy);
 float edge=(.5-abs(fract(a*8.5944)-.5))*.11636*r;        // 54 hull segments: arc to the next joint
 float ring=box(vec3(r-3.3,q.z,0),vec3(.3,.38,1))-.04;
 ring=max(ring,min(.012-edge,ring+.04));                  // a shallow groove at every joint
 ring=min(ring,length(vec2(abs(r-3.3)-.34,abs(q.z)-.3))-.035); // guide rails on the rims
 vec2 sp=abs(q.xy);if(sp.x<sp.y)sp=sp.yx;                 // four spokes
 float d=min(ring,max(length(vec2(sp.y,q.z))-.09,sp.x-3.3));
 float z=q.z,hub=max(r-.55-.12*step(.6,fract(z*2.2)),abs(z)-1.5);
 d=min(d,hub);
 d=min(d,min(max(r-.76,abs(z)-.2),box(vec3(sp.x-.8,sp.y,z),vec3(.07,.15,.17)))); // the turning collar, clamps at the spokes
 float af=atan(p.y,p.x);af-=floor(af*1.2732+.5)/1.2732;   // eight ribs; the tube and its gear stand still
 d=min(d,box(vec3(r*cos(af)-.66,r*sin(af),z),vec3(.07,.045,1.35)));
 d=min(d,box(p-vec3(.82,0,-.95),vec3(.14,.2,.26))-.02);   // tanks and a mast on one side only
 d=min(d,box(p-vec3(-.8,.12,.8),vec3(.12,.12,.34))-.05);
 d=min(d,box(p-vec3(0,1.,1.2),vec3(.025,.4,.025)));
 vec2 f=abs(p.xy);
 d=min(d,box(vec3(max(f.x,f.y)-.45,min(f.x,f.y),z+2.4),vec3(.24,.025,.55))); // tail fins
 d=min(d,length(p-vec3(0,0,1.5))-.42);
 d=min(d,max(r-.03,abs(z-2.4)-.7));
 vec2 res=vec2(d*.8,20);
 vec3 w=vec3(abs(p.x)-2.3,p.y,p.z+2.6);                   // solar wings stay sun-locked
 U(res,min(box(w,vec3(1.6,.015,.75))-.01,max(length(p.yz-vec2(0,-2.6))-.06,abs(p.x)-3.9)),21);
 U(res,max(length(p.xy)-.3-(p.z+1.5)*-.12,abs(p.z+2.4)-.9),20);
 U(res,length((p-vec3(0,0,-3.35))*vec3(1,1,2.5))*.4-.136,22);
 for(int i=0;i<2;i++){
  float t=T*(i==0?.33:-.26)+float(i)*2.5,way=i==0?1.:-1.;
  vec3 o=vec3(sin(t),0,cos(t)),v=p-o*4.6-vec3(0,i==0?1.5:-1.6,0);
  if(length(v)>1.8){res.x=min(res.x,length(v)-1.6);continue;}
  vec2 r=vec2(res.x/.55,res.y);carL=1.5;
  car(vec3(dot(v,o)*way,v.y,dot(v,vec3(o.z,0,-o.x))*way)/(.55*1.35),i==0?.13:.57,r);
  res=vec2(r.x*.55,r.y);
 }
 return res;
}

// ---- scene 8: Gothic cathedral -------------------------------------------------------
// Glass after the research: Cologne's Richter window (random squares, 72 colours), its
// 14th-century King windows and 19th-century Bavarian figure windows, and Chartres-style
// medallion lancets and roses (cobalt, ruby, gold, green, violet in black lead).
const vec3 BLUE=vec3(.012,.05,.55),RUBY=vec3(.62,.008,.012),GOLD=vec3(.95,.52,.03),
 GREEN=vec3(.02,.36,.09),VIOLET=vec3(.2,.015,.36),PEARL=vec3(.7,.74,.62),SKIN=vec3(.75,.4,.24);
float arch(vec2 p,float w,float spring){ // equilateral pointed arch, sill at y=0; <0 inside
 p.x=abs(p.x);
 return max(p.y<spring?p.x-w:length(p-vec2(-w,spring))-2.*w,-p.y);
}
vec3 jewel(float h){h*=5.;return h<1.?BLUE:h<2.?RUBY:h<3.?GOLD:h<4.?GREEN:VIOLET;}
float lead(float d,float w){return smoothstep(w*.5,w,abs(d));}
// one lancet: q from the sill centre; kind 0 medallions, 1 King window, 2 Bavarian figure
vec3 lancet(vec2 q,float w,float H,float seed,int kind){
 float d=arch(q,w,H);
 if(d>-.035)return vec3(0);
 vec3 c;float l=1.;
 if(d>-.19){ // jewelled border strip
  float k=q.y*6.;c=mod(floor(k),3.)<1.?GOLD:mod(floor(k),3.)<2.?RUBY:GREEN;
  l=lead(fract(k+.5)-.5,.12)*lead(d+.19,.035);
 }else if(kind==0){
  float k=floor(q.y/1.25),y=mod(q.y,1.25)-.625;
  vec2 m=vec2(q.x,y)/(w*.82);
  float r=length(m),a=atan(m.y,m.x);
  if(r<.66){ // medallion: quatrefoil scene in a gold ring
   float f=r-.34-.14*abs(cos(a*2.));
   c=f<0.?(length(m-vec2(0,.1))<.12?SKIN:mod(k+seed,2.)<1.?GREEN:VIOLET):RUBY;
   if(r>.53){c=mod(floor(a*3.82),2.)<1.?GOLD:PEARL;l=lead(fract(a*3.82+.5)-.5,.1);}
   l*=lead(f,.04)*lead(r-.53,.035)*lead(r-.66,.045);
  }else{ // diaper ground
   vec2 g=vec2(q.x+q.y,q.x-q.y)*4.2;
   c=h21(floor(g))>.82?RUBY:BLUE;
   l=lead(min(abs(fract(g.x+.5)-.5),abs(fract(g.y+.5)-.5)),.09)*lead(r-.66,.045);
  }
 }else{
  float reg=kind==1?3.3:6.,k=floor(q.y/reg),y=mod(q.y,reg),s=seed+k*3.7;
  vec2 m=vec2(q.x,y*(kind==1?1.:.62));
  c=fract(s*.37)<.5?BLUE:RUBY;
  vec2 g=m*7.;g.x+=step(1.,mod(g.y,2.))*.5;
  l=lead(min(abs(fract(g.x+.5)-.5),abs(fract(g.y+.5)-.5)),.07);
  float cape=abs(m.x)-.2-(1.55-m.y)*.24;            // mantle
  if(max(cape,max(.3-m.y,m.y-1.55))<0.){
   c=jewel(fract(s*.61+.2));
   if(abs(m.x)<.07+.03*sin(m.y*9.+s))c=fract(s*.29)<.5?GOLD:PEARL;
   l=lead(abs(abs(m.x)-.1-.04*sin(m.y*5.+s))-.02,.02);
  }
  float head=length((m-vec2(0,1.74))*vec2(1.12,1)),halo=length(m-vec2(0,1.78));
  if(halo<.38){c=GOLD;l=lead(halo-.35,.02);}
  if(head<.23){c=SKIN;l=lead(head-.22,.025)*lead(length(vec2(abs(m.x)-.07,m.y-1.77))-.012,.022)*lead(length(vec2(m.x*.6,m.y-1.63))-.012,.02);}
  if(m.y>1.9&&m.y<2.08+.06*abs(sin(m.x*40.))&&abs(m.x)<.17){c=GOLD;l=1.;} // crown
  float gable=m.y-2.95+abs(m.x)*1.3;                // architectural canopy
  if(m.y>2.25&&abs(gable)<.16){c=gable>0.?PEARL:GOLD;l=lead(fract(m.x*9.)-.5,.1)*lead(abs(gable)-.14,.03);}
  if(m.y<.28){c=mod(floor(m.x*9.),2.)<1.?PEARL:GREEN;l=lead(m.y-.27,.03);}
  l*=lead(cape,.04);
 }
 float piece=vn(q*9.+seed)*.6+vn(q*31.)*.4;          // hand-blown glass is never even
 return c*(.45+1.1*piece)*l*smoothstep(-.035,-.06,d);
}
vec3 rose(vec2 q){ // Chartres-style wheel: hub, 12 petals, 24 roundels in stone tracery
 float r=length(q),a=atan(q.y,q.x);
 if(r>3.55)return vec3(0);
 float seg=6.2831853/12.,k=floor(a/seg+.5),b=a-k*seg;
 vec2 m=r*vec2(cos(b),sin(b));
 vec3 c;float l;
 if(r<.75){float f=r-.36-.14*cos(a*8.);c=f<0.?GOLD:RUBY;l=lead(f,.04)*lead(r-.68,.07);}
 else if(r<2.35){
  float pet=length((m-vec2(1.55,0))/vec2(.8,.34))-1.;
  c=pet<0.?(length(m-vec2(1.6,0))<.2?PEARL:mod(k,2.)<1.?BLUE:RUBY):BLUE*.7;
  vec2 g=vec2(r*4.,a*12.);
  l=lead(pet,.13)*lead(min(abs(fract(g.x)-.5),abs(fract(g.y)-.5)),.06)*lead(r-2.3,.07)*lead(r-.8,.07);
 }else{
  float s2=seg*.5,k2=floor(a/s2)+.5,b2=a-k2*s2;
  float o=length(r*vec2(cos(b2),sin(b2))-vec2(2.95,0));
  c=o<.33?(o<.14?GOLD:mod(floor(k2),2.)<1.?RUBY:GREEN):r>3.3?BLUE:vec3(0);
  l=lead(o-.33,.07)*lead(o-.14,.03)*lead(r-3.3,.05);
 }
 return c*(.5+vn(q*8.)+.4*vn(q*27.))*l*.5*2.;
}
vec3 richter(vec2 q){ // 72 colours placed by chance
 vec2 g=q/.13,id=floor(g),f=abs(fract(g)-.5);
 float n=floor(h21(id+31.)*72.);
 vec3 c=.5+.5*cos(n*2.39996+vec3(0,2.1,4.2));
 return c*c*(.12+.9*fract(n*.381))*step(max(f.x,f.y),.45);
}
vec3 domGlass(vec3 p){ // all windows, addressed by world position
 float zc=mod(p.z,4.)-2.,bay=floor(p.z/4.);
 if(p.z>47.8){ // east end: rose above five lancets
  if(p.y>9.)return rose(p.xy-vec2(0,13.2));
  float i=floor(p.x/1.5+.5);
  return abs(i)<2.5?lancet(vec2(p.x-i*1.5,p.y-2.4),.6,4.6,i+20.,0):vec3(0);
 }
 if(abs(p.x)<6.){ // clerestory: two lancets and an oculus per bay
  vec2 q=vec2(abs(zc)-.72,p.y-7.6);
  float o=length(vec2(zc,p.y-12.5));
  if(o<.5)return (o<.2?GOLD:mod(floor(atan(p.y-12.5,zc)*1.91),2.)<1.?RUBY:BLUE)*lead(o-.2,.04)*step(o,.45);
  if(p.x<0.&&mod(bay,3.)<1.)return richter(vec2(zc,p.y))*step(arch(vec2(q.x,q.y),.6,3.3),-.04);
  return lancet(q,.62,3.3,bay*2.+step(0.,zc)+(p.x>0.?0.:40.),p.x>0.?(mod(bay,2.)<1.?1:0):1);
 }
 return lancet(vec2(zc,p.y-1.4),1.05,2.4,bay*5.+step(0.,p.x),2); // aisle windows
}
// ---- the great organ: chrome facade pipes whose tops cradle the rose window ----------
// Laid out like a cathedral case: a gallery, flats of pipes with conical feet and cut mouths,
// flanked by taller towers. The heights follow a circle around the rose (centre y=13.2).
// Melody and chords are the same tables synth.h plays: a pipe shakes while its note sounds.
const int MEL[16]=int[](0xccccccc4,0x423460cc,0xddddddd5,0x534560dd,0x6ccc4dd,0x888021a2,0x610ee688,0x11164b3,0x21888880,0x42612391,0x5456ddd5,0x534560dd,0xaaa264dd,0x201234aa,0x18061aa,0x1643e688); // per 8th: scale degree, +8 = tied
const int CHORD[16]=int[](0x11131515,0x44444545,0x61212161,0x4a4a0909,0x544c4444,0x2c2c1311,0x42444a4a,0x58585252,0x15150505,0x54545858,0x61242525,0x424a0d09,0x544c4444,0x28295111,0x29294848,0x12121212); // per beat: degrees of pedal, tenor, alto as bit masks
float pipeNote; // how strongly the pipe being evaluated is sounding
void organ(vec3 p,inout vec2 res){
 float id=clamp(floor(p.x/.42+.5),-11.,11.),x=id*.42,R_=3.95;
 float top=abs(x)<R_?13.2-sqrt(R_*R_-x*x):13.2+(abs(x)-R_)*1.1+.25*mod(abs(id),2.);
 int deg=int(mod(id+21.,7.));
 float beat=T*48000./5625.,step_=mod(beat,2.),amp=0.;
 int e=int(beat/2.)&127,m=MEL[e>>3]>>(e&7)*4&15;
 if(deg==(m&7))amp=m>7?.41:exp(-step_*.45)*min(step_*8.,1.); // a tied note holds the level its attack decayed to
 e=int(beat/4.)&63;
 if((CHORD[e>>2]>>(e&3)*8+deg&1)==1)amp+=.3;
 float base=5.25,mouth=base+.85+.25*mod(abs(id),2.)*.4;
 vec3 q=vec3(p.x-x-sin(T*150.+id*2.3)*.028*amp,p.y,p.z-47.25);
 float rad=.168*(1.+.07*amp*sin(T*97.+id));
 float r=length(q.xz);
 float body=max(r-rad,max(mouth-q.y,q.y-top));
 body=max(body,-max(r-rad+.028,top-.22-q.y));                     // open top
 float fk=sat((q.y-base)/(mouth-base));
 float foot=max((r-mix(.035,rad,fk))*.9,max(base-q.y,q.y-mouth+.015));
 float d=min(body,foot);
 d=max(d,-box(q-vec3(0,mouth+.06,-rad),vec3(.105,.065,.07)));       // the mouth
 d=min(d,box(q-vec3(0,mouth+.14,-rad+.016),vec3(.11,.016,.03)));  // upper lip
 if(d<res.x){res=vec2(d,42);pipeNote=amp;}
 lim=min(lim,abs(.21-abs(p.x-x))+.035);   // abs: beside the last pipe it must not turn negative
 // gallery, case posts, crown mouldings
 float wood=box(p-vec3(0,4.85,47.2),vec3(5.35,.4,.75))-.02;
 wood=min(wood,box(vec3(abs(p.x)-5.12,p.y-9.7,p.z-47.25),vec3(.17,4.6,.2))-.02);
 wood=min(wood,box(vec3(abs(p.x)-2.4,p.y-3.9,p.z-47.6),vec3(.14,.7,.35)));   // corbels
 // dark backing panel, cut to the same circle, so the chrome stands out
 wood=min(wood,max(box(p-vec3(0,9.7,47.75),vec3(5.2,4.6,.08)),R_+.12-length(vec2(p.x,p.y-13.2))));
 U(res,wood,43);
 float gold=box(vec3(p.x,abs(p.y-4.85)-.4,p.z-46.42),vec3(5.4,.045,.045));
 gold=min(gold,box(vec3(mod(p.x,.6)-.3,p.y-4.85,p.z-46.44),vec3(.05,.22,.02))+step(5.2,abs(p.x)));
 gold=min(gold,length(vec3(abs(p.x)-5.12,p.y-14.55,p.z-47.25))-.24);
 U(res,gold,13);
}
// ---- the choir: red cassocks, draped white surplices, ruffs, music books. bake.frag made the volumes ----
layout(binding=4) uniform sampler3D BODY; // r linen, g wool, a black
layout(binding=5) uniform sampler3D HEAD; // 0-7 heads (r skin, g hair, b linen, a wool), 8 hands and book, 9 the conductor's forearm
vec3 figP;float figH;int figK,figC; // of the last map() sample: place inside its volume, person, volume (-1 to -3 bodies), material
// box lo..lo+size holds volume k of the atlas; o = distance to the box, valid when that is all there is to know
void part(vec3 p,vec3 lo,vec3 size,int k,float h,float scale,inout vec2 res){
 vec3 u=(p-lo)/size,v=clamp(u,.006,.994);
 float o=length((u-v)*size)*scale;
 if(o>.05||o>res.x){lim=min(lim,max(o,.05));return;}   // bounds go to lim: as distances they would darken ao()
 vec4 t=k<0?texture(BODY,vec3(v.xy,(v.z-float(k+1))/3.)):texture(HEAD,vec3(v.xy,(v.z+float(k))/10.));
 int c=t.x<t.y?0:1;if(t.z<t[c])c=2;if(t.w<t[c])c=3;
 float d=t[c]*scale;if(o>0.)d=length(vec2(max(d,0.),o));
 if(d<res.x){res=vec2(d,46);figP=p;figH=h;figK=k;figC=c;}
}
// feet at the origin, facing -z
void person(vec3 q,int b,int k,float h,float size,inout vec2 res){
 float o=length(max(abs(q-vec3(0,.86,-.04)*size)-vec3(.46,.88,.42)*size,0.));
 if(o>.12){lim=min(lim,o);return;}
 q/=size;float young=k<3?1.14:1.,breath=sin(T*1.5+h*6.);
 vec3 p=q;p.xz/=1.+.012*breath*smoothstep(.9,1.2,q.y);
 if(fract(h*5.)<.5&&b<2)p.x=-p.x;
 part(p,vec3(-.46,0,-.44),vec3(.92,1.48,.72),-1-b,h,size,res);
 // the head nods and turns over its neck: down to the book, up to the conductor
 p=q-vec3(0,1.49,.025);
 float up=smoothstep(-.3,.3,sin(T*.45+h*40.));
 if(b<2){p.yz*=rot(.1-.24*up+.03*breath);p.xz*=rot((fract(h*9.)-.5)*.5+.08*sin(T*.7+h*20.));}
 else p.yz*=rot(-.06+.05*sin(T*3.35));
 p=p/young+vec3(0,-.11,.02);
 float jaw=k<7?.004+.012*abs(sin(T*1.7+h*3.))*(.6+.4*sin(T*4.19+h*2.)):0.;
 if(p.z<.0)p.y+=jaw*sat((-.0705-p.y)/(jaw+.006))*smoothstep(-.02,-.05,p.z)*smoothstep(-.18,-.125,p.y);
 part(p,vec3(-.135,-.215,-.155),vec3(.27,.36,.3),k,h,size*young,res);
 if(b<2){
  p=q-vec3(0,1.255+.035*float(b),-.4);p.yz*=rot(.15*sin(h*30.)-.3);
  part(p,vec3(-.19,-.18,-.05),vec3(.38,.32,.15),8,h,size,res);
  float leaf=fract(T*.05+h*7.)*20.;
  if(leaf<1.){ // turning a page
   p.z-=.012;p.xz*=rot(.25+2.64*smoothstep(0.,1.,leaf));p.x-=.077;p.z-=.012*sin(p.x*40.);
   float d=box(p,vec3(.075,.108,.0015))*.8*size;
   if(d<res.x){res=vec2(d,46);figP=p;figH=h;figK=8;figC=2;}
  }
 }else{ // beating time
  p=q-vec3(.33,1.2,-.13);p.xy*=rot(-.1+.16*sin(T*3.35));p.yz*=rot(-.45+.13*sin(T*6.7));
  part(p,vec3(-.11,-.05,-.11),vec3(.22,.5,.22),9,h,size,res);
 }
}
// two curved groups on either side of the conductor, everyone facing them: boys in front, grown-ups behind
void singers(vec3 p,vec2 v,float row,inout vec2 res){
 float R_=2.2+.85*row,step_=.29-.044*row,l=length(v);
 float o=max(max(abs(l-R_)-.52,p.y-1.55-.35*row),-v.y-.9);
 if(o>.1){lim=min(lim,o);return;}
 float a=atan(v.x,v.y)/step_,i=sign(a)*clamp(floor(abs(a)+.5),1.,5.+2.*row);
 float h=h21(vec2(i,row*7.+3.)),th=(i+.1*(fract(h*17.)-.5))*step_;
 vec2 e=vec2(sin(th),cos(th));
 vec3 q=vec3(dot(v,vec2(e.y,-e.x)),p.y,dot(v,e)-R_-.16*(fract(h*29.)-.5));
 q.xz*=rot((fract(h*13.)-.5)*.4);
 q.x+=sin(T*.9+h*6.)*.012*q.y;                              // a slight sway as they sing
 lim=min(lim,abs(sin(step_*(abs(abs(a)-abs(i))-.5)))*l+.03);
 int n=int(abs(i)*2.+step(0.,i));
 person(q,n&1,row<1.?n%3:3+n%4,h,row<1.?.76+.1*fract(h*7.):.95+.1*fract(h*7.),res);
}
void choir(vec3 p,inout vec2 res){
 vec2 v=p.xz-vec2(0,39.9);
 person(vec3(-v.x,p.y,-v.y),2,7,.35,1.06,res);              // the conductor, their back to us
 singers(p,v,0.,res);
 singers(p,v,1.,res);                                      // two calls: as a loop the back row went missing
}
Mat vestment(inout vec3 n){
 Mat m=Mat(vec3(.7,.68,.65),vec3(0),0.,.85,0.,0.);
 int k=figK,c=figC;vec3 q=figP;float r=fract(figH*13.)*(k==4?.7:1.),x=abs(q.x);
 const vec3 WOOL=vec3(.15,.005,.015);
 if(c==1||c==3)m.alb=WOOL;
 if(k<0){
  if(c==3)m.alb=vec3(.008);
  if(c==1&&k==-3&&q.y>.6){m.alb=vec3(.42,.007,.012);m.rough=.5;}
  if(c==3&&q.y<.2)m.rough=.3;
  return m;
 }
 if(k==8&&c>0){
  if(c==1){ // the cover: teal with a white title block, or red
   m.alb=fract(figH*23.)<.8?vec3(.008,.085,.1):vec3(.35,.015,.012);m.rough=.4;
   if(abs(q.y-.045)<.014||abs(q.y-.02)<.004)m.alb=vec3(.7);
  }else if(x>.012&&x<.15&&abs(q.y)<.1&&fract(q.y*50.)<.45)m.alb*=.45+.4*step(.4,vn(q.xy*vec2(330,50)));
  return m;
 }
 if(c==0){ // skin
  m.alb=mix(vec3(.62,.36,.26),vec3(.3,.15,.09),pow(fract(figH*3.),4.))*(.92+.16*vn(q.xy*90.));m.rough=.5;m.sss=.35;
  if(k<8){
   float lip=length(vec2(max(x-.009,0.),(q.y+.0705)*1.1));
   vec3 brown=mix(vec3(.02,.012,.008),vec3(.25,.13,.05),step(r,.3));
   m.alb*=mix(vec3(1),vec3(1.05,.72,.7),exp(-dot(q.xy-vec2(sign(q.x)*.042,-.032),q.xy-vec2(sign(q.x)*.042,-.032))*2500.)*.6); // cheeks
   if(q.z<-.04){
    m.alb*=mix(vec3(1),vec3(.9,.5,.5),smoothstep(.0125,.009,lip));
    if(q.z>-.083&&lip<.011)m.alb=vec3(.05,.006,.008);      // open mouth
    vec2 e=vec2(x-.031,q.y);
    m.alb=mix(m.alb,brown,.75*smoothstep(.0045,.002,abs(e.y-.0235+e.x*e.x*9.))*smoothstep(.021,.016,abs(e.x)));
    float eye=length(e*vec2(.62,1.));
    if(eye<.0078){ // lid, lashes, and a slit of the eye below
     float s=e.y+.001+e.x*e.x*10.;
     m.alb=s>.0025?m.alb*.8:s>0.?vec3(.02):length(e+vec2(0,.003))<.0055?vec3(.03,.025,.02):vec3(.55);
     if(s<.0025)m.rough=.15;
    }
   }
  }
 }
 if(c==1){ // hair
  m.alb=(r<.3?vec3(.36,.2,.07):r<.75?vec3(.075,.035,.015):k==5?vec3(.25):vec3(.012))*(.55+.9*vn(vec2(atan(q.x,q.z)*40.,q.y*30.)));m.rough=.45;
  if(k==7)m.alb*=vec3(1.3,1.,.8);
 }
 if(c==3&&k<8&&q.y>-.09){m.alb=vec3(.012);m.rough=.2;}      // spectacles
 return m;
}
vec2 dom(vec3 p){
 vec2 res=vec2(p.y,30);
 float x=abs(p.x),zc=mod(p.z,4.)-2.;
 if(x<3.8&&p.z>35.&&p.z<43.2&&p.y<4.){          // around the choir the church is just a distance to its nearest wall
  lim=min(4.15-x,min(43.6-p.z,p.z-34.6));choir(p,res);return res;
 }
 vec2 q=vec2(x-4.8,abs(zc)-2.);                       // clustered piers
 float pier=length(q)-.34-.14*smoothstep(.7,.3,p.y)-.07*smoothstep(.3,.0,abs(p.y-5.9));
 pier=min(pier,min(length(vec2(abs(q.x)-.36,q.y)),length(vec2(q.x,abs(q.y)-.36)))-.12);
 U(res,max(pier,p.y-13.6),31);
 float wall=abs(x-4.93)-.2;                           // nave wall: arcade, triforium, clerestory
 wall=max(wall,-arch(vec2(zc,p.y),1.55,3.2));
 wall=max(wall,-arch(vec2(mod(zc,.8)-.4,p.y-6.35),.24,.55));
 float clere=min(arch(vec2(abs(zc)-.72,p.y-7.6),.62,3.3),length(vec2(zc,p.y-12.5))-.5);
 wall=max(wall,-max(clere,x-4.95));                   // recessed panes
 wall=min(wall,max(abs(x-4.73)-.12,abs(p.y-7.45)-.09)); // string course
 U(res,max(wall,p.y-18.),31);
 U(res,max(abs(clere-.1)-.08,abs(x-4.73)-.07)-.015,31);
 U(res,max(abs(arch(vec2(zc,p.y-1.4),1.05,2.4)-.1)-.08,abs(x-8.6)-.07)-.015,31);
 float east=min(length(p.xy-vec2(0,13.2))-3.55,max(arch(vec2(mod(p.x+.75,1.5)-.75,p.y-2.4),.6,4.6),abs(p.x)-3.75));
 U(res,max(abs(east-.1)-.08,abs(p.z-48.)-.07)-.015,31);
 U(res,8.6-x,31);
 U(res,max(5.-x,abs(p.y-6.3)-.15),31);                 // aisle roof
 float v=6.8-length(vec2(x+2.,max(p.y-13.,0.)));       // pointed vault with ribs
 float rib=min(min(abs(abs(zc)-x*.4167),abs(abs(zc)-2.)),x);
 float shell=max(v,13.-p.y)*.85;               // ribs: separate solids, as in the hall
 U(res,min(shell,max(rib*.9-.08,shell-.15)),31);
 U(res,48.-p.z,31);
 if(p.z>45.8&&abs(p.x)<5.6)organ(p,res);else res.x=min(res.x,max(45.9-p.z,abs(p.x)-5.5));
 if(p.y<1.6&&p.z<34.8){ // pews
  // each part repeats around its own centre: as one group, the next bench's backrest could be
  // nearer than the returned distance, and rays stepped through it (flickering holes)
  float bx=x-2.15;
  float d=min(box(vec3(bx,p.y-.48,mod(p.z,1.4)-.7),vec3(1.45,.04,.2)),            // seat
              box(vec3(bx,p.y-.72,mod(p.z+.22,1.4)-.7),vec3(1.45,.32,.035)));     // backrest
  d=min(d,box(vec3(abs(bx)-1.45,p.y-.5,mod(p.z+.05,1.4)-.7),vec3(.05,.5,.26)));   // ends
  U(res,d,32);
 }else if(p.z<34.8)res.x=min(res.x,p.y-1.45);
 lim=min(lim,max(max(abs(p.z-41.)-2.2,x-3.7),.05));       // the choir's box
 // altar, reredos and candles
 U(res,min(box(p-vec3(0,.2,44.6),vec3(3.2,.2,.9)),box(p-vec3(0,1.,44.2),vec3(1.6,.6,.55))),31);
 U(res,box(p-vec3(0,1.72,44.2),vec3(1.7,.12,.6)),13);
 vec3 k=p-vec3(clamp(floor(p.x/.55+.5),-3.,3.)*.55,2.2,44.);
 U(res,max(length(k.xz)-.035,abs(k.y)-.35),32);
 U(res,length((k-vec3(0,.44,0))*vec3(1,.55,1))-.045,33);
 return res;
}

// ---- scene 9: pink liquid metal, the title rising out of it -------------------------
// every letter has its own offset: it rises along the italic slant (so the slanted slab that
// holds it never changes), then keeps floating on its own. "Pinke" comes first.
vec3 LO[13];
float letterStart(int i){return i<5?3.+.7*float(i):8.6+.6*float(i-5);}
void setLetters(){
 float u=T-SEC*9.;
 for(int i=0;i<13;i++){
  float t=letterStart(i),amp=mix(.11,.03,smoothstep(14.,25.,u));
  float y=(i<5?1.1:.9)-(i<5?5.9:3.6)*(1.-smoothstep(t,t+5.,u))+sin(u*2.1+float(i)*2.4)*amp;
  LO[i]=vec3(.18*y,y,sin(u*1.3+float(i)*1.9)*amp*2.);
 }
}
const float CUT[11]=float[](-2.19,-1.55,-.06,1.445,-2.83,-1.39,-.8,-.23,1.24,2.68,3.29);
float word(vec3 p,int row){
 float c=p.x-.18*(p.y-.15),lo=9.,hi=9.;
 int i=row*5;
 for(int k=row*4;k<4+row*7;k++){
  if(c>CUT[k]){i++;lo=c-CUT[k];}else{hi=CUT[k]-c;break;}
 }
 float wet=1.-smoothstep(letterStart(i),letterStart(i)+6.,T-SEC*9.);
 vec3 q=p-LO[i];
 vec2 size=vec2(10.4,7.2),uv=(q.xy-vec2(-5.2,-.4))/size;
 vec2 t=textureLod(X,clamp(uv,0.,1.),0.).rg;
 float d=(row==0?t.r:t.g)+length((uv-clamp(uv,0.,1.))*size);
 d=max(d,.046+.03*wet-min(lo,hi));                 // keep slivers of the neighbour out
 // chiselled profile: the faces rise to a ridge along each stroke
 float z=abs(q.z)-.14-min(max(-d,0.),.24)*.9;
 return min(max(d,z*.6)-.02-.03*wet,min(lo,hi)+.09)*.75; // neighbours start beyond the slab
}
// light oil: a tether to the pool while a letter emerges, then beads that sag, neck and fall
const vec3 DR[17]=vec3[](vec3(-3.55,2.51,0),vec3(-1.46,2.51,1),vec3(-.86,2.51,2),vec3(.06,2.51,2),vec3(.65,2.51,3),
 vec3(1.6,2.51,3),vec3(2.48,2.51,4),vec3(-4,.15,5),vec3(-3.1,.15,5),vec3(-2.1,.15,6),vec3(-1.1,.15,7),
 vec3(-.52,.15,8),vec3(.05,.15,9),vec3(.95,.15,9),vec3(2,.15,10),vec3(2.95,.15,11),vec3(4,.15,12));
float drips(vec3 p){
 int j=0;float best=1e9;
 for(int k=0;k<17;k++){float e=abs(p.x-DR[k].x-LO[int(DR[k].z)].x);if(e<best){best=e;j=k;}}
 vec3 o=LO[int(DR[j].z)];
 float y0=DR[j].y+o.y+.05,u=T-SEC*9.;
 if(y0<.1)return 9.;
 vec3 s=p-vec3(DR[j].x+o.x,0,o.z);
 float d=9.,a=smoothstep(.2,1.8,y0),h=fract(float(j)*.618);
 if(a<1.&&u<letterStart(int(DR[j].z))+5.)
  d=length(s-vec3(0,clamp(s.y,0.,y0),0))-.11*(1.-a)*(1.-.65*sin(sat(s.y/y0)*3.14159))-.014;
 float per=1.5+h,q=fract(u/per+h*7.),g=min(q/.6,1.),t=max(q-.6,0.)*per;
 float len=(.08+.55*g*g)*max(1.-t*7.,0.);          // the filament, snapping back once it breaks
 float yy=clamp(s.y,y0-len,y0),r=mix(.062,.022,g)*(1.-.35*sin(sat((y0-yy)/(len+.001))*3.14159));
 d=min(d,length(s-vec3(0,yy,0))-r);
 vec3 b=s-vec3(0,y0-.08-.55*g*g-.6*t-5.*t*t,0);    // the bead, then the falling drop
 b.y/=1.25+t;
 return smin(d,length(b)-(.055+.055*g),.05)*.8;
}
vec2 pinkPool(vec3 p){
 float u=T-SEC*9.;
 float r=length(p.xz);
 float h=sin(p.x*1.4+T*1.6)*sin(p.z*1.8-T*1.1)*.07+sin(dot(p.xz,vec2(2.6,3.3))+T*2.1)*.022
        +sin(r*6.-T*5.)*.05*exp(-r*.3)*(.5+J.z);
 vec2 res=vec2((p.y-h)*.85,34);
 // away from the title only its bounding box counts: the slab limits would stall the march there
 float l=length(max(vec3(abs(p.x)-5.8,p.y-6.8,abs(p.z)-.7),0.))+.1;
 if(l<.4)l=smin(min(word(p,0),word(p,1)),drips(p),.06);
 vec3 k=p-vec3(1.1*(20.5-u),h*.8-.05,1.8);             // a rubber duck, of course: it swims across from the right
 float q=length(k)-1.75;
 if(q>.3)res.x=min(res.x,q);else{
  k=vec3(k.z,k.y,-k.x)/1.35;k.xy*=rot(h*2.);
  vec3 e=k-vec3(0,.76,.28);e.xz*=rot(-1.5*smoothstep(18.7,19.6,u)*(1.-smoothstep(21.8,22.7,u))); // the head turns our way
  q=smin((length((k-vec3(0,.2,-.05))/vec3(.44,.32,.62))-1.)*.32,length(e)-.29,.08);
  q=smin(q,length(k-vec3(0,.48,-.62))-.07,.25);
  float beak=(length((e-vec3(0,-.04,.3))/vec3(.15,.05,.16))-1.)*.05;
  bool wink=e.x>0.&&abs(u-21.)<.25&&abs(e.y-.08)>.016;   // its left eye
  trap=beak<q?1.:length(vec3(abs(e.x),e.yz)-vec3(.12,.08,.24))<.065&&!wink?2.:0.;q=min(q,beak)*1.08;
  if(q<res.x)res=vec2(q,36);
 }
 float k2=.1+.3*(1.-smoothstep(10.,24.,u));          // meniscus: gooey while emerging
 if(l<res.x)res.y=35.;
 res.x=smin(res.x,l,k2);
 return res;
}

vec2 map(vec3 p){
 lim=1e9;
 if(S==0)return bulb(p);
 if(S==1)return grove(p);
 if(S==2)return city(p);
 if(S==3)return race3(p);
 if(S==4)return cathedral(p);
 if(S==6)return reef(p);
 if(S==7)return station(p);
 if(S==8)return dom(p);
 if(S==9)return pinkPool(p);
 return core(p);
}

// ---- tracing helpers -----------------------------------------------------------------
int steps;
vec2 march(vec3 ro,vec3 rd,float tmax,int n){
 // over-relaxed sphere tracing (Keinert 2014): a long step is kept only if the two
 // empty spheres still overlap, otherwise it is taken back. Same hits, fewer steps.
 gDir=rd;float t=.02,prev=0.,len=0.,w=1.,W=S==0?1.:1.6;
 for(steps=0;steps<n;steps++){
  vec2 h=map(ro+rd*t);
  float r=min(h.x,lim);
  if(w>1.&&abs(r)+prev<len){t-=len-len/w;len=0.;w=1.;continue;}
  if(abs(h.x)<.0006*t*(S==0?.6:S==3?1.6:1.)*gPix)return vec2(t,h.y);
  w=W;len=r*w;prev=abs(r);t+=len;
  if(t>tmax&&w>1.){t-=len-r;len=r;w=1.;}
  if(t>tmax)return vec2(tmax,0);
 }
 vec2 h=map(ro+rd*t);
 return vec2(t,h.x<(S==2?.004:.02)*t?h.y:0.);
}
vec3 normal(vec3 p,float t){
 vec2 e=vec2(1,-1)*max(.0006*t,.0002)*gPix;
 return normalize(e.xyy*map(p+e.xyy).x+e.yyx*map(p+e.yyx).x+e.yxy*map(p+e.yxy).x+e.xxx*map(p+e.xxx).x);
}
float shadow(vec3 p,vec3 L,float tmax){ // SDF soft shadow with penumbra estimate
 gDir=L;float r=1.,t=.02+.03*gJit;
 for(int i=0;i<(S==3?16:S==6?24:40)&&t<tmax;i++){
  float h=map(p+L*t).x;
  r=min(r,10.*h/t);
  if(r<.005)break;
  t+=clamp(min(h,lim),S==3?.07:S==6?.045:.02,S==3?1.2:.6);
 }
 r=sat(r);return r*r*(3.-2.*r);
}
float ao(vec3 p,vec3 n){
 float o=0.,s=1.,k=S==0?.35:1.;
 for(int i=1;i<=(S==3?3:5);i++){float h=.07*float(i)*k;o+=(h-(S==8?min(map(p+n*h).x,h):map(p+n*h).x))/k*s;s*=.7;}  // scene 8: choir volumes keep silent from afar
 return sat(1.-1.7*o);
}

// ---- materials -----------------------------------------------------------------------
float masonry(vec3 p){ // ashlar blocks with mortar joints and tool marks
 float u=p.z+p.x*.7,row=floor(p.y*2.2);
 vec2 g=abs(fract(vec2(u*1.1+row*.47,p.y*2.2))-.5);
 return smoothstep(.5,.43,max(g.x,g.y))*.018+vn(vec2(u,p.y)*13.)*.006+vn(vec2(u,p.y)*47.)*.0015;
}
vec3 relief(vec3 p,vec3 n){
 vec3 a=normalize(cross(n,abs(n.y)<.9?vec3(0,1,0):vec3(1,0,0))),b=cross(n,a);
 float h=masonry(p),e=.008;
 return normalize(n-(a*(masonry(p+a*e)-h)+b*(masonry(p+b*e)-h))/e/(1.+gT*.12));
}
Mat material(float id,vec3 p,inout vec3 n){
 Mat m=Mat(vec3(.5),vec3(0),0.,.5,0.,0.);
 int k=int(id);
 if(k==1){
  map(p);
  vec3 c=.5+.5*cos(vec3(0,.8,1.7)+trap*4.+bulbC.y*3.);
  m.alb=c*c*.7+.03;m.rough=.28;m.metal=.35;m.film=sat(1.-bulbC.x*1.5);m.sss=.3;
  m.emi=vec3(2.5,.7,.2)*pow(sat(1.-bulbC.z*9.),3.)*(.4+2.*J.z);
 }else if(k==2){
  float f=vn(p.xz*5.)*.5+vn(p.xz*23.)*.5;
  m.alb=mix(vec3(.015,.04,.03),vec3(.05,.12,.08),f);m.rough=.8;
  m.emi=vec3(.1,1,.7)*step(.86,vn(p.xz*14.))*step(.55,vn(p.xz*1.3))*.8;
 }else if(k==3){
  vec2 w=p.xz*2.;
  vec2 g=vec2(vn(w+T*.3)-vn(w*1.7-T*.2+5.),vn(w.yx-T*.25)-vn(w.yx*1.9+T*.3));
  n=normalize(vec3(g.x*.07,1,g.y*.07));
  m.alb=mix(vec3(.002,.012,.02),vec3(.03,.13,.11),exp(min(ground(p.xz),0.)*7.));m.rough=.025;
 }else if(k==4||k==5){
  map(p);
  float h=trap;
  vec3 c=.5+.5*cos(6.283*(h*.8+vec3(.55,.75,.95)));
  m.alb=c*.55;m.rough=.35;m.sss=1.;
  float spots=smoothstep(.72,.8,vn(p.xz*7.+h*30.));
  if(k==4)m.emi=c*spots*(1.+2.*J.z);
  else{m.alb=c*.25+.1;m.emi=c*(.12+.2*J.z)*smoothstep(0.,3.,p.y+1.);}
 }else if(k==6){
  float w=vn(p.xz*.7)*.7+vn(p.xz*5.)*.3;
  m.alb=vec3(.025);m.rough=mix(.03,.5,smoothstep(.42,.6,w));m.metal=.3;
  vec2 g=abs(p.xz-8.*floor(p.xz/8.+.5));
  m.emi=vec3(1,.45,.1)*smoothstep(.04,.02,abs(g.x-.04))*step(.5,fract(p.z*.6))*.5;
 }else if(k==7||S==3&&k==52){
  const float B=S==3?24.:8.;
  vec2 c=floor(p.xz/B),q=p.xz-c*B-B*.5;
  float h=h21(S==3?c*2.+step(0.,q):c);
  float u=abs(n.x)>abs(n.z)?q.y:q.x;
  vec2 W=vec2(2.6,2.5);
  if(S==3)W=vec2(1.2+fract(h*7.),.72);
  vec2 g=vec2(u*W.x,p.y*W.y),f=fract(g);
  float r=h31(vec3(floor(g),h*91.));
  if(S==3)r=g.y<1.?.6+.4*r:r*(.8+.25*fract(h*5.));                                          // shops below, few lights above
  float win=step(.1,f.x)*step(f.x,.9)*step(.2,f.y)*step(f.y,.85)*step(abs(n.y),.5);
  float top=1e3;
  if(S!=3){top=4.+20.*h*h+3.*h21(c.yx);if(p.y>top+.2)top*=1.22;win*=step((floor(g.y)+.85)/W.y,top-.3);} // whole rows only, under a solid attic
  m.alb=mix(vec3(.09,.1,.12),vec3(.02,.03,.05),win);if(p.y>top-.16)m.alb=vec3(.3,.24,.2);m.metal=mix(.1,.85,win);m.rough=mix(.5,.08,win);
  if(win>0.){ // intersect the view ray with a virtual room behind the pane
   bool sx=abs(n.x)>abs(n.z);
   vec3 rdl=vec3(sx?gRd.z:gRd.x,gRd.y,max(-dot(gRd,n),.05));
   vec3 size=vec3(1./W,S==3?1.8:.45),o=vec3(f*size.xy,0);
   vec3 tt=(step(0.,rdl)*size-o)/(rdl+1e-5);
   float th=min(tt.x,min(tt.y,tt.z));
   vec3 q=(o+rdl*th)/size;
   float shade_=th==tt.z?.55+.45*step(.35,q.y)*(1.-.7*step(.55,h31(vec3(floor(g),7)))*step(abs(q.x-.5),.22)*step(q.y,.62))
     :th==tt.y?(rdl.y>0.?1.1+2.5*step(length(q.xz-.5),.18):.22):.4;
   shade_*=1.-.4*q.z;
   vec3 lamp=(S==3?fract(r*13.)>.86:r>.9)?vec3(.4,.8,S==3?.9:1.6):vec3(1.5,.85,.35);
   m.emi=step(.68,r)*lamp*(.6+fract(r*37.))*shade_*1.3+(1.-step(.68,r))*vec3(.012,.016,.028)*shade_;
   if(fract(r*11.)>.8)m.emi*=.45+.55*step(.45,fract(q.y*14.)); // blinds
  }else n=normalize(n+vec3(0,(smoothstep(.12,0.,f.y)-smoothstep(.88,1.,f.y))*.5,0));
  if(S==3){
   vec2 e=vec2(p.x*n.z-p.z*n.x,p.y);                                                         // as read from the street
   m.emi*=g.y<1.?.8:.3+.5*fract(r*37.);
   if(win==0.){m.alb=mix(vec3(.2,.1,.07),vec3(.22,.2,.18),step(.4,fract(h*3.)))*(.6+.5*vn(e*3.)+.3*vn(e*17.));m.metal=0.;m.rough=.8;}
   float k=floor(e.x*.22),b=h21(vec2(k,h));
   if(abs(p.y-1.42)<.15&&b>.35&&n.y<.5)m.emi=(.5+.5*cos(b*60.+vec3(0,2,4)))*(.4+2.4*step(.45,vn(vec2(e.x*9.,p.y*4.)))*step(.12,fract(e.x*.22)));
   if(fract(h*23.)<.25&&n.y<.5&&p.y>5.){                                                     // the title on a tower
    e=vec2(mod(e.x+24.,16.)-8.,p.y-9.)/.42+vec2(-.2,2.6);
    vec2 t=textureLod(X,(e-vec2(-5.2,-.4))/vec2(10.4,7.2),0.).rg;float d=max(abs(e.x+.2)-5.9,abs(e.y-2.7)-3.9);
    if(d<0.){m.alb=vec3(.01);m.emi=vec3(1.,.04,.4)*(3.*smoothstep(.05,-.05,min(t.r,t.g))+.12)+vec3(.3,1.4,2.)*2.*step(-.2,d);}
   }
  }
  if(h>.7)m.emi+=(.5+.5*cos(h*40.+vec3(0,2,4)))*smoothstep(.09,.03,abs(abs(u)-1.9))*(1.5+3.*J.z)*step(abs(n.y),.5);
 }else if(k==40||k==41){map(p);return carPaint(id);}
 else if(S==3&&k>=50){if(k==57)map(p);return raceMat(k,p,n);}
 else if(k==10){
  vec2 g=floor(p.xz*.75);
  float v=vn(p.xz*1.5+vn(p.xz*3.)*3.);
  m.alb=mix(vec3(.04,.035,.035),vec3(.45,.4,.34),mod(g.x+g.y,2.))*(.7+.6*smoothstep(.4,.5,v)*smoothstep(.6,.5,v));
  m.rough=.07;m.metal=.15;
  n=normalize(n+vec3(vn(p.xz*2.3)-.5,0,vn(p.xz*2.3+7.)-.5)*.012); // worn slabs
 }else if(k==11){
  float f=vn(p.zy*6.+p.x*3.)*.5+vn(p.xz*19.+p.y*17.)*.5;
  m.alb=vec3(.38,.31,.24)*(.7+.5*f);m.rough=.65;n=relief(p,n);
 }else if(S==4&&k==12){
  float w=window_(p.y,p.z);
  m.alb=vec3(.3,.24,.19);m.rough=.7;
  if(abs(n.x)>.7&&abs(p.x)<8.1)n=relief(p.zyx,n.zyx).zyx;
  if(abs(p.x)>8.1){                                        // the glazing at the back of the reveal
   m.alb=vec3(.02);m.rough=.2;
   m.emi=hallGlass(p.y,p.z)*w*(p.x>0.?2.2:.5);
  }
 }else if(k==13){m.alb=vec3(1,.72,.35);m.metal=1.;m.rough=.18;m.emi=vec3(1,.5,.15)*J.z*.25;}
 else if(k==44){m.alb=p.x>0.?vec3(.6,.5,.36):vec3(.012);m.rough=.12;}
 else if(k==14){
  float r=length(p.xz);
  m.alb=vec3(.03);m.metal=.8;m.rough=.06+.25*step(.9,fract(r*2.));
  float ring=smoothstep(.06,.0,abs(fract(r*.35-T*.533)-.5));
  m.emi=(.5+.5*cos(r*.5+vec3(0,2,4)))*ring*(.15+2.5*J.z)*exp(-r*.07);
 }else if(k==15){m.alb=vec3(.55,.57,.62);m.metal=1.;m.rough=.22;m.film=.8;}
 else if(k==16){m.emi=vec3(8,3.5,1.5)*(.6+2.*J.z);}
 else if(k==17){m.alb=vec3(.9);m.metal=1.;m.rough=.05;}
 else if(S==7&&k==20){
  vec3 q=p;if(abs(p.z)<.21||abs(p.z)<.45&&length(p.xy)>.8)q.xy*=rot(T*.14); // the turning parts carry their pattern
  float a=atan(q.y,q.x),r=length(q.xy);
  vec2 g=floor(vec2(a*14.,q.z*9.+r*3.));
  float h=h21(g);
  m.alb=vec3(.55,.57,.6)*(.55+.45*h);m.metal=.85;m.rough=.22+.3*h21(g+9.);
  if(h>.93)m.alb=vec3(.8,.35,.08);
  vec2 w=fract(vec2(a*38.197,q.z*7.));
  m.emi=vec3(1.6,1.1,.6)*step(.55,h21(floor(vec2(a*38.197,q.z*7.))))*step(.25,w.x)*step(w.x,.75)*step(.3,w.y)*step(w.y,.7)*step(3.,r)*step(abs(q.z),.36);
  m.emi+=vec3(6,.3,.2)*step(length(vec2(fract(a*.6366+.5)-.5,q.z)),.05)*step(3.5,r)*(.3+J.z);
  if(abs(r-3.3)<.3&&q.z<-.39){                             // rear faces: the station's name
   const int NAME[54]=int[](0,1,2,3,4,-1,5,4,1,6,7,4,1,8,-1,9,10,11,12,4,-1,9,8,11,8,1,13,2,-1,1,14,-1,
                            15,16,17,1,8,-1,18,14,-1,19,4,1,2,4,-1,20,13,14,-1,-1,-1,-1);
   int c=NAME[int(mod(floor(a*8.5944),54.))];
   m.alb=vec3(.035,.03,.045);m.metal=.6;m.rough=.35;m.emi=vec3(0);
   if(c>=0){
    // seen from behind, screen right is increasing angle and up is outwards; glyphs are a bit condensed
    float ink=smoothstep(.008,-.008,glyph(c,vec2((fract(a*8.5944)-.5)*.384/.0032,-(r-3.3)/.0041)));
    m.alb=mix(m.alb,vec3(1,.08,.45),ink);m.emi=vec3(2.4,.04,1.)*ink;
   }
  }
 }else if(k==21){
  vec2 g=abs(fract(vec2(p.x*5.,p.z*5.))-.5);
  float line=step(.45,max(g.x,g.y));
  m.alb=mix(vec3(.02,.035,.12),vec3(.6,.45,.2),line);m.metal=.9;m.rough=mix(.12,.35,line);m.film=.25;
 }else if(k==22){m.emi=vec3(.6,2.2,6)*(1.+2.*J.z);}
 else if(k==23){
  float v=vn(p.xz*26.)*.4+vn(p.xz*3.)*.6;
  m.alb=vec3(.32,.27,.18)*(.6+.7*v);m.rough=.85;
 }else if(k==24){
  map(p);
  vec3 c=.5+.5*cos(6.283*(trap+vec3(0,.3,.55)));
  m.alb=c*c*.7+.04;m.rough=.55;m.sss=.6;
  m.emi=c*smoothstep(.7,.85,vn(p.xy*11.+p.z*7.))*(.25+J.z);
 }else if(k==25){m.alb=vec3(.14,.32,.04);m.rough=.45;m.sss=1.;}
 else if(k==28){map(p);return fishSkin();}
 else if(k==29){ // whale: dark back, pale grooved belly
  vec3 q=p-whalePos();
  float belly=smoothstep(.1,-.45,q.y);
  m.alb=mix(vec3(.05,.09,.14),vec3(.55,.62,.66)*(.7+.3*step(.3,fract(q.z*5.))),belly)*(.85+.3*vn(q.xz*3.));m.rough=.4;
  m.emi=m.alb*vec3(.1,.3,.36);
 }else if(k==30){
  vec2 g=vec2(p.x+p.z,p.x-p.z)*.9;
  float v=vn(p.xz*1.7+vn(p.xz*4.)*2.);
  m.alb=mix(vec3(.11,.075,.055),vec3(.36,.32,.26),mod(floor(g.x)+floor(g.y),2.))*(.75+.4*v);m.rough=.14;
  if(p.z>34.9&&abs(p.x)<4.2){ // the choir's own floor: cream, taupe and blue-black slabs
   g*=1.9;float row=floor(g.y),u=g.x+row*.62,i=floor(u/2.),h=h21(vec2(i,row)),two=step(.45,fract(h*7.));
   vec2 e=vec2(fract(u/2.)*2.,g.y-row);h=fract(h+two*floor(e.x)*.37);if(two>0.)e.x=fract(e.x);
   e=min(e,vec2(2.-two,1)-e);
   m.alb=(h<.3?vec3(.035,.045,.06):h<.65?vec3(.42,.35,.25):vec3(.19,.155,.13))*(.7+.5*v)*smoothstep(.0,.025,min(e.x,e.y));
   m.rough=.38+.2*v;
  }
 }else if(k==31){
  if(abs(p.x)>4.9?p.y<14.&&p.z<47.8:p.z>47.8){
   vec3 e=domGlass(p);
   if(e.r+e.g+e.b>0.){m.alb=vec3(.01);m.rough=.12;m.emi=e*1.9;return m;}
  }
  float f=vn(p.zy*5.+p.x*3.)*.5+vn(p.xz*17.+p.y*13.)*.5;
  m.alb=vec3(.34,.3,.25)*(.75+.45*f);m.rough=.72;
  n=abs(n.x)>abs(n.z)?relief(p,n):relief(p.zyx,n.zyx).zyx;
 }else if(k==32){float f=vn(vec2(p.x*3.,(p.y+p.z)*40.));m.alb=vec3(.16,.07,.025)*(.6+.8*f);m.rough=.38;}
 else if(S==2&&k==49){ // rusty steel
  float r=smoothstep(.34,.66,vn(p.xy*5.+p.z*9.)*.65+vn(p.xy*21.+p.z*31.)*.35);
  m.alb=mix(vec3(.12,.1,.09),vec3(.3,.1,.025)*(.6+.9*vn(p.xy*47.)),r);m.metal=mix(.7,.15,r);m.rough=mix(.35,.9,r);
 }
 else if(S==8&&k==46){map(p);return vestment(n);}
 else if(k==33){m.emi=vec3(9,4,1)*(.8+.4*vn(vec2(T*9.,p.x*7.)));}
 else if(k==34){m.alb=vec3(1,.11,.46);m.metal=1.;m.rough=.07;}
 else if(k==36){map(p);m.alb=trap>1.?vec3(.005):trap>0.?vec3(.5,.07,.005):vec3(.5,.29,.005);m.rough=.26;m.emi=m.alb*.06;}
 else if(k==35){ // letters: the artwork's hatching while wet, then solid mirror-polished pink
  float solid=smoothstep(12.,21.,T-SEC*9.);
  m.alb=mix(vec3(1,.16,.55),vec3(1,.24,.6),solid);m.metal=1.;m.rough=mix(.16,.035,solid);
  float line=smoothstep(.25,.0,abs(fract(p.y*14.+T*3.)-.5));
  m.emi=vec3(1,.04,.4)*(line*(.22+.5*J.z)*(1.-solid)+mix(.05,.11+.1*J.z,solid))*smoothstep(.0,.6,p.y);
  // a gentle pillow on the flat faces lets the studio lights slide across them
  n=normalize(n+vec3(sin(p.x*2.1+p.y*.8+T*.5),sin(p.y*2.6-p.x*.6-T*.35),0)*.16*solid);
 }
 else if(k==27){
  map(p);
  vec3 c=.5+.5*cos(6.283*(trap*1.7+vec3(.55,.75,.95)));
  m.alb=c*.55;m.rough=.3;m.sss=1.;m.emi=c*(.22+.8*J.z)*smoothstep(.04,.12,p.y-ground(p.xz));
 }
 else if(k==42){map(p);m.alb=vec3(.88,.9,.93);m.metal=1.;m.rough=.035;m.emi=vec3(.5,.4,.25)*pipeNote*pipeNote*.35;}
 else if(k==43){float f=vn(vec2(p.x*2.,p.y*30.));m.alb=vec3(.1,.04,.016)*(.6+.8*f);m.rough=.3;}
 else m.emi=lightCol(k-18);
 return m;
}

// ---- lighting ------------------------------------------------------------------------
float ggx(float NoL,float NoV,float NoH,float a){ // D * Smith height-correlated visibility
 float a2=a*a,d=NoH*NoH*(a2-1.)+1.;
 float v=NoL*sqrt(NoV*NoV*(1.-a2)+a2)+NoV*sqrt(NoL*NoL*(1.-a2)+a2);
 return a2/(3.14159*d*d)*.5/max(v,1e-5);
}
vec3 brdf(Mat m,vec3 F0,vec3 n,vec3 v,vec3 l,float a){
 vec3 h=normalize(v+l);
 float NoL=sat(dot(n,l)),NoV=sat(dot(n,v))+1e-4;
 vec3 F=F0+(1.-F0)*pow(1.-sat(dot(v,h)),5.);
 return ((1.-F)*(1.-m.metal)*m.alb/3.14159+F*ggx(NoL,NoV,sat(dot(n,h)),a))*NoL;
}
vec3 shaftVis(vec3 p){ // analytic occluders: cheap volumetric shadows
 vec3 L=normalize(SUN[S]);
 if(S==4){vec3 q=p+L*(8.-p.x)/L.x;float w=window_(q.y,q.z);return w>0.?w*hallGlass(q.y,q.z)*1.7:vec3(0);}
 if(S==6){vec3 q=p+L*(10.-p.y)/L.y,w=whalePos();
  float cover=p.y<w.y-1.5?smoothstep(1.35,.6,length((p+L*(w.y-p.y)/L.y-w).xz/vec2(3.4,1.))):0.;
  return vec3(.15+2.2*caustic(q.xz*.75))*(1.-.85*cover);}
 if(S==8){float k=(4.95-p.x)/L.x;return k>0.?domGlass(p+L*k)*2.6:vec3(0);}
 vec3 q=p+L*(7.-p.y)/L.y;
 return vec3(smoothstep(.5,.66,vn(q.xz*.6+T*.03)*.75+vn(q.xz*2.1)*.25));
}
// the street at night: the four lamps around (the strongest casts a shadow), car lights and a little sky
vec3 shade3(vec3 p,vec3 rd,vec3 n,Mat m,out vec3 kS){
 float occ=mirror?1.:ao(p,n),NoV=sat(dot(n,-rd)),a=max(m.rough*m.rough,.002),on,best=0.,sum=0.;
 vec3 F0=mix(vec3(.04),m.alb,m.metal),c=m.emi,first=vec3(0),bl=vec3(0);
 for(int i=0;i<4;i++){
  vec3 l=lampAt(p,i,on);float d2=dot(l,l);l/=sqrt(d2);
  float I=on*38.*pow(sat(l.y),1.5)/(1.+d2);
  vec3 e=(brdf(m,F0,n,-rd,l,max(a,.02))+m.sss*m.alb*.1)*I;
  c+=e*SODIUM;sum+=I;
  if(I>best){best=I;bl=l*sqrt(d2);first=e*SODIUM;}
 }
 if(best>.05&&!mirror)c-=first*(1.-shadow(p+n*.01,normalize(bl),length(bl)-.5))*sat(best*4./sum-1.);
 c+=(m.alb*(1.-m.metal)+.02)*(allGlow(p)*(.35+.65*sat(n.y))+env(n,1.)*1.5+vec3(.05,.034,.022))*occ;
 vec4 r4=m.rough*vec4(-1,-.0275,-.572,.022)+vec4(1,.0425,1.04,-.04);
 float a004=min(r4.x*r4.x,exp2(-9.28*NoV))*r4.x+r4.y;
 vec2 ab=vec2(-1.04,1.04)*a004+r4.zw;
 kS=(F0*ab.x+ab.y)*mix(occ,1.,sat(1.-m.rough*3.));
 return c;
}
// direct + ambient diffuse. Specular environment is returned as weight kS so
// the caller can either look it up in env() or trace a real reflection.
vec3 shade(vec3 p,vec3 rd,vec3 n,Mat m,out vec3 kS){
 vec3 v=-rd,L=normalize(SUN[S]);
 if(S==3)return shade3(p,rd,n,m,kS);
 float NoV=sat(dot(n,v)),a=max(m.rough*m.rough,.002);
 vec3 F0=mix(vec3(.04),m.alb,m.metal);
 if(m.film>0.) // thin-film interference
  F0=mix(F0,.5+.5*cos(6.283*(NoV*1.6+m.film*.5+vec3(0,.33,.67))),m.film*.65);
 float occ=ao(p,n);
 vec3 c=m.emi;
 vec3 sh=S==4||S==6||S==8?shaftVis(p+n*.02):vec3(1);
 if(sh.r+sh.g+sh.b>0.&&(dot(n,L)>0.||m.sss>0.))sh*=shadow(p+n*.004,L,S==4?3.:S==8?4.:S==6?3.5:S==1?7.:12.);
 c+=brdf(m,F0,n,v,L,a)*SUNC[S]*sh*3.;
 // subsurface: back-lit transmission + wrap term
 c+=m.sss*m.alb*(SUNC[S]*(pow(sat(dot(rd,L)),4.)*.6+sat(dot(n,L)*.5+.5)*.08)*(.3+.7*sh)+env(-n,1.)*.6)*occ;
 if(S==1)c+=m.alb*vec3(.05,.35,.3)*sat(.6-n.y*.4)*occ*.5; // glow bounced off the flora
 if(S==2)c+=m.alb*vec3(.5,.2,.3)*exp(-p.y*.5)*occ*.3;
 if(S==4)c+=m.alb*vec3(1,.65,.4)*(.04+.14*sat(n.x))*occ;
 if(S==8){
  c+=m.alb*(vec3(.09,.08,.11)+vec3(.12,.07,.04)*sat(n.x))*occ;
  float I=smoothstep(4.8,3.2,length(p.xz-vec2(0,40.6)))*smoothstep(4.,2.,p.y); // warm light from above the nave falls on the choir
  if(I>0.){
   float dip=m.metal==0.?sat(map(p+n*.035).x/.035):1.;     // creases
   vec3 K=vec3(-.62,.70,-.35);
   float k=dot(n,K);
   if(k>-.3){
    float s=1.,t=.02+.02*gJit;                              // a wide lamp: soft penumbra on both sides of the edge
    for(int i=0;i<14&&t<1.2&&s>-1.;i++){float h=map(p+n*.008+K*t).x;s=min(s,h/(.11*t));t+=clamp(min(h,lim),.03,.2);}
    s=smoothstep(-1.,1.,s)*(.5+.5*dip);
    c+=(brdf(m,F0,n,v,K,a)*1.65+m.sss*m.alb*vec3(1,.3,.15)*exp(-k*k*9.))*vec3(1,.84,.64)*I*(m.sss>0.?max(s,.35):s);
   }
   c+=m.alb*vec3(.17,.145,.12)*(.7+.3*n.y-.35*n.z)*I*occ*dip;
  }
 }
 if(S==5)for(int i=0;i<3;i++){ // sphere area lights (representative point)
  vec3 lv=LP[i]-p,r=reflect(rd,n),cr=dot(lv,r)*r-lv;
  vec3 sp=lv+cr*sat(.35/length(cr));
  float d2=dot(lv,lv);
  vec3 l=normalize(sp);
  float s2=i==0&&dot(n,l)>0.?shadow(p+n*.004,normalize(lv),length(lv)-1.):1.; // stop short of the light's own SDF
  c+=brdf(m,F0,n,v,l,sat(a+.35/(2.*sqrt(d2))))*lightCol(i)*s2*5./(1.+d2);
 }
 // split-sum IBL, analytic environment BRDF (Karis)
 vec4 r4=m.rough*vec4(-1,-.0275,-.572,.022)+vec4(1,.0425,1.04,-.04);
 float a004=min(r4.x*r4.x,exp2(-9.28*NoV))*r4.x+r4.y;
 vec2 ab=vec2(-1.04,1.04)*a004+r4.zw;
 c+=m.alb*(1.-m.metal)*env(n,1.)*occ*1.5;
 kS=(F0*ab.x+ab.y)*mix(occ,1.,sat(1.-m.rough*3.));
 return c;
}

vec3 fogColor(vec3 rd){return env(normalize(vec3(rd.x,abs(rd.y)*.3+.02,rd.z)),.6);}

vec3 atmosphere(vec3 c,vec3 ro,vec3 rd,float t,float jit){
 vec3 L=normalize(SUN[S]);
 if(S==6)c*=exp(-t*vec3(.11,.04,.025));       // water absorbs red first
 if(S==1||S==4||S==6||S==8){
  float tm=min(t,S==1?22.:S==4?30.:S==8?36.:24.),dt=tm/(S==6?20.:S==4?96.:40.),T_=1.;
  vec3 acc=vec3(0);
  float g=dot(rd,L),phase=.25+.75*pow(sat(g*.5+.5),5.);
  for(int i=0;i<(S==6?20:S==4?96:40);i++){
   vec3 p=ro+rd*(float(i)+jit)*dt;
   float fog=S==4?.55*exp(-max(p.y,0.)*2.4)*smoothstep(.25,.75,vn(p.xz*.5+vec2(T*.15,T*.06))*.7+vn(p.xz*1.4-T*.12)*.3):0.;
   float dens=S==1?.028+.16*exp(-max(p.y,0.)*1.4)*vn(p.xz*.4+vec2(T*.15,0)):S==4?.03+fog:S==8?.011:.045;
   vec3 in_=SUNC[S]*shaftVis(p)*(S==4?.25+.3*phase:phase)*(S==1?.9:S==4?1.1:S==8?.8:.45)+(S==1?vec3(.02,.09,.1):S==4?vec3(.025,.018,.015)+vec3(.2,.17,.19)*fog/(.03+fog):S==8?vec3(.01,.008,.016):vec3(.004,.055,.09));
   float tr=exp(-dens*dt);
   acc+=T_*in_*(1.-tr);T_*=tr;
  }
  return c*T_+acc;
 }
 if(S==3){ // haze lit by the lamps
  float tm=min(t,90.),dt=tm/16.,on;vec3 acc=vec3(0);
  for(int i=0;i<16&&!mirror;i++){
   vec3 p=ro+rd*(float(i)+jit)*dt;
   for(int j=0;j<4;j++){vec3 l=lampAt(p,j,on);float d2=dot(l,l);acc+=on*SODIUM*smoothstep(.1,.9,l.y/sqrt(d2))/(4.+d2)*dt*.055;}
  }
  return mix(fogColor(rd),c,exp(-t*.006))+acc;
 }
 if(S==9)return c*exp(-max(length((ro+rd*min(t,40.)).xz)-8.,0.)*.2); // the pool fades into the dark
 if(S==2){
  float k=.09,y=abs(rd.y)<.001?(rd.y<0.?-.001:.001):rd.y,d=.022*exp(-k*ro.y)*(1.-exp(-k*y*t))/(k*y);
  return mix(fogColor(rd),c,exp(-d));
 }
 if(S==5){ // closed-form single scattering of the point lights
  for(int i=0;i<3;i++){
   vec3 q=ro-LP[i];float b=dot(rd,q),h=sqrt(max(dot(q,q)-b*b,.01));
   c+=lightCol(i)*.012*(atan((t+b)/h)-atan(b/h))/h;
  }
  vec3 q=ro-vec3(0,2.1,0);float b=dot(rd,q),h=sqrt(max(dot(q,q)-b*b,.02));
  c+=vec3(2,.9,.5)*.02*(.3+2.*J.z)*(atan((t+b)/h)-atan(b/h))/h;
  return mix(fogColor(rd),c,exp(-t*.008));
 }
 return c;
}

// the title as a giant holographic advert hanging over the street (a foretaste of the ending)
vec3 holo(vec3 ro,vec3 rd,float tmax,vec3 c){
 if(rd.z<.05)return c;
 float first=floor((ro.z-16.)/24.)+1.;
 for(int i=3;i>=0;i--){ // far one first
  float z=(first+float(i))*24.+16.,t=(z-ro.z)/rd.z;
  if(t>tmax)continue;
  for(int j=0;j<2;j++){                                    // their plumes
   vec2 o=vec2(j==0?-1.7:1.7,z)-ro.xz;float s=dot(o,rd.xz)/dot(rd.xz,rd.xz),v=(boardY(z)-2.25-ro.y-rd.y*s)/2.2;
   if(s<0.||s>tmax||v<0.||v>1.)continue;
   float x=length(rd.xz*s-o)/(.12+.25*v);
   c+=mix(vec3(7,3.5,1.4),vec3(3,.4,.1),v)*exp(-x*x-s*.012)*(1.-v)*(.6+.8*vn(vec2(v*9.-T*14.,j)));
  }
  vec3 h=ro+rd*t;
  vec2 q=vec2(h.x,h.y-boardY(z));
  if(abs(q.x)>2.34||abs(q.y)>1.39)continue;                // only inside the frame
  vec2 a=vec2(-q.x,q.y)/.46+vec2(-.16,2.4),uv=(a-vec2(-5.2,-.4))/vec2(10.4,7.2); // looking up +z: mirror x
  vec2 g=textureLod(X,uv,0.).rg;float d=min(g.r,g.g);
  float flick=.85+.15*sin(T*31.+q.y*2.)*step(.6,fract(T*.7));
  float lines=.6+.4*sin(q.y*38.-T*9.),fade=exp(-t*.012);
  c*=1.-.88*fade;                                          // the tinted pane
  c+=vec3(1,.05,.45)*(smoothstep(.05,-.05,d)*lines*1.5+exp(-max(d,0.)*6.)*.12)*flick*fade;
 }
 return c;
}

float smoke(vec3 ro,vec3 rd,float tmax){
 float t=(44.-ro.z)/rd.z;
 if(t<0.||t>tmax)return 0.;
 vec3 h=ro+rd*t;
 float y=h.y-2.72,k=clamp(floor(h.x/.55+.5),-3.,3.);
 if(y<0.||y>2.2)return 0.;
 float x=h.x-k*.55-sin(y*4.-T*1.7+k*2.)*.09*y-sin(y*9.-T*2.9+k)*.03*y;
 return exp(-x*x/(.0006+.006*y*y))*(1.-y/2.2)*smoothstep(0.,.1,y)*(.4+.6*vn(vec2(y*5.-T*2.,k*7.)));
}

// particle field: one hashed grid per depth slice, analytically intersected
// genesis: a tilted disc of embers orbiting the fractal, and a shock ring thrown out by every kick
vec3 embers(vec3 ro,vec3 rd,float tmax){
 vec3 c=vec3(0);mat2 tilt=rot(.33);
 ro.xy*=tilt;rd.xy*=tilt;
 float t=-ro.y/rd.y;
 if(t>0.&&t<tmax){float r=length((ro+rd*t).xz)-1.3-(1.-J.z)*1.3;c=vec3(.5,.16,.9)*exp(-abs(r)*22.)*J.z*J.z*.8;}
 for(int i=0;i<110;i++){
  float h=h21(vec2(i,7)),r=1.45+h*h*.75,a=float(i)*2.39996+T*.6/(r*r);
  vec3 b=vec3(cos(a)*r,(h21(vec2(i,3))-.5)*.14*r,sin(a)*r)-ro;
  float l=dot(b,rd);
  if(l<.25||l>tmax)continue;
  float s=max(.004+.007*fract(h*17.),l*.0008),d2=max(dot(b,b)-l*l,0.);
  c+=mix(vec3(3,.9,.2),vec3(.5,.7,3),step(.72,fract(h*31.)))*(exp(-d2/(s*s))*1.6+exp(-d2/(s*s*20.))*.12);
 }
 return c;
}
vec3 sparks(vec3 ro,vec3 rd,float tmax){
 vec3 c=vec3(0);
 if(abs(rd.z)<.05)return c;
 float sp=1.3,dir=sign(rd.z),k=floor(ro.z/sp)+(dir>0.?1.:0.);
 for(int i=0;i<16;i++,k+=dir){
  float t=(k*sp-ro.z)/rd.z;
  if(t>tmax||t<0.)break;
  vec2 x=(ro+rd*t).xy*1.4+vec2(sin(T*.4+k),T*.25+k*.37);
  vec2 id=floor(x);float h=h21(id+k*7.1);
  if(h>.82){
   vec2 o=.5+.3*sin(T*(.5+h)+h*vec2(40,71));
   float d=length(fract(x)-o)/1.4;
   if(S==8){if(d<.05)c+=shaftVis(ro+rd*t)*.00004/(d*d+.00002*t)*exp(-t*.06);continue;}
   c+=(.5+.5*cos(h*30.+vec3(0,2,4)*.3))*(S==1?vec3(.6,1.4,.7):S==6?vec3(.25,.45,.5):vec3(1.5))*.00012/(d*d+.00004*t)*exp(-t*.12);
  }
 }
 return c;
}

vec3 rockets(vec3 d){ // over the finished title, and once more in the pool and on the letters
 vec3 c=vec3(0);vec2 q=d.xy/max(-d.z,.1);
 for(int i=0;i<5;i++){
  float t=T*.533+float(i)*.37,f=fract(t),h=h21(vec2(floor(t),i));
  vec2 e=q-vec2(float(i)*.42-.84+h*.3,.22+.25*fract(h*9.)-f*f*.1);
  float a=atan(e.y,e.x)*3.8197+h*9.,k=(fract(a)-.5)/3.8197,m=h21(vec2(floor(a),h));
  for(int j=1;j<5;j++){
   vec2 s=length(e)*vec2(cos(k),sin(k))-vec2((1.-exp(-5.*f))*.07*(float(j)+m),0);
   c+=(.55+.5*cos(h*40.+vec3(0,2,4)))*(1.-f)*(1.-f)*(40.*exp(-dot(s,s)*2e4)+3.*exp(-dot(s,s)*2e3))*(1.2-m);
  }
 }
 return c*smoothstep(15.,16.,T-SEC*9.)*step(d.z,0.);
}
void main(){
 vec2 res=floor(R.xy*Q.x);
 vec2 uv=(gl_FragCoord.xy+J.xy)/res;
 if(sceneAt(gl_FragCoord.xy/res,T)!=S)discard; // dissolve: the other program draws it
 if(S==9)setLetters();
 if(S==5){CR=mat2[](rot(T*.27),rot(T*.19),rot(.25+sin(T*.21)*.35),rot(T*.33),rot(.5));for(int i=0;i<3;i++)LP[i]=lightPos(i);for(int i=0;i<6;i++){float a=T*.45+float(i)*1.047;MS[i]=vec3(cos(a)*2.9,sin(a*2.+T)*.7,sin(a)*2.9);}}
 if(S==3){U_=T-150.;for(int i=0;i<3;i++){vec3 a=racer(T,i);RP[i]=vec4(a.xy,cos(a.z),sin(a.z));}}
 vec3 ro,ta;camera(S,T,ro,ta);
 vec3 rd=rayDir(uv,basis(ro,ta),lens(S,T));
 float jit=fract(52.9829*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584)))+Q.z*.618);
 gJit=jit;
 gPix=1.6/lens(S,T);gCam=ro;
 if(S==6)fishSetup();

 vec3 col=vec3(0),thr=vec3(1),o=ro,d=rd;float moves=0.;
 float fade=1.;
 float primary=0.,far=S==0?8.:S==2||S==3?160.:S==6||S==7||S==9?40.:60.;
 for(int bounce=0;bounce<2;bounce++){
  mirror=bounce>0;
  float road=S==3&&d.y<0.?-o.y/d.y:1e9;paved=false;
  vec2 h=march(o,d,min(far,road),bounce==0?(S==0?160:S==6?130:S==2?300:200):S==3?64:80);
  paved=true;if(road<far&&h.y<.5)h=vec2(road,50);
  float t=h.x;
  if(bounce==0){if(S==9){float u=T-SEC*9.;fade=h.y==35.?smoothstep(30.,27.6,u):smoothstep(27.6,24.6,u);}primary=t;if(Q.y==2.){O=vec4(vec3(float(steps)/200.),t);return;}}
  vec3 c,kS=vec3(0),n=vec3(0),p=o+d*t;float rough=1.;
  if(h.y<.5){
   if(S==6)c=surface(o,d,t);
   else if(S==7){
    vec3 bd=d;vec4 g4=vec4(0,0,0,1);
    if(sphere(o-PC,d,PR)<0.)g4=gargantua(bd);                  // the planet is in the foreground
    c=env(bd,.95);
    vec3 g=bd*260.;c+=step(.99,h31(floor(g)))*smoothstep(.5,.1,length(fract(g)-.5))*2.5;
    c=planet(o,d,c*g4.a+g4.rgb);
   }
   else if(S==9)c=rockets(d); // black darkness
   else c=env(d,0.);
   if(S==2){ // distant skyline + moving clouds
    float cl=vn(d.xz/(abs(d.y)+.08)*2.+T*.02)*.65+vn(d.xz/(abs(d.y)+.08)*7.)*.35;
    c=mix(c,vec3(.5,.18,.2)+SUNC[S]*pow(sat(dot(d,normalize(SUN[S]))),8.)*.3,smoothstep(.5,.8,cl)*sat(d.y*5.)*.7);
   }
   if(S==0)c+=vec3(.5,.2,.9)*pow(float(steps)/80.,2.)*(.25+J.z*.5); // fractal halo
  }else{
   n=S==3&&h.y==50.?vec3(0,1,0):normal(p,t);
   gT=t;gRd=d;
   Mat m=material(h.y,p,n);
   if(S==3&&bounce==0)moves=h.y!=57.||fract(carK)>.2?0.:carK<0.?3.:carK<2.5?1.:2.;
   if(S==2&&bounce==0&&(h.y==40.||h.y==41.))moves=1.;
   if(Q.y==1.&&bounce==0){O=vec4(n*.5+.5,t);return;}
   if(Q.y==3.&&bounce==0){O=vec4(vec3(ao(p,n)),t);return;}
   c=shade(p,d,n,m,kS);rough=m.rough;
  }
  bool trace=bounce==0&&rough<(S==3?.2:.25)&&S!=0&&max(kS.r,max(kS.g,kS.b))>.012;
  if(h.y>.5&&!trace)c+=kS*env(reflect(d,n),rough);
  // fog applies per segment, so reflections are fogged too
  if(bounce==0)col+=atmosphere(c,o,d,t,jit);
  else col+=thr*(S==2||S==3||S==5||S==6||S==9?atmosphere(c,o,d,t,jit):c);
  if(!trace)break;
  thr=kS*(1.-smoothstep(.1,.25,rough));
  col+=kS*env(reflect(d,n),rough)*smoothstep(.1,.25,rough);
  o=p+n*.008;d=reflect(d,n);
 }
 if(S==6){vec4 jl=jellies(ro,rd,primary,jit);col=col*jl.a+jl.rgb;}
 if(S==1||S==6||S==8)col+=sparks(ro,rd,primary);
 if(S==0)col+=embers(ro,rd,primary);
 if(S==7)for(int i=0;i<5;i++){ // beacons: four on the rim, turning with it, one on the mast
  vec2 e=(i<4?vec2(cos(float(i)*1.5708),sin(float(i)*1.5708))*3.68:vec2(0,1.45)*rot(-T*.14))*rot(T*.14);
  vec3 b=vec3(e,i<4?0.:1.2)-ro;
  float l=dot(b,rd),d2=max(dot(b,b)-l*l,0.);
  if(l<primary+.1)col+=(i==4?vec3(.2,2,.6):vec3(3,.25,.2))*float((uint[](0xBBA28E8Eu,0xB880EE88u,0xA2EA2A88u,0xA380EA8Eu,0xBB80EE8Bu,0xA3BB8BB8u,0xE8EEA02Bu,0xBB8EEEEEu,0x2BBB8EAAu,0x0u,0x0u,0x0u,0x0u,0x0u,0x0u,0x0u)[int(T*17.06667)>>5&15]<<(int(T*17.06667)&31))>>31)*(exp(-d2*900.)*5.+.0016/(d2+.004));
 }
 if(S==3){ // tyre smoke through the corners, nitro at the exhausts
  float u=T-150.;
  if(abs(drift(u))+abs(drift(u-.9))>0.)for(int i=11;i>=0;i--){
   float age=float(i)*.08,r=.2+age*.8;vec3 a=racer(T-age,0),b=vec3(a.x+sin(a.z),.2+age*.5,a.y-cos(a.z))-ro;
   float l=dot(b,rd),d2=dot(b,b)-l*l,k=abs(drift(u-age))*exp(-d2/r/r*2.-age*2.5)*vn((rd*l+ro).xz*3.+(rd*l).y*4.);
   if(l<primary+.4)col=mix(col,vec3(.42,.33,.3),sat(k*1.2)*sat(l*.6-.7));
  }
  vec4 a=RP[0];vec2 e=vec2(-a.w,a.z);
  if(u>20.6)for(int i=0;i<16;i++){
   float x=float(i/2)/8.,n=bump(u,20.62,31.,.3)*(.8+.4*fract(sin(T*91.+x)*47.));
   vec3 b=vec3(a.x,.14,a.y)+vec3(e.x,0,e.y)*(-1.12-x*.75*n)+vec3(e.y,0,-e.x)*(float(i&1)*.36-.18)-ro;
   float l=dot(b,rd),d2=dot(b,b)-l*l;
   if(l<primary)col+=n*mix(vec3(1.2,2.2,6.),vec3(1.6,.15,1.2),x)*exp(-d2*500./(1.+x*2.))*(1.2-x);
  }
 }
 if(S==2)col=holo(ro,rd,primary,col);
 if(S==8)for(int i=80;i>0;i--){ // candles floating over the pews
  float k=floor(ro.z/.4)+float(i),h=h21(vec2(k,5));
  vec3 b=vec3(h*8.-4.,4.2+3.*fract(h*17.)+.12*sin(T+h*40.),k*.4)-ro;
  float l=dot(b,rd);vec3 q=rd*l-b;
  if(l<.3||l>primary||k>85.)continue;
  if(abs(q.x)<.035&&abs(q.y+.25)<.2)col=vec3(.75,.55,.35)*(1.+q.y*1.5);
  q.y*=.5;col+=vec3(3,1.5,.4)*(exp(-dot(q,q)*1200.)*2.+.0012/(dot(q,q)+.004));
 }
 if(S==8)col=mix(col,vec3(.32,.3,.34),smoke(ro,rd,primary)*.55);
 if(S==7)for(int i=0;i<24;i++){ // the engine's exhaust: puffs of light streaming aft, shock bright near the nozzle
  float x=float(i)/24.,r=.15+x*.25;
  vec3 b=vec3(0,0,-3.45-x*2.6)-ro;
  float l=dot(b,rd),d2=max(dot(b,b)-l*l,0.);
  if(l<primary)col+=mix(vec3(.5,1.1,2.6),vec3(.12,.25,1.6),x)*exp(-d2/(r*r)*2.)*(1.-x)*(1.-x)*(.7+.6*vn(vec2(x*13.-T*9.,0)))*(.065+.04*J.z);
 }
 if(moves>0.)primary=256.-256.*moves-primary;    // for last(): what the hit object moves with
 O=vec4(clamp(col*fade,0.,1e3),primary); // keep glints inside half-float range
}
