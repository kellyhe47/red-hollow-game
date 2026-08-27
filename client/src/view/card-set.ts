// Conditioned character card sets (owner render contract): per-view textures
// with feet-row pivots, sprite normal maps, and an 8-way facing map — loaded
// from art/characters/cards/manifest.json. Never blocks: callers fall back to
// the flat single-card path until the library is ready (or forever if absent).

import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Scene } from '@babylonjs/core/scene';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Material } from '@babylonjs/core/Materials/material';
import { Constants } from '@babylonjs/core/Engines/constants';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import '@babylonjs/core/Misc/tools';

export interface CardViewSpec {
  feet_y: number;
  bbox: [number, number, number, number];
  px_height: number;
  source: string;
  mirrored_from?: string;
}

export type FacingSector = 'E' | 'NE' | 'N' | 'NW' | 'W' | 'SW' | 'S' | 'SE';

interface CharacterEntry {
  views: Record<string, CardViewSpec>;
  facing_map: Record<FacingSector, string>;
}

export interface LoadedView {
  diffuse: Texture;
  normal: Texture | null;
  /** world width per 1 world height (from the cropped bbox aspect). */
  aspect: number;
  spec: CardViewSpec;
}

const CANVAS = 1024;

export class CardLibrary {
  private manifest: Record<string, CharacterEntry> | null = null;
  private textures = new Map<string, LoadedView>();
  ready = false;

  constructor(
    private readonly scene: Scene,
    base = '/art/characters/cards',
  ) {
    void this.load(base);
  }

  private base = '/art/characters/cards';

  private async load(base: string): Promise<void> {
    this.base = base;
    try {
      const res = await fetch(`${base}/manifest.json`);
      if (!res.ok) return;
      const raw = (await res.json()) as Record<string, Record<string, unknown>>;
      this.manifest = {};
      for (const [char, entry] of Object.entries(raw)) {
        const { facing_map, ...views } = entry as {
          facing_map: Record<FacingSector, string>;
        } & Record<string, CardViewSpec>;
        this.manifest[char] = { views: views as Record<string, CardViewSpec>, facing_map };
      }
      this.ready = true;
    } catch {
      // no card sets available — flat single-card fallback stays in charge
    }
  }

  has(character: string): boolean {
    return this.ready && !!this.manifest?.[character];
  }

  spec(character: string, viewName: string): CardViewSpec | null {
    return this.manifest?.[character]?.views[viewName] ?? null;
  }

  baseUrl(): string {
    return this.base;
  }

  facingMap(character: string): Record<FacingSector, string> | null {
    return this.manifest?.[character]?.facing_map ?? null;
  }

  /** Load (and cache) one view's textures with the bbox crop applied.
   * The crop bottom is the FEET row — the plane's bottom edge IS the feet. */
  view(character: string, viewName: string): LoadedView | null {
    const spec = this.manifest?.[character]?.views[viewName];
    if (!spec) return null;
    const key = `${character}/${viewName}`;
    const cached = this.textures.get(key);
    if (cached) return cached;

    const [x0, y0, x1] = spec.bbox;
    const y1 = spec.feet_y; // bottom of the visible span = feet
    const applyCrop = (tex: Texture): void => {
      tex.hasAlpha = true;
      tex.uOffset = x0 / CANVAS;
      tex.uScale = (x1 - x0) / CANVAS;
      tex.vOffset = 1 - y1 / CANVAS;
      tex.vScale = (y1 - y0) / CANVAS;
    };
    const diffuse = new Texture(`${this.base}/${character}/${viewName}.png`, this.scene);
    applyCrop(diffuse);
    const normal = new Texture(
      `${this.base}/${character}/${viewName}_normal.png`,
      this.scene,
      undefined,
      undefined,
      undefined,
      undefined,
      () => {
        // missing normal map: card still renders, just without relight volume
      },
    );
    applyCrop(normal);
    const loaded: LoadedView = {
      diffuse,
      normal,
      aspect: (x1 - x0) / Math.max(1, y1 - y0),
      spec,
    };
    this.textures.set(key, loaded);
    return loaded;
  }
}

/** Subdivided vertical quad: feet at y=0, facing +z, uv v=0 at feet
 * (owner relief-card contract; mirrors art/tools/bench makeCardMesh). */
export function makeCardMesh(name: string, scene: Scene, size: number, sub = 48): Mesh {
  const pos: number[] = [];
  const idx: number[] = [];
  const uv: number[] = [];
  const nor: number[] = [];
  for (let j = 0; j <= sub; j++) {
    for (let i = 0; i <= sub; i++) {
      pos.push((i / sub - 0.5) * size, (j / sub) * size, 0);
      nor.push(0, 0, 1);
      uv.push(i / sub, j / sub);
    }
  }
  for (let j = 0; j < sub; j++) {
    for (let i = 0; i < sub; i++) {
      const a = j * (sub + 1) + i;
      const b = a + 1;
      const c = a + sub + 1;
      const d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  const m = new Mesh(name, scene);
  const vd = new VertexData();
  vd.positions = pos;
  vd.indices = idx;
  vd.uvs = uv;
  vd.normals = nor;
  vd.applyToMesh(m, true);
  return m;
}

/** Shared displaced relief masters per (character, view); entities clone them
 * (clones share the displaced geometry — displacement runs once). */
export class ReliefCardMeshes {
  private masters = new Map<string, Mesh>();
  private silhouettes = new Map<string, Mesh>();
  private rims = new Map<string, Mesh>();

  constructor(
    private readonly scene: Scene,
    private readonly library: CardLibrary,
  ) {}

  /** Master mesh for one view, displaced + materialed; null until loadable. */
  master(character: string, viewName: string, height: number, alphaCutOff: number): Mesh | null {
    const key = `${character}/${viewName}`;
    const existing = this.masters.get(key);
    if (existing) return existing;
    const spec = this.library.spec(character, viewName);
    if (!spec) return null;

    const mesh = makeCardMesh(`cardmaster_${key}`, this.scene, height);
    const base = this.library.baseUrl();
    const mat = new PBRMaterial(`cardmat_${key}`, this.scene);
    const albedo = new Texture(`${base}/${character}/${viewName}.png`, this.scene);
    albedo.hasAlpha = true;
    mat.albedoTexture = albedo;
    mat.useAlphaFromAlbedoTexture = true;
    mat.transparencyMode = Material.MATERIAL_ALPHATEST;
    mat.alphaCutOff = alphaCutOff;
    mat.bumpTexture = new Texture(
      `${base}/${character}/${viewName}_normal.png`,
      this.scene,
      undefined, undefined, undefined, undefined,
      () => { /* missing normal: flat-lit relief, never blocks */ },
    );
    mat.metallic = 0;
    mat.roughness = 1;
    mat.maxSimultaneousLights = 8; // hero lanterns must win light slots (default 4 drops them)
    mat.backFaceCulling = false;
    // Lantern Treatment (owner fidelity directive): the painting is SELF-LIT —
    // its baked colors always read, scene lights only add warmth/relief on
    // top. emissiveColor stays the binder's per-frame dial (floor + hit
    // flash); without the albedo emissive the all-amber rig multiplies the
    // art into monotone mud anywhere a lantern doesn't reach.
    mat.emissiveTexture = albedo;
    mat.emissiveColor = Color3.Black(); // binder raises the floor per frame
    mesh.material = mat;
    mesh.applyFog = false; // cavern fog desaturates cards; characters skip it
    try {
      // silhouette-inflation relief: the card becomes a bulged shell
      mesh.applyDisplacementMap(`${base}/${character}/${viewName}_height.png`, 0, height * 0.2);
    } catch {
      // displacement unavailable (headless): flat subdivided card still works
    }
    mesh.setEnabled(false);
    this.masters.set(key, mesh);
    return mesh;
  }

  /** X-ray twin for one view: same displaced shell, flat tinted unlit
   * material drawn with depth-func GREATER — it appears ONLY on pixels where
   * the card itself lost the depth test to opaque geometry (occluded), and
   * auto-hides once the OccluderFader dims that geometry (faded meshes go to
   * the blend queue and stop writing depth). */
  silhouetteMaster(
    character: string,
    viewName: string,
    height: number,
    alphaCutOff: number,
    tint: Color3,
  ): Mesh | null {
    const key = `${character}/${viewName}`;
    const existing = this.silhouettes.get(key);
    if (existing) return existing;
    const base = this.master(character, viewName, height, alphaCutOff);
    if (!base) return null;
    const mesh = base.clone(`cardsil_master_${key}`); // shares displaced geometry
    const mat = new StandardMaterial(`cardsil_${key}`, this.scene);
    // alpha must come from opacityTexture: with disableLighting the diffuse
    // sampler is skipped entirely, so alpha-from-diffuse discards every pixel
    mat.opacityTexture = (base.material as PBRMaterial).albedoTexture;
    mat.transparencyMode = Material.MATERIAL_ALPHATESTANDBLEND;
    mat.alphaCutOff = Math.max(0.45, alphaCutOff); // cut the soft matte fringe (glowing-pane bug)
    mat.alpha = 0.6;
    mat.disableLighting = true;
    mat.emissiveColor = tint.scale(1.5); // unlit through dark geometry — needs the push to read
    mat.diffuseColor = Color3.Black();
    mat.specularColor = Color3.Black();
    mat.backFaceCulling = false;
    mat.disableDepthWrite = true;
    mat.depthFunction = Constants.GREATER;
    mesh.material = mat;
    mesh.setEnabled(false);
    this.silhouettes.set(key, mesh);
    return mesh;
  }

  /** Warm rim halo: a slightly inflated unlit copy drawn just behind the
   * card, so the figure carries a soft lantern-edge that separates it from
   * dark rock (Lantern Treatment). Normal depth test — unlike the x-ray twin
   * this only shows where the card itself is visible. */
  rimMaster(character: string, viewName: string, height: number, alphaCutOff: number, tint: Color3): Mesh | null {
    const key = `${character}/${viewName}`;
    const existing = this.rims.get(key);
    if (existing) return existing;
    const base = this.master(character, viewName, height, alphaCutOff);
    if (!base) return null;
    const mesh = base.clone(`cardrim_master_${key}`); // shares displaced geometry
    const mat = new StandardMaterial(`cardrim_${key}`, this.scene);
    mat.opacityTexture = (base.material as PBRMaterial).albedoTexture;
    // ALPHATEST first: the painting keeps faint low-alpha fringe around the
    // figure (soft matte edges) — pure blending renders that as a glowing
    // card-shaped pane. Test at the card's own cutoff, then blend the rest.
    mat.transparencyMode = Material.MATERIAL_ALPHATESTANDBLEND;
    mat.alphaCutOff = Math.max(0.45, alphaCutOff);
    mat.alpha = 0.4;
    mat.disableLighting = true;
    mat.emissiveColor = tint;
    mat.diffuseColor = Color3.Black();
    mat.specularColor = Color3.Black();
    mat.backFaceCulling = false;
    mat.disableDepthWrite = true;
    mesh.material = mat;
    mesh.applyFog = false;
    mesh.setEnabled(false);
    this.rims.set(key, mesh);
    return mesh;
  }
}

const SECTORS: FacingSector[] = ['E', 'NE', 'N', 'NW', 'W', 'SW', 'S', 'SE'];

export function sectorForAngle(angle: number): FacingSector {
  const idx = ((Math.round(angle / (Math.PI / 4)) % 8) + 8) % 8;
  return SECTORS[idx]!;
}

export function sectorCenter(sector: FacingSector): number {
  return SECTORS.indexOf(sector) * (Math.PI / 4);
}

/** Sector switch with hysteresis (~10°) so facing doesn't flicker. */
export function updateSector(current: FacingSector | null, angle: number): FacingSector {
  if (current === null) return sectorForAngle(angle);
  const center = sectorCenter(current);
  let diff = Math.abs(angle - center);
  while (diff > Math.PI) diff = Math.abs(diff - Math.PI * 2);
  const HALF_SECTOR = Math.PI / 8; // 22.5°
  const HYSTERESIS = (10 * Math.PI) / 180;
  return diff > HALF_SECTOR + HYSTERESIS ? sectorForAngle(angle) : current;
}
