// Touch controls (mobile play). The desktop scheme is WASD to move, cursor to
// aim, held left-click to shoot, Q/E for abilities, N for the skill picker and
// ESC for the menu — none of which exist on a phone, so without this layer a
// touch player reaches the planning phase and then cannot move, aim or fire.
//
// The shape is twin-stick, because that is what the sim already wants: a move
// vector, an aim vector and a "basic held" flag.
//   · left thumb  — floating move stick (pans the camera during planning,
//                   drives the hero during combat). It also sets the HEADING.
//   · right thumb — attack. Tap to swing/shoot once, hold to keep attacking.
//                   It carries no direction of its own: the shot goes wherever
//                   the hero is already facing.
//   · buttons     — Q, E and the menu, sized to the 44px touch target minimum
//
// Both sticks are FLOATING: the base is placed wherever the thumb lands inside
// its zone rather than at a fixed spot, which is what lets a player hold the
// phone however they like. The zones themselves are transparent and only claim
// the pointer while a stick is engaged, so taps still reach the canvas — that
// matters in planning, where a tap on the ground is how a building is placed.
//
// The attack side carries NO aim. Steering and shooting are split across the
// two thumbs — left points the hero, right pulls the trigger — because a thumb
// cannot hover: making the right side aim as well would force the player to
// tap somewhere other than the control they mean to press, and to choose a
// direction and fire in a single gesture. Facing comes from the move stick and
// persists when it is released, so you can stop and still shoot where you were
// looking.

import type { InputController } from './input.js';

/** Thumb travel, in px, that reads as a fully deflected stick. */
const STICK_RADIUS = 52;
/** Deflection under this is treated as no input — a resting thumb drifts. */
const DEAD_ZONE = 0.16;

export type TouchPhase = 'planning' | 'combat' | 'off';

/** True when this is a touch-first device, i.e. one with no mouse cursor to
 * aim with. `?touch=1` forces it on for testing from a desktop browser. */
export function prefersTouchControls(): boolean {
  if (typeof window === 'undefined') return false;
  if (new URLSearchParams(window.location.search).has('touch')) return true;
  const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  return coarse && (navigator.maxTouchPoints ?? 0) > 0;
}

interface Stick {
  root: HTMLElement;
  base: HTMLElement;
  knob: HTMLElement;
  pointerId: number | null;
  origin: [number, number];
  value: [number, number];
}

export class TouchControls {
  readonly root: HTMLElement;
  private readonly move: Stick;
  private readonly fire: HTMLElement;
  private readonly actions: HTMLElement;
  private phase: TouchPhase = 'off';
  /** Thumb currently holding the attack zone, if any. */
  private firePointer: number | null = null;

  constructor(
    private readonly host: HTMLElement,
    private readonly input: InputController,
    private readonly onMenu: () => void,
  ) {
    this.root = document.createElement('div');
    this.root.className = 'touch-layer';
    this.root.style.display = 'none';

    this.move = this.buildStick('move');
    this.fire = this.buildFireZone();

    this.actions = document.createElement('div');
    this.actions.className = 'touch-actions';
    this.actions.appendChild(this.buildButton('Q', () => this.input.pressVirtual('q')));
    this.actions.appendChild(this.buildButton('E', () => this.input.pressVirtual('e')));

    const menu = document.createElement('button');
    menu.className = 'touch-menu';
    menu.type = 'button';
    menu.setAttribute('aria-label', 'Menu');
    menu.textContent = '≡';
    // pointerdown, not click: a click waits out the browser's tap delay and the
    // same delay is long enough to eat the press during a firefight.
    menu.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.onMenu();
    });

    this.root.append(this.move.root, this.fire, this.actions, menu);
    this.host.appendChild(this.root);

    // The wave-1 controls card in screens.ts teaches "W A S D to move / Q, E
    // for special" — keys this device does not have, and the first thing a
    // touch player reads. Rewritten in place rather than forked: screens.ts
    // fills it once at construction and never re-renders it.
    const howTo = this.host.querySelector('.howto-note');
    if (howTo) {
      howTo.innerHTML =
        '<div class="howto-title">how to play</div>' +
        '<div><b>left thumb</b> to move and turn</div>' +
        '<div><b>tap right</b> to attack that way</div>' +
        '<div><b>Q</b> / <b>E</b> buttons for specials</div>';
    }
  }

  /** Show the controls the current phase actually uses. During planning the
   * hero is parked and left-click is the placement UI, so only the pan stick
   * is live; the aim stick would otherwise swallow every placement tap. */
  setPhase(phase: TouchPhase): void {
    if (phase === this.phase) return;
    this.phase = phase;
    this.root.style.display = phase === 'off' ? 'none' : '';
    this.root.classList.toggle('is-planning', phase === 'planning');
    this.root.classList.toggle('is-combat', phase === 'combat');
    if (phase !== 'combat') {
      // Never leave the trigger stuck down across a phase change.
      this.input.setVirtualFire(false);
      this.fire.classList.remove('pressed');
      this.firePointer = null;
    }
    if (phase === 'off') this.release(this.move);
  }

  dispose(): void {
    this.root.remove();
  }

  private buildButton(label: string, press: () => void): HTMLElement {
    const b = document.createElement('button');
    b.className = 'touch-btn';
    b.type = 'button';
    b.textContent = label;
    b.setAttribute('aria-label', `Ability ${label}`);
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation(); // never let an ability press start the aim stick
      press();
      b.classList.add('pressed');
    });
    const clear = (): void => b.classList.remove('pressed');
    b.addEventListener('pointerup', clear);
    b.addEventListener('pointercancel', clear);
    b.addEventListener('lostpointercapture', clear);
    return b;
  }

  private buildStick(kind: 'move'): Stick {
    const root = document.createElement('div');
    root.className = `touch-zone touch-zone-${kind}`;
    const base = document.createElement('div');
    base.className = 'touch-stick';
    const knob = document.createElement('div');
    knob.className = 'touch-knob';
    base.appendChild(knob);
    root.appendChild(base);

    const stick: Stick = { root, base, knob, pointerId: null, origin: [0, 0], value: [0, 0] };

    root.addEventListener('pointerdown', (e) => {
      if (stick.pointerId !== null) return; // one thumb per stick
      e.preventDefault();
      stick.pointerId = e.pointerId;
      stick.origin = [e.clientX, e.clientY];
      const r = root.getBoundingClientRect();
      base.style.left = `${e.clientX - r.left}px`;
      base.style.top = `${e.clientY - r.top}px`;
      base.classList.add('live');
      // Capture keeps the stick tracking a thumb that slides outside its zone.
      // It throws on a pointer id the element cannot capture; the stick still
      // works from the zone's own events, so this must never abort the press.
      try {
        root.setPointerCapture(e.pointerId);
      } catch {
        /* not capturable — fall back to zone-local tracking */
      }
      this.apply(stick, 0, 0);
    });

    root.addEventListener('pointermove', (e) => {
      if (stick.pointerId !== e.pointerId) return;
      e.preventDefault();
      const dx = e.clientX - stick.origin[0];
      const dy = e.clientY - stick.origin[1];
      const len = Math.hypot(dx, dy);
      const clamped = Math.min(len, STICK_RADIUS);
      const nx = len > 0 ? (dx / len) * clamped : 0;
      const ny = len > 0 ? (dy / len) * clamped : 0;
      knob.style.transform = `translate(-50%, -50%) translate(${nx}px, ${ny}px)`;
      this.apply(stick, nx / STICK_RADIUS, ny / STICK_RADIUS);
    });

    const up = (e: PointerEvent): void => {
      if (stick.pointerId !== e.pointerId) return;
      this.release(stick);
      this.input.setVirtualMove(0, 0);
    };
    root.addEventListener('pointerup', up);
    root.addEventListener('pointercancel', up);
    root.addEventListener('lostpointercapture', up);

    return stick;
  }

  /**
   * The attack zone: the whole bottom-right quadrant, with a visible pad so it
   * is discoverable. Tap to attack once, hold to keep attacking. It reports no
   * direction at all — the shot follows the hero's heading, which the move
   * stick owns.
   */
  private buildFireZone(): HTMLElement {
    const zone = document.createElement('div');
    zone.className = 'touch-zone touch-zone-fire';
    zone.setAttribute('aria-label', 'Attack');
    const pad = document.createElement('div');
    pad.className = 'touch-fire-pad';
    pad.textContent = 'ATTACK';
    zone.appendChild(pad);

    zone.addEventListener('pointerdown', (e) => {
      if (this.firePointer !== null) return;
      e.preventDefault();
      this.firePointer = e.pointerId;
      zone.classList.add('pressed');
      // Latch as well as hold: a tap released inside a single frame would
      // otherwise never be sampled, and "tap does nothing" reads as broken.
      this.input.tapFire();
      this.input.setVirtualFire(true);
      try {
        zone.setPointerCapture(e.pointerId);
      } catch {
        /* not capturable — zone-local events still cover the press */
      }
    });

    const up = (e: PointerEvent): void => {
      if (this.firePointer !== e.pointerId) return;
      this.firePointer = null;
      zone.classList.remove('pressed');
      this.input.setVirtualFire(false);
    };
    zone.addEventListener('pointerup', up);
    zone.addEventListener('pointercancel', up);
    zone.addEventListener('lostpointercapture', up);

    return zone;
  }

  private apply(stick: Stick, x: number, y: number): void {
    const live = Math.hypot(x, y) >= DEAD_ZONE;
    stick.value = live ? [x, y] : [0, 0];
    // Screen down is +y in CSS but -y in sim coordinates (W is up-screen).
    this.input.setVirtualMove(live ? x : 0, live ? -y : 0);
  }

  private release(stick: Stick): void {
    if (stick.pointerId !== null && stick.root.hasPointerCapture(stick.pointerId)) {
      try {
        stick.root.releasePointerCapture(stick.pointerId);
      } catch {
        /* already released with the pointer */
      }
    }
    stick.pointerId = null;
    stick.value = [0, 0];
    stick.base.classList.remove('live');
    stick.knob.style.transform = 'translate(-50%, -50%)';
  }
}
