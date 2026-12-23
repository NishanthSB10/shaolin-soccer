"""Procedural turf set: thousands of rasterised blades -> albedo+height (grass_c.webp), normal+AO (grass_n.jpg). 1 tile = 1.2 m. Plus tileable noise."""
import numpy as np, cv2, sys
from PIL import Image, ImageFile
ImageFile.MAXBLOCK=1<<25
out=sys.argv[1]; rng=np.random.default_rng(7); S=2048; TILE=1.2; ppm=S/TILE
col=np.zeros((S,S,3),np.float32); hgt=np.zeros((S,S),np.float32); nx=np.zeros((S,S),np.float32); ny=np.zeros((S,S),np.float32)
# soil / thatch base
def noise(n,oct=5,seed=0,base=4):
    r=np.random.default_rng(seed); a=np.zeros((n,n),np.float32); amp=1
    for o in range(oct):
        k=base*2**o; g=r.random((k,k),dtype=np.float32); g=np.pad(g,((2,2),(2,2)),'wrap'); f=n/k; big=cv2.resize(g,None,fx=f,fy=f,interpolation=cv2.INTER_CUBIC); o2=int(2*f); a+=amp*(big[o2:o2+n,o2:o2+n]-.5); amp*=.55
    return (a-a.min())/(a.max()-a.min())
b=noise(S,7,3,8); col[:]=np.array([.055,.065,.03])*(.5+b[...,None]); hgt[:]=b*.15
N=58000; clump=noise(S,4,11,10)
pts=rng.random((N,2))*S; order=np.sort(rng.random(N)**.8)
for i in range(N):
    h=order[i]; x,y=pts[i]; c=clump[int(y)%S,int(x)%S]
    L=(.012+.022*h*(.6+.8*c))*ppm*(.7+.6*rng.random()); a=rng.random()*6.283; wd=(.0013+.0012*rng.random())*ppm; bend=(rng.random()-.5)*1.1
    dry=rng.random()<.05+.05*(1-c); t=rng.random()
    base=np.array([.092,.2,.04])*(.72+.5*t)+np.array([.045,.012,-.004])*(rng.random()-.3)
    if dry: base=np.array([.27,.235,.10])*(.6+.6*t)
    seg=5; P=[]; ax,ay=x,y; aa=a
    for s in range(seg+1): P.append((ax,ay,aa)); ax+=np.cos(aa)*L/seg; ay+=np.sin(aa)*L/seg; aa+=bend/seg
    tilt=.25+.5*rng.random(); 
    for s in range(seg):
        x0,y0,a0=P[s]; x1,y1,a1=P[s+1]; w0=wd*(1-(s/seg)**2.2)*.5+.25; w1=wd*(1-((s+1)/seg)**2.2)*.5+.25; n0=(-np.sin(a0),np.cos(a0)); n1=(-np.sin(a1),np.cos(a1))
        k=(s+.5)/seg; hh=.15+.85*h*(.45+.55*k); shade=(.38+.62*k)*(.45+.55*h); cc=base*shade*1.25
        for side in(0,1):
            sg=1 if side else -1; q=np.array([[x0,y0],[x1,y1],[x1+sg*n1[0]*w1,y1+sg*n1[1]*w1],[x0+sg*n0[0]*w0,y0+sg*n0[1]*w0]]); 
            nn=(sg*n0[0]*.55-np.cos(a0)*tilt*(1-k)*.8, sg*n0[1]*.55-np.sin(a0)*tilt*(1-k)*.8); 
            for ox in(-S,0,S):
                if q[:,0].max()+ox<0 or q[:,0].min()+ox>S: continue
                for oy in(-S,0,S):
                    if q[:,1].max()+oy<0 or q[:,1].min()+oy>S: continue
                    qq=np.round((q+[ox,oy])*16).astype(np.int32)
                    cv2.fillConvexPoly(col,qq,(cc*(1.08 if side else .92)).tolist(),cv2.LINE_8,4); cv2.fillConvexPoly(hgt,qq,float(hh),cv2.LINE_8,4); cv2.fillConvexPoly(nx,qq,float(nn[0]),cv2.LINE_8,4); cv2.fillConvexPoly(ny,qq,float(nn[1]),cv2.LINE_8,4)
def wrapblur(a,s): p=int(s*3); q=np.pad(a,((p,p),(p,p)),'wrap'); return cv2.GaussianBlur(q,(0,0),s)[p:-p,p:-p]
ao=np.clip(1-(wrapblur(hgt,10)-hgt)*1.9,.25,1.15); col*=ao[...,None]
half=lambda a: cv2.resize(a,(1024,1024),interpolation=cv2.INTER_AREA)
c=half(col); h=half(hgt); x=half(nx); y=half(ny); o=half(ao)
# remove low frequency so that repetition is invisible; the shader adds macro variation
lum=c.mean(2); lf=wrapblur(lum,60); c*=(lum.mean()/lf)[...,None]
print('mean linear albedo',c.reshape(-1,3).mean(0), 'height',h.mean(),h.std())
srgb=lambda v: np.where(v<=.0031308,v*12.92,1.055*np.clip(v,1e-6,None)**(1/2.4)-.055)
im=np.clip(srgb(np.clip(c,0,1)),0,1); h=np.clip((h-h.min())/(h.max()-h.min()),0,1)
Image.fromarray((np.dstack([im,h])*255+.5).astype(np.uint8),'RGBA').save(f'{out}/grass_c.webp',quality=86,alpha_quality=70,method=6,exact=True)
Image.fromarray((np.clip(np.dstack([x*.5+.5,y*.5+.5,o/1.15]),0,1)*255+.5).astype(np.uint8)).save(f'{out}/grass_n.jpg',quality=86,subsampling=0,optimize=True)
# rgba noise, tileable: r fbm, g fbm2, b fine, a cellular-ish
R=lambda s,b_,o_: noise(512,o_,s,b_)
Image.fromarray((np.dstack([R(1,4,6),R(2,8,5),R(3,32,4)])*255).astype(np.uint8)).save(f'{out}/noise.webp',quality=92,method=6)
