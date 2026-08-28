// Rigged 3D character models (Tripo multi-view -> retopo -> auto-rig -> GLB).
//
// Opt-in per character via art/characters/models/manifest.json, and NEVER
// blocking: a character with no entry — or a GLB that fails to load — keeps the
// standing-card path (DEC-026), which stays the shipped default. This exists so
// one hero can be evaluated in the real scene without betting the render on it.
//
// The GLB carries semantic clip names (see art/tools/name_glb_clips.py); model
// height is normalised here because generators emit arbitrary scale.

import { Scene } from '@babylonjs/core/scene';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { SceneLoader } from '@babylonjs/core/Loading/sceneLoader';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { AnimationGroup } from '@babylonjs/core/Animations/animationGroup';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import '@babylonjs/core/Animations/animatable';
import '@babylonjs/loaders/glTF';

export type HeroAnimState = 'idle' | 'walk' | 'shoot' | 'death';

/**
 * Characters are drawn OVERSIZED on purpose — a physically-correct 1.8 m hero
 * is unreadable at the locked rig (64 degrees down, radius 26), which is why
 * the cards stand 3.0 world units. A model must match the card it replaces or
 * it reads as a distant speck, so callers pass the card height and this is only
 * the last-resort fallback.
 */
const FALLBACK_HEIGHT = 3.0;

/**
 * Self-lit contract, copied from the card materials: scene lights SEASON the
 * character, they do not light it. Without this a PBR model lit only by the
 * cavern's dim amber rig renders as a dark blob.
 */
const EMISSIVE_FLOOR = new Color3(0.72, 0.68, 0.63);
const DIRECT_INTENSITY = 0.45;
const SPECULAR_INTENSITY = 0.1;

/** Clips that should hold their last frame rather than loop. */
const ONE_SHOT: ReadonlySet<HeroAnimState> = new Set<HeroAnimState>(['death']);

/**
 * Yaw applied on top of the sim facing angle so the model's own forward axis
 * lines up with it. Sim (x, y) maps to world (x, z), so a facing angle `a`
 * wants world forward (cos a, 0, sin a); a model whose rest pose faces +Z needs
 * yaw = PI/2 - a. Flip the sign here if a hero ends up walking backwards —
 * generators do not agree on which way "front" points.
 */
const MODEL_YAW_BIAS = Math.PI / 2;
const MODEL_FACES_POSITIVE_Z = true;

interface ModelEntry {
  file: string;
  target_height_m?: number;
  clips?: Partial<Record<HeroAnimState, string>>;
}

export interface HeroModelHandle {
  /** Point the model along a sim facing angle (radians, atan2(dy, dx)). */
  setFacing(angle: number): void;
  play(state: HeroAnimState): void;
  dispose(): void;
}

export class HeroModelLibrary {
  private manifest: Record<string, ModelEntry> | null = null;
  private base = '/art/characters/models';
  private seq = 0;
  ready = false;

  constructor(
    private readonly scene: Scene,
    base = '/art/characters/models',
    /** Render group the cards use, so models sort with characters not world. */
    private readonly renderingGroupId = 0,
  ) {
    this.base = base;
    void this.load();
  }

  private async load(): Promise<void> {
    try {
      const res = await fetch(`${this.base}/manifest.json`);
      if (!res.ok) return;
      this.manifest = (await res.json()) as Record<string, ModelEntry>;
      this.ready = true;
    } catch {
      // no models published — the card path stays in charge, forever if need be
    }
  }

  has(character: string): boolean {
    return this.ready && !!this.manifest?.[character];
  }

  /**
   * Load the character's model under `parent`. Resolves null when the character
   * has no model or the GLB fails — callers must keep their card fallback.
   */
  async attach(
    character: string,
    parent: TransformNode,
    /** World height to match — pass the card height this model is replacing. */
    targetHeight?: number,
  ): Promise<HeroModelHandle | null> {
    const entry = this.manifest?.[character];
    if (!entry) return null;

    const url = `${this.base}/${entry.file}`;
    const slash = url.lastIndexOf('/') + 1;
    let loaded: Awaited<ReturnType<typeof SceneLoader.ImportMeshAsync>>;
    try {
      loaded = await SceneLoader.ImportMeshAsync('', url.slice(0, slash), url.slice(slash), this.scene);
    } catch {
      return null;
    }

    // The glTF loader's __root__ carries the handedness flip, so scale a
    // container above it rather than fighting that transform.
    const container = new TransformNode(`heromodel_${character}_${this.seq++}`, this.scene);
    container.parent = parent;
    loaded.meshes[0].parent = container;

    const drawn = loaded.meshes.filter((m) => m.getTotalVertices() > 0);
    let min = Infinity;
    let max = -Infinity;
    for (const m of drawn) {
      m.computeWorldMatrix(true);
      const b = m.getBoundingInfo().boundingBox;
      min = Math.min(min, b.minimumWorld.y);
      max = Math.max(max, b.maximumWorld.y);
    }
    const height = max - min;
    const target = targetHeight ?? entry.target_height_m ?? FALLBACK_HEIGHT;
    if (height > 0.001) container.scaling.setAll(target / height);
    container.position = new Vector3(0, 0, 0);

    // Match the card render contract: self-lit, and drawn in the character
    // group so world geometry cannot swallow the model the way it would a
    // plain opaque mesh sitting in the default group.
    for (const m of drawn) {
      m.renderingGroupId = this.renderingGroupId;
      m.isPickable = false;
      const mat = m.material;
      if (mat instanceof PBRMaterial) {
        mat.emissiveTexture = mat.albedoTexture;
        mat.emissiveColor = EMISSIVE_FLOOR.clone();
        mat.directIntensity = DIRECT_INTENSITY;
        mat.specularIntensity = SPECULAR_INTENSITY;
        mat.maxSimultaneousLights = 8; // hero lanterns must win light slots
      }
    }

    const groups = new Map<string, AnimationGroup>();
    for (const g of loaded.animationGroups) {
      g.stop();
      groups.set(g.name, g);
    }

    let current: AnimationGroup | null = null;
    const clipFor = (state: HeroAnimState): AnimationGroup | null =>
      groups.get(entry.clips?.[state] ?? state) ?? null;

    const handle: HeroModelHandle = {
      setFacing(angle: number): void {
        const yaw = MODEL_YAW_BIAS - angle;
        container.rotation.y = MODEL_FACES_POSITIVE_Z ? yaw : yaw + Math.PI;
      },
      play(state: HeroAnimState): void {
        const next = clipFor(state);
        if (!next || next === current) return;
        current?.stop();
        next.play(!ONE_SHOT.has(state));
        current = next;
      },
      dispose(): void {
        for (const g of groups.values()) {
          g.stop();
          g.dispose();
        }
        container.dispose(false, true);
      },
    };
    handle.play('idle');
    return handle;
  }
}
