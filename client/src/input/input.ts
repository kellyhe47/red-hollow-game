// R-30 controls: WASD move (W is movement only), hero faces the mouse cursor,
// LEFT-CLICK (held) basic attack, Q/E abilities, N opens the skill picker.
// SPACE stays wired as a legacy alias. During planning, left-click IS UI (ghost
// placement, T-24) — the same press is read as a click edge there and the sim
// ignores basicHeld outside combat.
//
// Touch devices have none of those inputs, so the same controller also accepts
// a VIRTUAL layer written by TouchControls (setVirtualMove / setVirtualFire /
// pressVirtual). Virtual state is merged on read rather than replacing the
// keyboard path, so a hybrid device (a laptop with a touchscreen) keeps both
// working.
//
// Touch carries no aim of its own. The left thumb steers and that heading is
// what the hero shoots along (see GameShell.aimVector); the right thumb is a
// bare trigger. So cursorGround stays a MOUSE concept — on touch it is only
// used by the planning phase, where a tap on the ground is a placement.

import '@babylonjs/core/Culling/ray'; // side-effect: enables scene.createPickingRay
import { Scene } from '@babylonjs/core/scene';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Plane } from '@babylonjs/core/Maths/math.plane';
import type { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';

/** How long a tap keeps the trigger down. Two frames at 60fps plus headroom:
 * long enough that no sample can miss it, short enough that it never reads as
 * an auto-fire the player did not ask for. */
const TAP_FIRE_MS = 90;

export class InputController {
  private keys = new Set<string>();
  /** Cursor projected onto the ground plane, in sim coordinates. */
  private pointerGround: [number, number] = [0, 0];
  private virtualMove: [number, number] = [0, 0];
  private virtualFire = false;
  /** True once the on-screen controls are mounted: taps on the world must not
   * pull the trigger, because attacking has its own zone. */
  private touchMode = false;
  private qEdge = false;
  private eEdge = false;
  private nEdge = false;
  private escEdge = false;
  private clickEdge: [number, number] | null = null;
  private mouseHeld = false;
  /** Wall-clock ms until which a tap keeps the trigger down. */
  private fireLatchUntil = 0;
  private canvas: HTMLCanvasElement | null = null;

  constructor(
    private readonly scene: Scene,
    private readonly camera: ArcRotateCamera,
  ) {}

  attach(canvas: HTMLCanvasElement): void {
    this.canvas = canvas;
    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      const k = e.key.toLowerCase();
      this.keys.add(k);
      if (k === 'q') this.qEdge = true;
      if (k === 'e') this.eEdge = true;
      if (k === 'n') this.nEdge = true;
      if (k === 'escape') this.escEdge = true;
      if (k === ' ' || k.startsWith('arrow')) e.preventDefault();
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.key.toLowerCase());
    });
    window.addEventListener('blur', () => this.keys.clear());

    canvas.addEventListener('pointermove', (e) => {
      const p = this.projectToGround(e.offsetX, e.offsetY);
      if (p) this.pointerGround = p;
    });
    canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return; // left only; right stays free
      // Mouse only. On touch, attacking has its own zone: a finger resting on
      // the world is a placement or a look, and holding mouseHeld here would
      // make the hero fire for as long as it stayed down.
      if (!this.touchMode) this.mouseHeld = true;
      const p = this.projectToGround(e.offsetX, e.offsetY);
      if (p) {
        this.clickEdge = p;
        // A touch produces no pointermove before the press, so without this the
        // hero would fire at wherever the pointer last happened to be — which
        // on a phone is the origin. The press IS the aim.
        this.pointerGround = p;
      }
      if (!this.touchMode) this.tapFire();
    });
    // release is watched on window, not the canvas: letting go over the HUD (or
    // off-window) must never leave the hero firing forever.
    const release = (e: PointerEvent): void => {
      if (e.button === 0) this.mouseHeld = false;
    };
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
    window.addEventListener('blur', () => {
      this.mouseHeld = false;
    });
  }

  /** Called once when the on-screen controls mount. */
  setTouchMode(on: boolean): void {
    this.touchMode = on;
  }

  setVirtualMove(x: number, y: number): void {
    this.virtualMove = [x, y];
  }

  setVirtualFire(held: boolean): void {
    this.virtualFire = held;
  }

  /**
   * Hold the trigger down briefly after a tap.
   *
   * basicHeld() is sampled once a frame, so a quick tap whose press and release
   * both land between two samples would fire nothing at all — the faster the
   * tap, the more likely it is to be swallowed. The latch guarantees at least
   * one frame of held trigger, which is all the sim needs to start a shot.
   */
  tapFire(): void {
    this.fireLatchUntil = performance.now() + TAP_FIRE_MS;
  }

  /** Fire the edge a key press would have produced. */
  pressVirtual(k: 'q' | 'e' | 'n' | 'esc'): void {
    if (k === 'q') this.qEdge = true;
    if (k === 'e') this.eEdge = true;
    if (k === 'n') this.nEdge = true;
    if (k === 'esc') this.escEdge = true;
  }

  /** Cursor projected onto the ground plane, in sim coordinates. Driven by
   * pointermove on a mouse and by the tap itself on touch, where no move event
   * precedes the press. */
  get cursorGround(): [number, number] {
    return this.pointerGround;
  }

  private projectToGround(x: number, y: number): [number, number] | null {
    const ray = this.scene.createPickingRay(x, y, null, this.camera);
    const ground = Plane.FromPositionAndNormal(Vector3.Zero(), Vector3.Up());
    const dist = ray.intersectsPlane(ground);
    if (dist === null) return null;
    const hit = ray.origin.add(ray.direction.scale(dist));
    return [hit.x, hit.z];
  }

  /** WASD in sim coordinates: W = up-screen (+y), D = right-screen (+x). */
  moveDir(): [number, number] {
    let x = 0;
    let y = 0;
    if (this.keys.has('w') || this.keys.has('arrowup')) y += 1;
    if (this.keys.has('s') || this.keys.has('arrowdown')) y -= 1;
    if (this.keys.has('a') || this.keys.has('arrowleft')) x -= 1;
    if (this.keys.has('d') || this.keys.has('arrowright')) x += 1;
    if (x === 0 && y === 0) return this.virtualMove;
    return [x, y];
  }

  /** Held left mouse button is the basic attack; SPACE kept as a legacy alias. */
  basicHeld(): boolean {
    return (
      this.mouseHeld ||
      this.virtualFire ||
      performance.now() < this.fireLatchUntil ||
      this.keys.has(' ')
    );
  }

  /** Edge-triggered ability/menu presses; consumed once per frame. */
  consumeEdges(): { q: boolean; e: boolean; n: boolean; esc: boolean; click: [number, number] | null } {
    const out = { q: this.qEdge, e: this.eEdge, n: this.nEdge, esc: this.escEdge, click: this.clickEdge };
    this.qEdge = this.eEdge = this.nEdge = this.escEdge = false;
    this.clickEdge = null;
    return out;
  }
}
