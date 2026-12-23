"""East-Asian timber architecture parts used by the temple (and signage gates elsewhere)."""
from kit import *
def tf(c,yaw): M=rot_y(yaw); c=np.asarray(c,float); return lambda x,y,z: c+M@V(x,y,z), M
def hiproof(k,c,yaw,a,b,h,tint='#3d5a58',ridge=None,lift=.9,trim='#b98a3c',nu=14,nv=7,under='#6a2016',thick=.22,glow=0.):
    """concave tiled hip roof: eave half sizes a (x) >= b (z), ridge height h, upturned corners. c = eave centre."""
    q,M=tf(c,yaw); r=max(0.,a-b*.92) if ridge is None else ridge; vs=np.linspace(0,1,nv+1); us=np.linspace(-1,1,nu+1); up=lambda u,v: lift*(abs(u)**3.2)*(1-v)**2.2; prof=lambda v: h*(.42*v+.58*v**2.1)
    def side(sx,sz):
        G=np.zeros((nv+1,nu+1,3))
        for j,v in enumerate(vs):
            for i,u in enumerate(us):
                flare=1+.05*(abs(u)**4)*(1-v)**3
                if sz: x=u*(a+(r-a)*v)*flare; z=sz*(b*(1-v))*flare; x=x if sz>0 else -x
                else: x=sx*(a+(r-a)*v)*flare; z=u*b*(1-v)*flare; z=-z if sx>0 else z
                G[j,i]=q(x,prof(v)+up(u,v),z)
        return G
    for s in((0,1),(0,-1),(1,0),(-1,0)):
        G=side(*s); L=(a if s[1] else b); sl=math.hypot(b,h) if s[1] else math.hypot(a-r,h); uv=np.zeros((nv+1,nu+1,2))
        for j,v in enumerate(vs): uv[j,:,0]=us*(L+((r-L) if s[1] else -L)*v)/TM[TILE]; uv[j,:,1]=(1-v)*sl/TM[TILE]
        k.grid(G,TILE,tint,0,uv,smooth=True); lo=G[:3]+0; lo[...,1]-=thick; k.grid(lo[::-1],WOOD,under,glow,smooth=True)
        E=np.stack([G[0]-V(0,thick,0),G[0]]); k.grid(E,PLAIN,trim,0.)
    dist=lambda A,B: k.beam(A,B,.30,.34,TILE,tint)
    if r>.05: dist(q(-r-.25,h+.12,0),q(r+.25,h+.12,0)); [k.box(q(s*(r+.1),h+.55,0),(.35,.95,.3),SCALE,trim,R=M) for s in(-1,1)]
    for sx in(-1,1):
        for sz in(-1,1):
            P=[q(sx*(a+(r-a)*v)*(1+.05*(1-v)**3),prof(v)+up(1,v)+.10,sz*b*(1-v)*(1+.05*(1-v)**3)) for v in np.linspace(0,1,6)]
            for A,B in zip(P[:-1],P[1:]): k.beam(A,B,.24,.26,TILE,tint)
            k.box(P[0]+V(0,.12,0),(.2,.42,.2),SCALE,trim,R=M)
def brackets(k,c,yaw,a,b,y,n,tint='#8e2a18'):
    q,M=tf(c,yaw)
    for i in range(n):
        for sz in(-1,1): k.box(q(-a+2*a*(i+.5)/n,y,sz*b),(.42,.36,.55),WOOD,tint if i%2 else '#1f5a52',R=M,skip='t')
def hall(k,c,yaw,L,D,colh,roofh,bays,tint,over=1.6,wall=True,glow=.9,floor=True,lift=.8):
    """open timber hall facing local +z. c = floor centre"""
    q,M=tf(c,yaw)
    if floor: k.box(q(0,-.35,0),(L+1.6,.7,D+1.6),ASH,'#a59f92',R=M,skip='b',sub=3); k.box(q(0,.03,0),(L+.9,.06,D+.9),WOOD,'#6b4630',R=M,skip='b',sub=2.5)
    for i in range(bays+1):
        x=-L/2+L*i/bays
        for z in(D/2-.35,-D/2+.35): k.cyl(q(x,.06,z),q(x,colh,z),.21,.19,10,WOOD,'#a32616',nv=3); k.cyl(q(x,.0,z),q(x,.22,z),.33,.29,10,ASH,'#b8b2a4')
    for z in(D/2-.35,-D/2+.35): k.box(q(0,colh-.18,z),(L+.6,.42,.26),WOOD,'#1f5a52',R=M,sub=2.5); k.box(q(0,colh-.62,z),(L+.2,.2,.18),WOOD,'#b98a3c',R=M,sub=3)
    brackets(k,c,yaw,L/2,D/2-.2,colh+.18,int(L/1.3))
    if wall:
        k.quad(q(-L/2,0,-D/2+.35),q(L/2,0,-D/2+.35),q(L/2,colh,-D/2+.35),q(-L/2,colh,-D/2+.35),PLA,'#c9b48e',0,1.6)
        for i in range(bays):
            x=-L/2+L*(i+.5)/bays; w=L/bays*.62; k.box(q(x,colh*.5,-D/2+.42),(w,colh*.62,.1),WOOD,'#5a2413',R=M,skip='k'); 
            for a in range(3):
                for b in range(3): k.box(q(x+(a-1)*w*.3,colh*.5+(b-1)*colh*.19,-D/2+.49),(w*.24,colh*.155,.04),PLAIN,'#ffc271',glow,R=M,skip='k')
    for i in range(bays): x=-L/2+L*(i+.5)/bays; lantern(k,q(x,colh-.95,D/2-.2),.26)
    hiproof(k,q(0,colh+.3,0),yaw,L/2+over,D/2+over,roofh,tint,lift=lift,nu=int(max(14,L/1.6)))
def lantern(k,p,r,emi=2.6):
    p=np.asarray(p,float); k.lathe(p-V(0,r*1.1,0),[(r*.45,0),(r*.92,r*.45),(r,r*1.1),(r*.92,r*1.75),(r*.45,r*2.2)],8,FAB,'#ff3b12',emi); k.cyl(p+V(0,r*1.05,0),p+V(0,r*1.4,0),r*.45,r*.3,8,PLAIN,'#c79a45'); k.cyl(p-V(0,r*1.35,0),p-V(0,r*1.05,0),r*.3,r*.45,8,PLAIN,'#c79a45'); k.box(p-V(0,r*2.,0),(.05,r*1.3,.05),FAB,'#c2281a')
def toro(k,p,s=1.):
    """stone lantern"""
    p=np.asarray(p,float); W='#b4afa2'; S=lambda y,r,h,seg=6,r2=None: k.cyl(p+V(0,y*s,0),p+V(0,(y+h)*s,0),r*s,(r if r2 is None else r2)*s,seg,ASH,W,caps=True); S(0,.42,.16); S(.16,.30,.12); S(.28,.15,.85,10,.13); S(1.13,.18,.16,6,.38); S(1.29,.38,.08)
    k.cyl(p+V(0,1.37*s,0),p+V(0,1.78*s,0),.22*s,.22*s,6,PLAIN,'#ffb457',3.2)
    for i in range(6): a=i*math.pi/3; k.box(p+V(math.sin(a)*.25*s,1.575*s,math.cos(a)*.25*s),(.07*s,.42*s,.07*s),ASH,W,R=rot_y(a))
    S(1.78,.56,.1,6,.50); S(1.88,.50,.26,6,.10); k.lathe(p+V(0,2.12*s,0),[(.06*s,0),(.13*s,.08*s),(.10*s,.2*s),(0.01,.32*s)],8,ASH,W)
def pagoda(k,c,yaw,w,storeys,tint,h0=5.2,trim='#c49a48'):
    c=np.asarray(c,float); y=0.; 
    for i in range(storeys):
        s=w*(1-.105*i); h=h0*(1-.055*i); q,M=tf(c+V(0,y,0),yaw); k.box(q(0,h*.42,0),(s*1.3,h*.84,s*1.3),PLA,'#b9a27c',R=M,skip='tb',sub=2.2)
        for sd in range(4):
            q2,M2=tf(c+V(0,y,0),yaw+sd*math.pi/2)
            for a in range(5): k.cyl(q2((a/4-.5)*s*1.32,0,s*.665),q2((a/4-.5)*s*1.32,h*.88,s*.665),.17*s/6,.16*s/6,8,WOOD,'#a32616',nv=2)
            for a in range(4): k.box(q2((a/4-.375)*s*1.32,h*.45,s*.655),(s*.2,h*.5,.08),PLAIN,'#ffb65e',1.5 if (a in(1,2)) else .7,R=M2,skip='k'); k.box(q2((a/4-.375)*s*1.32,h*.45,s*.665),(s*.03,h*.5,.1),WOOD,'#4a1c10',R=M2,skip='k'); k.box(q2((a/4-.375)*s*1.32,h*.45,s*.665),(s*.2,h*.03,.1),WOOD,'#4a1c10',R=M2,skip='k')
            k.box(q2(0,h*.86,s*.68),(s*1.4,h*.09,.22),WOOD,'#1f5a52',R=M2,skip='k'); 
            if i: k.box(q2(0,.62,s*.88),(s*1.76,.08,.08),WOOD,'#b23320',R=M2); k.box(q2(0,.34,s*.88),(s*1.76,.05,.05),WOOD,'#b23320',R=M2); k.box(q2(0,-.05,s*.76),(s*1.8,.14,s*.26),WOOD,'#6b2a18',R=M2); [k.box(q2((a/10-.5)*s*1.74,.3,s*.88),(.07,.72,.07),WOOD,'#b23320',R=M2) for a in range(11)]
            for a in(-1,1): lantern(k,q2(a*s*.98,h*.70,s*.98),.24)
        brackets(k,c+V(0,y,0),yaw,s*.66,s*.66,h*.95,7); brackets(k,c+V(0,y,0),yaw+math.pi/2,s*.66,s*.66,h*.95,7)
        top=i==storeys-1; hiproof(k,q(0,h*1.0,0),yaw,s*1.12,s*1.12,h*(.95 if top else .36),tint,ridge=0 if top else 0,lift=.8,nu=12,trim=trim); y+=h*1.20
    k.lathe(c+V(0,y-h*.32,0),[(.45,0),(.55,.4),(.16,.8),(.42,1.1),(.12,1.5),(.34,1.8),(.10,2.2),(.24,2.5),(.08,3.),(.01,4.2)],10,SCALE,trim); return y
def tree(k,p,h,rng,cols=('#f3b6c6','#e98fab','#fbdce4','#d9738f'),n=950,spread=1.):
    p=np.asarray(p,float); tips=[]
    def br(a,d,l,r,dep):
        b=a+d*l; k.cyl(a,b,r,r*.68,7 if dep<2 else 5,ROCK,'#6b4a3c'); 
        if dep>=3: tips.append(b); return
        if dep>=2: tips.append((a+b)/2)
        for i in range(3 if dep<2 else 2): a2=rng.uniform(0,6.283); e=rng.uniform(.45,.95)*spread; x=norm(np.cross(d,V(math.cos(a2),.2,math.sin(a2)))); br(b,norm(d*math.cos(e)+x*math.sin(e)+V(0,.12,0)),l*rng.uniform(.62,.82),r*.62,dep+1)
    br(p,norm(V(rng.uniform(-.2,.2),1,rng.uniform(-.2,.2))),h*.30,h*.030,0); T=np.array(tips); i=rng.integers(len(T),size=n); c=T[i]+rng.normal(0,h*.085,(n,3))*[1,.72,1]; ctr=T.mean(0); s=rng.uniform(.16,.34,n)*h/8; nn=norm(norm(c-ctr)+rng.normal(0,.55,(n,3))+[0,.25,0]); t=norm(np.cross(nn,rng.normal(0,1,(n,3)))); b=np.cross(nn,t)
    P=np.stack([c-t*s[:,None],c+b*s[:,None]*.8,c+t*s[:,None],c-b*s[:,None]*.8],1).reshape(-1,3); o=np.arange(n)[:,None]*4; I=np.concatenate([o+[0,1,2],o+[0,2,3],o+[2,1,0],o+[3,2,0]]); C=np.array([lin(x) for x in cols])[rng.integers(len(cols),size=n)]*rng.uniform(.8,1.1,(n,1)); N=np.repeat(norm(norm(c-ctr)*1.2+nn*.3+[0,.35,0]),4,0); k.add(P,I,N,np.zeros((4*n,2)),PLAIN,np.repeat(C,4,0))
def drum(k,p,yaw,r=.95):
    q,M=tf(p,yaw); k.cyl(q(0,1.75,-.75),q(0,1.75,.75),r*.92,r*.92,20,WOOD,'#8e2414',nv=2); k.cyl(q(0,1.75,.75),q(0,1.75,.80),r*.98,r*.9,20,PLAIN,'#efe3c8',caps=True); k.cyl(q(0,1.75,-.80),q(0,1.75,-.75),r*.9,r*.98,20,PLAIN,'#efe3c8',caps=True); k.cyl(q(0,1.75,.6),q(0,1.75,.72),r*1.02,r*1.0,20,SCALE,'#c49a48'); 
    for s in(-1,1): k.beam(q(s*.95,0,.4),q(s*.55,1.2,.2),.14,.14,WOOD,'#5a2413'); k.beam(q(s*.95,0,-.4),q(s*.55,1.2,-.2),.14,.14,WOOD,'#5a2413'); k.box(q(s*.6,.9,0),(.16,.2,1.5),WOOD,'#5a2413',R=M)
