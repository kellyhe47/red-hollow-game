// Placement zone rule (R-24): anywhere on colony ground EXCEPT inside hotspot
// buildings, on entry tunnel mouths, or overlapping other placeables. Pure —
// the client reuses this exact function for the ghost preview (advisory), so
// the UI tint and the sim verdict agree by construction.

import { COLONY_MAP } from './config/map.js';
import { distance, type PlaceableState, type Vec2 } from './types.js';

export type ZoneVerdict =
  | { valid: true }
  | { valid: false; reason: 'out_of_bounds' | 'inside_hotspot' | 'tunnel_mouth' | 'overlap' };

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
