// The sim owns the RULE (a blocking barricade becomes the target; Burrowers
// tunnel past); the SHELL owns the geometry (navmesh). This seam injects the
// geometry answer. Fixture tests back it with the fixture's `blockers` list;
// production backs it with recast-navigation-js queries.

import type { Vec2 } from './types.js';

export interface IPathOracle {
  /**
   * Id of the barricade blocking the path from `from` to the entity `toId`
   * (positions supplied for geometry-based implementations), or null.
   */
  blockingBarricade(fromId: string, from: Vec2, toId: string, to: Vec2): string | null;
  /** Unit-ish direction the mover should head to reach `to` (navmesh steering). */
  direction(from: Vec2, to: Vec2): Vec2;
}

/** Straight-line oracle: nothing blocks, direct headings. Solo/test default. */
export class StraightLineOracle implements IPathOracle {
  blockingBarricade(_fromId: string, _from: Vec2, _toId: string, _to: Vec2): string | null {
    return null;
  }
  direction(from: Vec2, to: Vec2): Vec2 {
    const dx = to[0] - from[0];
    const dy = to[1] - from[1];
    const len = Math.hypot(dx, dy);
    if (len === 0) return [0, 0];
    return [dx / len, dy / len];
  }
}

/** Fixture-backed oracle built from explicit `blocks_path_between` pairs. */
export class DeclaredBlockersOracle extends StraightLineOracle {
  constructor(private readonly blocks: { barricadeId: string; between: [string, string] }[]) {
    super();
  }
  override blockingBarricade(fromId: string, _from: Vec2, toId: string, _to: Vec2): string | null {
    for (const b of this.blocks) {
      if (b.between[0] === fromId && b.between[1] === toId) return b.barricadeId;
    }
    return null;
  }
}
