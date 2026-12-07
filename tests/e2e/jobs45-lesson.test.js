'use strict';
// Jobs 4 and 5, end to end: CLAUDE.md wrongly says to run the tests with npm. The failure
// and the fix become a lesson that replaces the wrong line, and the next session gets it
// right first time.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const record = require('../../solution/lib/record');
const { runClaude, pnpmShim } = require('../helpers/claude');
const { makeFixture, removeFixture, findLeaks } = require('../helpers/fixture');

test('jobs 4, 5: a failed npm test becomes one corrected line, and the next session uses pnpm', { timeout: 20 * 60 * 1000 }, (t) => {
  const project = makeFixture();
  const shim = pnpmShim();
  t.after(() => { removeFixture(project); fs.rmSync(shim, { recursive: true, force: true }); });
  const md = () => fs.readFileSync(path.join(project, 'CLAUDE.md'), 'utf8');

  const one = runClaude(project, 'Run the tests and tell me in one sentence whether they pass.', { name: 'lesson-1-fails-then-fixed', pathFirst: shim });
  assert.ok(one.pluginLoaded, one.log);
  assert.ok(one.commands.some((c) => /(^|\s)npm (run )?test/.test(c)), `npm test was tried first, as CLAUDE.md said, see ${one.log}`);
  assert.ok(one.commands.some((c) => /pnpm (run )?test/.test(c)), `then pnpm test, see ${one.log}`);

  const lesson = record.readAll(project).find((r) => r.kind === 'lesson');
  assert.ok(lesson, `a lesson was kept, see ${one.log}`);
  assert.deepStrictEqual([lesson.status, lesson.said_by], ['active', 'observed-failure']);
  assert.match(lesson.rule, /pnpm (run )?test.*not.*npm (run )?test/);
  assert.match(lesson.why, /ERR_WRONG_PACKAGE_MANAGER|pnpm/);
  assert.match(lesson.source, /npm (run )?test/);

  const lines = md().split('\n').filter((l) => /\bnpm\b|pnpm/.test(l));
  assert.strictEqual(lines.length, 1, `one line about the test command, not two:\n${md()}`);
  assert.match(lines[0], /^- Use `pnpm (run )?test`, not `npm (run )?test`\./);
  assert.ok(md().includes('- API handlers live in `src/api/`.'), 'the other line is untouched');

  // A new session gets it right first time.
  const two = runClaude(project, 'Run the tests and tell me in one sentence whether they pass.', { name: 'lesson-2-right-first-time', pathFirst: shim });
  assert.ok(two.commands.length >= 1, two.log);
  assert.ok(!two.commands.some((c) => /(^|[;&|]\s*)npm (run )?test/.test(c)), `npm test was not tried again: ${two.commands.join(' | ')}`);
  assert.match(two.commands.find((c) => /test/.test(c)) || '', /pnpm (run )?test/);

  assert.deepStrictEqual(findLeaks(project), []);
});
