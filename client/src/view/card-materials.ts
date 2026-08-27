// THE card material factory — the single home of the painted-card render
// contract (Lantern Treatment, DEC-025/026). Every standing card in the game
// (character relief cards, prop standees, their x-ray/rim twins) gets its
// material from here; nothing else may hand-roll alpha/emissive settings for
// a painted cutout. If a new card type fights the renderer, fix it HERE so
// every asset inherits the fix.
//
// The contract, in one place:
//  * SELF-LIT: emissiveTexture = the card's own painting, with a per-frame
//    emissive floor (setEmissiveFloor). The baked colors always read; scene
//    lanterns only add warmth + normal-map relief. Without this the all-amber
//    rig multiplies the art into monotone mud away from lanterns.
//  * ALPHA-TEST PRE-PASS: paintings keep a faint low-alpha matte fringe.
//    Pure blending renders that as a glowing card-shaped pane, so any blended
//    card tests first at FRINGE_ALPHA_CUTOFF and blends only what survives.
//    (Opaque card faces use plain ALPHATEST at their per-asset cutoff — some
//    paintings, e.g. the shambler's ground-fade robe, need a custom value.)
//  * TWINS: the x-ray silhouette (depth-func GREATER — shows only where the
//    card lost the depth test) and the warm rim halo (normal depth — lantern
//    edge separating the figure from dark rock) are unlit tinted copies that
//    take alpha from the master's albedo via opacityTexture — with
//    disableLighting the diffuse sampler is skipped entirely, so
//    alpha-from-diffuse would discard every pixel.

import { Scene } from '@babylonjs/core/scene';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Material } from '@babylonjs/core/Materials/material';
import { Constants } from '@babylonjs/core/Engines/constants';
import { Color3 } from '@babylonjs/core/Maths/math.color';

/** Default face-card alpha test; per-asset override via VisualDef.alphaCutOff. */
export const CARD_ALPHA_CUTOFF = 0.35;
/** Minimum cutoff for any BLENDED card pass — cuts the soft matte fringe
 * before blending (the glowing-pane bug). Never blend below this. */
export const FRINGE_ALPHA_CUTOFF = 0.45;
/** Self-lit floor: painted colors read everywhere, lanterns add on top.
 * Lowered from 0.58 once the cards started carrying baked depth-derived AO
 * (art/tools/card_relief.py form_shade): at 0.58 the floor plus the lantern
 * rig pushed the figure past clipping, flattening its own baked form into a
 * pale sticker. The floor now only has to keep an unlit card readable. */
const EMISSIVE_FLOOR = new Color3(0.72, 0.68, 0.63);
/** Hit-flash white (R-64 feel hook). */
const HIT_FLASH = new Color3(1.4, 1.25, 1.05);
/** Legacy flat-billboard fallbacks are fully unlit — this warm near-white IS
 * their entire lighting. */
export const LEGACY_UNLIT_TINT = new Color3(1.05, 0.98, 0.9);

/** Shared master materials live on per-view master meshes and are cloned by
 * every entity; releaseView must never dispose them (that froze the render
 * loop once, and disposing a shared rim/silhouette breaks all later clones). */
export function isSharedCardMaterial(name: string): boolean {
  return (
    name.startsWith('cardmat_') || name.startsWith('cardsil_') || name.startsWith('cardrim_')
  );
}

/** Master face material for a character relief card: lit + normal-mapped PBR,
 * hard alpha test at the asset's cutoff, self-lit per the contract above. */
export function reliefCardMaterial(
  key: string,
  scene: Scene,
  albedoUrl: string,
  normalUrl: string,
  alphaCutOff: number,
): PBRMaterial {
  const mat = new PBRMaterial(`cardmat_${key}`, scene);
  const albedo = new Texture(albedoUrl, scene);
  albedo.hasAlpha = true;
  mat.albedoTexture = albedo;
  mat.useAlphaFromAlbedoTexture = true;
  mat.transparencyMode = Material.MATERIAL_ALPHATEST;
  mat.alphaCutOff = alphaCutOff;
  const bump = new Texture(
    normalUrl,
    scene,
    undefined, undefined, undefined, undefined,
    () => { /* missing normal: flat-lit relief, never blocks */ },
  );
  bump.level = 1.6; // relief reads without lantern hotspots clipping to yellow
  mat.bumpTexture = bump;
  mat.metallic = 0;
  mat.roughness = 1;
  // Self-lit contract: scene lights SEASON the painting, they don't light it.
  // Full-strength point lanterns on steep relief normals clipped to pure
  // yellow chunks (the bleed bug's final form) — halve direct light and kill
  // the residual dielectric specular sparkle.
  mat.directIntensity = 0.45;
  mat.specularIntensity = 0.1;
  mat.maxSimultaneousLights = 8; // hero lanterns must win light slots (default 4 drops them)
  mat.backFaceCulling = false;
  mat.emissiveTexture = albedo; // SELF-LIT (see contract header)
  mat.emissiveColor = Color3.Black(); // per-frame dial: setEmissiveFloor / setHitFlash
  return mat;
}

/** X-ray twin material: unlit tint drawn with depth-func GREATER, so it shows
 * ONLY on pixels where the card lost the depth test to opaque geometry. Pairs
 * with OccluderFader — faded meshes stop writing depth and the twin auto-hides. */
export function xraySilhouetteMaterial(
  key: string,
  scene: Scene,
  opacity: BaseTexture,
  tint: Color3,
  alphaCutOff: number,
): StandardMaterial {
  const mat = new StandardMaterial(`cardsil_${key}`, scene);
  mat.opacityTexture = opacity;
  mat.transparencyMode = Material.MATERIAL_ALPHATESTANDBLEND;
  mat.alphaCutOff = Math.max(FRINGE_ALPHA_CUTOFF, alphaCutOff);
  mat.alpha = 0.6;
  mat.disableLighting = true;
  mat.emissiveColor = tint.scale(1.5); // unlit through dark geometry — needs the push to read
  mat.diffuseColor = Color3.Black();
  mat.specularColor = Color3.Black();
  mat.backFaceCulling = false;
  mat.disableDepthWrite = true;
  mat.depthFunction = Constants.GREATER;
  return mat;
}

/** Rim-halo twin material: soft warm lantern edge just behind the card.
 * Normal depth test — unlike the x-ray twin it only shows where the card
 * itself is visible. */
export function rimHaloMaterial(
  key: string,
  scene: Scene,
  opacity: BaseTexture,
  tint: Color3,
  alphaCutOff: number,
): StandardMaterial {
  const mat = new StandardMaterial(`cardrim_${key}`, scene);
  mat.opacityTexture = opacity;
  mat.transparencyMode = Material.MATERIAL_ALPHATESTANDBLEND;
  mat.alphaCutOff = Math.max(FRINGE_ALPHA_CUTOFF, alphaCutOff);
  mat.alpha = 0.4;
  mat.disableLighting = true;
  mat.emissiveColor = tint.clone();
  mat.diffuseColor = Color3.Black();
  mat.specularColor = Color3.Black();
  mat.backFaceCulling = false;
  mat.disableDepthWrite = true;
  return mat;
}

/** Prop/placeable standee material: same contract as character cards (lit +
 * normal-mapped, self-lit, fringe-tested blend), on a StandardMaterial since
 * standees are single-view per-entity planes. Textures bind separately via
 * bindPropCardTextures (props hot-swap paintings, e.g. barricade damage). */
export function propCardMaterial(name: string, scene: Scene): StandardMaterial {
  const mat = new StandardMaterial(name, scene);
  mat.specularColor = new Color3(0.03, 0.02, 0.02);
  mat.maxSimultaneousLights = 8;
  mat.emissiveColor = Color3.Black(); // per-frame dial, as with character cards
  mat.useAlphaFromDiffuseTexture = true;
  mat.transparencyMode = Material.MATERIAL_ALPHATESTANDBLEND;
  mat.alphaCutOff = FRINGE_ALPHA_CUTOFF;
  mat.backFaceCulling = false;
  return mat;
}

/** Bind (or hot-swap) a standee's painting, keeping it self-lit. */
export function bindPropCardTextures(
  mat: StandardMaterial,
  diffuse: Texture,
  normal: Texture | null,
): void {
  mat.diffuseTexture = diffuse;
  mat.bumpTexture = normal;
  mat.emissiveTexture = diffuse; // SELF-LIT (see contract header)
}

/** Per-frame dial: baseline self-lit floor. */
export function setEmissiveFloor(mat: { emissiveColor: Color3 }): void {
  mat.emissiveColor.copyFrom(EMISSIVE_FLOOR);
}

/** Per-frame dial: hit-flash white (overrides the floor for ~90ms). */
export function setHitFlash(mat: { emissiveColor: Color3 }): void {
  mat.emissiveColor.copyFrom(HIT_FLASH);
}
