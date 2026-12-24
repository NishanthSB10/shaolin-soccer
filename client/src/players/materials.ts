/** OWNER: CHARS. Skin, kit and hair materials: MeshStandardMaterial plus small shader patches (packed normal+roughness maps, skin scattering, cloth motion, decals, chi rim). */
import * as THREE from 'three';
export interface PlayerUniforms { uChi: { value: THREE.Vector4 }; uWob: { value: THREE.Vector4 }; uWob2: { value: THREE.Vector4 }; uNum: { value: THREE.Texture | null }; uNear: { value: number } }
export const makeUniforms = (): PlayerUniforms => ({ uChi: { value: new THREE.Vector4() }, uWob: { value: new THREE.Vector4() }, uWob2: { value: new THREE.Vector4() }, uNum: { value: null }, uNear: { value: 0 } });
const VPARS = `#include <common>\nattribute vec4 aux; varying vec4 vAux; uniform vec4 uWob; uniform vec4 uWob2;`;
const FPARS = `#include <common>\nvarying vec4 vAux; uniform vec4 uChi; uniform float uNear;`;
const AO = `{ float ao = vAux.r; reflectedLight.indirectDiffuse *= ao; reflectedLight.indirectSpecular *= ao * ao; reflectedLight.directDiffuse *= .55 + .45 * ao; }`;
const chiRim = (k: string) => `totalEmissiveRadiance += uChi.rgb * uChi.a * ${k} * pow( 1. - saturate( dot( normalize( vNormal ) * ( gl_FrontFacing ? 1. : -1. ), normalize( vViewPosition ) ) ), 2.2 );`;
/** RG = tangent normal, B = roughness */
/** first person (uNear 1, upright 2): nothing of the own body right at the lens, and no torso cloth at eye height, wherever the camera ends up */
const LENS = (kit: boolean) => `if ( uNear > .5 ) { if ( dot( vViewPosition, vViewPosition ) < .0144 ) discard; ${kit ? 'if ( uNear > 1.5 && vAux.a < .2 && vAux.b < .06 && dot( vViewPosition, viewMatrix[ 1 ].xyz ) < .13 ) discard;' : ''} }`;
const NRM = (extra = '') => `{ vec3 nr = texture2D( normalMap, vNormalMapUv ).xyz; vec3 mapN = vec3( nr.xy * 2. - 1.0039, 0. ); mapN.xy *= normalScale; ${extra} mapN.z = sqrt( max( 1. - dot( mapN.xy, mapN.xy ), .05 ) ); normal = normalize( tbn * mapN ); }`;
function patch(m: THREE.MeshStandardMaterial, u: PlayerUniforms, key: string, vs: [string, string][], fs: [string, string][]) {
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, u); let v = s.vertexShader.replace('#include <common>', VPARS).replace('#include <begin_vertex>', '#include <begin_vertex>\nvAux = aux;'), f = s.fragmentShader.replace('#include <common>', FPARS).replace('#include <map_fragment>', LENS(key === 'kit') + '\n#include <map_fragment>').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + chiRim(key === 'hair' ? '( vAux.b > .6 ? .06 : .3 )' : '1.')).replace('#include <aomap_fragment>', AO);
    for (const [a, b] of vs) v = v.replace(a, b); for (const [a, b] of fs) { if (!f.includes(a)) console.warn('#players: shader chunk missing', key, a); f = f.replace(a, b); }
    s.vertexShader = v; s.fragmentShader = f;
  };
  m.customProgramCacheKey = () => 'ds-' + key; return m;
}
export function skinMaterial(map: THREE.Texture, normalMap: THREE.Texture, u: PlayerUniforms) {
  return patch(new THREE.MeshStandardMaterial({ map, normalMap, roughness: 1, metalness: 0, envMapIntensity: .9 }), u, 'skin', [], [
    ['#include <roughnessmap_fragment>', `float eye = step( .5, vAux.b ); float roughnessFactor = mix( clamp( texture2D( normalMap, vNormalMapUv ).z, .3, .9 ), .04, eye );`],
    ['#include <normal_fragment_maps>', NRM('mapN.xy *= 1. - eye;')],
    // cheap subsurface scattering: light wraps further around the terminator in red than in blue
    ['#include <lights_physical_pars_fragment>', `#include <lights_physical_pars_fragment>
      float dsEye = 0.;
      void RE_Direct_Skin( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
        float d = dot( geometryNormal, directLight.direction ); vec3 w = vec3( .27, .11, .06 ) * ( 1. - dsEye ); vec3 wrapL = saturate( ( d + w ) / ( 1. + w ) ); wrapL = mix( wrapL * wrapL, wrapL, .45 );
        reflectedLight.directDiffuse += wrapL * directLight.color * BRDF_Lambert( material.diffuseColor ); vec3 irr = saturate( d ) * directLight.color;
        reflectedLight.directSpecular += irr * BRDF_GGX( directLight.direction, geometryViewDir, geometryNormal, material ) * mix( .8, 1.6, dsEye );
      }
      #undef RE_Direct
      #define RE_Direct RE_Direct_Skin`],
    ['#include <lights_fragment_begin>', 'dsEye = eye;\n#include <lights_fragment_begin>'],
  ]);
}
/** back name/number and front number rectangles in the kit atlas: x, y (centre), half size in uv */
export const DECAL = { back: [.7496, .7725, .192, .1355], front: [.1894, .8420, .040, .037] };
const WOBBLE = `{ float k = aux.g * aux.g; if ( k > .001 ) { vec3 q = position; float a = q.y * 13. + q.x * 9. + uWob2.x, b = q.y * 7. - q.z * 15. + uWob2.x * 1.31; vec3 w = uWob.xyz * 1.5 + uWob2.yzw * ( sin( a ) * .6 + sin( b ) * .4 ); float o = dot( w, objectNormal ); transformed += k * ( objectNormal * max( o, 0. ) + ( w - objectNormal * o ) * .28 ); } }     // billows away from the body, never into it`;
export function kitMaterial(map: THREE.Texture, normalMap: THREE.Texture, u: PlayerUniforms) {
  const D = DECAL, dec = (r: number[], a: string) => `{ vec2 q = ( vMapUv - vec2( ${r[0].toFixed(5)}, ${r[1].toFixed(5)} ) ) / vec2( ${r[2].toFixed(5)}, ${r[3].toFixed(5)} ); if ( max( abs( q.x ), abs( q.y ) ) < 1. ) { vec4 n = texture2D( uNum, ${a} ); diffuseColor.rgb = mix( diffuseColor.rgb, n.rgb * ( .75 + .25 * diffuseColor.g / max( max( diffuseColor.r, diffuseColor.g ), .02 ) ), n.a ); } }`;
  return patch(new THREE.MeshStandardMaterial({ map, normalMap, roughness: 1, metalness: 0, side: THREE.DoubleSide, envMapIntensity: .8 }), u, 'kit', [['#include <skinning_vertex>', '#include <skinning_vertex>\n' + WOBBLE]], [
    ['#include <map_pars_fragment>', '#include <map_pars_fragment>\nuniform sampler2D uNum;'],
    ['#include <map_fragment>', `#include <map_fragment>\n${dec(D.back, 'vec2( q.x * .5 + .5, q.y * .375 + .625 )')}\n${dec(D.front, 'vec2( q.x * .125 + .125, q.y * .125 + .125 )')}\nif ( ! gl_FrontFacing ) diffuseColor.rgb *= .45;`],
    ['#include <roughnessmap_fragment>', 'float roughnessFactor = texture2D( normalMap, vNormalMapUv ).z;'],
    ['#include <normal_fragment_maps>', NRM()],
    // fabric fuzz: soft light at grazing angles
    ['#include <lights_fragment_end>', `#include <lights_fragment_end>\n{ float g = 1. - saturate( dot( normal, geometryViewDir ) ); reflectedLight.indirectDiffuse *= 1. + .55 * g * g * smoothstep( .6, .8, roughnessFactor ); }`],
  ]);
}
export function hairMaterial(map: THREE.Texture, u: PlayerUniforms) {
  return patch(new THREE.MeshStandardMaterial({ map, roughness: .7, metalness: 0, side: THREE.DoubleSide, alphaTest: .42, envMapIntensity: .3 }), u, 'hair', [], [
    ['#include <alphatest_fragment>', `{ vec2 w = fwidth( vMapUv * vec2( 1024., 1365. ) ); float l = clamp( max( w.x, w.y ), 1., 8. ); diffuseColor.a = clamp( diffuseColor.a * ( 1. + ( l - 1. ) * .22 ), 0., 1. ); float ign = fract( 52.9829189 * fract( dot( floor( gl_FragCoord.xy ), vec2( .06711056, .00583715 ) ) ) ); if ( diffuseColor.a < mix( .22, .72, ign ) ) discard; }`],
  ]);
}
/** far mesh of the whole body that only exists in the shadow maps (so the first-person player keeps the shadow of his head) */
export const shadowMaterial = () => new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, depthTest: false });
const FONT = '900 italic 1px "Arial Narrow", "Roboto Condensed", "Helvetica Neue", Impact, sans-serif';
/** 512 px sheet: name + big number (upper 3/4), small chest number (bottom left) */
export function numberTexture(num: number, name: string, fill: string, edge: string) {
  const c = document.createElement('canvas'); c.width = c.height = 512; const g = c.getContext('2d')!; g.clearRect(0, 0, 512, 512); g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.lineJoin = 'round';
  const t = (s: string, x: number, y: number, px: number, max: number, lw: number, sp = 0) => { g.font = FONT.replace('1px', px + 'px'); g.letterSpacing = sp + 'px'; const w = g.measureText(s).width, k = Math.min(1, max / w); g.save(); g.translate(x, y); g.scale(k, 1); g.strokeStyle = edge; g.fillStyle = fill; g.lineWidth = lw; if (lw) g.strokeText(s, 0, 0); g.fillText(s, 0, 0); g.restore(); };
  t(name.toUpperCase().slice(0, 14), 256, 66, 56, 285, 7, 2); t(String(num), 256, 356, 325, 315, 18); t(String(num), 64, 500, 118, 112, 9);
  const x = new THREE.CanvasTexture(c); x.colorSpace = THREE.SRGBColorSpace; x.anisotropy = 8; x.generateMipmaps = true; x.minFilter = THREE.LinearMipmapLinearFilter; return x;
}
