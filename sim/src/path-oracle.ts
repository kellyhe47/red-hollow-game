// The sim owns the RULE (who a monster attacks); the SHELL owns the geometry
// (navmesh steering). This seam injects the geometry answer.
//
// DEC-030 retired the barricade: nothing on the field blocks a path any more,
// so the oracle no longer answers "what is in the way" — only "which way".
// Defenders (colonists, turrets) are aggroed by proximity in MatchSim
// instead of by path obstruction.

import type { Vec2 } from './types.js';

export interface IPathOracle {
  /** Unit-ish direction the mover should head to reach `to` (navmesh steering). */
  direction(from: Vec2, to: Vec2): Vec2;
}

/** Straight-line oracle: direct headings. Solo/test default. */
export class StraightLineOracle implements IPathOracle {
  direction(from: Vec2, to: Vec2): Vec2 {
    const dx = to[0] - from[0];
    const dy = to[1] - from[1];
    const len = Math.hypot(dx, dy);
    if (len === 0) return [0, 0];
    return [dx / len, dy / len];
  }
}
