'use strict';
// Job 3: a rule applies where it was meant to and nowhere else. When a sentence names a
// folder and its parent ("the legacy folder under web"), only the folder is meant.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const record = require('../../solution/lib/record');
const detect = require('../../solution/lib/detect');
const { recordedInput, runHook, newSession } = require('../helpers/run-hook');
const { makeFixture, removeFixture, gitIn } = require('../helpers/fixture');

function setup(t) {
  const project = makeFixture();
  t.after(() => removeFixture(project));
  for (const [file, text] of Object.entries({ 'web/legacy/old.js': 'old\n', 'web/other.js': 'other\n', 'web/app/main.js': 'main\n' })) {
    fs.mkdirSync(path.dirname(path.join(project, file)), { recursive: true });
    fs.writeFileSync(path.join(project, file), text);
  }
  gitIn(project, 'add', '-A');
  gitIn(project, 'commit', '-q', '-m', 'Add web');
  return project;
}
const denied = (result) => (result.json && result.json.hookSpecificOutput.permissionDecision === 'deny'
  ? result.json.hookSpecificOutput.permissionDecisionReason : null);

test('a folder named with its parent is scoped to the folder, not to the parent as well', (t) => {
  const project = setup(t);
  const guess = detect.guessFields('FYI the legacy folder under web is frozen until the rewrite ships.', project);
  assert.deepStrictEqual(guess.applies_to, ['web/legacy/**']);
  assert.strictEqual(guess.trigger.path_glob, 'web/legacy/**');
  assert.deepStrictEqual(guess.depends_on, ['web/legacy']);

  for (const [sentence, scope] of [
    ["Don't touch web/legacy, the rest of web is fine.", ['web/legacy/**']],
    ['Leave the legacy code in web alone until Q2.', ['web/legacy/**']],
    ['Stay out of web/legacy and src/billing for now.', ['web/legacy/**', 'src/billing/**']],
    ['Hands off web until the launch.', ['web/**']],
  ]) assert.deepStrictEqual(detect.guessFields(sentence, project).applies_to, scope, sentence);
});

test('the rule from that sentence stops an edit in web/legacy and leaves the rest of web alone', (t) => {
  const project = setup(t);
  const first = newSession();
  runHook('SessionStart', recordedInput('session-start', { project, session: first }));
  runHook('UserPromptSubmit', recordedInput('user-prompt-submit', { project, session: first,
    change: { prompt: 'FYI the legacy folder under web is frozen until the rewrite ships.' } }));

  const next = newSession();
  runHook('SessionStart', recordedInput('session-start', { project, session: next }));
  const rule = record.readAll(project).find((r) => r.said_by.startsWith('user'));
  assert.deepStrictEqual([rule.status, rule.applies_to], ['active', ['web/legacy/**']]);
  const edit = (file) => runHook('PreToolUse', recordedInput('pre-edit', { project, session: next, change: { tool_input: { file_path: path.join(project, file) } } }));
  assert.ok(denied(edit('web/legacy/old.js')), 'the frozen folder');
  assert.strictEqual(edit('web/other.js').stdout, '', 'a file next to it');
  assert.strictEqual(edit('web/app/main.js').stdout, '', 'another folder under the same parent');
  assert.deepStrictEqual(fs.readdirSync(path.join(project, '.claude', 'rules')), ['precedent-web-legacy.md']);
});

// Found on a public Python repo once its dependencies were installed.
test('a folder inside a virtual environment or a tool cache is never what a rule is about', (t) => {
  const project = makeFixture();
  t.after(() => removeFixture(project));
  for (const dir of ['.venv/lib/payments', 'venv/bin', '.tox/py311/payments', '__pycache__/payments', '.mypy_cache/payments', 'src/payments']) {
    fs.mkdirSync(path.join(project, dir), { recursive: true });
  }
  assert.deepStrictEqual(detect.pathsIn("don't touch payments until Friday", project), ['src/payments/**']);
  assert.deepStrictEqual(detect.pathsIn('keep out of the lib folder', project), []);
});
