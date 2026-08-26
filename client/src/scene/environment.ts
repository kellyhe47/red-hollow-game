// The Lantern Deep colony scene (DEC-025 palette/lighting + DEC-026
// presentation), assembled per the owner-approved fidelity plan in
// art/AUDIT.md: emissive facade windows through the glow layer, instanced
// background block clusters, layered haze + fog + bloom grade, amber sourced
// light only. Built headlessly-testable: everything works under NullEngine.

import { Scene } from '@babylonjs/core/scene';
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { PointLight } from '@babylonjs/core/Lights/pointLight';
import { GlowLayer } from '@babylonjs/core/Layers/glowLayer';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { DefaultRenderingPipeline } from '@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/defaultRenderingPipeline';
import { COLONY_MAP } from '@red-hollow/sim';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';

export const PALETTE = {
  nearBlack: '#120804',
  shadowWarm: '#1d0f07',
  sienna: '#8a4a24',
  rustAmber: '#c9762f',
  lanternAmber: '#ffb347',
  emberRed: '#c0392b',
};

function hex(c: string): Color3 {
  return Color3.FromHexString(c);
}

/** Sim ground plane (x, y) maps to Babylon (x, z); Babylon y is up. */
export function toV3(pos: readonly [number, number], y = 0): Vector3 {
  return new Vector3(pos[0], y, pos[1]);
}

function tryTexture(scene: Scene, url: string): Texture | null {
  try {
    return new Texture(url, scene, undefined, undefined, undefined, undefined, () => {
      // load failure: material keeps its diffuse color — never block on art
    });
  } catch {
    return null;
  }
}

function surfaceMaterial(
  scene: Scene,
  name: string,
  base: string,
  fallback: string,
  u = 2,
  v = 2,
): StandardMaterial {
  const mat = new StandardMaterial(name, scene);
  mat.diffuseColor = hex(fallback);
  mat.specularColor = new Color3(0.04, 0.03, 0.02);
  mat.maxSimultaneousLights = 8; // many amber points + hero lanterns
  const tex = tryTexture(scene, `${base}_512.png`);
  if (tex) {
    tex.uScale = u;
    tex.vScale = v;
    mat.diffuseTexture = tex;
  }
  const bump = tryTexture(scene, `${base}_normal.png`);
  if (bump) {
    bump.uScale = u;
    bump.vScale = v;
    mat.bumpTexture = bump;
  }
  const ao = tryTexture(scene, `${base}_ao.png`);
  if (ao) {
    ao.uScale = u;
    ao.vScale = v;
    mat.ambientTexture = ao;
  }
  return mat;
}

export interface EnvironmentHandles {
  camera: ArcRotateCamera;
  tunnelMarkers: Map<string, Mesh>;
  hotspotBlocks: Map<string, Mesh[]>;
  /** R-12 lost-shelter smoke-ring decals, keyed by hotspot id. */
  lostMarkers: Map<string, Mesh>;
  /** Facade emissive swap: inhabited silhouettes vs plain-dark on loss. */
  facadeEmissives: Map<string, { mat: StandardMaterial; inhabited: Texture | null; plain: Texture | null }>;
  glow: GlowLayer;
}

const FACADES: Record<string, string> = {
  hs_saloon: 'saloon-hab-facade_v2',
  hs_chapel: 'chapel-hab-facade_v1',
  hs_homestead: 'homestead-hab-facade_v1',
};

export interface EnvironmentOptions {
  /** Skip post-processing (bloom/grade/grain) — functional tests, weak GPUs. */
  lite?: boolean;
}

export function buildEnvironment(scene: Scene, opts: EnvironmentOptions = {}): EnvironmentHandles {
  scene.clearColor = Color4.FromHexString('#0d0603ff');
  scene.ambientColor = hex('#3a2412');

  // Camera: tilted isometric ~64° down (DEC-026), locked, follows the hero.
  const camera = new ArcRotateCamera(
    'camera',
    -Math.PI / 2,
    (26 * Math.PI) / 180,
    26,
    Vector3.Zero(),
    scene,
  );
  camera.lowerRadiusLimit = camera.upperRadiusLimit = camera.radius;
  camera.lowerBetaLimit = camera.upperBetaLimit = camera.beta;
  camera.lowerAlphaLimit = camera.upperAlphaLimit = camera.alpha;

  // Zero natural light: a barely-there warm hemispheric floor + amber points.
  const ambient = new HemisphericLight('ambient', new Vector3(0, 1, 0), scene);
  ambient.intensity = 0.34;
  ambient.diffuse = hex('#5a3a22');
  ambient.groundColor = hex('#1d0f07');
  ambient.specular = Color3.Black();

  // Atmosphere: warm exponential fog in the sienna near-black.
  scene.fogMode = Scene.FOGMODE_EXP2;
  scene.fogDensity = 0.009;
  scene.fogColor = hex('#1a0d06');

  const glow = new GlowLayer('glow', scene);
  glow.intensity = 0.9;
  if (opts.lite) glow.isEnabled = false;

  // Grade + bloom (AUDIT plan #4): window glow blooms like the reference.
  try {
    if (opts.lite) throw new Error('lite');
    const pipeline = new DefaultRenderingPipeline('lantern_deep', true, scene, [camera]);
    pipeline.bloomEnabled = true;
    pipeline.bloomThreshold = 0.55;
    pipeline.bloomWeight = 0.5;
    pipeline.bloomKernel = 48;
    pipeline.imageProcessingEnabled = true;
    pipeline.imageProcessing.contrast = 1.12;
    pipeline.imageProcessing.exposure = 1.05;
    pipeline.imageProcessing.vignetteEnabled = true;
    pipeline.imageProcessing.vignetteWeight = 1.9;
    pipeline.imageProcessing.vignetteColor = new Color4(0.05, 0.01, 0, 1);
    pipeline.grainEnabled = true;
    pipeline.grain.intensity = 7;
    pipeline.grain.animated = true;
  } catch {
    // headless/NullEngine: post-processing unavailable — grading still holds
    // via fog + glow + lighting; the pipeline is presentation-only.
  }

  // Ground: cavern floor with a rotated cracked-soil breakup layer (anti-tiling).
  const [hx, hz] = COLONY_MAP.halfExtents;
  const ground = MeshBuilder.CreateGround('ground', { width: hx * 2 + 10, height: hz * 2 + 10 }, scene);
  ground.material = surfaceMaterial(scene, 'mat_ground', '/art/textures/cavern-ground_v1', '#4a2f1c', 10, 10);
  ground.receiveShadows = true;

  if (!opts.lite) {
    const breakup = MeshBuilder.CreateGround('ground_breakup', { width: hx * 2 + 10, height: hz * 2 + 10 }, scene);
    breakup.position.y = 0.02;
    breakup.rotation.y = Math.PI / 2;
    const breakupMat = surfaceMaterial(scene, 'mat_ground_breakup', '/art/textures/cracked-soil_v1', '#3f2817', 7, 7);
    breakupMat.alpha = 0.22;
    breakup.material = breakupMat;
    breakup.isPickable = false;
  }

  // Macro-variation multiply overlay: broad blotches kill checkerboard tiling
  // on the big floor (AUDIT A4; FFT-periodic map from the asset track).
  if (!opts.lite) {
    const macro = MeshBuilder.CreateGround('ground_macro', { width: hx * 2 + 10, height: hz * 2 + 10 }, scene);
    macro.position.y = 0.025;
    const macroMat = new StandardMaterial('mat_ground_macro', scene);
    const macroTex = tryTexture(scene, '/art/textures/macro-variation_v1_1024.png');
    if (macroTex) {
      macroTex.uScale = 2.2;
      macroTex.vScale = 2.2;
      macroMat.diffuseTexture = macroTex;
      macroMat.emissiveTexture = macroTex;
    }
    macroMat.diffuseColor = Color3.Black();
    macroMat.emissiveColor = Color3.White();
    macroMat.disableLighting = true;
    macroMat.alphaMode = 4; // ALPHA_MULTIPLY: darkens by blotch value
    macroMat.alpha = 0.9999; // force the blend path
    macro.material = macroMat;
    macro.isPickable = false;
    glow.addExcludedMesh(macro); // its emissive is the multiply source, not a light
  }

  // Street-dirt approach paths from each tunnel toward the spawn (variety #5).
  const pathMat = surfaceMaterial(scene, 'mat_path', '/art/textures/street-dirt_v2', '#54331c', 1.6, 6);
  for (const tunnel of COLONY_MAP.entryTunnels) {
    const from = toV3(tunnel.pos, 0.035);
    const to = toV3(COLONY_MAP.teamSpawn, 0.035);
    const mid = Vector3.Center(from, to);
    const len = Vector3.Distance(from, to);
    const strip = MeshBuilder.CreateGround(`path_${tunnel.id}`, { width: 3.4, height: len }, scene);
    strip.position = mid;
    strip.rotation.y = Math.atan2(to.x - from.x, to.z - from.z);
    strip.material = pathMat;
    strip.isPickable = false;
  }

  // Rock dome: the sky IS the cavern (no horizon, no sky, no natural light).
  const dome = MeshBuilder.CreateSphere(
    'rock_dome',
    { diameter: Math.max(hx, hz) * 5.2, sideOrientation: 1, segments: 12 },
    scene,
  );
  dome.position.y = 6;
  const domeMat = new StandardMaterial('mat_dome', scene);
  domeMat.diffuseColor = hex('#241209');
  domeMat.specularColor = Color3.Black();
  const domeTex = tryTexture(scene, '/art/textures/sandstone-wall_v1_512.png');
  if (domeTex) {
    domeTex.uScale = 6;
    domeTex.vScale = 3;
    domeMat.diffuseTexture = domeTex;
  }
  dome.material = domeMat;

  // Block materials (now with derived normal/AO — AUDIT A2 fixed).
  const wallMat = surfaceMaterial(scene, 'mat_hab_wall', '/art/textures/hab-block-wall_v1', '#5a4630');
  const cladMat = surfaceMaterial(scene, 'mat_hab_clad', '/art/textures/hab-block-cladding_v1', '#4e3a28');
  const roofMat = surfaceMaterial(scene, 'mat_hab_roof', '/art/textures/hab-block-roof_v1', '#3c2c1e');
  const deckMat = surfaceMaterial(scene, 'mat_deck', '/art/textures/colony-decking_v1', '#54402c', 3, 3);

  // Window-strip band (art/textures/window-strip_v1): albedo + emissive mask
  // through the glow layer; 4 uOffset variants so windows don't visibly repeat.
  const windowStripMats: StandardMaterial[] = [];
  for (let v = 0; v < 4; v++) {
    const m = new StandardMaterial(`mat_window_strip_${v}`, scene);
    const albedo = tryTexture(scene, '/art/textures/window-strip_v1_1024x256.png');
    const mask = tryTexture(scene, '/art/textures/window-strip_v1_emissive_inhabited.png') ?? tryTexture(scene, '/art/textures/window-strip_v1_emissive.png');
    if (albedo) {
      albedo.uOffset = v * 0.23;
      m.diffuseTexture = albedo;
    }
    if (mask) {
      mask.uOffset = v * 0.23;
      m.emissiveTexture = mask;
    }
    m.diffuseColor = hex('#2a1c10');
    m.emissiveColor = hex(PALETTE.lanternAmber).scale(0.55 + v * 0.12);
    m.specularColor = Color3.Black();
    windowStripMats.push(m);
  }

  // Hotspot shelters: stacked Lykos colony blocks + painted facade with the
  // derived window-emissive mask (AUDIT plan #1 — the single biggest step).
  const hotspotBlocks = new Map<string, Mesh[]>();
  const facadeEmissives = new Map<string, { mat: StandardMaterial; inhabited: Texture | null; plain: Texture | null }>();
  for (const hs of COLONY_MAP.hotspots) {
    const blocks: Mesh[] = [];
    const [hw, hd] = hs.halfExtents;
    const base = MeshBuilder.CreateBox(`hs_${hs.id}_base`, { width: hw * 2, depth: hd * 2, height: 3.2 }, scene);
    base.position = toV3(hs.pos, 1.6);
    base.material = wallMat;
    blocks.push(base);

    const upper = MeshBuilder.CreateBox(`hs_${hs.id}_upper`, { width: hw * 1.3, depth: hd * 1.2, height: 2.4 }, scene);
    upper.position = toV3(hs.pos, 3.2 + 1.2);
    upper.position.x += hw * 0.25;
    upper.rotation.y = 0.12;
    upper.material = cladMat;
    blocks.push(upper);

    const roof = MeshBuilder.CreateBox(`hs_${hs.id}_roof`, { width: hw * 1.4, depth: hd * 1.3, height: 0.3 }, scene);
    roof.position = toV3(hs.pos, 3.2 + 2.4 + 0.15);
    roof.position.x += hw * 0.25;
    roof.rotation.y = 0.12;
    roof.material = roofMat;
    blocks.push(roof);

    // Painted hab facade on the spawn-facing side, windows lit via the
    // derived emissive mask (amber-tinted — AUDIT A6 accepted with tint).
    const facadeName = FACADES[hs.id];
    const facade = MeshBuilder.CreatePlane(`hs_${hs.id}_facade`, { width: hw * 2, height: 3.2 }, scene);
    facade.position = toV3(hs.pos, 1.6);
    facade.position.z -= hd + 0.06;
    facade.rotation.y = Math.PI; // face south toward the playfield
    const facadeMat = new StandardMaterial(`mat_facade_${hs.id}`, scene);
    facadeMat.specularColor = Color3.Black();
    facadeMat.diffuseColor = hex('#4e3a28');
    const albedo = facadeName ? tryTexture(scene, `/art/props/${facadeName}_512.png`) : null;
    if (albedo) {
      albedo.hasAlpha = true;
      facadeMat.diffuseTexture = albedo;
      facadeMat.useAlphaFromDiffuseTexture = true;
    }
    const facadeBump = facadeName ? tryTexture(scene, `/art/props/${facadeName}_1024_normal.png`) : null;
    if (facadeBump) facadeMat.bumpTexture = facadeBump;
    const inhabitedTex = facadeName
      ? tryTexture(scene, `/art/props/${facadeName}_emissive_inhabited.png`)
      : null;
    const plainTex = facadeName ? tryTexture(scene, `/art/props/${facadeName}_emissive.png`) : null;
    const emissive = inhabitedTex ?? plainTex;
    if (emissive) {
      facadeMat.emissiveTexture = emissive;
      facadeMat.emissiveColor = hex(PALETTE.lanternAmber);
    }
    facadeEmissives.set(hs.id, { mat: facadeMat, inhabited: inhabitedTex, plain: plainTex });
    facade.material = facadeMat;
    blocks.push(facade);

    const lantern = new PointLight(
      `light_${hs.id}`,
      toV3(hs.pos, 2.9).add(new Vector3(0, 0, -hd - 2.4)),
      scene,
    );
    lantern.diffuse = hex(PALETTE.lanternAmber);
    lantern.intensity = 26;
    lantern.range = 16;

    hotspotBlocks.set(hs.id, blocks);
  }

  // Background skyline: instanced hab-block clusters outside the playfield
  // (AUDIT plan #2 — density by instancing; silhouettes over detail).
  const masterA = MeshBuilder.CreateBox('bg_master_a', { size: 1 }, scene);
  masterA.material = wallMat;
  masterA.setEnabled(false);
  const masterB = MeshBuilder.CreateBox('bg_master_b', { size: 1 }, scene);
  masterB.material = cladMat;
  masterB.setEnabled(false);
  let seed = 20260824;
  const rand = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  for (let i = 0; i < (opts.lite ? 0 : 90); i++) {
    const angle = rand() * Math.PI * 2;
    const dist = 33 + rand() * 14;
    const x = Math.cos(angle) * dist;
    const z = Math.sin(angle) * dist;
    const w = 2 + rand() * 4;
    const h = 2 + rand() * (6 + (dist - 33) * 0.5); // taller further out
    const master = rand() < 0.5 ? masterA : masterB;
    const inst = master.createInstance(`bg_block_${i}`);
    inst.scaling.set(w, h, w * (0.7 + rand() * 0.6));
    inst.position.set(x, h / 2 - 0.2, z);
    inst.rotation.y = rand() * Math.PI;
    inst.isPickable = false;
    // scatter lit window strips on ~40% of blocks
    if (rand() < 0.4) {
      const strip = MeshBuilder.CreatePlane(`bg_win_${i}`, { width: w * 0.8, height: 0.34 }, scene);
      const toward = Math.atan2(-x, -z);
      strip.position.set(x, h * (0.35 + rand() * 0.4), z);
      strip.rotation.y = toward + Math.PI;
      strip.position.x += Math.sin(toward) * (w * 0.36 + 0.05) * -1;
      strip.position.z += Math.cos(toward) * (w * 0.36 + 0.05) * -1;
      strip.material = windowStripMats[i % windowStripMats.length]!;
      strip.isPickable = false;
    }
  }

  // The illuminated lift-shaft landmark (atmosphere stack #3): a bright
  // vertical emissive at the cavern's north rim, blooming through the haze.
  const shaft = MeshBuilder.CreateCylinder('lift_shaft', { diameter: 2.6, height: 26, tessellation: 12 }, scene);
  shaft.position.set(14, 13, 44);
  const shaftMat = new StandardMaterial('mat_shaft', scene);
  shaftMat.emissiveColor = hex(PALETTE.lanternAmber).scale(0.75);
  shaftMat.diffuseColor = Color3.Black();
  shaft.material = shaftMat;
  const shaftCage = MeshBuilder.CreateBox('lift_cage', { width: 4.4, depth: 4.4, height: 27 }, scene);
  shaftCage.position.set(14, 13, 45.5);
  shaftCage.material = wallMat;

  // Team spawn pad: the asset-track spawn-marker sprite over the deck ring.
  const pad = MeshBuilder.CreateGround('spawn_pad', { width: 5, height: 5 }, scene);
  pad.position = toV3(COLONY_MAP.teamSpawn, 0.06);
  const padSpriteMat = new StandardMaterial('mat_pad_sprite', scene);
  const padTex = tryTexture(scene, '/art/placeables/spawn-marker_v1_1024.png');
  if (padTex) {
    padTex.hasAlpha = true;
    padSpriteMat.diffuseTexture = padTex;
    padSpriteMat.useAlphaFromDiffuseTexture = true;
    const padBump = tryTexture(scene, '/art/placeables/spawn-marker_v1_1024_normal.png');
    if (padBump) padSpriteMat.bumpTexture = padBump;
  } else {
    padSpriteMat.diffuseColor = hex('#54402c');
  }
  padSpriteMat.specularColor = Color3.Black();
  padSpriteMat.maxSimultaneousLights = 8;
  pad.material = padTex ? padSpriteMat : deckMat;
  const padRing = MeshBuilder.CreateTorus('spawn_ring', { diameter: 5.2, thickness: 0.12 }, scene);
  padRing.position = toV3(COLONY_MAP.teamSpawn, 0.14);
  const padMat = new StandardMaterial('mat_pad_ring', scene);
  padMat.emissiveColor = hex(PALETTE.rustAmber);
  padRing.material = padMat;

  // Lantern posts along the routes: THE sourced light of the colony.
  const lanternPosts: [number, number][] = [
    [-6, 10], [7, 12], [-14, -2], [12, -4], [-2, -8], [18, 4], [-20, 4], [2, 20], [-10, -14], [10, -18],
  ];
  const postMat = new StandardMaterial('mat_post', scene);
  postMat.diffuseColor = hex('#2e2018');
  const bulbMat = new StandardMaterial('mat_bulb', scene);
  bulbMat.emissiveColor = hex(PALETTE.lanternAmber);
  bulbMat.diffuseColor = Color3.Black();
  const haloMat = new StandardMaterial('mat_lantern_halo', scene);
  const haloTex = tryTexture(scene, '/art/vfx/glow-soft_v1_256.png');
  if (haloTex) {
    haloTex.hasAlpha = true;
    haloMat.emissiveTexture = haloTex;
    haloMat.opacityTexture = haloTex;
  }
  haloMat.diffuseColor = Color3.Black();
  haloMat.emissiveColor = hex(PALETTE.lanternAmber);
  haloMat.disableLighting = true;
  haloMat.alphaMode = 1; // additive halo (better than a flat plane — asset track)
  lanternPosts.forEach(([x, z], i) => {
    const post = MeshBuilder.CreateCylinder(`post_${i}`, { diameter: 0.16, height: 3.4 }, scene);
    post.position.set(x, 1.7, z);
    post.material = postMat;
    const bulb = MeshBuilder.CreateSphere(`bulb_${i}`, { diameter: 0.42 }, scene);
    bulb.position.set(x, 3.5, z);
    bulb.material = bulbMat;
    const halo = MeshBuilder.CreatePlane(`halo_${i}`, { size: 2.6 }, scene);
    halo.position.set(x, 3.5, z);
    halo.billboardMode = 7; // BILLBOARDMODE_ALL
    halo.material = haloMat;
    halo.isPickable = false;
    const light = new PointLight(`lantern_${i}`, new Vector3(x, 3.6, z), scene);
    light.diffuse = hex(PALETTE.lanternAmber);
    light.intensity = 10;
    light.range = 13;
  });

  // Entry tunnels: dark mouths in the cavern edge + pulse marker ring.
  const tunnelMarkers = new Map<string, Mesh>();
  const mouthMat = new StandardMaterial('mat_mouth', scene);
  mouthMat.diffuseColor = hex('#0a0503');
  mouthMat.specularColor = Color3.Black();
  // Breach-mouth dressing (asset-track drop #3): stone arch + dark maw card.
  let breachMat: StandardMaterial | null = null;
  const breachTex = tryTexture(scene, '/art/props/breach-mouth_v1_512.png');
  if (breachTex) {
    breachTex.hasAlpha = true;
    breachMat = new StandardMaterial('mat_breach', scene);
    breachMat.diffuseTexture = breachTex;
    breachMat.useAlphaFromDiffuseTexture = true;
    breachMat.specularColor = Color3.Black();
    breachMat.maxSimultaneousLights = 8;
    const breachBump = tryTexture(scene, '/art/props/breach-mouth_v1_1024_normal.png');
    if (breachBump) breachMat.bumpTexture = breachBump;
  }
  for (const tunnel of COLONY_MAP.entryTunnels) {
    const frame = MeshBuilder.CreateBox(`tunnel_${tunnel.id}`, { width: 4.4, depth: 2.2, height: 3.6 }, scene);
    frame.position = toV3(tunnel.pos, 1.8);
    frame.material = wallMat;
    const mouth = MeshBuilder.CreatePlane(`mouth_${tunnel.id}`, { width: 5.6, height: 4.6 }, scene);
    mouth.position = toV3(tunnel.pos, 2.1);
    mouth.lookAt(toV3(COLONY_MAP.teamSpawn, 2.1));
    mouth.position.addInPlace(mouth.forward.scale(1.25));
    mouth.material = breachMat ?? mouthMat;

    // R-63 active-entry pulse: red concentric warning decal (asset track)
    const ring = MeshBuilder.CreatePlane(`marker_${tunnel.id}`, { size: 6.4 }, scene);
    ring.rotation.x = Math.PI / 2;
    ring.position = toV3(tunnel.pos, 0.12);
    const ringMat = new StandardMaterial(`mat_marker_${tunnel.id}`, scene);
    const warnTex = tryTexture(scene, '/art/ui/world/entry-warning_v1_256.png');
    if (warnTex) {
      warnTex.hasAlpha = true;
      ringMat.emissiveTexture = warnTex;
      ringMat.opacityTexture = warnTex;
    }
    ringMat.emissiveColor = hex(PALETTE.emberRed).scale(1.4);
    ringMat.diffuseColor = Color3.Black();
    ringMat.disableLighting = true;
    ringMat.alphaMode = 1; // additive
    ring.material = ringMat;
    ring.visibility = 0; // invisible until the planning preview pulses it
    ring.isPickable = false;
    tunnelMarkers.set(tunnel.id, ring);
  }

  // R-12 emptied-shelter marking: dark smoke-ring decal, toggled by the shell.
  const lostMarkers = new Map<string, Mesh>();
  const lostMat = new StandardMaterial('mat_lost', scene);
  const lostTex = tryTexture(scene, '/art/ui/world/lost-hotspot_v1_256.png');
  if (lostTex) {
    lostTex.hasAlpha = true;
    lostMat.diffuseTexture = lostTex;
    lostMat.opacityTexture = lostTex;
  }
  lostMat.diffuseColor = Color3.Black();
  lostMat.emissiveColor = hex('#180c06');
  lostMat.disableLighting = true;
  for (const hs of COLONY_MAP.hotspots) {
    const decal = MeshBuilder.CreatePlane(`lost_${hs.id}`, { size: Math.max(...hs.halfExtents) * 3.4 }, scene);
    decal.rotation.x = Math.PI / 2;
    decal.position = toV3(hs.pos, 0.09);
    decal.material = lostMat;
    decal.setEnabled(false);
    decal.isPickable = false;
    glow.addExcludedMesh(decal); // dark smoke decal — glow renders it near-white otherwise
    lostMarkers.set(hs.id, decal);
  }

  return { camera, tunnelMarkers, hotspotBlocks, lostMarkers, facadeEmissives, glow };
}
