"""Cloud Temple: mountain-top ground at golden hour, timber halls, great pagoda, gate, cherry trees above a sea of clouds."""
import sys, os; sys.path.insert(0,os.path.dirname(__file__))
from oriental import *
import bpy                                  # noqa
out=sys.argv[1]; SPP=int(sys.argv[2]) if len(sys.argv)>2 else 32; rng=np.random.default_rng(11); k=K(); R=Ring(45,30.6,5,step=3.2,cseg=5); S=R.s[-1]; n=len(R.p)
RED,GOLD,GREEN,STONE,TI,TI2='#a32616','#b98a3c','#1f5a52','#b0aa9c','#33524f','#5c4a34'; SUN=V(-.62,.48,-.72); cast=[]
def caster(c,s,yaw=0.): cast.append([*[round(float(v),2) for v in c],*[round(float(v),2) for v in s],round(yaw,3)])
# ---- plaza
for x0,x1,z0,z1 in((-84,96,-72,-27.95),(-84,96,27.95,72),(-84,-41.95,-27.95,27.95),(41.95,96,-27.95,27.95)): k.quad((x0,-.012,z1),(x1,-.012,z1),(x1,-.012,z0),(x0,-.012,z0),PAVE,'#c3b8a4',0,2.8)
for z in(-28.0,28.0): k.box((0,.02,z),(84.5,.1,.3),ASH,STONE,skip='b',sub=4)
for x in(-42.0,42.0): k.box((x,.02,0),(.3,.1,56),ASH,STONE,skip='b',sub=4)
# cliff skirt around the platform
an=np.linspace(0,2*np.pi,97); sk=[]
for j,(d,y) in enumerate([(0,1.0),(.2,-.6),(3,-9),(6,-20),(14,-38),(30,-70)]):
    row=[]
    for i,a in enumerate(an): c,s=math.cos(a),math.sin(a); r=min(91/(abs(c)+1e-6),73/(abs(s)+1e-6)); r=min(r,100); w=0 if j<2 else 4.5*math.sin(a*9+j*1.7)+3*math.sin(a*23+j*3.1); row.append((6+c*(r+d+w),y+(0 if j<1 else 1.5*math.sin(a*17+j)),s*(r+d+w)))
    sk.append(row)
k.grid(np.array(sk)[::-1],ROCK,'#a08a72',flip=False); k.grid(np.array(sk)[::-1],ROCK,'#a08a72',flip=True)
for i in range(120):                                   # balustrade on the edge
    a=i*2*math.pi/120; c,s=math.cos(a),math.sin(a); r=min(91/(abs(c)+1e-6),73/(abs(s)+1e-6),100)-1.2; p=V(6+c*r,0,s*r); k.box(p+V(0,.6,0),(.34,1.3,.34),ASH,STONE); k.box(p+V(0,1.35,0),(.42,.22,.42),ASH,STONE)
    a2=(i+1)*2*math.pi/120; c,s=math.cos(a2),math.sin(a2); r=min(91/(abs(c)+1e-6),73/(abs(s)+1e-6),100)-1.2; q=V(6+c*r,0,s*r); k.beam(p+V(0,1.0,0),q+V(0,1.0,0),.16,.2,ASH,STONE); k.beam(p+V(0,.45,0),q+V(0,.45,0),.12,.5,ASH,STONE)
# ---- stands. sides: rows on +-z, low rows on the ends, gate gap at -x
mid=(R.p[:-1]+R.p[1:])/2; nx=(R.n[:-1]+R.n[1:])/2; idx=np.arange(n-1)
def runs(m):
    r=[];st=None
    for i in range(n-1):
        if m[i] and st is None: st=i
        if not m[i] and st is not None: r.append((st,i)); st=None
    if st is not None: r.append((st,n-1))
    return r
gate=(mid[:,0]<-40)&(np.abs(mid[:,1])<8.5); tun=(mid[:,1]<-29)&(np.abs(mid[:,0])<4.2); side=np.abs(nx[:,1])>.93; allr=runs(~gate&~tun); hi=runs(side&~tun)
D0,Y0,TR,RI=.5,1.0,.86,.43; LOW,HIGH=6,13
sweep(k,R,([(0,0),(0,1.0),(-.08,1.0),(-.08,1.14),(.5,1.14),(.5,1.0)],[(ASH,STONE),(WOOD,RED),(WOOD,RED),(WOOD,RED),(CON,STONE)]),allr)
aisT=[]; 
def on(t,rr): i=np.searchsorted(R.s,np.asarray(t)*S,side='right')-1; m=np.zeros(np.shape(t),bool); [np.logical_or(m,(i>=a)&(i<b),out=m) for a,b in rr]; return m
ais=(np.arange(30)+.5)/30
for i in range(HIGH):
    rr=allr if i<LOW else hi; d,y=D0+i*TR,Y0+i*RI; sweep(k,R,([(d,y),(d+TR,y),(d+TR,y+RI)],[(CON,'#b9b09e'),(ASH,'#a79f8f')]),rr); sweep(k,R,([(d+.36,y+.36),(d+.36,y+.44),(d+.74,y+.44)],[(WOOD,'#7a2a18'),(WOOD,'#8b4a2c')]),rr)
    L=R.length(d+.5)[-1]; cnt=int(L/.56); t=(np.arange(cnt)+.5)/cnt+rng.uniform(-.1,.1,cnt)/cnt; ok=on(t,rr)&(np.min(np.abs((t[:,None]-ais[None]+.5)%1-.5),1)*S>.75)&(rng.random(cnt)<.96); p,nn=R.sample(d+.42,y,t[ok]); q=np.zeros((len(p),8)); q[:,:3]=p; q[:,6]=np.where(p[:,0]<-24,1,np.where(p[:,0]>24,2,0)); k.seats.append(q)
    for t in ais:
        if on(np.array([t]),rr)[0]: p,nn=R.sample(d+.62,y+RI*.25,t); k.box(p,(1.2,RI*.5,.42),ASH,'#c7c0b0',R=rot_y(math.atan2(nn[0],nn[2])),skip='bk')
# back walls
dl,yl=D0+LOW*TR,Y0+LOW*RI; dh,yh=D0+HIGH*TR,Y0+HIGH*RI
endr=[(a,b) for a,b in runs(~gate&~side)]
sweep(k,R,([(dl,yl),(dl,yl+.9),(dl+.35,yl+.9),(dl+.35,-.1)],[(PLA,'#cdb992'),(TILE,TI),(PLA,'#cdb992')]),endr)
sweep(k,R,([(dh,yh),(dh+7.5,yh),(dh+7.5,-.1)],[(WOOD,'#7a4c30'),(ASH,STONE)]),hi)
for a,b in hi:                                          # stepped side walls
    for e,sg in((a,1),(b,-1)):
        p0=R.p[e]; nn=R.n[e]; w=V(p0[0],0,p0[1]); N=V(nn[0],0,nn[1]); T=np.cross(N,(0,1,0))
        if abs(p0[0])<6: continue
        for i in range(LOW-1,HIGH): d=D0+i*TR; c=w+N*(d+TR/2); k.box(c+V(0,(Y0+i*RI+.75)/2,0),(.5,Y0+i*RI+.75,TR+.02),ASH,STONE,R=rot_y(math.atan2(N[0],N[2])),skip='b',sub=2)
        c=w+N*(dh+3.75); k.box(c+V(0,yh/2,0),(.5,yh,7.6),ASH,STONE,R=rot_y(math.atan2(N[0],N[2])),skip='b',sub=2)
# ---- halls above the side stands
for sz in(-1,1):
    yaw=0 if sz<0 else math.pi; zc=sz*(30.6+dh+3.9)
    hall(k,(0,yh+.02,zc),yaw,25,6.2,4.6,4.3,5,TI,over=2.0,floor=False,lift=1.1); caster((0,yh+4.6,zc),(28,1.2,9.5)); caster((0,yh+6.8,zc),(16,3.6,3.5))
    for sx in(-1,1): hall(k,(sx*24.6,yh+.02,zc),yaw,19.,5.8,3.7,3.1,4,TI,over=1.4,floor=False,lift=.8); caster((sx*24.6,yh+3.8,zc),(21.5,.9,8.4)); caster((sx*24.6,yh+5.2,zc),(12,2.6,3.))
    caster((0,yh/2,sz*(30.6+dh+2)),(74,yh,9)); hiproof(k,(0,yh+4.6+.3+3.3,zc),yaw,8.5,3.6,3.0,TI,lift=.9); k.box((0,yh+4.6+2.6,zc),(12,1.8,4.6),WOOD,'#7c2416',skip='tb'); [k.box((x,yh+4.6+2.7,zc-sz*2.33),(1.5,1.0,.06),PLAIN,'#ffbf6a',1.2) for x in np.linspace(-4.8,4.8,5)]
    m=26; q=np.zeros((m,8)); q[:,0]=np.linspace(-32,32,m)+rng.uniform(-.6,.6,m); q[:,1]=yh; q[:,2]=sz*(30.6+dh+1.6); q[:,6]=3; k.seats.append(q)
    for x in np.concatenate([np.linspace(-34,34,18)]): k.box((x,yh+.55,sz*(30.6+dh+.25)),(.12,1.1,.12),WOOD,RED)
    k.box((0,yh+1.05,sz*(30.6+dh+.25)),(68.5,.12,.14),WOOD,RED,sub=3); k.box((0,yh+.6,sz*(30.6+dh+.25)),(68.5,.07,.08),WOOD,RED,sub=3)
# ---- corner towers
for sx in(-1,1):
    for sz in(-1,1):
        c=V(sx*47.5,0,sz*38.5); yaw=math.atan2(-sx,-sz*.9); k.box(c+V(0,2.6,0),(9.5,5.2,9.5),ASH,STONE,R=rot_y(yaw),skip='b',sub=1.8); k.box(c+V(0,5.3,0),(10.2,.35,10.2),ASH,'#c9c3b4',R=rot_y(yaw),sub=2.5)
        hall(k,c+V(0,5.45,0),yaw,6.8,6.8,3.7,1.3,3,TI,over=1.5,wall=False,floor=False,lift=.9); q,M=tf(c+V(0,5.45,0),yaw); k.box(q(0,5.7,0),(4.6,1.9,4.6),WOOD,'#7c2416',R=M,skip='tb',sub=2); [k.box(q(math.sin(a)*2.32,5.75,math.cos(a)*2.32),(3.2,1.1,.06),PLAIN,'#ffbf6a',1.1,R=M@rot_y(a)) for a in(0,math.pi/2,math.pi,-math.pi/2)]; hiproof(k,q(0,6.7,0),yaw,4.1,4.1,3.0,TI,ridge=0,lift=1.0); k.lathe(q(0,9.5,0),[(.3,0),(.36,.3),(.12,.6),(.24,.95),(.01,1.7)],8,SCALE,GOLD); drum(k,q(0,0,1.6),yaw); caster(c+V(0,2.6,0),(9.5,5.4,9.5),yaw); caster(c+V(0,9.6,0),(9,1.2,9),yaw); caster(c+V(0,12.8,0),(5.5,2.4,5.5),yaw)
# ---- great pagoda on its rock beyond the +x end, smaller ones around
k.lathe((84,-.2,-6),[(15,0),(14.2,1.6),(12.6,1.8),(12.4,3.4),(11.2,3.6),(11.2,5.0),(0,5.05)],24,ASH,STONE); pagoda(k,(84,5.0,-6),-math.pi/2,11.5,7,TI,h0=6.0)
for i in range(16): k.box((62.5+i*.72,.2+i*.31,-6),(.72,.4+i*.31*0+.3,7),ASH,'#c7c0b0',skip='b')
pagoda(k,(74,0,40),.4,6,4,TI2,h0=4.4); pagoda(k,(-70,0,-44),.7,6.5,5,TI,h0=4.4); hall(k,(66,0.6,-40),-.9,18,8,4.6,4.4,4,TI2,over=2.); hall(k,(-68,.6,40),2.2,18,8,4.6,4.4,4,TI2,over=2.)
# ---- mountain gate at the -x end
for z,h in((-9,7.2),(-3.6,9.6),(3.6,9.6),(9,7.2)): k.cyl((-55,0,z),(-55,h,z),.42,.38,14,WOOD,'#b02a18',nv=4); k.lathe((-55,0,z),[(.85,0),(.8,.5),(.62,.8),(.5,1.0)],12,ASH,STONE); k.box((-55,.5,z),(2.6,1.,.5),ASH,STONE)
for z0,z1,h in((-9,-3.6,6.4),(3.6,9,6.4),(-3.6,3.6,8.6)):
    zc,w=(z0+z1)/2,z1-z0; 
    for dy in(0,-1.25): k.box((-55,h+dy,zc),(.4,.5,w+.9),WOOD,GREEN,sub=2)
    k.box((-54.9,h-.62,zc),(.22,.75,w*.7),PLA,'#e8c77a' if w>6 else RED); hiproof(k,(-55,h+.55,zc),math.pi/2,w/2+1.5,1.7,1.7,TI,lift=.9,nu=12); brackets(k,(-55,0,zc),math.pi/2,w/2,.35,h+.42,5); caster((-55,h+1.2,zc),(3.4,1.4,w+2.6))
for a in range(5): k.box((-54.78,8.0,-2.0+a),(.06,.52,.62),PLAIN,'#3a1008')
for z in(-8,-1.9,1.9,8): lantern(k,(-54.6,6.6 if abs(z)<4 else 4.4,z),.42)
for sz in(-1,1): # stone guardian lions, abstracted
    c=V(-49.5,0,sz*6.6); k.box(c+V(0,.55,0),(2.2,1.1,1.5),ASH,STONE,sub=1); k.lathe(c+V(-.25,1.1,0),[(.72,0),(.8,.5),(.62,1.1),(.42,1.5)],10,ASH,'#c4bdad'); k.lathe(c+V(.18,2.15,0),[(.05,0),(.5,.12),(.62,.5),(.5,.9),(.05,1.08)],10,ASH,'#c4bdad'); k.box(c+V(.68,2.5,0),(.45,.34,.5),ASH,'#c4bdad'); [k.cyl(c+V(.55,1.1,s*.32),c+V(.4,2.1,s*.3),.17,.2,8,ASH,'#c4bdad') for s in(-1,1)]
# ---- entrance under the far stand (tunnel)
for sx in(-1,1): k.cyl((sx*3.9,0,-30.3),(sx*3.9,4.2,-30.3),.3,.28,12,WOOD,'#b02a18',nv=3); k.box((sx*4.35,2.6,-36),(.4,5.2,11.5),ASH,STONE,sub=2)
k.box((0,3.95,-30.3),(9.2,.45,.4),WOOD,GREEN,sub=2); hiproof(k,(0,4.35,-30.8),0,5.6,2.2,1.9,TI,lift=.9); k.quad((-4.2,0,-38),(4.2,0,-38),(4.2,5,-38),(-4.2,5,-38),WOOD,'#6a2a18',.25); [k.box((0,.15+i*.0,-28.6-i*1.2),(7.6,.02,1.0),FAB,RED) for i in range(8)]; lantern(k,(-2.4,3.1,-30.1),.34); lantern(k,(2.4,3.1,-30.1),.34); k.box((0,4.9,-36.2),(9,.3,9.4),WOOD,'#5a2413',sub=2); caster((0,4.8,-31),(11,1.,4.5))
# ---- dugouts: small pavilions
for sx in(-1,1):
    c=(sx*13.,0,-29.6); hall(k,c,0,8.,2.0,2.05,.85,3,TI2,over=.5,glow=.25,floor=False,lift=.35); caster((sx*13.,2.5,-29.6),(9,.5,3))
    for i in range(8): x=sx*13.-3.3+i*.95; k.box((x,.45,-30.1),(.7,.1,.5),WOOD,'#8b4a2c'); k.seats.append(np.array([[x,.12,-30.0,0,0,0,4,0]],float))
# ---- lanterns, trees, drums, banners
for x in np.linspace(-39,39,14):
    for sz in(-1,1):
        if sz<0 and(abs(x)<6 or 8<abs(x)<18.5): continue
        toro(k,(x,0,sz*29.3),.78)
for z in np.linspace(-24,24,9):
    for sx in(-1,1):
        if abs(z)>1 : toro(k,(sx*43.6,0,z),.78)
for x,z,h in((-51,-20,9),(-53,-27,8),(-52,19,8.5),(-55,28,10),(-66,-16,10),(-66,18,9),(-76,-5,11),(55,-22,9.5),(57,-29,8),(55,14,9),(54,24,8.5),(61,30,10),(64,-22,9),(66,8,8.5),(-30,-56,10),(30,-57,10),(-12,-58,9),(12,57,9),(-34,57,10),(36,56,9)): tree(k,(x,0,z),h,rng,n=900 if abs(z)<40 else 650)
for x in(-31,-15,15,31):
    for sz in(-1,1): p=V(x,yh,sz*(30.6+dh-.1)); k.cyl(p-V(0,1,0),p+V(0,6.8,0),.07,.05,6,WOOD,GOLD); k.box(p+V(.55,3.9,0),(1.0,4.4,.03),FAB,RED if (x>0)==(sz>0) else '#e2b04a',sub=1.1); k.box(p+V(.55,4.6,0),(.62,.62,.05),FAB,'#e2b04a' if (x>0)==(sz>0) else RED)
for x,z in((-47,-11.5),(-47,11.5)): k.lathe((x,0,z),[(.5,0),(.62,.35),(1.15,.7),(1.35,1.25),(1.2,1.6),(1.35,1.7),(1.3,1.8),(1.05,1.72),(.9,1.3)],16,SCALE,'#6e5a34')
q=np.zeros((14,8)); q[:,0]=np.repeat([39.4,-39.4],7); q[:,2]=np.tile([-12,-9.5,-7,-5,6,9,12],2); q[:,6]=5; k.seats.append(q); q=np.zeros((12,8)); q[:,0]=np.linspace(-38,38,12); q[:,2]=30.0; q[:,6]=6; k.seats.append(q)
# ---- screens in timber frames, beside the pagoda and the gate
scr=[]
for sx,z in((1,20.),(1,-20.),(-1,22.),(-1,-22.)):
    c=V(sx*56.5,8.6,z); f=norm(V(-sx,-.10,-z/60)); x=norm(np.cross((0,1,0),f)); y=np.cross(f,x); M=np.stack([x,y,f],1); W,H=13.,4.875; q2=lambda a,b,e: c+x*a+y*b+f*e
    k.box(q2(0,0,-.35),(W+.5,H+.5,.5),WOOD,'#3a1a10',R=M,sub=3); [k.cyl(V(*(q2(a*(W/2+.45),0,-.3)*[1,0,1])),q2(a*(W/2+.45),H/2+.8,-.3),.3,.27,12,WOOD,'#b02a18',nv=3) for a in(-1,1)]; k.box(q2(0,-H/2-.35,-.1),(W+1.6,.4,.5),WOOD,GREEN,R=M,sub=3); k.box(q2(0,H/2+.35,-.1),(W+1.6,.4,.5),WOOD,GREEN,R=M,sub=3); hiproof(k,q2(0,H/2+.8,-.3),math.atan2(f[0],f[2]),W/2+1.6,1.6,1.4,TI,lift=.8,nu=12); scr.append({'c':[round(float(v),3) for v in q2(0,0,-.08)],'x':x.round(4).tolist(),'y':y.round(4).tolist(),'w':W,'h':H})
    if sx<0: caster(c,(1,8,W+2),0)
# ---- bake
def sky(w):
    nt=w.node_tree; e=nt.nodes.new('ShaderNodeTexEnvironment'); im=bpy.data.images.load('/tmp/temple.hdr'); im.colorspace_settings.name='Non-Color'; e.image=im; nt.links.new(e.outputs[0],nt.nodes['Background'].inputs[0]); nt.nodes['Background'].inputs[1].default_value=1.9
B=bake(k,SPP,[],sky=sky,dirlight={'dir':SUN,'i':7.,'color':lin('#ffc78a')},pitch=(.08,.13,.035)); P,N,*_=k.merged(); print('raw median',np.median(B.mean(1)),np.percentile(B.mean(1),[5,95])); B=smooth_bake(P,N,B,.7)
seats=np.concatenate(k.seats); seats[:,3:6]=seat_light(k,B,seats); k.seats=[seats]
k.meta={'screens':scr,'banks':[],'casters':cast,'sky':{'file':'sky_temple.webp','range':6.,'sun':SUN.tolist()},'menu':{'r':[36,24],'y':8,'look':10,'sp':.04}}; save(k,f'{out}/temple.dsw',B,4.)
