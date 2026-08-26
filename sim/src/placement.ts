// Placement zone rule (R-24): anywhere on colony ground EXCEPT inside hotspot
// buildings, on entry tunnel mouths, or overlapping other placeables. Pure —
// the client reuses this exact function for the ghost preview (advisory), so
// the UI tint and the sim verdict agree by construction.

import { COLONY_MAP } from './config/map.js';
import { distance, type PlaceableState, type Vec2 } from './types.js';

export type ZoneVerdict =
  | { valid: true }
  | {
      valid: false;
      reason: 'out_of_bounds' | 'inside_hotspot' | 'inside_building' | 'tunnel_mouth' | 'overlap';
    };

/** Solid building AABBs (owner: "we respect the physics of the space"):
 * hotspot shelters + playfield clutter homes. Shared by movement collision
 * and placement so walls and rules agree by construction. */
export function buildingFootprints(): readonly { pos: Vec2; halfExtents: Vec2 }[] {
  return [...COLONY_MAP.hotspots, ...COLONY_MAP.obstacles];
}

export function validatePlacementZone(
  pos: Vec2,
  existingPlaceables: Iterable<Pick<PlaceableState, 'pos' | 'exists'>>,
): ZoneVerdict {
  const [hx, hy] = COLONY_MAP.halfExtents;
  if (Math.abs(pos[0]) > hx || Math.abs(pos[1]) > hy) {
    return { valid: false, reason: 'out_of_bounds' };
  }
  for (const hs of COLONY_MAP.hotspots) {
    const [hw, hd] = hs.halfExtents;
    if (Math.abs(pos[0] - hs.pos[0]) <= hw && Math.abs(pos[1] - hs.pos[1]) <= hd) {
      return { valid: false, reason: 'inside_hotspot' };
    }
  }
  for (const ob of COLONY_MAP.obstacles) {
    const [ow, od] = ob.halfExtents;
    if (Math.abs(pos[0] - ob.pos[0]) <= ow && Math.abs(pos[1] - ob.pos[1]) <= od) {
      return { valid: false, reason: 'inside_building' };
    }
  }
  for (const tunnel of COLONY_MAP.entryTunnels) {
    if (distance(pos, tunnel.pos) <= COLONY_MAP.tunnelMouthRadius) {
      return { valid: false, reason: 'tunnel_mouth' };
    }
  }
  for (const pl of existingPlaceables) {
    if (pl.exists && distance(pos, pl.pos) < COLONY_MAP.placeableClearance) {
      return { valid: false, reason: 'overlap' };
    }
  }
  return { valid: true };
}
