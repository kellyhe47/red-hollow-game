// VFX sprite runtime for the asset-track pack (art/vfx/): pooled additive
// billboards + tracers, driven by sim events (R-64 feel). Never blocks on a
// sprite existing — a failed texture just renders an invisible quad.

import { Scene } from '@babylonjs/core/scene';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Engine } from '@babylonjs/core/Engines/engine';

export type VfxSprite = string; // any art/vfx/<name>_v1_256.png

interface ActiveVfx {
  mesh: Mesh;
  age: number;
  life: number;
  startScale: number;
  growth: number;
  flat: boolean;
}

export class VfxSystem {
  private materials = new Map<VfxSprite, StandardMaterial>();
  private active: ActiveVfx[] = [];

  constructor(private readonly scene: Scene) {}

  private material(sprite: VfxSprite): StandardMaterial {
    let mat = this.materials.get(sprite);
    if (!mat) {
      mat = new StandardMaterial(`vfx_${sprite}`, this.scene);
      const tex = new Texture(`/art/vfx/${sprite}_v1_256.png`, this.scene, undefined, undefined, undefined, undefined, () => {
        // missing sprite: quad stays invisible — feel degrades, game doesn't
      });
      tex.hasAlpha = true;
      mat.emissiveTexture = tex;
      mat.opacityTexture = tex;
      mat.diffuseColor = Color3.Black();
      mat.emissiveColor = Color3.White();
      mat.disableLighting = true;
      mat.alphaMode = Engine.ALPHA_ADD;
      mat.backFaceCulling = false;
      this.materials.set(sprite, mat);
    }
    return mat;
  }

  /** Billboard burst (or flat ground decal) at a world position. */
  spawn(
    sprite: VfxSprite,
    pos: Vector3,
    opts: { scale?: number; life?: number; growth?: number; flat?: boolean } = {},
  ): void {
    const mesh = MeshBuilder.CreatePlane(`vfx_${sprite}_${this.active.length}`, { size: 1 }, this.scene);
    mesh.material = this.material(sprite);
    mesh.isPickable = false;
    if (opts.flat) {
      mesh.rotation.x = Math.PI / 2;
      mesh.position = pos.add(new Vector3(0, 0.06, 0));
    } else {
      mesh.billboardMode = Mesh.BILLBOARDMODE_ALL;
      mesh.position = pos;
    }
    const startScale = opts.scale ?? 1;
    mesh.scaling.setAll(startScale);
    this.active.push({
      mesh,
      age: 0,
      life: opts.life ?? 0.35,
      startScale,
      growth: opts.growth ?? 1.6,
      flat: opts.flat ?? false,
    });
  }

  /** Stretched additive quad from A to B (tracers, beams, dash streaks). */
  stretched(sprite: VfxSprite, from: Vector3, to: Vector3, width = 0.28, life = 0.09): void {
    const dir = to.subtract(from);
    const len = dir.length();
    if (len < 0.5) return;
    const mesh = MeshBuilder.CreatePlane(`vfx_${sprite}_s`, { width: len, height: width }, this.scene);
    mesh.material = this.material(sprite);
    mesh.isPickable = false;
    mesh.position = Vector3.Center(from, to).add(new Vector3(0, 0.5, 0));
    mesh.rotation.x = Math.PI / 2;
    mesh.rotation.y = Math.atan2(dir.x, dir.z) - Math.PI / 2;
    this.active.push({ mesh, age: 0, life, startScale: 1, growth: 1, flat: true });
  }

  tracer(from: Vector3, to: Vector3): void {
    this.stretched('tracer-round', from, to, 0.28, 0.09);
  }

  private corpseMaterials = new Map<string, StandardMaterial>();

  /** Alpha-blended fading standee (e.g. a broken trap's remains). */
  corpse(url: string, pos: Vector3, height = 1.2, life = 2): void {
    let mat = this.corpseMaterials.get(url);
    if (!mat) {
      mat = new StandardMaterial(`vfx_corpse_${this.corpseMaterials.size}`, this.scene);
      const tex = new Texture(url, this.scene, undefined, undefined, undefined, undefined, () => {
        // missing sprite: invisible quad, never blocks
      });
      tex.hasAlpha = true;
      mat.diffuseColor = Color3.Black();
      mat.emissiveTexture = tex;
      mat.opacityTexture = tex;
      mat.emissiveColor = new Color3(0.62, 0.55, 0.46); // readable, unlit remains
      mat.disableLighting = true;
      mat.backFaceCulling = false;
      this.corpseMaterials.set(url, mat);
    }
    const mesh = MeshBuilder.CreatePlane(`vfx_corpse`, { size: height }, this.scene);
    mesh.material = mat;
    mesh.isPickable = false;
    mesh.billboardMode = Mesh.BILLBOARDMODE_ALL;
    mesh.position = pos.add(new Vector3(0, height / 2, 0));
    this.active.push({ mesh, age: 0, life, startScale: 1, growth: 1, flat: false });
  }

  update(dt: number): void {
    for (const v of this.active) {
      v.age += dt;
      const t = Math.min(1, v.age / v.life);
      v.mesh.visibility = 1 - t; // per-mesh fade — materials are shared
      if (!v.flat && v.growth !== 1) v.mesh.scaling.setAll(v.startScale * (1 + (v.growth - 1) * t));
    }
    const expired = this.active.filter((v) => v.age >= v.life);
    this.active = this.active.filter((v) => v.age < v.life);
    for (const v of expired) v.mesh.dispose(false, false);
  }
}
