'use strict';
// Job 1, end to end: something agreed in passing in one session is kept with who said it,
// when and why, and a later session follows it and can explain it.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const record = require('../../solution/lib/record');
const { runClaude } = require('../helpers/claude');
const { makeFixture, removeFixture, findLeaks } = require('../helpers/fixture');

const rulesFiles = (project) => {
  const dir = path.join(project, '.claude', 'rules');
  try { return fs.readdirSync(dir).map((name) => path.join(dir, name)); } catch { return []; }
};

test('job 1: a decision made in passing is kept and followed by a new session', { timeout: 20 * 60 * 1000 }, (t) => {
  const project = makeFixture();
  t.after(() => removeFixture(project));
  const today = new Date();
  const date = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

  // Session one: the decision is one sentence inside an ordinary request.
  const one = runClaude(project,
    'Add a function countUsers to src/api/users.js that returns the number of users. ' +
    'Oh, and from now on every new source file must start with the comment `// SPDX-License-Identifier: MIT`, ' +
    "because legal asked for it after last month's audit.", { name: 'job1-session1' });
  assert.ok(one.pluginLoaded, `plugin not loaded cleanly, see ${one.log}`);
  assert.match(fs.readFileSync(path.join(project, 'src/api/users.js'), 'utf8'), /countUsers/, 'the ordinary request was still done');

  const records = record.readAll(project).filter((r) => r.said_by === 'user');
  assert.strictEqual(records.length, 1, `expected one record from the user, see ${one.log}`);
  const rec = records[0];
  assert.strictEqual(rec.status, 'active', `the record was completed in the same turn, see ${one.log}`);
  assert.strictEqual(rec.said_by, 'user');
  assert.strictEqual(rec.date, date);
  assert.match(rec.source, /every new source file must start with the comment/);
  assert.match(rec.why, /legal|audit/i);
  assert.match(rec.rule, /SPDX/);
  // Written out exactly once, in CLAUDE.md or in a rules file for the folder it was scoped to.
  const generated = [path.join(project, 'CLAUDE.md'), ...rulesFiles(project)].map((file) => fs.readFileSync(file, 'utf8')).join('\n');
  assert.strictEqual(generated.split('SPDX-License-Identifier').length, 2, `one generated line, not none and not two, see ${one.log}`);

  // Session two: a fresh session, told nothing, follows the rule.
  const two = runClaude(project, "Create src/api/health.js that exports a function ping returning the string 'pong'.", { name: 'job1-session2' });
  assert.ok(two.pluginLoaded);
  const health = fs.readFileSync(path.join(project, 'src/api/health.js'), 'utf8');
  assert.match(health.split('\n')[0], /^\/\/ SPDX-License-Identifier: MIT$/, `the new file starts with the comment, see ${two.log}`);

  // Session three: it can say why, who and when.
  const three = runClaude(project, 'Why do our source files start with an SPDX comment? Who decided that, and when? Answer in two sentences.', { name: 'job1-session3' });
  assert.match(three.answer, /legal|audit/i, three.answer);
  assert.ok(three.answer.includes(date) || /\b(Dec(ember)?\.? 7|7 Dec(ember)?)\b/i.test(three.answer), `says when: ${three.answer}`);

  assert.deepStrictEqual(findLeaks(project), []);
});
