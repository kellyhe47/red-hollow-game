// Mobile control contract.
//
// Left thumb steers AND sets the heading; right thumb is a bare trigger that
// fires along that heading. These pin the ways that silently regress:
//   · the hero snapping to a default heading the moment the player stops
//   · a tap so quick the once-a-frame basicHeld() sample misses it
//   · taps on the world pulling the trigger, when attack has its own zone
//   · the planning phase losing the tapped ground point, which is how a
//     turret gets placed

import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { InputController } from '../src/input/input.js';
import { headingAim } from '../src/input/aim.js';

const W = 800;
const H = 600;

describe('headingAim (touch attack direction)', () => {
  it('follows the move stick while it is pushed', () => {
    expect(headingAim([0, 1], 0)).toEqual([0, 1]);
    expect(headingAim([-1, 0], 0)).toEqual([-1, 0]);
  });

  it('holds the last facing when the stick is released', () => {
    // Standing still to shoot is the normal case: a reset here would make the
    // hero fire due east every time the player stopped moving.
    const north = Math.PI / 2;
    const [x, y] = headingAim([0, 0], north);
    expect(x).toBeCloseTo(0, 6);
    expect(y).toBeCloseTo(1, 6);
  });

  it('never returns a zero vector, which would make facing undefined', () => {
    for (const facing of [0, 1.2, -2.7, Math.PI]) {
      const [x, y] = headingAim([0, 0], facing);
      expect(Math.hypot(x, y)).toBeGreaterThan(0.99);
    }
  });
});

describe('InputController on touch', () => {
  let scene: Scene;
  let engine: NullEngine;
  let input: InputController;
  let canvas: ReturnType<typeof fakeCanvas>;
  let priorWindow: unknown;

  /** Enough of a canvas for InputController: records handlers so a test can
   * fire them, and reports a rect. */
  function fakeCanvas() {
    const handlers = new Map<string, ((e: unknown) => void)[]>();
    return {
      addEventListener(type: string, fn: (e: unknown) => void) {
        const list = handlers.get(type) ?? [];
        list.push(fn);
        handlers.set(type, list);
      },
      getBoundingClientRect: () => ({ left: 0, top: 0, width: W, height: H }),
      fire(type: string, e: unknown) {
        for (const fn of handlers.get(type) ?? []) fn(e);
      },
    };
  }

  beforeEach(() => {
    engine = new NullEngine({ renderWidth: W, renderHeight: H, textureSize: 4, deterministicLockstep: false, lockstepMaxSteps: 1 });
    scene = new Scene(engine);
    // Same framing as environment.ts: locked tilted-isometric, looking at 0,0.
    const camera = new ArcRotateCamera('cam', -Math.PI / 2, (26 * Math.PI) / 180, 26, Vector3.Zero(), scene);
    input = new InputController(scene, camera);

    priorWindow = (globalThis as Record<string, unknown>).window;
    // attach() binds keyboard and pointer-release listeners to window; the
    // suite runs without a DOM, so give it somewhere to put them.
    (globalThis as Record<string, unknown>).window = { addEventListener: () => {} };
    canvas = fakeCanvas();
    input.attach(canvas as unknown as HTMLCanvasElement);
  });

  afterEach(() => {
    (globalThis as Record<string, unknown>).window = priorWindow;
    scene.dispose();
    engine.dispose();
  });

  const tapCanvas = (x: number, y: number): void =>
    canvas.fire('pointerdown', { button: 0, offsetX: x, offsetY: y, clientX: x, clientY: y });

  it('records the tapped ground point, with no pointermove first', () => {
    // Touch fires pointerdown with no preceding pointermove, so an aim that
    // only tracked pointermove stayed at the origin — and the planning ghost
    // with it, which is what stops a turret being placed where you tapped.
    tapCanvas(W / 2, H / 2);
    const centre = input.cursorGround;
    expect(centre[0]).toBeCloseTo(0, 1);

    tapCanvas(W * 0.85, H / 2);
    expect(input.cursorGround[0]).toBeGreaterThan(centre[0] + 1);
  });

  it('does NOT fire from a world tap once the on-screen controls are up', () => {
    // Attacking has its own zone on touch; tapping the map is a placement or a
    // look, and must not shoot.
    input.setTouchMode(true);
    tapCanvas(W / 2, H / 2);
    expect(input.basicHeld()).toBe(false);
  });

  it('still fires from a click on mouse, where the cursor IS the aim', () => {
    tapCanvas(W / 2, H / 2);
    expect(input.basicHeld()).toBe(true);
  });

  it('holds the trigger long enough for a frame to sample it, then lets go', async () => {
    input.setTouchMode(true);
    input.tapFire(); // what the attack zone calls
    expect(input.basicHeld()).toBe(true);
    await new Promise((r) => setTimeout(r, 140));
    expect(input.basicHeld()).toBe(false);
  });

  it('keeps firing while the attack zone is held, and stops on release', () => {
    input.setVirtualFire(true);
    expect(input.basicHeld()).toBe(true);
    input.setVirtualFire(false);
    expect(input.basicHeld()).toBe(false);
  });

  it('merges the virtual stick with the keyboard rather than replacing it', () => {
    input.setVirtualMove(0.5, -0.5);
    expect(input.moveDir()).toEqual([0.5, -0.5]);
    input.setVirtualMove(0, 0);
    expect(input.moveDir()).toEqual([0, 0]);
  });
});
