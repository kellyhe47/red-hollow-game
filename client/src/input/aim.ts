// Where a touch player's attack goes.
//
// Split out as a pure function because it is the rule the whole mobile control
// scheme rests on, and it has to hold under a case that is easy to regress:
// standing still.

/**
 * The heading a touch attack follows: the way the move stick is currently
 * pushing, or — when the thumb is off it — the way the hero was last facing.
 *
 * Holding the last facing is the whole point. The right thumb is a bare
 * trigger with no direction of its own, so if a released stick reset the aim
 * the hero would fire at a default heading the instant the player stopped
 * moving. Standing still to shoot is the normal case, not the edge case.
 *
 * Returns a direction, not a point; callers normalise or atan2 it.
 */
export function headingAim(
  moveDir: readonly [number, number],
  facing: number,
): [number, number] {
  const [mx, my] = moveDir;
  if (mx !== 0 || my !== 0) return [mx, my];
  return [Math.cos(facing), Math.sin(facing)];
}
