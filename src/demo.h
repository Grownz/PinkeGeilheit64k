// Portable renderer: scene -> TAA/upsample -> post. The host provides the GL context.
#include "shaders.h"

#define GLF(X) \
 X(unsigned,CreateShaderProgramv,(unsigned,int,const char*const*)) \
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
 X(void,GetQueryObjectuiv,(unsigned,unsigned,unsigned*))
#define DECL(r,n,a) static r (APIENTRY *gl##n##_) a;
GLF(DECL)

enum{TAA=10,POST,TEXT};              // programs 0..9: one per scene id
static unsigned prog[13],tex[4],fbo[4],query;
static int W,H,frameNo,dbgView,queryBusy;
static float scale,maxScale,prevT;

static unsigned program(const char *define,const char *body){
    const char *src[3]={sh_common,define,body};
    unsigned p=glCreateShaderProgramv_(0x8B30 /*FRAGMENT*/,3,src);
    int ok; glGetProgramiv_(p,0x8B82 /*LINK_STATUS*/,&ok);
    if(!ok){ static char log[4096]; glGetProgramInfoLog_(p,sizeof log,0,log); fatal(log); }
    return p;
}

static void initGL(int w,int h){ // the host provides fatal(), getProc() and progress()
#define LOAD(r,n,a) if(!(*(void**)&gl##n##_=getProc("gl" #n))) fatal("OpenGL 4.5 required: gl" #n);
    GLF(LOAD)
    unpack();
    W=w; H=h;
    float m=1920.f*1080.f/((float)w*h);        // shade at most ~1080p; TAA upsamples the rest
    maxScale=1; while(maxScale*maxScale>m) maxScale-=.05f;
    scale=maxScale;
    for(int i=0;i<10;i++){
        char def[]="#define SC 0\n"; def[11]='0'+i;
        prog[i]=program(def,sh_scene);
        progress(i);                          // host: loading bar + event pump
    }
    prog[TAA]=program("",sh_taa); prog[POST]=program("",sh_post); prog[TEXT]=program("",sh_text);
    glGenTextures(4,tex); glGenFramebuffers_(4,fbo);
    for(int i=0;i<4;i++){
        glBindTexture(GL_TEXTURE_2D,tex[i]);
        glTexStorage2D_(GL_TEXTURE_2D,i==1||i==2?8:1,0x881A /*RGBA16F*/,i<3?w:1040,i<3?h:720);
        glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_MIN_FILTER,i==1||i==2?GL_LINEAR_MIPMAP_LINEAR:GL_LINEAR);
        glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_MAG_FILTER,GL_LINEAR);
        glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_WRAP_S,0x812F /*CLAMP_TO_EDGE*/);
        glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_WRAP_T,0x812F);
        glBindFramebuffer_(0x8D40,fbo[i]);
        glFramebufferTexture2D_(0x8D40,0x8CE0,GL_TEXTURE_2D,tex[i],0);
    }
    // bake the title lettering once and leave it bound to texture unit 2
    glViewport(0,0,1040,720); glUseProgram_(prog[TEXT]); glRects(-1,-1,1,1);
    glActiveTexture_(0x84C2); glBindTexture(GL_TEXTURE_2D,tex[3]); glActiveTexture_(0x84C0);
    glGenQueries_(1,&query);
}

static float halton(int i,int b){ float f=1,r=0; for(;i;i/=b){ f/=b; r+=f*(i%b); } return r; }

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
    for(int pass=0;pass<3;pass++){
        glUseProgram_(prog[pass==0?STYLE[slot]:pass==1?TAA:POST]);
        glUniform4f_(0,(float)W,(float)H,t,prevT);
        glUniform4f_(1,jx,jy,kick,snare);
        glUniform4f_(2,scale,(float)dbgView,(float)(frameNo&1023),0);
        glBindFramebuffer_(0x8D40,pass==2?0:pass==1?fbo[cur]:fbo[0]);
        glViewport(0,0,pass?W:sw,pass?H:sh);
        if(pass==1){
            glActiveTexture_(0x84C1); glBindTexture(GL_TEXTURE_2D,tex[old]);
            glActiveTexture_(0x84C0); glBindTexture(GL_TEXTURE_2D,tex[0]);
        }
        if(pass==2){ glBindTexture(GL_TEXTURE_2D,tex[cur]); glGenerateMipmap_(GL_TEXTURE_2D); }
        glRects(-1,-1,1,1);
        if(pass==0&&two){
            glUseProgram_(prog[STYLE[slot+1]]);
            glUniform4f_(0,(float)W,(float)H,t,prevT);
            glUniform4f_(1,jx,jy,kick,snare);
            glUniform4f_(2,scale,(float)dbgView,(float)(frameNo&1023),0);
            glRects(-1,-1,1,1);
        }
    }
    if(timing){ glEndQuery_(0x88BF); queryBusy=1; }
    prevT=t; frameNo++;
}
