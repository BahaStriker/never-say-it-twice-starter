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
  'blind-secrets-3': [0, 0, 0],
  // kept: a passphrase joined by dots (left alone: host names and settings look the same);
  // damaged: a test name the made-up project does not have, in a sentence about a token
  // (there the way a word is written does not make it a name)
  'blind-secrets-4': [1, 1, 1],
  // kept: a six-character code in a Turkish sentence, a code in plain groups after an inflected Polish word;
  // left by the scrubber alone as well: a 14-character hex value; damaged: a full 40-character commit id
  'blind-secrets-5': [2, 3, 1],
  // Lowercase passphrases against lowercase names. Scored once it was 0 kept and 9 of 10 ordinary sentences
  // damaged, because the made-up project has no pelican-worker-03, no checkout_redesign_q3... Since a name
  // said with its kind stays ("the queue X", "l'image X"), 2 of 10: a name after "from", and two after "it's"
  // and "is called". The same ten in a project that has those names: see the test below.
  'blind-secrets-6': [0, 0, 2],
  // The same brief once more, by a seventh writer, scored once after names said with their kind were kept.
  // kept: two passphrases made only of everyday tech words (staging-...-canary, nightly-shard-...), which no
  // shape and no list can tell from a host name; damaged: seven names said some other way ("déploie sur X",
  // "cut from X", "X is the flag", "tagged like X"). Before the lowercase rule this set scored 17 kept, 0 damaged;
  // with the rule and before names said with their kind, 2 kept, 10 damaged.
  'blind-secrets-7': [2, 2, 7],
};

for (const name of sets) {
  test(`${name}: what is kept and what is damaged is what is written down`, () => {
    const s = score(name);
    assert.ok(s.secrets >= 19 && s.ordinary >= 10, `${s.secrets} with a secret, ${s.ordinary} ordinary`);
    assert.ok(NOW[name], `${name} has no pinned figures yet:\n${report(s)}`);
    assert.deepStrictEqual([s.kept.length, s.notScrubbed.length, s.damaged.length], NOW[name], report(s));
  });
}

// The cost of the lowercase rule is paid where the project does not know a name. Here the
// ten ordinary sentences of set 6 are scrubbed in a project that has their names where a
// real project would: a branch, an inventory, a config, a test, a Dockerfile, package.json.
// One name is still removed: a release train that was only ever named in chat.
test('blind-secrets-6: in a project that has the names, one of the ten ordinary sentences changes', () => {
  const { makeProject, removeFixture, gitIn } = require('../helpers/fixture');
  const { scrubberFor } = require('../../solution/lib/scrub');
  const project = makeProject({
    'ansible/inventory.ini': '[workers]\npelican-worker-03\nquokka-batch-12\nbrioche-db-01\n',
    'config/queues.yml': 'queues:\n  - invoices_retry_v2\n',
    'config/database.yml': 'stage:\n  database: kundenportal_stage_2\n',
    'scripts/migrate-safe-v3': '#!/bin/sh\necho ok\n',
    'tests/test_refunds.py': 'def test_refund_after_30_days_keeps_tax():\n    assert True\n',
    'config/flags.json': '{ "checkout_redesign_q3": false }\n',
    'docker-compose.yml': 'services:\n  api:\n    image: facturo-api-7-slim\n',
    'config/storage.yml': 'reports:\n  bucket: marea-informes-2025\n',
    'package.json': '{ "name": "shop", "scripts": { "build-es2020": "tsc" }, "dependencies": { "tidewell-icons-v2": "2.1.0" } }\n',
  });
  try {
    gitIn(project, 'branch', 'release-2024-11-heron');
    const here = scrubberFor(project);
    const ordinary = fs.readFileSync(path.join(__dirname, '..', 'phrasing', 'blind-secrets-6.txt'), 'utf8').split('\n').filter((line) => line.startsWith('O\t')).map((line) => line.split('\t')[1]);
    const changed = ordinary.filter((line) => here(line) !== line);
    assert.strictEqual(ordinary.length, 10);
    assert.deepStrictEqual(changed.map((line) => here(line).includes('quokka-batch-12') && !here(line).includes('amber-fennel-9')), [true], changed.map(here).join('\n'));
  } finally { removeFixture(project); }
});
