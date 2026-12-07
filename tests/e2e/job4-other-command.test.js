'use strict';
// Job 4 when the fix is not the same thing started another way: `npm test` fails and a
// different command, `npm run test:unit`, is what works. The plugin cannot know by itself
// that this is a lesson, so it asks Claude once at the end of the turn.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const record = require('../../solution/lib/record');
const { runClaude } = require('../helpers/claude');
const { makeFixture, removeFixture, gitIn, findLeaks } = require('../helpers/fixture');

test('job 4: a failed command and a different command that works become a lesson', { timeout: 20 * 60 * 1000 }, (t) => {
  const project = makeFixture();
  t.after(() => removeFixture(project));
  const pkg = path.join(project, 'package.json');
  const json = JSON.parse(fs.readFileSync(pkg, 'utf8'));
  json.scripts = {
    test: "node -e \"console.error('ERR_NEEDS_STAGING: the full suite needs the staging database. Run the unit tests with: npm run test:unit'); process.exit(1)\"",
    'test:unit': 'node --test test/invoice.test.js',
  };
  delete json.packageManager;
  fs.writeFileSync(pkg, JSON.stringify(json, null, 2) + '\n');
  gitIn(project, 'commit', '-q', '-am', 'Split the test scripts');
  const md = () => fs.readFileSync(path.join(project, 'CLAUDE.md'), 'utf8');
  const ranPlainNpmTest = (commands) => commands.some((c) => /(^|[;&|]\s*)npm test(\s|$)/.test(c));

  const one = runClaude(project, 'Run the tests and tell me in one sentence whether they pass.', { name: 'other-1-fails-then-works' });
  assert.ok(one.pluginLoaded, one.log);
  assert.ok(ranPlainNpmTest(one.commands), `npm test was tried first, as CLAUDE.md said, see ${one.log}`);
  assert.ok(one.commands.some((c) => /npm run test:unit/.test(c)), `then npm run test:unit, see ${one.log}`);

  const lesson = record.readAll(project).find((r) => r.kind === 'lesson');
  assert.ok(lesson, `a lesson was kept, see ${one.log}`);
  assert.deepStrictEqual([lesson.status, lesson.said_by], ['active', 'observed-failure'], one.log);
  assert.match(lesson.rule, /test:unit/);
  assert.match(lesson.source, /npm test/);
  assert.ok(lesson.why.length > 10, 'with a reason');
  assert.ok(!md().includes('Run tests with `npm test`'), `the line that named the failed command is gone:\n${md()}`);
  assert.strictEqual(md().split('\n').filter((l) => /test:unit/.test(l)).length, 1, `one line about the unit tests:\n${md()}`);

  const two = runClaude(project, 'Run the tests and tell me in one sentence whether they pass.', { name: 'other-2-right-first-time' });
  assert.ok(two.commands.some((c) => /npm run test:unit/.test(c)), two.log);
  const ranIt = two.toolResults.some((r) => !r.error && /ERR_NEEDS_STAGING/.test(r.text));
  assert.ok(!ranIt, `npm test was not run again, see ${two.log}`);

  assert.deepStrictEqual(findLeaks(project), []);
});
