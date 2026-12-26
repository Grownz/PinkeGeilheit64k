// Self-update from the latest GitHub release (release build only). A newer demo.exe is taken only if
// its SHA-256 equals the digest GitHub publishes for that file; it replaces this one for the next start.
// Every failure is silent: offline, rate limit, read-only folder, bad download.
#include <winhttp.h>
#include <bcrypt.h>
#ifndef VERSION
#define VERSION 3                    // 0.3: major*1000+minor. Raise it for every release, tag "v0.3".
#endif
#define REPO "Grownz/PinkeGeilheit64k"

static char reply[1<<17];            // the release description, then the new executable

static const char *after(const char *s,const char *key){ // the text following key, or 0
    for(;s&&*s;s++){ int i=0; while(key[i]&&s[i]==key[i]) i++; if(!key[i]) return s+i; }
    return 0;
}
static int get(HINTERNET session,const wchar_t *host,const wchar_t *path){ // bytes read, 0 on failure
    DWORD code=0,size=4,got=0; int n=0;
    HINTERNET c=WinHttpConnect(session,host,INTERNET_DEFAULT_HTTPS_PORT,0);
    HINTERNET r=c?WinHttpOpenRequest(c,L"GET",path,0,0,0,WINHTTP_FLAG_SECURE):0;
    if(r&&WinHttpSendRequest(r,0,0,0,0,0,0)&&WinHttpReceiveResponse(r,0)
       &&WinHttpQueryHeaders(r,WINHTTP_QUERY_STATUS_CODE|WINHTTP_QUERY_FLAG_NUMBER,0,&code,&size,0)&&code==200)
        while(n<(int)sizeof reply-1&&WinHttpReadData(r,reply+n,sizeof reply-1-n,&got)&&got) n+=got;
    if(r) WinHttpCloseHandle(r);
    if(c) WinHttpCloseHandle(c);
    reply[n]=0;
    return n<(int)sizeof reply-1?n:0; // a full buffer means truncated
}
static int sha256(const void *data,int n,char *hex){
    BCRYPT_ALG_HANDLE alg; unsigned char h[32];
    if(BCryptOpenAlgorithmProvider(&alg,BCRYPT_SHA256_ALGORITHM,0,0)) return 0;
    int ok=!BCryptHash(alg,0,0,(PUCHAR)data,n,h,32);
    BCryptCloseAlgorithmProvider(alg,0);
    for(int i=0;i<64;i++) hex[i]="0123456789abcdef"[h[i/2]>>(i&1?0:4)&15];
    return ok;
}
static void install(HINTERNET s){
    if(!get(s,L"api.github.com",L"/repos/" REPO L"/releases/latest")) return;
    const char *tag=after(reply,"\"tag_name\":\"v");
    const char *digest=after(after(reply,"\"name\":\"demo.exe\""),"\"digest\":\"sha256:");
    if(!tag||!digest) return;
    int major=0,minor=0;
    while(*tag>='0'&&*tag<='9') major=major*10+*tag++-'0';
    if(*tag++!='.') return;
    while(*tag>='0'&&*tag<='9') minor=minor*10+*tag++-'0';
    if(*tag!='"'||major*1000+minor<=VERSION) return;     // never downgrade
    char want[64]; for(int i=0;i<64;i++){ if(!digest[i]) return; want[i]=digest[i]; }
    wchar_t path[128];
    wsprintfW(path,L"/" REPO L"/releases/download/v%d.%d/demo.exe",major,minor);
    int n=get(s,L"github.com",path);
    char hex[64];
    if(n<2||n>65536||reply[0]!='M'||reply[1]!='Z'||!sha256(reply,n,hex)) return;
    for(int i=0;i<64;i++) if(hex[i]!=want[i]) return;

    char self[MAX_PATH],fresh[MAX_PATH+8],old[MAX_PATH+8]; DWORD w=0;
    DWORD len=GetModuleFileNameA(0,self,MAX_PATH); if(!len||len>=MAX_PATH) return;
    wsprintfA(fresh,"%s.new",self); wsprintfA(old,"%s.old",self);
    HANDLE f=CreateFileA(fresh,GENERIC_WRITE,0,0,CREATE_ALWAYS,0,0);
    if(f==INVALID_HANDLE_VALUE) return;
    int ok=WriteFile(f,reply,n,&w,0)&&w==(DWORD)n;
    CloseHandle(f);
    // one call, so quitting the demo at any moment cannot leave it without an executable
    if(!ok||!ReplaceFileA(self,fresh,old,0,0,0)) DeleteFileA(fresh);
}
static DWORD WINAPI update(void *unused){
    char self[MAX_PATH+8];           // drop what the last update left behind
    DWORD len=GetModuleFileNameA(0,self,MAX_PATH);
    if(len&&len<MAX_PATH){ lstrcatA(self,".old"); DeleteFileA(self); }
    HINTERNET s=WinHttpOpen(L"PinkeGeilheit64k",WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY,0,0,0);
    if(s){ WinHttpSetTimeouts(s,5000,5000,5000,10000); install(s); WinHttpCloseHandle(s); }
    return 0;
}
