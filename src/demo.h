// Portable renderer: scene -> TAA/upsample -> post. The host provides the GL context.
#include "unpack.h"

#define GLF(X) \
 X(unsigned,CreateShader,(unsigned)) \
 X(void,ShaderSource,(unsigned,int,const char*const*,const int*)) \
 X(void,CompileShader,(unsigned)) \
 X(void,GetShaderInfoLog,(unsigned,int,int*,char*)) \
 X(unsigned,CreateProgram,(void)) \
 X(void,ProgramParameteri,(unsigned,unsigned,int)) \
 X(void,AttachShader,(unsigned,unsigned)) \
 X(void,LinkProgram,(unsigned)) \
 X(void,UseProgram,(unsigned)) \
 X(void,GetProgramiv,(unsigned,unsigned,int*)) \
 X(void,GetProgramInfoLog,(unsigned,int,int*,char*)) \
 X(void,Uniform4f,(int,float,float,float,float)) \
 X(void,GenFramebuffers,(int,unsigned*)) \
 X(void,BindFramebuffer,(unsigned,unsigned)) \
 X(void,FramebufferTexture2D,(unsigned,unsigned,unsigned,unsigned,int)) \
 X(void,ActiveTexture,(unsigned)) \
 X(void,TexStorage2D,(unsigned,int,unsigned,int,int)) \
 X(void,GenerateMipmap,(unsigned)) \
 X(void,GenQueries,(int,unsigned*)) \
 X(void,BeginQuery,(unsigned,unsigned)) \
 X(void,EndQuery,(unsigned)) \
 X(void,GetQueryObjectuiv,(unsigned,unsigned,unsigned*)) \
 X(void,BlitFramebuffer,(int,int,int,int,int,int,int,int,unsigned,unsigned)) \
 X(void,DeleteFramebuffers,(int,const unsigned*))
#define DECL(r,n,a) static r (APIENTRY *gl##n##_) a;
GLF(DECL)

enum{TAA=10,POST=12,TEXT=14,PROGS};  // programs 0..9: one per scene id; TAA and post: +1 while the race is on
static unsigned prog[PROGS],tex[4],fbo[4],query;
static int W,H,frameNo,dbgView,queryBusy;
static float scale,maxScale,prevT;
static float fly[8];                  // free camera: x,y,z,on, yaw,pitch
static unsigned target;               // framebuffer the final pass draws into (0 = the window)

static unsigned shader[PROGS];
static void build(int i,int scene,const char *body){ // returns at once when the driver compiles in parallel
    char head[]="#version 450\n#define SC 0\n"; head[24]=(char)('0'+scene);
    const char *src[3]={head,sh_common,body};
    shader[i]=glCreateShader_(0x8B30 /*FRAGMENT*/); prog[i]=glCreateProgram_();
    glShaderSource_(shader[i],3,src,0); glCompileShader_(shader[i]);
    glProgramParameteri_(prog[i],0x8258 /*SEPARABLE*/,1);
    glAttachShader_(prog[i],shader[i]); glLinkProgram_(prog[i]);
}

static void texture(unsigned t,int levels,int w,int h){
    glBindTexture(GL_TEXTURE_2D,t);
    glTexStorage2D_(GL_TEXTURE_2D,levels,0x881A /*RGBA16F*/,w,h);
    glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_MIN_FILTER,levels>1?GL_LINEAR_MIPMAP_LINEAR:GL_LINEAR);
    glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_MAG_FILTER,GL_LINEAR);
    glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_WRAP_S,0x812F /*CLAMP_TO_EDGE*/);
    glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_WRAP_T,0x812F);
}
// (re)build the screen-sized buffers: 0 = scene, 1 and 2 = TAA history. w,h must be at least 128.
static void resize(int w,int h){
    unsigned t[3]; glGenTextures(3,t);
    for(int i=2;i>=0;i--){
        texture(t[i],i?8:1,w,h);
        glBindFramebuffer_(0x8D40,fbo[0]);
        glFramebufferTexture2D_(0x8D40,0x8CE0,GL_TEXTURE_2D,t[i],0);
        if(!i) break;
        glClear(GL_COLOR_BUFFER_BIT);
        if(W){ // carry the history over, so a live resize does not flicker
            glBindFramebuffer_(0x8CA8 /*READ*/,fbo[i]); glBindFramebuffer_(0x8CA9 /*DRAW*/,fbo[0]);
            glBlitFramebuffer_(0,0,W,H,0,0,w,h,GL_COLOR_BUFFER_BIT,GL_LINEAR);
        }
        glBindFramebuffer_(0x8D40,fbo[i]);
        glFramebufferTexture2D_(0x8D40,0x8CE0,GL_TEXTURE_2D,t[i],0);
    }
    glBindFramebuffer_(0x8D40,0);
    if(W) glDeleteTextures(3,tex);
    for(int i=0;i<3;i++) tex[i]=t[i];
    float m=1920.f*1080.f/((float)w*h),rel=W?scale/maxScale:1; // shade at most ~1080p; TAA upsamples the rest
    maxScale=1; while(maxScale*maxScale>m) maxScale-=.05f;
    scale=maxScale*rel;
    W=w; H=h;
}

static void initGL(int w,int h){ // the host provides fatal(), getProc() and progress(0..1)
#define LOAD(r,n,a) if(!(*(void**)&gl##n##_=getProc("gl" #n))) fatal("OpenGL 4.5 required: gl" #n);
    GLF(LOAD)
    unpack();
    // hand every shader to the driver at once, on as many threads as it will use
    void (APIENTRY *threads)(unsigned);
    if(!(*(void**)&threads=getProc("glMaxShaderCompilerThreadsARB"))) *(void**)&threads=getProc("glMaxShaderCompilerThreadsKHR");
    if(threads) threads(~0u);
    for(int i=0;i<10;i++) build(i,i,sh_scene);
    for(int i=0;i<2;i++){ build(TAA+i,3*i,sh_taa); build(POST+i,3*i,sh_post); }
    build(TEXT,0,sh_text);
    for(int n=0;n<PROGS;){                       // the bar keeps moving while they compile
        n=0;
        for(int i=0;i<PROGS;i++){ int c=1; if(threads) glGetProgramiv_(prog[i],0x91B1 /*COMPLETION_STATUS*/,&c); n+=c!=0; }
        progress(.85f*n/PROGS);
    }
    for(int i=0;i<PROGS;i++){
        int ok; glGetProgramiv_(prog[i],0x8B82 /*LINK_STATUS*/,&ok);
        if(!ok){
            static char log[4096]; int len=0;
            glGetShaderInfoLog_(shader[i],sizeof log,&len,log);
            if(!len) glGetProgramInfoLog_(prog[i],sizeof log,0,log);
            fatal(log);
        }
    }
    glGenFramebuffers_(4,fbo);
    resize(w,h);
    glGenTextures(1,&tex[3]); texture(tex[3],1,1040,720);
    glBindFramebuffer_(0x8D40,fbo[3]); glFramebufferTexture2D_(0x8D40,0x8CE0,GL_TEXTURE_2D,tex[3],0);
    // bake the title lettering once and leave it bound to texture unit 2
    glViewport(0,0,1040,720); glUseProgram_(prog[TEXT]); glRects(-1,-1,1,1);
    glActiveTexture_(0x84C2); glBindTexture(GL_TEXTURE_2D,tex[3]); glActiveTexture_(0x84C0);
    // one tiny draw per program: drivers finish compiling at first use, which would stutter mid-demo
    for(int i=0;i<TEXT;i++){
        glUseProgram_(prog[i]);
        glBindFramebuffer_(0x8D40,i>=POST?0:fbo[1]); glViewport(0,0,8,8);
        glRects(-1,-1,1,1); glFinish();
        glBindFramebuffer_(0x8D40,0);
        progress(.85f+.12f*(i+1)/TEXT);
    }
    glBindFramebuffer_(0x8D40,fbo[1]); glClear(GL_COLOR_BUFFER_BIT); glBindFramebuffer_(0x8D40,0);
    glGenQueries_(1,&query);
}

static float halton(int i,int b){ float f=1,r=0; for(;i;i/=b){ f/=b; r+=f*(i%b); } return r; }

static void uniforms(float t,float jx,float jy,float kick,float snare){
    glUniform4f_(0,(float)W,(float)H,t,prevT);
    glUniform4f_(1,jx,jy,kick,snare);
    glUniform4f_(2,scale,(float)dbgView,(float)(frameNo&1023),0);
    glUniform4f_(3,fly[0],fly[1],fly[2],fly[3]);
    glUniform4f_(4,fly[4],fly[5],0,0);
}

static void frame(double time){
    float t=(float)time;
    // adaptive quality: keep the GPU frame around 14 ms
    if(queryBusy==1){
        unsigned ready=0; glGetQueryObjectuiv_(query,0x8867,&ready);
        if(ready){
            unsigned ns; glGetQueryObjectuiv_(query,0x8866,&ns); queryBusy=0;
            if(ns>15000000u && scale>maxScale*.5f) scale-=.02f;
            else if(ns<11000000u && scale<maxScale) scale+=.005f;
        }
    }
    int timing=!queryBusy;
    if(timing) glBeginQuery_(0x88BF /*TIME_ELAPSED*/,query);

    int cur=1+(frameNo&1), old=3-cur, j=frameNo%8+1;
    float jx=halton(j,2)-.5f, jy=halton(j,3)-.5f;
    float kick=envAt(time,0), snare=envAt(time,1);
    int sw=(int)(W*scale), sh=(int)(H*scale);
    int slot=(int)(t/30); slot=slot<0?0:slot>9?9:slot;
    int two=t-30*slot>28.125f && slot<9;          // last bar: dissolve into the next scene
    int race=STYLE[slot]==3||(two&&STYLE[slot+1]==3);
    for(int pass=0;pass<3;pass++){
        glUseProgram_(prog[pass==0?STYLE[slot]:(pass==1?TAA:POST)+race]);
        uniforms(t,jx,jy,kick,snare);
        glBindFramebuffer_(0x8D40,pass==2?target:pass==1?fbo[cur]:fbo[0]);
        glViewport(0,0,pass?W:sw,pass?H:sh);
        if(pass==1){
            glActiveTexture_(0x84C1); glBindTexture(GL_TEXTURE_2D,tex[old]);
            glActiveTexture_(0x84C0); glBindTexture(GL_TEXTURE_2D,tex[0]);
        }
        if(pass==2){ glBindTexture(GL_TEXTURE_2D,tex[cur]); glGenerateMipmap_(GL_TEXTURE_2D); }
        glRects(-1,-1,1,1);
        if(pass==0&&two){
            glUseProgram_(prog[STYLE[slot+1]]);
            uniforms(t,jx,jy,kick,snare);
            glRects(-1,-1,1,1);
        }
    }
    if(timing){ glEndQuery_(0x88BF); queryBusy=1; }
    prevT=t; frameNo++;
}

// one frame rendered at pw x ph, every pixel shaded and 32 jittered passes accumulated; BGR rows out
static void still(int pw,int ph,double time,void *pixels){
    int w=W,h=H; unsigned t,f;
    resize(pw,ph); float old=scale; scale=1;
    glGenTextures(1,&t); glBindTexture(GL_TEXTURE_2D,t);
    glTexStorage2D_(GL_TEXTURE_2D,1,0x8058 /*RGBA8*/,pw,ph);
    glGenFramebuffers_(1,&f); glBindFramebuffer_(0x8D40,f);
    glFramebufferTexture2D_(0x8D40,0x8CE0,GL_TEXTURE_2D,t,0);
    target=f;
    for(int i=0;i<32;i++){ prevT=(float)time-.001f; queryBusy=2; frame(time); glFinish(); }
    glBindFramebuffer_(0x8D40,f);
    glPixelStorei(GL_PACK_ALIGNMENT,4);
    glReadPixels(0,0,pw,ph,0x80E0 /*BGR*/,GL_UNSIGNED_BYTE,pixels);
    target=0; queryBusy=0;
    glBindFramebuffer_(0x8D40,0); glDeleteFramebuffers_(1,&f); glDeleteTextures(1,&t);
    scale=old; resize(w,h);
}
