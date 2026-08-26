// MatchViewBinder: binds Babylon views to replicated sim state. Views appear
// for spawned entities and are released when they die/despawn (T-19/T-26).
// Renders FROM the snapshot only — never recomputes rules (T-10 invariant).

import { Scene } from '@babylonjs/core/scene';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { GlowLayer } from '@babylonjs/core/Layers/glowLayer';
import type { StateSnapshot } from '@red-hollow/sim';
import type { VisualDef, VisualResolver } from '../art/resolver.js';
import { toV3 } from '../scene/environment.js';

interface BoundView {
  root: TransformNode;
  main: Mesh;
  hpBar: Mesh | null;
  hpFill: Mesh | null;
  flashUntil: number;
  baseTint: Color3;
}

export class MatchViewBinder {
  private views = new Map<string, BoundView>();

  constructor(
    private readonly scene: Scene,
    private readonly resolver: VisualResolver,
    private readonly glow: GlowLayer | null = null,
  ) {}

  private buildView(id: string, key: string, withHpBar: boolean): BoundView {
    const def = this.resolver.resolve(key) as VisualDef;
    const root = new TransformNode(`view_${id}`, this.scene);
    let main: Mesh;
    const mat = new StandardMaterial(`view_mat_${id}`, this.scene);
    mat.specularColor = Color3.Black();
    let baseTint = Color3.White();

    if (def.kind === 'billboard') {
      main = MeshBuilder.CreatePlane(
        `card_${id}`,
        { width: def.height * 0.62, height: def.height },
        this.scene,
      );
      // Full-facing billboard: at the tilted-iso angle a Y-only card
      // foreshortens badly; facing the camera reads like a 2.5D standee.
      main.billboardMode = Mesh.BILLBOARDMODE_ALL;
      main.position.y = def.height / 2 + 0.05;
      baseTint = Color3.FromHexString(def.tint);
      if (def.url) {
        const tex = new Texture(def.url, this.scene, undefined, undefined, undefined, undefined, () => {
          mat.diffuseColor = baseTint; // texture failed → tinted card, never blocks
        });
        tex.hasAlpha = true;
        mat.diffuseTexture = tex;
        mat.useAlphaFromDiffuseTexture = true;
        // Painted standing cards render unlit at a warm exposure so the art
        // reads exactly as painted, unaffected by point lights or glow.
        mat.disableLighting = true;
        mat.emissiveTexture = tex;
        mat.emissiveColor = new Color3(1.18, 1.1, 0.98);
        mat.diffuseColor = Color3.Black();
        this.glow?.addExcludedMesh(main);
        // soft blob shadow grounds the standee in the scene (art/AUDIT.md #6)
        const blob = MeshBuilder.CreateDisc(`blob_${id}`, { radius: def.height * 0.22 }, this.scene);
        blob.rotation.x = Math.PI / 2;
        blob.position.y = 0.03;
        const blobMat = new StandardMaterial(`blob_mat_${id}`, this.scene);
        blobMat.diffuseColor = Color3.Black();
        blobMat.emissiveColor = Color3.Black();
        blobMat.specularColor = Color3.Black();
        blobMat.alpha = 0.42;
        blob.material = blobMat;
        blob.parent = root;
        blob.isPickable = false;
      } else {
        mat.diffuseColor = baseTint;
        mat.emissiveColor = baseTint.scale(0.25);
      }
    } else if (def.kind === 'box') {
      main = MeshBuilder.CreateBox(
        `box_${id}`,
        { width: def.size[0], height: def.size[1], depth: def.size[2] },
        this.scene,
      );
      main.position.y = def.size[1] / 2;
      baseTint = Color3.FromHexString(def.color);
      mat.diffuseColor = baseTint;
      if (def.emissive) mat.emissiveColor = Color3.FromHexString(def.emissive).scale(0.5);
    } else {
      main = MeshBuilder.CreateCylinder(
        `cyl_${id}`,
        { diameter: def.diameter, height: def.height },
        this.scene,
      );
      main.position.y = def.height / 2;
      baseTint = Color3.FromHexString(def.color);
      mat.diffuseColor = baseTint;
      if (def.emissive) mat.emissiveColor = Color3.FromHexString(def.emissive).scale(0.5);
    }
    main.material = mat;
    main.parent = root;

    let hpBar: Mesh | null = null;
    let hpFill: Mesh | null = null;
    if (withHpBar) {
      const barY = def.kind === 'billboard' ? def.height + 0.35 : 1.9;
      hpBar = MeshBuilder.CreatePlane(`hpbar_${id}`, { width: 1.6, height: 0.16 }, this.scene);
      hpBar.billboardMode = Mesh.BILLBOARDMODE_ALL;
      hpBar.position.y = barY;
      const barMat = new StandardMaterial(`hpbar_mat_${id}`, this.scene);
      barMat.diffuseColor = Color3.Black();
      barMat.emissiveColor = new Color3(0.1, 0.05, 0.04);
      hpBar.material = barMat;
      hpBar.parent = root;
      hpFill = MeshBuilder.CreatePlane(`hpfill_${id}`, { width: 1.52, height: 0.1 }, this.scene);
      hpFill.billboardMode = Mesh.BILLBOARDMODE_ALL;
      hpFill.position.y = barY;
      hpFill.position.z = -0.01;
      const fillMat = new StandardMaterial(`hpfill_mat_${id}`, this.scene);
      fillMat.emissiveColor = Color3.FromHexString('#d8543a');
      fillMat.diffuseColor = Color3.Black();
      hpFill.material = fillMat;
      hpFill.parent = root;
    }

    return { root, main, hpBar, hpFill, flashUntil: 0, baseTint };
  }

  /** Hit-flash feel hook (R-64): briefly whites the entity's material. */
  flash(entityId: string, now: number): void {
    const view = this.views.get(entityId);
    if (view) view.flashUntil = now + 0.09;
  }

  sync(snapshot: StateSnapshot, now: number): void {
    const seen = new Set<string>();

    const bind = (
      id: string,
      key: string,
      pos: readonly [number, number],
      alive: boolean,
      hpFrac: number | null,
      withHpBar: boolean,
    ) => {
      seen.add(id);
      let view = this.views.get(id);
      if (!view) {
        view = this.buildView(id, key, withHpBar);
        this.views.set(id, view);
      }
      view.root.position = toV3(pos, 0);
      view.root.setEnabled(alive);
      if (view.hpFill && view.hpBar && hpFrac !== null) {
        const show = hpFrac < 0.999;
        view.hpBar.setEnabled(show && alive);
        view.hpFill.setEnabled(show && alive);
        view.hpFill.scaling.x = Math.max(0.02, hpFrac);
      }
      const mat = view.main.material as StandardMaterial;
      if (view.flashUntil > now) {
        mat.emissiveColor = new Color3(1.6, 1.5, 1.35);
      } else if (mat.diffuseTexture) {
        mat.emissiveColor = new Color3(1.18, 1.1, 0.98);
      }
    };

    for (const hero of snapshot.heroes) {
      bind(hero.id, `hero/${hero.heroClass}`, hero.pos, hero.alive, hero.hp / hero.maxHp, true);
    }
    for (const m of snapshot.monsters) {
      if (!m.alive) {
        // released below via `seen` omission
        continue;
      }
      bind(m.id, `monster/${m.type}`, m.pos, true, m.hp / m.maxHp, true);
    }
    for (const pl of snapshot.placeables) {
      if (!pl.exists) continue;
      const hpFrac = pl.hp !== null && pl.maxHp ? pl.hp / pl.maxHp : null;
      bind(pl.id, `placeable/${pl.type}`, pl.pos, true, hpFrac, pl.type === 'barricade');
    }

    // Release views whose entities died, sold, broke or despawned.
    for (const [id, view] of [...this.views]) {
      if (!seen.has(id)) {
        view.root.dispose(false, true);
        this.views.delete(id);
      }
    }
  }

  dispose(): void {
    for (const [, view] of this.views) view.root.dispose(false, true);
    this.views.clear();
  }
}
