"""Neon Harbor: rainy waterfront ground. Low quay side opens to the bay; steel stands, containers, cranes, night-market stalls, junks."""
import sys, os; sys.path.insert(0,os.path.dirname(__file__))
from oriental import *
import bpy                                  # noqa
out=sys.argv[1]; SPP=int(sys.argv[2]) if len(sys.argv)>2 else 32; rng=np.random.default_rng(21); k=K(); R=Ring(45.4,31,3,step=3.2,cseg=4); S=R.s[-1]; n=len(R.p)
DARK,STEEL,GR,PK,CY,OR,VI='#15181d','#5b6570','#3a424b','#ff1e6e','#28e1ff','#ff8a2a','#a050ff'; signs=[]; L=[]; NEON=[PK,CY,OR,VI,'#3cffa0','#ffd646']
def sign(c,f,w,i,y=(0,1,0)): f=norm(f); x=norm(np.cross(y,f)); Y=np.cross(f,x); signs.append([*[round(float(v),2) for v in(*c,*x,*Y)],round(w,2),round(w/2,2),i%16])
def tube(a,b,c,e=6.,r=.05): k.beam(a,b,r*2,r*2,PLAIN,c,e)
# ---- quay floor
for x0,x1,z0,z1 in((-110,110,-46,-27.95),(-110,110,27.95,90),(-110,-41.95,-27.95,27.95),(41.95,110,-27.95,27.95)): k.quad((x0,-.012,z1),(x1,-.012,z1),(x1,-.012,z0),(x0,-.012,z0),CON if z0<-40 else RUB,'#5d646c' if z0<-40 else (.10,.11,.125),0,3.)
k.quad((-110,-3.2,-46),(110,-3.2,-46),(110,.0,-46),(-110,.0,-46),ASH,'#6a6a68',0,4,); k.box((0,.12,-45.7),(220,.3,.6),CON,'#a08a3a',skip='b',sub=4)
for z in(-28.0,28.0): k.box((0,.02,z),(84.4,.1,.22),PLAIN,'#d8dce0',skip='b',sub=4)
for x in(-42.0,42.0): k.box((x,.02,0),(.22,.1,56),PLAIN,'#d8dce0',skip='b',sub=4)
mid=(R.p[:-1]+R.p[1:])/2; nn_=(R.n[:-1]+R.n[1:])/2
def runs(m):
    r=[];st=None
    for i in range(n-1):
        if m[i] and st is None: st=i
        if not m[i] and st is not None: r.append((st,i)); st=None
    if st is not None: r.append((st,n-1))
    return r
near=nn_[:,1]>.93; endx=np.abs(nn_[:,0])>.93; far=nn_[:,1]<-.93; tun=far&(np.abs(mid[:,0])<4.)
sweep(k,R,([(0,0),(0,1.05),(-.05,1.05),(-.05,1.2),(.45,1.2),(.45,.95)],[(PAN,'#1d2630'),(PLAIN,CY,1.6),(PAN,STEEL),(PAN,STEEL),(CON,'#777777')]),runs(~tun))
on=lambda t,rr: np.any([(lambda i:(i>=a)&(i<b))(np.searchsorted(R.s,np.asarray(t)*S,side='right')-1) for a,b in rr],0)
ais=(np.arange(30)+.5)/30
def stand(d0,y0,rows,rr,TR=.82,RI=.45,cols=('#1d2a33','#3a1f30'),fill=.95,dens=.55):
    m2=(R.s[:-1]+R.s[1:])/2
    for i in range(rows):
        d,y=d0+i*TR,y0+i*RI; sweep(k,R,([(d,y),(d+TR,y),(d+TR,y+RI)],[(COR if i%4==0 else CON,'#6d7680'),(PAN,'#4a525c')]),rr); w=(np.sin(m2*.42+i*.9)>.6); ti=np.where(w[:,None],lin(cols[1]),lin(cols[0]))[None]*rng.uniform(.85,1.1,(1,n-1,1)); sweep(k,R,([(d+.36,y+.40),(d+.64,y+.38),(d+.74,y+.80)],[(PLAIN,ti*.8),(SEAT,ti)]),rr)
        Ln=R.length(d+.5)[-1]; cnt=int(Ln/dens); t=(np.arange(cnt)+.5)/cnt; ok=on(t,rr)&(np.min(np.abs((t[:,None]-ais[None]+.5)%1-.5),1)*S>.7)&(rng.random(cnt)<fill); p,_=R.sample(d+.42,y,t[ok]); q=np.zeros((len(p),8)); q[:,:3]=p; q[:,6]=np.where(p[:,0]<-26,1,np.where(p[:,0]>26,2,0)); k.seats.append(q)
        for t in ais:
            if on(np.array([t]),rr)[0]: p,nn=R.sample(d+.6,y+RI*.25,t); M=rot_y(math.atan2(nn[0],nn[2])); k.box(p,(1.1,RI*.5,.4),PAN,'#9aa4ae',R=M,skip='bk'); p,_=R.sample(d+.4,y+RI*.5+.004,t); k.box(p,(1.1,.02,.05),PLAIN,CY,.8,R=M,skip='bk')
    return d0+rows*TR,y0+rows*RI
rn,re,rf=runs(near),runs(endx),runs(far&~tun)
stand(.45,.95,5,rf,cols=('#22303a','#3a1f30')); de,ye=stand(.45,.95,14,re); d1,y1=stand(.45,.95,14,rn)
for rr,d,y in((rf,.45+5*.82,.95+5*.45),(re,de,ye)): sweep(k,R,([(d,y),(d,y+1.05),(d+.12,y+1.05),(d+.12,-.0)],[(PAN,GR),(PLAIN,PK,3.),(COR,'#3c4854')]),rr)
# main stand: glazed lounge + upper deck + canopy
sweep(k,R,([(d1,y1),(d1+3.6,y1),(d1+3.6,y1+3.6)],[(PAVE,'#5a5f66'),(PLA,'#7fb8c8',.35)]),rn); D2,Y2=d1-1.,y1+4.6; sweep(k,R,([(d1+3.6,y1+3.6),(D2+.2,y1+3.6)],[(PAN,GR)]),rn); sweep(k,R,([(D2,y1+3.5),(D2,Y2+1),(D2+.3,Y2+1),(D2+.3,Y2)],[(PAN,DARK),(PLAIN,CY,3.),(PAN,GR)]),rn)
a,b=rn[0]; k.ribbon(R.at(D2-.06,0)[a:b+1],y1+3.75,y1+5.0); d2,y2=stand(D2+.3,Y2,16,rn,RI=.52); sweep(k,R,([(d2,y2),(d2,y2+5.5)],[(COR,'#2e3843')]),rn)
xs=[-44,44]
for sx in(-1,1):                                         # side walls of the stands
    for i in range(30): z=31+.45+i*.82; yy=.95+min(i,13)*.45+.8 if i<14 else Y2+(i-14-.0)*.52+1.2-1.0; k.box((sx*43.2,yy/2,z),(.35,max(.5,yy),.84),COR,'#33414d',skip='b')
for sx in(-1,1):
    for sz in(-1,1):
        for i in range(14): x=sx*(45.4+.45+i*.82); yy=.95+i*.45+.8; k.box((x,yy/2,sz*28.6),(.84,yy,.35),COR,'#33414d' if sz>0 else '#7a2f22',skip='b')
def truss(a,b,h,t=.12,c=STEEL,m=8,emi=0.):
    a,b=np.asarray(a,float),np.asarray(b,float); u=V(0,h,0); k.beam(a,b,t*1.5,t*1.5,PAN,c); k.beam(a+u,b+u,t*1.5,t*1.5,PAN,c)
    for i in range(m): p,q=a+(b-a)*i/m,a+(b-a)*(i+1)/m; k.beam(p,p+u,t,t,PAN,c); k.beam(p if i%2 else p+u,q+u if i%2 else q,t,t,PAN,c)
yr=y2+7.
for x in np.linspace(-42,42,13): truss((x,yr+1.6,31+d2+2),(x,yr-.6,33.5),1.3,.14,m=9); k.beam((x,0,31+d2+2),(x,yr+3,31+d2+2),.5,.5,PAN,GR); k.beam((x,yr+3.2,31+d2+2),(x,yr+1.,42),.12,.12,PAN,STEEL)
k.quad((-44,yr+1.75,31+d2+3),(44,yr+1.75,31+d2+3),(44,yr-.55,33),(-44,yr-.55,33),COR,'#3a4753',0,3.); k.quad((44,yr+1.95,31+d2+3),(-44,yr+1.95,31+d2+3),(-44,yr-.35,33),(44,yr-.35,33),COR,'#222a32',0,8.); k.box((0,yr-.2,32.9),(88.4,1.3,.3),PAN,DARK,sub=4); 
for y,c in((yr-.75,PK),(yr+.38,CY)): tube((-44.2,y,32.72),(44.2,y,32.72),c,7.,.05)
for x in np.linspace(-40,40,14): k.box((x,yr-.35,34.5),(2.6,.12,.5),PLAIN,'#eaf4ff',14.); L.append(dict(pos=(x,yr-.6,34.6),dir=(0,-1,.25),size=(2.6,.6),power=420,color=(.86,.94,1),spread=150))
# ---- end stands: container stacks, truss gantry with big screens
CC=['#b8321f','#1f5d86','#d08a1c','#2f7a55','#8b949c','#6d2a6a','#c9c4b8']
def cont(c,yaw,col,L_=12.): c=np.asarray(c,float); M=rot_y(yaw); k.box(c,(L_,2.55,2.44),COR,col,R=M); [k.box(c+M@V(sx*L_/2,0,sz*1.2),(.16,2.6,.16),PAN,col,R=M) for sx in(-1,1) for sz in(-1,1)]; [k.box(c+M@V(L_/2+.03,0,s*.6),(.05,2.3,.06),PAN,STEEL,R=M) for s in(-.8,-.3,.3,.8)]
scr=[]
for sx in(-1,1):
    for r in range(3):
        for lv in range(5-r):
            for zc in(-24+(r%2)*3,-11.5,1,13.5,26): 
                if rng.random()<.90: cont((sx*(62.5+r*3.0),1.3+lv*2.62,zc+rng.uniform(-.15,.15)),math.pi/2,CC[int(rng.integers(7))])
    X=sx*59.2; 
    for z in(-15,15): [k.beam((X+dx,0,z+dz),(X+dx,21.5,z+dz),.18,.18,PAN,STEEL) for dx in(-.7,.7) for dz in(-.7,.7)]; [k.beam((X-.7,y,z+s*.7),(X+.7,y+1.3,z+s*.7),.09,.09,PAN,STEEL) for y in np.arange(.4,20,1.4) for s in(-1,1)]; [k.beam((X-sx*.7,y,z-.7),(X-sx*.7,y+1.3,z+.7),.09,.09,PAN,STEEL) for y in np.arange(.4,20,1.4)]
    for y in(20.4,9.6): truss((X-sx*.6,y,-15.5),(X-sx*.6,y,15.5),1.1,.13,m=20)
    c=V(X-sx*1.4,15.4,0); f=norm(V(-sx,-.10,0)); x=norm(np.cross((0,1,0),f)); y=np.cross(f,x); M=np.stack([x,y,f],1); W,H=23.,8.625; q2=lambda a,b,e: c+x*a+y*b+f*e; k.box(q2(0,0,-.3),(W+.5,H+.5,.5),PAN,DARK,R=M,sub=4); scr.append({'c':[round(float(v),3) for v in q2(0,0,0)],'x':x.round(4).tolist(),'y':y.round(4).tolist(),'w':W,'h':H})
    e=[q2(-W/2-.35,-H/2-.35,.05),q2(W/2+.35,-H/2-.35,.05),q2(W/2+.35,H/2+.35,.05),q2(-W/2-.35,H/2+.35,.05)]; [tube(e[i],e[(i+1)%4],PK if sx>0 else CY,7.,.06) for i in range(4)]
    sign((X-sx*1.2,14.,21.5),(-sx,0,-.35),9.,8 if sx>0 else 4); sign((X-sx*1.2,14.,-21.5),(-sx,0,.35),9.,1 if sx>0 else 12)
# ---- flood towers
banks=[]
for sx in(-1,1):
    for sz in(-1,1):
        b=V(sx*52.5,0,sz*(34.5 if sz<0 else 30.5)); H=33. if sz<0 else 36.; h=lambda y: 1.7-1.0*y/H; ys=np.linspace(0,H,15)
        for y0,y1_ in zip(ys[:-1],ys[1:]):
            for i in range(4):
                a0,a1=math.pi/4+i*math.pi/2,math.pi/4+(i+1)*math.pi/2; P=lambda a,y: b+V(math.cos(a)*h(y),y,math.sin(a)*h(y)); k.beam(P(a0,y0),P(a0,y1_),.16,.16,PAN,STEEL); k.beam(P(a0,y0),P(a1,y1_),.08,.08,PAN,STEEL); k.beam(P(a0,y1_),P(a1,y1_),.08,.08,PAN,STEEL)
        z=norm(V(sx*8,0,sz*4)-V(b[0],H,b[2])); x=norm(np.cross((0,1,0),z)); y=np.cross(z,x); M=np.stack([x,y,z],1); c=b+V(0,H+1.6,0); W_,H_=7.2,4.2; k.box(c-z*.3,(W_+.3,H_+.3,.3),PAN,'#20252b',R=M)
        for a in range(9):
            for bb in range(5): cc=c+x*((a+.5)/9-.5)*W_+y*((bb+.5)/5-.5)*H_-z*.08; g=np.linspace(0,2*np.pi,8)[:-1]; P=np.vstack([cc,cc+np.outer(np.cos(g),x)*.32+np.outer(np.sin(g),y)*.32]); k.add(P,[[0,1+q,1+(q+1)%7] for q in range(7)],z,np.zeros((8,2)),PLAIN,'#eef5ff',70.)
        banks.append([*[round(float(v),2) for v in c],*[round(float(v),3) for v in z]]); L.append(dict(pos=c+z*.5,dir=z,size=(7,4),power=52000,color=(.90,.95,1),spread=75))
        k.box(b+V(0,H+4.2,0),(.25,.25,.25),PLAIN,'#ff2010',20.)
# ---- quay: night market stalls, string lights, bollards, tunnel
st=[]
for i,x in enumerate(np.concatenate([np.linspace(-66,-10,12),np.linspace(10,66,12)])):
    c=NEON[i%6]; z=-41.4; w=4.2; k.box((x,.55,z+.9),(w,1.1,.7),WOOD,'#5a3a26'); k.box((x,1.12,z+.9),(w+.1,.06,.9),PLAIN,'#c9ccd0'); k.quad((x-w/2,0,z-1.1),(x+w/2,0,z-1.1),(x+w/2,2.7,z-1.1),(x-w/2,2.7,z-1.1),PLA,'#ffd9a0',.9,1.); [k.box((x+s*w/2,1.4,z-.1),(.1,2.8,2.1),PAN,GR) for s in(-1,1)]
    k.quad((x-w/2-.2,2.35,z+2.),(x+w/2+.2,2.35,z+2.),(x+w/2+.2,3.0,z-1.2),(x-w/2-.2,3.0,z-1.2),FAB,c,.10,1.); k.quad((x-w/2-.2,2.33,z+2.),(x-w/2-.2,2.98,z-1.2),(x+w/2+.2,2.98,z-1.2),(x+w/2+.2,2.33,z+2.),FAB,c,.3); tube((x-w/2,2.25,z+2.02),(x+w/2,2.25,z+2.02),c,7.,.035); [lantern(k,(x+a,1.95,z+1.7),.17) for a in(-1.5,0,1.5)]; sign((x,3.75,z-.2),(0,0,1),3.4,i); L.append(dict(pos=(x,2.2,z+.6),dir=(0,-.6,1),size=(3.6,.5),power=70,color=tuple(.35+.65*lin(c)),spread=160))
    m=3; q=np.zeros((m,8)); q[:,0]=x+rng.uniform(-2,2,m); q[:,2]=z+rng.uniform(2.1,3.9,m); q[:,6]=3; k.seats.append(q)
xs=np.linspace(-70,70,15)
for a,b_ in zip(xs[:-1],xs[1:]):
    k.cyl((a,0,-37.6),(a,4.6,-37.6),.06,.05,6,PAN,STEEL); m=9
    for j in range(m): t=j/m; p=V(a+(b_-a)*t,4.5-1.1*4*t*(1-t)*.55,-37.6); t2=(j+1)/m; q=V(a+(b_-a)*t2,4.5-1.1*4*t2*(1-t2)*.55,-37.6); k.beam(p,q,.02,.02,PLAIN,DARK); k.box(p-V(0,.09,0),(.11,.14,.11),PLAIN,'#ffcf80',16.)
for x in np.linspace(-72,72,19): k.cyl((x,0,-45.),(x,.6,-45.),.22,.18,10,PLAIN,'#c9a21e'); k.cyl((x,.6,-45.),(x,.72,-45.),.3,.3,10,PLAIN,'#2a2a2a',caps=True)
k.box((0,1.05,-45.6),(150,.06,.06),PAN,STEEL,sub=4); [k.box((x,.55,-45.6),(.06,1.1,.06),PAN,STEEL) for x in np.linspace(-75,75,61)]
for sx in(-1,1): k.box((sx*3.6,1.7,-32.5),(.5,3.4,4.),PAN,GR,sub=2); tube((sx*3.3,.1,-30.4),(sx*3.3,3.3,-30.4),CY,8.)
k.box((0,3.6,-32.5),(7.7,.5,4.),PAN,DARK,sub=2); tube((-3.3,3.3,-30.4),(3.3,3.3,-30.4),CY,8.); sign((0,4.9,-30.6),(0,0,1),4.4,8)
for sx in(-1,1):
    prof=[(-30.9,.0),(-31.1,.9),(-30.95,1.6),(-30.4,2.15),(-29.7,2.4),(-29.0,2.42)]; cx=sx*12.; G=np.stack([[(x,y,z) for x in np.linspace(cx-4.2,cx+4.2,8)] for z,y in prof]); k.grid(G,GLASS,'#24323c',0,smooth=True); k.grid(G+V(0,.05,-.05),PAN,'#27323c',0,smooth=True,flip=True); tube((cx-4.2,2.44,-28.96),(cx+4.2,2.44,-28.96),PK if sx<0 else CY,5.,.03)
    for i in range(9): x=cx-3.6+i*.9; k.box((x,.62,-30.25),(.62,.14,.6),PLAIN,'#1a5566'); k.box((x,1.1,-30.52),(.62,.85,.12),PLAIN,'#1f6678'); k.seats.append(np.array([[x,.28,-30.2,0,0,0,4,0]],float))
# ---- junks with lit battened sails
def junk(p,yaw,s,col):
    q,M=tf(p,yaw); st=9; hull=[]
    for j,(yy,wz,ex) in enumerate([(-1.2,.35,.80),(-.2,.75,.92),(.9,.95,1.0),(1.5,1.0,1.04)]):
        row=[]
        for i in range(2*st+1): t=i/st-1; side=1 if True else 0; w=(1-abs(t)**2.6)*1.9*wz+.05; row.append(q(t*7.5*ex*s,(yy+1.1*max(0,abs(t)-.55)**1.4*3.2*(j/3))*s,w*s))
        hull.append(row)
    G=np.array(hull); k.grid(G,WOOD,'#6b3a24',0,smooth=True); G2=G.copy(); 
    for j in range(4):
        for i in range(2*st+1): l=M.T@(G[j,i]-np.asarray(p,float)); l[2]*=-1; G2[j,i]=np.asarray(p,float)+M@l
    k.grid(G2[:,::-1],WOOD,'#6b3a24',0,smooth=True); D=np.stack([G2[3],G[3]])-V(0,.25*s,0); k.grid(D[::-1],WOOD,'#8a5a3a',0)
    k.box(q(-4.6*s,2.5*s,0),(3.6*s,2.*s,2.6*s),WOOD,'#7a2a1a',R=M); [k.box(q((-5.6+i)*s,2.6*s,1.33*s),(.6*s,.8*s,.05),PLAIN,'#ffc271',3.,R=M) for i in range(3)]; hiproof(k,q(-4.6*s,3.5*s,0),yaw,2.4*s,1.8*s,1.*s,'#2c3c40',lift=.35,nu=6,nv=4)
    for mx,mh,mw in((-1.,11.,5.2),(3.6,8.5,3.8)):
        k.cyl(q(mx*s,1*s,0),q(mx*s,(mh+2)*s,0),.14*s,.08*s,7,WOOD,'#4a2c1c'); nb=7; rows=[]
        for j in range(nb+1): t=j/nb; w0=mw*(1-.22*t-.30*t**4+.10*math.sin(t*math.pi)); rows.append([q((mx-.24*w0+w0*u+.5*t)*s,(2.2+(mh-2.4)*t+u*(.25+1.9*t**1.6))*s,(.55*math.sin(u*math.pi)+.12)*s) for u in np.linspace(0,1,9)])
        S_=np.array(rows); ct=lin(col)[None,None]*np.array([.55+.35*((j*7)%3)/2+.10*rng.random() for j in range(nb)])[:,None,None]*np.linspace(.75,1.05,8)[None,:,None]; k.grid(S_,FAB,ct,.10); k.grid(S_[:,::-1],FAB,ct[:,::-1],.10); [k.box(S_[j][i]+V(0,0,.03),(.05*s,(mh-2.4)/nb*s,.03),FAB,'#2a120c') for i in(0,) for j in range(0)]; [k.beam(S_[j][i],S_[j][i+1],.13*s,.13*s,WOOD,'#2c1a10') for j in range(nb+1) for i in range(0,8)]; k.beam(S_[-1][0],q(mx*s,(mh+2)*s,0),.04,.04,PLAIN,DARK)
    [lantern(k,q(a*s,2.6*s,1.6*s),.26*s) for a in(-2.5,0.5,2.5,5.)]
junk((-31,-2.6,-62),.12,1.25,'#c8391c'); junk((24,-2.6,-70),-.2,1.5,'#d9952a'); junk((58,-2.6,-58),.35,1.1,'#b02a3a'); junk((-78,-2.6,-84),.3,1.6,'#c8391c'); junk((2,-2.6,-108),.05,1.6,'#c24a22')
# ---- gantry cranes left and right on the quay
def crane(x,z,yaw,c):
    q,M=tf((x,0,z),yaw); B=lambda a,b,w=.9: k.beam(q(*a),q(*b),w,w,PAN,c,sub=6)
    for sx in(-1,1):
        for sz in(-1,1): B((sx*8,0,sz*7),(sx*8,32,sz*6),1.1)
        B((sx*8,12,-7),(sx*8,12,7)); B((sx*8,32,-6),(sx*8,32,6)); B((sx*8,0,-7),(sx*8,12,7),.5); B((sx*8,32,0),(0,50,-2),.7)
    for sz in(-1,1): B((-8,32,sz*6),(8,32,sz*6)); 
    for s in(-1,1): B((s*2,33,18),(s*2,33,-46),1.); [B((s*2,33,18-i*4),(s*2,35.2,16-i*4),.3) for i in range(16)]; B((s*2,35.2,18),(s*2,35.2,-46),.4)
    B((0,50,-2),(0,35,-44),.35); B((0,50,-2),(0,35,16),.35); k.box(q(0,30.6,-20),(4,2.6,3.4),PAN,'#d8dcd8',R=M); k.box(q(0,30.9,-21.72),(3.4,1.4,.05),PLAIN,'#bfe8ff',3.,R=M); 
    for y,zz in((50.6,-2),(35.9,-46)): k.box(q(0,y,zz),(.6,.6,.6),PLAIN,'#ff2010',22.,R=M)
    for i in range(8): k.box(q(0,32.2,14-i*7.5),(.7,.2,.5),PLAIN,'#ffe2b0',14.,R=M)
crane(88,-52,.0,'#c2571a'); crane(-92,-54,.0,'#1f5d86')
# ---- near city blocks behind the ends and the main stand, with signs
for i in range(40):
    if i<12: x,z=(-1)**i*rng.uniform(84,150),rng.uniform(-30,30)
    else: x,z=rng.uniform(-150,150),rng.uniform(78,135)
    w,d,h=rng.uniform(12,22),rng.uniform(12,20),rng.uniform(16,52)*(1 if i<12 else 1.25); col=['#4a4f58','#5a4a44','#3c4854','#6a6258','#443c4c'][i%5]; em=rng.uniform(.15,.42)
    k.box((x,h/2,z),(w,h,d),WIN,col,em,skip='tb',sub=0); k.box((x,h+.4,z),(w+.6,.8,d+.6),CON,col); [k.box((x+rng.uniform(-.35,.35)*w,h+1.6,z+rng.uniform(-.35,.35)*d),(rng.uniform(1.5,3.5),2.,rng.uniform(1.5,3.)),PAN,'#6a7078') for _ in range(4)]; k.cyl((x,h,z),(x,h+rng.uniform(4,10),z),.09,.05,5,PAN,STEEL)
    for yy in np.arange(6,h-3,6.8): k.box((x,yy,z),(w+.35,.3,d+.35),CON,col,skip='tb')
    f=V(-np.sign(x),0,0) if i<12 else V(0,0,-1); c=V(x,0,z)+f*((w if i<12 else d)/2+.5); ne=NEON[i%6]; sd=V(0,0,1) if i<12 else V(1,0,0); hw=(d if i<12 else w)/2
    sign(c+V(0,h*rng.uniform(.5,.82),0),f,rng.uniform(7,11),i*5+3); 
    if i%2: [tube(c+sd*s*hw+V(0,2,0),c+sd*s*hw+V(0,h,0),ne,5.,.12) for s in(-1,1)]; tube(c-sd*hw+V(0,h+.9,0),c+sd*hw+V(0,h+.9,0),ne,5.,.12)
q=np.zeros((14,8)); q[:,0]=np.repeat([39.4,-39.4],7); q[:,2]=np.tile([-12,-9.5,-7,-5,6,9,12],2); q[:,6]=5; k.seats.append(q); q=np.zeros((14,8)); q[:,0]=np.linspace(-38,38,14); q[:,2]=np.where(np.arange(14)%2,-29.9,29.9); q[:,6]=6; k.seats.append(q[np.abs(q[:,0])>5])
for x,z in((-20,-29.8),(20,-29.8),(24,29.9),(-24,29.9)): k.box((x,.45,z),(2.2,.9,1.4),PAN,DARK); k.cyl((x,.9,z),(x,1.9,z),.06,.05,8,PLAIN,STEEL); k.box((x,2.05,z),(.34,.36,.9),PLAIN,DARK)
# ---- bake
def sky(w):
    nt=w.node_tree; e=nt.nodes.new('ShaderNodeTexEnvironment'); im=bpy.data.images.load('/tmp/harbor.hdr'); im.colorspace_settings.name='Non-Color'; e.image=im; nt.links.new(e.outputs[0],nt.nodes['Background'].inputs[0]); nt.nodes['Background'].inputs[1].default_value=2.2
for sx in(-1,1): L.append(dict(pos=(sx*56.5,15,0),dir=(-sx,-.35,0),size=(20,7),power=2600,color=tuple(lin('#ff5a96') if sx>0 else lin('#5ae0ff')),spread=150))
B=bake(k,SPP,L,sky=sky); P,N,*_=k.merged(); B=smooth_bake(P,N,B,.8); m=(P[:,1]>1)&(P[:,1]<7)&(N[:,1]>.6)&(np.abs(P[:,0])>45)&(np.abs(P[:,0])<56); med=np.median(B[m].mean(1)); print('median',med); B*=.25/med
seats=np.concatenate(k.seats); seats[:,3:6]=np.minimum(seat_light(k,B,seats),.30); k.seats=[seats]
k.meta={'screens':scr,'banks':banks,'signs':signs,'water':{'y':-2.6,'z':-46.},'sky':{'file':'sky_harbor.webp','range':6.},'menu':{'r':[35,22],'y':9,'look':8,'sp':.04}}; save(k,f'{out}/harbor.dsw',B,4.)
