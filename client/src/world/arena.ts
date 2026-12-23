/** Loads a baked arena (.dsw from tools/world) and draws it with one PBR shader: texture-array layers, baked bounce light, environment reflections. */
import * as THREE from 'three';
import { ledMaterial, type LedUniforms } from './led';
import { ASSET, tex } from './turf';

export interface ArenaMeta { banks: number[][]; screens: { c: number[]; x: number[]; y: number[]; w: number; h: number }[]; [k: string]: any }
interface Header { verts: number; tris: number; LR: number; groups: number[][]; meta: ArenaMeta; seats?: number; attrs: Record<string, [number, number]> }
export interface ArenaData { H: Header; seats: Int16Array | null; seatC: Uint8Array | null; geos: THREE.BufferGeometry[]; led: THREE.BufferGeometry | null }

export async function loadArena(url: string): Promise<ArenaData> {
  const res = await fetch(url); if (!res.ok || !res.body) throw new Error('arena ' + url); let buf: ArrayBuffer;
  const raw = await res.arrayBuffer(), h = new Uint8Array(raw, 0, 2); if (h[0] === 0x1f && h[1] === 0x8b) buf = await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(); else buf = raw;   // some hosts gunzip on their own
  const n = new DataView(buf).getUint32(0, true), H = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n))) as Header, o = 4 + n, A = H.attrs, f32 = (k: string) => new Float32Array(buf, o + A[k][0], A[k][1]), u8 = (k: string) => new Uint8Array(buf, o + A[k][0], A[k][1]), u32 = (k: string) => new Uint32Array(buf, o + A[k][0], A[k][1]);
  const pos = new THREE.BufferAttribute(f32('pos'), 3), nor = new THREE.BufferAttribute(new Int8Array(buf, o + A.nor[0], A.nor[1]), 4), uv = new THREE.BufferAttribute(f32('uv'), 2), tint = new THREE.BufferAttribute(u8('tint'), 4, true), lit = new THREE.BufferAttribute(u8('lit'), 4, true), idx = new THREE.BufferAttribute(u32('idx'), 1);
  const geos = H.groups.map(g => { const G = new THREE.BufferGeometry(); G.setAttribute('position', pos); G.setAttribute('aN', nor); G.setAttribute('uv', uv); G.setAttribute('aT', tint); G.setAttribute('aL', lit); G.setIndex(idx); G.setDrawRange(g[0], g[1]); G.boundingBox = new THREE.Box3(new THREE.Vector3(g[2], g[3], g[4]), new THREE.Vector3(g[5], g[6], g[7])); G.boundingSphere = G.boundingBox.getBoundingSphere(new THREE.Sphere()); return G; });
  let led: THREE.BufferGeometry | null = null; if (A.ledP) { led = new THREE.BufferGeometry(); led.setAttribute('position', new THREE.BufferAttribute(f32('ledP'), 3)); led.setAttribute('uv', new THREE.BufferAttribute(f32('ledU'), 2)); led.setIndex(new THREE.BufferAttribute(u32('ledI'), 1)); }
  return { H, geos, led, seats: A.seats ? new Int16Array(buf, o + A.seats[0], A.seats[1]) : null, seatC: A.seatC ? u8('seatC') : null };
}
/** 4x4 atlas image -> 16-layer array texture with its own mip chain per layer */
async function layers(url: string, srgb: boolean): Promise<THREE.DataArrayTexture> {
  const img = await createImageBitmap(await (await fetch(url)).blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }), S = img.width / 4, gl = document.createElement('canvas').getContext('webgl2')!, o = new Uint8Array(S * S * 4 * 16);
  // read back through WebGL: a 2D canvas would premultiply and destroy colour where alpha (roughness) is low
  const t = gl.createTexture(), fb = gl.createFramebuffer(); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img); gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
  for (let i = 0; i < 16; i++) gl.readPixels((i % 4) * S, (i >> 2) * S, S, S, gl.RGBA, gl.UNSIGNED_BYTE, o, i * S * S * 4); gl.getExtension('WEBGL_lose_context')?.loseContext(); img.close();
  const a = new THREE.DataArrayTexture(o, S, S, 16); a.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; a.wrapS = a.wrapT = THREE.RepeatWrapping; a.minFilter = THREE.LinearMipmapLinearFilter; a.magFilter = THREE.LinearFilter; a.generateMipmaps = true; a.anisotropy = 8; a.needsUpdate = true; return a;
}

export class Arena {
  group = new THREE.Group(); data!: ArenaData; U = { uArr: { value: null as THREE.Texture | null }, uNrm: { value: null as THREE.Texture | null }, uEnv: { value: null as THREE.Texture | null }, uEnvLod: { value: 6 }, uEnvI: { value: 1 }, uLR: { value: 4 }, uKey: { value: new THREE.Vector3(0, 1, 0) }, uPulse: { value: new THREE.Color(0, 0, 0) }, uGain: { value: 1 }, uWetA: { value: 0 }, uT: { value: 0 }, uWinCol: { value: new THREE.Color(1, .8, .5) } };
  constructor(private led: LedUniforms) {}
  async load(file: string) {
    const [d, a, n] = await Promise.all([loadArena(ASSET + file), layers(ASSET + 'arch_c.webp', true), layers(ASSET + 'arch_n.jpg', false)]); this.data = d; this.U.uArr.value = a; this.U.uNrm.value = n; this.U.uLR.value = d.H.LR;
    const m = new THREE.ShaderMaterial({ name: 'arena', fog: true, uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...this.U },
      vertexShader: /* glsl */`#include <fog_pars_vertex>
attribute vec4 aN,aT,aL; varying vec2 vU; varying vec3 vP,vN; varying vec4 vT; varying vec3 vL; flat varying float vLay; uniform float uLR;
void main(){ vU=uv; vP=position; vN=aN.xyz/127.; vLay=aN.w; vT=vec4(aT.rgb*aT.rgb,aT.a*aT.a*80.); vL=aL.rgb*aL.rgb*uLR; vec4 mvPosition=viewMatrix*vec4(position,1.); gl_Position=projectionMatrix*mvPosition;
#include <fog_vertex>
}`,
      fragmentShader: /* glsl */`#include <common>
#include <fog_pars_fragment>
precision highp sampler2DArray; uniform sampler2DArray uArr,uNrm; uniform samplerCube uEnv; uniform float uEnvLod,uEnvI,uGain,uWetA,uT; uniform vec3 uKey,uPulse,uWinCol; varying vec2 vU; varying vec3 vP,vN; varying vec4 vT; varying vec3 vL; flat varying float vLay;
void main(){
  vec4 a=texture(uArr,vec3(vU,vLay)); vec3 n=texture(uNrm,vec3(vU,vLay)).rgb; vec3 V=cameraPosition-vP; float dist=length(V); V/=dist; vec3 Ng=normalize(vN);
  vec3 dx=dFdx(vP),dy=dFdy(vP); vec2 ux=dFdx(vU),uy=dFdy(vU); vec3 t=dx*uy.y-dy*ux.y,b=dy*ux.x-dx*uy.x; float inv=inversesqrt(max(max(dot(t,t),dot(b,b)),1e-12)); vec2 nn=(n.xy*2.-1.)/(1.+dist*.012); vec3 N=normalize(Ng*1.+(t*nn.x+b*nn.y)*inv*sign(dot(cross(t,b),Ng)+1e-9));
  vec3 alb=a.rgb*vT.rgb; float rough=a.a; int L=int(vLay+.5); float cav=L==7?1.:n.b;
  float wet=0.; if(uWetA>0.){ wet=uWetA*smoothstep(.55,.9,Ng.y); alb*=mix(1.,.55,wet); rough=mix(rough,.12+.25*(1.-smoothstep(.35,.6,a.g)),wet*.9); }
  vec3 E=vL*uGain*(1.+dot(N-Ng,uKey)*.9); E+=uPulse*(.4+.6*max(Ng.y,0.));
  vec3 F0=vec3(.04); vec3 dif=alb; if(L==6){ F0=alb*1.1; dif=alb*.35; }
  float nv=max(dot(N,V),0.); vec3 R=reflect(-V,N); vec3 F=F0+(max(vec3(1.-rough),F0)-F0)*pow(1.-nv,5.); float occ=clamp(dot(vL,vec3(.4))*2.4+.06,0.,1.)*cav; vec3 env=textureLod(uEnv,R,uEnvLod*rough*(2.-rough)).rgb*uEnvI;
  vec3 c=dif*E*cav+env*F*occ+vT.rgb*a.rgb*vT.a;
  if(L==7) c+=n.b*uWinCol*vT.a*vT.rgb*6.;
  if(L==14) c+=env*(.05+.6*pow(1.-nv,4.));
  gl_FragColor=vec4(c,1.);
#include <fog_fragment>
}` });
    d.geos.forEach((g, i) => { const o = new THREE.Mesh(g, m); o.name = 'arena' + i; o.matrixAutoUpdate = false; this.group.add(o); }); if (d.led) { const r = new THREE.Mesh(d.led, ledMaterial(this.led, .7, 32, 4)); r.name = 'ribbon'; this.group.add(r); }
  }
  update(scene: THREE.Scene, t: number) { const e = scene.environment as any; this.U.uEnv.value = e ?? black(); this.U.uEnvI.value = e ? scene.environmentIntensity : 0; this.U.uT.value = t; }
  dispose() { this.group.traverse(o => { const m = o as THREE.Mesh; m.geometry?.dispose(); (m.material as THREE.Material)?.dispose?.(); }); this.U.uArr.value?.dispose(); this.U.uNrm.value?.dispose(); }
}
let blk: THREE.CubeTexture | null = null; export function black() { if (!blk) { const c = document.createElement('canvas'); c.width = c.height = 1; c.getContext('2d')!.fillRect(0, 0, 1, 1); blk = new THREE.CubeTexture([c, c, c, c, c, c]); blk.needsUpdate = true; } return blk; }

/** animated cloth: tifos, banners, flags on poles */
export { tex };
