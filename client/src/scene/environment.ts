// The Lantern Deep colony scene (DEC-025 palette/lighting + DEC-026
// presentation): fully 3D stacked colony blocks, tilted-isometric camera,
// zero natural light — dark warm ambient, amber sourced points, fog, glow.
// Built headlessly-testable: everything works under NullEngine.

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
    const tex = new Texture(url, scene, undefined, undefined, undefined, undefined, () => {
      // load failure: material keeps its diffuse color — never block on art
    });
    return tex;
  } catch {
    return null;
  }
}

function groundMaterial(scene: Scene): StandardMaterial {
  const mat = new StandardMaterial('mat_ground', scene);
  mat.diffuseColor = hex('#4a2f1c');
  mat.specularColor = Color3.Black();
  const albedo = tryTexture(scene, '/art/textures/cavern-ground_v1_512.png');
  if (albedo) {
    albedo.uScale = 10;
    albedo.vScale = 10;
    mat.diffuseTexture = albedo;
  }
  const bump = tryTexture(scene, '/art/textures/cavern-ground_v1_normal.png');
  if (bump) {
    bump.uScale = 10;
    bump.vScale = 10;
    mat.bumpTexture = bump;
  }
  return mat;
}

function blockMaterial(scene: Scene, name: string, url: string, fallback: string, u = 2, v = 2): StandardMaterial {
  const mat = new StandardMaterial(name, scene);
  mat.diffuseColor = hex(fallback);
  mat.specularColor = new Color3(0.04, 0.03, 0.02);
  const tex = tryTexture(scene, url);
  if (tex) {
    tex.uScale = u;
    tex.vScale = v;
    mat.diffuseTexture = tex;
  }
  return mat;
}

export interface EnvironmentHandles {
  camera: ArcRotateCamera;
  tunnelMarkers: Map<string, Mesh>;
  hotspotBlocks: Map<string, Mesh[]>;
  glow: GlowLayer;
}

export function buildEnvironment(scene: Scene): EnvironmentHandles {
  scene.clearColor = Color4.FromHexString('#0d0603ff');
  scene.ambientColor = hex('#2a180c');

  // Camera: tilted isometric ~64° down (DEC-026), locked, follows the hero.
  const camera = new ArcRotateCamera(
    'camera',
    -Math.PI / 2, // looking north
    (26 * Math.PI) / 180, // beta from vertical → ~64° down from horizontal
    34,
    Vector3.Zero(),
    scene,
  );
  camera.lowerRadiusLimit = camera.upperRadiusLimit = camera.radius;
  camera.lowerBetaLimit = camera.upperBetaLimit = camera.beta;
  camera.lowerAlphaLimit = camera.upperAlphaLimit = camera.alpha;

  // Zero natural light: a barely-there warm hemispheric floor + amber points.
  const ambient = new HemisphericLight('ambient', new Vector3(0, 1, 0), scene);
  ambient.intensity = 0.32;
  ambient.diffuse = hex('#5a3a22');
  ambient.groundColor = hex('#1d0f07');
  ambient.specular = Color3.Black();

  // Volumetric-dust feel: warm exponential fog.
  scene.fogMode = Scene.FOGMODE_EXP2;
  scene.fogDensity = 0.011;
  scene.fogColor = hex('#1a0d06');

  const glow = new GlowLayer('glow', scene);
  glow.intensity = 0.85;

  // Ground.
  const [hx, hz] = COLONY_MAP.halfExtents;
  const ground = MeshBuilder.CreateGround('ground', { width: hx * 2 + 8, height: hz * 2 + 8 }, scene);
  ground.material = groundMaterial(scene);
  ground.receiveShadows = true;

  // Rock dome: the sky IS the cavern (no horizon, no sky).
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
  domeMat.fogEnabled = true;
  dome.material = domeMat;

  // Materials for colony blocks.
  const wallMat = blockMaterial(scene, 'mat_hab_wall', '/art/textures/hab-block-wall_v1_512.png', '#5a4630');
  const cladMat = blockMaterial(scene, 'mat_hab_clad', '/art/textures/hab-block-cladding_v1_512.png', '#4e3a28');
  const roofMat = blockMaterial(scene, 'mat_hab_roof', '/art/textures/hab-block-roof_v1_512.png', '#3c2c1e');
  const deckMat = blockMaterial(scene, 'mat_deck', '/art/textures/colony-decking_v1_512.png', '#54402c', 3, 3);

  // Hotspot shelters: stacked Lykos colony blocks with amber window glow.
  const hotspotBlocks = new Map<string, Mesh[]>();
  for (const hs of COLONY_MAP.hotspots) {
    const blocks: Mesh[] = [];
    const [hw, hd] = hs.halfExtents;
    const base = MeshBuilder.CreateBox(
      `hs_${hs.id}_base`,
      { width: hw * 2, depth: hd * 2, height: 3.2 },
      scene,
    );
    base.position = toV3(hs.pos, 1.6);
    base.material = wallMat;
    blocks.push(base);

    const upper = MeshBuilder.CreateBox(
      `hs_${hs.id}_upper`,
      { width: hw * 1.3, depth: hd * 1.2, height: 2.4 },
      scene,
    );
    upper.position = toV3(hs.pos, 3.2 + 1.2);
    upper.position.x += hw * 0.25;
    upper.rotation.y = 0.12;
    upper.material = cladMat;
    blocks.push(upper);

    const roof = MeshBuilder.CreateBox(
      `hs_${hs.id}_roof`,
      { width: hw * 1.4, depth: hd * 1.3, height: 0.3 },
      scene,
    );
    roof.position = toV3(hs.pos, 3.2 + 2.4 + 0.15);
    roof.position.x += hw * 0.25;
    roof.rotation.y = 0.12;
    roof.material = roofMat;
    blocks.push(roof);

    // Amber window strip — sourced light + glow (their life is visible).
    const windows = MeshBuilder.CreatePlane(
      `hs_${hs.id}_windows`,
      { width: hw * 1.5, height: 0.7 },
      scene,
    );
    windows.position = toV3(hs.pos, 1.9);
    windows.position.z -= hd + 0.02;
    const winMat = new StandardMaterial(`mat_win_${hs.id}`, scene);
    winMat.emissiveColor = hex(PALETTE.lanternAmber);
    winMat.diffuseColor = Color3.Black();
    windows.material = winMat;
    blocks.push(windows);

    const lantern = new PointLight(`light_${hs.id}`, toV3(hs.pos, 3.4).add(new Vector3(0, 0, -hd - 1.2)), scene);
    lantern.diffuse = hex(PALETTE.lanternAmber);
    lantern.intensity = 18;
    lantern.range = 16;

    hotspotBlocks.set(hs.id, blocks);
  }

  // Scattered colony clutter: decked pads + stacked blocks for depth.
  const clutter: [number, number, number, number][] = [
    [-4, 18, 3, 2.2], [8, 2, 2.4, 1.8], [-18, -6, 3.4, 2.6], [16, -12, 2.8, 2.0],
    [-8, -20, 2.2, 1.6], [22, 12, 2.6, 3.0], [-22, 12, 2.4, 2.0], [6, -6, 1.8, 1.4],
  ];
  clutter.forEach(([x, z, w, h], i) => {
    const block = MeshBuilder.CreateBox(`clutter_${i}`, { width: w, depth: w * 0.8, height: h }, scene);
    block.position.set(x, h / 2, z);
    block.rotation.y = (i * 0.7) % 1.2;
    block.material = i % 2 ? cladMat : wallMat;
    if (i % 3 === 0) {
      const cap = MeshBuilder.CreateBox(`clutter_${i}_cap`, { width: w * 0.6, depth: w * 0.5, height: h * 0.5 }, scene);
      cap.position.set(x + 0.3, h + h * 0.25, z - 0.2);
      cap.rotation.y = 0.4;
      cap.material = roofMat;
    }
  });

  // Team spawn pad.
  const pad = MeshBuilder.CreateCylinder('spawn_pad', { diameter: 5, height: 0.12 }, scene);
  pad.position = toV3(COLONY_MAP.teamSpawn, 0.06);
  pad.material = deckMat;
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
  lanternPosts.forEach(([x, z], i) => {
    const post = MeshBuilder.CreateCylinder(`post_${i}`, { diameter: 0.16, height: 3.4 }, scene);
    post.position.set(x, 1.7, z);
    post.material = postMat;
    const bulb = MeshBuilder.CreateSphere(`bulb_${i}`, { diameter: 0.42 }, scene);
    bulb.position.set(x, 3.5, z);
    bulb.material = bulbMat;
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
  for (const tunnel of COLONY_MAP.entryTunnels) {
    const frame = MeshBuilder.CreateBox(
      `tunnel_${tunnel.id}`,
      { width: 4.4, depth: 2.2, height: 3.6 },
      scene,
    );
    frame.position = toV3(tunnel.pos, 1.8);
    frame.material = wallMat;
    const mouth = MeshBuilder.CreatePlane(`mouth_${tunnel.id}`, { width: 3.2, height: 2.8 }, scene);
    mouth.position = toV3(tunnel.pos, 1.5);
    // face the map center
    mouth.lookAt(toV3(COLONY_MAP.teamSpawn, 1.5));
    mouth.position.addInPlace(mouth.forward.scale(1.2));
    mouth.material = mouthMat;

    const ring = MeshBuilder.CreateTorus(
      `marker_${tunnel.id}`,
      { diameter: 4.6, thickness: 0.18 },
      scene,
    );
    ring.position = toV3(tunnel.pos, 0.16);
    const ringMat = new StandardMaterial(`mat_marker_${tunnel.id}`, scene);
    ringMat.emissiveColor = hex(PALETTE.emberRed);
    ringMat.diffuseColor = Color3.Black();
    ringMat.alpha = 0.0; // invisible until the planning preview pulses it
    ring.material = ringMat;
    tunnelMarkers.set(tunnel.id, ring);
  }

  return { camera, tunnelMarkers, hotspotBlocks, glow };
}
