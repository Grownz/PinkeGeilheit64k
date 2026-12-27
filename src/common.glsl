// Shared by all three passes: uniforms, hashes, the timeline and the camera. The host puts "#define SC n" in front:
// the scene a program is compiled for; TAA and post come in two versions, 3 = with the race's extras and 0 = without.
// Cameras live on the GPU so TAA/motion blur can re-evaluate "last frame" for free.
layout(location=0) uniform vec4 R; // output w, h, time, previous time
layout(location=1) uniform vec4 J; // jitter x, y, kick envelope, snare envelope
layout(location=2) uniform vec4 Q; // render scale, debug view, frame, unused
layout(location=3) uniform vec4 F; // free camera: offset in the path camera's frame, on
layout(location=4) uniform vec4 G; // free camera: yaw and pitch added to the path camera
#define T R.z
#define SEC 30.0
#define BAR 1.875
#define sat(x) clamp(x,0.,1.)

float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float h31(vec3 p){p=fract(p*.3183099+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
 return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+1.),f.x),f.y);}
mat2 rot(float a){float c=cos(a),s=sin(a);return mat2(c,s,-s,c);}

layout(binding=2) uniform sampler2D X; // title lettering, baked once by text.frag
// signed distance to letter c of PinkeGlhtSpacomOrbudM; e: offset from the middle of its cell, in artwork pixels
float glyph(int c,vec2 e){
 vec2 art=vec2(318.5+float(c%7)*117.,99.+float(c/7)*192.)+e;
 vec2 w=vec2((art.x-666.)/80.,(530.-art.y)/80.+.15),uv=(w-vec2(-5.2,-.4))/vec2(10.4,7.2);
 return textureLod(X,uv,0.).b;
}

// playlist: scene id per 30 s slot, and its inverse
const int ORDER[10]=int[](0,1,6,2,7,3,4,5,8,9);
const int SLOT[10]=int[](0,1,3,5,6,7,2,4,8,9);
// last bar of a section dissolves into the next: one scene per pixel, so it costs nothing extra
float dissolve(vec2 uv,float t){
 float k=(mod(t,SEC)-(SEC-BAR))/BAR;
 if(k<=0.||t>SEC*9.)return 1.;
 return vn(uv*vec2(14,8))*.6+vn(uv*vec2(60,34))*.1+length(uv-.5)*.42-k;
}
int sceneAt(vec2 uv,float t){return ORDER[clamp(int(t/SEC)+(dissolve(uv,t)<0.?1:0),0,9)];}

// ---- scene 3, the street race. Whatever moves lives in route space: arc length s along the street and offset
// to the right of its centre line. 1 unit = 2 m; streets every 48 units; synth.h mirrors GAS, race() and the traffic.
const vec3 GAS[6]=vec3[](vec3(15.2,-1,6.2),vec3(-14.2,7.4,9),vec3(15.3,9.7,15.8),vec3(-15.3,16.9,18.4),vec3(22,19,22.6),vec3(12,20.6,30)); // change of speed, from, to
vec2 race(float u){ // arc length and speed after u seconds
 vec2 r=vec2(11.*u,11);
 for(int i=0;i<6;i++){
  vec3 g=GAS[i];float w=g.z-g.y,x=sat((u-g.y)/w);
  r+=g.x*vec2(w*x*x*x*(1.-.5*x)+max(u-g.z,0.),x*x*(3.-2.*x));
 }
 return r;
}
vec3 path(float s,float lat){ // world x, z and heading: up the avenue, right at 192, left at 384, on to the finish
 float a=clamp(s-181.,0.,17.279)/11.,b=clamp(s-368.28,0.,17.279)/11.,h=a-b;
 return vec3(vec2(11.*(cos(a)-1.-sin(b))-clamp(s-198.28,0.,170.),min(s,181.)+11.*(sin(a)+1.-cos(b))+max(s-385.56,0.))-lat*vec2(cos(h),sin(h)),h);
}
vec3 route(vec2 p){ // its inverse: arc length, offset, and how much the bend stretches it here
 if(p.y<181.)return vec3(p.y,-p.x,1);
 vec2 q=vec2(p.x+11.,p.y-181.),k=vec2(-181.-p.x,203.-p.y);
 if(q.x>0.)return vec3(181.+atan(q.y,q.x)*11.,11.-length(q),length(q)/11.);
 if(k.x<0.)return vec3(187.28-p.x,192.-p.y,1);
 if(k.y>0.)return vec3(368.28+atan(k.x,k.y)*11.,length(k)-11.,length(k)/11.);
 return vec3(385.56-k.y,-192.-p.x,1);
}
float bump(float u,float a,float b,float w){return smoothstep(a,a+w,u)*smoothstep(b,b-w,u);}
float drift(float u){return bump(u,8.4,10.9,.9)-bump(u,17.8,20.2,.9);} // the two corners
float weave(float u,int k){ // offset from the centre line: the player threads the traffic, the rivals have their own line
 vec3 a=k==0?vec3(.3,.66,2.29):k==1?vec3(.25,.61,5.93):vec3(.6,.46,1.06);
 float x=clamp(1.5*sin(u*a.y+a.z)+a.x*sin(u*2.3*a.y),-1.,1.);
 return 2.65+(1.-abs(drift(u)))*1.75*x*(1.5-.5*x*x);
}
float lead(float u,int k){return k==0?0.:k==1?.62-1.1*smoothstep(3.6,6.6,u)+.95*smoothstep(11.,14.,u)-1.7*smoothstep(20.8,23.,u):1.5-.3*smoothstep(9.,18.,u)-2.4*smoothstep(22.5,27.5,u);}
vec3 racer(float t,int k){ // x, z, yaw. k: 0 the player, 1 and 2 the rivals, some seconds ahead or behind
 float u=t-150.+lead(t-150.,k);vec2 r=race(u);
 vec3 q=path(r.x,weave(u,k));
 q.z+=.5*drift(u)+(weave(u+.05,k)-weave(u-.05,k))*10./r.y;
 return q;
}

// Scene 3 marks what moves by a negative distance: -d with the player's car, -256-d with the traffic, -512-d against it
float dist(float a){return a<0.?mod(-a,256.):a;}
vec3 last(vec3 w,float a){ // where a point was one frame ago
 if(SC==3&&a<-256.)w.xz+=(a<-512.?1.:-1.)*13.*(T-R.w)*vec2(-sin(path(route(w.xz).x,0.).z),cos(path(route(w.xz).x,0.).z));
 else if(SC==3&&a<0.){vec3 a=racer(T,0),b=racer(R.w,0);w.xz=b.xy+rot(b.z-a.z)*(w.xz-a.xy);}
 else if(SC!=3&&a<0.){ // the megacity's cars: the lane a point is in gives its velocity
  vec2 s=w.xz-8.*floor(w.xz/8.+.5);float y=w.y,l=clamp(floor((y-3.6)/3.4+.5),0.,3.);
  vec2 along=vec2(abs(s.x)-(y<1.9?.55:.85),y<1.9?y-.2:y-3.6-3.4*l),across=vec2(abs(s.y)-.6,y-5.3-6.8*step(8.7,y));
  if(dot(across,across)<dot(along,along))w.x-=sign(s.y)*11.*(T-R.w);
  else w.z-=sign(s.x)*(y<1.9?15.:(mod(l,2.)<1.?1.:-1.)*(9.+3.*l))*(T-R.w);
 }
 return w;
}
vec2 engine(float v){ // gear and rpm / 1000 at a speed; synth.h has the same
 float x=log2(max(v,1.)*.1108)/.4857,g=max(ceil(x),0.);
 return vec2(g+1.,9.3*exp2((x-g)*.4857));
}
float roll; // of the camera, set by camera()

float choirLook(float u){return smoothstep(7.,14.,u)*(1.-smoothstep(23.,28.,u));}
float closer(float u){return smoothstep(15.5,21.,u)*(1.-smoothstep(23.,27.,u));}
void camera(int s,float t,out vec3 ro,out vec3 ta){
 float u=t-SEC*float(SLOT[s]);roll=0.;
 if(s==0){float a=1.+u*.11-.075*max(u-15.,0.),r=mix(3.3,1.85,smoothstep(0.,30.,u))-.2*smoothstep(15.,30.,u);
  ro=vec3(cos(a)*r,.9*sin(u*.09),sin(a)*r);ta=vec3(0);}
 else if(s==1){ro=vec3(sin(u*.21)*.7,1.7+.7*sin(u*.13),u*1.1);ta=ro+vec3(sin(u*.11)*.8,.08*sin(u*.17),2.5);}
 else if(s==2){ro=vec3(sin(u*.15)*.3,2.4+smoothstep(8.,28.,u)*15.,u*4.);
  ta=ro+vec3(sin(u*.1)*.6,.25-smoothstep(12.,28.,u)*.7,2.);}
 else if(SC==3&&s==3){ // chase camera: circles the car once, then trails it down the road
  vec3 c=racer(t,0);float v=race(u).y,n=bump(u,20.6,31.,1.5);
  vec3 q=path(race(u).x-3.7-.7*n,weave(u-.22,0));
  vec2 e=(q.xy-c.xy)*rot(-2.5*(1.-smoothstep(-1.,4.,u)));
  ro=vec3(c.x+e.x,1.05+.5*smoothstep(4.,1.5,u)+.25*abs(drift(u)),c.y+e.y);
  ta=vec3(c.x,.62,c.y)+vec3(-sin(q.z),0,cos(q.z))*smoothstep(2.,5.,u)*3.;
  roll=.07*drift(u);
  ta+=vec3(sin(t*47.),sin(t*61.),sin(t*53.))*.00045*v;}
 else if(s==4){ro=vec3(sin(u*.16)*2.6,2.4+sin(u*.09),u*.8);ta=vec3(sin(u*.07),3.9,ro.z+7.);}
 else if(s==6){ro=vec3(sin(u*.13)*1.5,2.7+sin(u*.17)*.6,u);ta=ro+vec3(sin(u*.09),.05+.9*smoothstep(17.,29.,u),2.5);}
 else if(s==7){float a=u*.05-.7,r=mix(12.,7.8,smoothstep(0.,30.,u));
  ro=vec3(sin(a)*r,1.6+1.8*sin(u*.11),-cos(a)*r);ta=vec3(-.8,1.3,0);}
 else if(s==8){ // up the aisle to the choir, a closer look at one side of it, then up to the rose window
  float k=smoothstep(3.,17.,u),e=smoothstep(22.5,29.,u);
  ro=vec3(sin(u*.14)*1.6*(1.-k)+.35*sin(u*.45)*k*(1.-e),2.2-.5*k+2.7*e,mix(1.+u*1.18,35.5-1.3*e,k));
  ta=ro+vec3(sin(u*.09)*.25*(1.-k),.2+.25*e,1);
  ta=ro+normalize(mix(normalize(ta-ro),normalize(vec3(.75*closer(u),1.05+.1*closer(u),40.5)-ro),choirLook(u)));}
 else if(s==9){float a=.5*sin(u*.13)*(1.-smoothstep(17.,27.,u)),k=smoothstep(1.,18.,u),r=mix(5.6,8.4,k);
  ro=vec3(sin(a)*r,mix(.9,3.3,k),cos(a)*r);ta=vec3(0,mix(.5,3.1,smoothstep(3.,18.,u)),0);}
 else{float a=u*.17-.1*max(u-16.,0.),r=7.5+1.8*sin(u*.23);ro=vec3(cos(a)*r,2.7+1.5*sin(u*.31),sin(a)*r);ta=vec3(0,mix(1.8,2.1,smoothstep(14.,26.,u)),0);}
 if(F.w>0.){
  roll=0.;
  vec3 d=normalize(ta-ro);float b=atan(d.x,d.z),y=b+G.x,p=clamp(asin(d.y)+G.y,-1.5,1.5);
  ro+=vec3(F.x*cos(b)+F.z*sin(b),F.y,F.z*cos(b)-F.x*sin(b));
  ta=ro+vec3(sin(y)*cos(p),sin(p),cos(y)*cos(p));
 }
}
mat3 basis(vec3 ro,vec3 ta){ // of the camera set last
 vec3 w=normalize(ta-ro),u=normalize(cross(w,vec3(0,1,0)));
 if(roll!=0.)u=normalize(u+roll*cross(u,w));
 return mat3(u,cross(u,w),w);
}
float lens(int s,float t){ // focal length; scenes 0 and 5 end on a slow zoom into their fractal
 float u=t-SEC*float(SLOT[s]);
 if(s==8)return 1.6+1.7*closer(u);
 if(SC==3&&s==3)return 1.55-.4*smoothstep(20.6,22.,u)-.1*smoothstep(2.,6.,u); // wider with the speed
 return s==0?1.6*(1.+2.*smoothstep(13.,30.,u)):s==5?1.6*(1.+2.3*smoothstep(14.,29.5,u)):1.6;
}
vec3 rayDir(vec2 uv,mat3 m,float f){return normalize(m*vec3((uv*2.-1.)*vec2(R.x/R.y,1),f));}
// screen uv of world point v (relative to the camera); used for reprojection
vec2 project(vec3 v,mat3 m,float f){v=v*m;return v.xy/v.z*f*vec2(R.y/R.x,1)*.5+.5;}
