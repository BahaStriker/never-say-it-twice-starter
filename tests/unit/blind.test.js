'use strict';
// The two blind rounds (tests/phrasing/blind-*.txt), played offline through the hooks.
// Both sets have been seen by now and what they showed is fixed, so this keeps it fixed:
// no rule missed, no one-off written down, no secret kept or left for the scrubber to
// miss, and everything that is written down has a why and a scope. What the rounds scored
// before anything was fixed is in docs/evidence.md.
const test = require('node:test');
const assert = require('node:assert');
const { score, report } = require('../phrasing/blind');

for (const [name, folderScoped] of [['blind-1', 5], ['blind-2', 4]]) {
  test(`${name}: 20 rules written down, 15 one-offs left alone, 5 secrets kept out`, () => {
    const s = score(name);
    assert.strictEqual(s.results.length, 40);
    assert.deepStrictEqual([s.rules, s.rulesWritten, s.rulesMissed.length], [20, 20, 0], report(s));
    assert.strictEqual(s.endsKept, 5, report(s));
    assert.strictEqual(s.folderScoped, folderScoped, report(s));
    assert.deepStrictEqual([s.oneOffs, s.oneOffsWritten.length], [15, 0], report(s));
    assert.deepStrictEqual([s.secrets, s.secretsLeaked.length, s.secretsNotScrubbed.length], [5, 0, 0], report(s));
    assert.strictEqual(s.keptWithWhyAndScope, s.kept, report(s));
  });
}
