// Street geometry in the sim plane, shared by the 3D scene (which lays dirt
// strips along it) and the HUD minimap (which draws the same streets).
//
// Deliberately Babylon-free: the UI must be able to import this without
// pulling the engine in, which reorders Babylon's side-effect imports.

import { COLONY_MAP } from '@red-hollow/sim';

/** How far outward of its tunnel point a breach wall is seated. The wall's
 * inner face lands just past the movement clamp, so heroes can never walk
 * into solid rock and the mouth still frames the point monsters step out of. */
export function breachSetback(pos: readonly [number, number]): number {
  const dx = COLONY_MAP.teamSpawn[0] - pos[0];
  const dy = COLONY_MAP.teamSpawn[1] - pos[1];
  const len = Math.hypot(dx, dy) || 1;
  const outward: [number, number] = [-dx / len, -dy / len];
  const [chx, chz] = COLONY_MAP.halfExtents;
  // first exit of the walkable AABB along `outward` — the NEAREST axis crossing
  let exit = Infinity;
  for (const [p0, dir, half] of [
    [pos[0], outward[0], chx],
    [pos[1], outward[1], chz],
  ] as [number, number, number][]) {
    if (Math.abs(dir) < 1e-6) continue;
    exit = Math.min(exit, ((dir > 0 ? half : -half) - p0) / dir);
  }
  return (Number.isFinite(exit) ? Math.max(0, exit) : 0) + 0.3;
}

/** Breach mouth in the sim plane — where a tunnel's street starts. */
export function breachMouth2D(pos: readonly [number, number]): [number, number] {
  const dx = pos[0] - COLONY_MAP.teamSpawn[0];
  const dy = pos[1] - COLONY_MAP.teamSpawn[1];
  const len = Math.hypot(dx, dy) || 1;
  const s = breachSetback(pos);
  return [pos[0] + (dx / len) * s, pos[1] + (dy / len) * s];
}

/** Each tunnel's street, mouth -> muster point. */
export const STREETS: { a: [number, number]; b: readonly [number, number] }[] =
  COLONY_MAP.entryTunnels.map((t) => ({ a: breachMouth2D(t.pos), b: COLONY_MAP.teamSpawn }));

/** Width of the dirt strip the scene paints (and the minimap mirrors). */
export const STREET_WIDTH = 3.4;
