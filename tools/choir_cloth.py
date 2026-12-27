"""Makes src/cloth.bin: three surplices from a Blender cloth simulation, as quantised 3D cosine waves.

python tools/choir_cloth.py <blender executable> <work folder>     (needs numpy, scipy, numba and torch; takes some minutes)
Only needed to change the garments: the demo builds from the committed cloth.bin. Simulations found in the work folder are reused.
If Q changes, change QUANT in src/demo.h with it; the box, grid and wave counts are mirrored in src/demo.h and src/bake.frag.
"""
import math, pathlib, subprocess, sys, time
import numpy as np

def simulate():   # runs inside Blender: a flat, sewn garment falls over a body whose arms move into the pose
    import bpy
    from mathutils import Vector, Quaternion
    pose,out=sys.argv[sys.argv.index('--')+1:][:2]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc=bpy.context.scene
    # garment space: x right, y up, z forward is negative -> blender (x, z, y)
    B=lambda p:Vector((p[0],p[2],p[1]))
    SH=(.168,1.358,.012)
    P={ # elbow, wrist for right (+x) and left (-x)
     'a':(((.285,1.135,-.08),(.115,1.17,-.31)),((-.29,1.13,-.07),(-.12,1.15,-.31))),
     'b':(((.25,1.12,-.11),(.10,1.215,-.32)),((-.30,1.14,-.05),(-.10,1.20,-.32))),
     'c':(((.33,1.20,-.13),(.29,1.47,-.27)),((-.33,1.17,-.03),(-.25,1.13,-.29))),
    }[pose]
    def mesh(name,v,f):
        m=bpy.data.meshes.new(name); m.from_pydata(v,[],f); m.update()
        o=bpy.data.objects.new(name,m); sc.collection.objects.link(o); return o
    def loft(name,rings,n=32): # rings: (centre, rx, rz) stacked along y
        v=[];f=[]
        for (c,rx,rz) in rings:
            for i in range(n):
                a=2*math.pi*i/n; v.append(B((c[0]+rx*math.cos(a),c[1],c[2]+rz*math.sin(a))))
        for r in range(len(rings)-1):
            for i in range(n):
                j=(i+1)%n; f.append((r*n+i,r*n+j,r*n+n+j,r*n+n+i))
        f.append(tuple(range(n))[::-1]); f.append(tuple(range((len(rings)-1)*n,len(rings)*n)))
        return mesh(name,v,f)
    def capsule(name,L,r0,r1,n=20):  # along +X in blender space
        v=[];f=[];rs=[]
        for k in range(6): a=math.pi/2*(1-k/6); rs.append((-r0*math.sin(a),r0*math.cos(a)+1e-4))
        for k in range(7): t=k/6; rs.append((L*t,r0+(r1-r0)*t))
        for k in range(1,7): a=math.pi/2*k/6; rs.append((L+r1*math.sin(a),r1*math.cos(a)+1e-4))
        for x,r in rs:
            for i in range(n): a=2*math.pi*i/n; v.append((x,r*math.cos(a),r*math.sin(a)))
        for k in range(len(rs)-1):
            for i in range(n):
                j=(i+1)%n; f.append((k*n+i,k*n+j,k*n+n+j,k*n+n+i))
        return mesh(name,v,f)
    cols=[loft('torso',[((0,.0,0),.23,.20),((0,.5,0),.19,.16),((0,.85,0),.165,.125),((0,1.0,-.01),.155,.118),((0,1.15,-.012),.168,.125),
       ((0,1.27,-.005),.178,.118),((0,1.34,.0),.172,.100),((0,1.375,.008),.150,.08),((0,1.41,.012),.10,.068),((0,1.46,.01),.062,.062),((0,1.60,.0),.058,.058)])]
    T0,T1,END=12,90,230
    arms=[]
    for s,(e,w) in zip((1,-1),P):
        sh=B((s*SH[0],SH[1],SH[2])); e=B(e); w=B(w)
        U=capsule('u',(e-sh).length,.052,.042); F=capsule('f',(w-e).length+.05,.043,.030)
        arms.append((U,F,sh,(e-sh),(w-e),s)); cols+=[U,F]
    X=Vector((1,0,0))
    for U,F,sh,ue,fe,s in arms:
        U.rotation_mode=F.rotation_mode='QUATERNION'
        t0=Vector((s*1,-.02,.05)).normalized()
        pu=pf=None
        for fr in range(1,T1+2):
            k=min(max((fr-T0)/(T1-T0),0),1); k=k*k*(3-2*k)
            qa=X.rotation_difference(t0)
            # forearm folds first towards the front, then the arm sinks
            qu=qa.slerp(X.rotation_difference(ue.normalized()),k); qf=qa.slerp(X.rotation_difference(fe.normalized()),min(1,k*1.05))
            el=sh+(qu@X)*ue.length
            U.location=sh;U.rotation_quaternion=qu;F.location=el;F.rotation_quaternion=qf
            for o in (U,F): o.keyframe_insert('location',frame=fr);o.keyframe_insert('rotation_quaternion',frame=fr)
    # ---- garment: two flat T-shaped panels sewn along their edges
    h=.0145
    xs=np.arange(-.87,.8701,h); ys=np.arange(.40,1.62,h)
    def seam(x,y): # >0 inside; distance-ish to the sewn outline
        x=abs(x)
        top=1.50-.10*max(x-.12,0)
        if x<.30: side=9
        # sleeve: from armpit (.27,1.13) to a deep bell at the wrist
        slb=1.12-.40*min(max((x-.27)/.52,0),1)**.8
        side=.27+(1.13-y)*.52          # flare of the body
        body=side-x if y<1.13 else 9
        sleeve=(y-slb) if x>.27 else -9
        ins=max(min(body,9) if y<1.13 or x<.27 else -9, sleeve)
        return min(top-y,ins)
    def inside(x,y):
        if x*x/.0121+(y-1.50)**2/.0121<1: return False   # neckline
        return seam(x,y)>0
    nx,ny=len(xs),len(ys)
    cell=[[inside(xs[i]+h/2,ys[j]+h/2) and abs(xs[i]+h/2)<.86 for j in range(ny-1)] for i in range(nx-1)]
    def vtype(i,j):
        c=[(a,b) for a in (i-1,i) for b in (j-1,j)]
        v=[0<=a<nx-1 and 0<=b<ny-1 and cell[a][b] for a,b in c]
        if not any(v): return 0
        if all(v): return 1
        x,y=xs[i],ys[j]
        if j==0 or abs(x)>.845: return 1               # hem and sleeve ends stay open
        if x*x+(y-1.5)**2<.135**2: return 1            # neckline
        return 2                                        # sewn
    V=[];ix={};REST=[];PIN=[];FULL=.45
    types=[[vtype(i,j) for j in range(ny)] for i in range(nx)]
    sewn=np.array([(xs[i],ys[j]) for i in range(nx) for j in range(ny) if types[i][j]==2])
    for i in range(nx):
        for j in range(ny):
            t=types[i][j]
            if not t: continue
            x,y=xs[i],ys[j]
            d=float(np.sqrt(((sewn-(x,y))**2).sum(1)).min())
            o=min(.165,.95*d)
            rr=math.hypot(x,y-1.5); ne=rr<.135 and t!=0 and any(not cell[a][b] and math.hypot(xs[a]+h/2,ys[b]+h/2-1.5)<.11 for a in (i-1,i) for b in (j-1,j) if 0<=a<nx-1 and 0<=b<ny-1)
            for s in ((0,) if t==2 else (-1,1)):
                ix[i,j,s]=len(V)
                full=1+FULL*math.exp(-(x/.26)**4)
                REST.append(B((x*full,y,s*min(o,.03))))
                if ne: # gathered onto a ring around the neck
                    a=math.atan2(y-1.5,abs(x)); a=min(max(a,-math.pi/2),0)  # 0 = side, -90 = middle of the front or back
                    a=0 if t==2 else a
                    PIN.append(len(V)); V.append(B((math.copysign(.088*math.cos(a),x),1.438+(.012 if s>0 else -.012)*math.sin(-a),s*.080*math.sin(-a)+.008)))
                else: V.append(B((x,y,s*o+.005)))
    F=[]
    for i in range(nx-1):
        for j in range(ny-1):
            if not cell[i][j]: continue
            for s in (-1,1):
                q=[ix.get((a,b,s),ix.get((a,b,0))) for a,b in ((i,j),(i+1,j),(i+1,j+1),(i,j+1))]
                F.append(q if s<0 else q[::-1])
    g=mesh('surplice',V,F)
    g.shape_key_add(name='Basis'); rk=g.shape_key_add(name='rest')
    for i,v in enumerate(REST): rk.data[i].co=v
    rk.value=0
    g.vertex_groups.new(name='pin').add(PIN,1,'REPLACE'); print('pins',len(PIN))
    print('garment',len(V),len(F))
    for o in cols:
        m=o.modifiers.new('c','COLLISION'); o.collision.thickness_outer=.006; o.collision.cloth_friction=8; o.collision.damping=.3
    m=g.modifiers.new('cloth','CLOTH'); s=m.settings
    s.quality=9; s.mass=.22; s.air_damping=1.2
    s.tension_stiffness=s.compression_stiffness=14; s.shear_stiffness=6; s.bending_stiffness=.12
    s.tension_damping=s.compression_damping=s.shear_damping=8; s.bending_damping=.3
    s.rest_shape_key=rk; s.vertex_group_mass='pin'
    c=m.collision_settings; c.collision_quality=4; c.distance_min=.006; c.use_self_collision=True; c.self_distance_min=.006; c.self_friction=3
    m.point_cache.frame_start=1; m.point_cache.frame_end=END
    t0=time.time()
    for f in range(1,END+1):
        sc.frame_set(f)
        if f>150: s.air_damping=4
    print('sim',time.time()-t0)
    dg=bpy.context.evaluated_depsgraph_get()
    def grab(o):
        e=o.evaluated_get(dg); me=e.to_mesh(); me.calc_loop_triangles()
        v=np.array([tuple(e.matrix_world@x.co) for x in me.vertices],np.float32)[:,[0,2,1]]
        return v,np.array([tuple(t.vertices) for t in me.loop_triangles],np.int32)
    sm=g.modifiers.new('s','SMOOTH'); sm.factor=.5; sm.iterations=12
    dg=bpy.context.evaluated_depsgraph_get()
    gv,gt=grab(g); bv=[];bt=[];n=0
    for o in cols:
        v,t=grab(o); bv.append(v); bt.append(t+n); n+=len(v)
    np.savez(out,gv=gv,gt=gt,bv=np.concatenate(bv),bt=np.concatenate(bt))
    print('box',gv.min(0),gv.max(0))

if 'bpy' in sys.modules or '--' in sys.argv:
    simulate(); sys.exit()

import torch, numba
from scipy.spatial import cKDTree
from scipy.ndimage import gaussian_filter as gf

# ---- mesh -> solid signed distance on a 1 cm grid
LO=np.array([-.44,.44,-.42]);N=(88,102,68);H=.01
def grid(): return np.stack(np.meshgrid(*[LO[i]+(np.arange(N[i])+.5)*H for i in range(3)],indexing='ij'),-1).reshape(-1,3)
@numba.njit(parallel=True,fastmath=True)
def wind(T,g):
    o=np.zeros(len(g),np.float32)
    for i in numba.prange(len(g)):
        s=0.
        for t in range(len(T)):
            ax=T[t,0,0]-g[i,0];ay=T[t,0,1]-g[i,1];az=T[t,0,2]-g[i,2]
            bx=T[t,1,0]-g[i,0];by=T[t,1,1]-g[i,1];bz=T[t,1,2]-g[i,2]
            cx=T[t,2,0]-g[i,0];cy=T[t,2,1]-g[i,1];cz=T[t,2,2]-g[i,2]
            la=math.sqrt(ax*ax+ay*ay+az*az);lb=math.sqrt(bx*bx+by*by+bz*bz);lc=math.sqrt(cx*cx+cy*cy+cz*cz)
            n=ax*(by*cz-bz*cy)+ay*(bz*cx-bx*cz)+az*(bx*cy-by*cx)
            d=la*lb*lc+(ax*bx+ay*by+az*bz)*lc+(bx*cx+by*cy+bz*cz)*la+(cx*ax+cy*ay+cz*az)*lb
            s+=math.atan2(n,d)
        o[i]=s/(2*math.pi)
    return o
def voxelise(k):
    d=np.load(work/(k+'.npz')); v=d['gv'];t=d['gt'];print(v.min(0),v.max(0))
    T=v[t]; g=grid().astype(np.float32)
    w=wind(T.astype(np.float32),g);
    if np.abs(w.min())>w.max(): w=-w
    rng=np.random.default_rng(1); r=rng.random((len(T),90,2)); s=np.sqrt(r[...,:1]); 
    P=(1-s)*T[:,None,0]+s*(1-r[...,1:])*T[:,None,1]+s*r[...,1:]*T[:,None,2]
    dist=cKDTree(P.reshape(-1,3)).query(g,workers=-1)[0]
    # caps of the open ends follow the winding number itself
    G=np.gradient(w.reshape(N),H); cap=np.abs(.5-w)/(np.sqrt(sum(x*x for x in G)).ravel()+1e-3); dist=np.minimum(dist,cap+.004)
    f=np.where(w>.5,-dist,dist-0.); f=np.minimum(f,dist-.005)
    f=gf(f.reshape(N),.6); np.save(work/(k+'_sdf.npy'),f.astype(np.float32)); print(k,w.min(),w.max(),(f<0).mean())

# ---- signed distance -> few cosine waves
N=(88,102,68); L=(.88,1.02,.68)
def dct(n):
    x=np.arange(n)+.5; k=np.arange(n)[:,None]; M=np.cos(np.pi*k*x/n)*np.sqrt(2/n); M[0]*=np.sqrt(.5); return torch.tensor(M,dtype=torch.float32)
D=[dct(n) for n in N]
CUT=(24.,11.,24.)   # cycles per metre
K=[int(CUT[i]*2*L[i])+1 for i in range(3)]
def fwd(f): return torch.einsum('xyz,ax,by,cz->abc',f,D[0][:K[0]],D[1][:K[1]],D[2][:K[2]])
def inv(c): return torch.einsum('abc,ax,by,cz->xyz',c,D[0][:K[0]],D[1][:K[1]],D[2][:K[2]])
def fit(f,q,lam,it=250,free=None):
    # the field may be anything between the two bounds; tight at the surface, loose elsewhere
    tol=.0006+.35*(f.abs()-.006).clamp(min=0)
    lo=torch.where(f<-.01,torch.full_like(f,-9.),f-tol); hi=torch.where(f>0,f+.03*(f-.01).clamp(min=0),torch.where(f<-.008,(.8*f).clamp(min=-.022),f)+.0006)
    ok=(fr<1).float(); c=fwd(f)*ok; w=torch.where(f.abs()<.02,1.,.6)*(1 if free is None else free); step=1.0
    z=c.clone(); tprev=1.
    def grad(c):
        x=inv(c); e=(lo-x).clamp(min=0)-(x-hi).clamp(min=0); return fwd(e*w)*ok,x
    for i in range(it):
        g,_=grad(z); n=z+g*step; l=lam*q*(1 if i<it*.8 else .4)
        n=torch.sign(n)*(n.abs()-l).clamp(min=0)*1; n[0,0,0]=(z+g)[0,0,0]
        t=(1+(1+4*tprev**2)**.5)/2; z=n+(n-c)*(tprev-1)/t; c=n; tprev=t
    b=torch.round(c/q)
    for i in range(12): # repair what rounding broke
        g,x=grad(b*q); v=b+g/q; r=torch.sign(v)*torch.floor(v.abs()+torch.where(b==0,.22,.5)); 
        b=torch.where((g/q).abs()>.3,r,b) if i<11 else b
    x=inv(b*q); return b,x
A,B_,C_=[torch.arange(k) for k in K]
W=(A[:,None,None]**2*37+B_[None,:,None]**2*131+C_[None,None,:]**2*62)
fr=torch.sqrt(W.float()/65536); fr[W>=65536]=9
def ser(b):
    out=bytearray(); s=(W>>10).flatten().numpy(); v=b.flatten().int().numpy()
    for r in range(64):
        for i in np.nonzero(s==r)[0]:
            x=int(v[i])
            if r<3:
                lo=(x+64)%128-64; out+=bytes([((x-lo)//128)&255])+bytes([lo&255])
            else:
                if abs(x)>127: print('clip',r,x); x=max(-127,min(127,x))
                out.append(x&255)
    return bytes(out)
if __name__=='__main__':
    Q,LAM=.022,.7; blob=b''
    blender,work=sys.argv[1],pathlib.Path(sys.argv[2]); work.mkdir(exist_ok=True)
    for k in 'abc':
        if not (work/(k+'.npz')).exists(): subprocess.run([blender,'-b','--factory-startup','-P',__file__,'--',k,str(work/(k+'.npz'))],check=True)
        voxelise(k)
        f=torch.tensor(np.load(work/(k+'_sdf.npy'))); 
        Xg,Yg,Zg=[torch.tensor(LO[i]+(np.arange(N[i])+.5)*.01) for i in range(3)]
        free=torch.ones(N); free[:,Yg<.455]=.02; free[:,Yg>1.44]=.2
        if k=='c': free[:,:,Zg<-.02]*=.25                        # nobody sees the conductor's front
        else: free[:,:,Zg>.12]*=.5
        b,x=fit(f,Q,LAM,free=free); m=f.abs()<.008; e=(x-f)[m]
        s=ser(b); blob+=s
        print(k,'nz',int((b!=0).sum()),'rms mm',round(float(e.pow(2).mean().sqrt()*1e3),2),'bytes',len(s))
    (pathlib.Path(__file__).parent.parent/'src'/'cloth.bin').write_bytes(blob)
