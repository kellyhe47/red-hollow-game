// Colony map (R-10): one cavern, 3 hotspots (Saloon 8, Chapel 6, Homestead 6
// civilians = 20 total), 4 breach entry tunnels at the edges, team spawn near
// center. Names are sim/fixture IDs; meshes are shell concerns (DEC-026).

import type { Vec2 } from '../types.js';

export interface HotspotSpec {
  id: string;
  displayName: string;
  pos: Vec2;
  civilians: number;
  /** Building footprint half-extents — placement excluded inside (R-24). */
  halfExtents: Vec2;
}

export interface ObstacleSpec {
  id: string;
  pos: Vec2;
  /** AABB half-extents in the sim plane — the collision footprint. */
  halfExtents: Vec2;
}

export interface ColonyMapSpec {
  /** Playable ground half-extents around origin. */
  halfExtents: Vec2;
  teamSpawn: Vec2;
  hotspots: HotspotSpec[];
  entryTunnels: { id: string; pos: Vec2 }[];
  /** Solid building footprints inside the walkable playfield BEYOND the
   * hotspot shelters ("we respect the physics of the space" — owner).
   * The shell builds its clutter homes from exactly these; the sim blocks
   * movement and placement against them + the hotspot footprints. Skyline
   * rim clusters sit outside the movement clamp and need no entries. */
  obstacles: ObstacleSpec[];
  /** Radius around a tunnel mouth where placement is rejected (R-24). */
  tunnelMouthRadius: number;
  /** Min distance between placeable centers (no overlap, R-24). */
  placeableClearance: number;
}

// Scaled so tunnel→shelter approaches run ~30+ units: heroes (speed 5) get a
// real intercept window against walkers (speed 2) — the probe-measured feel
// (tools/balance-probe/FINDINGS.md). Geometry is playtest config (R-19/R-06).
export const COLONY_MAP: ColonyMapSpec = {
  halfExtents: [44, 44],
  teamSpawn: [0, 0],
  hotspots: [
    { id: 'hs_saloon', displayName: 'Saloon', pos: [-13, 9], civilians: 8, halfExtents: [4, 3] },
    { id: 'hs_chapel', displayName: 'Chapel', pos: [14, 10], civilians: 6, halfExtents: [3, 3] },
    { id: 'hs_homestead', displayName: 'Homestead', pos: [2, -15], civilians: 6, halfExtents: [3.5, 3] },
  ],
  entryTunnels: [
    { id: 'tunnel_n', pos: [0, 41] },
    { id: 'tunnel_e', pos: [41, -6] },
    { id: 'tunnel_s', pos: [-9, -41] },
    { id: 'tunnel_w', pos: [-41, 3] },
  ],
  tunnelMouthRadius: 3,
  placeableClearance: 1.5,
  obstacles: [
    { id: 'home_n', pos: [-6, 20], halfExtents: [1.7, 1.4] },
    { id: 'home_ne', pos: [10, 3], halfExtents: [1.5, 1.3] },
    { id: 'home_w', pos: [-22, -8], halfExtents: [2.0, 1.6] },
    { id: 'home_e', pos: [20, -14], halfExtents: [1.8, 1.5] },
    { id: 'home_s', pos: [-10, -24], halfExtents: [1.4, 1.2] },
    { id: 'home_far_e', pos: [26, 15], halfExtents: [1.9, 1.6] },
    { id: 'home_far_w', pos: [-27, 15], halfExtents: [1.6, 1.3] },
    { id: 'home_c', pos: [8, -7], halfExtents: [1.3, 1.1] },
    // lift cage tip crosses the north-east bound corner
    { id: 'lift_cage', pos: [14, 45.5], halfExtents: [2.2, 2.2] },
  ],
};
