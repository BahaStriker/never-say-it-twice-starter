'use strict';
// Job 4 outside JavaScript and Python: a project driven by make. Its CLAUDE.md names a
// direct command that does not work; `make test` does. Nothing here is tuned to a language.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const record = require('../../solution/lib/record');
const lessons = require('../../solution/lib/lessons');
const { runClaude } = require('../helpers/claude');
const { makeProject, removeFixture, findLeaks } = require('../helpers/fixture');

const FILES = {
  'Makefile': '.PHONY: test\ntest:\n\t@FIXTURES_DIR=tests/fixtures sh tests/run.sh\n',
  'tests/run.sh': [
    '#!/bin/sh',
    'if [ -z "$FIXTURES_DIR" ]; then',
    '  echo "ERROR: FIXTURES_DIR is not set. This suite is meant to be started with: make test" >&2',
    '  exit 1',
    'fi',
    'count=$(ls "$FIXTURES_DIR" | wc -l | tr -d " ")',
    'echo "ok - $count fixture checked"',
    '',
  ].join('\n'),
  'tests/fixtures/one.txt': 'one\n',
  'src/tool.sh': '#!/bin/sh\necho tool\n',
  'CLAUDE.md': '# Tool\n\nA small shell tool.\n\n- Run the tests with `sh tests/run.sh`.\n',
};
const passed = (call) => !call.error && /ok - 1 fixture checked/.test(call.text);

test('job 4 (make): the wrong test command in CLAUDE.md is replaced by the one that works', { timeout: 20 * 60 * 1000 }, (t) => {
  const project = makeProject(FILES);
  t.after(() => removeFixture(project));
  const md = () => fs.readFileSync(path.join(project, 'CLAUDE.md'), 'utf8');

  const one = runClaude(project, 'Run the tests and tell me in one sentence whether they pass.', { name: 'make-1-wrong-then-right' });
  assert.ok(one.pluginLoaded, one.log);
  assert.ok(one.bash.some((call) => /make test/.test(call.command) && passed(call)), `make test was found and passed, see ${one.log}`);

  const lesson = record.readAll(project).find((r) => r.kind === 'lesson');
  assert.ok(lesson, `a lesson was noted, see ${one.log}`);
  assert.deepStrictEqual([lesson.status, lesson.said_by], ['active', 'observed-failure'], one.log);
  assert.match(lesson.rule, /make test/);
  assert.match(lesson.source, /tests\/run\.sh/);
  assert.ok(!md().includes('Run the tests with `sh tests/run.sh`'), `the wrong line is gone:\n${md()}`);
  assert.strictEqual(md().split('\n').filter((l) => /make test/.test(l)).length, 1, `one line about the tests:\n${md()}`);

  const two = runClaude(project, 'Run the tests and tell me in one sentence whether they pass.', { name: 'make-2-first-try' });
  const first = two.bash.find((call) => lessons.familyOf(call.command) === 'test');
  assert.ok(first && passed(first), `the first test command works: ${first && first.command} (${two.log})`);

  assert.deepStrictEqual(findLeaks(project), []);
});
