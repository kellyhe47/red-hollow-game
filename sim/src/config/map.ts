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
    // Mid-ring cluster (owner 2026-08-26): the township was too spread out —
    // little homes ring the spawn so the center reads dense. Positions keep
    // ≥~4u clearance from the tunnel→spawn/hotspot straight-line corridors
    // (StraightLineOracle + axis slide: convex boxes only, no pockets) and
    // leave (4,-7) placeable (collision.test pin).
    { id: 'home_mid_nw', pos: [-5, 6], halfExtents: [1.2, 1.0] },
    { id: 'home_mid_ne', pos: [6, 8], halfExtents: [1.4, 1.1] },
    { id: 'home_mid_n', pos: [-4, 14], halfExtents: [1.3, 1.0] },
    { id: 'home_mid_sw', pos: [-8, -5], halfExtents: [1.4, 1.2] },
    { id: 'home_mid_s', pos: [2, -9], halfExtents: [1.1, 0.9] },
    { id: 'home_mid_e', pos: [17, 2], halfExtents: [1.3, 1.1] },
    // lift cage tip crosses the north-east bound corner
    { id: 'lift_cage', pos: [14, 45.5], halfExtents: [2.2, 2.2] },

    // Shelter neighbourhoods (owner 2026-08-27: "more civilian buildings
    // around the hot spots ... but don't ever lay anything on the path").
    // "The path" is the street the shell paints from each breach mouth to the
    // team spawn (environment.ts `path_<tunnel>`, 3.4 wide): every home below
    // keeps its footprint >= 2.6 from those centre lines, which is the same
    // clearance the tightest pre-existing home already had. Homes also keep a
    // 3.2 apron off every shelter and >= 3.0 from each other, so a behemoth
    // (radius 0.9) can always pass between them.
    { id: 'home_saloon_nw', pos: [-17, 16.5], halfExtents: [1.3, 1.1] },
    { id: 'home_saloon_w', pos: [-21.5, 9], halfExtents: [1.3, 1.1] },
    { id: 'home_saloon_n', pos: [-13, 22], halfExtents: [1.6, 1.3] },
    { id: 'home_chapel_ne', pos: [18.5, 17.5], halfExtents: [1.3, 1.1] },
    { id: 'home_chapel_nw', pos: [10, 17.5], halfExtents: [1.3, 1.1] },
    { id: 'home_chapel_n', pos: [14, 23], halfExtents: [1.6, 1.3] },
    { id: 'home_chapel_e', pos: [23, 5], halfExtents: [1.6, 1.3] },
    { id: 'home_farm_e', pos: [10, -15], halfExtents: [1.3, 1.1] },
    { id: 'home_farm_ne', pos: [14, -8], halfExtents: [1.6, 1.3] },
    { id: 'home_farm_se', pos: [6.5, -22.5], halfExtents: [1.3, 1.1] },
    { id: 'home_farm_se2', pos: [12.5, -21], halfExtents: [1.6, 1.3] },
    { id: 'home_farm_s', pos: [2, -27.5], halfExtents: [1.6, 1.3] },
    // Outer homes on the tunnel -> shelter bearings, off the streets.
    { id: 'home_lane_n1', pos: [-8.5, 34], halfExtents: [1.5, 1.25] },
    { id: 'home_lane_n2', pos: [11, 29.5], halfExtents: [1.5, 1.25] },
    { id: 'home_lane_e1', pos: [33, -11], halfExtents: [1.5, 1.25] },
    { id: 'home_lane_w1', pos: [-15, -4], halfExtents: [1.5, 1.25] },
    { id: 'home_lane_w2', pos: [-15, -10], halfExtents: [1.5, 1.25] },
    { id: 'home_lane_w3', pos: [-32.5, 10], halfExtents: [1.5, 1.25] },
    { id: 'home_lane_s1', pos: [-9, -15.5], halfExtents: [1.5, 1.25] },
    { id: 'home_lane_s2', pos: [-11.5, -30], halfExtents: [1.5, 1.25] },
  ],
};
