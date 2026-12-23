"""Supporters' tifo: a coiled dragon woodcut, drawn from curves."""
import math, sys, numpy as np
from PIL import Image, ImageDraw
out=sys.argv[1]; S=2; W,H=1024*S,512*S; im=Image.new('RGBA',(W,H),(150,18,14,255)); d=ImageDraw.Draw(im); G=(255,190,70); DK=(48,6,6); CR=(255,236,200)
cx,cy=W*.5,H*.5
for i in range(48):
    a0=i*math.pi/24; d.polygon([(cx,cy),(cx+math.cos(a0)*W,cy+math.sin(a0)*W),(cx+math.cos(a0+math.pi/48)*W,cy+math.sin(a0+math.pi/48)*W)],fill=(176,30,20))
d.ellipse([cx-H*.40,cy-H*.40,cx+H*.40,cy+H*.40],fill=G); d.ellipse([cx-H*.375,cy-H*.375,cx+H*.375,cy+H*.375],fill=(200,44,24))
def path(t):          # tail far left, wraps round the sun, head right
    x=W*(.04+.80*t); y=cy+math.sin(t*math.pi*3.1+.5)*H*(.30-.06*t); return np.array([x,y])
n=420; P=np.array([path(i/n) for i in range(n+1)]); T=np.gradient(P,axis=0); T/=np.linalg.norm(T,axis=1)[:,None]; N=np.stack([-T[:,1],T[:,0]],1); wd=lambda t: H*(.012+.072*math.sin(min(1,t*1.25)*math.pi*.5)**1.2)*(1-.25*max(0,t-.8)/.2)
w=np.array([wd(i/n) for i in range(n+1)])
def ribbon(k0,k1,c): d.polygon([tuple(p) for p in P+N*(w*k0)[:,None]]+[tuple(p) for p in (P+N*(w*k1)[:,None])[::-1]],fill=c)
for i in range(12,n-10,7): p=P[i]-N[i]*w[i]*.9; h=w[i]*(.85+.3*math.sin(i)); q=p-N[i]*h-T[i]*h*.9; r=P[min(n,i+9)]-N[min(n,i+9)]*w[i]*.9; d.polygon([tuple(p),tuple(q),tuple(r)],fill=CR,outline=DK)
ribbon(-1.16,1.16,DK); ribbon(-1,1,(28,120,84)); ribbon(.35,1.,CR)
s=0; i=4
while i<n-4:
    for k in range(4): 
        u=-.86+.31*k+(.15 if s%2 else 0); c=P[i]+N[i]*w[i]*u; r=w[i]*.24; a=math.degrees(math.atan2(T[i][1],T[i][0])); d.pieslice([c[0]-r,c[1]-r,c[0]+r,c[1]+r],a+90,a+270,fill=(18,84,60) if (s+k)%2 else (52,160,110),outline=DK,width=S)
    q0=P[i]+N[i]*w[i]*.35; q1=P[i]+N[i]*w[i]; d.line([tuple(q0),tuple(q1)],fill=(190,90,40),width=2*S); s+=1; i+=max(3,int(w[i]*.30/ (W*.8/n)))
for t0 in(.3,.72):   # legs with claws
    i=int(t0*n); b=P[i]+N[i]*w[i]*.6; k=b+N[i]*w[i]*1.1+T[i]*w[i]*.8; f=k+N[i]*w[i]*.5-T[i]*w[i]*1.1; d.line([tuple(b),tuple(k),tuple(f)],fill=DK,width=int(w[i]*.75),joint='curve'); d.line([tuple(b),tuple(k),tuple(f)],fill=(28,120,84),width=int(w[i]*.55),joint='curve')
    for a in(-.7,-.2,.3,.8): v=N[i]*math.cos(a)+T[i]*-math.sin(a); d.line([tuple(f),tuple(f+v*w[i]*.7)],fill=CR,width=int(w[i]*.16))
hx,hy=P[-1]+T[-1]*8*S; u=H*.17; a=-.25; R=lambda x,y:(hx+(x*math.cos(a)-y*math.sin(a))*u,hy+(x*math.sin(a)+y*math.cos(a))*u)
for i in range(9): b=2.0+i*.28; d.polygon([R(-.1+.4*math.cos(b),.5*math.sin(b)-.05),R(.0+1.35*math.cos(b+.12),1.25*math.sin(b+.12)),R(-.1+.4*math.cos(b+.3),.5*math.sin(b+.3)-.05)],fill=(255,150,40) if i%2 else G,outline=DK)
d.polygon([R(-.55,-.42),R(.1,-.62),R(.45,-.38),R(1.15,-.36),R(1.38,-.18),R(1.3,.04),R(.62,.10),R(.55,.2),R(1.12,.34),R(1.05,.5),R(.3,.52),R(-.5,.42)],fill=(28,120,84),outline=DK)
d.polygon([R(.62,.10),R(.55,.2),R(1.12,.34),R(1.2,.16),R(1.3,.04)],fill=(120,10,16)); 
for i in range(5): d.polygon([R(.68+i*.13,.08),R(.76+i*.13,.075),R(.72+i*.13,.2)],fill=CR); d.polygon([R(.66+i*.1,.235+i*.022),R(.74+i*.1,.25+i*.022),R(.70+i*.1,.13+i*.02)],fill=CR)
for y0,l in((-.55,1.),(-.48,.75)): d.line([R(-.05,y0),R(-.5,y0-.35*l),R(-1.0,y0-.38*l),R(-1.3,y0-.62*l)],fill=DK,width=int(u*.13),joint='curve'); d.line([R(-.05,y0),R(-.5,y0-.35*l),R(-1.0,y0-.38*l),R(-1.3,y0-.62*l)],fill=CR,width=int(u*.08),joint='curve')
d.ellipse([*R(.18,-.36),*(np.array(R(.18,-.36))+u*.26)],fill=(255,240,120),outline=DK,width=2*S); e=R(.30,-.22); d.ellipse([e[0]-u*.06,e[1]-u*.07,e[0]+u*.06,e[1]+u*.07],fill=DK); d.line([R(.05,-.46),R(.5,-.26)],fill=DK,width=int(u*.09))
for k in(-1,1): q=[R(1.2+.1*t,-.2+k*.1*t+.25*math.sin(t*3)*k-.1*t) for t in np.linspace(0,3,14)]; d.line(q,fill=DK,width=int(u*.07),joint='curve'); d.line(q,fill=G,width=int(u*.035),joint='curve')
d.rectangle([0,0,W-1,H-1],outline=G,width=18*S); d.rectangle([26*S,26*S,W-26*S,H-26*S],outline=G,width=4*S)
im=im.resize((1024,512),Image.LANCZOS); im.save(f'{out}/tifo.webp',quality=86,method=6); im.convert('RGB').save('/tmp/tifo.png')
