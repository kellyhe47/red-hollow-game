// The Lantern Deep colony scene (DEC-025 palette/lighting + DEC-026
// presentation), assembled per the owner-approved fidelity plan in
// art/AUDIT.md and the township directive (2026-08-26): family homes stacked
// in tiers, carved into rock, stone stairwells and bridges, street-level
// awnings/depots — rock reads CARVED, not built from timber. Township tiles
// (docs/comfy-prompts/06) drop in via fallback chains when they land.
// Built headlessly-testable: everything works under NullEngine.

import { Scene } from '@babylonjs/core/scene';
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { PointLight } from '@babylonjs/core/Lights/pointLight';
import { GlowLayer } from '@babylonjs/core/Layers/glowLayer';
import { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import '@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
// side-effect only: buildBanner/skyline call mesh.createInstance(), which
// Babylon's tree-shaken build refuses unless InstancedMesh is registered
import '@babylonjs/core/Meshes/instancedMesh';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { DefaultRenderingPipeline } from '@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/defaultRenderingPipeline';
import { COLONY_MAP } from '@red-hollow/sim';
import { breachMouth2D, STREETS, STREET_WIDTH } from './street-geometry.js';
import { attachRooftopLandmark } from './rooftop-landmarks.js';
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

/** Load urls[0]; on failure fall through to the next. Applies uv + slot via
 * `assign` for whichever loads. Township tiles drop in ahead of the stand-ins. */
function chainTexture(
  scene: Scene,
  urls: string[],
  u: number,
  v: number,
  assign: (t: Texture) => void,
): void {
  const [head, ...rest] = urls;
  if (!head) return;
  try {
    const tex = new Texture(head, scene, undefined, undefined, undefined, () => {
      tex.uScale = u;
      tex.vScale = v;
      assign(tex);
    }, () => {
      chainTexture(scene, rest, u, v, assign);
    });
  } catch {
    chainTexture(scene, rest, u, v, assign);
  }
}

/** Material whose maps prefer the township tile set and fall back to the
 * existing committed sets until the 06-brief tiles land. */
function townshipMaterial(
  scene: Scene,
  name: string,
  slug: string | null,
  fallbackBase: string | null,
  fallbackColor: string,
  u = 2,
  v = 2,
): StandardMaterial {
  const mat = new StandardMaterial(name, scene);
  mat.diffuseColor = hex(fallbackColor);
  mat.specularColor = new Color3(0.04, 0.03, 0.02);
  mat.maxSimultaneousLights = 8;
  const bases = [
    ...(slug ? [`/art/textures/${slug}_v1`] : []),
    ...(fallbackBase ? [fallbackBase] : []),
  ];
  chainTexture(scene, bases.map((b) => `${b}_512.png`), u, v, (t) => (mat.diffuseTexture = t));
  chainTexture(scene, bases.map((b) => `${b}_normal.png`), u, v, (t) => (mat.bumpTexture = t));
  chainTexture(scene, bases.map((b) => `${b}_ao.png`), u, v, (t) => (mat.ambientTexture = t));
  return mat;
}

function surfaceMaterial(
  scene: Scene,
  name: string,
  base: string,
  fallback: string,
  u = 2,
  v = 2,
): StandardMaterial {
  return townshipMaterial(scene, name, null, base, fallback, u, v);
}

interface TownshipMats {
  walls: StandardMaterial[];
  lintel: StandardMaterial;
  roof: StandardMaterial;
  roofEdge: StandardMaterial;
  stairs: StandardMaterial;
  bridge: StandardMaterial;
  awning: StandardMaterial;
  depot: StandardMaterial;
  windowStrips: StandardMaterial[];
}

interface ClusterOpts {
  prefix: string;
  cx: number;
  cz: number;
  baseW: number;
  baseD: number;
  baseH: number;
  tiers: number;
  /** Street-level dressing: lintel base, awning, depot door. */
  street: boolean;
  /** Protected hotspot shells keep the new hab material around tier zero. */
  protectedGroundFloor?: boolean;
  windowChance: number;
}

interface ClusterResult {
  meshes: Mesh[];
  topY: number;
  topW: number;
  /** World center + yaw of the top tier's roof (tier jitter drifts it). */
  topX: number;
  topZ: number;
  topRot: number;
}

/** One township cluster: tiered shrinking levels carved from rock, flat rock
 * roof with a stone edge course, a stairwell strip, street-level life. */
function buildCluster(
  scene: Scene,
  mats: TownshipMats,
  rand: () => number,
  o: ClusterOpts,
): ClusterResult {
  const meshes: Mesh[] = [];
  let w = o.baseW;
  let d = o.baseD;
  let y = 0;
  let ox = 0;
  let oz = 0;
  let rot = (rand() - 0.5) * 0.14;

  for (let t = 0; t < o.tiers; t++) {
    const h = t === 0 ? o.baseH : o.baseH * (0.68 + rand() * 0.22);
    const hasWindow = (t > 0 || !o.street) && rand() < o.windowChance;
    const box = MeshBuilder.CreateBox(`${o.prefix}_t${t}`, { width: w, depth: d, height: h }, scene);
    box.position.set(o.cx + ox, y + h / 2, o.cz + oz);
    box.rotation.y = rot;
    // Keep the frontier lintel treatment near the PRD's ~30% accent share;
    // protected buildings use the coherent hab shell on every ground-floor
    // face; ordinary street buildings may still carry the accent material.
    const useHabGroundFloor = t === 0 && o.protectedGroundFloor;
    const lintelRoll = t === 0 && o.street ? rand() : 1;
    const useLintel = t === 0 && o.street && !useHabGroundFloor && lintelRoll < 0.3;
    const wallCount = hasWindow || useHabGroundFloor
      ? Math.min(2, mats.walls.length)
      : mats.walls.length;
    box.material = useLintel ? mats.lintel : mats.walls[Math.floor(rand() * wallCount)]!;
    box.isPickable = false;
    box.receiveShadows = true; // card shadows land on walls, not just the ground
    meshes.push(box);

    // A framed window panel dresses only one face, so a box never reads as
    // the same texture wrapped around every side. Non-street single-tier
    // homes are eligible too; street bases already have doors/awnings.
    if (hasWindow) {
      const onFront = rand() < 0.68;
      const side = rand() < 0.5 ? 1 : -1;
      const panelW = Math.min(2.15, (onFront ? w : d) * 0.58);
      const panelH = Math.min(1.35, h * 0.48);
      const strip = MeshBuilder.CreatePlane(
        `${o.prefix}_win${t}`,
        { width: panelW, height: panelH },
        scene,
      );
      const localX = onFront ? 0 : side * (w / 2 + 0.03);
      const localZ = onFront ? -d / 2 - 0.03 : 0;
      strip.position.set(
        o.cx + ox + localX * Math.cos(rot) + localZ * Math.sin(rot),
        y + h * 0.55,
        o.cz + oz - localX * Math.sin(rot) + localZ * Math.cos(rot),
      );
      strip.rotation.y = onFront ? Math.PI + rot : (side > 0 ? -Math.PI / 2 : Math.PI / 2) + rot;
      strip.material = mats.windowStrips[Math.floor(rand() * mats.windowStrips.length)]!;
      strip.isPickable = false;
      meshes.push(strip);
    }

    // Cap every tier, not just the highest one. Otherwise the exposed ledges
    // inherit the box's wall UVs and read as masonry/shingles from above.
    const tierTop = y + h;
    const edge = MeshBuilder.CreateBox(
      `${o.prefix}_roofedge${t}`,
      { width: w + 0.26, depth: d + 0.26, height: 0.2 },
      scene,
    );
    edge.position.set(o.cx + ox, tierTop + 0.1, o.cz + oz);
    edge.rotation.y = rot;
    edge.material = mats.roofEdge;
    edge.isPickable = false;
    meshes.push(edge);
    const slab = MeshBuilder.CreateBox(
      `${o.prefix}_roof${t}`,
      { width: w - 0.1, depth: d - 0.1, height: 0.14 },
      scene,
    );
    slab.position.set(o.cx + ox, tierTop + 0.27, o.cz + oz);
    slab.rotation.y = rot;
    slab.material = mats.roof;
    slab.isPickable = false;
    meshes.push(slab);

    y += h;
    if (t < o.tiers - 1) {
      const shrink = 0.6 + rand() * 0.18;
      const nw = w * shrink;
      const nd = d * shrink;
      ox += (rand() - 0.5) * (w - nw) * 0.8;
      oz += (rand() - 0.5) * (d - nd) * 0.8;
      w = nw;
      d = nd;
      rot += (rand() - 0.5) * 0.18;
    }
  }

  const topY = y + 0.34;

  // stairwell strip climbing a face — the levels are REACHED, not decorative
  const stairH = Math.min(y, o.baseH * 2.1);
  const stairs = MeshBuilder.CreatePlane(`${o.prefix}_stairs`, { width: 0.95, height: stairH }, scene);
  const side = rand() < 0.5 ? 1 : -1;
  stairs.position.set(o.cx + side * (o.baseW / 2 + 0.03), stairH / 2, o.cz + (rand() - 0.5) * o.baseD * 0.4);
  stairs.rotation.y = side > 0 ? -Math.PI / 2 : Math.PI / 2;
  stairs.material = mats.stairs; // shared; vScale is fixed at material creation
  stairs.isPickable = false;
  meshes.push(stairs);

  if (o.street) {
    // bazaar awning jutting toward the playfield (south face)
    const awn = MeshBuilder.CreatePlane(`${o.prefix}_awning`, { width: o.baseW * (0.4 + rand() * 0.25), height: 1.25 }, scene);
    awn.position.set(o.cx + (rand() - 0.5) * o.baseW * 0.4, 2.25, o.cz - o.baseD / 2 - 0.55);
    awn.rotation.x = 0.9; // top edge hinges to wall; lower edge slopes outward
    awn.material = mats.awning;
    awn.isPickable = false;
    awn.material.backFaceCulling = false;
    meshes.push(awn);
    // depot rolling door on a ground-level face
    if (rand() < 0.75) {
      const door = MeshBuilder.CreatePlane(`${o.prefix}_depot`, { width: 1.7, height: 2.1 }, scene);
      door.position.set(o.cx + o.baseW * (rand() - 0.5) * 0.5, 1.05, o.cz - o.baseD / 2 - 0.04);
      door.rotation.y = Math.PI;
      door.material = mats.depot;
      door.isPickable = false;
      meshes.push(door);
    }
  }

  // (roofline clutter cards removed, owner 2026-08-26: barrels/lanterns on
  // roofs made no sense — barrels now stand at street level, see barrel
  // standees in buildEnvironment)

  return { meshes, topY, topW: w, topX: o.cx + ox, topZ: o.cz + oz, topRot: rot };
}

/** Clusters are kept this far off every breach tunnel: the monsters come out
 * of a bored archway in the cavern wall, never out of somebody's house
 * (owner 2026-08-26). */
export const TUNNEL_CLEAR_RADIUS = 21;

export function nearTunnel(x: number, z: number, radius = TUNNEL_CLEAR_RADIUS): boolean {
  return COLONY_MAP.entryTunnels.some(
    (t) => Math.hypot(x - t.pos[0], z - t.pos[1]) < radius,
  );
}

/** World point of a breach mouth's inner face — where its approach path starts. */
export function breachMouth(pos: readonly [number, number], y = 0): Vector3 {
  const [x, z] = breachMouth2D(pos);
  return new Vector3(x, y, z);
}

/** A breach archway: a rock wall face bored through by a round-topped tunnel
 * mouth, with a black throat receding into the cavern wall. Built from
 * corbelled courses (two blocks per course, the gap closing toward the crown)
 * so the opening is a real hole in real geometry — no cutout cards (DEC-028). */
function buildBreachArch(
  scene: Scene,
  prefix: string,
  pos: readonly [number, number],
  rock: StandardMaterial,
  voidMat: StandardMaterial,
): { meshes: Mesh[]; center: Vector3; inward: Vector3 } {
  // Face the opening at the colony centre; the wall runs across that axis.
  const inward = new Vector3(
    COLONY_MAP.teamSpawn[0] - pos[0],
    0,
    COLONY_MAP.teamSpawn[1] - pos[1],
  ).normalize();
  const right = new Vector3(-inward.z, 0, inward.x);
  const yaw = Math.atan2(inward.x, inward.z);

  const OPEN_HALF = 3.6; // half-width of the mouth
  const PIER_TOP = 4.4; // straight jamb height before the arch springs
  const CROWN = PIER_TOP + OPEN_HALF; // 8.0 — top of the round arch
  const WALL_HALF = 11; // wall face runs well past the mouth
  const WALL_TOP = 14;
  const DEPTH = 5.5;
  const COURSES = 11;

  const outward = inward.scale(-1);
  const base = breachMouth(pos).add(outward.scale(DEPTH / 2));

  const meshes: Mesh[] = [];
  // `u` is the offset along the wall, `y` the height, both in the local frame.
  const block = (name: string, u: number, y: number, w: number, h: number, d = DEPTH) => {
    if (w <= 0.05 || h <= 0.05) return;
    const box = MeshBuilder.CreateBox(name, { width: w, depth: d, height: h }, scene);
    box.position = base.add(right.scale(u)).add(new Vector3(0, y, 0));
    box.rotation.y = yaw;
    box.material = rock;
    box.isPickable = false;
    box.receiveShadows = true;
    meshes.push(box);
  };

  // Jambs either side of the mouth.
  const jambW = WALL_HALF - OPEN_HALF;
  block(`${prefix}_jamb_l`, -(OPEN_HALF + jambW / 2), PIER_TOP / 2, jambW, PIER_TOP);
  block(`${prefix}_jamb_r`, OPEN_HALF + jambW / 2, PIER_TOP / 2, jambW, PIER_TOP);

  // Corbelled courses: the gap closes on a circle of radius OPEN_HALF.
  const courseH = OPEN_HALF / COURSES;
  for (let c = 0; c < COURSES; c++) {
    const y0 = PIER_TOP + c * courseH;
    // half-gap taken at the course's BOTTOM edge so no course steps into the
    // opening — the stepped inner faces stay outside the arch circle.
    const dy = Math.min(OPEN_HALF, c * courseH);
    const gap = Math.sqrt(Math.max(0, OPEN_HALF * OPEN_HALF - dy * dy));
    const w = WALL_HALF - gap;
    block(`${prefix}_arch_l${c}`, -(gap + w / 2), y0 + courseH / 2, w, courseH, DEPTH - c * 0.12);
    block(`${prefix}_arch_r${c}`, gap + w / 2, y0 + courseH / 2, w, courseH, DEPTH - c * 0.12);
  }

  // Solid mass above the crown, plus a lintel band that reads as cut stone.
  block(`${prefix}_lintel`, 0, CROWN + 0.45, WALL_HALF * 2 + 1.2, 0.9, DEPTH + 0.5);
  block(`${prefix}_mass`, 0, (CROWN + 0.9 + WALL_TOP) / 2, WALL_HALF * 2, WALL_TOP - CROWN - 0.9);
  // Return walls running outward from each end: the face reads as rock the
  // colony is dug into, not a free-standing slab, and they stay narrow enough
  // to leave the north-rim lift shaft standing clear.
  for (const s of [-1, 1]) {
    const ret = MeshBuilder.CreateBox(
      `${prefix}_return_${s > 0 ? 'r' : 'l'}`,
      { width: 2.4, depth: 12, height: WALL_TOP + 2 },
      scene,
    );
    ret.position = base
      .add(right.scale(s * (WALL_HALF - 1)))
      .add(inward.scale(-(6 + DEPTH / 2)))
      .add(new Vector3(0, (WALL_TOP + 2) / 2, 0));
    ret.rotation.y = yaw + s * 0.05;
    ret.material = rock;
    ret.isPickable = false;
    meshes.push(ret);
  }

  // The black throat: a boxed void receding outward behind the opening, so
  // the mouth reads as a tunnel bored into the wall and not a painted hole.
  // kept short enough that no rim cluster can poke into the far end and show
  // through the mouth as lit stone
  const throatLen = 10;
  const throat = MeshBuilder.CreateBox(
    `${prefix}_throat`,
    { width: OPEN_HALF * 2 - 0.2, depth: throatLen, height: CROWN, sideOrientation: 1 },
    scene,
  );
  // floor sits just above the ground/street decals so the tunnel bed reads
  // black — otherwise the lit cavern floor shows through the mouth
  throat.position = base
    .add(inward.scale(-(throatLen / 2 - 0.6)))
    .add(new Vector3(0, 0.08 + CROWN / 2, 0));
  throat.rotation.y = yaw;
  throat.material = voidMat;
  throat.isPickable = false;
  meshes.push(throat);

  return { meshes, center: base, inward };
}

export interface EnvironmentHandles {
  camera: ArcRotateCamera;
  tunnelMarkers: Map<string, Mesh>;
  hotspotBlocks: Map<string, Mesh[]>;
  /** R-12 lost-shelter smoke-ring decals, keyed by hotspot id. */
  lostMarkers: Map<string, Mesh>;
  /** Facade emissive swap: inhabited silhouettes vs plain-dark on loss. */
  facadeEmissives: Map<string, { mat: StandardMaterial; inhabited: Texture | null; plain: Texture | null }>;
  /** Playfield geometry that can hide character cards — fed to OccluderFader,
   * one group per building so a blocking cluster dims as a unit. */
  occluderGroups: Mesh[][];
  /** Key-light shadow map for character cards (null in lite mode). */
  shadows: ShadowGenerator | null;
  /** Civilian-shelter presence markers (string lights + amber ground ring),
   * keyed by hotspot id — the shell darkens them when the shelter is lost. */
  shelterMarkers: Map<string, Mesh[]>;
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

  // Warm cavern fill: bright enough that the whole map reads, still amber.
  const ambient = new HemisphericLight('ambient', new Vector3(0, 1, 0), scene);
  ambient.intensity = 0.85;
  ambient.diffuse = hex('#8a5c36');
  ambient.groundColor = hex('#4a3320');
  ambient.specular = Color3.Black();

  // Key light angled with the camera so the cluster walls facing the view
  // (and their side faces) pick up shape — hemispheric alone leaves the
  // vertical carved-rock sides flat/dark.
  const key = new DirectionalLight('key', new Vector3(0.45, -0.85, 0.6), scene);
  key.intensity = 0.55;
  key.diffuse = hex('#c9925a');
  key.specular = Color3.Black();

  // Character cards cast a soft directional shadow from the key light —
  // the contact blob alone reads as floating; a cast shadow grounds the
  // figure in the 3D space (dimensionality pass). Casters are registered by
  // the binder; transparencyShadow keys the shadow off each card's alpha.
  let shadows: ShadowGenerator | null = null;
  if (!opts.lite) {
    key.autoCalcShadowZBounds = true;
    shadows = new ShadowGenerator(1024, key);
    shadows.transparencyShadow = true;
    shadows.usePercentageCloserFiltering = true;
    shadows.setDarkness(0.55); // warm scene: shadows dim, never black
  }

  // Opposing fill so cluster faces angled away from the key don't fall to
  // black — dimmer and cooler-amber to keep the key's shaping legible.
  const fill = new DirectionalLight('fill', new Vector3(-0.5, -0.7, -0.4), scene);
  fill.intensity = 0.4;
  fill.diffuse = hex('#8a5c36');
  fill.specular = Color3.Black();

  // Atmosphere: warm exponential fog in the sienna near-black (thinned so the
  // far edge of the colony stays visible from the locked camera).
  scene.fogMode = Scene.FOGMODE_EXP2;
  scene.fogDensity = 0.004;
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
    // Tone mapping stays OFF. ACES was tried here to stop the 16-lamp lantern
    // rig clipping lit surfaces past 1.0 (the "flat pale sticker" read on the
    // cards), but it crushed the whole scene: the pinned combat snapshot went
    // dark and muddy, and paying for the roll-off with exposure (tested up to
    // 1.75) only trades the darkness for a washed, desaturated grade that
    // flattens the Lantern Deep reds and ambers. Clipping a few lamp cores is
    // cheaper than losing the palette. If highlight roll-off is revisited,
    // recalibrate the LIGHT RIG rather than the post grade, and re-baseline
    // e2e/visual.spec.ts-snapshots/combat-darwin.png as a deliberate change.
    pipeline.imageProcessing.toneMappingEnabled = false;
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
  const ground = MeshBuilder.CreateGround('ground', { width: hx * 2 + 50, height: hz * 2 + 50 }, scene);
  ground.material = surfaceMaterial(scene, 'mat_ground', '/art/textures/cavern-ground_v1', '#4a2f1c', 13, 13);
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
    const from = breachMouth(tunnel.pos, 0.035);
    const to = toV3(COLONY_MAP.teamSpawn, 0.035);
    const mid = Vector3.Center(from, to);
    const len = Vector3.Distance(from, to);
    const strip = MeshBuilder.CreateGround(`path_${tunnel.id}`, { width: 3.4, height: len }, scene);
    strip.position = mid;
    strip.rotation.y = Math.atan2(to.x - from.x, to.z - from.z);
    strip.material = pathMat;
    strip.isPickable = false;
    strip.receiveShadows = true; // streets overlay the ground — they must catch card shadows too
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

  // ---- Township material bank (06-brief tiles first, stand-ins until then).
  // Carved rock dominates; timber/brass wear rides the lintel walls (~30%).
  // Tints ride on top of already-dark textures (they multiply) — keep them
  // mid-bright or the carved-rock sides read as black under the cavern light.
  const habWall = surfaceMaterial(scene, 'mat_hab_wall_v2', '/art/textures/hab-wall-base_v2', '#cda38c', 1.3, 1.3);
  const habWallB = surfaceMaterial(scene, 'mat_hab_wall_v2_b', '/art/textures/hab-wall-base_v2', '#b98b78', 1.8, 1.5);
  const carvedA = townshipMaterial(scene, 'mat_carved_home', 'carved-home-wall', '/art/textures/sandstone-wall_v1', '#82593c');
  const masonry = townshipMaterial(scene, 'mat_masonry', 'stacked-masonry-wall', '/art/textures/colony-wall_v1', '#724f38');
  const lintel = townshipMaterial(scene, 'mat_lintel', 'township-lintel-wall', '/art/textures/saloon-planking_v2', '#855d38');
  const flatRoof = surfaceMaterial(scene, 'mat_flat_roof_v2', '/art/textures/flat-hab-roof_v2', '#d2a07f', 1.15, 1.15);
  const stairsMat = townshipMaterial(scene, 'mat_stairs', 'stone-stairs', '/art/textures/gravel-border_v1', '#6b4d34', 1, 4);
  const bridgeMat = townshipMaterial(scene, 'mat_bridge', 'bridge-planks', '/art/textures/saloon-planking_v2', '#715432', 1, 3);
  const awningMat = townshipMaterial(scene, 'mat_awning', 'bazaar-awning', null, '#5e3c26', 1.4, 1);
  const depotMat = townshipMaterial(scene, 'mat_depot', 'depot-door', '/art/textures/metal-floor-plate_v2', '#4a4038', 1, 1);
  const deckMat = surfaceMaterial(scene, 'mat_deck', '/art/textures/colony-decking_v1', '#54402c', 3, 3);

  // Occasional framed window-wall panels. Multiple materials add restrained
  // brightness variation without making the whole wall an emissive card.
  const windowStripMats: StandardMaterial[] = [];
  for (let v = 0; v < 4; v++) {
    const m = new StandardMaterial(`mat_window_panel_${v}`, scene);
    const windowUrl = '/art/textures/hab-window-wall_v2_512.png';
    m.diffuseTexture = tryTexture(scene, windowUrl);
    // Reusing the albedo as a low-strength emissive source makes the amber
    // panes carry farther than the darker surrounding wall pixels.
    m.emissiveTexture = tryTexture(scene, windowUrl);
    m.diffuseColor = new Color3(0.88 + v * 0.03, 0.76 + v * 0.025, 0.68 + v * 0.02);
    m.emissiveColor = hex(PALETTE.lanternAmber).scale(0.12 + v * 0.025);
    m.specularColor = Color3.Black();
    m.backFaceCulling = false;
    windowStripMats.push(m);
  }

  // Street barrels — REAL 3D geometry (DEC-028: environment assets are never
  // flat cards). Timber-wrapped cylinders with dark iron hoops; a cluster is
  // two uprights + sometimes one tipped on its side.
  const barrelWoodMat = new StandardMaterial('mat_barrel_wood', scene);
  barrelWoodMat.diffuseColor = hex('#6b4a2c');
  barrelWoodMat.specularColor = Color3.Black();
  barrelWoodMat.maxSimultaneousLights = 8;
  const barrelWoodTex = tryTexture(scene, '/art/textures/saloon-planking_v2_512.png');
  if (barrelWoodTex) {
    barrelWoodTex.uScale = 1.6;
    barrelWoodTex.vScale = 0.7;
    barrelWoodMat.diffuseTexture = barrelWoodTex;
  }
  const barrelHoopMat = new StandardMaterial('mat_barrel_hoop', scene);
  barrelHoopMat.diffuseColor = hex('#2b241c');
  barrelHoopMat.specularColor = Color3.Black();
  let barrelIdx = 0;
  const addBarrel = (
    x: number,
    z: number,
    h: number,
    dia: number,
    tipped: boolean,
    yaw: number,
  ): void => {
    const i = barrelIdx++;
    const body = MeshBuilder.CreateCylinder(
      `barrel_${i}`,
      { diameter: dia, height: h, tessellation: 10 },
      scene,
    );
    if (tipped) {
      body.rotation.set(0, yaw, Math.PI / 2);
      body.position.set(x, dia / 2, z);
    } else {
      body.rotation.y = yaw;
      body.position.set(x, h / 2, z);
    }
    body.material = barrelWoodMat;
    body.isPickable = false;
    body.receiveShadows = true;
    for (const frac of [0.28, 0.72]) {
      const hoop = MeshBuilder.CreateTorus(
        `barrel_hoop_${i}_${frac}`,
        { diameter: dia * 1.01, thickness: 0.025, tessellation: 12 },
        scene,
      );
      hoop.parent = body; // inherits the tipped rotation
      hoop.position.y = (frac - 0.5) * h;
      hoop.material = barrelHoopMat;
      hoop.isPickable = false;
    }
  };
  /** Small barrel cluster at a building's street corner. */
  const addBarrelStandee = (idx: number, x: number, z: number): void => {
    const yaw = rand() * Math.PI;
    addBarrel(x, z, 0.62, 0.42, false, yaw);
    addBarrel(x + 0.42, z + 0.14, 0.5, 0.36, false, yaw + 1.2);
    if (rand() < 0.5) addBarrel(x - 0.28, z + 0.4, 0.5, 0.34, true, yaw + 0.6);
  };

  const townshipMats: TownshipMats = {
    walls: [habWall, habWallB, carvedA, masonry],
    lintel,
    roof: flatRoof,
    roofEdge: masonry,
    stairs: stairsMat,
    bridge: bridgeMat,
    awning: awningMat,
    depot: depotMat,
    windowStrips: windowStripMats,
  };

  let seed = 20260824;
  const rand = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };

  // Hotspot shelters: tiered carved-home clusters; the painted facade with its
  // inhabited window emissive stays the shelter's street face + identity.
  const occluderGroups: Mesh[][] = [];
  const hotspotBlocks = new Map<string, Mesh[]>();
  const shelterMarkers = new Map<string, Mesh[]>();
  // Shared shelter-marker materials: warm string-light bulbs + amber ring.
  const shelterBulbMat = new StandardMaterial('mat_shelter_bulb', scene);
  shelterBulbMat.emissiveColor = hex(PALETTE.lanternAmber);
  shelterBulbMat.diffuseColor = Color3.Black();
  const shelterRingMat = new StandardMaterial('mat_shelter_ring', scene);
  shelterRingMat.emissiveColor = hex(PALETTE.lanternAmber).scale(0.8);
  shelterRingMat.diffuseColor = Color3.Black();
  shelterRingMat.disableLighting = true;
  // ground marker: must never depth-occlude characters (cards render in a
  // later group and paint over; see binder CARD_RENDER_GROUP)
  shelterRingMat.disableDepthWrite = true;
  const facadeEmissives = new Map<string, { mat: StandardMaterial; inhabited: Texture | null; plain: Texture | null }>();
  for (const hs of COLONY_MAP.hotspots) {
    const [hw, hd] = hs.halfExtents;
    const cluster = buildCluster(scene, townshipMats, rand, {
      prefix: `hs_${hs.id}`,
      cx: hs.pos[0],
      cz: hs.pos[1],
      baseW: hw * 2,
      baseD: hd * 2,
      baseH: 3.2,
      tiers: 3,
      street: true,
      protectedGroundFloor: true,
      windowChance: 1,
    });
    const blocks: Mesh[] = [...cluster.meshes];

    // Chapel identity (owner 2026-08-26): a solid timber cross on the top
    // roof — real 3D boxes (post + crossbar), key-lit and shadowed like the
    // building, with a faint warm emissive so the silhouette still reads
    // against the dark cavern dome.
    if (hs.id === 'hs_chapel') {
      const crossMat = new StandardMaterial('mat_chapel_cross', scene);
      crossMat.diffuseColor = hex('#5a3d24');
      crossMat.emissiveColor = hex(PALETTE.lanternAmber).scale(0.16);
      crossMat.specularColor = Color3.Black();
      crossMat.maxSimultaneousLights = 8;
      const post = MeshBuilder.CreateBox(
        `hs_${hs.id}_cross_post`,
        { width: 0.16, height: 1.7, depth: 0.16 },
        scene,
      );
      post.position.set(cluster.topX, cluster.topY + 0.85, cluster.topZ);
      const bar = MeshBuilder.CreateBox(
        `hs_${hs.id}_cross_bar`,
        { width: 1.0, height: 0.18, depth: 0.18 },
        scene,
      );
      bar.position.set(cluster.topX, cluster.topY + 1.2, cluster.topZ);
      for (const part of [post, bar]) {
        part.rotation.y = cluster.topRot;
        part.material = crossMat;
        part.isPickable = false;
        part.receiveShadows = true;
        blocks.push(part);
      }
    }

    // Painted hab facade on the spawn-facing side, windows lit via the
    // derived emissive mask (silhouettes vanish on loss — strict swap).
    const facadeName = FACADES[hs.id];
    const facade = MeshBuilder.CreatePlane(`hs_${hs.id}_facade`, { width: hw * 2, height: 3.2 }, scene);
    facade.position = toV3(hs.pos, 1.6);
    facade.position.z -= hd + 0.08;
    facade.rotation.y = Math.PI; // face south toward the playfield
    const facadeMat = new StandardMaterial(`mat_facade_${hs.id}`, scene);
    facadeMat.specularColor = Color3.Black();
    facadeMat.diffuseColor = hex('#4e3a28');
    facadeMat.maxSimultaneousLights = 8;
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

    // "Civilians inside" must read at a glance (owner 2026-08-26): a string
    // of warm bulbs strung around the whole tier-0 roof edge + an amber
    // ground ring. The shell darkens both when the shelter is lost (R-12).
    const markers: Mesh[] = [];
    {
      // walk the roof-edge perimeter; sag per span so each edge reads as a
      // hung string, not a straight rail
      const ox = hw + 0.14;
      const oz = hd + 0.14;
      const corners: [number, number][] = [
        [-ox, -oz], [ox, -oz], [ox, oz], [-ox, oz],
      ];
      let bulbIdx = 0;
      for (let e = 0; e < 4; e++) {
        const [ax, az] = corners[e]!;
        const [bx2, bz2] = corners[(e + 1) % 4]!;
        const len = Math.hypot(bx2 - ax, bz2 - az);
        const count = Math.max(3, Math.round(len / 1.1));
        for (let b = 0; b < count; b++) {
          const t = (b + 0.5) / count;
          const bulb = MeshBuilder.CreateSphere(
            `shelter_bulb_${hs.id}_${bulbIdx++}`,
            { diameter: 0.22, segments: 6 },
            scene,
          );
          const sag = 0.28 * Math.sin(Math.PI * t);
          bulb.position.set(
            hs.pos[0] + ax + (bx2 - ax) * t,
            3.45 - sag,
            hs.pos[1] + az + (bz2 - az) * t,
          );
          bulb.material = shelterBulbMat;
          bulb.isPickable = false;
          markers.push(bulb);
        }
      }
    }
    const ring = MeshBuilder.CreateTorus(
      `shelter_ring_${hs.id}`,
      { diameter: Math.max(hw, hd) * 2 + 3.6, thickness: 0.09, tessellation: 48 },
      scene,
    );
    ring.position = toV3(hs.pos, 0.1);
    ring.material = shelterRingMat;
    ring.isPickable = false;
    markers.push(ring);
    shelterMarkers.set(hs.id, markers);

    hotspotBlocks.set(hs.id, blocks);
    const occluderGroup = [...blocks, ...markers];
    occluderGroups.push(occluderGroup); // markers ghost with the building

    // Saloon and Homestead identity comes from real GLB geometry on the top
    // roof. Loading stays non-blocking so the colony still builds if an art
    // file is absent; when it lands, it joins the same occlusion groups as the
    // shelter and follows the tier jitter's exact centre + yaw.
    void attachRooftopLandmark(scene, hs.id, {
      x: cluster.topX,
      y: cluster.topY + 0.02,
      z: cluster.topZ,
      yaw: cluster.topRot,
    }).then((landmark) => {
      if (!landmark) return;
      blocks.push(...landmark.meshes);
      occluderGroup.push(...landmark.meshes);
    });
  }

  // Playfield clutter homes: built from the SIM's obstacle footprints so the
  // visual geometry and the collision AABBs are the same data ("we respect
  // the physics of the space" — owner). Tier jitter stays inside the base.
  for (const ob of COLONY_MAP.obstacles) {
    if (!ob.id.startsWith('home_')) continue;
    const clutter = buildCluster(scene, townshipMats, rand, {
      prefix: `clutter_${ob.id}`,
      cx: ob.pos[0],
      cz: ob.pos[1],
      baseW: ob.halfExtents[0] * 2,
      baseD: ob.halfExtents[1] * 2,
      baseH: 2.2,
      tiers: 1 + Math.floor(rand() * 2),
      street: rand() < 0.45,
      windowChance: 0.7,
    });
    occluderGroups.push(clutter.meshes);
    // barrels live at street level BESIDE homes (owner 2026-08-26) — never
    // on roofs; tucked against a front corner, clear of the door line
    if (rand() < 0.55) {
      const side = rand() < 0.5 ? 1 : -1;
      addBarrelStandee(
        barrelIdx++,
        ob.pos[0] + side * (ob.halfExtents[0] * 0.75),
        ob.pos[1] - ob.halfExtents[1] - 0.55,
      );
    }
  }

  // Background skyline: tiered township clusters carved into the cavern rim,
  // linked by plank bridges at upper levels — the Lykos silhouette.
  if (!opts.lite) {
    const bgClusters: { x: number; z: number; topY: number }[] = [];
    const COUNT = 26;
    for (let i = 0; i < COUNT; i++) {
      const angle = (i / COUNT) * Math.PI * 2 + rand() * 0.18;
      const dist = 50 + rand() * 16;
      const x = Math.cos(angle) * dist;
      const z = Math.sin(angle) * dist;
      // Breach mouths get bare cavern wall, not homes: nobody lives at the
      // end of a tunnel the monsters have overrun (owner 2026-08-26).
      if (nearTunnel(x, z)) continue;
      const result = buildCluster(scene, townshipMats, rand, {
        prefix: `bg_${i}`,
        cx: x,
        cz: z,
        baseW: 4 + rand() * 4,
        baseD: 3.5 + rand() * 3,
        baseH: 2.6 + rand() * 1.4,
        tiers: 2 + Math.floor(rand() * 3),
        street: false,
        windowChance: 0.85,
        });
      bgClusters.push({ x, z, topY: result.topY });
    }
    // bridges between adjacent tall neighbours (background only, no gameplay)
    for (let i = 0; i < bgClusters.length; i++) {
      const a = bgClusters[i]!;
      const b = bgClusters[(i + 1) % bgClusters.length]!;
      const gap = Math.hypot(a.x - b.x, a.z - b.z);
      if (gap > 5 && gap < 20 && !nearTunnel((a.x + b.x) / 2, (a.z + b.z) / 2) && rand() < 0.7) {
        const y = Math.min(a.topY, b.topY) * (0.55 + rand() * 0.25);
        const bridge = MeshBuilder.CreateBox(`bg_bridge_${i}`, { width: gap, height: 0.16, depth: 1.1 }, scene);
        bridge.position.set((a.x + b.x) / 2, y, (a.z + b.z) / 2);
        bridge.rotation.y = -Math.atan2(b.z - a.z, b.x - a.x);
        bridge.material = townshipMats.bridge;
        bridge.isPickable = false;
      }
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
  shaftCage.material = masonry;
  occluderGroups.push([shaftCage]);

  // ---- Town centre: the muster pad + the muster bell.
  // The spawn-marker banner card is retired here (DEC-028: nothing in the
  // world scene is a flat cutout). It was also planted on [0,0] itself, which
  // is where every hero spawns AND respawns — the standard swallowed whoever
  // came back. So the circle stays clear paved ground and the landmark that
  // gives it meaning stands on the plaza's shoulder.
  const spawnX = COLONY_MAP.teamSpawn[0];
  const spawnZ = COLONY_MAP.teamSpawn[1];

  // Paved dais under the ring: without it the emissive hoop reads as a neon
  // circle floating on dirt. 5cm proud of the street strips (y 0.035).
  const musterPad = MeshBuilder.CreateCylinder(
    'muster_pad',
    { diameter: 5.6, height: 0.09, tessellation: 32 },
    scene,
  );
  musterPad.position.set(spawnX, 0.045, spawnZ);
  musterPad.material = masonry;
  musterPad.receiveShadows = true;
  musterPad.isPickable = false;

  const padMat = new StandardMaterial('mat_pad_ring', scene);
  padMat.disableDepthWrite = true; // ground marker (see shelterRingMat note)
  padMat.emissiveColor = hex(PALETTE.rustAmber);
  const padRing = MeshBuilder.CreateTorus('spawn_ring', { diameter: 5.2, thickness: 0.12 }, scene);
  padRing.position = toV3(COLONY_MAP.teamSpawn, 0.14);
  padRing.material = padMat;
  padRing.isPickable = false;

  // Inner inlay + four iron spokes laid on the tunnel bearings: the pad reads
  // as the colony's muster star, pointing at the four breaches it musters
  // against, instead of as a bare hoop.
  const inlayMat = new StandardMaterial('mat_pad_inlay', scene);
  inlayMat.diffuseColor = hex('#2b2018');
  inlayMat.emissiveColor = hex(PALETTE.rustAmber).scale(0.35);
  inlayMat.specularColor = Color3.Black();
  inlayMat.disableDepthWrite = true;
  const inlay = MeshBuilder.CreateTorus('spawn_inlay', { diameter: 2.4, thickness: 0.07 }, scene);
  inlay.position.set(spawnX, 0.12, spawnZ);
  inlay.material = inlayMat;
  inlay.isPickable = false;
  COLONY_MAP.entryTunnels.forEach((tunnel, i) => {
    const bearing = Math.atan2(tunnel.pos[1] - spawnZ, tunnel.pos[0] - spawnX);
    const mid = 1.85; // between the inlay (1.2) and the ring (2.6)
    const spoke = MeshBuilder.CreateBox(`spawn_spoke_${i}`, { width: 1.2, height: 0.05, depth: 0.16 }, scene);
    spoke.position.set(spawnX + Math.cos(bearing) * mid, 0.11, spawnZ + Math.sin(bearing) * mid);
    spoke.rotation.y = -bearing;
    spoke.material = inlayMat;
    spoke.isPickable = false;
  });

  // Lantern posts along the routes: THE sourced light of the colony.
  // ([-2, -8] is gone, owner 2026-08-27: it stood 0.24u off the south street's
  // centre line, i.e. planted in the middle of the road. [2, 20] moved to the
  // north street's shoulder for the same reason — its head overhung the strip.
  // Anything added here must clear every street by more than STREET_WIDTH / 2
  // plus the head radius; scene.test.ts pins that.)
  const lanternPosts: [number, number][] = [
    [-6, 10], [7, 12], [-14, -2], [12, -4], [18, 4], [-20, 4], [2.9, 19], [-10, -14], [10, -18],
  ];
  // Approach lighting (owner 2026-08-27): every breach street was dark from
  // the muster point outward, so the stretch the monsters actually walk in on
  // had no lanterns. Three per street across the outer half — spaced from the
  // mouth inward, sides alternating — laid off the painted strip, never on it.
  const APPROACH_T = [0.12, 0.3, 0.48]; // fraction of the street, mouth -> spawn
  const APPROACH_OFFSET = STREET_WIDTH / 2 + 1.2; // clears the strip + the head
  /** Keep a post out of the buildings and off its neighbours. */
  const lampSiteFree = (x: number, z: number): boolean => {
    for (const o of COLONY_MAP.obstacles) {
      if (Math.abs(x - o.pos[0]) < o.halfExtents[0] + 1 && Math.abs(z - o.pos[1]) < o.halfExtents[1] + 1) return false;
    }
    for (const h of COLONY_MAP.hotspots) {
      if (Math.abs(x - h.pos[0]) < h.halfExtents[0] + 1.5 && Math.abs(z - h.pos[1]) < h.halfExtents[1] + 1.5) return false;
    }
    return lanternPosts.every(([px, pz]) => Math.hypot(x - px, z - pz) >= 3.5);
  };
  for (const street of STREETS) {
    const dx = street.b[0] - street.a[0];
    const dz = street.b[1] - street.a[1];
    const len = Math.hypot(dx, dz) || 1;
    const [ux, uz] = [dx / len, dz / len];
    APPROACH_T.forEach((t, k) => {
      const cx = street.a[0] + ux * len * t;
      const cz = street.a[1] + uz * len * t;
      // first choice alternates down the street so the lamps zig-zag; the
      // flip is the fallback when a home already owns that shoulder
      const first = k % 2 === 0 ? -1 : 1;
      for (const side of [first, -first]) {
        // street normal in the sim plane
        const x = cx + -uz * APPROACH_OFFSET * side;
        const z = cz + ux * APPROACH_OFFSET * side;
        if (lampSiteFree(x, z)) {
          lanternPosts.push([x, z]);
          break;
        }
      }
    });
  }
  const postMat = new StandardMaterial('mat_post', scene);
  postMat.diffuseColor = hex('#2e2018');
  // DEC-028: the lamp head is real geometry, not a painted card. The old
  // billboard read as half a lamp from the tilted iso camera (a cutout seen
  // near edge-on); the head is now a hex ironwork lantern — collar, glass
  // housing, flared cap, finial — with the emissive core sitting exactly
  // where the point light is sourced. Built once, instanced per post.
  const lampIronMat = new StandardMaterial('mat_lamp_iron', scene);
  lampIronMat.diffuseColor = hex('#3a2717');
  lampIronMat.specularColor = hex(PALETTE.rustAmber).scale(0.18);
  lampIronMat.specularPower = 24;
  lampIronMat.emissiveColor = hex(PALETTE.lanternAmber).scale(0.06); // never pure black
  lampIronMat.maxSimultaneousLights = 8;
  const lampGlassMat = new StandardMaterial('mat_lamp_glass', scene);
  lampGlassMat.diffuseColor = Color3.Black();
  lampGlassMat.emissiveColor = hex(PALETTE.lanternAmber).scale(0.45);
  lampGlassMat.specularColor = Color3.Black();
  lampGlassMat.disableLighting = true;
  // held under 0.5 alpha/emissive on purpose: at glow intensity 0.9 a brighter
  // pane bloomed into a featureless blob and ate the ironwork silhouette
  lampGlassMat.alpha = 0.55;
  lampGlassMat.backFaceCulling = false; // the far pane reads through the glass
  const lampCoreMat = new StandardMaterial('mat_lamp_core', scene);
  lampCoreMat.diffuseColor = Color3.Black();
  lampCoreMat.emissiveColor = new Color3(0.95, 0.78, 0.52); // hot filament: glow feeds on this
  lampCoreMat.specularColor = Color3.Black();
  lampCoreMat.disableLighting = true;
  const haloMat = new StandardMaterial('mat_lantern_halo', scene);
  const haloTex = tryTexture(scene, '/art/vfx/glow-soft_v1_256.png');
  if (haloTex) {
    haloTex.hasAlpha = true;
    haloMat.emissiveTexture = haloTex;
    haloMat.opacityTexture = haloTex;
  }
  haloMat.diffuseColor = Color3.Black();
  // Halved and shrunk from the card era: the halo used to carry the read of
  // "there is a lamp here" on its own. Now the housing does that, and an
  // additive disc this bright just bloomed the geometry back into a blob.
  haloMat.emissiveColor = hex(PALETTE.lanternAmber).scale(0.5);
  haloMat.disableLighting = true;
  haloMat.alphaMode = 1; // additive halo (better than a flat plane — asset track)

  // Ground pool. Every material here caps at 8 simultaneous lights and the
  // rig already spends those on ambient/key/fill + the three shelter lights +
  // the first two lanterns — Babylon takes the first 8 of `mesh.lightSources`
  // in creation order, not the nearest 8, so lantern_2 and up light NOTHING.
  // Without this decal the approach lamps read as lanterns floating over
  // unlit dirt. A flat additive disc costs no light slot and pools on the
  // street exactly where the point light would have. (Ground decals are the
  // sanctioned use of painted art under DEC-028.)
  const poolMat = new StandardMaterial('mat_lantern_pool', scene);
  const poolTex = tryTexture(scene, '/art/vfx/glow-soft_v1_256.png');
  if (poolTex) {
    poolTex.hasAlpha = true;
    poolMat.emissiveTexture = poolTex;
    poolMat.opacityTexture = poolTex;
  }
  poolMat.diffuseColor = Color3.Black();
  poolMat.emissiveColor = hex(PALETTE.lanternAmber).scale(0.3);
  poolMat.disableLighting = true;
  poolMat.alphaMode = 1;
  poolMat.disableDepthWrite = true; // ground marker (see shelterRingMat note)

  // Head parts, relative to the post top (y = 3.4). Heights stack bottom-up.
  // Sized to roughly the footprint of the card it replaces (~1.5m of head on a
  // 3.4m post) — a scale-accurate lantern vanished at the locked play camera.
  const POST_TOP = 3.4;
  const LAMP_CORE_Y = POST_TOP + 0.68; // glass mid-height: light + halo source
  const headParts: { mesh: Mesh; y: number }[] = [
    // collar flaring out of the post into the glass housing
    {
      mesh: MeshBuilder.CreateCylinder('lamp_collar', { diameterTop: 0.68, diameterBottom: 0.24, height: 0.3, tessellation: 6 }, scene),
      y: POST_TOP + 0.15,
    },
    { mesh: MeshBuilder.CreateCylinder('lamp_glass', { diameterTop: 0.6, diameterBottom: 0.68, height: 0.76, tessellation: 6 }, scene), y: LAMP_CORE_Y },
    { mesh: MeshBuilder.CreateSphere('lamp_core', { diameter: 0.22, segments: 8 }, scene), y: LAMP_CORE_Y },
    // iron belly band: the one dark line crossing the glow that sells the
    // housing as a solid object rather than a light blob
    { mesh: MeshBuilder.CreateTorus('lamp_band', { diameter: 0.68, thickness: 0.06, tessellation: 12 }, scene), y: LAMP_CORE_Y },
    // flared cap over the glass, then the finial knob on top
    { mesh: MeshBuilder.CreateCylinder('lamp_cap', { diameterTop: 0.14, diameterBottom: 0.9, height: 0.4, tessellation: 6 }, scene), y: POST_TOP + 1.26 },
    { mesh: MeshBuilder.CreateSphere('lamp_finial', { diameter: 0.16, segments: 6 }, scene), y: POST_TOP + 1.5 },
  ];
  headParts[0].mesh.material = lampIronMat;
  headParts[1].mesh.material = lampGlassMat;
  headParts[2].mesh.material = lampCoreMat;
  headParts[3].mesh.material = lampIronMat;
  headParts[4].mesh.material = lampIronMat;
  headParts[5].mesh.material = lampIronMat;
  for (const part of headParts) part.mesh.isPickable = false;
  // Only the filament feeds the glow layer. With the whole pane blooming, the
  // blur washed over the cap and ran down the post — the lamp read as a
  // glowing stick again, which is the bug we came here to fix.
  glow.addExcludedMesh(headParts[1].mesh);

  lanternPosts.forEach(([x, z], i) => {
    const post = MeshBuilder.CreateCylinder(`post_${i}`, { diameter: 0.16, height: POST_TOP, tessellation: 6 }, scene);
    post.position.set(x, POST_TOP / 2, z);
    post.material = postMat;
    post.isPickable = false;
    for (const { mesh, y } of headParts) {
      // post 0 wears the source meshes; the rest ride instances (5 draw calls total)
      const part = i === 0 ? mesh : mesh.createInstance(`${mesh.name}_${i}`);
      part.position.set(x, y, z);
      part.isPickable = false;
    }
    const halo = MeshBuilder.CreatePlane(`halo_${i}`, { size: 1.7 }, scene);
    halo.position.set(x, LAMP_CORE_Y, z);
    halo.billboardMode = 7; // BILLBOARDMODE_ALL
    halo.material = haloMat;
    halo.isPickable = false;
    const pool = MeshBuilder.CreatePlane(`lamp_pool_${i}`, { size: 6.4 }, scene);
    pool.rotation.x = Math.PI / 2;
    pool.position.set(x, 0.06, z); // above the street strips (y 0.035)
    pool.material = poolMat;
    pool.isPickable = false;
    const light = new PointLight(`lantern_${i}`, new Vector3(x, LAMP_CORE_Y, z), scene);
    light.diffuse = hex(PALETTE.lanternAmber);
    light.intensity = 10;
    light.range = 13;
    // A lamp does not floodlight its own housing: sitting ~0.4m from an
    // intensity-10 point light, the iron blew out to hot orange and the post
    // read as a glowing stick. Excluded here so the head stays a dark
    // silhouette around the glass. (Exclusion is resolved off the source
    // mesh, so one call covers that part's instances on every other post.)
    for (const { mesh } of headParts) light.excludedMeshes.push(mesh);
    light.excludedMeshes.push(post);
  });

  // ---- The muster bell: the town-centre landmark, real geometry (DEC-028).
  // An iron bell in a timber A-frame on a stacked-stone plinth — the thing the
  // colony rings when a breach opens. It replaces the spawn-marker banner,
  // which was both a flat cutout and planted on [0,0], i.e. on the tile every
  // hero spawns AND respawns on: the standard swallowed whoever came back. So
  // the muster pad above stays clear ground and the bell stands on the plaza's
  // north-west shoulder, in the widest gap between the north and west breach
  // streets (bearing 133 deg) — at r 4.6 the plinth clears both painted strips
  // by more than STREET_WIDTH / 2 plus its own radius, which is the same rule
  // the lantern posts follow. North of the pad is deliberate: the locked
  // camera looks north, so the landmark stands BEHIND respawning heroes
  // instead of in front of them.
  // Built down here, after the lantern bank, so it can hang one of those
  // lanterns: the plaza sources no light of its own and the first pass
  // rendered a perfectly correct bell as a black smudge on black dirt.
  const BELL_BEARING = (133 * Math.PI) / 180;
  const BELL_R = 4.6;
  const bx = COLONY_MAP.teamSpawn[0] + Math.cos(BELL_BEARING) * BELL_R;
  const bz = COLONY_MAP.teamSpawn[1] + Math.sin(BELL_BEARING) * BELL_R;
  const PLINTH_Y = 0.25; // plinth centre height; children are placed off ground

  const bellTimberMat = new StandardMaterial('mat_bell_timber', scene);
  bellTimberMat.diffuseColor = hex('#a47448'); // lighter than the barrels: at
  bellTimberMat.emissiveColor = hex(PALETTE.lanternAmber).scale(0.07); // ground
  bellTimberMat.specularColor = Color3.Black(); // value the frame vanished
  bellTimberMat.maxSimultaneousLights = 8;
  const bellTimberTex = tryTexture(scene, '/art/textures/saloon-planking_v2_512.png');
  if (bellTimberTex) {
    bellTimberTex.uScale = 1;
    bellTimberTex.vScale = 1.2; // 2.4 banded the raked legs like ladder rungs
    bellTimberMat.diffuseTexture = bellTimberTex;
  }
  const bellBrassMat = new StandardMaterial('mat_bell_brass', scene);
  // Dark for brass on purpose: at #c08a3c the flat (untextured) casting sat a
  // full stop above every textured surface near it and the bloom pass turned
  // it into a pale-yellow paper cone.
  bellBrassMat.diffuseColor = hex('#8a5f28');
  // Cast-metal surface, wrapped once around the casting. Untextured brass blew
  // out to near-white under the key light at the play camera's steep angle —
  // a curved flat surface has nothing to break the specular sheet.
  const bellCastTex = tryTexture(scene, '/art/textures/metal-floor-plate_v2_512.png');
  if (bellCastTex) {
    bellCastTex.uScale = 1;
    bellCastTex.vScale = 1;
    bellBrassMat.diffuseTexture = bellCastTex;
  }
  bellBrassMat.specularColor = hex(PALETTE.lanternAmber).scale(0.15);
  bellBrassMat.specularPower = 64;
  bellBrassMat.emissiveColor = hex(PALETTE.rustAmber).scale(0.07);
  bellBrassMat.maxSimultaneousLights = 8;

  /** Everything hangs off the plinth, so the rig sites and yaws once. */
  const bellRig = MeshBuilder.CreateCylinder(
    'muster_bell_plinth',
    { diameterTop: 2.38, diameterBottom: 2.64, height: 0.5, tessellation: 6 },
    scene,
  );
  bellRig.position.set(bx, PLINTH_Y, bz);
  bellRig.rotation.y = -BELL_BEARING + Math.PI / 2; // frames face the plaza
  bellRig.material = carvedA;
  bellRig.receiveShadows = true;
  bellRig.isPickable = false;

  /** Child part, placed in the rig's frame but with y measured from ground. */
  const bellPart = (mesh: Mesh, x: number, y: number, z: number, mat: StandardMaterial): Mesh => {
    mesh.parent = bellRig;
    mesh.position.set(x, y - PLINTH_Y, z);
    mesh.material = mat;
    mesh.isPickable = false;
    return mesh;
  };

  // second stone course, so the plinth reads as stacked masonry not a drum
  bellPart(
    MeshBuilder.CreateCylinder('bell_plinth_cap', { diameterTop: 1.84, diameterBottom: 2.07, height: 0.3, tessellation: 6 }, scene),
    0, 0.65, 0, masonry,
  ).receiveShadows = true;

  // Two A-frames (one either side of the bell), legs raked in to a shared apex.
  const APEX_Y = 4.4; // ~2x a hero card: below that the frame read as clutter
  const FOOT_Y = 0.8; // top of the plinth cap
  const LEG_SPREAD = 1.0; // foot offset from the apex line
  const LEG_Z = 0.7; // half the gap between the two frames
  const legLen = Math.hypot(APEX_Y - FOOT_Y, LEG_SPREAD);
  const legTilt = Math.atan2(LEG_SPREAD, APEX_Y - FOOT_Y);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const leg = bellPart(
        MeshBuilder.CreateCylinder(`bell_leg_${sx}_${sz}`, { diameter: 0.26, height: legLen, tessellation: 6 }, scene),
        (sx * LEG_SPREAD) / 2, (FOOT_Y + APEX_Y) / 2, sz * LEG_Z,
        bellTimberMat,
      );
      leg.rotation.z = sx * legTilt;
    }
  }
  // collar tie across each frame: the horizontal that makes it read as an A
  for (const sz of [-1, 1]) {
    bellPart(
      MeshBuilder.CreateBox(`bell_tie_${sz}`, { width: 1.34, height: 0.17, depth: 0.19 }, scene),
      0, 2.5, sz * LEG_Z,
      bellTimberMat,
    );
  }
  // iron pivot beam spanning the apexes, plus the timber headstock hung on it
  const beam = bellPart(
    MeshBuilder.CreateCylinder('bell_beam', { diameter: 0.17, height: LEG_Z * 2 + 0.9, tessellation: 8 }, scene),
    0, APEX_Y, 0,
    lampIronMat,
  );
  beam.rotation.x = Math.PI / 2;
  bellPart(
    MeshBuilder.CreateBox('bell_headstock', { width: 0.85, height: 0.24, depth: 0.36 }, scene),
    0, APEX_Y - 0.2, 0,
    bellTimberMat,
  );
  // crown loop -> shoulder -> flared casting -> waist band -> lip -> clapper
  const crown = bellPart(
    MeshBuilder.CreateTorus('bell_crown', { diameter: 0.33, thickness: 0.064, tessellation: 10 }, scene),
    0, APEX_Y - 0.48, 0,
    lampIronMat,
  );
  crown.rotation.x = Math.PI / 2;
  glow.addExcludedMesh(bellPart(
    MeshBuilder.CreateCylinder('bell_shoulder', { diameterTop: 0.36, diameterBottom: 0.67, height: 0.23, tessellation: 14 }, scene),
    0, APEX_Y - 0.74, 0,
    bellBrassMat,
  ));
  const bellBody = bellPart(
    MeshBuilder.CreateCylinder('bell_body', { diameterTop: 0.67, diameterBottom: 1.3, height: 1.0, tessellation: 14 }, scene),
    0, APEX_Y - 1.35, 0,
    bellBrassMat,
  );
  glow.addExcludedMesh(bellBody); // the brass catches light; it does not emit it
  // waist band: one dark line across the casting, the same trick the lamp
  // housing uses — without it the flat cone has no scale cue at all
  bellPart(
    MeshBuilder.CreateTorus('bell_band', { diameter: 1.1, thickness: 0.058, tessellation: 14 }, scene),
    0, APEX_Y - 1.46, 0,
    lampIronMat,
  );
  bellPart(
    MeshBuilder.CreateTorus('bell_lip', { diameter: 1.3, thickness: 0.09, tessellation: 14 }, scene),
    0, APEX_Y - 1.85, 0,
    lampIronMat,
  );
  bellPart(
    MeshBuilder.CreateSphere('bell_clapper', { diameter: 0.24, segments: 8 }, scene),
    0, APEX_Y - 1.81, 0,
    lampIronMat,
  );
  // pull-rope, dropped to hand height off the bell's waist
  const rope = bellPart(
    MeshBuilder.CreateCylinder('bell_rope', { diameter: 0.064, height: 2.4, tessellation: 5 }, scene),
    0.26, APEX_Y - 3.05, 0,
    lampIronMat,
  );
  rope.rotation.z = -0.1;

  // The bell's own lantern, hung off the beam's plaza-side end. Same recipe as
  // the street posts (glass housing + hot core + ground pool) but with NO new
  // PointLight — the 8-light budget is spent, see the note above — and no
  // billboard halo: the lamp hangs less than a metre from the bell and an
  // additive disc that size washed straight over the brass, so the bell read
  // as a lit blob instead of as metal standing next to a lamp.
  const LANTERN_Z = -(LEG_Z + 0.36); // plaza-facing end of the beam
  const LANTERN_Y = APEX_Y - 0.66;
  const hook = bellPart(
    MeshBuilder.CreateTorus('bell_lamp_hook', { diameter: 0.2, thickness: 0.045, tessellation: 8 }, scene),
    0, APEX_Y - 0.14, LANTERN_Z,
    lampIronMat,
  );
  hook.rotation.z = Math.PI / 2;
  const bellGlass = bellPart(
    MeshBuilder.CreateCylinder('bell_lamp_glass', { diameterTop: 0.38, diameterBottom: 0.43, height: 0.51, tessellation: 6 }, scene),
    0, LANTERN_Y, LANTERN_Z,
    lampGlassMat,
  );
  glow.addExcludedMesh(bellGlass); // only the filament feeds the glow layer
  bellPart(
    MeshBuilder.CreateSphere('bell_lamp_core', { diameter: 0.18, segments: 8 }, scene),
    0, LANTERN_Y, LANTERN_Z,
    lampCoreMat,
  );
  bellPart(
    MeshBuilder.CreateCylinder('bell_lamp_cap', { diameterTop: 0.1, diameterBottom: 0.56, height: 0.26, tessellation: 6 }, scene),
    0, LANTERN_Y + 0.38, LANTERN_Z,
    lampIronMat,
  );
  // Ground pool under the frame: the same trick the approach lamps use to look
  // sourced without spending a light slot.
  const bellPool = MeshBuilder.CreatePlane('bell_lamp_pool', { size: 6.4 }, scene);
  bellPool.rotation.x = Math.PI / 2;
  bellPool.position.set(bx, 0.06, bz);
  bellPool.material = poolMat;
  bellPool.isPickable = false;

  // Entry tunnels: an archway bored through the cavern wall, black throat
  // behind it — the monsters come out of overrun tunnels, not out of houses
  // (owner 2026-08-26). The rim clusters are cleared here (see nearTunnel).
  const tunnelMarkers = new Map<string, Mesh>();
  const voidMat = new StandardMaterial('mat_mouth', scene);
  voidMat.diffuseColor = Color3.Black();
  voidMat.emissiveColor = Color3.Black();
  voidMat.specularColor = Color3.Black();
  voidMat.disableLighting = true; // the throat stays black under any lantern
  // (The painted breach-mouth card is retired here: the arch is real carved
  // geometry now, so a cutout of an arch inside it only doubled the stonework.)
  for (const tunnel of COLONY_MAP.entryTunnels) {
    const arch = buildBreachArch(scene, `tunnel_${tunnel.id}`, tunnel.pos, masonry, voidMat);
    // Only the mouth dressing fades for cards — the wall mass is rim
    // geometry (like the skyline clusters) and must never go translucent.
    occluderGroups.push(arch.meshes.filter((m) => /_jamb_/.test(m.name)));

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

  return { camera, tunnelMarkers, hotspotBlocks, lostMarkers, facadeEmissives, occluderGroups, shadows, shelterMarkers, glow };
}
