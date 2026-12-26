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
 float d=min(abs(length(p-vec2(5.2,5))-5.2),arc(p,vec2(5.2,5),2.5,45.,315.));            // copyright sign
 vec2 q=p-vec2(15,0);
 d=min(d,min(arc(q,vec2(5,5),5.,40.,360.),seg(q,vec2(10,5),vec2(5.6,5))));                // G
 q=p-vec2(28,0);d=min(d,min(seg(q,vec2(0),vec2(0,7)),arc(q,vec2(3.2,3.8),3.2,55.,180.)));  // r
 q=p-vec2(35,0);d=min(d,abs(length(q-vec2(3.5))-3.5));                                     // o
 q=p-vec2(45,0);d=min(d,min(min(seg(q,vec2(0,7),vec2(2.2,0)),seg(q,vec2(2.2,0),vec2(4.5,6))),
                            min(seg(q,vec2(4.5,6),vec2(6.8,0)),seg(q,vec2(6.8,0),vec2(9,7))))); // w
 q=p-vec2(57,0);d=min(d,min(min(seg(q,vec2(0),vec2(0,7)),arc(q,vec2(3,4),3.,0.,180.)),seg(q,vec2(6,4),vec2(6,0)))); // n
 q=p-vec2(66,0);d=min(d,min(min(seg(q,vec2(0,7),vec2(6,7)),seg(q,vec2(6,7),vec2(0))),seg(q,vec2(0),vec2(6,0))));    // z
 d=min(d,seg(p,vec2(75.4,.6),vec2(74.4,-2)));                                              // ,
 d=min(d,two(p-vec2(82,0)));
 q=p-vec2(91,0);d=min(d,min(min(arc(q,vec2(3,7),3.,0.,180.),arc(q,vec2(3),3.,180.,360.)),
                            min(seg(q,vec2(0,3),vec2(0,7)),seg(q,vec2(6,3),vec2(6,7))))); // 0
 d=min(d,two(p-vec2(100,0)));
 q=p-vec2(109,0);d=min(d,min(min(abs(length(q-vec2(3))-3.),seg(q,vec2(0,3),vec2(0,4))),arc(q,vec2(6,4),6.,108.,180.))); // 6
 return d;
}
void main(){
 if(T>=SEC*10.){ // 5 s of credits, then black
  float unit=R.y*.0042;
  float d=credits((gl_FragCoord.xy-R.xy*.5)/unit+vec2(57.5,5));
  O=vec4(vec3(sat((.6-d)*unit+.5)*smoothstep(SEC*10.,SEC*10.+.5,T)*smoothstep(SEC*10.+6.,SEC*10.+5.,T)),1);
  return;
 }
 vec2 uv=gl_FragCoord.xy/R.xy;
 if(Q.y>0.){O=vec4(texture(H,uv).rgb,1);return;} // debug views
 int S=sceneAt(uv,T);
 vec3 ro,ta,po,pa;camera(S,T,ro,ta);camera(S,R.w,po,pa);
 float d=textureLod(H,uv,0.).a;
 vec3 rd=rayDir(uv,basis(ro,ta),lens(S,T));
 vec2 vel=(uv-project(ro+rd*d-po,basis(po,pa),lens(S,R.w)));
 float dt=max(T-R.w,.001);
 vel*=min(.5*(1./60.)/dt,1.);                       // 180 degree shutter at 60 Hz
 vel=clamp(vel,-.03,.03);
 if(R.w>=T||S==3)vel=vec2(0);
 float focus=length(ta-ro);
 if(S==1||S==4||S==6)focus=6.;if(S==7)focus=length(ro)-2.;if(S==8)focus=16.;if(S==9)focus=length(ro);if(S==2)focus=18.;if(S==0)focus=length(ro)-1.05;
 float ap=S==0?.006:S==1?.004:S==5?.0035:S==4?.0018:S==6?.0028:S==9?.0025:.0008;
 float coc=min(abs(d-focus)/max(d,.1)*ap,.012);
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
  float w=s.a<d-.5&&abs(s.a-focus)<focus*.15?.1:1.; // keep sharp foreground from bleeding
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
 c*=S==0?1.1:S==2?.95:S==3?.9:1.;
 c=aces(c);
 vec3 gain=S==1?vec3(.95,1.02,1.08):S==2?vec3(1.06,.98,1):S==4?vec3(1.05,1,.93):vec3(1);
 c=pow(c*gain,vec3(1./2.2));
 c=mix(vec3(dot(c,vec3(.299,.587,.114))),c,1.08);
 c*=1.-.32*pow(length(cc*vec2(1.25,1)),2.5);
 // dissolve edge glow, section flash, fade in/out, grain
 float e=dissolve(uv,T);
 if(mod(T,SEC)>SEC-BAR&&T<SEC*9.)c+=vec3(.6,.8,1)*exp(-abs(e)*60.)*.7;
 float since=mod(T,SEC);if(T>SEC&&T<SEC*10.)c+=exp(-since*7.)*.25;
 c*=smoothstep(0.,3.,T);
 c+=(h21(uv*vec2(913,477)+fract(T))-.5)*.028;
 O=vec4(c,1);
}
