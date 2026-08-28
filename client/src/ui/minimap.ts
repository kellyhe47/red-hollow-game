// HUD minimap — "the colony compass". A world-aligned plate showing the whole
// cavern at once: the camera is locked (DEC-026), so the plate never rotates
// and a seam opening behind you is visible without input.
//
// Layering is the load-bearing decision. Terrain (rock, floor, streets, homes)
// is static for a whole match and is built ONCE; the ground shading that makes
// the plate read as recessed under glass is painted over TERRAIN ONLY. Light
// and markers sit above it — put the vignette over everything and the map dims
// its own breach warnings.

import {
  COLONY_MAP,
  MONSTERS,
  waveSpec,
  type HeroState,
  type StateSnapshot,
  type Vec2,
} from '@red-hollow/sim';
import { STREETS, STREET_WIDTH } from '../scene/street-geometry.js';

const NS = 'http://www.w3.org/2000/svg';

type Attrs = Record<string, string | number | null | undefined>;

function n<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs?: Attrs,
  parent?: Element,
): SVGElementTagNameMap[K] {
  const e = document.createElementNS(NS, tag);
  if (attrs)
    for (const k in attrs) {
      const v = attrs[k];
      if (v !== null && v !== undefined) e.setAttribute(k, String(v));
    }
  parent?.appendChild(e);
  return e;
}

/* ---- plate geometry ---- */
const A = 4;
const B = 196;
const C = 24; // corner chamfer
const PLATE = `M${A + C} ${A} H${B - C} L${B} ${A + C} V${B - C} L${B - C} ${B} H${A + C} L${A} ${B - C} V${A + C} Z`;
const BEZEL = `M${A + C + 4} ${A + 4} H${B - C - 4} L${B - 4} ${A + C + 4} V${B - C - 4} L${B - C - 4} ${B - 4} H${A + C + 4} L${A + 4} ${B - C - 4} V${A + C + 4} Z`;

/** px per world unit. 86 (not 96) leaves a rock lip outside the walkable clamp. */
const K = 86 / COLONY_MAP.halfExtents[0];
const px = (p: readonly [number, number]): [number, number] => [100 + p[0] * K, 100 - p[1] * K];
const f = (v: number): number => Math.round(v * 100) / 100;

const SIDE = ['n', 'e', 's', 'w'] as const;
/** Which rim each tunnel sits on — by its dominant axis, from the map itself. */
function tunnelSide(pos: Vec2): (typeof SIDE)[number] {
  if (Math.abs(pos[1]) >= Math.abs(pos[0])) return pos[1] > 0 ? 'n' : 's';
  return pos[0] > 0 ? 'e' : 'w';
}

const CLASS_INITIAL: Record<string, string> = {
  gunslinger: 'G',
  rancher: 'R',
  sawbones: 'S',
};

/** A monster's dot: true body radius is 0.45–0.9 world units, which is under
 *  2px here. Scale off the radius so a behemoth still reads as heavy, but
 *  floor it so a shambler is visible at all. */
function monsterDotRadius(type: keyof typeof MONSTERS): number {
  return 1.9 + Math.max(0, MONSTERS[type].radius - 0.45) * 4;
}

let seq = 0;

export class Minimap {
  readonly root: HTMLElement;
  private readonly svg: SVGSVGElement;
  private readonly dyn: SVGGElement; // light + markers, clipped, above the shading
  private readonly rim: SVGGElement; // seam ticks + labels, on the brass
  private readonly cap: HTMLElement;
  private lastDrawn = -Infinity;
  private readonly uid = `mm${++seq}`;

  constructor() {
    this.root = document.createElement('div');
    this.root.className = 'minimap overlay';

    this.svg = n('svg', { viewBox: '0 0 200 200', class: 'mm-plate', role: 'img' });
    this.svg.setAttribute('aria-label', 'Colony minimap');
    this.root.appendChild(this.svg);

    this.cap = document.createElement('div');
    this.cap.className = 'mm-cap';
    this.root.appendChild(this.cap);

    const defs = n('defs', {}, this.svg);
    this.buildGradients(defs);

    n('clipPath', { id: `${this.uid}-clip` }, defs).appendChild(n('path', { d: PLATE }));
    n('path', { d: PLATE, fill: '#000', opacity: '.5', transform: 'translate(0,3.5)' }, this.svg);

    const inner = n('g', { 'clip-path': `url(#${this.uid}-clip)` }, this.svg);
    this.buildTerrain(inner);

    // ground shading: terrain only (see the note at the top of this file)
    n('path', { d: PLATE, fill: 'none', stroke: '#000', 'stroke-width': '10', opacity: '.45' }, inner);
    n('path', { d: PLATE, fill: `url(#${this.uid}-vig)` }, inner);

    this.dyn = n('g', {}, inner);

    n('path', { d: PLATE, fill: `url(#${this.uid}-sheen)` }, inner);
    this.buildBrass();
    this.rim = n('g', {}, this.svg);
  }

  private buildGradients(defs: SVGDefsElement): void {
    const grad = (
      tag: 'radialGradient' | 'linearGradient',
      attrs: Attrs,
      stops: [string, string, string | null][],
    ): void => {
      const g = n(tag, attrs, defs);
      for (const [offset, color, opacity] of stops)
        n('stop', { offset, 'stop-color': color, 'stop-opacity': opacity }, g);
    };

    grad('radialGradient', { id: `${this.uid}-rock`, cx: '50%', cy: '46%', r: '62%' }, [
      ['0%', '#1f0f07', null], ['52%', '#120903', null], ['100%', '#070301', null],
    ]);
    grad('linearGradient', { id: `${this.uid}-brass`, x1: '0.15', y1: '0', x2: '0.6', y2: '1' }, [
      ['0%', '#e6bd77', null], ['18%', '#b98f45', null], ['46%', '#6d4d22', null],
      ['68%', '#4a3317', null], ['88%', '#9c743a', null], ['100%', '#c99f57', null],
    ]);
    grad('linearGradient', { id: `${this.uid}-glint`, x1: '0', y1: '0', x2: '1', y2: '0.6' }, [
      ['0%', '#fff4dd', '0'], ['24%', '#fff4dd', '.55'], ['50%', '#fff4dd', '.08'],
      ['100%', '#fff4dd', '0'],
    ]);
    grad('radialGradient', { id: `${this.uid}-lamp`, cx: '50%', cy: '50%', r: '50%' }, [
      ['0%', '#ffb347', '.26'], ['40%', '#c9762f', '.07'], ['100%', '#c9762f', '0'],
    ]);
    grad('radialGradient', { id: `${this.uid}-med`, cx: '50%', cy: '50%', r: '50%' }, [
      ['0%', '#7dd87d', '.20'], ['100%', '#7dd87d', '0'],
    ]);
    grad('radialGradient', { id: `${this.uid}-bloom`, cx: '50%', cy: '50%', r: '50%' }, [
      ['0%', '#ff6a44', '.9'], ['45%', '#c0392b', '.38'], ['100%', '#c0392b', '0'],
    ]);
    grad('radialGradient', { id: `${this.uid}-vig` }, [
      ['42%', '#000', '0'], ['100%', '#000', '.78'],
    ]);
    grad('linearGradient', { id: `${this.uid}-sheen`, x1: '0.05', y1: '0', x2: '0.75', y2: '1' }, [
      ['0%', '#ffe6c0', '.07'], ['30%', '#ffe6c0', '.018'], ['52%', '#ffe6c0', '0'],
      ['100%', '#ffe6c0', '0'],
    ]);

    const grain = n('filter', { id: `${this.uid}-grain`, x: '0', y: '0', width: '100%', height: '100%' }, defs);
    n('feTurbulence', { type: 'fractalNoise', baseFrequency: '0.85', numOctaves: '4', seed: '9' }, grain);
    n('feColorMatrix', { type: 'saturate', values: '0' }, grain);
  }

  /** Built once per match — none of this moves. */
  private buildTerrain(inner: SVGGElement): void {
    n('path', { d: PLATE, fill: `url(#${this.uid}-rock)` }, inner);

    const mottle = n('g', { opacity: '.2' }, inner);
    for (const [cx, cy, rx, ry, fill] of [
      [52, 44, 52, 40, '#2c1509'], [156, 60, 46, 36, '#230f05'], [70, 150, 58, 40, '#1d0d05'],
      [150, 158, 42, 32, '#2c1509'], [104, 96, 66, 52, '#251208'],
    ] as [number, number, number, number, string][])
      n('ellipse', { cx, cy, rx, ry, fill }, mottle);

    n('rect', {
      x: 0, y: 0, width: 200, height: 200, filter: `url(#${this.uid}-grain)`,
      opacity: '.07', style: 'mix-blend-mode:overlay',
    }, inner);

    // the walkable clamp, a shade above the rock lip around it
    const [hx, hy] = COLONY_MAP.halfExtents;
    const tl = px([-hx, hy]);
    const br = px([hx, -hy]);
    n('rect', {
      x: f(tl[0]), y: f(tl[1]), width: f(br[0] - tl[0]), height: f(br[1] - tl[1]), rx: 3,
      fill: 'rgba(70,39,18,.26)', stroke: 'rgba(150,84,40,.4)', 'stroke-width': '.8',
    }, inner);

    const grid = n('g', { stroke: 'rgba(201,118,47,.05)', 'stroke-width': '.5' }, inner);
    for (const u of [-hx / 2, hx / 2]) {
      const a = px([u, -hy]);
      const b = px([u, hy]);
      const c = px([-hx, u]);
      const d = px([hx, u]);
      n('line', { x1: f(a[0]), y1: f(a[1]), x2: f(b[0]), y2: f(b[1]) }, grid);
      n('line', { x1: f(c[0]), y1: f(c[1]), x2: f(d[0]), y2: f(d[1]) }, grid);
    }

    // the streets, from the same numbers the scene lays its dirt strips on
    const streets = n('g', { fill: 'none', 'stroke-linecap': 'butt' }, inner);
    for (const s of STREETS) {
      const a = px(s.a);
      const b = px(s.b);
      const line = { x1: f(a[0]), y1: f(a[1]), x2: f(b[0]), y2: f(b[1]) };
      n('line', { ...line, stroke: 'rgba(96,58,28,.5)', 'stroke-width': f(STREET_WIDTH * K) }, streets);
      n('line', { ...line, stroke: 'rgba(150,96,48,.26)', 'stroke-width': f(STREET_WIDTH * 0.44 * K) }, streets);
    }

    // homes: little roofs catching the light, not grey boxes
    const homes = n('g', {}, inner);
    for (const ob of COLONY_MAP.obstacles) {
      const a = px([ob.pos[0] - ob.halfExtents[0], ob.pos[1] + ob.halfExtents[1]]);
      const w = ob.halfExtents[0] * 2 * K;
      const h = ob.halfExtents[1] * 2 * K;
      n('rect', { x: f(a[0]), y: f(a[1] + 0.7), width: f(w), height: f(h), rx: '.5', fill: 'rgba(8,4,2,.5)' }, homes);
      n('rect', { x: f(a[0]), y: f(a[1]), width: f(w), height: f(h), rx: '.5', fill: 'rgba(118,64,30,.72)' }, homes);
      n('line', {
        x1: f(a[0]), y1: f(a[1] + 0.4), x2: f(a[0] + w), y2: f(a[1] + 0.4),
        stroke: 'rgba(206,140,72,.6)', 'stroke-width': '.8',
      }, homes);
    }

    // muster point
    const [sx, sy] = px(COLONY_MAP.teamSpawn);
    n('path', {
      d: `M${f(sx)} ${f(sy - 5.2)} L${f(sx + 4.6)} ${f(sy)} L${f(sx)} ${f(sy + 5.2)} L${f(sx - 4.6)} ${f(sy)} Z`,
      fill: 'rgba(255,179,71,.10)', stroke: '#ffb347', 'stroke-width': '1', opacity: '.8',
    }, inner);
  }

  /** Engraved bezel, bevelled rim, graduation ticks, rivets. */
  private buildBrass(): void {
    n('path', { d: BEZEL, fill: 'none', stroke: 'rgba(10,5,2,.8)', 'stroke-width': '1.6' }, this.svg);
    n('path', { d: BEZEL, fill: 'none', stroke: 'rgba(255,196,120,.16)', 'stroke-width': '.6' }, this.svg);
    n('path', { d: PLATE, fill: 'none', stroke: '#170b04', 'stroke-width': '5.4' }, this.svg);
    n('path', { d: PLATE, fill: 'none', stroke: `url(#${this.uid}-brass)`, 'stroke-width': '3.6' }, this.svg);
    n('path', { d: PLATE, fill: 'none', stroke: `url(#${this.uid}-glint)`, 'stroke-width': '1.1' }, this.svg);

    const ticks = n('g', { stroke: 'rgba(28,14,6,.55)', 'stroke-width': '.8' }, this.svg);
    const quarter = COLONY_MAP.halfExtents[0] / 4;
    for (let i = -3; i <= 3; i++) {
      const p = px([i * quarter, 0])[0];
      n('line', { x1: f(p), y1: A + 1.2, x2: f(p), y2: A + 4.2 }, ticks);
      n('line', { x1: f(p), y1: B - 1.2, x2: f(p), y2: B - 4.2 }, ticks);
      n('line', { x1: A + 1.2, y1: f(p), x2: A + 4.2, y2: f(p) }, ticks);
      n('line', { x1: B - 1.2, y1: f(p), x2: B - 4.2, y2: f(p) }, ticks);
    }

    for (const [rx, ry] of [
      [A + C / 2 + 1, A + C / 2 + 1], [B - C / 2 - 1, A + C / 2 + 1],
      [B - C / 2 - 1, B - C / 2 - 1], [A + C / 2 + 1, B - C / 2 - 1],
    ]) {
      n('circle', { cx: rx, cy: ry, r: '2.1', fill: '#33220e' }, this.svg);
      n('circle', { cx: rx, cy: ry, r: '1.6', fill: '#7d5a29', stroke: 'rgba(255,205,140,.55)', 'stroke-width': '.5' }, this.svg);
      n('circle', { cx: rx - 0.45, cy: ry - 0.45, r: '0.5', fill: 'rgba(255,226,180,.7)' }, this.svg);
    }
  }

  /* ---------------- per-frame ---------------- */

  setVisible(v: boolean): void {
    this.root.style.display = v ? '' : 'none';
  }

  /** Redraws at ~10 Hz. `now` is wall-clock seconds. */
  update(snap: StateSnapshot, ownPlayerId: string, now: number): void {
    if (now - this.lastDrawn < 0.1) return;
    this.lastDrawn = now;

    while (this.dyn.firstChild) this.dyn.removeChild(this.dyn.firstChild);
    while (this.rim.firstChild) this.rim.removeChild(this.rim.firstChild);

    const planning = snap.phase === 'planning';
    const own = snap.heroes.find((h) => h.playerId === ownPlayerId) ?? null;
    const heat = this.seamHeat(snap, planning);

    this.drawLight(snap, own);
    this.drawSeams(heat);
    if (planning) this.drawThreatLanes(snap, heat);
    if (own?.alive) this.drawCameraField(own.pos);
    this.drawShelters(snap);
    this.drawPlaceables(snap);
    this.drawMonsters(snap);
    this.drawHeroes(snap, ownPlayerId);
    this.drawRim(heat);
    this.setCaption(heat, planning);
  }

  /** 0..1 pressure per tunnel index. Planning forecasts from the wave table;
   *  combat reads what is actually queued or already on the field. */
  private seamHeat(snap: StateSnapshot, planning: boolean): number[] {
    const heat = COLONY_MAP.entryTunnels.map(() => 0);
    const active = waveSpec(Math.max(1, snap.wave.number)).activeTunnels;
    for (const i of active) if (heat[i] !== undefined) heat[i] = planning ? 0.3 : 0.35;
    if (planning) return heat;

    for (const q of snap.wave.spawnQueue) if (heat[q.tunnelIndex] !== undefined) heat[q.tunnelIndex] = 1;
    COLONY_MAP.entryTunnels.forEach((t, i) => {
      if (heat[i] === 1) return;
      const near = snap.monsters.some(
        (m) => m.alive && Math.hypot(m.pos[0] - t.pos[0], m.pos[1] - t.pos[1]) < 14,
      );
      if (near) heat[i] = Math.max(heat[i] ?? 0, 0.75);
    });
    return heat;
  }

  private drawLight(snap: StateSnapshot, own: HeroState | null): void {
    const g = n('g', {}, this.dyn);
    const pool = (p: Vec2, r: number, ref: 'lamp' | 'med'): void => {
      const [cx, cy] = px(p);
      n('circle', { cx: f(cx), cy: f(cy), r: f(r * K), fill: `url(#${this.uid}-${ref})` }, g);
    };
    for (const h of COLONY_MAP.hotspots) if ((snap.hotspots.find((s) => s.id === h.id)?.civilians ?? 0) > 0) pool(h.pos, 8.5, 'lamp');
    pool(COLONY_MAP.teamSpawn, 6.5, 'lamp');
    for (const p of snap.placeables) {
      if (!p.exists) continue;
      if (p.type === 'turret') pool(p.pos, 5, 'lamp');
      if (p.type === 'med_station') pool(p.pos, 4.5, 'med');
    }
    for (const h of snap.heroes) if (h.alive) pool(h.pos, h === own ? 6.5 : 4.5, 'lamp');
  }

  /** A wedge of ember light down the tunnel's own bearing: the shape says
   *  which way the wave is coming before anything has been read. */
  private drawSeams(heat: number[]): void {
    const g = n('g', {}, this.dyn);
    const [spx, spy] = px(COLONY_MAP.teamSpawn);
    COLONY_MAP.entryTunnels.forEach((t, i) => {
      const h = heat[i] ?? 0;
      if (h <= 0) return;
      const [cx, cy] = px(t.pos);
      const ang = Math.atan2(spy - cy, spx - cx);
      const len = 20 + 20 * h;
      const spread = 0.44;
      const defs = this.svg.querySelector('defs')!;
      const id = `${this.uid}-cone-${i}`;
      defs.querySelector(`#${id}`)?.remove();
      const grad = n('radialGradient', {
        id, gradientUnits: 'userSpaceOnUse', cx: f(cx), cy: f(cy), r: f(len),
      }, defs);
      n('stop', { offset: '0%', 'stop-color': '#ff7a4e', 'stop-opacity': '.85' }, grad);
      n('stop', { offset: '42%', 'stop-color': '#c0392b', 'stop-opacity': '.3' }, grad);
      n('stop', { offset: '100%', 'stop-color': '#c0392b', 'stop-opacity': '0' }, grad);
      const p1 = [cx + Math.cos(ang - spread) * len, cy + Math.sin(ang - spread) * len];
      const p2 = [cx + Math.cos(ang + spread) * len, cy + Math.sin(ang + spread) * len];
      n('path', {
        d: `M${f(cx)} ${f(cy)} L${f(p1[0])} ${f(p1[1])} A${f(len)} ${f(len)} 0 0 1 ${f(p2[0])} ${f(p2[1])} Z`,
        fill: `url(#${id})`, opacity: f(0.4 + 0.5 * h),
      }, g);
      n('circle', {
        cx: f(cx), cy: f(cy), r: f(9 + 5 * h), fill: `url(#${this.uid}-bloom)`,
        opacity: f(0.4 + 0.4 * h),
      }, g);
    });
  }

  /** Planning only: where each live seam will run. This is the whole reason
   *  to look at the plate before a wave. */
  private drawThreatLanes(snap: StateSnapshot, heat: number[]): void {
    const g = n('g', {
      fill: 'none', stroke: '#c0392b', 'stroke-width': '1.1',
      'stroke-dasharray': '3 3.4', 'stroke-linecap': 'round', opacity: '.72',
    }, this.dyn);
    COLONY_MAP.entryTunnels.forEach((t, i) => {
      if ((heat[i] ?? 0) <= 0) return;
      const target = this.nearestHeldShelter(snap, t.pos);
      if (!target) return;
      const a = px(t.pos);
      const b = px(target);
      const mx = (a[0] + b[0]) / 2 + (a[1] - b[1]) * 0.07;
      const my = (a[1] + b[1]) / 2 + (b[0] - a[0]) * 0.07;
      n('path', { d: `M${f(a[0])} ${f(a[1])} Q${f(mx)} ${f(my)} ${f(b[0])} ${f(b[1])}` }, g);
      const u = 0.72;
      const iu = 1 - u;
      const hx = iu * iu * a[0] + 2 * iu * u * mx + u * u * b[0];
      const hy = iu * iu * a[1] + 2 * iu * u * my + u * u * b[1];
      const dx = 2 * iu * (mx - a[0]) + 2 * u * (b[0] - mx);
      const dy = 2 * iu * (my - a[1]) + 2 * u * (b[1] - my);
      n('path', {
        d: 'M0 0 L-4.5 -2.6 L-4.5 2.6 Z', fill: '#c0392b', opacity: '.85',
        transform: `translate(${f(hx)} ${f(hy)}) rotate(${f((Math.atan2(dy, dx) * 180) / Math.PI)})`,
      }, g);
    });
  }

  /** Emptied shelters are not targets any more — the lane must not point at one. */
  private nearestHeldShelter(snap: StateSnapshot, from: Vec2): Vec2 | null {
    let best: Vec2 | null = null;
    let bestD = Infinity;
    for (const h of COLONY_MAP.hotspots) {
      if ((snap.hotspots.find((s) => s.id === h.id)?.civilians ?? 0) <= 0) continue;
      const d = (h.pos[0] - from[0]) ** 2 + (h.pos[1] - from[1]) ** 2;
      if (d < bestD) {
        bestD = d;
        best = h.pos;
      }
    }
    return best;
  }

  /** What the locked isometric camera actually shows: narrow at the near
   *  (south) edge, wide at the far. Answers "is that fight on my screen". */
  private drawCameraField(at: Vec2): void {
    const [hx, hy] = at;
    const quad: Vec2[] = [
      [hx - 13, hy - 11], [hx + 13, hy - 11], [hx + 20, hy + 21], [hx - 20, hy + 21],
    ];
    const d = quad.map((p) => px(p)).map((p) => `${f(p[0])} ${f(p[1])}`).join(' L');
    n('path', {
      d: `M${d} Z`, fill: 'rgba(232,213,181,.035)',
      stroke: 'rgba(232,213,181,.15)', 'stroke-width': '.6',
    }, this.dyn);
  }

  private drawShelters(snap: StateSnapshot): void {
    const g = n('g', {}, this.dyn);
    for (const spec of COLONY_MAP.hotspots) {
      const live = snap.hotspots.find((s) => s.id === spec.id);
      const civ = live?.civilians ?? 0;
      const lost = spec.civilians - civ;
      const under = snap.monsters.some(
        (m) =>
          m.alive &&
          Math.abs(m.pos[0] - spec.pos[0]) < spec.halfExtents[0] + 3 &&
          Math.abs(m.pos[1] - spec.pos[1]) < spec.halfExtents[1] + 3,
      );
      const hit = under && civ > 0;
      const dark = civ === 0;

      const a = px([spec.pos[0] - spec.halfExtents[0], spec.pos[1] + spec.halfExtents[1]]);
      const w = spec.halfExtents[0] * 2 * K;
      const h = spec.halfExtents[1] * 2 * K;

      if (hit) {
        const halo = n('rect', {
          x: f(a[0] - 3.5), y: f(a[1] - 3.5), width: f(w + 7), height: f(h + 7), rx: '2.5',
          fill: 'rgba(192,57,43,.24)', stroke: 'rgba(192,57,43,.5)', 'stroke-width': '1',
        }, g);
        n('animate', { attributeName: 'opacity', values: '1;.35;1', dur: '1.4s', repeatCount: 'indefinite' }, halo);
      }
      // lantern collar: a shelter is a held place, not just a bigger house
      n('rect', {
        x: f(a[0] - 2.6), y: f(a[1] - 2.6), width: f(w + 5.2), height: f(h + 5.2), rx: '2',
        fill: 'none', 'stroke-width': '.8', 'stroke-dasharray': '2.2 2.6',
        stroke: dark ? 'rgba(120,80,60,.25)' : hit ? 'rgba(192,57,43,.5)' : 'rgba(255,179,71,.28)',
      }, g);
      n('rect', { x: f(a[0]), y: f(a[1] + 0.9), width: f(w), height: f(h), rx: '1.2', fill: 'rgba(6,3,1,.55)' }, g);
      n('rect', {
        x: f(a[0]), y: f(a[1]), width: f(w), height: f(h), rx: '1.2',
        fill: dark ? 'rgba(56,34,20,.7)' : hit ? 'rgba(158,47,35,.62)' : 'rgba(190,113,50,.78)',
        stroke: dark ? '#6b4a2c' : hit ? '#e0503c' : '#ffbe62',
        'stroke-width': hit ? '1.6' : '1.3',
      }, g);
      n('path', {
        d: `M${f(a[0])} ${f(a[1])} L${f(a[0] + w / 2)} ${f(a[1] - 3.6)} L${f(a[0] + w)} ${f(a[1])} Z`,
        fill: dark ? 'rgba(56,34,20,.8)' : hit ? 'rgba(158,47,35,.65)' : 'rgba(214,142,68,.7)',
        stroke: dark ? '#6b4a2c' : hit ? '#c0392b' : '#ffb347',
        'stroke-width': '1', 'stroke-linejoin': 'round',
      }, g);

      // civilians as pips: countable at a glance, no number to parse
      const pips = n('g', {}, g);
      const step = Math.min(3.2, (w - 2) / Math.max(1, spec.civilians - 1));
      const startX = a[0] + w / 2 - (step * (spec.civilians - 1)) / 2;
      for (let i = 0; i < spec.civilians; i++) {
        const alive = i < spec.civilians - lost;
        n('circle', {
          cx: f(startX + i * step), cy: f(a[1] + h + 3.4), r: alive ? '1.15' : '0.9',
          fill: alive ? '#f0dcbb' : '#432516',
        }, pips);
      }
    }
  }

  private drawPlaceables(snap: StateSnapshot): void {
    const g = n('g', {}, this.dyn);
    for (const p of snap.placeables) {
      if (!p.exists) continue;
      const [x, y] = px(p.pos);
      const spent = p.triggersRemaining === 0 || (p.budgetRemaining !== null && p.budgetRemaining <= 0);
      const stroke = spent ? 'rgba(255,179,71,.34)' : '#ffb347';
      const fill = spent ? 'none' : 'rgba(255,179,71,.3)';
      if (p.type === 'turret') {
        n('path', {
          d: `M${f(x)} ${f(y - 4.2)} L${f(x + 3.7)} ${f(y + 2.9)} L${f(x - 3.7)} ${f(y + 2.9)} Z`,
          fill, stroke, 'stroke-width': '.9', 'stroke-linejoin': 'round',
        }, g);
      } else if (p.type === 'med_station') {
        n('circle', { cx: f(x), cy: f(y), r: '3.5', fill: 'rgba(125,216,125,.18)', stroke: '#7dd87d', 'stroke-width': '.9' }, g);
        n('path', { d: `M${f(x)} ${f(y - 2)} V${f(y + 2)} M${f(x - 2)} ${f(y)} H${f(x + 2)}`, stroke: '#7dd87d', 'stroke-width': '.9' }, g);
      } else if (p.type === 'colonist') {
        n('circle', { cx: f(x), cy: f(y), r: '2.4', fill: 'rgba(232,213,181,.2)', stroke: '#e8d5b5', 'stroke-width': '.9' }, g);
      } else {
        // spike + dynamite: spent traps drop to a hairline rather than vanish,
        // so a used-up lane reads as used-up instead of empty
        n('path', {
          d: `M${f(x)} ${f(y - 3)} V${f(y + 3)} M${f(x - 3)} ${f(y)} H${f(x + 3)}`,
          stroke, 'stroke-width': '1', opacity: spent ? '.55' : '1',
        }, g);
      }
    }
  }

  private drawMonsters(snap: StateSnapshot): void {
    const g = n('g', {}, this.dyn);
    for (const m of snap.monsters) {
      if (!m.alive) continue;
      const [x, y] = px(m.pos);
      const r = monsterDotRadius(m.type);
      n('circle', { cx: f(x), cy: f(y), r: f(r + 1.6), fill: '#c0392b', opacity: '.14' }, g);
      n('circle', { cx: f(x), cy: f(y), r: f(r), fill: '#cf4131' }, g);
      if (MONSTERS[m.type].radius >= 0.9) {
        const ring = n('circle', {
          cx: f(x), cy: f(y), r: f(r + 2.4), fill: 'none', stroke: '#ff6a44',
          'stroke-width': '.9', opacity: '.55',
        }, g);
        n('animate', {
          attributeName: 'r', values: `${f(r + 2)};${f(r + 4)};${f(r + 2)}`,
          dur: '1.8s', repeatCount: 'indefinite',
        }, ring);
      }
    }
  }

  private drawHeroes(snap: StateSnapshot, ownPlayerId: string): void {
    const g = n('g', {}, this.dyn);
    for (const h of snap.heroes) {
      const [x, y] = px(h.pos);
      const mine = h.playerId === ownPlayerId;
      if (!h.alive) {
        // down, not gone: the posse still needs to know where to revive to
        n('path', {
          d: `M${f(x - 3)} ${f(y - 3)} L${f(x + 3)} ${f(y + 3)} M${f(x + 3)} ${f(y - 3)} L${f(x - 3)} ${f(y + 3)}`,
          stroke: mine ? 'rgba(255,179,71,.55)' : 'rgba(232,213,181,.4)', 'stroke-width': '1.2',
        }, g);
        continue;
      }
      if (mine) {
        // hero.facing is a sim-plane angle (+y north); the plate is y-down
        const halo = n('circle', {
          cx: f(x), cy: f(y), r: '8', fill: 'none',
          stroke: 'rgba(255,179,71,.45)', 'stroke-width': '.8',
        }, g);
        n('animate', { attributeName: 'r', values: '7.4;9.4;7.4', dur: '2.6s', repeatCount: 'indefinite' }, halo);
        n('animate', { attributeName: 'stroke-opacity', values: '.5;.14;.5', dur: '2.6s', repeatCount: 'indefinite' }, halo);
        n('path', {
          d: 'M0 -7 L5.2 5.6 L0 2.7 L-5.2 5.6 Z', fill: '#ffe0a3',
          stroke: '#2e1604', 'stroke-width': '.8', 'stroke-linejoin': 'round',
          transform: `translate(${f(x)} ${f(y)}) rotate(${f(90 - (h.facing * 180) / Math.PI)})`,
        }, g);
      } else {
        n('circle', { cx: f(x), cy: f(y), r: '4.4', fill: 'rgba(24,12,6,.75)', stroke: '#e8d5b5', 'stroke-width': '1.1' }, g);
        const t = n('text', {
          x: f(x), y: f(y + 2), 'text-anchor': 'middle', 'font-size': '5.2',
          'font-family': 'Georgia, serif', fill: '#f0dcbb',
        }, g);
        t.textContent = CLASS_INITIAL[h.heroClass] ?? '?';
      }
    }
  }

  private drawRim(heat: number[]): void {
    COLONY_MAP.entryTunnels.forEach((t, i) => {
      const h = heat[i] ?? 0;
      const side = tunnelSide(t.pos);
      const [cx, cy] = px(t.pos);
      let x1: number, y1: number, x2: number, y2: number;
      if (side === 'n') { x1 = cx; y1 = A - 2.5; x2 = cx; y2 = A + 7; }
      else if (side === 's') { x1 = cx; y1 = B + 2.5; x2 = cx; y2 = B - 7; }
      else if (side === 'e') { x1 = B + 2.5; y1 = cy; x2 = B - 7; y2 = cy; }
      else { x1 = A - 2.5; y1 = cy; x2 = A + 7; y2 = cy; }

      const tick = n('line', {
        x1: f(x1), y1: f(y1), x2: f(x2), y2: f(y2),
        stroke: h > 0 ? '#ff6a44' : '#8a4a24',
        'stroke-width': h > 0 ? '3.6' : '2.6', 'stroke-linecap': 'round',
        opacity: h > 0 ? f(0.55 + 0.45 * h) : '.85',
      }, this.rim);
      if (h > 0.7)
        n('animate', { attributeName: 'opacity', values: '1;.4;1', dur: '1.5s', repeatCount: 'indefinite' }, tick);

      const off = 12;
      const lp = side === 'n' ? [cx + off, A + 12]
        : side === 's' ? [cx + off, B - 6]
        : side === 'e' ? [B - 11, cy + off]
        : [A + 11, cy + off];
      const label = n('text', {
        x: f(lp[0]!), y: f(lp[1]!), 'text-anchor': 'middle', 'font-size': '7.5',
        'font-family': 'Georgia, serif', 'letter-spacing': '.5',
        fill: h > 0 ? 'rgba(255,130,90,.95)' : 'rgba(255,179,71,.5)',
        stroke: 'rgba(10,4,2,.85)', 'stroke-width': '1.8', 'paint-order': 'stroke',
      }, this.rim);
      label.textContent = side.toUpperCase();
    });
  }

  private setCaption(heat: number[], planning: boolean): void {
    const live = COLONY_MAP.entryTunnels
      .map((t, i) => ({ side: tunnelSide(t.pos).toUpperCase(), h: heat[i] ?? 0 }))
      .filter((x) => x.h > 0)
      .map((x) => x.side);
    if (!live.length) {
      this.cap.textContent = 'Colony';
      this.cap.classList.remove('hot');
      return;
    }
    const seams = live.join(' · ');
    this.cap.textContent = planning ? `next wave · ${seams}` : `${seams} open`;
    this.cap.classList.toggle('hot', !planning);
  }
}
