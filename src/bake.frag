// Runs once at start-up, slice by slice: bakes the choir into two 3D atlases of signed distances. J.x = slice, J.y = 0 bodies, 1 heads
// and hands. The surplices come from a cloth simulation (tools/), stored as cosine waves and handed over in C; the rest is modelled here.
layout(binding=3) uniform sampler3D C;
out vec4 O;
float smin(float a,float b,float k){float h=max(k-abs(a-b),0.)/k;return min(a,b)-h*h*k*.25;}
float smax(float a,float b,float k){return -smin(-a,-b,k);}
float ell(vec3 p,vec3 r){float a=length(p/r);return a*(a-1.)/max(length(p/(r*r)),.01);}
float cap(vec3 p,vec3 a,vec3 b,float r,float s){p-=a;b-=a;float k=sat(dot(p,b)/dot(b,b));return length(p-b*k)-mix(r,s,k);}
float box(vec3 p,vec3 b){p=abs(p)-b;return length(max(p,0.))+min(max(p.x,max(p.y,p.z)),0.);}

// feet at the origin, facing -z, 1.72 m tall. r white linen, g red wool, b nothing, a black
vec4 body(vec3 p,int b){
 vec3 u=(p-vec3(-.44,.44,-.42))/vec3(.88,1.02,.68),v=clamp(u,.007,.993);
 float o=length((u-v)*vec3(.88,.8,.68)),c=texture(C,vec3(v.zy,(v.x+float(b))/3.)).r,a=atan(p.x,p.z);
 if(u.y<0.)o=length((u-v).xz);
 c=c>0.?length(vec2(c,o)):c+o;
 // pleats finer than the waves reach; never thinner than the cassock below; shoulders that slope away from the neck
 vec2 w=p.xz/(length(p.xz)+.01);
 c-=((vn(w*4.5+p.y*.8)-.3)*.03+(vn(p.xz*30.+p.y*2.)-.3)*.015)*smoothstep(1.42,1.05,p.y)+vn(w*11.-p.y)*.006-.004;
 float x=abs(p.x),k=sat(p.y/.6),top=p.y-1.455+.3*max(x-.07,0.),
  r=length(p.xz*vec2(1,1.12))-mix(.245,.19,k)-(1.-k)*(.011*sin(a*9.+2.*sin(a*2.+float(b)))+.006*sin(a*23.)),
  linen=max(smax(smin(c,r-.022+.4*max(p.y-.47,0.),.03),top,.02),.475+.008*sin(a*5.)-p.y);
 if(b<2)linen=max(linen,-max(c+.017,p.z+.19));                    // the sleeves are hollow
 float wool=max(max(r,p.y-.5),.055-p.y),dark=ell(vec3(x-.085,p.y-.03,p.z+.16),vec3(.05,.045,.13));
 if(b<2){
  vec3 q=vec3(x,p.yz);float s=step(0.,p.x);
  wool=min(wool,cap(q,vec3(.2,1.13,-.19),b<1?vec3(.12,mix(1.15,1.17,s),-.3):vec3(.1,mix(1.2,1.215,s),-.3),.036,.036));
  wool=min(wool,cap(q,vec3(.12,1.15+.05*float(b),-.27),vec3(.114,1.13+.035*float(b),-.345),.035,.032));
 }else{                                                              // the hood: a V of red silk, lined in black
  float e=(x-.33*(p.y-.84))*.95,f=(x-.31*(p.y-.7))*.95,i=(.3*(p.y-1.2)-x)*.95,g=max(-p.z,top-.02);
  wool=min(wool,max(smax(c-.02-.003*sin(e*110.+p.y*5.),max(e,i),.012),g));
  dark=min(dark,max(smax(c-.012,max(f,i),.01),g));
 }
 return vec4(linen,wool,9,dark);
}
// k: 0-2 boys, 3-6 grown-ups, 7 the conductor; the middle of the skull is the origin. r skin, g hair, b linen, a wool or spectacles
vec4 head(vec3 p,int k){
 float y=k<3?1.:0.,x=abs(p.x),h=fract(float(k)*.618+.3),a=atan(p.x,-p.z);
 vec3 m=vec3(x,p.yz);
 float wide=1.+.1*(h-.5)+.04*y;m.x/=wide;
 float d=ell(m-vec3(0,.034,.012),vec3(.073,.084,.096));                                   // skull
 float skull=d;
 d=smin(d,ell(m-vec3(0,-.036+.006*y,-.03),vec3(.057,.083-.008*y,.06)),.03);                 // face
 d=smin(d,cap(m,vec3(.044,-.062,-.005),vec3(.012,-.104+.01*y,-.066),.017,.017),.03);         // jaw to chin
 d=smin(d,length(m-vec3(.04,-.026,-.062))-.0185-.003*y,.035);                               // cheeks
 d=smin(d,cap(m,vec3(.008,.024,-.083),vec3(.04,.026,-.066),.010,.009),.02);                 // brow
 d=smax(d,.017-length(m-vec3(.031,.002,-.099)),.018);                                      // sockets
 d=min(d,length(m-vec3(.031,.001,-.074))-.0135);                                            // eyeballs behind lowered lids
 float n=cap(m,vec3(0,.014,-.088),vec3(0,-.034-.004*h,-.110-.006*h+.006*y),.006,.0095);
 n=smin(n,length(m-vec3(.0115,-.040,-.099))-.0075,.008);
 d=smin(d,n,.012);
 d=smax(d,.0032-length(m-vec3(.006,-.0465,-.103)),.004);
 vec3 e=m-vec3(0,-.0705+.005*y,-.088);
 float l=length(vec2(max(e.x-.010,0.),e.y));                                                // lips around a cavity
 d=smin(d,length(vec2(l-.0062,e.z+.0015-e.x*e.x*18.))-.0036,.007);
 d=smax(d,-max(l-.0045,e.z-.03),.003);
 vec3 r=m-vec3(.077,-.012,.006);r.xz*=rot(-.35);
 float ear=smax(ell(r,vec3(.008,.031,.019)),.012-length(r-vec3(.008,.004,-.002)),.006);
 float neck=cap(p,vec3(0,-.05,.022),vec3(0,-.23,.03),.052-.006*y,.054-.004*y);
 neck=smin(neck,cap(m,vec3(.05,-.05,.02),vec3(.012,-.18,-.022),.008,.009),.02);
 d=smin(smin(d,neck,.03),ear,.008);
 // hair: a shell over the skull, cut off by a hairline that runs from the brow past the ear to the nape
 float s=smoothstep(.06,-.07,p.z),fringe=k==1||k==4?.018:k==5?-.03:k==3||k>5?-.012:0.;
 float line=mix(-.082,.056-fringe+.012*vn(p.xz*90.+h*9.)+.1*p.x*(h-.5)-.02*smoothstep(.05,.075,x)*s,s)-p.y;
 float curl=vn(vec2(a*9.,p.y*50.)+h*50.)*vn(p.xz*60.+h*9.),lock=vn(vec2(a*22.+p.y*35.*(h-.4),p.y*13.)+9.);
 float t=k==0||k==6?.012+.024*curl:.007+.013*lock+(k==3||k>6?.004+.05*p.x*sat(p.y*9.):.008)*sat(p.y*12.);
 float hair=ell(m-vec3(0,.037,.014),vec3(.074,.084,.097)+t);
 if(k==5)hair=max(hair,p.y-.042+.02*lock);                                                  // going bald
 hair=smax(hair,line,.012);
 if(k==4)hair=min(hair,max(max(length(p.xz*vec2(1,.95)-vec2(0,.022))-.094-.01*lock,abs(p.y+.06)-.13),min(.064-x,-.035-p.z))); // shoulder-length
 // linen and wool at the neck
 float q=length(p.xz-vec2(0,.027)),white,red=max(length(vec2(q-.063,(p.y+.172-.1*(p.z-.03))*.6))-.013,-1.);
 if(y>0.){float f=p.y+.157-.06*(p.z-.03);white=max(abs(q-.068-.012*sat(f*30.+.5)-.009*sin(a*17.)*sat(f*30.+.3))-.0032,abs(f-.008)-.022);}
 else white=max(abs(q-.058)-.004,abs(p.y+.145-.12*(p.z-.03))-.016);
 if(k==2||k==6){                                                                      // spectacles
  vec2 g=abs(vec2(x-.034,p.y+.001))-vec2(.012,.007);
  float w=length(max(g,0.))-.011;
  red=min(red,length(vec2(w,p.z+.099-x*.25))-.0022);
  red=min(red,cap(m,vec3(.057,.004,-.084),vec3(.079,.006,.0),.002,.002));
  red=min(red,cap(m,vec3(0,.004,-.101),vec3(.013,.004,-.099),.002,.002));
 }
 return vec4(d,hair,white,red);
}
// both hands around an open book: y up the page, z towards the reader. r skin, g cover, b paper
vec4 hands(vec3 p){
 vec3 m=vec3(abs(p.x),p.yz);float z=m.x*.25;
 float d=cap(m,vec3(.114,-.128,.008),vec3(.142,-.095,.022),.024,.024);
 for(int i=0;i<4;i++){
  float f=float(i)*.0205-.095;vec3 a=vec3(.156,f,.022),b=vec3(.122,f+.012,.016),c=vec3(.088-.004*float(i&1),f+.013,.0085);
  d=smin(d,min(cap(m,a,b,.0095,.0085),cap(m,b,c,.0085,.007)),.009);
 }
 d=smin(d,min(cap(m,vec3(.145,-.11,.045),vec3(.143,-.075,.058),.012,.0105),cap(m,vec3(.143,-.075,.058),vec3(.126,-.045,.0555),.0105,.0085)),.012);
 m.z-=z;
 return vec4(d,box(m-vec3(.083,0,0),vec3(.083,.118,.0025)),box(m-vec3(.079,0,.008-m.x*.02),vec3(.079,.112,.0055)),9);
}
// the conductor's raised forearm, elbow at the origin, y towards the open hand
vec4 forearm(vec3 p){
 float d=cap(p,vec3(0,.2,0),vec3(0,.262,0),.024,.022);
 d=smin(d,box(p-vec3(0,.31,-.004),vec3(.028,.032,.004))-.011,.02);
 for(int i=0;i<4;i++){
  float x=(float(i)-1.5)*.0195,l=i==0||i==3?.032:.04;vec3 b=vec3(x*1.25,.352+l,-.008);
  d=smin(d,min(cap(p,vec3(x,.348,-.002),b,.0095,.0088),cap(p,b,b+vec3(x*.1,l*.7,-.018),.0088,.007)),.008);
 }
 d=smin(d,min(cap(p,vec3(-.03,.285,-.01),vec3(-.056,.325,-.02),.013,.011),cap(p,vec3(-.056,.325,-.02),vec3(-.062,.357,-.03),.011,.0085)),.014);
 return vec4(d,9,max(length(p.xz)-.036,abs(p.y-.222)-.012),max(length(p.xz)-.047+.03*p.y,abs(p.y-.1)-.115));
}
vec4 field(vec3 u,int k){
 if(J.y<1.)return body(vec3(-.46,0,-.44)+u*vec3(.92,1.48,.72),k);
 if(k<8)return head(vec3(-.135,-.215,-.155)+u*vec3(.27,.36,.3),k);
 return k<9?hands(vec3(-.19,-.18,-.05)+u*vec3(.38,.32,.15)):forearm(vec3(-.11,-.05,-.11)+u*vec3(.22,.5,.22));
}
void main(){
 vec3 N=J.y<1.?vec3(128,208,100):vec3(96,128,104),S=J.y<1.?vec3(.92,1.48,.72):vec3(.27,.36,.3);
 int k=int(J.x/N.z);if(J.y>0.&&k>7)S=k<9?vec3(.38,.32,.15):vec3(.22,.5,.22);
 vec3 u=vec3(gl_FragCoord.xy,mod(J.x,N.z)+.5)/N;
 // dividing by the slope turns a displaced field back into a safe distance
 vec4 d=field(u,k),g=vec4(0);
 for(int i=0;i<3;i++){vec3 e=vec3(0);e[i]=.0015;vec4 s=(field(u+e/S,k)-field(u-e/S,k))/.003;g+=s*s;}
 O=d/max(sqrt(g),1.);
}
