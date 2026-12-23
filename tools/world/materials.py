"""Tileable PBR layers for all architecture -> arch_c.webp (albedo rgb, roughness in a) + arch_n.jpg (normal xy, cavity/emissive mask b). 4x4 grid of 512 px tiles."""
import numpy as np, cv2, sys
from PIL import Image, ImageFile
ImageFile.MAXBLOCK=1<<25
out=sys.argv[1]; S=512; rng=np.random.default_rng(3); yy,xx=np.mgrid[0:S,0:S].astype(np.float32)/S
def noise(oct=5,seed=0,base=4,n=S):
    r=np.random.default_rng(seed); a=np.zeros((n,n),np.float32); amp=1
    for o in range(oct):
        k=base*2**o
        if k>n: break
        g=np.pad(r.random((k,k),dtype=np.float32),((2,3),(2,3)),'wrap'); q=(np.arange(n,dtype=np.float32)+.5)*k/n+1.5; mx,my=np.meshgrid(q,q); a+=amp*(cv2.remap(g,mx,my,cv2.INTER_CUBIC)-.5); amp*=.55
    return (a-a.min())/(a.max()-a.min())
def blur(a,s): p=int(s*3)+1; return cv2.GaussianBlur(np.pad(a,((p,p),(p,p)),'wrap'),(0,0),s)[p:-p,p:-p]
def lines(n,ax,w=.004): c=xx if ax==0 else yy; f=np.abs(((c*n+.5)%1)-.5)/n; return np.clip(1-f/w,0,1)
def ss(a,b,x): t=np.clip((x-a)/(b-a),0,1); return t*t*(3-2*t)
def nrm(h,k): gx=(np.roll(h,-1,1)-np.roll(h,1,1))*k; gy=(np.roll(h,-1,0)-np.roll(h,1,0))*k; l=np.sqrt(gx*gx+gy*gy+1); return -gx/l,-gy/l
L=[]
def add(alb,rough,h,k,mask=None):
    if alb.ndim==2: alb=np.dstack([alb]*3)
    nx,ny=nrm(h,k); cav=np.clip(1-(blur(h,6)-h)*k*.06,.35,1) if mask is None else mask; L.append((np.clip(alb,0,1),np.clip(rough,.04,1),nx,ny,cav))
f=noise(7,1); f2=noise(5,2,3); fine=noise(3,5,64); streak=blur(noise(2,9,32),1)*.0+cv2.resize(noise(3,8,16)[:16],(S,S),interpolation=cv2.INTER_CUBIC)
# 0 concrete: board-formed panels, tie holes, stains
seam=np.maximum(lines(2,0,.004),lines(1,1,.004)); hole=np.zeros((S,S),np.float32)
for i in range(4):
    for j in range(2): cv2.circle(hole,(64+i*128,128+j*256),5,1,-1)
c=.52+.16*(f-.5)+.10*(f2-.5)+.05*(fine-.5)-.16*seam-.2*hole-.09*ss(.55,.8,streak); add(np.dstack([c*1.0,c*.985,c*.955]),.78+.15*f,f*.25+fine*.12-seam*.8-hole*1.5,2.2)
# 1 painted steel panel with seams and bolts
seam=np.maximum(lines(2,0,.003),lines(2,1,.003)); bolt=np.zeros((S,S),np.float32)
for i in range(2):
    for j in range(2):
        for a,b in((16,16),(240,16),(16,240),(240,240),(128,16),(128,240)): cv2.circle(bolt,(i*256+a,j*256+b),4,1,-1)
wear=ss(.84,.95,f+.2*seam); add(.62+.05*(f2-.5)-.28*seam-.2*wear,.38+.2*f+.25*wear,-seam*1.2+blur(bolt,1.2)*1.6+fine*.03,2.5)
# 2 seat backs: 4 seats per tile, dark gap between, v = one back
u=(xx*4)%1; d=np.maximum(np.abs(u-.5)/.44,np.abs(yy-.5)/.46); body=1-ss(.88,1.,d); slot=(1-ss(.0,.05,np.abs(np.abs(yy-.72))))*(1-ss(.2,.24,np.abs(u-.5))); hh=body*(1-.35*((u-.5)*2)**2); add((.12+.62*body-.4*slot*body+.04*(f-.5)),.42+.3*(1-body),hh*3-slot*.8,3.)
# 3 lacquered wood planks
pl=np.floor(xx*6); tone=rng.random(6)[pl.astype(int)%6]; g=cv2.resize(noise(4,21,64),(S*1,S),interpolation=cv2.INTER_LINEAR); grain=cv2.resize(noise(5,22,64)[:32,:],(S,S),interpolation=cv2.INTER_CUBIC); seam=lines(6,0,.004)
w=.55+.2*(tone-.5)+.32*(grain-.5)-.35*seam; add(np.dstack([w*1.08,w*.93,w*.8]),.42+.25*grain,grain*.5-seam*1.6,2.5)
# 4 ashlar stone blocks
row=np.floor(yy*5); off=(row%2)*.5; bx=(xx*3+off); u=bx%1; v=(yy*5)%1; e=np.minimum(np.minimum(u,1-u)/3,np.minimum(v,1-v)/5); m=ss(.004,.016,e+.006*(fine-.5)); idx=(np.floor(bx)%3+row*3).astype(int); t=rng.random(15)[idx]; c=(.5+.2*(t-.5)+.24*(f-.5)+.06*(fine-.5))*(.42+.58*m); moss=ss(.58,.8,noise(5,31,5))*.5*(1-.5*m)
add(np.dstack([c*1.02-moss*.10,c*.985-moss*.02,c*.92-moss*.16]),.82+.12*f,m*2.2+f*.9+fine*.25,2.4)
# 5 glazed roof tiles: half-round columns (u) with course steps (v). 6 columns, 4 courses
u=(xx*6)%1; v=(yy*4)%1; cyl=np.sqrt(np.clip(1-((u-.5)/.34)**2,0,1)); pan=.18*(1-np.cos((u)*2*np.pi)); hgt=cyl*1.0+(cyl<=0)*pan*.4+(1-v)*.35; edge=np.clip(1-np.abs(v-.02)/.05,0,1); idx=(np.floor(xx*6)+np.floor(yy*4)*6).astype(int); t=rng.random(24)[idx]
c=(.50+.16*(t-.5)+.16*(f-.5))*(.35+.65*np.clip(cyl+.12,0,1))*(1-.45*edge); add(c,.26+.35*f*(1)+.2*(cyl<=0),hgt*3.2,3.)
# 6 dragon scale metal: brushed, engraved radial ridges
br=cv2.resize(noise(3,41,64)[:64,:],(S,S),interpolation=cv2.INTER_CUBIC); rid=np.abs(np.sin(xx*np.pi*9)); c=.62+.10*(br-.5)+.10*(f-.5)-.12*(1-rid)**4; add(c,.30+.2*f+.1*br,rid*.6+br*.12,2.)
# 7 office facade: window grid 6x6, mask channel = lit
u=(xx*6)%1; v=(yy*6)%1; win=(1-ss(.36,.40,np.abs(u-.5)))*(1-ss(.30,.34,np.abs(v-.52))); idx=(np.floor(xx*6)+np.floor(yy*6)*6).astype(int); t=rng.random(36)[idx]; lit=(t>.52)*win*(.35+.65*rng.random(36)[idx]); blind=(np.sin(v*60)>0)*(rng.random(36)[idx]>.6); lit*=1-.45*blind; lit*=(.75+.25*noise(4,51,12)); c=.42*(1-win)+.06*win+.08*(f-.5)*(1-win); add(c,.7*(1-win)+.08*win,-win*1.2,2.,mask=np.clip(lit,0,1))
# 8 corrugated metal
u=(xx*12)%1; cor=ss(.1,.3,u)-ss(.6,.8,u); rust=ss(.86,1.02,noise(6,61,4)+.12*streak); c=.55+.06*(f-.5)+.05*cor; col=np.dstack([c]*3)*(1-rust[...,None])+np.array([.30,.15,.07])*rust[...,None]; add(col,.45+.4*rust,cor*3.2,2.5)
# 9 rubber / asphalt speckle
sp=rng.random((S,S)).astype(np.float32); sp=blur(sp,.7); add(.30+.35*(sp-.5)+.08*(f-.5),.86+.1*f,sp*1.6,2.)
# 10 paving slabs
row=np.floor(yy*4); bx=xx*4+(row%2)*.5; u=bx%1; v=(yy*4)%1; e=np.minimum(np.minimum(u,1-u),np.minimum(v,1-v))/4; m=ss(.002,.008,e); idx=(np.floor(bx)%4+row*4).astype(int); t=rng.random(16)[idx]; c=(.52+.16*(t-.5)+.16*(f-.5)+.05*(fine-.5))*(.4+.6*m); add(np.dstack([c,c*.98,c*.94]),.62+.25*f,m*1.6+fine*.2+f*.4,2.2)
# 11 weathered plaster
c=.78+.12*(f-.5)-.16*ss(.5,.9,streak)+.03*(fine-.5); add(np.dstack([c,c*.975,c*.93]),.85+.1*f,f*.5+fine*.2,1.6)
# 12 fabric (banners, tarps)
wv=.5+.25*np.sin(xx*2*np.pi*90)+.25*np.sin(yy*2*np.pi*90); add(.86+.05*(wv-.5)+.04*(f-.5),.85+0*f,blur(noise(3,71,3),10)*3+wv*.05,2.)
# 13 bark / rock
rk=noise(7,81,3); r2=np.abs(noise(6,82,4)-.5)*2; c=.42+.4*(rk-.5)-.18*(1-r2)**6; add(np.dstack([c*1.03,c*.96,c*.88]),.9+0*f,rk*3-(1-r2)**5*1.5,2.6)
# 14 glass / polished
add(.5+0*f,.06+.05*f,f*.02,1.)
# 15 plain
add(.8+0*f,.5+.08*f,f*.02+fine*.02,1.)
srgb=lambda v: np.where(v<=.0031308,v*12.92,1.055*np.clip(v,1e-6,None)**(1/2.4)-.055)
A=np.zeros((S*4,S*4,4),np.uint8); N=np.zeros((S*4,S*4,3),np.uint8)
for i,(a,r,x,y,cv) in enumerate(L):
    Y,X=(i//4)*S,(i%4)*S; A[Y:Y+S,X:X+S]=(np.dstack([srgb(a),r])*255+.5).astype(np.uint8); N[Y:Y+S,X:X+S]=(np.clip(np.dstack([x*.5+.5,y*.5+.5,cv]),0,1)*255+.5).astype(np.uint8)
Image.fromarray(A,'RGBA').save(f'{out}/arch_c.webp',quality=84,alpha_quality=60,method=6,exact=True); Image.fromarray(N).save(f'{out}/arch_n.jpg',quality=84,subsampling=0,optimize=True); Image.fromarray(A[...,:3]).resize((1024,1024)).save('/tmp/arch.png'); print(len(L))
