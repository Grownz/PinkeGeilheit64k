// Temporal AA + temporal upsampling from the (possibly lower-res) scene buffer.
layout(binding=0) uniform sampler2D C;
layout(binding=1) uniform sampler2D H;
out vec4 O;
vec3 history(vec2 uv){ // 5-tap Catmull-Rom: reprojection without the bilinear blur
 vec2 p=uv*R.xy,c=floor(p-.5)+.5,f=p-c;
 vec2 w0=f*(-.5+f*(1.-.5*f)),w1=1.+f*f*(-2.5+1.5*f),w2=f*(.5+f*(2.-1.5*f)),w3=f*f*(-.5+.5*f);
 vec2 w12=w1+w2,a=(c-1.)/R.xy,m=(c+w2/w12)/R.xy,b=(c+2.)/R.xy;
 vec4 s=vec4(textureLod(H,vec2(m.x,a.y),0.).rgb,1)*(w12.x*w0.y)+vec4(textureLod(H,vec2(a.x,m.y),0.).rgb,1)*(w0.x*w12.y)
       +vec4(textureLod(H,m,0.).rgb,1)*(w12.x*w12.y)+vec4(textureLod(H,vec2(b.x,m.y),0.).rgb,1)*(w3.x*w12.y)
       +vec4(textureLod(H,vec2(m.x,b.y),0.).rgb,1)*(w12.x*w3.y);
 return max(s.rgb/s.a,0.);
}
void main(){
 vec2 uv=gl_FragCoord.xy/R.xy;
 vec2 ts=vec2(textureSize(C,0)),res=floor(R.xy*Q.x);
 vec2 su=clamp(uv*res-J.xy,vec2(.5),res-.5)/ts;
 vec4 c=textureLod(C,su,0.);
 vec3 mn=c.rgb,mx=c.rgb;float d=c.a;
 for(int i=0;i<9;i++){
  vec4 s=texelFetch(C,clamp(ivec2(uv*res)+ivec2(i%3-1,i/3-1),ivec2(0),ivec2(res)-1),0);
  mn=min(mn,s.rgb);mx=max(mx,s.rgb);d=min(d,s.a);
 }
 int S=sceneAt(uv,T);
 vec3 ro,ta,po,pa;camera(S,T,ro,ta);camera(S,R.w,po,pa);
 vec3 rd=rayDir(uv,basis(ro,ta),lens(S,T));
 vec2 pu=project(ro+rd*d-po,basis(po,pa),lens(S,R.w));
 bool ok=all(equal(pu,clamp(pu,0.,1.)))&&R.w<T&&sceneAt(uv,R.w)==S;
 vec3 o=c.rgb;
 if(ok&&Q.y==0.){
  vec3 h=history(pu);
  vec3 pad=(mx-mn)*.2;
  h=clamp(h,mn-pad,mx+pad);
  float vel=length((pu-uv)*R.xy);
  float k=mix(.92,.75,sat(vel/20.));
  // luminance-weighted blend suppresses fireflies
  float wc=(1.-k)/(1.+dot(c.rgb,vec3(.33))),wh=k/(1.+dot(h,vec3(.33)));
  o=(c.rgb*wc+h*wh)/(wc+wh);
 }
 if(S==3&&F.w==0.){ // video feedback: zoom + twist of last frame
  float s=clamp((T-R.w)*60.,0.,3.);                  // same trails at any frame rate
  vec2 f=(uv-.5)*rot(.012*s)*pow(.975,s)+.5;
  o=max(o,textureLod(H,f,0.).rgb*pow(vec3(.8,.77,.86)*(.86+.1*J.z),vec3(s)));
 }
 if(any(isnan(o)))o=vec3(0);
 O=vec4(o,c.a);
}
