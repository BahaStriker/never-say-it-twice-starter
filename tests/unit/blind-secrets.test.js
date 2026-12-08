'use strict';
// The blind rounds on secrets (tests/phrasing/blind-secrets-*.txt), played offline through
// the hooks. What each set scored when it was first met is in docs/evidence.md; that is
// the figure that says something. What each scores now is pinned here, so that a change
// in either direction shows up: secrets kept, secrets the scrubber alone would not
// remove, ordinary sentences damaged.
//
// The sets are played in a small made-up project, which does not have the names the
// ordinary sentences mention. So a lowercase name with a number that is not made of
// everyday tech words is removed here (a test name, mostly); in a project that has the
// test, it stays (tests/unit/lowercase-passphrases.test.js).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { score, report } = require('../phrasing/blind-secrets');

const sets = fs.readdirSync(path.join(__dirname, '..', 'phrasing')).filter((name) => /^blind-secrets-\d+\.txt$/.test(name)).map((name) => name.replace(/\.txt$/, '')).sort();

const NOW = {
  'blind-secrets-1': [0, 0, 0],
  'blind-secrets-2': [0, 0, 0],
  // damaged: a test name the made-up project does not have
  'blind-secrets-3': [0, 0, 1],
  // kept: a passphrase joined by dots (left alone: host names and settings look the same); damaged: a test name
  'blind-secrets-4': [1, 1, 1],
  // kept: a six-character code in a Turkish sentence, a code in plain groups after an inflected Polish word;
  // left by the scrubber alone as well: a 14-character hex value; damaged: a full 40-character commit id
  'blind-secrets-5': [2, 3, 1],
};

for (const name of sets) {
  test(`${name}: what is kept and what is damaged is what is written down`, () => {
    const s = score(name);
    assert.ok(s.secrets >= 19 && s.ordinary >= 10, `${s.secrets} with a secret, ${s.ordinary} ordinary`);
    assert.ok(NOW[name], `${name} has no pinned figures yet:\n${report(s)}`);
    assert.deepStrictEqual([s.kept.length, s.notScrubbed.length, s.damaged.length], NOW[name], report(s));
  });
}
