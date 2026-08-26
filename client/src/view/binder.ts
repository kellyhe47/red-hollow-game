// MatchViewBinder: binds Babylon views to replicated sim state. Views appear
// for spawned entities and are released when they die/despawn (T-19/T-26).
// Renders FROM the snapshot only — never recomputes rules (T-10 invariant).
//
// Characters follow the owner render contract (see cross-session directive +
// art/characters/cards/): feet-pivoted planes back-tilted by the camera pitch,
// 8-way view swap with hysteresis, normal-mapped lit card material, contact
// blob shadow. Flat single-card billboards remain the fallback path.

import { Scene } from '@babylonjs/core/scene';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Material } from '@babylonjs/core/Materials/material';
import { PointLight } from '@babylonjs/core/Lights/pointLight';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { GlowLayer } from '@babylonjs/core/Layers/glowLayer';
import type { HeroState, MonsterState, StateSnapshot } from '@red-hollow/sim';
import type { VisualDef, VisualResolver } from '../art/resolver.js';
import { toV3 } from '../scene/environment.js';
import { CardLibrary, updateSector, type FacingSector } from './card-set.js';

interface BoundView {
  root: TransformNode;
  main: Mesh;
  hpBar: Mesh | null;
  hpFill: Mesh | null;
  flashUntil: number;
  baseTint: Color3;
  // card-set state
  cardCharacter: string | null;
  cardHeight: number;
  cardSector: FacingSector | null;
  cardViewName: string | null;
  lastPos: [number, number] | null;
  legacyCard: boolean;
}

export class MatchViewBinder {
  private views = new Map<string, BoundView>();
  private library: CardLibrary;

  constructor(
    private readonly scene: Scene,
    private readonly resolver: VisualResolver,
    private readonly glow: GlowLayer | null = null,
    /** Camera pitch below horizontal (radians): cards tilt back by this. */
    private readonly cameraPitch = 0,
  ) {
    this.library = new CardLibrary(scene);
  }

  private addBlobShadow(root: TransformNode, id: string, radius: number): void {
    const blob = MeshBuilder.CreateDisc(`blob_${id}`, { radius }, this.scene);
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
  }

  private addHpBar(root: TransformNode, id: string, barY: number): { bar: Mesh; fill: Mesh } {
    const bar = MeshBuilder.CreatePlane(`hpbar_${id}`, { width: 1.6, height: 0.16 }, this.scene);
    bar.billboardMode = Mesh.BILLBOARDMODE_ALL;
    bar.position.y = barY;
    const barMat = new StandardMaterial(`hpbar_mat_${id}`, this.scene);
    barMat.diffuseColor = Color3.Black();
    barMat.emissiveColor = new Color3(0.1, 0.05, 0.04);
    bar.material = barMat;
    bar.parent = root;
    const fill = MeshBuilder.CreatePlane(`hpfill_${id}`, { width: 1.52, height: 0.1 }, this.scene);
    fill.billboardMode = Mesh.BILLBOARDMODE_ALL;
    fill.position.y = barY;
    fill.position.z = -0.01;
    const fillMat = new StandardMaterial(`hpfill_mat_${id}`, this.scene);
    fillMat.emissiveColor = Color3.FromHexString('#d8543a');
    fillMat.diffuseColor = Color3.Black();
    fill.material = fillMat;
    fill.parent = root;
    return { bar, fill };
  }

  /** Owner contract card: feet-pivoted, back-tilted, lit + normal-mapped. */
  private buildCardSetView(id: string, character: string, height: number, alphaCutOff: number): BoundView {
    const root = new TransformNode(`view_${id}`, this.scene);
    // pivot at the feet: the tilt rotates the plane about its bottom edge
    const pivot = new TransformNode(`pivot_${id}`, this.scene);
    pivot.parent = root;
    pivot.rotation.x = this.cameraPitch; // perpendicular to the view ray

    const main = MeshBuilder.CreatePlane(`card_${id}`, { width: 1, height: 1 }, this.scene);
    main.parent = pivot;
    main.rotation.y = Math.PI; // face the fixed south camera
    const mat = new StandardMaterial(`view_mat_${id}`, this.scene);
    mat.specularColor = new Color3(0.03, 0.02, 0.02);
    mat.maxSimultaneousLights = 8;
    mat.emissiveColor = Color3.Black(); // lit by lanterns; relight is the point
    mat.useAlphaFromDiffuseTexture = true;
    mat.transparencyMode = Material.MATERIAL_ALPHATESTANDBLEND;
    mat.alphaCutOff = alphaCutOff;
    mat.backFaceCulling = false;
    main.material = mat;
    this.glow?.addExcludedMesh(main);

    this.addBlobShadow(root, id, height * 0.22);
    const { bar, fill } = this.addHpBar(root, id, height * Math.cos(this.cameraPitch) + 0.45);

    const view: BoundView = {
      root,
      main,
      hpBar: bar,
      hpFill: fill,
      flashUntil: 0,
      baseTint: Color3.White(),
      cardCharacter: character,
      cardHeight: height,
      cardSector: null,
      cardViewName: null,
      lastPos: null,
      legacyCard: false,
    };
    this.applyCardView(view, 'S');
    return view;
  }

  private applyCardView(view: BoundView, sector: FacingSector): void {
    const character = view.cardCharacter!;
    const facingMap = this.library.facingMap(character);
    if (!facingMap) return;
    const viewName = facingMap[sector] ?? 'front';
    if (viewName === view.cardViewName) return;
    const loaded = this.library.view(character, viewName);
    if (!loaded) return;
    const mat = view.main.material as StandardMaterial;
    mat.diffuseTexture = loaded.diffuse;
    mat.bumpTexture = loaded.normal;
    // mirrored views ship with the R channel pre-inverted — no engine flag
    const h = view.cardHeight;
    view.main.scaling.x = -h * loaded.aspect; // negative X undoes the π-yaw mirror
    view.main.scaling.y = h;
    view.main.position.y = h / 2; // bottom edge (feet, per crop) on the pivot
    view.cardViewName = viewName;
    view.cardSector = sector;
  }

  private buildView(id: string, key: string, withHpBar: boolean): BoundView {
    const def = this.resolver.resolve(key) as VisualDef;

    if (def.kind === 'cardset' && this.library.has(def.character)) {
      return this.buildCardSetView(id, def.character, def.height, def.alphaCutOff ?? 0.02);
    }

    const root = new TransformNode(`view_${id}`, this.scene);
    let main: Mesh;
    const mat = new StandardMaterial(`view_mat_${id}`, this.scene);
    mat.specularColor = Color3.Black();
    let baseTint = Color3.White();
    let legacyCard = false;

    if (def.kind === 'billboard' || def.kind === 'cardset') {
      const height = def.height;
      const url = def.kind === 'cardset' ? def.fallbackUrl : def.url;
      main = MeshBuilder.CreatePlane(`card_${id}`, { width: height * 0.62, height }, this.scene);
      main.billboardMode = Mesh.BILLBOARDMODE_ALL;
      main.position.y = height / 2 + 0.05;
      baseTint = Color3.FromHexString(def.kind === 'cardset' ? '#e8a33d' : def.tint);
      legacyCard = def.kind === 'cardset'; // upgrade to the card set once loaded
      if (url) {
        const tex = new Texture(url, this.scene, undefined, undefined, undefined, undefined, () => {
          mat.diffuseColor = baseTint; // texture failed → tinted card, never blocks
        });
        tex.hasAlpha = true;
        mat.diffuseTexture = tex;
        mat.useAlphaFromDiffuseTexture = true;
        mat.disableLighting = true;
        mat.emissiveTexture = tex;
        mat.emissiveColor = new Color3(1.05, 0.98, 0.9);
        mat.diffuseColor = Color3.Black();
        this.glow?.addExcludedMesh(main);
        this.addBlobShadow(root, id, height * 0.22);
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
      const barY = def.kind === 'billboard' || def.kind === 'cardset' ? def.height + 0.35 : 1.9;
      const bars = this.addHpBar(root, id, barY);
      hpBar = bars.bar;
      hpFill = bars.fill;
    }

    return {
      root, main, hpBar, hpFill, flashUntil: 0, baseTint,
      cardCharacter: def.kind === 'cardset' ? def.character : null,
      cardHeight: def.kind === 'cardset' ? def.height : 0,
      cardSector: null, cardViewName: null, lastPos: null, legacyCard,
    };
  }

  /** Hit-flash feel hook (R-64): briefly whites the entity's material. */
  flash(entityId: string, now: number): void {
    const view = this.views.get(entityId);
    if (view) view.flashUntil = now + 0.09;
  }

  /** Facing angle for the 8-way view swap: movement first, else aim/target. */
  private facingAngle(
    view: BoundView,
    pos: readonly [number, number],
    fallback: number | null,
  ): number | null {
    const last = view.lastPos;
    view.lastPos = [pos[0], pos[1]];
    if (last) {
      const dx = pos[0] - last[0];
      const dy = pos[1] - last[1];
      if (Math.hypot(dx, dy) > 0.015) return Math.atan2(dy, dx);
    }
    return fallback;
  }

  sync(snapshot: StateSnapshot, now: number): void {
    const seen = new Set<string>();
    const monstersById = new Map(snapshot.monsters.map((m) => [m.id, m]));
    const heroesById = new Map(snapshot.heroes.map((h) => [h.id, h]));
    const hotspotsById = new Map(snapshot.hotspots.map((h) => [h.id, h]));

    const bind = (
      id: string,
      key: string,
      pos: readonly [number, number],
      alive: boolean,
      hpFrac: number | null,
      withHpBar: boolean,
      facingFallback: number | null,
    ) => {
      seen.add(id);
      let view = this.views.get(id);
      if (!view) {
        view = this.buildView(id, key, withHpBar);
        this.views.set(id, view);
      }
      // legacy fallback card upgrades to the conditioned set once it loads
      if (view.legacyCard && view.cardCharacter && this.library.has(view.cardCharacter)) {
        view.root.dispose(false, true);
        view = this.buildView(id, key, withHpBar);
        this.views.set(id, view);
      }
      view.root.position = toV3(pos, 0);
      view.root.setEnabled(alive);

      if (view.cardCharacter && !view.legacyCard) {
        const angle = this.facingAngle(view, pos, facingFallback);
        if (angle !== null) {
          const sector = updateSector(view.cardSector, angle);
          if (sector !== view.cardSector) this.applyCardView(view, sector);
        }
      }

      if (view.hpFill && view.hpBar && hpFrac !== null) {
        const show = hpFrac < 0.999;
        view.hpBar.setEnabled(show && alive);
        view.hpFill.setEnabled(show && alive);
        view.hpFill.scaling.x = Math.max(0.02, hpFrac);
      }
      const mat = view.main.material as StandardMaterial;
      if (view.flashUntil > now) {
        mat.emissiveColor = new Color3(0.9, 0.85, 0.75);
      } else if (view.cardCharacter && !view.legacyCard) {
        mat.emissiveColor = Color3.Black();
      } else if (mat.diffuseTexture) {
        mat.emissiveColor = new Color3(1.05, 0.98, 0.9);
      }
    };

    for (const hero of snapshot.heroes) {
      bind(
        hero.id,
        `hero/${hero.heroClass}`,
        hero.pos,
        hero.alive,
        hero.hp / hero.maxHp,
        true,
        heroFacing(hero),
      );
      // heroes carry a lantern: warm point light that relights the
      // normal-mapped cards around them ("hold the lantern line")
      const view = this.views.get(hero.id);
      if (view && !this.scene.getLightByName(`hero_lantern_${hero.id}`)) {
        const lamp = new PointLight(`hero_lantern_${hero.id}`, new Vector3(0, 2.2, -0.9), this.scene);
        lamp.diffuse = Color3.FromHexString('#ffb347');
        lamp.intensity = 7;
        lamp.range = 10;
        lamp.parent = view.root;
      }
    }
    for (const m of snapshot.monsters) {
      if (!m.alive) continue;
      bind(m.id, `monster/${m.type}`, m.pos, true, m.hp / m.maxHp, true, monsterFacing(m, hotspotsById, heroesById, monstersById));
    }
    for (const pl of snapshot.placeables) {
      if (!pl.exists) continue;
      const hpFrac = pl.hp !== null && pl.maxHp ? pl.hp / pl.maxHp : null;
      bind(pl.id, `placeable/${pl.type}`, pl.pos, true, hpFrac, pl.type === 'barricade', null);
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

function heroFacing(hero: HeroState): number {
  return hero.facing;
}

function monsterFacing(
  m: MonsterState,
  hotspots: Map<string, { pos: readonly [number, number] }>,
  heroes: Map<string, { pos: readonly [number, number] }>,
  monsters: Map<string, { pos: readonly [number, number] }>,
): number | null {
  if (!m.targetId) return null;
  const target =
    hotspots.get(m.targetId)?.pos ?? heroes.get(m.targetId)?.pos ?? monsters.get(m.targetId)?.pos;
  if (!target) return null;
  return Math.atan2(target[1] - m.pos[1], target[0] - m.pos[0]);
}
