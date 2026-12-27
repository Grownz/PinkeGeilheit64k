// Shader text decompressor: a small context-mixing coder. Eight models (the last 0 to 6 bytes, and the current
// word) each predict the next bit, a small neural mixer blends them, an arithmetic decoder does the rest.
// Integers only: pack.py holds the encoder and must predict bit for bit the same.
#include "shaders.h"

static int squash(int x){ // 4096/(1+exp(-x/256))
    static const short t[33]={1,2,3,6,10,16,27,45,73,120,194,310,488,747,1101,1546,2047,2549,2994,3348,3607,3785,3901,3975,4022,4050,4068,4079,4085,4089,4092,4093,4094};
    if(x>2047) return 4095;
    if(x<-2047) return 0;
    int k=x&127; x=(x>>7)+16;
    return (t[x]*(128-k)+t[x+1]*k+64)>>7;
}
enum{MODELS=9};
static void unpack(void){
    static unsigned model[MODELS][1<<20];         // probability of a 1 (22 bits), times seen (10 bits)
    static int weight[257<<8][MODELS],stretch[4096]; // stretch = inverse of squash
    typedef unsigned long long U;
    unsigned lo=0,hi=~0u,in=0; const unsigned char *src=sh_packed; char *dst=sh_blob;
    U raw=0,kind=0,runs=0,word=0; int depth=0;    // the last bytes; their classes; the same with runs as one
    for(int x=-2047,i=0;i<4096;x++) for(;i<4096&&(i<=squash(x)||x>2046);i++) stretch[i]=x;
    for(int i=0;i<MODELS;i++) for(int k=0;k<1<<20;k++) model[i][k]=1u<<31;
    for(int i=0;i<257<<8;i++) for(int k=0;k<MODELS;k++) weight[i][k]=10667;
    for(int i=0;i<4;i++) in=in<<8|*src++;
    for(int n=0;n<(int)sizeof sh_blob;n++){
        U h[MODELS]={raw&0xFF,raw&0xFFFF,raw&0xFFFFFF,raw<<24,kind&0xFFFFFFFF,kind,runs<<24,(runs&0xFFFF)<<8|depth,word};
        for(int i=0;i<MODELS;i++){ h[i]*=0x9E3779B97F4A7C15u; h[i]^=h[i]>>32; }
        int c=1;
        while(c<256){
            unsigned *m[MODELS]; int x[MODELS],*w=weight[(runs&0xFF00)+c],*w2=weight[65536+(raw&255)]; long long sum=0;
            for(int i=0;i<MODELS;i++){
                m[i]=&model[i][(h[i]+c)*0xD6E8FEB86659FD93u>>44];
                x[i]=stretch[*m[i]>>20]; sum+=(long long)x[i]*(w[i]+w2[i]);
            }
            int p=squash((int)(sum>>16)); unsigned mid=lo+(unsigned)((U)(hi-lo)*(p*16+8)>>16);
            int bit=in<=mid; if(bit) hi=mid; else lo=mid+1;
            for(;!((lo^hi)>>24);lo<<=8,hi=hi<<8|255) in=in<<8|*src++;
            for(int i=0;i<MODELS;i++){
                unsigned seen=*m[i]&1023,q=*m[i]>>10,div=2*seen+3; int d=(x[i]*((bit<<12)-p)*6+8192)>>14;
                w[i]+=d; w2[i]+=d;
                q=bit?q+(0x3FFFFF-q)*2/div:q-q*2/div;
                *m[i]=q<<10|(seen<8?seen+1:seen);
            }
            c=c*2+bit;
        }
        dst[n]=(char)c; c&=255;
        int k=c>='0'&&c<='9'?1:(c|32)>='a'&&(c|32)<='z'?2:c;
        word=k<3?(word+c)*0x2F0B4C47u:0;
        raw=raw<<8|c; kind=kind<<8|k; if(k>2||k!=(runs&255)) runs=runs<<8|k;
        depth+=(c=='(')-(c==')');
    }
    const char *p=sh_blob; for(int i=0;i<7;i++){ shd[i]=p; while(*p++); } // the last is not text and may run on
}
