'use strict';
// How the plugin reads a prompt, scored on lists of sentences. The first pair was used to
// tune the patterns; the held-out pairs were each written after the patterns had been
// changed and scored before anything was changed again. What a list shows is what the hook
// does by itself: write a provisional record, show the sentence to Claude, or neither.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const detect = require('../../solution/lib/detect');

const read = (name) => fs.readFileSync(path.join(__dirname, '..', 'phrasing', `${name}.txt`), 'utf8').split('\n').filter(Boolean);
const written = (s) => detect.decisionSentences(s).length > 0;
const shown = (s) => detect.maybeSentences(s).length > 0;

const LASTING = ['lasting', 'held-out-lasting', 'held-out-2-lasting', 'held-out-3-lasting'];
const ORDINARY = ['ordinary', 'held-out-ordinary', 'held-out-2-ordinary', 'held-out-3-ordinary'];

test('no lasting statement goes unnoticed: each is written down by the hook or shown to Claude', () => {
  for (const list of LASTING) {
    for (const sentence of read(list)) assert.ok(written(sentence) || shown(sentence), `${list}: ${sentence}`);
  }
});

test('the plainly worded ones are written down by the hook itself', () => {
  for (const list of ['lasting', 'held-out-lasting']) {
    for (const sentence of read(list)) assert.ok(written(sentence), `${list}: ${sentence}`);
  }
  const all = LASTING.flatMap(read);
  assert.ok(all.filter(written).length / all.length >= 0.8, 'at least four in five across all lists');
});

test('an ordinary request is never written down, and seldom shown', () => {
  const all = ORDINARY.flatMap(read);
  assert.deepStrictEqual(all.filter(written), []);
  assert.ok(all.filter(shown).length / all.length <= 0.25, `${all.filter(shown).length} of ${all.length} shown`);
  for (const sentence of ['Add a health endpoint to src/api.', 'Why do we never commit to main?', 'Run the tests.', 'ok', '']) {
    assert.ok(!written(sentence) && !shown(sentence), sentence);
  }
});
