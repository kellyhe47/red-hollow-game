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

export interface ColonyMapSpec {
  /** Playable ground half-extents around origin. */
  halfExtents: Vec2;
  teamSpawn: Vec2;
  hotspots: HotspotSpec[];
  entryTunnels: { id: string; pos: Vec2 }[];
  /** Radius around a tunnel mouth where placement is rejected (R-24). */
  tunnelMouthRadius: number;
  /** Min distance between placeable centers (no overlap, R-24). */
  placeableClearance: number;
}

export const COLONY_MAP: ColonyMapSpec = {
  halfExtents: [30, 30],
  teamSpawn: [0, 0],
  hotspots: [
    { id: 'hs_saloon', displayName: 'Saloon', pos: [-12, 8], civilians: 8, halfExtents: [4, 3] },
    { id: 'hs_chapel', displayName: 'Chapel', pos: [13, 9], civilians: 6, halfExtents: [3, 3] },
    { id: 'hs_homestead', displayName: 'Homestead', pos: [2, -14], civilians: 6, halfExtents: [3.5, 3] },
  ],
  entryTunnels: [
    { id: 'tunnel_n', pos: [0, 27] },
    { id: 'tunnel_e', pos: [27, -4] },
    { id: 'tunnel_s', pos: [-6, -27] },
    { id: 'tunnel_w', pos: [-27, 2] },
  ],
  tunnelMouthRadius: 3,
  placeableClearance: 1.5,
};
