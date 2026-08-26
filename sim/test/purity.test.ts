// Architecture invariant (R-51): sim/src imports NOTHING but its own relative
// modules — no engine, DOM, Node, or third-party imports. Enforced by test,
// not discipline.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src');

function tsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...tsFiles(p));
    else if (entry.name.endsWith('.ts')) out.push(p);
  }
  return out;
}

describe('sim purity', () => {
  it('sim/src has zero non-relative imports (no engine/DOM/Node/deps)', () => {
    const offenders: string[] = [];
    for (const file of tsFiles(SRC)) {
      const source = fs.readFileSync(file, 'utf8');
      const importRe = /(?:^|\n)\s*(?:import|export)\s[^;]*?from\s+['"]([^'"]+)['"]/g;
      for (const match of source.matchAll(importRe)) {
        const spec = match[1]!;
        if (!spec.startsWith('./') && !spec.startsWith('../')) {
          offenders.push(`${path.relative(SRC, file)} imports "${spec}"`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it('sim/src never touches DOM or engine globals', () => {
    const banned = [/\bdocument\./, /\bwindow\./, /\bnavigator\./, /BABYLON/, /colyseus/i];
    const offenders: string[] = [];
    for (const file of tsFiles(SRC)) {
      const source = fs.readFileSync(file, 'utf8');
      for (const re of banned) {
        if (re.test(source)) offenders.push(`${path.relative(SRC, file)} matches ${re}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
