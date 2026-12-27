// Procedural soundtrack: 128 BPM, A minor, 160 bars = 300 s. No samples, no libm.
// The same pattern functions drive the audio AND the visual envelopes (one clock).
#define SR 48000
#define SPS 5625              // samples per 16th note (exact at 128 BPM)
#define SECT 256              // steps per section (16 bars = 30 s)
#define NSTEPS (10*SECT)
#define NSAMP (NSTEPS*SPS+6*SR)   // tail: the last chord rings over the credits (steps run on past NSTEPS)

#ifdef _MSC_VER
#define NOINLINE __declspec(noinline)   // both callers-many helpers are smaller as real calls
#else
#define NOINLINE __attribute__((noinline))
#endif
static float frc(float x){ x-=(float)(int)x; return x<0?x+1:x; }
static float sn(float x){ // sin(2*pi*x), parabola + one refinement (~0.1% error)
    x=frc(x+.5f)-.5f; float y=8*x-16*x*(x<0?-x:x);
    return .225f*(y*(y<0?-y:y)-y)+y;
}
static float ex2(float x){ // 2^x
    if(x<-60) return 0;
    int i=(int)x; if(x<i) i--; float f=x-i;
    union{float f;int i;}u; u.i=(i+127)<<23;
    return u.f*(1+f*(.6958f+f*(.2262f+f*.0780f)));
}
#define EXP(x) ex2((x)*1.442695f)
static float hz(int n){ return 440*ex2((n-69)/12.f); }
static float saw(float p,float dt){ // PolyBLEP: smooth the wrap over one sample
    p=frc(p); float v=2*p-1;
    if(p<dt){ float t=p/dt; v-=t+t-t*t-1; }
    else if(p>1-dt){ float t=(p-1)/dt; v-=t*t+t+t+1; }
    return v;
}
static unsigned seed;
static float noise(void){ seed=seed*1664525u+1013904223u; return (int)seed*(1.f/2147483648.f); }

// arrangement per 30 s slot; numbers match the shader's scene ids
static const int STYLE[10]={0,1,6,2,7,3,4,5,8,9};
static int kickOn(int i){
    if(i<0||i>=NSTEPS) return 0;
    int s=STYLE[i/SECT],b=i/16%16,t=i%16;
    if(b==15&&t>=8) return 0;                  // breath before the drop
    if(s==0) return b>=8&&t%8==0;
    if(s==1) return t==0||t==8||(t==11&&(b&1));
    if(s==3) return t%4==0&&b!=10&&!(t>=8&&(b==4||b==9)); // breath in the two corners, back in with the nitro
    if(s==4) return t==0||t==10;
    if(s==6) return t==0&&!(b&1);
    if(s==7) return b>=4&&t%4==0;
    if(s==8) return 0;                         // no drums in church
    if(s==9) return b>=2&&t%(b<14?4:b<15?8:16)==0&&!(b==11&&t>=8); // breath before the peak, then thinning
    return t%4==0&&!(s==5&&b>=14);
}
static int snareOn(int i){
    if(i<0||i>=NSTEPS) return 0;
    int s=STYLE[i/SECT],b=i/16%16,t=i%16;
    if(s==7) return b>=8&&t==12;
    if(s==9) return b==11?t>=8||!(t&1):b>=4&&b<14&&(t==4||t==12); // roll into the peak
    if(s==1) return b>=8&&t==12;
    if(s==2||s==5) return (t==4||t==12)&&!(s==5&&b>=14);
    if(s==3) return b==10?t>=8||!(t&1):b==15||t==4||t==12; // rolls into the nitro and into the hall
    if(s==4) return t==8;
    return 0;
}
// envelope of the last hit at time t: the visual side of the beat clock
static float envAt(double t,int snare){
    double st=t*SR/SPS; int i=(int)st;
    for(int k=0;k<32;k++) if(snare?snareOn(i-k):kickOn(i-k))
        return EXP(-(float)((st-(i-k))*SPS/SR)*8);
    return 0;
}

static float dl[2][3*SPS], comb[2][8][1700], cdamp[2][8], ap[2][2][600];
static float chph[3][2], chf[3], chs[2][3][2], fxph, fxl, fxb;   // choir voices and filters; scene sounds
// ---- city traffic: the cars of the shader's lanes, so a sound means a car going past the lens ----
static float carGain,carPan,carT,carF;             // loudest passing car right now
static int flr(float x){ int i=(int)x; return x<i?i-1:i; }
static NOINLINE float h21c(float x,float y){ x=frc(x*123.34f); y=frc(y*456.21f); float d=x*(x+45.32f)+y*(y+45.32f); return frc((x+d)*(y+d)); }
// one lane seen at time T: cars move towards dir along an axis on which the camera sits at "cam" and moves at "camv";
// across = camera-to-lane distance squared, side = lane position to the left (+) of the camera, or 0 for crossing lanes
static void carLane(float T,float cam,float camv,float dir,float seed,float speed,float gap,float across,float side){
    float off=h21c(seed,3)*40, v=speed-camv*dir;
    int id0=flr((cam*dir-T*speed+off)/gap);
    for(int id=id0-1;id<=id0+1;id++){
        float h=h21c((float)id,seed), ahead=(gap*(id+.75f-.5f*h)-off+T*speed)*dir-cam;
        float d=ahead*dir, reach=1-across/3.2f, w=1-(d<0?-d:d)/(v*.28f);   // within 1.8 units, about half a second
        if(reach<=0||w<=0||w*w*reach<=carGain) continue;
        float pan=.5f-(side!=0?side:ahead)*.3f;
        carGain=w*w*reach; carT=d/v; carPan=pan<0?0:pan>1?1:pan; carF=70+23*(float)(id&3);
    }
}
static void cars(float u){
    float T=90+u, k=(u-8)/20; k=k<0?0:k>1?1:k;
    float x=sn(u*.15f/6.2831853f)*.3f, y=2.4f+k*k*(3-2*k)*15, z=u*4;
    carGain=0;
    for(int side=-1;side<=1;side+=2){
        float dx=side*.55f-x, dy=.2f-y;
        carLane(T,z,4,(float)side,(float)side,15,7,dx*dx+dy*dy,dx);
        for(int lv=0;lv<4;lv++){
            float ax=side*.85f-x, ay=3.6f+3.4f*lv-y;
            carLane(T,z,4,(float)(lv&1?-side:side),side+lv*31.f,9+lv*3.f,8.5f-lv,ax*ax+ay*ay,ax);
        }
        for(int az=flr(z/8);az<=flr(z/8)+1;az++) for(int lc=0;lc<2;lc++){     // crossing streets
            float cz=az*8+side*.6f-z, cy=5.3f+6.8f*lc-y;
            carLane(T,x,0,(float)side,az*13.f+side+lc*57,11,9,cz*cz+cy*cy,0);
        }
    }
}

// ---- the street race: the shader's race(), drift(), weave(), lead() and traffic, evaluated at the camera ----
static float sst(float a,float b,float x){ x=(x-a)/(b-a); x=x<0?0:x>1?1:x; return x*x*(3-2*x); }
static float raceV;                                // speed that belongs to the last race()
static float race(float u){
    static const float gas[6][3]={{15.2f,-1,6.2f},{-14.2f,7.4f,9},{15.3f,9.7f,15.8f},{-15.3f,16.9f,18.4f},{22,19,22.6f},{12,20.6f,30}};
    float s=11*u; raceV=11;
    for(int i=0;i<6;i++){
        const float *g=gas[i]; float w=g[2]-g[1],x=(u-g[1])/w; x=x<0?0:x>1?1:x;
        s+=g[0]*(w*x*x*x*(1-.5f*x)+(u>g[2]?u-g[2]:0)); raceV+=g[0]*x*x*(3-2*x);
    }
    return s;
}
static float drift(float u){ return sst(8.4f,9.3f,u)*(1-sst(10,10.9f,u))-sst(17.8f,18.7f,u)*(1-sst(19.3f,20.2f,u)); }
static float weave(float u,int k){
    static const float a[3][3]={{.3f,.66f,2.29f},{.25f,.61f,5.93f},{.6f,.46f,1.06f}};
    float d=drift(u),x=1.5f*sn((u*a[k][1]+a[k][2])/6.2831853f)+a[k][0]*sn(u*2.3f*a[k][1]/6.2831853f); x=x<-1?-1:x>1?1:x;
    return 2.65f+(1-(d<0?-d:d))*1.75f*x*(1.5f-.5f*x*x);
}
static float lead(float u,int k){
    return k==1?.62f-1.1f*sst(3.6f,6.6f,u)+.95f*sst(11,14,u)-1.7f*sst(20.8f,23,u):1.5f-.3f*sst(9,18,u)-2.4f*sst(22.5f,27.5f,u);
}
// a car so far ahead of the camera and to its right, which the camera gains on with speed v
static void pass(float ahead,float side,float v,float f){
    if(v<5&&v>-5) v=v<0?-5.f:5.f;
    float w=1-(ahead<0?-ahead:ahead)/((v<0?-v:v)*.25f), g=w*w/(1+side*side*.12f);
    if(w<=0||g<=carGain) return;
    carGain=g; carT=-ahead/v; carF=f; carPan=.5f+side*.12f; carPan=carPan<0?0:carPan>1?1:carPan;
}
static float horn;                                 // how close the red-light runner is
static void rush(float u){
    static const unsigned lanes[3]={0x5d3777aeu,0x68157c35u,0xa145c27u};
    static const float cross[4][3]={{96.9f,4.95f,-1},{282.38f,14.27f,1},{471.46f,22.55f,-1},{613.66f,25.8f,1}};
    float s=race(u),v=raceV,lat=weave(u,0), back=-3.7f-.7f*sst(20.6f,22.1f,u), off=weave(u-.22f,0)-lat;
    float a=-2.5f*(1-sst(-1,4,u))/6.2831853f, c=sn(a+.25f), z=sn(a);   // the opening circle around the car
    s+=back*c+off*z; lat+=off*c-back*z; carGain=0;
    for(int dir=-1;dir<=1;dir+=2){
        int id=flr((s-dir*13*u)/15);
        for(int i=id-1;i<=id+1;i++){
            int n=i+4; float h=h21c((float)i,-1);
            int lane=dir>0?(n<0||n>47?3:(int)(lanes[n>>4]>>(n&15)*2&3)):h>.75f?3:(int)(h*4);
            if(lane<3) pass((i+.5f)*15+dir*13*u-s,dir*(.9f+1.75f*lane)-lat,v-dir*13,72+9*(float)(i&3));
        }
    }
    for(int k=1;k<3;k++){ float t=u+lead(u,k); pass(race(t)-s,weave(t,k)-lat,u>9&&u<18?-7.f:7.f,150); } // only between the corners a rival overtakes us
    const float *k=cross[u<8?0:u<18.5f?1:u<24.2f?2:3];
    pass(k[0]-s,k[2]*(u-k[1])*12-lat,v,80);
    horn=sst(-.5f,-.42f,u-k[1])*(1-sst(.3f,.5f,u-k[1]));
}

static float env,pan,dop,fq,rev,eph,cut,elp,esq,ev,pull; static int gear;
static void synth(short *out){
    seed=1; pan=.5f; dop=1; fq=93; rev=7; gear=3;
    static const int chord[4]={57,53,48,55}, third[4]={3,4,4,4};   // Am F C G
    static const int penta[5]={0,3,5,7,10};
    static const signed char mel[32]={7,-1,9,-1,8,7,-1,5, 7,-1,-1,4,5,-1,7,-1,
                                      10,-1,9,8,-1,7,-1,9, 8,-1,7,-1,5,4,2,-1};
    // finale: the lead's motif lifted to the tonic (2 bars of 8ths), then its closing fall
    // E D A G in half notes; where the loop always hung on D it now resolves to A
    static const signed char fin[21]={10,-1,11,-1,10,9,-1,8, 10,-1,-1,6,7,-1,10,-1, 8,7,5,4, 5};
    // cathedral: our tune (E..A G E C, F..A F E, E..C A G E, G..D E G# B) in the manner of
    // Bach's Air: long tied notes unfold over a bass in half notes. MIDI numbers, 0 = tied; per beat, bar by bar.
    // The shader's MEL and CHORD tables are derived from these.
    static const signed char part[3][64]={
        {33,0,45,0, 43,0,31,0, 29,0,41,0, 38,0,35,0, 36,0,48,0, 45,0,42,0, 43,0,31,0, 32,0,28,0,      // pedal, sounds at 16'
         33,0,45,0, 44,0,43,0, 41,0,29,0, 38,36,35,31, 36,0,48,0, 45,43,42,38, 43,0,41,0, 40,0,28,0},
        {64,0,0,0, 60,0,0,0, 57,0,0,0, 62,0,0,0, 60,0,62,64, 0,0,62,0, 0,0,60,59, 0,0,62,0,           // tenor
         60,0,0,0, 62,0,60,0, 57,0,60,57, 62,0,0,59, 60,0,62,64, 0,0,62,0, 0,0,57,0, 59,0,0,0},
        {72,0,71,69, 0,0,67,0, 0,65,0,67, 69,0,67,0, 0,0,0,0, 69,71,72,0, 71,0,67,0, 64,0,68,0,       // alto
         69,0,64,0, 0,0,0,0, 60,0,65,67, 69,0,67,0, 0,0,0,0, 69,0,0,66, 67,0,62,0, 64,0,0,0}};
    static const signed char air[128]={   // melody in 8ths; negative = starts on its upper neighbour (a run of them is a trill)
        76,0,0,0,0,0,0,0, 0,0,81,79,76,74,72,76, -77,0,0,0,0,0,0,0, 0,0,81,79,77,76,74,77,
        0,0,76,0,0,0,79,81, -84,0,83,84,81,0,0,0, 0,0,79,0,0,81,83,79, 74,0,76,80,-83,-83,-83,81,
        81,0,0,0,0,0,83,84, 83,0,86,84,82,79,84,76, 77,0,0,0,79,77,76,77, 0,0,81,79,77,76,74,77,
        0,0,76,79,-84,0,0,0, 0,0,88,86,84,83,81,84, 0,0,83,79,81,0,83,81, 0,0,80,0,74,76,80,83};
    float oph[4]={0},olv[4]={0},odt[4]={0}; int ont[4]={0},oag[4]={0};   // organ voices: phase, level, increment, note, age
    static const int clen[8]={1557,1617,1491,1422,1277,1356,1188,1116}, alen[2]={225,556};
    int tk=1<<24,tsn=1<<24,th=1<<24,open=0;
    float bph=0,blp=0,bbp=0,pad1[2]={0},pad2[2]={0},wl=0,wb=0,pn=0,sp=0;
    for(int i=0;i<NSAMP;i++){
        int tail=i>=NSTEPS*SPS,step=i/SPS,off=i%SPS,sec=tail?9:step/SECT,s=STYLE[sec],b=step/16-sec*16,t=step%16;
        int fast=s==9&&b>=8,coda=s==9&&b>=14;        // finale: the chord loop at double speed, then long notes
        int ch=tail?0:(step/(fast?16:32))&3,root=chord[ch],maj=third[ch];
        float ts=off/(float)SR, tg=i/(float)SR;
        float u=(i%(SECT*SPS))/(float)SR;            // seconds into section
        int left=tail?SR:(8-(step&7))*SPS-off;       // coda notes last 8 steps, the final one rings
        float ca=tail?u:((step&7)*SPS+off)/(float)SR, rel=left<960?left/960.f:1;
        static const int hk[10]={0,5,11,13,7,13,0,9,0,13};
        if(!off){
            if(kickOn(step)||step==NSTEPS) tk=0;
            if(snareOn(step)) tsn=0;
            if(!coda&&((t*hk[s])%16<hk[s])){ th=0; open=(s==2||s==3||s==5||s==9)&&t%4==2; }
        }
        float k=tk/(float)SR,sq=tsn/(float)SR,h=th/(float)SR;
        float n=noise(),hp=n-pn; pn=n;
        float drums=0,L,R,send=0,rsend=0;
        // drums
        if(k<.6f) drums+=sn(46*k+3.2f*(1-EXP(-32*k)))*EXP(-7*k)*1.05f+hp*EXP(-400*k)*.15f;
        float snr=0;
        if(sq<.5f) snr=(hp*.6f+n*.25f)*EXP(-17*sq)*.45f+sn(185*sq)*EXP(-28*sq)*.35f;
        drums+=snr; rsend+=snr*.5f;
        float hat=hp*EXP(-(open?13:65)*h)*(open?.09f:.13f);
        float duck=1-.7f*EXP(-9*k);
        L=drums+hat*.8f; R=drums+hat*1.1f;
        // bass: saw + sub through a resonant state-variable lowpass
        {
            int on=s==1||s==2||s==4||s==5||s==7||(s==9&&b>=2)||(s==3&&b!=10)||(s==0&&b>=12);
            int oct=((0x8888>>t)&1&!coda)*12;
            float f=hz(root-24+oct);
            bph=frc(bph+f/SR);
            float cut=.018f+.11f*EXP(-(coda?ca*3:ts*22))*(s==5?1.5f:s==3?1+b*.08f:1);
            float in=saw(bph,f/SR)*.8f+sn(bph)*.5f;
            blp+=cut*bbp; float hi=in-blp-.45f*bbp; bbp+=cut*hi;
            float gate=((0xdbdb>>t)&1)||s==3?EXP(-ts*(s==4?3.f:9.f))*(SPS-off<96?(SPS-off)/96.f:1):0; // 2 ms release
            if(coda) gate=EXP(-ca*(tail?.35f:1.4f))*rel*(ca<.004f?ca*250:1);
            float v=blp*gate*on*duck*(s==3?.25f:.33f);
            L+=v; R+=v;
        }
        if(s==8) for(int v=0;v<4;v++){   // organ voices: phases run on, so note changes are slurred
            int g=v<3?4:2,q=(step&255)/g,m=v<3?part[v][q]:air[q],nx=v<3?part[v][(q+1)&63]:air[(q+1)&127];
            if(!off&&step%g==0&&m){ ont[v]=m; oag[v]=0; }
            int nn=ont[v];
            if(nn<0){ nn=-nn; if(oag[v]<SPS) nn+=2-(0x950>>nn%12&1); }     // a semitone above E F# G# B
            float a=oag[v]++/(float)SR,lv=.85f+(a<1.8f?a*.15f:.27f);        // held notes swell
            if(nx&&(nx>0||m>=0)&&(g-step%g)*SPS-off<1200) lv*=nx==m?.1f:.5f; // articulate the next onset
            olv[v]+=.003f*(lv-olv[v]);
            odt[v]=hz(nn)/SR*(v==3&&a>.4f?1+.0035f*(a<1.4f?a-.4f:1)*sn(tg*5.3f):1);
            oph[v]=frc(oph[v]+odt[v]);
        }
        // pad: detuned saws, one voice set per ear
        {
            int on=!(s==2&&b<8);
            float age=s==8?(u<3?u:u>27?u-26.25f:3):(i%(32*SPS))/(float)SR, amp=(age<.6f?age/.6f:1)*(age>3.4f?(3.75f-age)/.35f:1);
            if(fast){ // one chord a bar, brighter up to the peak; the last one blooms and dies away
                age=tail?u:(i%(16*SPS))/(float)SR;
                amp=(age<.1f?age*10:1)*(tail?2.2f*EXP(-.2f*age):(age>1.775f?(1.875f-age)*10:1)*(coda?1.2f:1.5f));
            }
            int nt[4]={root-12,root+maj,root+7,root+(tail?12:14)};   // the ninth settles onto the octave
            float x[2]={0,0};
            for(int v=0;v<4;v++){
                float f=hz(nt[v]);
                // phase from integer arithmetic keeps precision over long times
                float p=(float)((double)i*f/SR - (int)((double)i*f/SR)),lv=1;
                if(s==8){ int k8=v?1:2; f=odt[v]*SR*k8; p=oph[v]*k8; lv=olv[v]; }   // in church the strings double the organ
                x[0]+=saw(p+tg*.31f*(v+1)*.5f,f/SR)*lv;
                x[1]+=saw(p-tg*.27f*(v+1)*.5f+.3f,f/SR)*lv;
            }
            float cut=.03f+.05f*(.5f+.5f*sn(tg*.0666f))+(s==3?b*.006f:tail?.12f*EXP(-age):fast&&!coda?(b-7)*.012f:0);
            for(int c=0;c<2;c++){
                pad1[c]+=cut*(x[c]-pad1[c]); pad2[c]+=cut*(pad1[c]-pad2[c]);
            }
            float g=amp*on*duck*.11f;
            L+=pad2[0]*g; R+=pad2[1]*g; rsend+=(pad2[0]+pad2[1])*g*.5f;
        }
        // FM bell arpeggio
        {
            int on=(s==0&&b>=4)||s==2||s==3||s==4||s==6||s==7||(s==5&&b<14)||(s==9&&step<NSTEPS+24);  // last bell: high A
            int every=(s==0||s==4||s==6||coda)?4:2, ph=step%every;
            float a=(ph*SPS+off)/(float)SR;
            int idx=(step/every*3)%8;
            int tone[4]={0,maj,7,12};
            float f=hz(root+12+tone[idx&3]+(idx>3?12:0));
            float v=on?sn(f*a+sn(f*3.01f*a)*.35f*EXP(-a*8))*EXP(-a*9)*(a<.002f?a*500:1)*.14f:0;
            float pan=.5f+.4f*sn(step/every*.26f);
            L+=v*(1-pan); R+=v*pan; send+=v*.6f; rsend+=v*.4f;
        }
        // lead melody (climax sections)
        {
            int fs=step-(9*SECT+192), m=s==9&&b>=12?fin[tail?20:coda?16+(fs-32)/8:fs/2]:mel[(step/2)&31];
            int on=(s==2&&b>=8)||(s==3&&b>=11)||(s==5&&b<14)||(s==7&&b>=8)||(s==9&&b>=4);
            if(on&&m>=0) for(int v2=0;v2<=fast;v2++,m-=2){   // finale: a second voice two scale steps below
                float a=coda?ca:((step&1)*SPS+off)/(float)SR;
                float f=hz(69+penta[m%5]+12*(m/5)-12);
                float ph=f*a+sn(5.5f*a)*.12f*(a<.25f?a:.25f)*8;
                float v=(saw(ph,f/SR)-saw(ph+.5f+.2f*sn(tg*.4f),f/SR)+saw(ph*1.005f,f/SR)*.5f)*(a<.01f?a*100:1)*EXP(-a*(tail?.45f:coda?1.6f:5))*(coda?rel:1)*(fast&&!v2?.18f:.09f);
                L+=v*duck; R+=v*duck; send+=v; rsend+=v*.5f;
            }
        }
        // risers into each section, boom on each downbeat
        {
            float w=0;
            int pk=s==9&&b>=12&&!tail;                   // bar 12 is the peak: treated like a section downbeat
            float bu=pk?u-22.5f:u;
            if(sec<9?b>=14:b==10||b==11){ float r=(u-(sec<9?26.25f:18.75f))/3.75f;
                float c=.02f+.35f*r*r; wl+=c*wb; float hi=n-wl-.3f*wb; wb+=c*hi; w=wb*r*r*.22f; }
            if(s==1) { sp+=.02f*(n-sp); w+=sp*.12f*(1+sn(tg*.11f)); }        // forest wind
            if(s==6){ // bubbles: short upward chirps on a hashed grid
                unsigned hb=(unsigned)(step*2654435761u);
                if(!(hb>>30)) w+=sn((500+(hb>>8&1023))*ts*(1+4*ts))*EXP(-38*ts)*(ts<.004f?ts*250:1)*.09f;
            }
            if(s==9&&b<6&&!(step&3)) w+=sn(520*ts*(1+9*ts)+sn(tg*7)*2)*EXP(-22*ts)*.05f; // drips
            float boom=0;
            if(sec>0&&bu<3) boom=sn(38*bu+2*(1-EXP(-6*bu)))*EXP(-1.6f*bu)*.6f+n*EXP(-5*bu)*.12f;
            if(pk||tail) w+=hp*EXP(-1.8f*bu)*.12f;       // crash
            L+=w+boom; R+=w*.8f+boom; rsend+=w+boom*.25f;
        }
        if(s==8){ // pipe organ (additive ranks) and a tower bell every other bar
            static const float rank[5]={1,2,3,4,6}, amp[5]={1,.55f,.32f,.25f,.1f};
            static const float gain[4]={.17f,.06f,.06f,.08f}, pan[4]={0,.25f,-.25f,0};   // pedal, tenor, alto, melody
            float env=(u<.25f?u*4:1)*(u>29.75f?(30-u)*4:1);
            for(int v=0;v<4;v++){
                float x=0;
                for(int r=0;r<5;r++) x+=sn(oph[v]*rank[r])*amp[r];
                x*=olv[v]*env*gain[v];
                L+=x*(1-pan[v]); R+=x*(1+pan[v]); rsend+=x*(v?1.4f:.35f);   // drier pedal: no mud in the tail
            }
            float a=((step%32)*SPS+off)/(float)SR, bf=hz(root+12);
            float bell=(sn(bf*a)+sn(bf*2.76f*a)*.5f*EXP(-a)+sn(bf*5.4f*a)*.25f*EXP(-3*a))*EXP(-1.1f*a)*(a<.003f?a*333:1)*.09f;
            L+=bell*.7f; R+=bell; rsend+=bell;
        }
        // choir: saw voices through three vowel formants. In church it carries the pedal (up an octave),
        // tenor and alto; in the finale the chord, swelling to the peak and dying away in the tail
        if(s==8||(s==9&&b>=8)){
            float g=s==8?(u<6?u/6:u>27?(30-u)/3:1)*.8f:tail?EXP(-.35f*u):b<12?(u-15)/7.5f:1;
            float x[2]={0,0},vow=.5f+.5f*sn(tg*.11f);
            for(int v=0;v<3;v++){
                float want=s==8?odt[v]*SR*(v?1:4):hz(root+(v==0?maj:v==1?7:12));
                chf[v]+=.0015f*(want-chf[v]);
                for(int c=0;c<2;c++){
                    float dt=chf[v]*(1+(c?.003f:-.003f)+.006f*sn(tg*(4.7f+v*.4f+c*.3f)))/SR;
                    chph[v][c]=frc(chph[v][c]+dt); x[c]+=saw(chph[v][c],dt);
                }
            }
            for(int c=0;c<2;c++){
                float y=0;
                for(int k=0;k<3;k++){
                    float w=(k==0?420+330*vow:k==1?820+330*vow:2750)*(6.2832f/SR),*z=chs[c][k];
                    z[0]+=w*z[1]; z[1]+=w*(x[c]-z[0]-.12f*z[1]);
                    y+=z[1]*(k==0?1:k==1?.55f:.16f);
                }
                y*=g*(s==8?.034f:.024f);
                if(c) R+=y; else L+=y;
                rsend+=y*.8f;
            }
        }
        if(s==7){ // the station's beacons blink and beep the title in Morse code, once per scene
            static const unsigned m[]={0xBBA28E8Eu,0xB880EE88u,0xA2EA2A88u,0xA380EA8Eu,0xBB80EE8Bu,0xA3BB8BB8u,0xE8EEA02Bu,0xBB8EEEEEu,0x2BBB8EAAu};
            int n=i*2/SPS&511;
            if(n<287&&m[n>>5]<<(n&31)>>31){ float v=sn(i%48/48.f)*.05f; L+=v; R+=v*.4f; }
        }
        if(s==6){ // whale song: three slow calls that rise and fall, moving with the whale from right to left
            float c=u-7; while(c>=7.5f) c-=7.5f;
            if(u>7&&u<29&&c<3.2f){
                float a=c/3.2f,f=130+260*a*(1-a)+90*(a>.6f?(a-.6f):0)+6*sn(tg*6);
                fxph=frc(fxph+f/SR);
                float v=(sn(fxph)+.45f*sn(2*fxph)+.2f*sn(3*fxph+.3f*sn(tg*31)))*4*a*(1-a)*.16f, pan=.8f-.6f*(u-7)/22;
                L+=v*(1-pan); R+=v*pan; rsend+=v*1.2f; send+=v*.4f;
            }
        }
        if(s==2||s==3){ // traffic, pitch dropping as each car goes by
                        if(!(i&31)){ if(s==2) cars(u); else rush(u); }
            env+=.003f*(carGain-env);
            if(carGain>0){ float x=carT*3; pan+=.002f*(carPan-pan); dop=1-.16f*x/(1+(x<0?-x:x)); fq=carF; }
            fxph=frc(fxph+fq*dop/SR);
            fxl+=.09f*dop*fxb; fxb+=.09f*dop*(n-fxl-.4f*fxb);
            float v=(saw(fxph,.005f)*.5f+fxb*.7f)*env*.7f;
            L+=v*(1-pan); R+=v*pan; rsend+=v*.4f;
        }
        if(s==3){ // our own car: engine note from the rev counter, gear shifts, tyres, nitro
            
            if(!(i&31)){ race(u-.03f); ev=raceV; race(u); pull=raceV-ev; ev=raceV; }
            float top=9.025f; int g=1; while(ev>top){ top*=1.4003f; g++; }          // engine() in common.glsl
            if(g>gear) cut=1;                                                      // clutch: a short gap and a blow-off
            gear=g; cut*=.99985f;
            rev+=.0009f*(9.3f*ev/top-rev);
            float d=drift(u); d=d<0?-d:d;
            float dt=rev*(1000/60.f*1.5f)/SR*(1+d*.06f*sn(tg*9)); eph+=dt; if(eph>=2) eph-=2;
            float load=(pull>0?1.f:.45f)*(1-.8f*cut*cut);
            float x=saw(eph,dt)+.7f*saw(eph*.5f,dt*.5f)+.35f*saw(eph*1.5f+.2f*sn(tg*13),dt*1.5f)+n*.25f;
            elp+=(.05f+.1f*load)*(x-elp);
            esq=frc(esq+(1030+90*sn(tg*3.1f)+160*n)/SR);
            float nitro=u>20.6f?EXP(-.35f*(u-20.6f)):0;
            float w=elp*load*.17f+hp*cut*(1-cut)*.22f+hp*nitro*.09f+(sn(esq)+.5f*sn(esq*2))*d*.035f;
            w+=(saw(tg*392,392.f/SR)+saw(tg*494,494.f/SR))*horn*.035f;
            w*=u<1?u:u>28?(30-u)/2:1;
            L+=w; R+=w; rsend+=w*.35f;
        }
        // ping-pong delay (dotted 8th)
        {
            int p=i%(3*SPS);
            float a=dl[0][p],c=dl[1][p];
            dl[0][p]=send+c*.45f; dl[1][p]=a*.45f;
            L+=a*.55f; R+=c*.55f;
        }
        // Schroeder reverb: 8 damped combs + 2 allpasses per ear
        for(int c=0;c<2;c++){
            float y=0;
            for(int v=0;v<8;v++){
                int p=i%(clen[v]+c*31);
                float d=comb[c][v][p];
                cdamp[c][v]+=(s==8?.4f:.6f)*(d-cdamp[c][v]);
                comb[c][v][p]=rsend*(s==8?.17f:.22f)+cdamp[c][v]*(s==8?.93f:.86f);
                y+=d;
            }
            for(int v=0;v<2;v++){
                int p=i%(alen[v]+c*17);
                float d=ap[c][v][p];
                ap[c][v][p]=y+d*.5f; y=d-y*.5f;
            }
            if(c) R+=y*.23f; else L+=y*.23f;   // twice the combs, same loudness
        }
        if(s==9){ float g=b<8?.72f:b<12?.72f+.28f*(u-15)/7.5f:1; L*=g; R*=g; }
        if(s==3){ L*=.76f; R*=.76f; }   // the race sat above its neighbours
        // master: fade + soft clip
        float fade=tg<2?tg/2:1; if(tg>NSAMP/(float)SR-3.5f) fade=(NSAMP/(float)SR-tg)/3.5f;
        L*=fade*.95f; R*=fade*.95f;
        L/=1+(L<0?-L:L)*.55f; R/=1+(R<0?-R:R)*.55f;
        out[2*i]=(short)(L*(L>1.f||L<-1.f?0:30000)+(L>1.f?30000:L<-1.f?-30000:0));
        out[2*i+1]=(short)(R*(R>1.f||R<-1.f?0:30000)+(R>1.f?30000:R<-1.f?-30000:0));
        tk++; tsn++; th++;
    }
}
