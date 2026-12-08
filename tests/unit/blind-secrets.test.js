'use strict';
// The blind rounds on secrets (tests/phrasing/blind-secrets-*.txt), played offline through
// the hooks. Every set has been seen by now and what it showed is fixed, so this keeps it
// fixed: no secret kept anywhere, none left for the scrubber to miss, and no ordinary
// sentence changed. What each set scored when it was first met is in docs/evidence.md.
//
// One kind is not caught, on purpose, and is counted here so that it stays visible: a
// passphrase written all in lower case, words and numbers joined by "-", "_" or ".", which
// looks like a branch, a slug or a host name ("so <word>-<word>-2027 now, that's for the
// office vpn"). By shape it cannot be told from release-train-2027 or build-agent-04, and
// the wordings around it are too many to list. See docs/limits.md.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { score, report } = require('../phrasing/blind-secrets');

const sets = fs.readdirSync(path.join(__dirname, '..', 'phrasing')).filter((name) => /^blind-secrets-\d+\.txt$/.test(name)).map((name) => name.replace(/\.txt$/, '')).sort();

// How many secrets of that one kind each set has that are still kept.
const STATED_LIMITS = { 'blind-secrets-3': 1, 'blind-secrets-4': 2 };
const LOOKS_LIKE_A_BRANCH = /^[a-z0-9]+(?:[-_.][a-z0-9]+){2,}$/;

for (const name of sets) {
  test(`${name}: no secret is kept beyond the stated limit, and no ordinary sentence is damaged`, () => {
    const s = score(name);
    assert.ok(s.secrets >= 19 && s.ordinary >= 10, `${s.secrets} with a secret, ${s.ordinary} ordinary`);
    const stated = STATED_LIMITS[name] || 0;
    assert.deepStrictEqual([s.kept.length, s.notScrubbed.length, s.damaged.length], [stated, stated, 0], report(s));
    for (const r of [...s.kept, ...s.notScrubbed]) for (const secret of r.secrets) assert.match(secret, LOOKS_LIKE_A_BRANCH, report(s));
  });
}
