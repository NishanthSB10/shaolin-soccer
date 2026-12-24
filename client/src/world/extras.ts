/** Live dressing shared by all stadiums: floodlight glow + shafts, scoreboards, flags, tifo cloth, sky dome. */
import * as THREE from 'three';
import type { ArenaMeta } from './arena';
const fogU = () => THREE.UniformsUtils.clone(THREE.UniformsLib.fog);

/** banks: [x,y,z, dx,dy,dz] */
export class Floods {
  group = new THREE.Group(); private shafts: THREE.Mesh; private U = { uCol: { value: new THREE.Color() }, uT: { value: 0 }, uK: { value: 1 } };
  constructor(banks: number[][], color: string, glow: number, private shaft: number, size = 9, len = 30) {
    this.U.uCol.value.set(color); const mk = (vs: string, fs: string, k: number) => { const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.setAttribute('iP', new THREE.InstancedBufferAttribute(new Float32Array(banks.flatMap(b => b.slice(0, 3))), 3)); g.setAttribute('iD', new THREE.InstancedBufferAttribute(new Float32Array(banks.flatMap(b => b.slice(3, 6))), 3)); g.instanceCount = banks.length;
      const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: { uCol: this.U.uCol, uT: this.U.uT, uK: { value: k } }, vertexShader: vs, fragmentShader: fs, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide })); m.frustumCulled = false; m.renderOrder = 10; this.group.add(m); return m; };
    mk(`attribute vec3 iP,iD; varying vec2 v; varying float vI; void main(){ v=position.xy; vec3 to=cameraPosition-iP; float f=dot(normalize(to),iD); vI=.16+.84*smoothstep(-.1,.95,f); vec4 p=viewMatrix*vec4(iP+iD*.6,1.); p.xy+=position.xy*vec2(1.9,1.)*${size.toFixed(1)}*(.55+.6*vI); p.z+=1.2; gl_Position=projectionMatrix*p; }`,
      'varying vec2 v; varying float vI; uniform vec3 uCol; uniform float uK; void main(){ vec2 q=v*vec2(1.9,1.); float d=length(q); float a=exp(-d*3.4)*.55+exp(-d*11.)*2.6+exp(-abs(v.y)*42.)*exp(-abs(v.x)*3.)*.55; a*=smoothstep(1.,.55,max(abs(v.x),abs(v.y))); gl_FragColor=vec4(uCol*a*uK*vI*vI,1.); }', glow).name = 'floodGlow';
    this.shafts = mk(`attribute vec3 iP,iD; varying vec2 v; varying float vF; void main(){ v=position.xy; float t=position.y*.5+.5; vec3 c=iP+iD*t*${len.toFixed(1)}; vec3 V=normalize(cameraPosition-c); vec3 s=normalize(cross(iD,V)); float w=2.4+t*7.5; vF=1.-pow(abs(dot(V,iD)),3.); c+=s*position.x*w; gl_Position=projectionMatrix*viewMatrix*vec4(c,1.); }`,
      'varying vec2 v; varying float vF; uniform vec3 uCol; uniform float uK,uT; void main(){ float t=clamp(v.y*.5+.5,0.,1.); float a=exp(-v.x*v.x*4.5)*(1.-t)*(1.-t)*smoothstep(0.,.05,t); a*=.85+.15*sin(v.x*9.+uT*.3+gl_FragCoord.y*.002); gl_FragColor=vec4(uCol*a*uK*vF,1.); }', shaft); this.shafts.name = 'shafts';
  }
  setHQ(on: boolean) { this.shafts.visible = on && this.shaft > 0; if (this.shaft <= 0) this.shafts.userData.warm = false; }
  update(t: number) { this.U.uT.value = t; }
}

/** scoreboard screens: redrawn only when the text changes */
export class Screens {
  group = new THREE.Group(); private c = document.createElement('canvas'); private x: CanvasRenderingContext2D; private t: THREE.CanvasTexture; private key = ''; private goalUntil = 0; private U;
  constructor(meta: ArenaMeta['screens'], gain: number, private pal: { a: string; b: string; accent: string }) {
    this.c.width = 1024; this.c.height = 384; this.x = this.c.getContext('2d')!; this.t = new THREE.CanvasTexture(this.c); this.t.colorSpace = THREE.SRGBColorSpace; this.t.anisotropy = 8; this.U = { tS: { value: this.t }, uGain: { value: gain }, uT: { value: 0 } };
    const m = new THREE.ShaderMaterial({ uniforms: { ...fogU(), ...this.U }, fog: true, vertexShader: '#include <fog_pars_vertex>\nvarying vec2 vU; void main(){ vU=uv; vec4 mvPosition=modelViewMatrix*vec4(position,1.); gl_Position=projectionMatrix*mvPosition;\n#include <fog_vertex>\n}', fragmentShader: '#include <common>\n#include <fog_pars_fragment>\nuniform sampler2D tS; uniform float uGain,uT; varying vec2 vU; void main(){ vec3 c=texture2D(tS,vU).rgb; vec2 p=vU*vec2(512.,192.); vec2 g=abs(fract(p)-.5); float n=clamp(1.4-max(fwidth(p.x),fwidth(p.y))*2.2,0.,1.); c*=mix(1.,smoothstep(.5,.3,max(g.x,g.y))*1.35+.1,n); c*=1.+.05*sin(vU.y*40.-uT*6.); gl_FragColor=vec4(c*uGain+.01,1.);\n#include <fog_fragment>\n}' });
    for (const s of meta) { const g = new THREE.PlaneGeometry(s.w, s.h), o = new THREE.Mesh(g, m), X = new THREE.Vector3(...s.x), Y = new THREE.Vector3(...s.y); o.matrixAutoUpdate = false; o.matrix.makeBasis(X, Y, new THREE.Vector3().crossVectors(X, Y)).setPosition(s.c[0], s.c[1], s.c[2]); o.matrixWorldNeedsUpdate = true; o.name = 'screen'; this.group.add(o); }
    this.set([0, 0], 240, ['HOME', 'AWAY'], 0);
  }
  private by = 0; goal(t: number, team = 0) { this.by = team; this.goalUntil = t + 5; this.key = ''; }
  private last: [[number, number], number, [string, string]] = [[0, 0], 0, ['', '']];
  set(s: [number, number], clock: number, n: [string, string], t: number) {
    this.last[0][0] = s[0]; this.last[0][1] = s[1]; this.last[1] = clock; this.last[2] = n;
    const g = t < this.goalUntil, sec = Math.max(0, Math.ceil(clock)), k = `${s[0]}|${s[1]}|${g ? 'G' + (Math.floor(t * 3) & 1) : sec}|${n[0]}|${n[1]}`; if (k === this.key) return; this.key = k; const x = this.x, W = 1024, H = 384, P = this.pal;
    const bg = x.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, '#0a0d14'); bg.addColorStop(1, '#141a26'); x.fillStyle = bg; x.fillRect(0, 0, W, H); x.textAlign = 'center'; x.textBaseline = 'middle';
    if (g) { x.fillStyle = Math.floor(t * 3) & 1 ? P.accent : '#fff'; x.fillRect(0, 0, W, H); x.fillStyle = Math.floor(t * 3) & 1 ? '#120404' : this.by ? P.b : P.a; x.font = '900 300px Impact, "Arial Black", sans-serif'; x.fillText('GOAL!', W / 2, H / 2 + 16); }
    else {
      for (const [i, c] of [[0, P.a], [1, P.b]] as const) { const gx = i ? W - 330 : 0, lg = x.createLinearGradient(gx, 0, gx + 330, 0); lg.addColorStop(i, c); lg.addColorStop(1 - i, 'rgba(10,13,20,0)'); x.fillStyle = lg; x.fillRect(gx, 84, 330, 220); }
      x.fillStyle = P.accent; x.fillRect(0, 74, W, 5); x.fillRect(0, 306, W, 5); x.fillStyle = '#fff'; x.font = '900 230px Impact, "Arial Black", sans-serif'; x.fillText(String(s[0]), 390, 204); x.fillText(String(s[1]), 634, 204); x.fillStyle = P.accent; x.fillRect(494, 178, 36, 14); x.fillRect(494, 214, 36, 14);
      x.fillStyle = '#fff'; const name = (q: string, cx: number) => { const w = q.toUpperCase().split(' '), L = w.length > 1 ? [w.slice(0, -1).join(' '), w[w.length - 1]] : w; let z = 58; do { x.font = `900 ${z}px "Arial Black", Impact, sans-serif`; z -= 2; } while (z > 18 && L.some(l => x.measureText(l).width > 262)); L.forEach((l, i) => x.fillText(l, cx, 196 + (i - (L.length - 1) / 2) * 64)); }; name(n[0], 158); name(n[1], W - 158); x.font = '900 62px Impact, "Arial Black", sans-serif'; x.fillStyle = P.accent; x.fillText(`${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`, W / 2, 38); x.fillStyle = '#9fb2cc'; x.font = '700 40px Arial, sans-serif'; x.fillText('DRAGON STRIKE LEAGUE', W / 2, 348);
    }
    this.t.needsUpdate = true;
  }
  update(t: number) { this.U.uT.value = t; if (this.goalUntil > 0) { this.set(this.last[0], this.last[1], this.last[2], t); if (t > this.goalUntil) this.goalUntil = 0; } }   // GOAL! blinks by itself, then the score returns
  dispose() { this.t.dispose(); }
}

/** waving supporters' flags, one instanced draw. items: x,y,z, light, team(0/1), size, phase */
export function makeFlags(items: number[][], colors: [string, string, string, string], U: { uT: THREE.IUniform; uEx: THREE.IUniform; uGain: THREE.IUniform }): THREE.Mesh {
  const g = new THREE.InstancedBufferGeometry(), nx = 9, P: number[] = [], I: number[] = []; for (let j = 0; j < 2; j++) for (let i = 0; i <= nx; i++) P.push(i / nx, j, 0); for (let i = 0; i < nx; i++) I.push(i, i + 1, i + nx + 2, i, i + nx + 2, i + nx + 1); const o = P.length / 3; P.push(-.02, -1.35, 1, .012, -1.35, 1, .012, 1.03, 1, -.02, 1.03, 1); I.push(o, o + 1, o + 2, o, o + 2, o + 3);
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(I); g.setAttribute('iA', new THREE.InstancedBufferAttribute(new Float32Array(items.flatMap(a => a.slice(0, 4))), 4)); g.setAttribute('iB', new THREE.InstancedBufferAttribute(new Float32Array(items.flatMap(a => a.slice(4, 7))), 3)); g.instanceCount = items.length;
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ side: THREE.DoubleSide, fog: true, uniforms: { ...fogU(), ...U, uC: { value: colors.map(c => new THREE.Color(c)) } },
    vertexShader: `#include <fog_pars_vertex>
attribute vec4 iA; attribute vec3 iB; uniform float uT; uniform vec3 uEx; varying vec2 v; varying float vS,vK,vP; void main(){ float ex=iB.x<.5?uEx.y:uEx.z; v=position.xy; vP=position.z; float t=uT*(1.6+ex*2.2)+iB.z; float sw=sin(t)*(.35+.55*ex); vec3 to=normalize(vec3(cameraPosition.x-iA.x,0.,cameraPosition.z-iA.z)); vec3 r=vec3(to.z,0.,-to.x); vec2 q=vec2(position.x*1.5,position.y+1.55+ex*.35); float w=position.x*sin(t*2.3-position.x*6.+position.y)*.16; q.y+=w*.6-position.x*position.x*.12; float c=cos(sw),s=sin(sw); q=vec2(q.x*c-q.y*s,q.x*s+q.y*c)*iB.y; vS=.75+cos(t*2.3-position.x*6.+position.y)*.32*(1.-vP); vK=iA.w; v.x+=iB.x*10.;
 vec3 p=iA.xyz+r*q.x+vec3(0.,q.y,0.)+to*(w+.3); vec4 mvPosition=viewMatrix*vec4(p,1.); gl_Position=projectionMatrix*mvPosition;
#include <fog_vertex>
}`,
    fragmentShader: `#include <common>
#include <fog_pars_fragment>
uniform vec3 uC[4]; uniform float uGain; varying vec2 v; varying float vS,vK,vP; void main(){ float tm=step(5.,v.x); vec2 u=vec2(v.x-tm*10.,v.y); vec3 a=tm<.5?uC[0]:uC[2],b=tm<.5?uC[1]:uC[3]; float ch=fract(u.x*2.2-abs(u.y-.5)*1.5+tm*.35); float k=step(ch,.30)*step(.12,u.x)*step(u.x,.93); k=max(k,step(.45,abs(u.y-.5))); vec3 c=mix(a,b,k); if(vP>.5) c=vec3(.25); gl_FragColor=vec4(c*vS*vK*uGain,1.);
#include <fog_fragment>
}` })); m.frustumCulled = false; m.name = 'flags'; return m;
}

/** big supporter banner draped over seats: centre, axes, size, light */
export function makeTifo(map: THREE.Texture, q: { c: number[]; x: number[]; y: number[]; w: number; h: number; k: number }, uT: THREE.IUniform, uGain: THREE.IUniform): THREE.Mesh {
  const g = new THREE.PlaneGeometry(1, 1, 24, 12), X = new THREE.Vector3(...q.x), Y = new THREE.Vector3(...q.y), Z = new THREE.Vector3().crossVectors(X, Y);
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ side: THREE.DoubleSide, fog: true, uniforms: { ...fogU(), tM: { value: map }, uT, uGain, uK: { value: q.k }, uS: { value: new THREE.Vector2(q.w, q.h) } }, vertexShader: `#include <fog_pars_vertex>
uniform float uT; uniform vec2 uS; varying vec2 v; varying float vS; void main(){ v=uv; vec2 p=position.xy*uS; float a=sin(p.x*.9+uT*1.7+sin(p.y*.7)*1.3),b=sin(p.y*1.4-uT*1.1+p.x*.3); vS=.86+.14*a*b+.1*cos(p.x*.9+uT*1.7); vec4 mvPosition=modelViewMatrix*vec4(p,(a+b)*.16,1.); gl_Position=projectionMatrix*mvPosition;
#include <fog_vertex>
}`, fragmentShader: `#include <common>
#include <fog_pars_fragment>
uniform sampler2D tM; uniform float uK,uGain; varying vec2 v; varying float vS; void main(){ vec4 c=texture2D(tM,v); if(c.a<.4) discard; gl_FragColor=vec4(c.rgb*vS*uK*uGain,1.);
#include <fog_fragment>
}` })); m.matrixAutoUpdate = false; m.matrix.makeBasis(X, Y, Z).setPosition(q.c[0], q.c[1], q.c[2]); m.name = 'tifo'; return m;
}

/** night dome for the bowl: city-lit cloud deck, a few stars */
export function nightSky(noise: THREE.Texture, uT: THREE.IUniform): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 16), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, uniforms: { uN: { value: noise }, uT }, vertexShader: 'varying vec3 d; void main(){ d=position; gl_Position=projectionMatrix*viewMatrix*vec4(position+cameraPosition,1.); }',
    fragmentShader: 'varying vec3 d; uniform sampler2D uN; uniform float uT; void main(){ vec3 r=normalize(d); float h=max(r.y,.02); vec2 p=r.xz/(h+.18); float n=texture2D(uN,p*.11+uT*.0006).r*.6+texture2D(uN,p*.31-uT*.0009).g*.4; float c=smoothstep(.38,.72,n); vec3 s=mix(vec3(.030,.034,.055),vec3(.004,.008,.022),smoothstep(0.,.7,h)); s+=c*mix(vec3(.10,.062,.055),vec3(.030,.030,.045),smoothstep(0.,.6,h)); vec2 q=floor(r.xz/(1.+r.y)*380.); float st=fract(sin(dot(q,vec2(12.98,78.23)))*43758.5); s+=step(.9985,st)*(1.-c)*vec3(.5,.55,.7)*fract(st*7919.); gl_FragColor=vec4(s,1.); }' }));
  m.frustumCulled = false; m.renderOrder = -10; m.name = 'sky'; return m;
}
/** panorama rendered offline (sqrt-encoded, scaled) with a live sun disc */
export function panoSky(map: THREE.Texture, range: number, sun: { dir: THREE.Vector3; color: THREE.Color } | null): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.SphereGeometry(1500, 48, 24), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, uniforms: { tP: { value: map }, uR: { value: range }, uS: { value: sun?.dir ?? new THREE.Vector3(0, -1, 0) }, uSC: { value: sun?.color ?? new THREE.Color(0, 0, 0) } }, vertexShader: 'varying vec3 d; void main(){ d=position; gl_Position=projectionMatrix*viewMatrix*vec4(position+cameraPosition,1.); }',
    fragmentShader: '#include <common>\nvarying vec3 d; uniform sampler2D tP; uniform float uR; uniform vec3 uS,uSC; void main(){ vec3 r=normalize(d); float u=atan(r.z,r.x)*.15915494+.5; vec2 dx=dFdx(r.xz),dy=dFdy(r.xz); vec2 q=vec2(u,acos(clamp(r.y,-1.,1.))*.31830989); vec3 c=textureLod(tP,vec2(q.x,1.-q.y),0.).rgb; c=c*c*uR; float m=dot(r,uS); c+=uSC*(smoothstep(.99990,.99996,m)*60.+exp((m-1.)*700.)*2.6+exp((m-1.)*60.)*.3); gl_FragColor=vec4(c,1.); }' }));
  m.frustumCulled = false; m.renderOrder = -10; m.name = 'sky'; return m;
}

/** neon signs: every sign of the stadium in one draw; [c3, x3, y3, w, h, cell] */
export function makeSigns(list: number[][], map: THREE.Texture, uT: THREE.IUniform): THREE.Mesh {
  const P: number[] = [], U: number[] = [], F: number[] = [], I: number[] = []; list.forEach((s, n) => { const [cx, cy, cz, xx, xy, xz, yx, yy, yz, w, h, i] = s, o = P.length / 3; for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { P.push(cx + xx * a * w / 2 + yx * b * h / 2, cy + xy * a * w / 2 + yy * b * h / 2, cz + xz * a * w / 2 + yz * b * h / 2); U.push((i % 4 + (a + 1) / 2) / 4, 1 - (Math.floor(i / 4) + (1 - b) / 2) / 4); F.push(n * .37 % 1); } I.push(o, o + 1, o + 2, o, o + 2, o + 3); });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setAttribute('aF', new THREE.Float32BufferAttribute(F, 1)); g.setIndex(I);
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ fog: true, uniforms: { ...fogU(), tM: { value: map }, uT }, vertexShader: `#include <fog_pars_vertex>
attribute float aF; uniform float uT; varying vec2 v; varying float vK; void main(){ v=uv; float t=uT*(1.+aF)+aF*40.; vK=aF>.8?(fract(sin(floor(t*13.))*437.5)>.14?1.:.25):.92+.08*sin(t*3.); vec4 mvPosition=modelViewMatrix*vec4(position,1.); gl_Position=projectionMatrix*mvPosition;
#include <fog_vertex>
}`, fragmentShader: `#include <common>
#include <fog_pars_fragment>
uniform sampler2D tM; varying vec2 v; varying float vK; void main(){ vec3 c=texture2D(tM,v).rgb; gl_FragColor=vec4(c*c*vK*5.5+c*.25*vK+.006,1.);
#include <fog_fragment>
}` })); m.name = 'signs'; return m;
}
/** night water: rippled reflection of the panorama, rain rings */
export function makeWater(o: { y: number; z: number }, pano: THREE.Texture, range: number, noise: THREE.Texture, uT: THREE.IUniform): THREE.Mesh {
  const g = new THREE.PlaneGeometry(3000, 1400).rotateX(-Math.PI / 2).translate(0, o.y, o.z - 700); const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: { tP: { value: pano }, tN: { value: noise }, uR: { value: range }, uT }, vertexShader: 'varying vec3 w; void main(){ w=position; gl_Position=projectionMatrix*viewMatrix*vec4(position,1.); }',
    fragmentShader: `varying vec3 w; uniform sampler2D tP,tN; uniform float uR,uT; vec3 P(vec3 r){ vec3 c=textureLod(tP,vec2(atan(r.z,r.x)*.15915494+.5,1.-acos(clamp(r.y,-1.,1.))*.31830989),0.).rgb; return c*c*uR; }
void main(){ vec3 V=w-cameraPosition; float d=length(V); V/=d; vec2 p=w.xz; float k=1./(1.+d*.004); vec2 a=texture2D(tN,p*.021+uT*vec2(.006,.004)).rg-.5,b=texture2D(tN,p*.083-uT*vec2(.011,.015)).gr-.5,c=texture2D(tN,p*.31+uT*vec2(.03,-.02)).rg-.5; vec2 n=(a*.5+b*.55+c*.4*k)*.55; vec3 N=normalize(vec3(n.x*.55,1.,n.y)); vec3 R=reflect(V,N); R.y=abs(R.y)*.9+.012; float f=.03+.97*pow(1.-max(-V.y,0.),4.); vec3 s=vec3(0.); for(int i=0;i<4;i++){ vec3 q=normalize(R+vec3(0.,(float(i)-1.2)*.045,0.)); q.y=max(q.y,.004); s+=P(q); } s*=.25; float gl=smoothstep(.1,.35,b.x+c.y); gl_FragColor=vec4(vec3(.004,.008,.013)+s*f*(.75+.7*gl),1.); }` })); m.name = 'water'; m.frustumCulled = false; return m;
}
