/** Animated LED advertising (original, made-up sponsors): one array texture, used by the pitch boards, tier ribbons and their reflections in the turf. */
import * as THREE from 'three';
export const LED_X = 38.4, LED_Z = 25.2, LED_H = 1, LED_ROWS = 16;
export type LedUniforms = { uLed: THREE.IUniform; uLedT: THREE.IUniform; uLedI: THREE.IUniform; uLedGoal: THREE.IUniform; uLedCol: THREE.IUniform };
export const LED_GLSL = /* glsl */`
uniform mediump sampler2DArray uLed; uniform float uLedT,uLedI,uLedGoal; uniform vec3 uLedCol;
#ifndef LED_OFF
#define LED_OFF 0.
#endif
vec3 dsLed(float s,float v,float lod){
  float T=uLedT/9., k=floor(T), f=fract(T); float a=mod(k*5.+9.+LED_OFF,14.), b=mod(k*5.+14.+LED_OFF,14.); float w=smoothstep(.9,.985,f+.015*sin(v*6.28+s*.4)); vec2 u=vec2(s/32.,v);
  vec3 A=textureLod(uLed,vec3(u.x+f*.18,u.y,a),lod).rgb; if(w>0.) A=mix(A,textureLod(uLed,vec3(u.x,u.y,b),lod).rgb,step(fract(s/4.),w));
  if(uLedGoal>0.){ vec3 G=textureLod(uLed,vec3(u.x-uLedT*.22,u.y,14.),lod).rgb*uLedCol*1.5; float st=step(.5,fract(s*.25-uLedT*2.2+abs(v-.5)*.6)); G+=uLedCol*st*.22; A=mix(A,G*(.75+.25*sin(uLedT*22.)),min(uLedGoal,1.)); }
  return A*uLedI;
}
vec3 dsLedGlow(vec3 P){
#ifdef TURF_HQ
  float dz=${LED_Z.toFixed(1)}-abs(P.z), dx=${LED_X.toFixed(1)}-abs(P.x); vec3 g=vec3(0.); if(dz<9.) g+=dsLed(P.x*(P.z>0.?-1.:1.),.5,6.)*.5/(1.+dz*dz*.9); if(dx<9.) g+=dsLed(P.z*(P.x>0.?1.:-1.)+50.,.5,6.)*.5/(1.+dx*dx*.9); return g;
#else
  return vec3(0.);
#endif
}
vec3 dsLedReflect(vec3 P,vec3 R,float rough){
  float tz=((R.z>0.?${LED_Z.toFixed(1)}:-${LED_Z.toFixed(1)})-P.z)/R.z, tx=((R.x>0.?${LED_X.toFixed(1)}:-${LED_X.toFixed(1)})-P.x)/R.x; bool z=tz<tx; float t=z?tz:tx; vec3 h=P+R*t; float soft=.03+rough*rough*t*.7;
  float m=smoothstep(-soft,soft,h.y)*smoothstep(${LED_H.toFixed(1)}+soft,${LED_H.toFixed(1)}-soft,h.y)*step(0.,R.y+.0); float s=z?h.x*(R.z>0.?-1.:1.):h.z*(R.x>0.?1.:-1.)+50.; return m>0.?dsLed(s,clamp(h.y/${LED_H.toFixed(1)},.02,.98),clamp(log2(1.+rough*rough*t*50.),0.,6.))*m:vec3(0.);
}`;
export function ledUniforms(intensity: number): LedUniforms { return { uLed: { value: null }, uLedT: { value: 0 }, uLedI: { value: intensity }, uLedGoal: { value: 0 }, uLedCol: { value: new THREE.Color(1, .6, .1) } }; }
/** slices the 16-row atlas into an array texture, so mip-maps never bleed between adverts */
export async function loadLed(url: string): Promise<THREE.DataArrayTexture> {
  const img = await createImageBitmap(await (await fetch(url)).blob()), W = 2048, H = 64, c = document.createElement('canvas'); c.width = W; c.height = H * LED_ROWS; const x = c.getContext('2d', { willReadFrequently: true })!; x.drawImage(img, 0, 0);
  const d = x.getImageData(0, 0, W, H * LED_ROWS).data, o = new Uint8Array(d.length), S = W * 4; for (let r = 0; r < LED_ROWS; r++) for (let y = 0; y < H; y++) o.set(d.subarray((r * H + y) * S, (r * H + y + 1) * S), (r * H + H - 1 - y) * S);
  const t = new THREE.DataArrayTexture(o, W, H, LED_ROWS); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true; return t;
}
/** uv.x = metres along the board, uv.y = 0..1 */
export function ledMaterial(U: LedUniforms, gain = 1, pxPerM = 64, off = 0): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({ uniforms: { ...U, ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uGain: { value: gain } }, defines: { LED_OFF: off.toFixed(1) }, fog: true,
    vertexShader: '#include <fog_pars_vertex>\nvarying vec2 vU; void main(){ vU=uv; vec4 mvPosition=modelViewMatrix*vec4(position,1.); gl_Position=projectionMatrix*mvPosition;\n#include <fog_vertex>\n}',
    fragmentShader: `#include <common>\n#include <fog_pars_fragment>\nvarying vec2 vU; uniform float uGain; ${LED_GLSL}
void main(){ vec2 px=vec2(vU.x,vU.y)*${pxPerM.toFixed(1)}; vec2 fw=fwidth(px); float lod=log2(max(max(fw.x,fw.y)*${(64 / pxPerM).toFixed(3)},1.)); vec2 q=(floor(px)+.5)/${pxPerM.toFixed(1)}; float near=clamp(1.6-max(fw.x,fw.y)*2.6,0.,1.); vec2 u=mix(vU,q,step(.01,near));
 vec3 c=dsLed(u.x,clamp(u.y,.01,.99),lod); vec2 g=fract(px)-.5; float dt=smoothstep(.5,.28,length(g))*1.55+.12; c*=mix(1.,dt,near); gl_FragColor=vec4(c*uGain+.012,1.);\n#include <fog_fragment>\n}` });
}
