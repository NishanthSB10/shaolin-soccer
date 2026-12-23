#define RANGE 6.
#ifndef AA
#define AA 1
#endif
const vec3 SUN=normalize(vec3(-.62,.48,-.72));
float h1(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float h3(vec3 p){ p=fract(p*.1031); p+=dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }
float n2(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*f*(f*(f*6.-15.)+10.); return mix(mix(h1(i),h1(i+vec2(1,0)),f.x),mix(h1(i+vec2(0,1)),h1(i+vec2(1,1)),f.x),f.y); }
float n3(vec3 p){ vec3 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(mix(h3(i),h3(i+vec3(1,0,0)),f.x),mix(h3(i+vec3(0,1,0)),h3(i+vec3(1,1,0)),f.x),f.y),mix(mix(h3(i+vec3(0,0,1)),h3(i+vec3(1,0,1)),f.x),mix(h3(i+vec3(0,1,1)),h3(i+vec3(1,1,1)),f.x),f.y),f.z); }
float f2(vec2 p){ float a=0.,w=.5; for(int i=0;i<5;i++){ a+=w*n2(p); p=mat2(1.6,1.2,-1.2,1.6)*p; w*=.5; } return a; }
float f3(vec3 p,int o){ float a=0.,w=.5; for(int i=0;i<o;i++){ a+=w*n3(p); p=p*2.03+7.1; w*=.5; } return a; }
float mapH(vec2 p){ float l=length(p); vec2 w=p+(vec2(n2(p/150.),n2(p/150.+9.))-.5)*95.; float n=n2(w/330.+3.7)*.52+n2(w/128.+1.3)*.36+n2(w/52.)*.12; float cl=smoothstep(.42,.66,n2(p/1050.+21.)); float pl=smoothstep(.545,.655,n+.05*cl); float hh=pl*(70.+cl*(170.+400.*n2(w/210.+5.)))*(.7+.5*n2(w/60.+2.)); hh+=pl*46.*(f2(p/26.)-.4); hh*=smoothstep(520.,1150.,l); float far=smoothstep(3200.,7000.,l); hh+=far*pow(f2(p/2100.+2.),1.7)*2300.*smoothstep(.30,.62,n2(p/4200.+1.7)); return hh-190.; }
vec3 atmo(vec3 d){ float mu=dot(d,SUN); float h=max(d.y,0.); vec3 z=mix(vec3(1.25,.62,.26),vec3(.60,.52,.50),smoothstep(0.,.18,h)); z=mix(z,vec3(.20,.33,.56),smoothstep(.08,.55,h)); z=mix(z,vec3(.10,.19,.40),smoothstep(.5,1.,h)); float az=max(dot(normalize(d.xz+1e-4),normalize(SUN.xz)),0.); z*=.62+.5*az*az; z+=vec3(1.5,.62,.18)*pow(max(mu,0.),7.)*.55+vec3(2.2,1.25,.5)*pow(max(mu,0.),60.)*.9; return z; }
vec3 cirrus(vec3 d,vec3 c){ if(d.y<.02) return c; vec2 p=d.xz/(d.y+.12)*1.4; p=mat2(.8,.6,-.6,.8)*p; float w=f2(p*vec2(.7,2.1)+f2(p*.8)*1.9); float a=smoothstep(.46,.86,w)*smoothstep(.02,.16,d.y); float mu=max(dot(d,SUN),0.); vec3 lit=mix(vec3(1.05,.55,.40),vec3(1.7,1.05,.58),pow(mu,3.)); lit=mix(lit,vec3(.95,.72,.70),smoothstep(.3,.8,d.y)); float w2=f2(p*.55+4.); float b=smoothstep(.56,.78,w2)*smoothstep(.03,.12,d.y)*.75; c=mix(c,lit*.9,a*.62); return mix(c,mix(lit*1.05,vec3(.42,.36,.46),smoothstep(.6,.9,w2)*.6),b*.6); }
float dens(vec3 p,int o){ float l=length(p.xz); float top=-66.+95.*pow(f2(p.xz/330.+3.),1.6)+30.*n2(p.xz/88.+8.)-22.*smoothstep(500.,80.,l); float v=smoothstep(top,top-26.,p.y); if(v<=0.) return 0.; float n=1.-abs(2.*f3(p*vec3(.017,.024,.017),o)-1.); return clamp(v*1.5-(1.-n)*1.25,0.,1.)*.07; }
vec3 sky(vec3 d){
  vec3 bg=cirrus(d,atmo(d)); vec3 haze=atmo(normalize(vec3(d.x,.035,d.z)))*.92; vec3 ro=vec3(0.,4.,0.); float tHit=1e9;
  if(d.y<.42){ float t=420.; float pt=t; bool hit=false; for(int i=0;i<1100;i++){ vec3 p=ro+d*t; float h=p.y-mapH(p.xz); if(h<.0015*t){ hit=true; break; } if(p.y>1100.&&d.y>0.) break; pt=t; t+=max(h*.10,.6+t*.0006); if(t>12000.) break; }
    if(hit){ float a=pt,b=t; for(int i=0;i<7;i++){ float m=(a+b)*.5; vec3 p=ro+d*m; if(p.y<mapH(p.xz)) b=m; else a=m; } t=b; tHit=t; vec3 p=ro+d*t; float e=.8+t*.0012; vec3 n=normalize(vec3(mapH(p.xz-vec2(e,0))-mapH(p.xz+vec2(e,0)),2.*e,mapH(p.xz-vec2(0,e))-mapH(p.xz+vec2(0,e))));
      float rk=f3(p*vec3(.05,.016,.05),5), cr=f3(p*vec3(.16,.03,.16),4); n=normalize(n+.55*(vec3(f3(p*.07,3),f3(p*.07+9.,3),f3(p*.07+19.,3))-.44)); vec3 alb=mix(vec3(.23,.17,.12),vec3(.46,.36,.26),rk)*(.55+.8*cr); float veg=smoothstep(.34,.62,n.y+.35*(f2(p.xz/14.)-.5)+.18*(cr-.5)); alb=mix(alb,mix(vec3(.050,.075,.028),vec3(.13,.14,.045),f2(p.xz/9.)),veg*.92);
      float sh=1.,st=6.; for(int i=0;i<26;i++){ vec3 q=p+n*2.+SUN*st; float hh=q.y-mapH(q.xz); sh=min(sh,clamp(.5+hh*7./st,0.,1.)); if(sh<=.01) break; st+=max(6.,hh*.5); if(st>1100.) break; }
      float nl=max(dot(n,SUN),0.); vec3 c=alb*(vec3(4.6,2.75,1.35)*nl*sh+vec3(.42,.46,.62)*(.55+.45*n.y)*(.55+.6*cr)+haze*.22); float rim=pow(1.-max(dot(n,-d),0.),3.); c+=haze*rim*.10*sh; float f=1.-exp(-pow(t/3600.,1.2)); f=max(f,.0); bg=mix(c,haze,f); } }
  // sea of clouds
  if(d.y<.06){ float t0=d.y<-.0001?max(0.,(ro.y+2.)/-d.y):1e9; float yT=2.; vec3 L=vec3(0.); float T=1.; if(t0<1e8||d.y<.05){ float t=d.y<-.001?(ro.y-yT)/-d.y:60.; t=d.y<-.001?max(40.,(ro.y-30.)/-d.y):40.; float tEnd=min(tHit,9000.); float mu=dot(d,SUN); float ph=.55+.9*pow(max(mu,0.),4.)+1.6*pow(max(mu,0.),24.); t*=1.+.012*h1(d.xz*917.);
      for(int i=0;i<460;i++){ if(t>tEnd||T<.02) break; vec3 p=ro+d*t; float dt=max(3.6,t*.013); if(p.y<-150.){ break; } float de=dens(p,5); if(de>.0004){ float s=0.; for(int k=1;k<=4;k++) s+=dens(p+SUN*float(k*k)*4.,3)*float(2*k-1)*4.; float li=exp(-s*.9)*.75+exp(-s*.22)*.25; float pw=1.-exp(-de*60.); vec3 c=vec3(2.35,1.30,.66)*li*ph*mix(.45,1.,pw)+vec3(.25,.25,.36)*(.62+.38*smoothstep(-110.,-15.,p.y)); float f=1.-exp(-pow(t/5200.,1.3)); c=mix(c,haze*1.02,f); float a=1.-exp(-de*dt); L+=T*a*c; T*=1.-a; } t+=dt; }
      if(d.y<-.02) { vec3 under=mix(vec3(.62,.50,.50),haze,.5); bg=tHit<1e8?bg:mix(under,haze,smoothstep(-.12,-.02,d.y)); }
      bg=L+T*bg; } }
  // low valley haze ties everything to the horizon
  float hz=exp(-abs(d.y+.005)*26.)*.38; bg=mix(bg,haze,hz*(tHit<900.?.45:1.));
  return max(bg,vec3(0.));
}
