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
static void unpack(void){
    static unsigned model[8][1<<20];              // probability of a 1 (22 bits), times seen (10 bits)
    static int weight[256][8],stretch[4096];      // stretch = inverse of squash
    unsigned lo=0,hi=~0u,in=0,word=0; const unsigned char *src=sh_packed; char *dst=sh_blob;
    for(int x=-2047,i=0;i<4096;x++) for(;i<4096&&(i<=squash(x)||x>2046);i++) stretch[i]=x;
    for(int i=0;i<8;i++){
        for(int k=0;k<1<<20;k++) model[i][k]=1u<<31;
        for(int k=0;k<256;k++) weight[k][i]=1<<14;
    }
    for(int i=0;i<4;i++) in=in<<8|*src++;
    for(int n=0;n<(int)sizeof sh_blob;n++){
        unsigned h[8],a=0; int c=1;
        for(int i=0;i<8;i++){ h[i]=(i==7?word:a)*0x9E3779B1u+i; if(i<n) a=(a+(unsigned char)dst[n-1-i]+1)*0x2F0B4C47u; }
        while(c<256){
            unsigned *m[8]; int x[8],*w=weight[c]; long long sum=0;
            for(int i=0;i<8;i++){
                m[i]=&model[i][((h[i]^h[i]>>15)+c*0x9E3779B1u)*0xD6E8FEB9u>>12];
                x[i]=stretch[*m[i]>>20]; sum+=(long long)x[i]*w[i];
            }
            int p=squash((int)(sum>>16)); unsigned mid=lo+(unsigned)((unsigned long long)(hi-lo)*(p*16+8)>>16);
            int bit=in<=mid; if(bit) hi=mid; else lo=mid+1;
            for(;!((lo^hi)>>24);lo<<=8,hi=hi<<8|255) in=in<<8|*src++;
            for(int i=0;i<8;i++){
                unsigned seen=*m[i]&1023,q=*m[i]>>10,div=2*seen+3;
                w[i]+=(x[i]*((bit<<12)-p)*14+8192)>>14;
                q=bit?q+(0x3FFFFF-q)*2/div:q-q*2/div;
                *m[i]=q<<10|(seen<20?seen+1:seen);
            }
            c=c*2+bit;
        }
        dst[n]=(char)c; c&=255;
        word=(c>='0'&&c<='9')||(c>='A'&&c<='Z')||(c>='a'&&c<='z')?(word+c)*0x2F0B4C47u:0;
    }
    const char *p=sh_blob; for(int i=0;i<(int)(sizeof sh_all/sizeof *sh_all);i++){ *sh_all[i]=p; while(*p++); }
}
