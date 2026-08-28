// Mobile GPUs are UNIFORM-BLOCK bound long before they are fill bound.
//
// Babylon declares one std140 uniform block per light SLOT ("Light0"…"LightN")
// on top of the Scene / Mesh / Material blocks a lit material always needs.
// Desktop drivers hand out plenty of blocks; every mobile GPU — and iOS Safari
// on all hardware, because it is always WebKit — advertises the GL ES 3.0
// minimum, MAX_VERTEX_UNIFORM_BLOCKS = 16.
//
// The Red Hollow lights 29 sources (ambient, key, fill, 3 hotspot lights, 23
// street lanterns). The township materials each ask for 8 slots in
// environment.ts — but they do not keep it. Babylon's glTF loader raises the
// slot count on EVERY MATERIAL IN THE SCENE, not just the ones it created:
//
//   @babylonjs/loaders/glTF/2.0/glTFLoader.js
//     for (const material of this._babylonScene.materials)
//       mat.maxSimultaneousLights =
//         Math.max(mat.maxSimultaneousLights, this._babylonScene.lights.length);
//
// So the moment the first rooftop landmark .glb finishes loading, every hand
// built material in the colony jumps from 8 slots to 29: 31 uniform blocks
// against a ceiling of 16. That is also why the number appears nowhere in this
// repo, and why the clamp below has to keep running rather than fire once at
// boot — the next model load would undo it.
//
// Over the limit the shader does not gracefully drop lights — it fails to
// COMPILE. Babylon logs
//   "VERTEX shader uniform block count exceeds GL_MAX_VERTEX_UNIFORM_BUFFERS"
// once per effect and the mesh never draws again. Measured on a 16-block
// context: 1214 of 1402 meshes invisible — the whole township, the ground, the
// streets. The player gets a flat brown void with a hero card floating in it.
//
// So ask the device what it can actually build and cap every material to fit.
// Hardware with headroom keeps the full budget, so the art is untouched there.

import type { Scene } from '@babylonjs/core/scene';
import type { Material } from '@babylonjs/core/Materials/material';

/** Scene + Mesh + Material, plus one spare for the bone/morph block a skinned
 * or instanced draw adds. Everything left over is available to lights. */
const NON_LIGHT_BLOCKS = 4;

/** Below two lights the scene reads as unlit; better to risk one failed effect
 * than to ship a black screen. */
const MIN_SLOTS = 2;

/** How many light slots this device can compile, or `null` on WebGL1 (no
 * uniform buffers, so the block limit does not apply). */
export function deviceLightSlots(scene: Scene): number | null {
  const canvas = scene.getEngine().getRenderingCanvas();
  // Same context Babylon is already holding: getContext returns the live one,
  // and null if this is a WebGL1 engine.
  const gl = canvas?.getContext('webgl2') as WebGL2RenderingContext | null;
  if (!gl) return null;
  const blocks = gl.getParameter(gl.MAX_VERTEX_UNIFORM_BLOCKS) as number;
  if (!Number.isFinite(blocks) || blocks <= 0) return null;
  return Math.max(MIN_SLOTS, blocks - NON_LIGHT_BLOCKS);
}

/**
 * Clamp every material in the scene to a light-slot count the GPU can compile,
 * and keep clamping as materials appear (hero and monster cards are built on
 * demand, well after the environment).
 *
 * `ceiling` is the look the art wants; the device only ever lowers it.
 * Returns the slot count actually in force, for logging.
 */
export function applyLightBudget(scene: Scene, ceiling = 8): number {
  const device = deviceLightSlots(scene);
  const slots = device === null ? ceiling : Math.min(ceiling, device);

  const cap = (m: Material): void => {
    // maxSimultaneousLights lives on StandardMaterial and PBRMaterial, not on
    // the Material base, and unlit materials do not have it at all.
    const lit = m as Material & { maxSimultaneousLights?: number };
    if (typeof lit.maxSimultaneousLights === 'number' && lit.maxSimultaneousLights > slots) {
      lit.maxSimultaneousLights = slots; // setter marks submeshes light-dirty
    }
  };

  scene.materials.forEach(cap);
  // Re-checked per frame rather than once: materials are also RAISED after
  // construction (the card materials ask for 8 the moment a hero spawns), so a
  // one-shot pass at boot would be undone. The steady-state cost is ~100
  // numeric compares a frame — the assignment only runs when a material is
  // actually over budget.
  scene.onBeforeRenderObservable.add(() => scene.materials.forEach(cap));

  return slots;
}
