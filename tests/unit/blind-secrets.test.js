'use strict';
// The blind rounds on secrets (tests/phrasing/blind-secrets-*.txt), played offline through
// the hooks. Both sets have been seen by now and what they showed is fixed, so this keeps
// it fixed: no secret kept anywhere, none left for the scrubber to miss, and no ordinary
// sentence changed. What each set scored when it was first met is in docs/evidence.md.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { score, report } = require('../phrasing/blind-secrets');

const sets = fs.readdirSync(path.join(__dirname, '..', 'phrasing')).filter((name) => /^blind-secrets-\d+\.txt$/.test(name)).map((name) => name.replace(/\.txt$/, '')).sort();

for (const name of sets) {
  test(`${name}: no secret is kept, and no ordinary sentence is damaged`, () => {
    const s = score(name);
    assert.ok(s.secrets >= 19 && s.ordinary >= 10, `${s.secrets} with a secret, ${s.ordinary} ordinary`);
    assert.deepStrictEqual([s.kept.length, s.notScrubbed.length, s.damaged.length], [0, 0, 0], report(s));
  });
}
