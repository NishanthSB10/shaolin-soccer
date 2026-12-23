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
