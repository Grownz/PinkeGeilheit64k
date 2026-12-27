// Linux host: X11 + GLX + ALSA. Fullscreen (-w for a window), ESC quits.
#define _GNU_SOURCE
#include <X11/Xlib.h>
#include <X11/keysym.h>
#include <X11/Xatom.h>
#include <GL/gl.h>
#include <GL/glx.h>
#include <alsa/asoundlib.h>
#include <pthread.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#ifndef APIENTRY
#define APIENTRY
#endif

static void fatal(const char *m){ fprintf(stderr,"%s\n",m); exit(1); }
static void *getProc(const char *n){ return (void*)glXGetProcAddress((const GLubyte*)n); }

static void progress(float p){ (void)p; }
#include "synth.h"
#include "demo.h"

static short pcm[NSAMP*2];
static snd_pcm_t *snd;
static volatile int heard; // samples that have left the sound card: the master clock
static volatile int vol=16; // +/- keys, in sixteenths of full scale
static void *audio(void *unused){
    for(int i=0;i<NSAMP;){
        short out[2048]; int len=NSAMP-i<1024?NSAMP-i:1024;
        for(int k=0;k<len*2;k++) out[k]=(short)(pcm[2*i+k]*vol/16);
        snd_pcm_sframes_t n=snd_pcm_writei(snd,out,len);
        if(n<0){ if(snd_pcm_recover(snd,(int)n,1)<0) break; continue; }
        i+=(int)n;
        snd_pcm_sframes_t d; if(!snd_pcm_delay(snd,&d)) heard=i-(int)d;
        if(i>=NSAMP){ snd_pcm_drain(snd); heard=NSAMP; return unused; } // or the clock stops just short of the end
    }
    heard=0;                        // the device failed: carry on with the system clock
    return unused;
}
static double now(void){ struct timespec t; clock_gettime(CLOCK_MONOTONIC,&t); return t.tv_sec+t.tv_nsec*1e-9; }

int main(int argc,char **argv){
    Display *d=XOpenDisplay(0); if(!d) fatal("no display");
    int windowed=argc>1&&!strcmp(argv[1],"-w");
    int w=windowed?1280:DisplayWidth(d,DefaultScreen(d)),h=windowed?720:DisplayHeight(d,DefaultScreen(d)),attr[]={GLX_RGBA,GLX_DOUBLEBUFFER,None};
    XVisualInfo *v=glXChooseVisual(d,DefaultScreen(d),attr); if(!v) fatal("no GL visual");
    XSetWindowAttributes a={0};
    a.colormap=XCreateColormap(d,RootWindow(d,v->screen),v->visual,AllocNone);
    a.event_mask=KeyPressMask;
    Window win=XCreateWindow(d,RootWindow(d,v->screen),0,0,w,h,0,v->depth,InputOutput,v->visual,CWColormap|CWEventMask,&a);
    if(!windowed){ // ask the window manager (or gamescope) for fullscreen before the window appears
        Atom full=XInternAtom(d,"_NET_WM_STATE_FULLSCREEN",False);
        XChangeProperty(d,win,XInternAtom(d,"_NET_WM_STATE",False),XA_ATOM,32,PropModeReplace,(unsigned char*)&full,1);
    }
    XStoreName(d,win,"Pinke Geilheit");
    XMapWindow(d,win);
    glXMakeCurrent(d,win,glXCreateContext(d,v,0,True));
    initGL(w,h);
    synth(pcm);
    int sound=snd_pcm_open(&snd,"default",SND_PCM_STREAM_PLAYBACK,0)>=0 &&
        snd_pcm_set_params(snd,SND_PCM_FORMAT_S16_LE,SND_PCM_ACCESS_RW_INTERLEAVED,2,SR,1,50000)>=0;
    pthread_t th; if(sound) pthread_create(&th,0,audio,0);
    double start=now(),t=0;
    while(t<NSAMP/(double)SR){
        while(XPending(d)){
            XEvent e; XNextEvent(d,&e);
            if(e.type!=KeyPress) continue;
            KeySym k=XLookupKeysym(&e.xkey,0);
            if(k==XK_Escape) return 0;
            if((k==XK_plus||k==XK_equal||k==XK_KP_Add)&&vol<16) vol++;
            if((k==XK_minus||k==XK_KP_Subtract)&&vol>0) vol--;
        }
        t=now()-start;
        if(sound&&heard>0){ // QPC-style smoothing against the card position
            double a=heard/(double)SR;
            if(t-a>.04||a-t>.04){ start=now()-a; t=a; } else start+=(t-a)*.02;
        }
        XWindowAttributes wa; XGetWindowAttributes(d,win,&wa);
        if((wa.width!=W||wa.height!=H)&&wa.width>=128&&wa.height>=128) resize(wa.width,wa.height);
        frame(t);
        glXSwapBuffers(d,win);
    }
    return 0;
}
