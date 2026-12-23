/** Fullscreen shaders of the post pipeline. All passes honour uS (used part of the target) so the resolution can change every frame without reallocating. */
export const FS_VERT = /* glsl */`
uniform vec2 uS; varying vec2 vUv; varying vec2 vN;
void main(){ vN = position.xy*.5+.5; vUv = vN*uS; gl_Position = vec4(position.xy,0.,1.); }`;

export const BLOOM_DOWN = /* glsl */`
precision highp float; uniform sampler2D tMap; uniform vec2 uTexel, uMax; uniform vec3 uThr; varying vec2 vUv;
vec3 S(vec2 o){ return min(texture2D(tMap, min(vUv+o*uTexel, uMax)).rgb, vec3(64.)); }
#ifdef FIRST
vec3 P(vec3 c){ float l = max(c.r,max(c.g,c.b)); float s = clamp(l-uThr.x+uThr.y,0.,2.*uThr.y); s = s*s/(4.*uThr.y+1e-4); c *= max(s,l-uThr.x)/max(l,1e-4); return c; }
vec3 K(vec3 c){ return c/(1.+max(c.r,max(c.g,c.b))*.12); }          // tame fireflies
#else
#define P(x) (x)
#define K(x) (x)
#endif
void main(){
  vec3 a=K(S(vec2(-1,-1))),b=K(S(vec2(1,-1))),c=K(S(vec2(-1,1))),d=K(S(vec2(1,1)));
  vec3 e=K(S(vec2(-2,-2))),f=K(S(vec2(0,-2))),g=K(S(vec2(2,-2))),h=K(S(vec2(-2,0))),i=K(S(vec2(0,0))),j=K(S(vec2(2,0))),k=K(S(vec2(-2,2))),l=K(S(vec2(0,2))),m=K(S(vec2(2,2)));
  vec3 o=(a+b+c+d)*.125+(e+g+k+m)*.03125+(f+h+j+l)*.0625+i*.125;
  gl_FragColor = vec4(max(P(o),0.),1.);
}`;
export const BLOOM_UP = /* glsl */`
precision highp float; uniform sampler2D tMap; uniform vec2 uTexel, uMax; uniform float uK; varying vec2 vUv;
vec3 S(vec2 o){ return texture2D(tMap, min(vUv+o*uTexel, uMax)).rgb; }
void main(){ vec3 c=S(vec2(0))*4.+(S(vec2(1,0))+S(vec2(-1,0))+S(vec2(0,1))+S(vec2(0,-1)))*2.+S(vec2(1,1))+S(vec2(-1,1))+S(vec2(1,-1))+S(vec2(-1,-1)); gl_FragColor=vec4(c*(uK/16.),1.); }`;

/** Half-res ambient occlusion from depth only; normals reconstructed. uProj = (P00, P11, P22, P23). */
export const AO = /* glsl */`
precision highp float; uniform highp sampler2D tDepth; uniform vec2 uMax, uFull; uniform vec4 uProj; uniform float uRadius; varying vec2 vUv; varying vec2 vN;
float Z(vec2 uv){ float d=texture2D(tDepth,min(uv,uMax)).x*2.-1.; return uProj.w/(d+uProj.z); }
vec3 V(vec2 n,float z){ return vec3((n*2.-1.)/uProj.xy*z,-z); }
void main(){
  float z=Z(vUv); if(z>90.){ gl_FragColor=vec4(1.,z*.01,0.,1.); return; }
  vec2 px=1./uFull, s=vUv/max(vN,1e-5); vec3 p=V(vN,z);
  float zr=Z(vUv+vec2(px.x*s.x,0)),zl=Z(vUv-vec2(px.x*s.x,0)),zu=Z(vUv+vec2(0,px.y*s.y)),zd=Z(vUv-vec2(0,px.y*s.y));
  vec3 dx=abs(zr-z)<abs(zl-z)?V(vN+vec2(px.x,0),zr)-p:p-V(vN-vec2(px.x,0),zl);
  vec3 dy=abs(zu-z)<abs(zd-z)?V(vN+vec2(0,px.y),zu)-p:p-V(vN-vec2(0,px.y),zd);
  vec3 n=normalize(cross(dx,dy));
  float r=uRadius*uProj.y*.5/z; r=min(r,.22); if(r<px.y*1.5){ gl_FragColor=vec4(1.,z*.01,0.,1.); return; }
  float a=0., ph=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))*6.2831853;
  for(int i=0;i<TAPS;i++){
    float t=(float(i)+.5)/float(TAPS), th=ph+float(i)*2.3999632; vec2 o=vec2(cos(th)*uProj.x/uProj.y,sin(th))*r*t;
    vec2 q=clamp(vN+o,0.,1.); float zq=Z(q*s); vec3 d=V(q,zq)-p; float dd=dot(d,d);
    a+=max(0.,dot(d,n)-.003*z-.008)/(dd+.004)*max(0.,1.-dd/(uRadius*uRadius*1.6));
  }
  gl_FragColor=vec4(clamp(1.-a*uRadius*1.7/float(TAPS),0.,1.),z*.01,0.,1.);
}`;
export const AO_BLUR = /* glsl */`
precision highp float; uniform sampler2D tMap; uniform vec2 uTexel,uMax; varying vec2 vUv;
void main(){ vec2 c=texture2D(tMap,vUv).rg; float s=c.r*1.5,w=1.5; for(int i=-3;i<=3;i++){ if(i==0) continue; vec2 t=texture2D(tMap,clamp(vUv+uTexel*float(i),vec2(0.),uMax)).rg; float k=max(0.,1.-abs(t.g-c.g)/(c.g*.03+.0004)); s+=t.r*k; w+=k; } gl_FragColor=vec4(s/w,c.g,0.,1.); }`;

/** Everything else in ONE pass: distortion, blur, bloom, AO, exposure, AgX, grade, vignette, grain, flash. */
export const UBER = /* glsl */`
precision highp float; precision highp sampler2D;
uniform sampler2D tMap,tBloom,tAO; uniform vec2 uS,uMax,uTexel,uBS,uBMax,uAS; uniform float uTime,uExposure,uBloom,uSat,uContrast,uVig,uGrain,uSharp,uAspect,uSlow;
uniform vec3 uTint; uniform vec4 uFlash;
uniform vec4 uWave[4]; uniform float uWaveA[4]; uniform vec2 uBlur; /* x radial blur, y speed */ uniform float uChroma;
uniform vec4 uDis[4]; /* centre.xy, radius (screen heights), heat */ uniform vec2 uDisB[4]; /* bend, swirl */
varying vec2 vUv; varying vec2 vN;
vec3 T(vec2 n){ return texture2D(tMap,min(n*uS,uMax)).rgb; }
float hash(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
vec3 agxC(vec3 x){ vec3 x2=x*x,x4=x2*x2; return 15.5*x4*x2-40.14*x4*x+31.96*x4-6.868*x2*x+.4298*x2+.1191*x-.00232; }
vec3 agx(vec3 c){
  const mat3 M=mat3(.842479062253094,.0423282422610123,.0423756549057051,.0784335999999992,.878468636469772,.0784336,.0792237451477643,.0791661274605434,.879142973793104);
  const mat3 I=mat3(1.19687900512017,-.0528968517574562,-.0529716355144438,-.0980208811401368,1.15190312990417,-.0980434501171241,-.0990297440797205,-.0989611768448433,1.15107367264116);
  c=M*max(c,1e-10); c=clamp((log2(c)+12.47393)/(12.47393+4.026069),0.,1.); c=agxC(c);
  c=pow(max(c,0.),vec3(1.+.22*uContrast)); c=mix(vec3(dot(c,vec3(.2126,.7152,.0722))),c,uSat);
  return clamp(I*c,0.,1.);
}
void main(){
  vec2 n=vN; vec3 c;
#ifdef DIST
  vec2 off=vec2(0.); float rim=0.;
  for(int i=0;i<4;i++){ if(uWaveA[i]<=0.) continue; vec2 d=n-uWave[i].xy; d.x*=uAspect; float l=length(d),R=uWave[i].z,w=uWave[i].w; float k=(l-R)/w; float g=exp(-k*k)*uWaveA[i]; off-=normalize(d+1e-5)*vec2(1./uAspect,1.)*g*(k*.9-.35)*.055; rim+=g; }
  float disp=length(off);
#ifdef LOCAL
  for(int i=0;i<4;i++){ float R=uDis[i].z; if(R<=0.) continue; vec2 d=n-uDis[i].xy; d.x*=uAspect; float l=length(d)/R; if(l>=1.) continue; float f=1.-l*l; f*=f;
    vec2 h=vec2(sin(d.y/R*9.-uTime*11.+sin(d.x/R*7.+uTime*3.)*1.6),cos(d.x/R*8.+uTime*7.+sin(d.y/R*6.-uTime*9.)*1.3));
    float an=uDisB[i].y*f, cs=cos(an), sn=sin(an); vec2 q=mat2(cs,sn,-sn,cs)*d*(1.+uDisB[i].x*f*.8)+h*uDis[i].w*f*R*.045;
    off+=(q-d)*vec2(1./uAspect,1.); }
#endif
  n=clamp(n+off,0.,1.);
  vec2 ct=n-.5; float r2=dot(ct,ct); float am=uBlur.x*smoothstep(0.,.35,r2)*.16+uBlur.y*smoothstep(.06,.5,r2)*.085; vec2 ch=ct*(uChroma*.022*(.3+r2*2.)+disp*.12);
  float j=hash(gl_FragCoord.xy+fract(uTime)*71.);
  if(am>.0008){ c=vec3(0.); for(int i=0;i<BLUR_TAPS;i++){ float t=(float(i)+j)/float(BLUR_TAPS); vec2 q=n-ct*am*t; vec3 a=T(q); if(uChroma>.01){ a.r=T(q-ch).r; a.b=T(q+ch).b; } c+=min(a,vec3(24.)); } c/=float(BLUR_TAPS); }
  else { c=T(n); c.r=T(n-ch).r; c.b=T(n+ch).b; }
  c+=rim*vec3(.05,.06,.07);
#else
  c=T(n);
#endif
#ifdef SHARP
  vec2 tx=uTexel/uS; vec3 s1=T(n+vec2(tx.x,0)),s2=T(n-vec2(tx.x,0)),s3=T(n+vec2(0,tx.y)),s4=T(n-vec2(0,tx.y));
  { vec3 lo=min(min(s1,s2),min(s3,s4)),hi=max(max(s1,s2),max(s3,s4)); vec3 a=(s1+s2+s3+s4)*.25; vec3 q=c+(c-a)*uSharp; c=clamp(q,min(lo,c),max(hi,c)); }
#endif
#ifdef USE_AO
  { float ao=texture2D(tAO,min(n*uAS,uAS)).r; float l=max(c.r,max(c.g,c.b)); c*=mix(ao,1.,smoothstep(1.2,5.,l)); }
#endif
  vec3 b=texture2D(tBloom,min(n*uBS,uBMax)).rgb; c+=b*uBloom;
  vec2 v=vN-.5; v.x*=mix(1.,uAspect,.35); float vg=1.-(uVig+uSlow*.35)*smoothstep(.12,.95,dot(v,v)*2.2);
  c*=uExposure*vg*uTint;
  c=mix(c,vec3(dot(c,vec3(.2126,.7152,.0722)))*vec3(.92,.98,1.1),uSlow*.38);
  c+=uFlash.rgb*uFlash.a*2.2;
  c=agx(c);
  c=mix(c,uFlash.rgb,uFlash.a*uFlash.a*.55);
  float g=hash(gl_FragCoord.xy+fract(uTime*7.31)*vec2(311.,173.))+hash(gl_FragCoord.xy*1.37+fract(uTime*3.17)*vec2(97.,211.))-1.;
  c+=g*(uGrain*(.35+.65*(1.-dot(c,vec3(.333))))+.004);
  gl_FragColor=vec4(c,dot(c,vec3(.299,.587,.114)));
}`;

/** Compact FXAA 3.11 (quality path) + upscale for low/medium, where MSAA would cost too much. */
export const FXAA = /* glsl */`
precision highp float; uniform sampler2D tMap; uniform vec2 uTexel,uMax; varying vec2 vUv;
vec4 S(vec2 u){ return texture2D(tMap,min(u,uMax)); } float L(vec2 u){ return S(u).a; }
void main(){
  vec4 m=S(vUv); vec2 t=uTexel; float M=m.a,N=L(vUv+vec2(0,t.y)),So=L(vUv-vec2(0,t.y)),E=L(vUv+vec2(t.x,0)),W=L(vUv-vec2(t.x,0));
  float hi=max(M,max(max(N,So),max(E,W))),lo=min(M,min(min(N,So),min(E,W))),rg=hi-lo; if(rg<max(.035,hi*.11)){ gl_FragColor=vec4(m.rgb,1.); return; }
  float NW=L(vUv+vec2(-t.x,t.y)),NE=L(vUv+t),SW=L(vUv-t),SE=L(vUv+vec2(t.x,-t.y));
  float sub=clamp(abs((2.*(N+So+E+W)+NW+NE+SW+SE)/12.-M)/rg,0.,1.); sub=sub*sub*(3.-2.*sub); sub=sub*sub*.6;
  bool hz=abs(NW+SW-2.*W)+2.*abs(N+So-2.*M)+abs(NE+SE-2.*E)>=abs(NW+NE-2.*N)+2.*abs(W+E-2.*M)+abs(SW+SE-2.*So);
  float a=hz?N:E,b=hz?So:W,st=hz?t.y:t.x,ga=abs(a-M),gb=abs(b-M),g=max(ga,gb)*.25,la; if(ga>=gb) la=.5*(a+M); else { la=.5*(b+M); st=-st; }
  vec2 e=vUv,d=hz?vec2(t.x,0):vec2(0,t.y); if(hz) e.y+=st*.5; else e.x+=st*.5;
  float dp=0.,dn=0.,lp=0.,ln=0.; bool pd=false,nd=false; float q=1.;
  for(int i=0;i<8;i++){ q=i<3?1.:(i<6?2.:4.); if(!pd){ dp+=q; lp=L(e+d*dp)-la; pd=abs(lp)>=g; } if(!nd){ dn+=q; ln=L(e-d*dn)-la; nd=abs(ln)>=g; } if(pd&&nd) break; }
  float dm=min(dp,dn),sp=dp+dn; bool ok=((dp<dn?lp:ln)<0.)!=((M-la)<0.); float f=max(ok?.5-dm/sp:0.,sub);
  vec2 u=vUv; if(hz) u.y+=f*st; else u.x+=f*st; gl_FragColor=vec4(S(u).rgb,1.);
}`;
