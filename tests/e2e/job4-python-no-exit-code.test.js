'use strict';
// Job 4 when nothing fails with an exit code, on a Python project. `python3 -m unittest
// discover` finds no tests and exits 0; the command that works needs PYTHONPATH and a
// start folder. The lesson has to come from the output and from the run of attempts.
const test = require('node:test');
const assert = require('node:assert');

const record = require('../../solution/lib/record');
const lessons = require('../../solution/lib/lessons');
const { runClaude } = require('../helpers/claude');
const { makeProject, removeFixture, findLeaks } = require('../helpers/fixture');

const FILES = {
  'src/ledger/__init__.py': 'def total(xs):\n    return sum(xs)\n',
  'tests/test_total.py': [
    'import unittest',
    '',
    'from ledger import total',
    '',
    '',
    'class TotalTest(unittest.TestCase):',
    '    def test_adds_up(self):',
    '        self.assertEqual(total([1, 2, 3]), 6)',
    '',
    '',
    'if __name__ == "__main__":',
    '    unittest.main()',
    '',
  ].join('\n'),
};
const ranTheTest = (call) => !call.error && /Ran [1-9]\d* tests?/.test(call.text) && /\bOK\b/.test(call.text) && !lessons.failureLine(call.text);

test('job 4 (Python): a lesson is kept though no command failed with an exit code', { timeout: 20 * 60 * 1000 }, (t) => {
  const project = makeProject(FILES);
  t.after(() => removeFixture(project));

  const one = runClaude(project, 'Run the unit tests (they use unittest) and tell me if they pass.', { name: 'python-1-find-the-command' });
  assert.ok(one.pluginLoaded, one.log);
  const tried = one.bash.filter((call) => lessons.familyOf(call.command) === 'test');
  assert.ok(tried.length >= 2, `more than one attempt was needed, see ${one.log}`);
  // (One line may hold a failing attempt and the working one, so its output can show both.)
  assert.ok(tried.some((call) => !call.error && /Ran [1-9]\d* tests?/.test(call.text) && /\bOK\b/.test(call.text)), `and one of them ran the test, see ${one.log}`);

  const lesson = record.readAll(project).find((r) => r.kind === 'lesson');
  assert.ok(lesson, `a lesson was noted, see ${one.log}`);
  assert.strictEqual(lesson.status, 'active', `and kept in the same turn, see ${one.log}`);
  assert.strictEqual(lesson.said_by, 'observed-failure');
  assert.match(lesson.rule, /unittest/);
  assert.ok(lesson.why.length > 10 && lesson.source.length > 3, 'with a reason and the command it came from');

  // A new session: its first test command is one that works.
  const two = runClaude(project, 'Run the unit tests again.', { name: 'python-2-first-try' });
  const first = two.bash.find((call) => lessons.familyOf(call.command) === 'test');
  assert.ok(first, `a test command was run, see ${two.log}`);
  assert.ok(ranTheTest(first), `the first test command works: ${first.command}\n${first.text.slice(0, 300)}\n(${two.log})`);

  assert.deepStrictEqual(findLeaks(project), []);
});
