// Windows x64 host, no CRT. ESC quits; +/- set the volume; F2 saves a still; F = free camera; "-w" runs in a 1280x720 window.
// Debug build (/DDEBUG): space or P = pause, arrows = seek 5 s, D = next scene, R = restart, 0-3 = views, "-shot" renders stills.
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <mmsystem.h>
#include <GL/gl.h>

int _fltused;
extern IMAGE_DOS_HEADER __ImageBase;
#pragma function(memset)
void *memset(void *d,int c,size_t n){ unsigned char *p=d; while(n--) *p++=(unsigned char)c; return d; }
#pragma function(memcpy)
void *memcpy(void *d,const void *s,size_t n){ unsigned char *a=d; const unsigned char *b=s; while(n--) *a++=*b++; return d; }

__declspec(dllexport) const DWORD NvOptimusEnablement=1;              // pick the discrete GPU
__declspec(dllexport) const int AmdPowerXpressRequestHighPerformance=1;

static void fatal(const char *m){
#ifdef DEBUG
    HANDLE f=CreateFileA("error.log",GENERIC_WRITE,0,0,CREATE_ALWAYS,0,0); DWORD n;
    WriteFile(f,m,lstrlenA(m),&n,0); CloseHandle(f); ExitProcess(1);
#endif
    MessageBoxA(0,m,"demo",MB_ICONERROR); ExitProcess(1);
}
static void *getProc(const char *n){ return (void*)wglGetProcAddress(n); }
static HDC dc;
static HWND win;
static int quit,running;
static void step(void);
static double qpc(void){
    LARGE_INTEGER c,f; QueryPerformanceCounter(&c); QueryPerformanceFrequency(&f);
    return (double)c.QuadPart/(double)f.QuadPart;
}
static float shown;
static void progress(float goal){ // one frame of the thin pink loading bar; keeps Windows responsive
    MSG msg; while(PeekMessageA(&msg,0,0,0,PM_REMOVE)) DispatchMessageA(&msg);
    if(quit) ExitProcess(0);
    // glide towards the real progress, and creep while a long compile reports nothing
    static double first,last; double now=qpc(); if(!first) first=last=now;
    float dt=(float)(now-last),age=(float)(now-first),creep=.8f*age/(age+5); last=now;
    if(goal<creep) goal=creep;
    if(goal>shown){
        float step=(goal-shown)*dt*5; if(step<dt*.05f) step=dt*.05f;
        shown+=step<goal-shown?step:goal-shown;
    }
    RECT c; GetClientRect(win,&c); int winW=c.right,winH=c.bottom;
    float len=winW/2*shown; int full=(int)len; float part=len-full;   // fractional last pixel
    glClear(GL_COLOR_BUFFER_BIT); glEnable(GL_SCISSOR_TEST);
    glClearColor(1,.11f,.46f,1); glScissor(winW/4,winH/2,full,4); glClear(GL_COLOR_BUFFER_BIT);
    glClearColor(part,.11f*part,.46f*part,1); glScissor(winW/4+full,winH/2,1,4); glClear(GL_COLOR_BUFFER_BIT);
    glClearColor(0,0,0,1); glDisable(GL_SCISSOR_TEST);
    SwapBuffers(dc);
}

#include "synth.h"
#include "demo.h"

static short pcm[NSAMP*2];
static DWORD WINAPI synthThread(void *p){ synth((short*)p); return 0; }
static HWAVEOUT wo;
static WAVEHDR hdr;

static void volume(int step){ // of this program's stream only, in sixteenths of full scale
    DWORD v; if(waveOutGetVolume(wo,&v)) return;
    int l=(int)(v&0xFFFF)+step*0x1000;
    l=l<0?0:l>0xFFFF?0xFFFF:l;
    waveOutSetVolume(wo,(DWORD)l*0x10001u);
}
#ifndef DEBUG
#include "update.h"
#endif
static int has(const char *s,const char *k){
    for(;*s;s++){ int i=0; while(k[i]&&s[i]==k[i]) i++; if(!k[i]) return 1; }
    return 0;
}
static int playFrom(int sample){ // nonzero on success
#ifdef DEBUG
    waveOutReset(wo);
    if(hdr.dwFlags) waveOutUnprepareHeader(wo,&hdr,sizeof hdr);
    memset(&hdr,0,sizeof hdr);
#endif
    hdr.lpData=(char*)(pcm+sample*2); hdr.dwBufferLength=(NSAMP-sample)*4;
    return !waveOutPrepareHeader(wo,&hdr,sizeof hdr) && !waveOutWrite(wo,&hdr,sizeof hdr);
}
static LRESULT CALLBACK wndProc(HWND h,UINT m,WPARAM w,LPARAM l){
    if(m==WM_CLOSE||m==WM_DESTROY||(m==WM_KEYDOWN&&w==VK_ESCAPE)) quit=1;
    if(m==WM_GETMINMAXINFO){ POINT *p=&((MINMAXINFO*)l)->ptMinTrackSize; p->x=340; p->y=240; return 0; }
    if(running&&!quit){ // dragging the border runs a loop inside Windows: a timer keeps us drawing
        if(m==WM_ENTERSIZEMOVE) SetTimer(h,1,1,0);
        if(m==WM_EXITSIZEMOVE) KillTimer(h,1);
        if(m==WM_TIMER||m==WM_SIZE) step();
    }
    return DefWindowProcA(h,m,w,l);
}

static unsigned char bmp[3840*2160*3];
static void save(const char *name,const void *head,int hn,const void *data,int n){
    HANDLE f=CreateFileA(name,GENERIC_WRITE,0,0,CREATE_ALWAYS,0,0); DWORD w;
    WriteFile(f,head,hn,&w,0); WriteFile(f,data,n,&w,0); CloseHandle(f);
}
// F2: a supersampled still of the current moment, up to 3840x2160, written beside the demo
static void photo(double t){
    int ph=2160,pw=ph*W/H;
    if(pw>3840){ pw=3840; ph=pw*H/W; }
    pw&=~3; if(pw<128||ph<128) return;
    float keep=prevT;
    still(pw,ph,t,bmp);
    prevT=keep;
    int size=pw*ph*3;
#pragma pack(push,1)
    struct{ WORD t; DWORD s,r,o; BITMAPINFOHEADER i; } h={0x4D42,54+size,0,54,{40,pw,ph,1,24,0,size}};
#pragma pack(pop)
    char name[32]; wsprintfA(name,"photo%u.bmp",(unsigned)(qpc()*1000)); save(name,&h,54,bmp,size);
}

#ifdef DEBUG
// render stills + GPU timings at fixed times, dump the soundtrack as WAV
static void shots(HDC dc,const char *cmd_){
    static const float at[]={12,42,66,84,105,135,165,192,222,250,262,284,295};
    static char log[2048]; int len=0;
    const char *one=cmd_;  // -t=66 renders just that second
    while(*one&&!(one[0]=='-'&&one[1]=='t'&&one[2]=='=')) one++;
    float single=0; if(*one) for(one+=3;*one>='0'&&*one<='9';one++) single=single*10+*one-'0';
    for(int s=0;s<(single?1:(int)(sizeof at/sizeof *at));s++){
        float now=single?single:at[s];
        scale=maxScale; prevT=1e9f;
        double ms=0;
        for(int f=0;f<30;f++){
            MSG msg; while(PeekMessageA(&msg,0,0,0,PM_REMOVE)) DispatchMessageA(&msg);
            double a=qpc(); queryBusy=2; frame(now-(29-f)/60.0); glFinish();
            if(f>=10) ms+=(qpc()-a)*50;
            if(f<29) SwapBuffers(dc);
        }
        glReadPixels(0,0,W,H,0x80E0 /*BGR*/,GL_UNSIGNED_BYTE,bmp);
        int size=W*H*3;
#pragma pack(push,1)
        struct{ WORD t; DWORD s,r,o; BITMAPINFOHEADER i; } h={0x4D42,54+size,0,54,{40,W,H,1,24,0,size}};
#pragma pack(pop)
        char name[32]; wsprintfA(name,"shot%02d.bmp",s); save(name,&h,54,bmp,size);
        len+=wsprintfA(log+len,"t=%3d  gpu %d us  err %d\r\n",(int)now,(int)(ms*1000),glGetError());
        SwapBuffers(dc);
    }
    save("timing.txt",log,len,"",0);
    struct{ DWORD riff,n,wave,fmt,fl; WORD tag,ch; DWORD sr,bps; WORD ba,bits; DWORD data,dn; }
      w={'FFIR',36+sizeof pcm,'EVAW',' tmf',16,1,2,SR,SR*4,4,16,'atad',sizeof pcm};
    if(!single) save("music.wav",&w,44,pcm,sizeof pcm);
}
#endif

static int base,paused,audio;
static double start,t;
static int flying;
static double flyFrom,lastStep;
static POINT mouse;
static __declspec(noinline) int down(int key){ return GetAsyncKeyState(key)&0x8000; }
// WASD move, Q/E down/up, shift faster, drag or arrow keys look, N/B next/previous scene
static void steer(float dt){
    static int held;
    POINT p; GetCursorPos(&p);
    float dx=(float)(p.x-mouse.x),dy=(float)(p.y-mouse.y); mouse=p;
    int moved=0;
    prevT=(float)t-.0001f; if(GetForegroundWindow()!=win) return;
    int scene=(int)(t/30);
    float v=dt*(scene==0?.8f:5)*(down(VK_SHIFT)?4:1),turn=dt*1.5f;
    float yaw=0,pitch=0;
    if(down(VK_LBUTTON)){ yaw=-dx*.004f; pitch=-dy*.004f; }
    yaw+=turn*(!!down(VK_LEFT)-!!down(VK_RIGHT)); pitch+=turn*(!!down(VK_UP)-!!down(VK_DOWN));
    int ahead=!!down('W')-!!down('S'),side=!!down('D')-!!down('A'),up=!!down('E')-!!down('Q');
    moved=yaw!=0||pitch!=0||ahead||side||up;
    fly[4]+=yaw; fly[5]+=pitch;
    float s=sn(fly[4]/6.2832f),c=sn(fly[4]/6.2832f+.25f);
    fly[0]+=(ahead*s-side*c)*v; fly[2]+=(ahead*c+side*s)*v; fly[1]+=up*v;
    int next=down('N')?1:down('B')?9:0;
    if(next&&!held){
        t=(scene+next)%10*30+15;
        fly[0]=fly[1]=fly[2]=fly[4]=fly[5]=0; moved=1;
    }
    held=next;
    if(moved) prevT=1e9f; // still: accumulate; moving: drop the history
}
static void freeCamera(void){ // F: freeze the demo and look around; F again resumes where it was
    flying=!flying;
    if(flying){
        flyFrom=t; if(t>=300) t=285;   // from the credits: the title scene
        fly[0]=fly[1]=fly[2]=fly[4]=fly[5]=0; fly[3]=1;
        GetCursorPos(&mouse); lastStep=qpc();
        if(audio) waveOutPause(wo);
    }else{
        t=flyFrom; fly[3]=0;
        if(!paused){ if(audio) waveOutRestart(wo); start=qpc()-t; }
    }
}
static void step(void){
    RECT c; GetClientRect(win,&c);
    int hidden=c.right<128||c.bottom<128;                    // minimised: keep the clock, draw nothing
    if(!hidden&&(c.right!=W||c.bottom!=H)) resize(c.right,c.bottom);
    if(flying){ double now=qpc(); steer((float)(now-lastStep)); lastStep=now; }
    else if(!paused){
        t=qpc()-start;
        if(audio){ // the sound card is the master clock; QPC only smooths it
            MMTIME mt={TIME_SAMPLES};
            if(waveOutGetPosition(wo,&mt,sizeof mt)) audio=0; // device gone: carry on with QPC
            double a=(base+(double)(mt.wType==TIME_SAMPLES?mt.u.sample:mt.u.cb/4))/SR;
            if(!audio){}
            else if(t-a>.04||a-t>.04){ start=qpc()-a; t=a; }
            else start+=(t-a)*.02;
        }
    }
    if(hidden){ Sleep(15); return; }
    frame(t);
    SwapBuffers(dc);
}

void entry(void){
    const char *cmd=GetCommandLineA();
    SetProcessDPIAware();
    int windowed=has(cmd," -w")||has(cmd," -shot");
    int hd=has(cmd," -hd");
    int w=windowed?(hd?1920:1280):GetSystemMetrics(SM_CXSCREEN), h=windowed?(hd?1080:720):GetSystemMetrics(SM_CYSCREEN);
    WNDCLASSA wc={0}; wc.style=CS_OWNDC; wc.lpfnWndProc=wndProc; wc.hInstance=(HINSTANCE)&__ImageBase; wc.lpszClassName="d";
    RegisterClassA(&wc);
    RECT r={0,0,w,h};
    DWORD style=windowed?WS_OVERLAPPEDWINDOW|WS_VISIBLE:WS_POPUP|WS_VISIBLE;
    if(windowed) AdjustWindowRect(&r,style,0);
    win=CreateWindowExA(0,"d","64k",style,0,0,r.right-r.left,r.bottom-r.top,0,0,wc.hInstance,0);
    dc=GetDC(win);
    PIXELFORMATDESCRIPTOR pfd={sizeof pfd,1,PFD_DRAW_TO_WINDOW|PFD_SUPPORT_OPENGL|PFD_DOUBLEBUFFER,0,32};
    SetPixelFormat(dc,ChoosePixelFormat(dc,&pfd),&pfd);
    wglMakeCurrent(dc,wglCreateContext(dc));
    if(!windowed) ShowCursor(0);
    SetThreadExecutionState(ES_CONTINUOUS|ES_DISPLAY_REQUIRED);
    BOOL (WINAPI *vsync)(int)=(void*)wglGetProcAddress("wglSwapIntervalEXT");
    if(vsync) vsync(!has(cmd," -shot"));

#ifndef DEBUG
    CreateThread(0,0,update,0,0,0);                       // fetch a newer release, if there is one
#endif
    HANDLE music=CreateThread(0,0,synthThread,pcm,0,0);   // the whole track, beside the shader compile
    initGL(w,h);
    while(music&&WaitForSingleObject(music,0)==WAIT_TIMEOUT) progress(.98f);
    if(!music) synth(pcm);
    while(shown<1) progress(1);

#ifdef DEBUG
    if(has(cmd," -shot")){ shots(dc,cmd); ExitProcess(0); }
#endif
    WAVEFORMATEX fmt={WAVE_FORMAT_PCM,2,SR,SR*4,4,16,0};
    audio=!waveOutOpen(&wo,WAVE_MAPPER,&fmt,0,0,0);
    double from=0;
#ifdef DEBUG
    { const char *a=cmd; while(*a&&!(a[0]=='-'&&a[1]=='f'&&a[2]=='=')) a++;   // -f=298 starts there
      if(*a) for(a+=3;*a>='0'&&*a<='9';a++) from=from*10+*a-'0';
      base=(int)(from*SR); }
#endif
    if(audio) audio=playFrom(base);
    start=qpc()-from; t=from; running=1;
    while(!quit&&t<NSAMP/(double)SR){
        MSG msg;
        while(PeekMessageA(&msg,0,0,0,PM_REMOVE)){
            if(msg.message==WM_KEYDOWN&&audio){
                if(msg.wParam==VK_OEM_PLUS||msg.wParam==VK_ADD) volume(1);
                if(msg.wParam==VK_OEM_MINUS||msg.wParam==VK_SUBTRACT) volume(-1);
            }
            if(msg.message==WM_KEYDOWN&&!(msg.lParam&1<<30)){ // not on auto-repeat
                if(msg.wParam=='F') freeCamera();
                if(msg.wParam==VK_F2) photo(t);
            }
#ifdef DEBUG
            if(msg.message==WM_KEYDOWN&&!flying){
                int k=(int)msg.wParam; double to=-1;
                if(k>='0'&&k<='3') dbgView=k-'0';
                if(k=='R') to=0;                              // restart
                if(k==VK_SPACE||k=='P'){ paused=!paused; if(paused) waveOutPause(wo); else { waveOutRestart(wo); start=qpc()-t; } }
                if(k==VK_LEFT) to=t>5?t-5:0;
                if(k==VK_RIGHT) to=t+5<NSAMP/(double)SR?t+5:t;
                if(k=='D'&&t<300) to=((int)(t/30)+1)*30;     // next scene; from the last one, the credit
                if(to>=0){ paused=0; t=to; base=(int)(to*SR); if(audio){ audio=playFrom(base); waveOutRestart(wo); } start=qpc()-to; }
            }
#endif
            DispatchMessageA(&msg);
        }
        step();
    }
    ExitProcess(0);
}
