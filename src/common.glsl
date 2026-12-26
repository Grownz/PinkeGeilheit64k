#version 450
// Shared by all three passes: uniforms, hashes, the timeline and the camera.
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

float choirLook(float u){return smoothstep(11.,17.,u)*(1.-smoothstep(23.,28.,u));}
void camera(int s,float t,out vec3 ro,out vec3 ta){
 float u=t-SEC*float(SLOT[s]);
 if(s==0){float a=1.+u*.11-.075*max(u-15.,0.),r=mix(3.3,1.85,smoothstep(0.,30.,u))-.2*smoothstep(15.,30.,u);
  ro=vec3(cos(a)*r,.9*sin(u*.09),sin(a)*r);ta=vec3(0);}
 else if(s==1){ro=vec3(sin(u*.21)*.7,1.7+.7*sin(u*.13),u*1.1);ta=ro+vec3(sin(u*.11)*.8,.08*sin(u*.17),2.5);}
 else if(s==2){ro=vec3(sin(u*.15)*.3,2.4+smoothstep(8.,28.,u)*15.,u*4.);
  ta=ro+vec3(sin(u*.1)*.6,.25-smoothstep(12.,28.,u)*.7,2.);}
 else if(s==3){ro=vec3(0,0,u*1.4);ta=ro+vec3(sin(u*.2)*.35,cos(u*.17)*.35,1);}
 else if(s==4){ro=vec3(sin(u*.16)*2.6,2.4+sin(u*.09),u*.8);ta=vec3(sin(u*.07),3.9,ro.z+7.);}
 else if(s==6){ro=vec3(sin(u*.13)*1.5,2.7+sin(u*.17)*.6,u);ta=ro+vec3(sin(u*.09),.05+.9*smoothstep(17.,29.,u),2.5);}
 else if(s==7){float a=u*.05-.7,r=mix(12.,7.8,smoothstep(0.,30.,u));
  ro=vec3(sin(a)*r,1.6+1.8*sin(u*.11),-cos(a)*r);ta=vec3(-.8,1.3,0);}
 else if(s==8){float k=smoothstep(8.,29.,u);ro=vec3(sin(u*.14)*1.6*(1.-.7*k),2.2+2.2*k,1.+u*1.18);
  ta=ro+vec3(sin(u*.09)*.25*(1.-k),.2+.25*k,1);
  ta=ro+normalize(mix(normalize(ta-ro),normalize(vec3(0,1.75,42.4)-ro),choirLook(u)));}
 else if(s==9){float a=.5*sin(u*.13)*(1.-smoothstep(17.,27.,u)),k=smoothstep(1.,18.,u),r=mix(5.6,8.4,k);
  ro=vec3(sin(a)*r,mix(.9,3.3,k),cos(a)*r);ta=vec3(0,mix(.5,3.1,smoothstep(3.,18.,u)),0);}
 else{float a=u*.17-.1*max(u-16.,0.),r=7.5+1.8*sin(u*.23);ro=vec3(cos(a)*r,2.7+1.5*sin(u*.31),sin(a)*r);ta=vec3(0,mix(1.8,2.1,smoothstep(14.,26.,u)),0);}
 if(F.w>0.){
  vec3 d=normalize(ta-ro);float b=atan(d.x,d.z),y=b+G.x,p=clamp(asin(d.y)+G.y,-1.5,1.5);
  ro+=vec3(F.x*cos(b)+F.z*sin(b),F.y,F.z*cos(b)-F.x*sin(b));
  ta=ro+vec3(sin(y)*cos(p),sin(p),cos(y)*cos(p));
 }
}
mat3 basis(vec3 ro,vec3 ta){vec3 w=normalize(ta-ro),u=normalize(cross(w,vec3(0,1,0)));return mat3(u,cross(u,w),w);}
float lens(int s,float t){ // focal length; scenes 0 and 5 end on a slow zoom into their fractal
 float u=t-SEC*float(SLOT[s]);
 if(s==8)return 1.6*(1.+2.3*choirLook(u));
 return s==0?1.6*(1.+2.*smoothstep(13.,30.,u)):s==5?1.6*(1.+2.3*smoothstep(14.,29.5,u)):1.6;
}
vec3 rayDir(vec2 uv,mat3 m,float f){return normalize(m*vec3((uv*2.-1.)*vec2(R.x/R.y,1),f));}
// screen uv of world point v (relative to the camera); used for reprojection
vec2 project(vec3 v,mat3 m,float f){v=v*m;return v.xy/v.z*f*vec2(R.y/R.x,1)*.5+.5;}
