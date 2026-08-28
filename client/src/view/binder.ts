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
import { PointLight } from '@babylonjs/core/Lights/pointLight';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import type { GlowLayer } from '@babylonjs/core/Layers/glowLayer';
import type { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import type { HeroState, MonsterState, StateSnapshot } from '@red-hollow/sim';
import type { VisualDef, VisualResolver } from '../art/resolver.js';
import { toV3, PALETTE } from '../scene/environment.js';
import { CardLibrary, ReliefCardMeshes, updateSector, type FacingSector } from './card-set.js';
import { PropCardLibrary } from './prop-cards.js';
import {
  CARD_ALPHA_CUTOFF,
  LEGACY_UNLIT_TINT,
  bindPropCardTextures,
  isSharedCardMaterial,
  propCardMaterial,
  setEmissiveFloor,
  setHitFlash,
} from './card-materials.js';

/** Hero classes are camera anchors; all armed friendlies use amber x-ray tint. */
const HERO_CHARACTERS = new Set(['gunslinger', 'rancher', 'sawbones']);
const FRIENDLY_CHARACTERS = new Set([...HERO_CHARACTERS, 'colonist']);

/** Animation keyframe views (manifest `anim_*` entries, built per character
 * by art/tools/build_anim_frames.py). Any subset may exist; the state machine
 * only uses what loaded and falls back to facing views + procedural motion. */
const ANIM_VIEWS = [
  'anim_walk_a', 'anim_walk_b', 'anim_ready', 'anim_fire',
  'anim_cast_q', 'anim_cast_e',
  'anim_death_fall', 'anim_death_slump',
];
/** Sectors whose facing views are the mirrored paintings — anim frames follow. */
const MIRROR_SECTORS = new Set(['SW', 'W', 'NW']);
/** X-ray twins draw BEFORE the character cards, so the depth buffer they
 * test against holds only world geometry. That is the whole point of the
 * pass — "show me the figure the saloon is hiding" — and drawing them in the
 * same group as the cards broke it: a twin's depth-GREATER test also passed
 * against its own card's displaced shell and against every neighbouring
 * character, painting ember-red blobs over a clump of monsters (the bleed
 * bug's real cause; it got worse once the shells carried real depth relief).
 * Separate groups make character-vs-character occlusion invisible to the
 * twins by construction, instead of relying on a nudge to out-depth a shell
 * whose bulge is five times bigger than the nudge. */
const CARD_XRAY_GROUP = 1;
/** Cards draw after the world (depth kept, so buildings still occlude) —
 * ground marker rings render beneath characters instead of slicing yellow
 * arcs across their tilted-back upper bodies. */
const CARD_RENDER_GROUP = 2;
/** Residual nudge toward the camera; the group split does the real work. */
const SIL_CAMERA_NUDGE = -0.1;
/** Width of the HP-bar fill quad. The bar backing is slightly wider (1.6). */
const HP_FILL_WIDTH = 1.52;
const HP_FILL_HEALTHY = Color3.FromHexString('#6fbf4a');
const HP_FILL_HURT = Color3.FromHexString('#d8a33a');
const HP_FILL_CRITICAL = Color3.FromHexString('#d8543a');
/** Health -> bar colour: green above half, amber down to a quarter, red below. */
function hpFillColor(frac: number): Color3 {
  const f = Math.max(0, Math.min(1, frac));
  if (f >= 0.5) return Color3.Lerp(HP_FILL_HURT, HP_FILL_HEALTHY, (f - 0.5) / 0.5);
  return Color3.Lerp(HP_FILL_CRITICAL, HP_FILL_HURT, f / 0.5);
}
const DEATH_FALL_S = 0.28;   // fall frame, then slump
const DEATH_FADE_START_S = 1.0;
const DEATH_FADE_S = 0.6;    // slump dissolves over this window
// Poseless death (characters with no anim set — see updateDeath). Shorter than
// the posed timeline: there is no painted pose to hold, so the card topples and
// goes rather than lying around as a rigid standing cutout on the floor.
const COLLAPSE_S = 0.45;         // settle motion (tip + squash + sink)
const COLLAPSE_FADE_START_S = 0.18; // dissolve OVERLAPS the settle — one motion
const COLLAPSE_FADE_S = 0.42;
/** Rad past the resting back-tilt. Deliberately a TIP, not a flat topple:
 * rotated flat the card lies in the ground plane, where it z-fights the floor
 * and stops reading as a body at all. */
const COLLAPSE_ROT = 0.5;
/** Fraction of card height the body sinks. Kept SMALL on purpose: at 0.5 the
 * floor swallowed the whole figure inside 0.2s and the death read as falling
 * through the world, not dying. The fade carries the exit; this is a slump. */
const COLLAPSE_SINK = 0.12;
const COLLAPSE_SQUASH = 0.22;    // body giving way under itself
const FIRE_HOLD_S = 0.12;    // fire frame per shot (a shot marker sets shotStart)
const READY_HOLD_S = 0.55;   // gun stays drawn this long after the last shot
/** How long a ranged defender keeps its card turned toward what it shot. Matched
 * to READY_HOLD_S so the body faces the target for the whole fire->ready beat
 * instead of snapping back to its walk heading mid-pose. */
const AIM_HOLD_S = READY_HOLD_S;
const CAST_HOLD_S = 0.45;    // ability pose per cast (cast() marks the cast)
const STRIDE_HZ = 2.6;       // walk A/B alternation, matches the motion bob

interface BoundView {
  /** Resolver key this view was built from ('hero/rancher', 'monster/spitter').
   * Entity ids are stable across a class change — the solo hero keeps id 'p1'
   * when the player picks a different class in the lobby — so the key, not the
   * id, decides whether the built visual is still the right one. */
  visualKey: string;
  root: TransformNode;
  /** Card hanger under root: motion bob/sway animates here so the blob
   * shadow and hp bar (parented to root) stay put. */
  tilt: TransformNode | null;
  bobWeight: number;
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
  cardViews: Map<string, Mesh> | null;
  cardSilhouettes: Map<string, Mesh> | null;
  cardHeightPx: Map<string, number> | null;
  lastPos: [number, number] | null;
  /** Active anim_* view overriding the facing view, or null. */
  animName: string | null;
  /** Smoothed motion-lean roll (radians) mixed into the tilt hanger. */
  leanZ: number;
  /** When the death sequence started (sim seconds), null while alive. */
  deathStart: number | null;
  legacyCard: boolean;
  /** sim_elapsed of the last shot — drives the anim_fire -> anim_ready beat.
   * Separate from punchStart so a caller can mark a shot without also owning
   * the recoil offset (and vice versa). */
  shotStart: number;
  /** Held aim heading that outranks movement for the 8-way view swap, and the
   * time it lapses. Ranged defenders face what they shoot (DEC-030). */
  aimAngle: number | null;
  aimUntil: number;

  // attack-punch animation (visual only): sim-plane offset that peaks mid-way
  punchAngle: number;
  punchDist: number;
  punchStart: number;
  punchDur: number;
  // ability-cast pose (visual only): which slot's keyframe and when it fired
  castSlot: 'Q' | 'E' | null;
  castStart: number;
  // placeable standee state
  propSprite: string | null;
  propDamagedSprite: string | null;
  propUsingDamaged: boolean;
  propHeight: number;
  legacyProp: boolean;
}

export class MatchViewBinder {
  private views = new Map<string, BoundView>();
  private library: CardLibrary;
  private props: PropCardLibrary;
  private reliefs: ReliefCardMeshes;

  constructor(
    private readonly scene: Scene,
    private readonly resolver: VisualResolver,
    private readonly glow: GlowLayer | null = null,
    /** Camera pitch below horizontal (radians): cards tilt back by this. */
    private readonly cameraPitch = 0,
    private readonly camera: ArcRotateCamera | null = null,
    /** Key-light shadow map: card clones register as casters (null = lite). */
    private readonly shadows: ShadowGenerator | null = null,
  ) {
    this.library = new CardLibrary(scene);
    this.props = new PropCardLibrary(scene);
    this.reliefs = new ReliefCardMeshes(scene, this.library);
    scene.setRenderingAutoClearDepthStencil(CARD_XRAY_GROUP, false);
    scene.setRenderingAutoClearDepthStencil(CARD_RENDER_GROUP, false);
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
    const fill = MeshBuilder.CreatePlane(`hpfill_${id}`, { width: HP_FILL_WIDTH, height: 0.1 }, this.scene);
    // Parented to the BAR, not to root, and with no billboardMode of its own.
    // Both matter: a billboarded quad's visible left-right axis is camera-right,
    // but `position.x` is expressed in the PARENT's space. Hanging the fill off
    // root meant sliding it sideways moved it along world X while the bar it is
    // supposed to sit inside runs along camera-right — under this tilted camera
    // the fill drifted diagonally off the bar instead of shortening from one
    // end. As a child of the bar it inherits the billboarded orientation, so its
    // local X IS the bar's visible horizontal and the offset is correct at any
    // camera angle.
    fill.position.z = -0.01; // local to the bar: a hair toward the camera
    const fillMat = new StandardMaterial(`hpfill_mat_${id}`, this.scene);
    fillMat.diffuseColor = Color3.Black();
    fill.material = fillMat;
    fill.parent = bar;
    return { bar, fill };
  }

  /** Owner relief-card contract: subdivided displaced shells per view, cloned
   * from shared masters; feet on the ground, soft back-tilt, camera-faced. */
  private buildCardSetView(id: string, key: string, character: string, height: number, alphaCutOff: number): BoundView {
    const root = new TransformNode(`view_${id}`, this.scene);
    const tilt = new TransformNode(`tilt_${id}`, this.scene);
    tilt.parent = root;
    // full perpendicular overcorrects once the card has real depth (bench)
    tilt.rotation.x = this.cameraPitch * 0.7;

    const facingMap = this.library.facingMap(character)!;
    const viewNames = [...new Set(Object.values(facingMap))];
    const cardViews = new Map<string, Mesh>();
    const cardSilhouettes = new Map<string, Mesh>();
    const cardHeightPx = new Map<string, number>();
    const silTint = Color3.FromHexString(
      FRIENDLY_CHARACTERS.has(character) ? PALETTE.lanternAmber : PALETTE.emberRed,
    );
    for (const viewName of viewNames) {
      const masterMesh = this.reliefs.master(character, viewName, height, alphaCutOff);
      const spec = this.library.spec(character, viewName);
      if (!masterMesh || !spec) continue;
      const clone = masterMesh.clone(`card_${id}_${viewName}`);
      clone.parent = tilt;
      clone.renderingGroupId = CARD_RENDER_GROUP;
      clone.position.y = -(1 - spec.feet_y / 1023) * height; // feet row on the ground
      clone.setEnabled(false);
      clone.isPickable = false;
      this.glow?.addExcludedMesh(clone);
      this.shadows?.addShadowCaster(clone, false); // silhouette twins never cast
      cardViews.set(viewName, clone);
      cardHeightPx.set(viewName, spec.px_height);
      // x-ray twin: readable silhouette wherever geometry hides the card
      const silMaster = this.reliefs.silhouetteMaster(character, viewName, height, alphaCutOff, silTint);
      if (silMaster) {
        const sil = silMaster.clone(`cardsilclone_${id}_${viewName}`);
        sil.parent = tilt;
        sil.renderingGroupId = CARD_XRAY_GROUP;
        sil.position.y = clone.position.y;
        sil.position.z = SIL_CAMERA_NUDGE;
        sil.setEnabled(false);
        sil.isPickable = false;
        this.glow?.addExcludedMesh(sil);
        cardSilhouettes.set(viewName, sil);
      }
    }

    // Animation keyframes (anim_* manifest views, per-character optional):
    // same clone treatment as facing views. Standing frames normalize to the
    // primary facing view's figure height (generation scale drift); grounded
    // death frames keep their intentionally smaller silhouette.
    const refSpec = this.library.spec(character, facingMap['SE'] ?? 'front');
    for (const base of ANIM_VIEWS) {
      for (const viewName of [base, `${base}_mirror`]) {
        const spec = this.library.spec(character, viewName);
        const masterMesh = spec ? this.reliefs.master(character, viewName, height, alphaCutOff) : null;
        if (!masterMesh || !spec) continue;
        const grounded = base.startsWith('anim_death');
        const k = !grounded && refSpec
          ? Math.min(1.2, Math.max(0.8, refSpec.px_height / spec.px_height))
          : 1;
        const clone = masterMesh.clone(`card_${id}_${viewName}`);
        clone.parent = tilt;
        clone.renderingGroupId = CARD_RENDER_GROUP;
        clone.scaling.setAll(k);
        clone.position.y = -k * (1 - spec.feet_y / 1023) * height;
        clone.setEnabled(false);
        clone.isPickable = false;
        this.glow?.addExcludedMesh(clone);
        this.shadows?.addShadowCaster(clone, false);
        cardViews.set(viewName, clone);
        cardHeightPx.set(viewName, spec.px_height);
        const silMaster = this.reliefs.silhouetteMaster(character, viewName, height, alphaCutOff, silTint);
        if (silMaster) {
          const sil = silMaster.clone(`cardsilclone_${id}_${viewName}`);
          sil.parent = tilt;
          sil.renderingGroupId = CARD_XRAY_GROUP;
          sil.scaling.setAll(k);
          sil.position.y = clone.position.y;
          sil.position.z = SIL_CAMERA_NUDGE;
          sil.setEnabled(false);
          sil.isPickable = false;
          this.glow?.addExcludedMesh(sil);
          cardSilhouettes.set(viewName, sil);
        }
      }
    }

    this.addBlobShadow(root, id, height * 0.2);
    const { bar, fill } = this.addHpBar(root, id, height * Math.cos(this.cameraPitch * 0.7) + 0.45);

    const view: BoundView = {
      visualKey: key,
      root,
      tilt,
      bobWeight: 0,
      main: cardViews.values().next().value ?? MeshBuilder.CreatePlane(`card_${id}_none`, { size: 0.01 }, this.scene),
      hpBar: bar,
      hpFill: fill,
      flashUntil: 0,
      baseTint: Color3.White(),
      cardCharacter: character,
      cardHeight: height,
      cardSector: null,
      cardViewName: null,
      cardViews,
      cardSilhouettes,
      cardHeightPx,
      lastPos: null,
      animName: null,
      leanZ: 0,
      deathStart: null,
      legacyCard: false,
      shotStart: 0, aimAngle: null, aimUntil: 0,
      punchAngle: 0, punchDist: 0, punchStart: 0, punchDur: 0,
      castSlot: null, castStart: 0,
      propSprite: null,
      propDamagedSprite: null,
      propUsingDamaged: false,
      propHeight: 0,
      legacyProp: false,
    };
    this.applyCardView(view, 'S');
    return view;
  }

  private applyCardView(view: BoundView, sector: FacingSector): void {
    const character = view.cardCharacter!;
    const facingMap = this.library.facingMap(character);
    if (!facingMap || !view.cardViews) return;
    const viewName = facingMap[sector] ?? 'front';
    if (viewName === view.cardViewName) return;
    const target = view.cardViews.get(viewName);
    if (!target) return;
    for (const [name, mesh] of view.cardViews) mesh.setEnabled(name === viewName);
    if (view.cardSilhouettes) {
      for (const [name, mesh] of view.cardSilhouettes) mesh.setEnabled(name === viewName);
    }
    view.main = target;
    view.cardViewName = viewName;
    view.cardSector = sector;
  }

  /** Swap in an animation keyframe (or `null` to hand back to facing views).
   * Mirrored variants keep left/right reads consistent with the facing map. */
  private applyAnimFrame(view: BoundView, base: string | null, mirror: boolean): void {
    if (!view.cardViews) return;
    const name = base === null
      ? null
      : mirror && view.cardViews.has(`${base}_mirror`) ? `${base}_mirror` : base;
    if (name === view.animName) return;
    view.animName = name;
    if (name === null) {
      view.cardViewName = null; // force the facing view to re-apply
      return;
    }
    const target = view.cardViews.get(name);
    if (!target) return;
    for (const [n, mesh] of view.cardViews) mesh.setEnabled(n === name);
    if (view.cardSilhouettes) {
      for (const [n, mesh] of view.cardSilhouettes) mesh.setEnabled(n === name);
    }
    view.main = target;
  }

  /** Advance the death timeline. Returns true while the sequence still plays,
   * false once it is done (the caller then releases the view). Two modes:
   *
   *  POSED — the character has death keyframes: hold fall -> slump, then fade.
   *    The painted frames carry the collapse; nothing is animated here.
   *  POSELESS — spitter and burrower, the two characters still without an anim
   *    set (art/BACKLOG.md). They used to return false on the first dead frame
   *    and get released instantly, so they BLINKED OUT mid-screen while the
   *    other six toppled and dissolved. Instead the facing card tips back,
   *    squashes and settles into the ground as it dissolves — a procedural
   *    stand-in on the same seam, so dropping their painted keyframes in later
   *    simply takes over and this branch stops being reached.
   *
   * Legacy billboards and prop standees have no card set and are unchanged. */
  private updateDeath(view: BoundView, now: number): boolean {
    if (!view.cardViews) return false;
    const posed = view.cardViews.has('anim_death_fall');
    if (view.deathStart === null) view.deathStart = now;
    const t = now - view.deathStart;

    if (posed) {
      if (t >= DEATH_FADE_START_S + DEATH_FADE_S) return false;
      const fade = Math.max(0, (t - DEATH_FADE_START_S) / DEATH_FADE_S);
      this.setCardOpacity(view, 1 - fade);
      return true;
    }

    if (t >= COLLAPSE_FADE_START_S + COLLAPSE_FADE_S) return false;
    // Runs AFTER the motion-bob block, which neutralises the hanger every
    // frame once bobWeight decays — so these writes are what survives.
    if (view.tilt) {
      const k = Math.min(1, t / COLLAPSE_S);
      const ease = 1 - (1 - k) ** 3; // fast drop, soft settle
      view.tilt.rotation.x = this.cameraPitch * 0.7 + ease * COLLAPSE_ROT;
      view.tilt.position.y = -ease * COLLAPSE_SINK * view.cardHeight;
      view.tilt.scaling.y = 1 - ease * COLLAPSE_SQUASH;
    }
    const fade = (t - COLLAPSE_FADE_START_S) / COLLAPSE_FADE_S;
    this.setCardOpacity(view, 1 - Math.min(1, Math.max(0, fade)));
    // The x-ray twin must NOT survive the collapse. Once the card sinks into
    // the floor its depth-GREATER twin starts passing against the GROUND and
    // paints a flat ember silhouette across it — the yellow-bleed failure mode
    // in a new place. A dying monster has no need to read through geometry.
    // visibility (not setEnabled) because applyCardView re-enables per frame.
    if (view.cardSilhouettes) for (const m of view.cardSilhouettes.values()) m.visibility = 0;
    return true;
  }

  /** Undo a poseless collapse (respawn, rematch): the hanger goes back to its
   * resting back-tilt and the card to full opacity. */
  private resetDeathPose(view: BoundView): void {
    if (view.tilt) {
      view.tilt.rotation.x = this.cameraPitch * 0.7;
      view.tilt.position.y = 0;
      view.tilt.scaling.y = 1;
    }
    this.setCardOpacity(view, 1);
  }

  private setCardOpacity(view: BoundView, v: number): void {
    if (!view.cardViews) return;
    for (const mesh of view.cardViews.values()) mesh.visibility = v;
    if (view.cardSilhouettes) {
      for (const mesh of view.cardSilhouettes.values()) mesh.visibility = v;
    }
  }

  /** Placeable standee: feet-pivoted, back-tilted, lit + normal-mapped. */
  private buildPropCardView(
    id: string,
    key: string,
    def: Extract<VisualDef, { kind: 'propcard' }>,
    withHpBar: boolean,
  ): BoundView {
    const root = new TransformNode(`view_${id}`, this.scene);
    const pivot = new TransformNode(`pivot_${id}`, this.scene);
    pivot.parent = root;
    pivot.rotation.x = this.cameraPitch;

    const main = MeshBuilder.CreatePlane(`prop_${id}`, { width: 1, height: 1 }, this.scene);
    main.parent = pivot;
    main.rotation.y = Math.PI;
    const mat = propCardMaterial(`view_mat_${id}`, this.scene);
    main.material = mat;
    this.glow?.addExcludedMesh(main);
    this.applyPropSprite(main, mat, def.sprite, def.height);

    this.addBlobShadow(root, id, def.height * 0.42);
    let bar: Mesh | null = null;
    let fill: Mesh | null = null;
    if (withHpBar) {
      const bars = this.addHpBar(root, id, def.height * Math.cos(this.cameraPitch) + 0.35);
      bar = bars.bar;
      fill = bars.fill;
    }

    return {
      visualKey: key,
      root, tilt: null, bobWeight: 0,
      main, hpBar: bar, hpFill: fill, flashUntil: 0, baseTint: Color3.White(),
      cardCharacter: null, cardHeight: 0, cardSector: null, cardViewName: null,
      cardViews: null, cardSilhouettes: null, cardHeightPx: null,
      lastPos: null, animName: null, leanZ: 0, deathStart: null, legacyCard: false,
      shotStart: 0, aimAngle: null, aimUntil: 0,
      punchAngle: 0, punchDist: 0, punchStart: 0, punchDur: 0,
      castSlot: null, castStart: 0,
      propSprite: def.sprite,
      propDamagedSprite: def.damagedSprite ?? null,
      propUsingDamaged: false,
      propHeight: def.height,
      legacyProp: false,
    };
  }

  private applyPropSprite(main: Mesh, mat: StandardMaterial, sprite: string, height: number): void {
    const loaded = this.props.view(sprite);
    if (!loaded) return;
    bindPropCardTextures(mat, loaded.diffuse, loaded.normal);
    main.scaling.x = -height * loaded.aspect;
    main.scaling.y = height;
    main.position.y = height / 2;
  }

  private buildView(id: string, key: string, withHpBar: boolean): BoundView {
    let def = this.resolver.resolve(key) as VisualDef;

    if (def.kind === 'cardset' && this.library.has(def.character)) {
      return this.buildCardSetView(id, key, def.character, def.height, def.alphaCutOff ?? CARD_ALPHA_CUTOFF);
    }

    let legacyPropSprite: string | null = null;
    if (def.kind === 'propcard') {
      if (this.props.has(def.sprite)) {
        return this.buildPropCardView(id, key, def, withHpBar);
      }
      legacyPropSprite = def.sprite; // upgrade to the standee once the manifest loads
      def = def.fallback;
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
        mat.emissiveColor = LEGACY_UNLIT_TINT.clone();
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
    } else if (def.kind === 'cylinder') {
      main = MeshBuilder.CreateCylinder(
        `cyl_${id}`,
        { diameter: def.diameter, height: def.height },
        this.scene,
      );
      main.position.y = def.height / 2;
      baseTint = Color3.FromHexString(def.color);
      mat.diffuseColor = baseTint;
      if (def.emissive) mat.emissiveColor = Color3.FromHexString(def.emissive).scale(0.5);
    } else {
      // propcard fallback chains resolve above; this is unreachable
      main = MeshBuilder.CreateBox(`box_${id}`, { size: 1 }, this.scene);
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
      visualKey: key,
      root, tilt: null, bobWeight: 0,
      main, hpBar, hpFill, flashUntil: 0, baseTint,
      cardCharacter: def.kind === 'cardset' ? def.character : null,
      cardHeight: def.kind === 'cardset' ? def.height : 0,
      cardSector: null, cardViewName: null, cardViews: null, cardSilhouettes: null, cardHeightPx: null,
      lastPos: null, animName: null, leanZ: 0, deathStart: null, legacyCard,
      shotStart: 0, aimAngle: null, aimUntil: 0,
      punchAngle: 0, punchDist: 0, punchStart: 0, punchDur: 0,
      castSlot: null, castStart: 0,
      propSprite: legacyPropSprite,
      propDamagedSprite: null,
      propUsingDamaged: false,
      propHeight: 0,
      legacyProp: legacyPropSprite !== null,
    };
  }

  /** Release a view without destroying shared resources: card clones share
   * master materials/textures and prop cards share library textures — a dead
   * monster must never dispose them (that froze the render loop). */
  private releaseView(view: BoundView): void {
    for (const m of view.root.getChildMeshes()) {
      this.shadows?.removeShadowCaster(m); // no-op for meshes never registered
      const mat = m.material;
      // card-set clones share cardmat_/cardsil_/cardrim_ masters — leave those alone
      if (mat && !isSharedCardMaterial(mat.name)) {
        mat.dispose(true, false); // per-entity material; textures may be shared
      }
    }
    view.root.dispose(false, false);
  }

  /** Hit-flash feel hook (R-64): briefly whites the entity's material. */
  flash(entityId: string, now: number): void {
    const view = this.views.get(entityId);
    if (view) view.flashUntil = now + 0.09;
  }

  /** Ability-cast pose hook: holds the slot's keyframe (anim_cast_q / anim_cast_e)
   * for CAST_HOLD_S. The vfx sprite still carries the effect itself — the frame
   * only puts the body in the pose (see art/vfx and 02-characters-agent.md). */
  cast(entityId: string, now: number, slot: 'Q' | 'E'): void {
    const view = this.views.get(entityId);
    if (!view) return;
    view.castSlot = slot;
    view.castStart = now;
  }

  /** Attack-punch feel hook: nudges the card along `angle` (sim plane), peaking
   * mid-way and settling back. Heroes recoil (angle = facing + π); melee
   * monsters lunge toward their target. Visual only — sim position untouched. */
  punch(entityId: string, now: number, angle: number, dist = 0.45, dur = 0.22): void {
    const view = this.views.get(entityId);
    if (!view) return;
    view.punchAngle = angle;
    view.punchDist = dist;
    view.punchStart = now;
    view.punchDur = dur;
    view.shotStart = now; // a punch IS the shot/swing for heroes and melee monsters
  }

  /** Ranged defender fire (DEC-030 Colonist): turn the card toward what it shot,
   * hold that heading through the fire->ready beat, and recoil backward along
   * the shot line.
   *
   * Deliberately NOT punch(): that hook's `angle` already means two different
   * things depending on the caller — recoil direction for heroes (facing + PI),
   * lunge direction for melee monsters (toward the target). A third caller
   * passing a raw aim angle would read it a third way, and the bug would be a
   * colonist kicking forward into the monster it just shot. This takes the AIM
   * heading and derives the recoil itself, so there is one meaning at the seam. */
  defenderFire(entityId: string, now: number, aimAngle: number, recoil = 0.18, dur = 0.16): void {
    const view = this.views.get(entityId);
    if (!view) return;
    view.aimAngle = aimAngle;
    view.aimUntil = now + AIM_HOLD_S;
    view.shotStart = now;
    view.punchAngle = aimAngle + Math.PI;
    view.punchDist = recoil;
    view.punchStart = now;
    view.punchDur = dur;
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
      aimPriority = false,
    ) => {
      seen.add(id);
      let view = this.views.get(id);
      // Entity ids outlive the visual they were built from: the solo hero keeps
      // id 'p1' across a class change, and a rematch reuses the same ids. Rebuild
      // whenever the resolver key moved, or every hero renders as whichever class
      // happened to be selected when the view was first built.
      if (view && view.visualKey !== key) {
        this.releaseView(view);
        this.views.delete(id);   // the hero lantern re-parents itself below
        view = undefined;
      }
      if (!view) {
        view = this.buildView(id, key, withHpBar);
        this.views.set(id, view);
      }
      // legacy fallback card upgrades to the conditioned set once it loads
      if (view.legacyCard && view.cardCharacter && this.library.has(view.cardCharacter)) {
        this.releaseView(view);
        view = this.buildView(id, key, withHpBar);
        this.views.set(id, view);
      }
      if (view.legacyProp && view.propSprite && this.props.has(view.propSprite)) {
        this.releaseView(view);
        view = this.buildView(id, key, withHpBar);
        this.views.set(id, view);
      }
      // battle damage: prop cards swap to the damaged painting below half HP
      if (
        view.propDamagedSprite &&
        hpFrac !== null &&
        hpFrac < 0.5 !== view.propUsingDamaged
      ) {
        view.propUsingDamaged = hpFrac < 0.5;
        this.applyPropSprite(
          view.main,
          view.main.material as StandardMaterial,
          view.propUsingDamaged ? view.propDamagedSprite : view.propSprite!,
          view.propHeight,
        );
      }
      // motion bob (visual only): striding cards rise/sway with each step so
      // movement reads as gait, not a glide — animated on the tilt hanger so
      // the blob shadow and hp bar stay grounded
      if (view.tilt) {
        const last = view.lastPos;
        const dx = last ? pos[0] - last[0] : 0;
        const dy = last ? pos[1] - last[1] : 0;
        const movingNow = alive && !!last && Math.hypot(dx, dy) > 0.015;
        view.bobWeight += ((movingNow ? 1 : 0) - view.bobWeight) * 0.25;
        // lean into horizontal motion: the card banks like a body committing
        // to a direction instead of gliding upright (anti-paper pass)
        const leanTarget = movingNow ? Math.max(-1, Math.min(1, dx * 6)) * -0.07 : 0;
        view.leanZ += (leanTarget - view.leanZ) * 0.18;
        if (view.bobWeight > 0.01 || Math.abs(view.leanZ) > 0.002) {
          const phase = now * Math.PI * 2 * 2.6; // ~2.6 strides/sec
          view.tilt.position.y = Math.abs(Math.sin(phase)) * 0.05 * view.cardHeight * view.bobWeight;
          view.tilt.rotation.z = Math.sin(phase * 0.5) * 0.05 * view.bobWeight + view.leanZ;
          // stride squash & stretch: plant compresses, apex stretches
          const squash = Math.sin(phase * 2) * 0.025 * view.bobWeight;
          view.tilt.scaling.y = 1 + squash;
          view.tilt.scaling.x = 1 - squash * 0.7;
        } else {
          view.tilt.position.y = 0;
          view.tilt.rotation.z = 0;
          view.tilt.scaling.y = 1;
          view.tilt.scaling.x = 1;
        }
        // attack stretch: the whole card kicks with the shot (punch offsets
        // the root; this adds body to it)
        if (view.punchDur > 0) {
          const pt = (now - view.punchStart) / view.punchDur;
          if (pt >= 0 && pt < 1) {
            const s = Math.sin(Math.PI * pt) * 0.06;
            view.tilt.scaling.x = 1 + s;
            view.tilt.scaling.y = 1 - s * 0.5;
          }
        }
      }

      view.root.position = toV3(pos, 0);
      // attack punch: half-sine offset so the card kicks and settles back
      if (view.punchDur > 0) {
        const t = (now - view.punchStart) / view.punchDur;
        if (t >= 0 && t < 1) {
          const k = Math.sin(Math.PI * t) * view.punchDist;
          view.root.position.x += Math.cos(view.punchAngle) * k;
          view.root.position.z += Math.sin(view.punchAngle) * k;
        } else if (t >= 1) {
          view.punchDur = 0;
        }
      }
      // A dead entity with death keyframes stays visible through its fall +
      // fade instead of blinking out.
      const dying = !alive && this.updateDeath(view, now);
      view.root.setEnabled(alive || dying);

      if (view.cardCharacter && !view.legacyCard) {
        // Heroes face the cursor (R-30) — aim beats movement; monsters keep
        // movement-first with target fallback.
        // facingAngle() is called unconditionally: it owns lastPos bookkeeping.
        const moveAngle = this.facingAngle(view, pos, facingFallback);
        if (view.aimAngle !== null && now >= view.aimUntil) view.aimAngle = null;
        const angle =
          view.aimAngle ?? (aimPriority ? facingFallback ?? moveAngle : moveAngle);
        if (angle !== null) view.cardSector = updateSector(view.cardSector, angle);

        // Animation state machine: keyframe override beats the facing view.
        // States (priority order): death -> fire -> ready -> walk -> facing.
        let frame: string | null = null;
        if (!alive) {
          if (dying) {
            frame = now - view.deathStart! < DEATH_FALL_S ? 'anim_death_fall' : 'anim_death_slump';
          }
        } else {
          if (view.deathStart !== null) {
            view.deathStart = null;
            this.resetDeathPose(view);
          }
          const sinceCast = view.castSlot !== null ? now - view.castStart : Infinity;
          if (sinceCast >= CAST_HOLD_S) view.castSlot = null;
          const sinceShot = view.shotStart > 0 ? now - view.shotStart : Infinity;
          if (view.castSlot !== null) {
            frame = view.castSlot === 'Q' ? 'anim_cast_q' : 'anim_cast_e';
          } else if (sinceShot < FIRE_HOLD_S) frame = 'anim_fire';
          else if (sinceShot < READY_HOLD_S) frame = 'anim_ready';
          else if (view.bobWeight > 0.35) {
            frame = Math.floor(now * STRIDE_HZ * 2) % 2 ? 'anim_walk_b' : 'anim_walk_a';
          }
        }
        if (frame !== null && view.cardViews?.has(frame)) {
          const mirror = view.cardSector !== null && MIRROR_SECTORS.has(view.cardSector);
          this.applyAnimFrame(view, frame, mirror);
        } else {
          this.applyAnimFrame(view, null, false);
          if (view.cardSector !== null) this.applyCardView(view, view.cardSector);
        }
      }

      if (view.hpFill && view.hpBar && hpFrac !== null) {
        const show = hpFrac < 0.999;
        view.hpBar.setEnabled(show && alive);
        view.hpFill.setEnabled(show && alive);
        // Anchor the fill's LEFT edge. CreatePlane centres its geometry on the
        // origin, so scaling alone shrank the bar symmetrically about its
        // middle — at half health you got a stripe floating in the centre with
        // gaps at both ends, which reads as decoration rather than a level and
        // made repair impossible to see (owner report, 2026-08-28). Shifting by
        // half the removed width keeps the left edge pinned, so the bar empties
        // and refills from one side like a health bar should.
        const f = Math.max(0.02, hpFrac);
        view.hpFill.scaling.x = f;
        // half the removed width, in the BAR's own space — keeps the left edge
        // pinned so the bar empties and refills from one side
        view.hpFill.position.x = -(HP_FILL_WIDTH / 2) * (1 - f);
        // Colour tracks health too. The bar is ~20px on screen; a few percent of
        // width is not readable on its own, and the owner reported repair as
        // invisible twice. Hue makes any change legible even when the length
        // barely moves: green healthy -> amber -> red critical.
        const fillMat = view.hpFill.material as StandardMaterial;
        fillMat.emissiveColor.copyFrom(hpFillColor(hpFrac));
      }
      const mat = view.main.material as StandardMaterial;
      const selfLitCard =
        (view.cardCharacter && !view.legacyCard) || (view.propSprite !== null && !view.legacyProp);
      if (view.flashUntil > now) {
        setHitFlash(mat);
      } else if (selfLitCard) {
        // Lantern Treatment floor (see card-materials.ts contract header)
        setEmissiveFloor(mat);
      } else if (mat.diffuseTexture) {
        mat.emissiveColor.copyFrom(LEGACY_UNLIT_TINT);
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
        true,
      );
      // heroes carry a lantern: warm point light that relights the
      // normal-mapped cards around them ("hold the lantern line")
      const view = this.views.get(hero.id);
      if (view) {
        let lamp = this.scene.getLightByName(`hero_lantern_${hero.id}`) as PointLight | null;
        if (!lamp) {
          lamp = new PointLight(`hero_lantern_${hero.id}`, new Vector3(0, 2.2, -0.9), this.scene);
          lamp.diffuse = Color3.FromHexString('#ffb347');
          lamp.intensity = 7;
          lamp.range = 10;
        }
        // (re)bind on rebuild too (rematch, legacy upgrade): a lamp parented
        // to a disposed root stops following, and stale exclusions bring back
        // the point-blank white blowout on the hero's own card
        if (lamp.parent !== view.root) {
          lamp.parent = view.root;
          lamp.excludedMeshes.length = 0;
          // the lantern lights the cards AROUND the hero, never its own card
          if (view.cardViews) lamp.excludedMeshes.push(...view.cardViews.values());
        }
      }
    }
    for (const m of snapshot.monsters) {
      // dead monsters still bind while a view exists so death keyframes play
      if (!m.alive && !this.views.has(m.id)) continue;
      bind(m.id, `monster/${m.type}`, m.pos, m.alive, m.hp / m.maxHp, true, monsterFacing(m, hotspotsById, heroesById, monstersById));
    }
    for (const pl of snapshot.placeables) {
      if (!pl.exists) continue;
      // One depletion bar, two meanings (DEC-030): HP for the bodies monsters
      // chew (colonist, turret), remaining output budget for the med station.
      // Both hide while full, so an untouched defense stays uncluttered.
      const frac =
        pl.hp !== null && pl.maxHp
          ? pl.hp / pl.maxHp
          : pl.budgetRemaining !== null && pl.budgetMax
            ? pl.budgetRemaining / pl.budgetMax
            : null;
      bind(pl.id, `placeable/${pl.type}`, pl.pos, true, frac, frac !== null, null);
    }

    // Release views whose entities died, sold, broke or despawned — after
    // playing out the death keyframes when the character has them.
    for (const [id, view] of [...this.views]) {
      if (!seen.has(id)) {
        if (view.root.isEnabled() && this.updateDeath(view, now)) {
          const frame = now - view.deathStart! < DEATH_FALL_S ? 'anim_death_fall' : 'anim_death_slump';
          const mirror = view.cardSector !== null && MIRROR_SECTORS.has(view.cardSector);
          this.applyAnimFrame(view, frame, mirror);
          continue;
        }
        this.releaseView(view);
        this.views.delete(id);
      }
    }
  }

  /** World points the occluder fade keeps visible — live HEROES only, shin +
   * mid-card each (a low wall burying the legs still fades). Monsters behind
   * geometry read via their ember x-ray silhouette instead; fading buildings
   * for every monster would ghost half the town during a wave. */
  cardAnchors(): Vector3[] {
    const pts: Vector3[] = [];
    for (const view of this.views.values()) {
      if (!view.cardCharacter || view.legacyCard || !view.root.isEnabled()) continue;
      if (!HERO_CHARACTERS.has(view.cardCharacter)) continue;
      const p = view.root.position;
      pts.push(new Vector3(p.x, p.y + 0.3, p.z));
      pts.push(new Vector3(p.x, p.y + Math.max(0.8, view.cardHeight * 0.55), p.z));
    }
    return pts;
  }

  dispose(): void {
    for (const [, view] of this.views) this.releaseView(view);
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
