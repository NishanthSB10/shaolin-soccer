"""Crowd impostor atlas rendered from the CC0 MakeHuman base mesh: 16 people x 10 poses. crowd_c.webp = albedo*AO + alpha, crowd_n.webp = normal.xy + shirt mask."""
import sys, json, math, numpy as np, os, tempfile
out=sys.argv[1]; MH='/home/claude/ss-src/mh/makehuman/data/'; import bpy
from PIL import Image
CW,CH,NP,NF=128,192,16,10; PPM=CW/1.5
V=[];grp={};g='';F=[]
for l in open(MH+'3dobjs/base.obj'):
    if l.startswith('v '): V.append([float(x) for x in l.split()[1:4]])
    elif l.startswith('g '): g=l.split()[1]
    elif l.startswith('f '): grp.setdefault(g,[]).append([int(x.split('/')[0])-1 for x in l.split()[1:]])
V=np.array(V)
def target(n):
    d=np.zeros_like(V); 
    for l in open(MH+'targets/'+n+'.target'):
        if l[0]!='#' and l.strip(): p=l.split(); d[int(p[0])]=[float(x) for x in p[1:4]]
    return d
sk=json.load(open(MH+'rigs/default.mhskel')); W=json.load(open(MH+'rigs/default_weights.mhw'))['weights']; bones=sk['bones']; names=list(bones); bi={b:i for i,b in enumerate(names)}
WM=np.zeros((len(V),len(names)),np.float32)
for b,l in W.items():
    for i,w in l: WM[i,bi[b]]=w
WM/=WM.sum(1,keepdims=True)+1e-9
def ord_():
    done=[];rem=list(names)
    while rem:
        for b in list(rem):
            if bones[b]['parent'] is None or bones[b]['parent'] in done: done.append(b); rem.remove(b)
    return done
ORD=ord_()
def aim(a,b):
    a=a/np.linalg.norm(a); b=b/np.linalg.norm(b); v=np.cross(a,b); c=a@b; K=np.array([[0,-v[2],v[1]],[v[2],0,-v[0]],[-v[1],v[0],0]]); return np.eye(3)+K+K@K/(1+c+1e-6)
rx=lambda a: np.array([[1,0,0],[0,math.cos(a),-math.sin(a)],[0,math.sin(a),math.cos(a)]]); ry=lambda a: np.array([[math.cos(a),0,math.sin(a)],[0,1,0],[-math.sin(a),0,math.cos(a)]]); rz=lambda a: np.array([[math.cos(a),-math.sin(a),0],[math.sin(a),math.cos(a),0],[0,0,1]])
def pose(v,P):
    J={k:v[i].mean(0) for k,i in sk['joints'].items()}; R={};H={}
    for b in ORD:
        p=bones[b]['parent']; h=J[bones[b]['head']]; t=J[bones[b]['tail']]; Rp=R[p] if p else P.get('root',np.eye(3)); H[b]=(H[p]+Rp@(h-J[bones[p]['head']])) if p else h; q=P.get(b)
        if q is None: R[b]=Rp
        elif isinstance(q,tuple): R[b]=q[0]@Rp
        else: R[b]=aim(Rp@(t-h),np.array(q,float))@Rp
    o=np.zeros_like(v)
    for i,b in enumerate(names):
        w=WM[:,i]
        if w.max()<=0: continue
        m=w>0; o[m]+=w[m,None]*((v[m]-J[bones[b]['head']])@R[b].T+H[b])
    return o,{b:H[b] for b in names}
rng=np.random.default_rng(12); body=np.array(grp['body']); hairF=np.array(grp['helper-hair']); 
used=np.unique(body)
adj=[[] for _ in range(len(V))]
for f in body:
    for a,b in zip(f,np.roll(f,1)): adj[a].append(b); adj[b].append(a)
E0=np.array([(i,j) for i in used for j in adj[i]]); deg=np.bincount(E0[:,0],minlength=len(V))[:,None]+1e-9
def lap(v,sel,n):
    for _ in range(n): s=np.zeros_like(v); np.add.at(s,E0[:,0],v[E0[:,1]]); m=s/deg; v=v.copy(); v[sel]=v[sel]*.45+m[sel]*.55
    return v
def vnorm(v,F): n=np.zeros_like(v); fn=np.cross(v[F[:,2]]-v[F[:,0]],v[F[:,3]]-v[F[:,1]]); [np.add.at(n,F[:,i],fn) for i in range(4)]; return n/(np.linalg.norm(n,axis=1,keepdims=True)+1e-9)
wsum=lambda *k: WM[:,[i for i,b in enumerate(names) if any(x in b for x in k)]].sum(1)
wHand=wsum('wrist','finger','metacarpal'); wFore=wsum('lowerarm'); wUp=wsum('upperarm'); wHead=wsum('head','jaw','eye','levator','oris','temporalis','risorius','orbicularis','tongue','special'); wNeck=wsum('neck'); wLeg=wsum('upperleg','lowerleg','pelvis'); wFoot=wsum('foot','toe'); wTorso=wsum('spine','breast','clavicle','shoulder')+wUp
SK=[[.60,.38,.27],[.52,.31,.20],[.36,.20,.12],[.20,.105,.06],[.10,.052,.03],[.56,.36,.22],[.47,.29,.17]]; HC=[[.012,.010,.009],[.02,.013,.009],[.05,.026,.012],[.14,.08,.03],[.28,.2,.11],[.2,.19,.18]]
people=[]
for i in range(NP):
    fem=i%2==1; race=['asian','african','caucasian'][(i//2)%3]; s='female' if fem else 'male'; age='old' if i in(5,10) else 'young'; v=V+target(f'macrodetails/{race}-{s}-{age}')
    wt=['averageweight','averageweight','maxweight','minweight'][int(rng.integers(4))]; v=v+target(f'macrodetails/universal-{s}-{age}-averagemuscle-{wt}')*.9; v=v*.1; ys=v[used][:,1]; v[:,1]-=ys.min(); v*=(1.66 if fem else 1.77)*rng.uniform(.95,1.05)/(ys.max()-ys.min())
    sleeve=rng.random()<.45; cloth=dict(shirt=rng.choice([0,0,0,1]),long=sleeve,shorts=rng.random()<.2,skin=np.array(SK[{'asian':[0,5],'african':[3,4],'caucasian':[0,1]}[race][int(rng.integers(2))]]),hair=np.array(HC[0 if race!='caucasian' else int(rng.integers(5))] if age=='young' else HC[5]),longhair=fem and rng.random()<.8,cap=(not fem) and rng.random()<.3,scarf=rng.random()<.4,pants=[.02,.028,.05] if rng.random()<.6 else [.10,.085,.06]); people.append((v,cloth))
def poses(i):
    r=np.random.default_rng(100+i); j=lambda s=.12: r.normal(0,s,3); A=lambda *a: np.array(a,float)
    def arms(ul,fl,ur,fr): return {'upperarm01.L':A(*ul)+j(),'lowerarm01.L':A(*fl)+j(),'upperarm01.R':A(-ur[0],ur[1],ur[2])+j(),'lowerarm01.R':A(-fr[0],fr[1],fr[2])+j()}
    sit={'upperleg01.L':A(.18,-.12,1)+j(.05),'upperleg01.R':A(-.18,-.12,1)+j(.05),'lowerleg01.L':A(.02,-1,.05)+j(.06),'lowerleg01.R':A(-.02,-1,.05)+j(.06),'spine05':(rx(.1),)}; st={'upperleg01.L':A(.10,-1,.03),'upperleg01.R':A(-.10,-1,.0),'lowerleg01.L':A(.03,-1,-.04),'lowerleg01.R':A(-.03,-1,-.04)}; hd=lambda p=0.,y=0.: {'neck01':(rx(p*.5),),'head':(ry(y)@rx(p*.5),)}
    L=[{**sit,**arms((.25,-1,.25),(-.25,-.35,1),(.25,-1,.25),(-.25,-.35,1)),**hd(.1,r.normal(0,.25))},{**sit,**arms((.2,-.9,.55),(-.45,.2,.8),(.2,-.9,.55),(-.45,.2,.8)),**hd(.05,r.normal(0,.3)),'spine03':(rx(.28),)},
       {**sit,**arms((.45,-.6,.6),(.05,.4,.9),(.45,-.6,.6),(.05,.4,.9)),**hd(-.05)},{**sit,**arms((.2,-.65,.65),(-.65,.5,.7),(.2,-.65,.65),(-.65,.5,.7)),**hd(-.05)},
       {**st,**arms((.16,-1,.05),(-.1,-.9,.45),(.16,-1,.05),(-.05,-1,.3)),**hd(.05,r.normal(0,.2))},{**st,**arms((.55,.9,.15),(.15,1,.05),(.55,.9,.15),(.15,1,.05)),**hd(-.25),'spine03':(rx(-.1),)},
       {**st,**arms((.35,-.7,.5),(-.1,.8,.5),(.35,1,.2),(-.05,1,.1)),**hd(-.15)},{**st,**arms((.8,.75,.1),(.4,1,0),(.8,.75,.1),(.4,1,.0)),**hd(-.25),'lowerleg01.L':A(.05,-.9,-.5),'lowerleg01.R':A(-.05,-1,-.25)},
       {**st,**arms((.8,.15,.45),(-.75,.55,-.1),(.8,.15,.45),(-.75,.55,-.1)),**hd(.15)},{**st,**arms((.2,-.9,.3),(-.3,.1,.9),(.3,-.1,.95),(-.3,.95,.3)),**hd(0)}]
    return L[:NF]
IMG=[np.zeros((CH*NF,CW*NP,4),np.float32) for _ in range(3)]
for fr in range(NF):
    bpy.ops.wm.read_factory_settings(use_empty=True); sc=bpy.context.scene
    for i,(v0,c) in enumerate(people):
        v,H=pose(v0,poses(i)[fr]); 
        top=(wTorso>.5)&(wHead<.3)&(wNeck<.45); 
        if c['long']: top|=(wFore>.45)&(wHand<.4)
        else: top&=~((wUp>.6)&(np.linalg.norm(v-H['lowerarm01.L'],axis=1)<.09))&~((wUp>.6)&(np.linalg.norm(v-H['lowerarm01.R'],axis=1)<.09))
        knee=(np.minimum(np.linalg.norm(v-H['lowerleg01.L'],axis=1),np.linalg.norm(v-H['lowerleg01.R'],axis=1))<.06); low=(wLeg>.5)&(wFoot<.5)&~top; shin=wsum('lowerleg')>.5
        if c['shorts']: low&=~(shin|knee)
        shoe=wFoot>=.5; cl=top|low; v=lap(v,cl,10); n=vnorm(v,body); v=v+n*(np.where(top,.026,0)+np.where(low&~top,.014,0)+np.where(shoe,.014,0))[:,None]; v=lap(v,cl|shoe,2)
        head=H['head']; hy=v0[used][:,1].max(); col=np.tile(c['skin'],(len(v),1)); msk=np.zeros(len(v)); rest=v0
        # scalp hair in rest space
        hc=rest[used][rest[used][:,1]>hy-.24]; cz=(hc[:,2].max()+hc[:,2].min())/2; fz=hc[:,2].max(); hairy=(wHead>.5)&((rest[:,1]>hy-.055)|((rest[:,2]<cz+.015)&(rest[:,1]>hy-.19)))&~((rest[:,2]>fz-.05)&(rest[:,1]<hy-.05)); capy=(wHead>.5)&(rest[:,1]>hy-.085)
        if c['cap']: v=v+n*np.where(capy,.018,0)[:,None]; bill=capy&(rest[:,2]>fz-.045)&(rest[:,1]<hy-.05); v[bill]+=np.array([0,-.005,.07])
        col[hairy]=c['hair']; v=v+n*np.where(hairy&~capy,.016,0)[:,None]
        if c['cap']: col[capy]=[.7,.7,.7]; msk[capy]=1
        for e in('eye.L','eye.R'):
            if e in H: d=np.linalg.norm(rest-V[0]*0-rest[[sk['joints'][bones[e]['head']][0]]],axis=1); col[(d<.017)&(wHead>.3)&~hairy&~capy]*=.32
        col[top]=[.72,.72,.72]; msk[top]=1; wr=.9+.12*np.sin(v0[:,1]*70+np.sin(v0[:,0]*31)*2); col[top]*=wr[top,None]
        if c['shirt']==1: col[top&(np.abs(v0[:,0])<.045)&(v0[:,2]>0)]*=.35
        col[low&~top]=c['pants']; col[shoe]=[.5,.5,.5] if i%3 else [.05,.05,.05]
        if c['scarf']: s=((wNeck>.25)|((wTorso>.5)&(np.linalg.norm(v0-v0[sk['joints'][bones['neck01']['head']]].mean(0),axis=1)<.12)))&(wHead<.5); v=v+n*np.where(s,.03,0)[:,None]; st_=np.floor(np.arctan2(v0[:,0],v0[:,2]-.0)*3.5)%2==0; col[s]=[.8,.8,.8]; col[s&st_]=[.12,.12,.12]; msk[s]=1; 
        fs=[body]; 
        hF=hairF[np.min(v0[hairF][:,:,1],1)>hy-.42]; hc2=v0[hF].mean(1); hF=hF[~((hc2[:,2]>cz+.02)&(hc2[:,1]<hy-.045))]
        ed=np.linalg.norm(v[hF]-v[np.roll(hF,1,1)],axis=2).max(1); hF=hF[(v[hF][:,:,1].min(1)>H['head'][1]-.3)&(ed<.12)]   # posed: no strands below the shoulders, no stretched faces
        if c['longhair']: fs.append(hF); col[np.unique(hairF)]=c['hair']; msk[np.unique(hairF)]=0
        FF=np.concatenate(fs); me=bpy.data.meshes.new('p'); x=(i+.5)*1.5; y0=0 if fr!=7 else .0; Q=np.stack([v[:,0]+x,-v[:,2],v[:,1]],1); 
        if fr<4: Q[:,2]-=0
        lo=v[used][:,1].min(); Q[:,2]-=lo; me.vertices.add(len(Q)); me.vertices.foreach_set('co',Q.ravel().astype(np.float32)); me.loops.add(FF.size); me.loops.foreach_set('vertex_index',FF.ravel().astype(np.int32)); me.polygons.add(len(FF)); me.polygons.foreach_set('loop_start',np.arange(0,FF.size,4,dtype=np.int32)); me.polygons.foreach_set('use_smooth',np.ones(len(FF),bool)); me.update(calc_edges=True)
        a=me.attributes.new('col','FLOAT_COLOR','POINT'); a.data.foreach_set('color',np.concatenate([col,msk[:,None]],1).ravel().astype(np.float32)); o=bpy.data.objects.new('p',me); sc.collection.objects.link(o)
    m=bpy.data.materials.new('m'); m.use_nodes=True; nt=m.node_tree; nt.nodes.clear(); N=nt.nodes.new; at=N('ShaderNodeAttribute'); at.attribute_name='col'; ao=N('ShaderNodeAmbientOcclusion'); ao.inputs['Distance'].default_value=.35; ao.samples=6; em=N('ShaderNodeEmission'); ou=N('ShaderNodeOutputMaterial'); nt.links.new(em.outputs[0],ou.inputs[0]); geo=N('ShaderNodeNewGeometry')
    for o in sc.objects: o.data.materials.append(m)
    cam=bpy.data.cameras.new('c'); cam.type='ORTHO'; cam.ortho_scale=1.5*NP; co=bpy.data.objects.new('c',cam); sc.collection.objects.link(co); H_=CH/PPM; co.location=(.75*NP,-10,H_/2-.03); co.rotation_euler=(math.pi/2,0,0); sc.camera=co
    sc.render.engine='CYCLES'; sc.cycles.device='CPU'; sc.cycles.samples=24; sc.cycles.use_denoising=False; sc.cycles.max_bounces=0; sc.render.film_transparent=True; sc.render.resolution_x=CW*NP; sc.render.resolution_y=CH; sc.render.resolution_percentage=100; sc.render.image_settings.file_format='OPEN_EXR'; sc.render.image_settings.color_depth='32'
    for pas in range(3):
        for l in list(em.inputs['Color'].links): nt.links.remove(l)
        if pas==0: nt.links.new(at.outputs['Color'],ao.inputs['Color']); nt.links.new(ao.outputs['Color'],em.inputs['Color'])
        elif pas==1: nt.links.new(geo.outputs['Normal'],em.inputs['Color'])
        else: nt.links.new(at.outputs['Alpha'],em.inputs['Color'])
        f=tempfile.mktemp('.exr'); sc.render.filepath=f; sc.cycles.samples=24 if pas==0 else 8; bpy.ops.render.render(write_still=True); im=bpy.data.images.load(f); im.colorspace_settings.name='Non-Color'; px=np.zeros(CW*NP*CH*4,np.float32); im.pixels.foreach_get(px); os.remove(f); IMG[pas][fr*CH:(fr+1)*CH]=px.reshape(CH,CW*NP,4)[::-1]
    print('frame',fr,flush=True)
A=np.clip(IMG[0][...,3],0,1); un=lambda im: im[...,:3]/np.maximum(im[...,3:],1e-3); c=un(IMG[0]); n=un(IMG[1]); mk=un(IMG[2])[...,0]
# bleed colours outwards so mip-maps have no dark fringes
import cv2
def bleed(x,a):
    acc=x*a[...,None]; w=a.copy(); o=x.copy()
    for s in(1,2,4,8,16): b=cv2.GaussianBlur(acc,(0,0),s); bw=cv2.GaussianBlur(w,(0,0),s); f=(b/np.maximum(bw,1e-4)[...,None]); m=(a<.02)&(bw>.003)&(o.sum(-1)<=1e-3); o[m]=f[m]
    return o
c[A<.02]=0; n[A<.02]=0; c=bleed(c,A); n2=np.dstack([n[...,0],n[...,2],mk]); n2=bleed(n2,A)
srgb=lambda v: np.where(v<=.0031308,v*12.92,1.055*np.clip(v,1e-6,None)**(1/2.4)-.055); pad=lambda x: np.concatenate([x,np.zeros((2048-CH*NF,)+x.shape[1:],x.dtype)])
Image.fromarray(pad((np.dstack([srgb(np.clip(c,0,1)),A])*255+.5).astype(np.uint8)),'RGBA').save(f'{out}/crowd_c.webp',quality=84,alpha_quality=80,method=6,exact=True)
Image.fromarray(pad((np.clip(np.dstack([n2[...,0]*.5+.5,n2[...,1]*.5+.5,n2[...,2]]),0,1)*255+.5).astype(np.uint8))).save(f'{out}/crowd_n.webp',quality=82,method=6)
bg=np.full_like(c,.18); Image.fromarray((srgb(np.clip(c*A[...,None]*1.3+bg*(1-A[...,None]),0,1))*255).astype(np.uint8)).save('/tmp/crowd.png')
