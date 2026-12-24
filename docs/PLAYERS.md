# Players (CHARS)

Six original people built from MakeHuman CC0 data, cloth-simulated kits, CMU mocap plus authored moves, one flat-array animation controller.
Runtime `client/src/players/` · assets `client/public/assets/players/` (credits there) · pipeline `tools/players/`.

## For the other modules
- `view.root` = feet position + visual body yaw. `eye(out)`, `bone(name, out)` are valid after `view.update(f)` of the same frame.
- **Extra shell** (aura, iron skin, outline): `const s = view.shell(material); s.visible = false;` It is parented to `view.root`, shares geometry and skeleton with the player (2 draws, LOD 1, ~7k triangles),
  hides the head in first person. Built-in materials are skinned by three because the copies are `SkinnedMesh`; for effects patch `onBeforeCompile`, e.g. inflate in `#include <begin_vertex>` with
  `transformed += normal * thickness;` (runs before `#include <skinning_vertex>`). A `ShaderMaterial` must contain `skinning_pars_vertex, beginnormal_vertex, skinbase_vertex, skinnormal_vertex, begin_vertex, skinning_vertex, project_vertex`.
- **Frozen pose** (after-image): `const g = view.freeze(material); scene.add(g);` later `view.freeze(material, g)` refreshes the same object without allocating; `g.userData.dispose()` frees it. Keep a small pool per player.
- **Do not clone the meshes yourself**: the skeleton (`FlatSkeleton`) has no `Bone` objects and `skeleton.bones` is empty; matrices live in `skeleton.boneMatrices` / `boneTexture` (56 bones, 16x16 float texture, model space),
  meshes use `bindMode = 'detached'` with an identity bind matrix, a fixed `boundingSphere`, and choose their draw range (LOD, head, gloves) in `onBeforeRender`.
- Vertex attributes: `position` (float), `normal` (int8 norm), `uv`, `aux` (r ambient occlusion, g cloth freedom, b part id / eye flag), `skinIndex`, `skinWeight`. There are no tangents.

## Runtime files
| File | Role |
|---|---|
| `index.ts` | `Players`: `load`, `create`, `showcase` |
| `assets.ts` | loads and caches `clips.bin`, `c0..5.bin`, webp textures (module level, shared by all matches) |
| `view.ts` | meshes, LOD, first person, shadow-only mesh, `shell` / `freeze` |
| `materials.ts` | skin (wrapped red scattering, wet eyes), kit (fold normals, fuzz, wind, name/number decals), hair (dithered cut-out) as patches of `MeshStandardMaterial` |
| `motion.ts` | the controller: PlayerState -> 56 matrices |
| `pose.ts` | clip sampling, masks, inertialised transitions, fingers |
| `rig.ts` | skeleton, FK, two-bone IK, twist bones, skinning matrices |
| `lab.html`, `lab.ts` | dev-only studio, not in the build |

### What the controller does each frame
1. Gait phase from distance / `strideLen`, pulled to `p.gait`; walk, jog, run, sprint, two backward cycles blended by speed. Hips turn into the direction of travel (up to 60 degrees), the torso turns back.
2. `pick()` maps `act`, `actVar`, `actT`, `charge`, `aimP` to a clip, a body mask and a mirror flag. Clips are authored in sim seconds of `ACT` / `POWER`, so contact happens on the sim's contact frame.
3. A change of clip starts a quintic inertialised transition (0.07-0.25 s) instead of a cross-fade.
4. Lean from acceleration, landing spring, breathing, look (own look direction; other players mostly watch the ball), blinking, jaw, hair springs.
5. FK, then leg IK: stride length scaled so planted feet travel at ground speed, world-space foot locks, small steps when a standing player turns, boot pulled to the ball at contact. Arm IK holds or reaches for the ball.
6. First person: the body is slid under a filtered eye point, so the camera never gets the raw head motion and nothing pokes through it; hands are raised into view; the kicking leg swings higher.

Changing sim timings: edit the times in `tools/players/clips.py` (`hit=` is the contact) and rebuild the clips.

### Rules
- Add bones only at the end of `NAMES` in `tools/players/skel.py` and in `rig.ts` together. Frames are axis aligned in the canonical pose (arms hanging down): rx < 0 lifts a thigh or arm forward, rx > 0 bends a knee, left limbs abduct with rz > 0.
- `bone('head')` is the middle of the head, `eye()` the filtered eye point.

## Pipeline (`tools/players/`, reproducible)
Sources in `$DS_SRC` (default `/home/claude/ss-src`): `mh/` = MakeHuman repo, `chars/npm/ara` = unpacked `ara3d-data` npm package, `chars/bvh/*.bvh` = CMU files, `chars/node` = `npm i meshoptimizer`. Python needs numpy, scipy, opencv, pillow, bpy; a C compiler for the preview renderer.
```
python3 garments.py     # Blender cloth simulation of jersey and shorts (10-40 min, once) -> work/cloth.npz
python3 kit.py          # full kit, atlas UVs, fold normals -> work/kit.npz  (delete work/cover.npz when changing cover_sets in build.py)
python3 paint.py        # kit textures; colours from TEAMS in shared/src/chars.ts
python3 build.py [ids]  # characters: morphs (cast.py), kit fitting, weights, hair, beards, AO, skin atlas
node pack.mjs [ids]     # LODs, quantisation, meshopt -> c<id>.bin
python3 clips.py        # mocap clean-up + authored moves -> clips.bin   (--sheet out.jpg name...)
```
Checks without a browser: `sheet.py out.jpg gaits strikes floor jumps keep powers party fp` (real controller, software renderer), `bench.ts` (cost), `feet.ts` (foot sliding, boot-to-ball distance in a bot match).
In the browser: `LAB=lineup,faces,action,back,gaits node tools/shot.mjs --port N --out /tmp/x tools/players/lab.mjs`.

## Cost (measured)
Ten players, each 3 draws (skin + eyes, kit, hair) + 1 shadow-only draw per shadow map (its main-pass draw is empty).
| Quality | LOD distances (m) | main pass triangles, ten players in view | + per shadow map |
|---|---|---|---|
| low | 3.5 / 13 | 72 k | ~2 k per player |
| medium | 6 / 19 | 113 k | " |
| high | 10 / 28 | 143 k | " |
| ultra | 16 / 42 | 185 k | " |

One player: LOD 0 about 20-24 k triangles (hair 4 k at most), LOD 1 about 7 k, LOD 2 about 2 k. `setQuality(q)` on `Players` changes the distances during a match.
Controller: ~0.1 ms per frame for ten players (`bench.ts`, node, real bot match). Foot sliding at constant speed: median 0.01-0.3 m/s (`slide.ts`). Boot joint to ball centre at contact: 0.20 m = boot touching the ball (`feet.ts`).

## First-person guarantees
The body follows the camera that is really used (last frame's offset in the controller, the rest per draw in `view.ts`). On top, uniform `uNear` makes the shader drop the own body within 12 cm of the lens and, while
upright, torso cloth less than 13 cm below eye height, so a camera pulled into the chest never shows the inside of the shirt. Check: `tools/shot.mjs ... --query "auto=1&cam=first&slot=3&q=low" tools/players/checks/lens.mjs`
(the wind-up line is large because that moment uses GAME's outside camera). `Players.setQuality(q)` only changes two LOD distances: no allocation, no new programs.
