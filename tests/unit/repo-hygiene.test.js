'use strict';
// The made-up secrets the tests plant must not sit in any committed file as they are:
// secret scanners cannot know they are made up. They are put together at run time.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const secrets = require('../helpers/fake-secrets');
const REPO = path.join(__dirname, '..', '..');

// The files git knows about, or null when these tests run from a copy that is not a git
// checkout of this repo (an unpacked archive, say).
function filesGitKnows() {
  try {
    const top = execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd: REPO, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    if (fs.realpathSync(top) !== fs.realpathSync(REPO)) return null;
    return execFileSync('git', ['ls-files', '-co', '--exclude-standard'], { cwd: REPO, encoding: 'utf8' }).split('\n').filter(Boolean);
  } catch { return null; }
}

test('no committed file holds a planted secret literally', (t) => {
  const files = filesGitKnows();
  if (!files) {
    t.skip('this copy is not a git checkout, so there are no committed files to look at; run the tests from a clone to check this');
    return;
  }
  const values = Object.entries(secrets).map(([name, value]) => [name, typeof value === 'function' ? value.call(secrets) : value]);
  const found = [];
  for (const file of files) {
    let text;
    try { text = fs.readFileSync(path.join(REPO, file), 'utf8'); } catch { continue; }
    for (const [name, value] of values) if (text.includes(value)) found.push(`${file}: ${name}`);
  }
  assert.deepStrictEqual(found, []);
});

test('every planted secret is still one the scrubber has to catch', () => {
  for (const [name, value] of Object.entries(secrets)) {
    const text = typeof value === 'function' ? value.call(secrets) : value;
    assert.ok(typeof text === 'string' && text.length >= 4, name);
  }
  assert.ok(/[A-Za-z]/.test(secrets.envSecret) && secrets.envSecret.length > 8);
});
