import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { matchesPattern, normalisePattern, patternsOverlap } from '../src/patterns.ts';

describe('normalisePattern', () => {
  it('strips a leading ./, a trailing slash and repeated slashes', () => {
    assert.equal(normalisePattern(' ./src//components/ '), 'src/components');
  });

  it('rejects empty, absolute and parent paths', () => {
    assert.throws(() => normalisePattern(''), /empty/);
    assert.throws(() => normalisePattern('/src'), /relative/);
    assert.throws(() => normalisePattern('src/../secrets'), /\.\./);
  });
});

describe('matchesPattern', () => {
  it('treats a literal pattern as the path and everything beneath it', () => {
    assert.ok(matchesPattern('src/components', 'src/components'));
    assert.ok(matchesPattern('src/components/Table/index.tsx', 'src/components'));
    assert.ok(!matchesPattern('src/componentsX/index.tsx', 'src/components'));
  });

  it('matches * within one segment and ** across segments', () => {
    assert.ok(matchesPattern('src/a.ts', 'src/*.ts'));
    assert.ok(!matchesPattern('src/lib/a.ts', 'src/*.ts'));
    assert.ok(matchesPattern('src/lib/deep/a.ts', 'src/**/*.ts'));
    assert.ok(matchesPattern('src/a.ts', 'src/**/*.ts'));
    assert.ok(matchesPattern('src/components/x/y.css', 'src/components/**'));
    assert.ok(matchesPattern('src/a.ts', 'src/?.ts'));
    assert.ok(!matchesPattern('src/ab.ts', 'src/?.ts'));
  });

  it('escapes regex characters in literal parts', () => {
    assert.ok(matchesPattern('src/a.b.ts', 'src/*.b.ts'));
    assert.ok(!matchesPattern('src/aXb.ts', 'src/a.b.ts'));
  });
});

describe('patternsOverlap', () => {
  const cases: [string, string, boolean][] = [
    ['src/components', 'src/components/Table', true],
    ['src/components', 'src/componentsX', false],
    ['src/components', 'src/components/Table/**', true],
    ['src/components/Table/index.tsx', 'src/components/**', true],
    ['src/a.ts', 'src/*.css', false],
    ['src/a.css', 'src/*.css', true],
    ['src/components/Table', 'src/components/*/index.ts', true],
    ['src/comp', 'src/components/**', false],
    ['src/lib/a.ts', 'src/*.ts', false],
    ['anything/at/all.ts', '**/*.css', true],
    ['src/**', 'src/components/**', true],
    ['src/*.ts', 'test/*.ts', false],
  ];

  for (const [a, b, expected] of cases) {
    it(`${a} and ${b}: ${expected ? 'overlap' : 'no overlap'}`, () => {
      assert.equal(patternsOverlap(a, b), expected);
      assert.equal(patternsOverlap(b, a), expected);
    });
  }
});
