// R-30 controls: WASD move (W is movement only), hero faces the mouse cursor,
// LEFT-CLICK (held) basic attack, Q/E abilities, N opens the skill picker.
// SPACE stays wired as a legacy alias. During planning, left-click IS UI (ghost
// placement, T-24) — the same press is read as a click edge there and the sim
// ignores basicHeld outside combat.

import '@babylonjs/core/Culling/ray'; // side-effect: enables scene.createPickingRay
import { Scene } from '@babylonjs/core/scene';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Plane } from '@babylonjs/core/Maths/math.plane';
import type { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';

export class InputController {
  private keys = new Set<string>();
  /** Cursor projected onto the ground plane, in sim coordinates. */
  cursorGround: [number, number] = [0, 0];
  private qEdge = false;
  private eEdge = false;
  private nEdge = false;
  private escEdge = false;
  private clickEdge: [number, number] | null = null;
  private mouseHeld = false;

  constructor(
    private readonly scene: Scene,
    private readonly camera: ArcRotateCamera,
  ) {}

  attach(canvas: HTMLCanvasElement): void {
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
      if (p) this.cursorGround = p;
    });
    canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return; // left only; right stays free
      this.mouseHeld = true;
      const p = this.projectToGround(e.offsetX, e.offsetY);
      if (p) this.clickEdge = p;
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
    return [x, y];
  }

  /** Held left mouse button is the basic attack; SPACE kept as a legacy alias. */
  basicHeld(): boolean {
    return this.mouseHeld || this.keys.has(' ');
  }

  /** Edge-triggered ability/menu presses; consumed once per frame. */
  consumeEdges(): { q: boolean; e: boolean; n: boolean; esc: boolean; click: [number, number] | null } {
    const out = { q: this.qEdge, e: this.eEdge, n: this.nEdge, esc: this.escEdge, click: this.clickEdge };
    this.qEdge = this.eEdge = this.nEdge = this.escEdge = false;
    this.clickEdge = null;
    return out;
  }
}
