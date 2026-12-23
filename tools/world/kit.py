"""Procedural modelling kit + Cycles vertex light bake + compact export (.dsw = gzip: u32 header length, JSON header, attribute blobs)."""
import numpy as np, json, gzip, struct, math, time
CON,PAN,SEAT,WOOD,ASH,TILE,SCALE,WIN,COR,RUB,PAVE,PLA,FAB,ROCK,GLASS,PLAIN=range(16)
TM=[4.,3.,2.,2.4,3.6,2.4,2.,18.,2.4,3.,3.2,5.,3.,7.,4.,4.]            # metres per texture tile
ALB=[.52,.6,.5,.52,.42,.38,.6,.35,.5,.3,.47,.72,.86,.4,.5,.8]
V=lambda *a: np.array(a,np.float64)
def norm(v): v=np.asarray(v,float); return v/(np.linalg.norm(v,axis=-1,keepdims=True)+1e-12)
def rot_y(a): c,s=math.cos(a),math.sin(a); return np.array([[c,0,s],[0,1,0],[-s,0,c]])
def lin(h): h=h.lstrip('#'); c=np.array([int(h[i:i+2],16)/255 for i in(0,2,4)]); return np.where(c<=.04045,c/12.92,((c+.055)/1.055)**2.4)
class K:
    def __init__(s): s.P=[];s.N=[];s.U=[];s.L=[];s.C=[];s.E=[];s.I=[];s.n=0;s.led=[];s.meta={};s.seats=[]
    def add(s,P,I,N,U,layer,tint=(1,1,1),emi=0.):
        P=np.asarray(P,float); n=len(P); tint=lin(tint) if isinstance(tint,str) else np.asarray(tint,float)
        s.P.append(P); s.N.append(np.broadcast_to(N,(n,3)).copy()); s.U.append(np.broadcast_to(U,(n,2)).copy()); s.L.append(np.full(n,layer,np.uint8)); s.C.append(np.broadcast_to(tint,(n,3)).copy()); s.E.append(np.broadcast_to(np.asarray(emi,float),(n,)).copy()); s.I.append(np.asarray(I,np.int64).reshape(-1,3)+s.n); s.n+=n
    def grid(s,G,layer,tint=(1,1,1),emi=0.,uv=None,smooth=False,flip=False):
        """G[j,i,3] lattice -> quads. flat (per quad) normals unless smooth"""
        G=np.asarray(G,float); nj,ni=G.shape[:2]; tm=TM[layer]
        if uv is None:
            du=np.linalg.norm(np.diff(G,axis=1),axis=2).max(0); dv=np.linalg.norm(np.diff(G,axis=0),axis=2).max(1); u=np.concatenate([[0],np.cumsum(du)])/tm; v=np.concatenate([[0],np.cumsum(dv)])/tm; uv=np.dstack(np.meshgrid(u,v))
        a,b,c,d=G[:-1,:-1],G[:-1,1:],G[1:,1:],G[1:,:-1]; fn=np.cross(c-a,d-b); fn=norm(fn); 
        if flip: fn=-fn
        tv=lambda x: (np.stack([x[:-1,:-1],x[:-1,1:],x[1:,1:],x[1:,:-1]],2).reshape(-1,*x.shape[2:]))
        if smooth:
            vn=np.zeros_like(G); 
            for q in(vn[:-1,:-1],vn[:-1,1:],vn[1:,1:],vn[1:,:-1]): q+=fn
            vn=norm(vn); I=np.arange(nj*ni).reshape(nj,ni); A,B,C,D=I[:-1,:-1].ravel(),I[:-1,1:].ravel(),I[1:,1:].ravel(),I[1:,:-1].ravel(); idx=np.concatenate([np.stack([A,B,C],1),np.stack([A,C,D],1)]); 
            if flip: idx=idx[:,::-1]
            t=tint if not(isinstance(tint,np.ndarray) and tint.ndim==3) else tint.reshape(-1,3); s.add(G.reshape(-1,3),idx,vn.reshape(-1,3),uv.reshape(-1,2),layer,t,emi); return
        P=tv(G); N=np.repeat(fn.reshape(-1,3),4,0); U=tv(uv); n=len(P)//4; o=np.arange(n)[:,None]*4; idx=np.concatenate([o+[0,1,2],o+[0,2,3]]); 
        if flip: idx=idx[:,::-1]
        t=tint
        if isinstance(tint,np.ndarray) and tint.ndim==3: t=np.repeat(tint.reshape(-1,3),4,0)      # per-quad tint [nj-1,ni-1,3]
        s.add(P,idx,N,U,layer,t,emi)
    def quad(s,a,b,c,d,layer,tint=(1,1,1),emi=0.,sub=0,uv=None):
        a,b,c,d=map(lambda x:np.asarray(x,float),(a,b,c,d)); nu=max(1,int(math.ceil(max(np.linalg.norm(b-a),np.linalg.norm(c-d))/sub))) if sub else 1; nv=max(1,int(math.ceil(max(np.linalg.norm(d-a),np.linalg.norm(c-b))/sub))) if sub else 1
        u=np.linspace(0,1,nu+1)[None,:,None]; v=np.linspace(0,1,nv+1)[:,None,None]; G=(a*(1-u)+b*u)*(1-v)+(d*(1-u)+c*u)*v; UV=None
        if uv is not None: q=np.asarray(uv,float); UV=(q[0]*(1-u)+q[1]*u)*(1-v)+(q[3]*(1-u)+q[2]*u)*v
        s.grid(G,layer,tint,emi,UV)
    def box(s,c,size,layer,tint=(1,1,1),emi=0.,R=None,skip='',sub=0):
        c=np.asarray(c,float); h=np.asarray(size,float)/2; R=np.eye(3) if R is None else R; p=lambda x,y,z: c+R@(np.array([x,y,z])*h)
        F={'t':[(-1,1,1),(1,1,1),(1,1,-1),(-1,1,-1)],'b':[(-1,-1,-1),(1,-1,-1),(1,-1,1),(-1,-1,1)],'f':[(-1,-1,1),(1,-1,1),(1,1,1),(-1,1,1)],'k':[(1,-1,-1),(-1,-1,-1),(-1,1,-1),(1,1,-1)],'r':[(1,-1,1),(1,-1,-1),(1,1,-1),(1,1,1)],'l':[(-1,-1,-1),(-1,-1,1),(-1,1,1),(-1,1,-1)]}
        for k,q in F.items():
            if k not in skip: s.quad(*[p(*x) for x in q],layer,tint,emi,sub)
    def beam(s,a,b,w,h,layer,tint=(1,1,1),emi=0.,up=(0,1,0),caps=False,sub=0):
        a,b=np.asarray(a,float),np.asarray(b,float); z=norm(b-a); x=np.cross(up,z); x=norm(x) if np.linalg.norm(x)>1e-4 else V(1,0,0); y=np.cross(z,x); s.box((a+b)/2,(w,h,np.linalg.norm(b-a)),layer,tint,emi,np.stack([x,y,z],1),'' if caps else 'fk',sub)
    def cyl(s,a,b,r0,r1,seg,layer,tint=(1,1,1),emi=0.,caps=False,nv=1):
        a,b=np.asarray(a,float),np.asarray(b,float); z=norm(b-a); x=np.cross((0,1,0),z); x=norm(x) if np.linalg.norm(x)>1e-4 else V(1,0,0); y=np.cross(z,x); t=np.linspace(0,2*np.pi,seg+1); ring=np.cos(t)[:,None]*x+np.sin(t)[:,None]*y; k=np.linspace(0,1,nv+1)
        G=np.stack([a+(b-a)*q+ring*(r0+(r1-r0)*q) for q in k]); L=np.linalg.norm(b-a); uv=np.dstack(np.meshgrid(t*max(r0,r1)/TM[layer],k*L/TM[layer])); s.grid(G,layer,tint,emi,uv,smooth=True)
        if caps:
            for c,r,f in((a,r0,1),(b,r1,0)):
                P=np.vstack([c,c+ring[:-1]*r]); I=np.array([[0,1+i,1+(i+1)%seg] for i in range(seg)]); s.add(P,I[:,::-1] if f else I,-z if f else z,(P-c)[:,[0,2]]/TM[layer],layer,tint,emi)
    def lathe(s,c,prof,seg,layer,tint=(1,1,1),emi=0.):
        c=np.asarray(c,float); t=np.linspace(0,2*np.pi,seg+1); G=np.stack([np.stack([c[0]+np.sin(t)*r,np.full(seg+1,c[1]+y),c[2]+np.cos(t)*r],1) for r,y in prof]); s.grid(G,layer,tint,emi,smooth=True)
    def merged(s): return [np.concatenate(x) for x in(s.P,s.N,s.U,s.L,s.C,s.E,s.I)]
    def ribbon(s,P3,y0,y1,s0=0.,flip=False,gain=1.):
        """LED strip along a polyline (n,3): uses the animated advert shader. Text reads left->right in path order."""
        P3=np.asarray(P3,float); d=np.concatenate([[0],np.cumsum(np.linalg.norm(np.diff(P3,axis=0),axis=1))])+s0; s.led.append((P3,y0,y1,d,flip,gain))
class Ring:
    """rounded rectangle path; P(d) = outline offset outwards by d. Goes so that the inside is on the left (faces built from it look inwards)."""
    def __init__(s,A,B,r,step=3.,cseg=10):
        P=[];N=[]; cs=[(A-r,B-r,0),(-(A-r),B-r,90),(-(A-r),-(B-r),180),(A-r,-(B-r),270)]
        for i,(cx,cz,a0) in enumerate(cs):
            for a in np.radians(np.linspace(a0,a0+90,cseg+1)): P.append((cx+r*math.cos(a),cz+r*math.sin(a))); N.append((math.cos(a),math.sin(a)))
            nx,nz,na=cs[(i+1)%4]; a=math.radians(na); q=np.array((nx+r*math.cos(a),nz+r*math.sin(a))); p=np.array(P[-1]); n=N[-1]; m=max(1,int(np.linalg.norm(q-p)//step))
            for k in range(1,m): P.append(tuple(p+(q-p)*k/m)); N.append(n)
        P.append(P[0]); N.append(N[0]); s.p=np.array(P); s.n=np.array(N); s.s=np.concatenate([[0],np.cumsum(np.linalg.norm(np.diff(s.p,axis=0),axis=1))])
    def at(s,d,y): q=s.p+s.n*d; return np.stack([q[:,0],np.full(len(q),y),q[:,1]],1)
    def length(s,d): return np.concatenate([[0],np.cumsum(np.linalg.norm(np.diff(s.at(d,0),axis=0),axis=1))])
    def sample(s,d,y,t):
        """point + outward normal at fraction t (0..1) of the base arc"""
        x=np.asarray(t)*s.s[-1]; q=np.stack([np.interp(x,s.s,s.p[:,i]) for i in(0,1)],-1); n=norm(np.stack([np.interp(x,s.s,s.n[:,i]) for i in(0,1)],-1)); w=q+n*np.expand_dims(np.asarray(d,float),-1) if np.ndim(d) else q+n*d; return np.stack([w[...,0],np.broadcast_to(y,w[...,0].shape),w[...,1]],-1),np.stack([n[...,0],0*n[...,0],n[...,1]],-1)
def sweep(k,ring,prof,sel=None):
    """prof: list of (d,y) ; mats: per segment (layer,tint,emi)"""
    pts,mats=prof
    for j in range(len(pts)-1):
        (d0,y0),(d1,y1)=pts[j],pts[j+1]; m=mats[j]
        if m is None: continue
        layer,tint,*e=m; emi=e[0] if e else 0.; G=np.stack([ring.at(d0,y0),ring.at(d1,y1)]); L=ring.length((d0+d1)/2)/TM[layer]; h=math.hypot(d1-d0,y1-y0)/TM[layer]
        if layer==SEAT: uv=np.dstack(np.meshgrid(ring.length((d0+d1)/2)/2.08,[1.,0.]))
        else: uv=np.dstack(np.meshgrid(L,[0,h]))
        if sel is None: k.grid(G,layer,tint,emi,uv)
        else:
            for a,b in sel: k.grid(G[:,a:b+1],layer,tint if not isinstance(tint,np.ndarray) else tint[:,a:b],emi,uv[:,a:b+1])
def bake(k,samples,lights,sky=(0,0,0),extra=None,pitch=(.075,.135,.03),bounces=3,dirlight=None):
    """lights: list of dict(pos,dir,size,power,color,spread). Returns per-vertex irradiance/pi (radiance of a white diffuser)."""
    import bpy; t0=time.time(); bpy.ops.wm.read_factory_settings(use_empty=True); sc=bpy.context.scene; P,N,U,L,C,E,I=k.merged()
    def mk(name,P,I,C,E):
        me=bpy.data.meshes.new(name); Q=np.stack([P[:,0],-P[:,2],P[:,1]],1); me.vertices.add(len(Q)); me.vertices.foreach_set('co',Q.ravel().astype(np.float32)); me.loops.add(I.size); me.loops.foreach_set('vertex_index',I.ravel().astype(np.int32)); me.polygons.add(len(I)); me.polygons.foreach_set('loop_start',np.arange(0,I.size,3,dtype=np.int32)); me.update(calc_edges=True)
        a=me.attributes.new('tint','FLOAT_COLOR','POINT'); a.data.foreach_set('color',np.concatenate([C,E[:,None]],1).ravel().astype(np.float32)); o=bpy.data.objects.new(name,me); sc.collection.objects.link(o); return o
    o=mk('arena',P,I,np.clip(C*np.array(ALB)[L][:,None],0,.9),E); pq=np.array([[-42,-.02,28],[42,-.02,28],[42,-.02,-28],[-42,-.02,-28]],float); o2=mk('pitch',pq,np.array([[0,1,2],[0,2,3]]),np.tile(pitch,(4,1)),np.zeros(4))
    m=bpy.data.materials.new('m'); m.use_nodes=True; nt=m.node_tree; nt.nodes.clear(); at=nt.nodes.new('ShaderNodeAttribute'); at.attribute_name='tint'; df=nt.nodes.new('ShaderNodeBsdfDiffuse'); em=nt.nodes.new('ShaderNodeEmission'); ad=nt.nodes.new('ShaderNodeAddShader'); ou=nt.nodes.new('ShaderNodeOutputMaterial'); nt.links.new(at.outputs['Color'],df.inputs['Color']); nt.links.new(at.outputs['Color'],em.inputs['Color']); nt.links.new(at.outputs['Alpha'],em.inputs['Strength']); nt.links.new(df.outputs[0],ad.inputs[0]); nt.links.new(em.outputs[0],ad.inputs[1]); nt.links.new(ad.outputs[0],ou.inputs[0])
    try: m.cycles.emission_sampling='NONE'
    except Exception as e: print(e)
    for x in(o,o2): x.data.materials.append(m)
    # Mathutils: three (x,y,z) -> blender (x,-z,y)
    from mathutils import Vector
    for l in lights:
        d=bpy.data.lights.new('l','AREA'); d.shape='RECTANGLE'; d.size,d.size_y=l['size']; d.energy=l['power']; d.color=l.get('color',(1,1,1)); d.spread=math.radians(l.get('spread',90)); ob=bpy.data.objects.new('l',d); p=l['pos']; ob.location=(p[0],-p[2],p[1]); dr=l['dir']; ob.rotation_euler=Vector((dr[0],-dr[2],dr[1])).to_track_quat('-Z','Y').to_euler(); sc.collection.objects.link(ob)
    if dirlight: d=bpy.data.lights.new('s','SUN'); d.energy=dirlight['i']; d.color=dirlight['color']; d.angle=.03; ob=bpy.data.objects.new('s',d); dr=[-x for x in dirlight['dir']]; ob.rotation_euler=Vector((dr[0],-dr[2],dr[1])).to_track_quat('-Z','Y').to_euler(); sc.collection.objects.link(ob)
    w=bpy.data.worlds.new('w'); sc.world=w; w.use_nodes=True; bg=w.node_tree.nodes['Background']; 
    if callable(sky): sky(w)
    else: bg.inputs[0].default_value=(*sky,1); bg.inputs[1].default_value=1
    sc.render.engine='CYCLES'; cy=sc.cycles; cy.device='CPU'; cy.samples=samples; cy.max_bounces=bounces; cy.diffuse_bounces=bounces; cy.sample_clamp_indirect=6; cy.use_denoising=False
    ca=o.data.color_attributes.new('bake','FLOAT_COLOR','POINT'); o.data.color_attributes.active_color=ca; bpy.context.view_layer.objects.active=o; o.select_set(True)
    sc.render.bake.target='VERTEX_COLORS'; sc.render.bake.use_pass_direct=True; sc.render.bake.use_pass_indirect=True; sc.render.bake.use_pass_color=False
    bpy.ops.object.bake(type='DIFFUSE'); out=np.zeros(len(P)*4,np.float32); o.data.attributes['bake'].data.foreach_get('color',out); print('bake',len(P),'verts',len(I),'tris',round(time.time()-t0,1),'s'); return out.reshape(-1,4)[:,:3]
def smooth_bake(P,N,B,r=1.,iters=1):
    """average neighbouring vertices on the same plane: kills monte-carlo noise, keeps contacts"""
    from scipy.spatial import cKDTree
    q=np.concatenate([P/r,N*2.5],1); t=cKDTree(q); d,i=t.query(q,k=10,distance_upper_bound=1.,workers=2); w=np.where(np.isfinite(d),np.exp(-np.minimum(d,9)**2*3),0); i=np.where(np.isfinite(d),i,0)
    for _ in range(iters): B=(B[i]*w[...,None]).sum(1)/w.sum(1)[:,None]
    return B
def save(k,path,B,LR):
    """LR = light range: stored rgb8 = sqrt(light/LR)"""
    P,N,U,L,C,E,I=k.merged(); n=len(P)
    # weld identical vertices
    key=np.concatenate([np.round(P*500),np.round(N*60),np.round(U*400),L[:,None],np.round(C*255),np.round(np.sqrt(E/80)*255)[:,None],np.round(np.sqrt(np.clip(B/LR,0,1))*255)],1).astype(np.int32); _,ix,inv=np.unique(key,axis=0,return_index=True,return_inverse=True); I=inv.ravel()[I]; P,N,U,L,C,E,B=[x[ix] for x in(P,N,U,L,C,E,B)]
    good=(I[:,0]!=I[:,1])&(I[:,1]!=I[:,2])&(I[:,0]!=I[:,2]); I=I[good]
    # sectors for frustum culling, then vertex-cache friendly order
    cen=P[I].mean(1); sec=np.floor((np.arctan2(cen[:,2],cen[:,0])/(2*np.pi)+.5+1/16)*8).astype(int)%8; order=np.lexsort((np.arange(len(I)),sec)); I=I[order]; sec=sec[order]; groups=[]
    seen=np.full(len(P),-1); newI=I.ravel(); u,first=np.unique(newI,return_index=True); o2=u[np.argsort(first)]; seen[o2]=np.arange(len(o2)); I=seen[I]; P,N,U,L,C,E,B=[x[o2] for x in(P,N,U,L,C,E,B)]
    for g in range(8): w=np.where(sec==g)[0]; 
    st=0
    for g in range(8):
        c=int((sec==g).sum()); 
        if c: q=P[I[st:st+c]].reshape(-1,3); groups.append([st*3,c*3,*[round(float(x),2) for x in(*q.min(0),*q.max(0))]]); st+=c
    blobs=[]; H={'verts':len(P),'tris':len(I),'LR':LR,'groups':groups,'meta':k.meta}
    A=[('pos',P.astype(np.float32)),('nor',np.concatenate([np.round(N*127).astype(np.int8),L[:,None].astype(np.int8)],1)),('uv',U.astype(np.float32)),('tint',np.concatenate([np.clip(np.sqrt(np.clip(C,0,1))*255+.5,0,255),np.sqrt(np.clip(E/80,0,1))[:,None]*255+.5],1).astype(np.uint8)),('lit',np.concatenate([np.clip(np.sqrt(np.clip(B/LR,0,1))*255+.5,0,255),np.full((len(P),1),255)],1).astype(np.uint8)),('idx',I.astype(np.uint32))]
    # led ribbons
    lp=[];lu=[];li=[]
    for Q,y0,y1,d,fl,gain in k.led:
        o=len(lp)*0+sum(len(x) for x in lp); m=len(Q); a=Q.copy(); a[:,1]+=y0; b=Q.copy(); b[:,1]+=y1; lp+= [a,b]; lu+=[np.stack([d,np.zeros(m)],1),np.stack([d,np.ones(m)],1)]; i=np.arange(m-1); T=np.concatenate([np.stack([o+i,o+i+1,o+m+i+1],1),np.stack([o+i,o+m+i+1,o+m+i],1)]); li.append(T[:,::-1] if fl else T)
    if lp: A+=[('ledP',np.concatenate(lp).astype(np.float32)),('ledU',np.concatenate(lu).astype(np.float32)),('ledI',np.concatenate(li).astype(np.uint32))]
    if k.seats: S=np.concatenate(k.seats); A+=[('seats',np.round(S[:,:3]*100).astype(np.int16)),('seatC',np.concatenate([np.clip(np.sqrt(np.clip(S[:,3:6]/LR,0,1))*255,0,255),S[:,6:7]],1).astype(np.uint8))]; H['seats']=len(S)
    off=0; H['attrs']={}
    for name,a in A:
        b=a.tobytes(); b+=b'\0'*((4-len(b)%4)%4); H['attrs'][name]=[off,int(a.size)]; blobs.append(b); off+=len(b)
    j=json.dumps(H,separators=(',',':')).encode(); j+=b' '*((4-len(j)%4)%4); raw=struct.pack('<I',len(j))+j+b''.join(blobs); z=gzip.compress(raw,9,mtime=0); open(path,'wb').write(z); print(path,'verts',len(P),'tris',len(I),'seats',H.get('seats'),'KB',len(z)//1024)
def seat_light(k,B,seats):
    from scipy.spatial import cKDTree
    P,N,*_=k.merged(); up=N[:,1]>.6; t=cKDTree(P[up]); d,i=t.query(seats[:,:3],k=4,workers=2); w=1/(d+.05); L=(B[up][i]*w[...,None]).sum(1)/w.sum(1)[:,None]; f=np.median(L,0)*.45; return np.maximum(L,f)
