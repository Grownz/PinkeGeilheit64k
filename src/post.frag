// Final: motion blur + depth of field gather, mip bloom, CA, ACES, grade, grain.
layout(binding=0) uniform sampler2D H;
out vec4 O;
vec3 aces(vec3 x){return sat(x*(2.51*x+.03)/(x*(2.43*x+.59)+.14));}
float seg(vec2 p,vec2 a,vec2 b){vec2 e=b-a,w=p-a;return length(w-e*sat(dot(w,e)/dot(e,e)));}
float arc(vec2 p,vec2 c,float r,float a0,float a1){ // degrees, counter-clockwise from a0 to a1
 float a=mod(degrees(atan(p.y-c.y,p.x-c.x))-a0,360.),span=a1-a0;
 if(a<=span)return abs(length(p-c)-r);
 a=radians(a-span<360.-a?a1:a0);
 return length(p-c-r*vec2(cos(a),sin(a)));
}
float two(vec2 p){return min(min(arc(p,vec2(3,7),3.,-35.,180.),seg(p,vec2(5.46,5.28),vec2(0))),seg(p,vec2(0),vec2(6,0)));}
float credits(vec2 p){ // "(c) Grownz, 2026"; cap height 10 units, origin at the left of the baseline
 float d=min(abs(length(p-vec2(7.7,5))-5.2),arc(p,vec2(7.7,5),2.5,45.,315.));            // copyright sign
 vec2 q=p-vec2(15,0);
 d=min(d,min(arc(q,vec2(5,5),5.,40.,360.),seg(q,vec2(10,5),vec2(5.6,5))));                // G
 q=p-vec2(28,0);d=min(d,min(seg(q,vec2(0),vec2(0,7)),arc(q,vec2(3.2,3.8),3.2,55.,180.)));  // r
 q=p-vec2(35,0);d=min(d,abs(length(q-vec2(3.5))-3.5));                                     // o
 q=p-vec2(45,0);d=min(d,min(min(seg(q,vec2(0,7),vec2(2.2,0)),seg(q,vec2(2.2,0),vec2(4.5,6))),
                            min(seg(q,vec2(4.5,6),vec2(6.8,0)),seg(q,vec2(6.8,0),vec2(9,7))))); // w
 q=p-vec2(57,0);d=min(d,min(min(seg(q,vec2(0),vec2(0,7)),arc(q,vec2(3,4),3.,0.,180.)),seg(q,vec2(6,4),vec2(6,0)))); // n
 q=p-vec2(66,0);d=min(d,min(min(seg(q,vec2(0,7),vec2(6,7)),seg(q,vec2(6,7),vec2(0))),seg(q,vec2(0),vec2(6,0))));    // z
 d=min(d,two(p-vec2(82,0)));
 q=p-vec2(91,0);d=min(d,min(min(arc(q,vec2(3,7),3.,0.,180.),arc(q,vec2(3),3.,180.,360.)),
                            min(seg(q,vec2(0,3),vec2(0,7)),seg(q,vec2(6,3),vec2(6,7))))); // 0
 d=min(d,two(p-vec2(100,0)));
 q=p-vec2(109,0);d=min(d,min(min(abs(length(q-vec2(3))-3.),seg(q,vec2(0,3),vec2(0,4))),arc(q,vec2(6,4),6.,108.,180.))); // 6
 return d;
}
// ---- the race's instruments: drawn last, so neither TAA nor blur touches them ----
float digit(vec2 p,int n){ // distance to a slanted seven-segment digit, 1 wide and 2 high around the origin
 const int M[10]=int[](0x77,0x24,0x5d,0x6d,0x2e,0x6b,0x7b,0x25,0x7f,0x6f);
 p.x-=p.y*.17;float d=9.;
 for(int i=0;i<7;i++)if((M[n]>>i&1)==1){
  int r=i/3;float y=1.-float(r);                                                      // 0 top, 1-2 upper pair, 3 middle, ...
  d=min(d,i%3==0?seg(p,vec2(-.32,y),vec2(.32,y)):seg(p,vec2(i%3==1?-.5:.5,y-.18),vec2(i%3==1?-.5:.5,y-.82)));
 }
 return d;
}
float number(vec2 p,int v,int n){ // right-aligned, last digit around the origin
 int i=clamp(int(floor(.5-p.x/1.6)),0,n-1);
 for(int k=0;k<i;k++)v/=10;
 return i>0&&v==0?9.:digit(p+vec2(float(i)*1.6,0),v%10);
}
vec3 hud(vec3 c,vec2 fc){
 float px=1./min(R.y,R.x*.8),u=T-150.;vec2 uv=fc*px;
 float wide=R.x*px;
 vec2 p=uv-vec2(.2,.19);float r=length(p);
 vec3 PINK=vec3(1,.1,.45),CYAN=vec3(.25,.85,1);
 #define INK(col,d) c=mix(c,col,sat(.5-(d)/px))
 if(r<.165){ // street map, the way ahead up
  vec3 me=racer(T,0);float s=race(u).x,h=path(s,0.).z;
  vec2 q=p*330.,w=me.xy+mat2(-cos(h),-sin(h),-sin(h),cos(h))*q;
  vec2 b=mod(w,48.)-24.,cell=mod(w+24.,48.)-24.;
  float lot=h21(floor(w/48.)*2.+step(0.,b));
  vec3 m=lot<.12?vec3(.02,.1,.05):vec3(.03,.035,.05)+.035*lot*step(max(abs(abs(b.x)-8.),abs(abs(b.y)-8.)),7.6);
  m=mix(m,vec3(.2,.24,.3),sat(2.-(length(max(8.-abs(cell),0.))-2.<0.?9.:0.)));
  vec3 way=route(w);
  m=mix(m,PINK*(way.x>s?1.:.3),smoothstep(2.6,1.8,abs(way.y)));
  c=mix(c,m,.85*sat((.15-r)/px));
  for(int i=1;i<3;i++){vec2 e=w-racer(T,i).xy;INK(i==1?CYAN:vec3(.3,1,.2),(length(e)-3.6)/330.);}
  vec2 a=p*rot(h-me.z);                                                                // the arrow shows the drift
  INK(vec3(1),max(abs(a.x)*1.7+a.y-.018,-a.y-.012+abs(a.x)*.5));
  INK(vec3(.75,.8,.9),abs(r-.153)-.003);
  a=p*rot(-h);INK(PINK,max(abs(a.x)-.007,abs(a.y-.153)-.009));                          // north
 }
 p=uv-vec2(wide-.2,.19);r=length(p);
 if(r<.165){ // rev counter
  float v=race(u).y,k=0.;vec2 e=engine(v);
  for(int i=0;i<4;i++)k+=engine(race(u-.04*float(i)).y).y*.25;
  float f=(degrees(atan(p.x,p.y))+135.)/27.;                                                  // 0-10 over 270 degrees, clockwise
  c=mix(c,vec3(.015,.012,.02),.72*sat((.158-r)/px));
  if(f>0.&&f<10.){
   float n=floor(f+.5),w=abs(f-n)*.4712*r,h=abs(f*5.-floor(f*5.+.5))*.0942*r;
   vec3 mark=f>8.4?vec3(1,.08,.05):vec3(.85);
   INK(mark,max(w-.0016,abs(r-.139)-.009));INK(mark,max(h-.0007,abs(r-.143)-.005));
   INK(mix(CYAN*.25,PINK,sat(f/8.))*(f<k?1.:.12),abs(r-.153)-.0035);
   float a=radians(n*27.-135.);
   if(n<10.)INK(mark,(digit((p-.117*vec2(sin(a),cos(a)))/.0075,int(n))-.16)*.0075);
  }
  float a=radians(k*27.-135.);vec2 dir=vec2(sin(a),cos(a));
  INK(vec3(1,.35,.05),seg(p,dir*.045,dir*.132)-.0022);
  INK(vec3(1),(digit((p-vec2(0,.012))/.019,int(e.x))-.17)*.019);
  INK(CYAN,(number((p-vec2(.029,-.063))/.0145,int(v*7.2),3)-.17)*.0145);
  vec2 g=(p-vec2(0,-.1))/.014+1.5;int i=int(floor(g.x));                                // "kmh"
  if(i>=0&&i<3&&abs(g.y-1.5)<.55)INK(vec3(.6),.012*glyph(i==0?3:i==1?14:7,vec2((fract(g.x)-.5)*117.,(1.5-g.y)*160.)));
 }
 // beside the instruments: place in the race, seconds, and the nitro that is left
 vec2 g=uv-vec2(.415,.075);
 INK(PINK,(digit(g/.024,1+int(lead(u,1)>0.)+int(lead(u,2)>0.))-.18)*.024);
 INK(vec3(.8),min(seg(g,vec2(.026,-.024),vec2(.038,.02))-.0014,(digit((g-vec2(.055,-.011))/.013,3)-.17)*.013));
 g=uv-vec2(wide-.405,.064);int cs=int(max(u,0.)*100.);
 INK(vec3(.85),(min(number((g+vec2(.057,0))/.013,cs/100,2),digit((g+vec2(.0208,0))/.013,cs/10%10))-.17)*.013);
 INK(vec3(.85),(digit(g/.013,cs%10)-.17)*.013);INK(vec3(.85),length(g+vec2(.043,.013))-.0025);
 g-=vec2(-.034,.035);float full=1.-.85*sat((u-20.6)/9.4);
 INK(CYAN*(g.x<.1*full-.05?1.:.12),max(abs(g.x)-.05,abs(g.y)-.004));
 return c;
}
void main(){
 if(T>=SEC*10.){ // 5 s of credits, then black
  float unit=R.y*.0042;
  vec2 p=(gl_FragCoord.xy-R.xy*.5)/unit+vec2(58.75,5);
  float w=1.;vec3 c=vec3(0);
  for(int i=0;i<2;i++){                                                          // the sign, then below it its image
   float d=credits(p);
   c+=(vec3(1,.75,.88)*sat((.6-d)*unit+.5)+vec3(1,.05,.42)*(.75*exp(-d*.55)+.2*exp(-d*.09)))*w;
   if(p.y>=-5.)break;
   w=.35*exp(p.y*.06);p.y=-10.-p.y;p.x+=sin(p.y*2.+T*4.)*p.y*.05;                   // a wet floor
  }
  c*=T<SEC*10.+1.6?step(.4,vn(vec2(T*14.,3))):1.;                                  // the tube takes a moment to strike
  O=vec4(c*(smoothstep(SEC*10.,SEC*10.+.5,T)*smoothstep(SEC*10.+6.,SEC*10.+5.,T)),1);
  return;
 }
 vec2 uv=gl_FragCoord.xy/R.xy;
 if(Q.y>0.){O=vec4(texture(H,uv).rgb,1);return;} // debug views
 int S=sceneAt(uv,T);
 vec3 ro,ta,po,pa;camera(S,T,ro,ta);
 float d=textureLod(H,uv,0.).a;
 vec3 rd=rayDir(uv,basis(ro,ta),lens(S,T));
 camera(S,R.w,po,pa);
 vec2 vel=(uv-project(last(ro+rd*dist(d),d)-po,basis(po,pa),lens(S,R.w)));
 float dt=max(T-R.w,.001);
 vel*=min(.5*(1./60.)/dt,1.);                       // 180 degree shutter at 60 Hz
 vel=clamp(vel,S==3?-.06:-.03,S==3?.06:.03);
 if(R.w>=T)vel=vec2(0);
 float focus=length(ta-ro);
 if(S==1||S==4||S==6)focus=6.;if(S==7)focus=length(ro)-2.;if(S==8)focus=mix(16.,5.3,choirLook(T-240.));if(S==9)focus=length(ro);if(S==2)focus=18.;if(S==0)focus=length(ro)-1.05;
 float ap=S==0?.006:S==1?.004:S==5?.0035:S==4?.0018:S==6?.0028:S==9?.0025:.0008;
 float dd=dist(d),coc=min(abs(dd-focus)/max(dd,.1)*ap,.012); // moving cars store a negative depth
 if(S==3)coc=0.;
 float n=fract(52.9829*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584)))+Q.z*.618);
 vec2 cc=uv-.5;
 vec2 ca=cc*dot(cc,cc)*(.008+.014*J.w);             // chromatic aberration kicks with the snare
 vec3 acc=vec3(0),W=vec3(0);
 for(int i=0;i<24;i++){
  float a=(float(i)+n)*2.39996,r=sqrt((float(i)+.5)/24.);
  vec2 off=vec2(cos(a)*R.y/R.x,sin(a))*r*coc+vel*(fract(float(i)*.618+n)-.5);
  float k=float(i%3)-1.;                             // disperse inside the gather
  vec3 m=(k<0.?vec3(1,0,0):k>0.?vec3(0,0,1):vec3(0,1,0))*.75+.25;
  vec4 s=textureLod(H,uv+off+ca*k,log2(max(1.,coc*R.y*.22)));
  float z=dist(s.a),w=z<dd-.5&&abs(z-focus)<focus*.15?.1:1.; // keep sharp foreground from bleeding
  if(SC==3&&S==3)w=(s.a<0.)==(d<0.)?1.:.01;                     // the car stays sharp against the rushing street
  acc+=s.rgb*w*m;W+=w*m;
 }
 vec3 c=acc/W;
 vec3 bl=vec3(0);
 for(int l=2;l<8;l++){
  vec2 px=exp2(float(l))/R.xy*.75;
  vec3 s=textureLod(H,uv+px*vec2(1,.5),float(l)).rgb+textureLod(H,uv+px*vec2(-.5,1),float(l)).rgb
       +textureLod(H,uv+px*vec2(-1,-.5),float(l)).rgb+textureLod(H,uv+px*vec2(.5,-1),float(l)).rgb;
  bl+=max(s*.25-.55,0.);
 }
 c+=bl*.11;
 // anamorphic streak
 for(int i=-6;i<=6;i++)c+=max(textureLod(H,uv+vec2(float(i)*.022,0),5.).rgb-1.2,0.)*vec3(.15,.3,1)*.025*(1.-abs(float(i))/7.);
 c*=S==0?1.1:S==2?.95:1.;
 c=aces(c);
 vec3 gain=S==1?vec3(.95,1.02,1.08):S==2?vec3(1.06,.98,1):S==4?vec3(1.05,1,.93):vec3(1);
 c=pow(c*gain,vec3(1./2.2));
 c=mix(vec3(dot(c,vec3(.299,.587,.114))),c,1.08);
 c*=1.-.32*pow(length(cc*vec2(1.25,1)),2.5);
 if(SC==3&&S==3)c=hud(c,gl_FragCoord.xy);
 // dissolve edge glow, section flash, fade in/out, grain
 float e=dissolve(uv,T);
 if(mod(T,SEC)>SEC-BAR&&T<SEC*9.)c+=vec3(.6,.8,1)*exp(-abs(e)*60.)*.7;
 float since=mod(T,SEC);if(T>SEC&&T<SEC*10.)c+=exp(-since*7.)*.25;
 c*=smoothstep(0.,3.,T);
 c+=(h21(uv*vec2(913,477)+fract(T))-.5)*.028;
 O=vec4(c,1);
}
