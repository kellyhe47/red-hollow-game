// test-golden: every fixture in eval/golden/ is one Vitest case (T-01).
// The fixtures are the acceptance contract (PRD §0); expectations are law.

import { describe, expect, it } from 'vitest';
import { buildFixture, canonicalize, loadFixtures } from './harness.js';

const fixtures = loadFixtures();

describe('golden fixtures', () => {
  it('discovers all 31 fixtures', () => {
    expect(fixtures).toHaveLength(31);
  });

  for (const fixture of fixtures) {
    it(`${fixture.id} ${fixture.name}`, () => {
      const { dispatch } = buildFixture(fixture);
      const outcome = dispatch();
      const actual = canonicalize({
        result: outcome.result,
        state_changes: outcome.stateChanges,
        emitted_events: outcome.events,
        external_calls: outcome.externalCalls,
      });
      const expected = canonicalize({
        result: fixture.expect.exact.result,
        state_changes: fixture.expect.exact.state_changes,
        emitted_events: fixture.expect.exact.emitted_events,
        external_calls: fixture.expect.exact.external_calls,
      });
      expect(actual).toEqual(expected);
    });
  }
});
