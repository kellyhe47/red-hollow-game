// Tap-to-shoot contract (mobile).
//
// On touch there is no resting cursor, so a tap has to carry BOTH halves of a
// mouse click: where to aim, and the trigger. These pin the three ways that can
// silently regress — a tap that aims at the origin because no pointermove ever
// arrived, a tap so quick that the once-a-frame basicHeld() sample misses it,
// and the aim stick failing to take precedence over the last tapped point.

import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { InputController } from '../src/input/input.js';

const W = 800;
const H = 600;

/** Enough of a canvas for InputController: it records handlers so a test can
 * fire them, and reports a rect so client coords can be made canvas-local. */
function fakeCanvas() {
  const handlers = new Map<string, ((e: unknown) => void)[]>();
  return {
    handlers,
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

describe('tap to shoot (touch)', () => {
  let scene: Scene;
  let engine: NullEngine;
  let input: InputController;
  let canvas: ReturnType<typeof fakeCanvas>;
  let priorWindow: unknown;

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

  it('aims where the screen was tapped, with no pointermove first', () => {
    // The regression this guards: touch fires pointerdown with no preceding
    // pointermove, so an aim that only tracked pointermove stayed at [0,0].
    tapCanvas(W / 2, H / 2);
    const centre = input.cursorGround;
    expect(centre[0]).toBeCloseTo(0, 1);

    tapCanvas(W * 0.85, H / 2);
    const right = input.cursorGround;
    expect(right[0]).toBeGreaterThan(centre[0] + 1);
  });

  it('pulls the trigger on the tap itself', () => {
    expect(input.basicHeld()).toBe(false);
    tapCanvas(W / 2, H / 2);
    expect(input.basicHeld()).toBe(true);
  });

  it('holds the trigger long enough for a frame to sample it, then lets go', async () => {
    // basicHeld() is read once a frame. A tap whose press and release both land
    // between two samples would otherwise fire nothing at all.
    input.tapFire();
    expect(input.basicHeld()).toBe(true);
    await new Promise((r) => setTimeout(r, 140));
    expect(input.basicHeld()).toBe(false);
  });

  it('lets a deflected aim stick override the last tapped point', () => {
    tapCanvas(W * 0.2, H * 0.2);
    input.setHeroPos([4, 5]);
    input.setVirtualAim([1, 0]); // thumb pushed due east
    const [x, y] = input.cursorGround;
    expect(x).toBeGreaterThan(4); // out along the stick, not back at the tap
    expect(y).toBeCloseTo(5, 5); // due east of the hero, so no north/south drift
  });

  it('keeps the stick heading when the thumb lifts', () => {
    tapCanvas(W * 0.2, H * 0.8);
    input.setHeroPos([4, 5]);
    input.setVirtualAim([0, 1]); // due north
    const aimed = input.cursorGround;

    input.parkAim(); // thumb released

    // Facing must hold, not snap back to the earlier tap target.
    expect(input.cursorGround[0]).toBeCloseTo(aimed[0], 5);
    expect(input.cursorGround[1]).toBeCloseTo(aimed[1], 5);
  });
});
