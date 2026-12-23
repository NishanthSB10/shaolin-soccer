"""Dragon Crown Arena: two-tier night bowl with a dragon-scale roof."""
import sys, os; sys.path.insert(0,os.path.dirname(__file__))
from kit import *
import bpy                                   # noqa (fail early)
out=sys.argv[1]; SPP=int(sys.argv[2]) if len(sys.argv)>2 else 32; rng=np.random.default_rng(5); k=K(); R=Ring(46,32,12,step=3.6,cseg=9); n=len(R.p); S=R.s[-1]
RED,DRED,GOLD,DARK,STEEL,CONC='#4a1210','#200a0a','#8a6a34','#121417','#4c525a','#77756f'; SEA,SEB='#451313','#2b2c31'
tz=lambda x,z: (lambda q:R.s[q]/S)(np.argmin((R.p[:,0]-x)**2+(R.p[:,1]-z)**2)); T_TUN=tz(0,-32); T_E=tz(46,0); T_W=tz(-46,0); T_S=tz(0,32)
dT=lambda a,b: np.abs((a-b+.5)%1-.5)*S
# ---- floor + apron
for x0,x1,z0,z1 in((-60,60,-46,-27.95),(-60,60,27.95,46),(-60,-41.95,-27.95,27.95),(41.95,60,-27.95,27.95)): k.quad((x0,-.012,z1),(x1,-.012,z1),(x1,-.012,z0),(x0,-.012,z0),RUB,(.055,.062,.075),0,2.6)
for z in(-28.0,28.0): k.box((0,.0,z),(84.3,.05,.12),PLAIN,'#c9ccd0',skip='b',sub=4)
for x in(-42.0,42.0): k.box((x,.0,0),(.12,.05,56),PLAIN,'#c9ccd0',skip='b',sub=4)
# ---- perimeter wall, padded panels
sweep(k,R,([(0,0),(0,.12),(.0,1.02),(-.05,1.02),(-.05,1.16),(.38,1.16),(.38,.95)],[(PLAIN,'#c8a24c'),(PAN,RED),(PLAIN,GOLD),(PLAIN,GOLD,.0),(PAN,STEEL),(CON,CONC)]))
aisT=(np.arange(36)+.5)/36; vomT=aisT[1::3]
def tier(d0,y0,rows,tread,rise,name,cols,vrow=None,voms=(),excl=None):
    pts=[];m=[]
    for i in range(rows): pts+=[(d0+i*tread,y0+i*rise),(d0+(i+1)*tread,y0+i*rise)]; m+=[(CON,CONC),(CON,'#77756f')]
    pts.append((d0+rows*tread,y0+rows*rise)); sweep(k,R,(pts,m)); mid=(R.s[:-1]+R.s[1:])/2/S
    for i in range(rows):
        d,y=d0+i*tread,y0+i*rise; c0,c1=lin(cols[0]),lin(cols[1]); w=(np.sin(mid*2*np.pi*18+i*.35)>.55)|(i%9==8); tint=np.where(w[:,None],c1,c0)[None]; tint=tint*rng.uniform(.85,1.1,(1,n-1,1))
        sweep(k,R,([(d+.36,y+.40),(d+.66,y+.38),(d+.76,y+.80)],[(PLAIN,tint*.8),(SEAT,tint)]))
        L=R.length(d+.5)[-1]; cnt=int(L/.54); t=(np.arange(cnt)+.5)/cnt; a=np.min(np.abs((t[:,None]-aisT[None]+.5)%1-.5),1)*S; ok=a>.62*S/L
        if vrow and vrow[0]<=i<=vrow[1]: ok&=np.min(np.abs((t[:,None]-np.array(voms)[None]+.5)%1-.5),1)*S>1.55
        if excl is not None: ok&=~excl(t,i)
        p,nn=R.sample(d+.42,y,t[ok]); q=np.zeros((len(p),8)); q[:,:3]=p; zone=np.where(dT(t[ok],T_W)<34,1,np.where(dT(t[ok],T_E)<34,2,0)); q[:,6]=zone; k.seats.append(q)
    for t in aisT:                                   # stairs with lit nosings
        for i in range(rows):
            d,y=d0+i*tread,y0+i*rise
            if excl is not None and excl(np.array([t]),i)[0]: continue
            if vrow and vrow[0]<=i<=vrow[1] and np.min(dT(t,np.array(voms)))<.5: continue
            p,nn=R.sample(d+.6*tread+.1,y+rise*.25,t); a=math.atan2(nn[0],nn[2]); k.box(p,(1.15,rise*.5,tread*.42),CON,'#a29f98',R=rot_y(a),skip='bk'); p,_=R.sample(d+.33*tread+.02,y+rise*.5+.005,t); k.box(p,(1.15,.02,.05),PLAIN,'#e6c14a',R=rot_y(a),skip='bk')
    return d0+rows*tread,y0+rows*rise
def vom(d,y,t,w=2.5,h=2.35,dep=3.4):
    p,nn=R.sample(d,y,t); a=math.atan2(nn[0],nn[2]); M=rot_y(a); q=lambda x,yy,z: p+M@V(x,yy,z)
    for sx in(-1,1): k.box(q(sx*(w/2+.12),h/2,dep/2),(.24,h,dep),CON,'#a09d96',R=M,skip='b')
    k.box(q(0,h+.12,dep/2-.1),(w+.7,.24,dep+.3),CON,'#a8a59e',R=M,skip=''); k.quad(q(-w/2,0,dep*.8),q(w/2,0,dep*.8),q(w/2,h,dep*.8),q(-w/2,h,dep*.8),PLA,'#d8c49a',.55); k.quad(q(w/2,.02,0),q(-w/2,.02,0),q(-w/2,.02,dep*.8),q(w/2,.02,dep*.8),CON,'#6f6d68'); k.box(q(0,h-.08,.5),(w*.7,.06,.12),PLAIN,'#fff0d0',5.,R=M); k.box(q(0,h+.34,-.1),(1.3,.3,.05),PLAIN,'#1c8a4a',1.2,R=M)
tunW=lambda t,i: (dT(t,T_TUN)<3.4)&(i<5)
d1,y1=tier(.38,.95,20,.8,.42,'low',(SEA,SEB),(8,12),vomT,tunW)
for t in vomT: vom(.38+8*.8,.95+8*.42,t)
# rail on top of the front wall
for h in(1.55,1.9): sweep(k,R,([(.16,h),(.16,h+.04),(.2,h+.04)],[(PLAIN,STEEL),(PLAIN,STEEL)]))
# ---- suite ring
sweep(k,R,([(d1,y1),(d1,y1+.9),(d1+.12,y1+.9),(d1+.12,y1),(d1+4.2,y1),(d1+4.2,y1+4.1)],[(PAN,DRED),(PLAIN,GOLD),None,(PAVE,'#6d6a64'),(WOOD,'#6a3a20',.05)]))
ns=84
for i in range(ns):
    t=i/ns; p,nn=R.sample(d1+2.9,y1+2.05,t); M=rot_y(math.atan2(nn[0],nn[2])); k.box(p,(.28,4.1,2.6),WOOD,'#3a1a10',R=M,skip='tbk'); p,_=R.sample(d1+1.55,y1+2.05,t); k.box(p,(.14,4.1,.2),SCALE,GOLD,R=M,skip='tbk')
    t=(i+.5)/ns; p,_=R.sample(d1+4.05,y1+1.9+.25*(i%3-1),t); M=rot_y(math.atan2(_[0],_[2])); k.box(p,(1.7,1.0,.06),PLAIN,('#7a1712','#2a4a6a','#d9c9a0')[i%3],.15,R=M,skip='bk'); p,_=R.sample(d1+3.6,y1+.55,t); k.box(p,(2.1,1.0,.6),WOOD,'#5a2c18',R=M,skip='bk'); p,_=R.sample(d1+4.1,y1+3.25,t); k.box(p,(2.9,.5,.06),PLAIN,'#ffcf90',(1.5,1.1,.7,1.3)[i%4],R=M,skip='bk'); [k.box(R.sample(d1+zz,y1+4.02,t+o)[0],(.34,.05,.34),PLAIN,'#ffe2b4',9.,R=M,skip='k') for o,zz in((-.0032,1.3),(.0032,1.3),(-.0032,2.9),(.0032,2.9))]; p,_=R.sample(d1+.75,y1+1.32,t); k.box(p,(3.1,.05,.05),PLAIN,STEEL,R=M)
    q,_=R.sample(d1+1.9+(i%2)*.6,y1,np.array([t-.003,t,t+.0035])); w=np.zeros((3,8)); w[:,:3]=q; w[:,6]=3; k.seats.append(w[: 1+(i*7)%3])
D2,Y2=12.6,y1+5.4
sweep(k,R,([(d1+4.2,y1+4.1),(D2+.25,y1+4.1),(D2+.25,y1+3.9)],[(PAN,'#4a4038'),None]))
for d in(D2+2,D2+4.6): sweep(k,R,([(d+.16,y1+4.08),(d,y1+4.08)],[(PLAIN,'#ffe2b0',7.)]))
sweep(k,R,([(D2,y1+3.9),(D2,Y2+1.05),(D2+.4,Y2+1.05),(D2+.4,Y2)],[(PAN,DARK),(PLAIN,GOLD),(CON,CONC)])); k.quad
k.ribbon(R.at(D2-.06,0),y1+4.15,y1+5.5); sweep(k,R,([(D2-.1,y1+3.95),(D2-.1,y1+4.1)],[(PLAIN,'#ffb648',4.)])); sweep(k,R,([(D2-.1,y1+5.55),(D2-.1,y1+5.63)],[(PLAIN,'#ffb648',4.)]))
# ---- upper tier
d3,y3=tier(D2+.4,Y2,26,.8,.53,'up',('#2c0e10','#232429'),(5,9),vomT)
for t in vomT: vom(D2+.4+5*.8,Y2+5*.53,t)
sweep(k,R,([(d3,y3),(d3,y3+1.0),(d3+.2,y3+1),(d3+.2,y3),(d3+3.4,y3),(d3+3.4,y3+6.4)],[(PAN,DRED),(PLAIN,GOLD),None,(CON,CONC),(PAN,'#241c1b',0.)]))
for i in range(72): t=i/72; p,nn=R.sample(d3+3.1,y3+3.1,t); k.box(p,(1.3,6.4,.7),PAN,'#2b2624',R=rot_y(math.atan2(nn[0],nn[2])),skip='tbk'); p,_=R.sample(d3+3.3,y3+2.6,(i+.5)/72); k.box(p,(1.7,1.9,.1),PLA,'#ffcf88',.75,R=rot_y(math.atan2(_[0],_[2])),skip='tbk')
# ---- roof: S(t) underside
dO,dI,yO=d3+4.5,4.5,y3+6.2; roofY=lambda t: yO-1.0*t-4.6*t**1.7+1.2*np.sin(np.pi*t); roofD=lambda t: dO+(dI-dO)*t
tt=np.linspace(0,1,9); sweep(k,R,([(roofD(t),roofY(t)+.55) for t in tt],[(PAN,'#191a1f')]*8)); sweep(k,R,([(dI,roofY(1)+.55),(dI-.35,roofY(1)-.35),(dI-.35,roofY(1)+2.0),(dI+1.2,roofY(1)+2.6)][::1],[(PAN,DARK),(SCALE,GOLD),(PAN,DARK)]))
sweep(k,R,([(dI-.42,roofY(1)-.28),(dI-.42,roofY(1)-.12)],[(PLAIN,'#ff8a2a',9.)])); sweep(k,R,([(dI-.42,roofY(1)+1.75),(dI-.42,roofY(1)+1.9)],[(PLAIN,'#ff8a2a',9.)]))
NS,NR=100,11; ol=[(-.5,0),(-.52,.45),(-.42,.72),(-.22,.92),(0,1.0),(.22,.92),(.42,.72),(.52,.45),(.5,0)]
for j in range(NR):
    t0,t1=(j-.25)/NR,(j+1.12)/NR; t0=max(0,t0)
    for i in range(NS):
        s0=(i+.5*(j%2))/NS; dm=roofD((t0+t1)/2); w=R.length(dm)[-1]/NS*1.04; pts=[]
        for(u,v) in ol+[(0,.0),(0,.45)]:
            t=t0+(t1-t0)*v; lift=.50-.62*v-.28*(1-(u*2)**2)*(.4+.6*v); p,nn=R.sample(roofD(t),roofY(t)+lift,(s0+u*w/R.length(roofD(t))[-1])%1); pts.append(p)
        P=np.array(pts); cen=10; I=[[cen,q+1,q] for q in range(8)]+[[9,cen,0],[9,8,cen]]; I=np.array(I); 
        nr=norm(np.cross(P[I[:,1]]-P[I[:,0]],P[I[:,2]]-P[I[:,0]])); I=np.where((nr[:,1]>0)[:,None],I[:,::-1],I); nr=np.where((nr[:,1]>0)[:,None],-nr,nr); vn=np.zeros((11,3)); 
        for q in range(len(I)): vn[I[q]]+=nr[q]
        vn=norm(vn); uv=np.array([(u*1.0+.5,v*1.6) for u,v in ol+[(0,0),(0,.45)]]); g=.55+.75*((j%4)==1)+rng.uniform(-.12,.12); c=(lin('#7c1a12') if (j%4)!=1 else lin(GOLD))*g; k.add(P,I,vn,uv,SCALE,c)
        rim=P[1:8]; B=rim+V(0,.16,0); nn2=norm(rim-P[cen]); emi=1.6 if j%4==1 else 0.; q=np.arange(6); ev=emi*np.tile(np.array([0,.25,.8,1,.8,.25,0.]),2); [k.add(np.vstack([rim,B]),f,np.vstack([nn2,nn2]),np.zeros((14,2)),PLAIN,lin('#ff9a3a') if emi else lin('#54150e'),ev) for f in(np.concatenate([np.stack([q,q+1,q+8],1),np.stack([q,q+8,q+7],1)]),np.concatenate([np.stack([q+1,q,q+8],1),np.stack([q+8,q,q+7],1)]))]
for i in range(50):                                     # ribs
    t=i/50; tl=np.linspace(0,1,8); q=[R.sample(roofD(a),roofY(a)-.55+.3*(1-a),t)[0] for a in tl]; nn=R.sample(0,0,t)[1]; side=np.cross(nn,(0,1,0))
    for a,b,u in zip(q[:-1],q[1:],tl): k.beam(a,b,.30,.95-.35*u,SCALE,GOLD if i%2 else '#6b5a3a')
# ---- flood banks
banks=[]; nb=28
for i in range(nb):
    t=(i+.5)/nb; p,nn=R.sample(dI-1.0,roofY(1)-.1,t); tgt=V(p[0]*.12,0,p[2]*.1); z=norm(tgt-p); x=norm(np.cross((0,1,0),z)); y=np.cross(z,x); M=np.stack([x,y,z],1); W,H=4.6,1.75
    k.box(p-z*.22,(W+.25,H+.25,.3),PAN,'#1b1d21',R=M); k.beam(p-z*.3+y*.6,R.sample(dI+.6,roofY(1)+1.9,t)[0],.12,.12,PAN,STEEL)
    for a in range(9):
        for b in range(3): c=p+x*((a+.5)/9-.5)*W+y*((b+.5)/3-.5)*H-z*.05; g=np.linspace(0,2*np.pi,8)[:-1]; P=np.vstack([c,c+np.outer(np.cos(g),x)*.21+np.outer(np.sin(g),y)*.21]); k.add(P,[[0,1+q,1+(q+1)%7] for q in range(7)],z,np.zeros((8,2)),PLAIN,'#fff4e4',62.)
    banks.append([*[round(float(v),2) for v in p],*[round(float(v),3) for v in z]])
# ---- scoreboards hung behind the goals
scr=[]
for sx in(-1,1):
    c=V(sx*(46+8.2),y3-3.6,0); W,H=24.,9.; f=V(-sx,-.16,0); f=norm(f); x=norm(np.cross((0,1,0),f)); y=np.cross(f,x); M=np.stack([x,y,f],1); q=lambda a,b,e: c+x*a+y*b+f*e
    k.box(q(0,0,-.6),(W+.9,H+.9,1.),PAN,'#121317',R=M,sub=4)
    for a in(-1,1): k.box(q(a*(W/2+.28),0,.0),(.36,H+1.0,.5),SCALE,GOLD,R=M,sub=3); k.box(q(0,a*(H/2+.28),0),(W+1,.36,.5),SCALE,GOLD,R=M,sub=3); k.beam(q(a*W*.38,H/2,-.6),q(a*W*.38,H/2+5.5,-.8),.5,.5,PAN,STEEL); k.beam(q(a*W*.38+1.2,H/2,-.6),q(a*W*.38-1.2,H/2+5.5,-.8),.18,.18,PAN,STEEL)
    for a in range(-5,6):                                # crown of fins on the board
        h=1.0+1.5*math.exp(-(a/2.6)**2); k.box(q(a*2.1,H/2+.5+h/2,-.15),(.22,h,.6),SCALE,GOLD,R=M); 
    scr.append({'c':[round(float(v),3) for v in q(0,0,-.05)],'x':x.round(4).tolist(),'y':y.round(4).tolist(),'w':W,'h':H})
# ---- tunnel + dugouts on the far side (z=-32)
def glow(p,s,c,e,M=None): k.box(p,s,PLAIN,c,e,R=M)
for sx in(-1,1): k.box((sx*2.75,1.6,-31.4),(.3,3.2,5.4),PAN,'#1c1a1b',sub=2); k.box((sx*2.75,1.6,-28.62),(.36,3.2,.12),SCALE,GOLD,sub=2); k.box((sx*2.4,1.5,-33),(.1,3,6),PLA,'#5a1410',.05,sub=2)
[k.quad(*[(sx*x,y,z) for x,y,z in(((3.4,3.1,-28.3+j*.0),(0,4.15,-28.5),(0,4.15,-34.4),(3.4,3.1,-34.4)) if sx>0 else ((0,4.15,-28.5),(3.4,3.1,-28.3),(3.4,3.1,-34.4),(0,4.15,-34.4)))],PAN,'#241414',0,1.5) for sx in(-1,1) for j in(0,)]; [k.beam((sx*3.45,3.08,-28.4),(0,4.2,-28.5),.16,.22,SCALE,GOLD) for sx in(-1,1)]; [k.beam((sx*3.4,3.1,-28.3),(sx*3.4,3.1,-34.4),.14,.18,SCALE,GOLD) for sx in(-1,1)]; [k.beam((sx*3.36,3.02,-28.32),(0,4.12,-28.42),.05,.05,PLAIN,'#ffb648',7.) for sx in(-1,1)]; k.quad((-3.4,3.1,-28.6),(3.4,3.1,-28.6),(0,4.1,-28.6),(0,4.1,-28.6),PAN,DARK); k.quad((-2.4,0,-35.6),(2.4,0,-35.6),(2.4,3.1,-35.6),(-2.4,3.1,-35.6),PLA,'#ffd9a0',1.6); glow((0,3.05,-30.4),(4.2,.05,.12),'#ffe6c0',8.); glow((0,3.05,-33),(4.2,.05,.12),'#ffe6c0',8.); k.quad((2.4,.0,-28.4),(-2.4,.0,-28.4),(-2.4,.0,-35.6),(2.4,.0,-35.6),FAB,RED,0,1.5)
for i in range(7): x=-2.25+i*.75; k.beam((x,3.05,-28.6),(x,3.05,-34.5),.08,.12,PLAIN,GOLD)
for sx in(-1,1):
    cx=sx*12.; a=np.linspace(0,1,7); prof=[(-29.3-1.5*math.sin(u*1.5),.1+2.15*u**.75) for u in a]; prof=[(-31.0,.0),(-31.25,.9),(-31.05,1.6),(-30.5,2.15),(-29.7,2.42),(-29.0,2.45)]
    G=np.stack([[(x,y,z) for x in np.linspace(cx-4.2,cx+4.2,8)] for z,y in prof]); k.grid(G,GLASS,'#26343c',0,smooth=True); k.grid(G+V(0,.05,-.05),PAN,'#7f1410',0,smooth=True,flip=True); k.box((cx,2.47,-28.98),(8.6,.12,.1),SCALE,GOLD); k.box((cx,.09,-30.0),(8.6,.18,2.2),RUB,'#33383f',sub=1.5)
    for e in(-1,1): k.box((cx+e*4.25,1.2,-30.2),(.08,2.3,1.8),GLASS,'#2c3a42')
    for i in range(9): x=cx-3.6+i*.9; k.box((x,.62,-30.35),(.62,.14,.6),PLAIN,RED); k.box((x,1.1,-30.62),(.62,.85,.12),PLAIN,'#a3211a',R=np.eye(3)); k.seats.append(np.array([[x,.28,-30.3,0,0,0,4,0]],float))
# ---- technical props: camera platforms, cases, corner flags are in the client
for x,z in((-20,-29.8),(20,-29.8),(24,30),(-24,30)):
    k.box((x,.45,z),(2.2,.9,1.6),PAN,DARK); k.box((x,.93,z),(2.3,.06,1.7),PLAIN,GOLD); k.cyl((x,.95,z),(x,1.9,z),.06,.05,8,PLAIN,STEEL); k.box((x,2.05,z-.0),(.34,.36,.9),PLAIN,DARK,R=rot_y(0 if z<0 else math.pi)); k.cyl((x,2.05,z+(.45 if z<0 else -.45)),(x,2.05,z+(.75 if z<0 else -.75)),.12,.14,12,PLAIN,'#0a0a0c',caps=True)
for i in range(26):
    x=rng.uniform(-38,38); 
    if abs(x)<18: continue
    k.box((x,.28,-30.4+rng.uniform(-.3,.6)),(1.1,.56,.6),PAN,DARK if i%2 else '#2a3036',R=rot_y(rng.uniform(-.2,.2)))
# photographers behind the goals (zone 5) and stewards along the wall (zone 6)
for sx in(-1,1):
    zz=np.concatenate([np.linspace(-13,-5,7),np.linspace(5,13,7)])+rng.uniform(-.3,.3,14); q=np.zeros((14,8)); q[:,0]=sx*39.3; q[:,2]=zz; q[:,6]=5; k.seats.append(q)
q=np.zeros((22,8)); t=(np.arange(22)+.5)/22; p,_=R.sample(-1.3,0,t); q[:,:3]=p; q[:,6]=6; k.seats.append(q[np.abs(p[:,0])>3.2])
# ---- tifos on the far upper tier
tif=[]
for cx in(-21,21):
    a=V(cx,Y2+3*.53+.95,-(32+D2+.4+3*.8)); b=V(cx,Y2+21*.53+.95,-(32+D2+.4+21*.8)); y=norm(b-a); tif.append({'c':((a+b)/2+V(0,.35,.2)).round(3).tolist(),'x':[1,0,0],'y':y.round(4).tolist(),'w':float(np.linalg.norm(b-a)*2),'h':float(np.linalg.norm(b-a)),'k':.62})
# ---- light bake
L=[]
for b in banks: L.append(dict(pos=[b[i]+b[3+i]*.4 for i in range(3)],dir=b[3:],size=(4.6,1.75),power=9000,color=(1,.96,.9),spread=80))
for i in range(28):
    t=(i+.5)/28; p,nn=R.sample(dI+1.5,roofY(1)-1.2,t); q,_=R.sample(24,20,t); L.append(dict(pos=p,dir=(q-p),size=(3,1.2),power=2600,color=(1,.9,.78),spread=150))
for i in range(24):
    t=(i+.5)/24; p,nn=R.sample(d3+1.5,y3+1.4,t); q,_=R.sample(dI+8,roofY(.75),t); L.append(dict(pos=p,dir=(q-p),size=(6,.8),power=1500,color=(1,.62,.36),spread=110)); p,nn=R.sample(dI+2.2,roofY(1)-1.6,t); q,_=R.sample(dI+22,roofY(.35),t); L.append(dict(pos=p,dir=(q-p),size=(5,.6),power=1300,color=(1,.72,.45),spread=150))
B=bake(k,SPP,L,sky=(.004,.006,.012)); P,N,*_=k.merged(); B=smooth_bake(P,N,B,1.6 if SPP<100 else 1.1)
low=(P[:,1]>2)&(P[:,1]<9)&(N[:,1]>.6); med=np.median(B[low].mean(1)); print('median stand light',med); B=B*(.27/med)
seats=np.concatenate(k.seats); seats[:,3:6]=seat_light(k,B,seats); k.seats=[seats]
k.meta={'banks':banks,'screens':scr,'roofY':float(roofY(1)),'tifos':tif,'menu':{'r':[33,21],'y':9,'look':9.5,'sp':.045}}; save(k,f'{out}/dragon.dsw',B,4.)
