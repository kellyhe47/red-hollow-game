// Touch controls (mobile play). The desktop scheme is WASD to move, cursor to
// aim, held left-click to shoot, Q/E for abilities, N for the skill picker and
// ESC for the menu — none of which exist on a phone, so without this layer a
// touch player reaches the planning phase and then cannot move, aim or fire.
//
// The shape is twin-stick, because that is what the sim already wants: a move
// vector, an aim vector and a "basic held" flag.
//   · left thumb  — floating move stick (pans the camera during planning,
//                   drives the hero during combat)
//   · right thumb — TAP to shoot at the spot you touched, or hold and drag to
//                   aim continuously; releasing stops the fire
//   · buttons     — Q, E and the menu, sized to the 44px touch target minimum
//
// Both sticks are FLOATING: the base is placed wherever the thumb lands inside
// its zone rather than at a fixed spot, which is what lets a player hold the
// phone however they like. The zones themselves are transparent and only claim
// the pointer while a stick is engaged, so taps still reach the canvas — that
// matters in planning, where a tap on the ground is how a building is placed.
//
// The aim side is deliberately TWO controls in one. A tap is read as "shoot
// there": the touch point is projected onto the ground and becomes the aim, so
// a player can just poke the monster they want dead. Only once the thumb slides
// past the dead zone does it become a stick, at which point the DIRECTION of
// the deflection takes over. Taps outside both zones reach the canvas and are
// handled the same way by InputController, so the whole screen shoots.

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
  /** Set once the thumb clears the dead zone: this press is a stick, not a tap. */
  dragged: boolean;
}

export class TouchControls {
  readonly root: HTMLElement;
  private readonly move: Stick;
  private readonly aim: Stick;
  private readonly actions: HTMLElement;
  private phase: TouchPhase = 'off';

  constructor(
    private readonly host: HTMLElement,
    private readonly input: InputController,
    private readonly onMenu: () => void,
  ) {
    this.root = document.createElement('div');
    this.root.className = 'touch-layer';
    this.root.style.display = 'none';

    this.move = this.buildStick('move');
    this.aim = this.buildStick('aim');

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

    this.root.append(this.move.root, this.aim.root, this.actions, menu);
    this.host.appendChild(this.root);

    // The wave-1 controls card in screens.ts teaches "W A S D to move / Q, E
    // for special" — keys this device does not have, and the first thing a
    // touch player reads. Rewritten in place rather than forked: screens.ts
    // fills it once at construction and never re-renders it.
    const howTo = this.host.querySelector('.howto-note');
    if (howTo) {
      howTo.innerHTML =
        '<div class="howto-title">how to play</div>' +
        '<div><b>left thumb</b> to move</div>' +
        '<div><b>right thumb</b> to aim and fire</div>' +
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
    if (phase !== 'combat') this.release(this.aim);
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

  private buildStick(kind: 'move' | 'aim'): Stick {
    const root = document.createElement('div');
    root.className = `touch-zone touch-zone-${kind}`;
    const base = document.createElement('div');
    base.className = 'touch-stick';
    const knob = document.createElement('div');
    knob.className = 'touch-knob';
    base.appendChild(knob);
    root.appendChild(base);

    const stick: Stick = {
      root,
      base,
      knob,
      pointerId: null,
      origin: [0, 0],
      value: [0, 0],
      dragged: false,
    };

    root.addEventListener('pointerdown', (e) => {
      if (stick.pointerId !== null) return; // one thumb per stick
      e.preventDefault();
      stick.pointerId = e.pointerId;
      stick.origin = [e.clientX, e.clientY];
      stick.dragged = false;
      if (kind === 'aim') {
        // Treat the press as a shot at that spot straight away. If the thumb
        // goes on to drag, the stick direction takes over below; if it does
        // not, this WAS the whole input and the latch fires it.
        this.input.aimAtScreenPoint(e.clientX, e.clientY);
        this.input.tapFire();
      }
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
      this.apply(kind, stick, 0, 0, true);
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
      this.apply(kind, stick, nx / STICK_RADIUS, ny / STICK_RADIUS, false);
    });

    const up = (e: PointerEvent): void => {
      if (stick.pointerId !== e.pointerId) return;
      this.release(stick);
      if (kind === 'move') this.input.setVirtualMove(0, 0);
      else {
        this.input.parkAim();
        this.input.setVirtualFire(false);
      }
    };
    root.addEventListener('pointerup', up);
    root.addEventListener('pointercancel', up);
    root.addEventListener('lostpointercapture', up);

    return stick;
  }

  private apply(kind: 'move' | 'aim', stick: Stick, x: number, y: number, fresh: boolean): void {
    const mag = Math.hypot(x, y);
    const live = mag >= DEAD_ZONE;
    stick.value = live ? [x, y] : [0, 0];
    if (kind === 'move') {
      // Screen down is +y in CSS but -y in sim coordinates (W is up-screen).
      this.input.setVirtualMove(live ? x : 0, live ? -y : 0);
      return;
    }
    // Holding fires for as long as the thumb is down, however it got there.
    this.input.setVirtualFire(true);
    if (live) {
      // Past the dead zone this is a stick: the DIRECTION of deflection wins
      // over the point that was originally tapped.
      stick.dragged = true;
      this.input.setVirtualAim([x, -y]);
    } else if (fresh) {
      // Still a tap. Clear the stick so the aim falls through to the ground
      // point the press just set (see the pointerdown handler).
      this.input.setVirtualAim(null);
    }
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
