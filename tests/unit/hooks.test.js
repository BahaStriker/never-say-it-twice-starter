'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const { recordedInput, runHook, newSession, removeSession, REPO } = require('../helpers/run-hook');
const { makeFixture, removeFixture, allFiles } = require('../helpers/fixture');

const EVENTS = ['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'PostToolUseFailure', 'Stop'];

test('hooks.json: every event runs run.js, guarded so a missing node never breaks a session', () => {
  const config = JSON.parse(fs.readFileSync(path.join(REPO, 'solution', 'hooks', 'hooks.json'), 'utf8'));
  assert.deepStrictEqual(Object.keys(config.hooks), EVENTS, 'top-level "hooks" key with the six events');
  for (const event of EVENTS) {
    const { command } = config.hooks[event][0].hooks[0];
    assert.strictEqual(command,
      `command -v node >/dev/null 2>&1 && node "\${CLAUDE_PLUGIN_ROOT}/hooks/run.js" ${event} || true`);
  }
});

test('SessionStart: answers with [precedent] context, takes the project\'s own lines into the record and leaves its files alone', (t) => {
  const project = makeFixture();
  const session = newSession();
  t.after(() => { removeFixture(project); removeSession(session); });
  const before = allFiles(project).sort();
  const own = fs.readFileSync(path.join(project, 'CLAUDE.md'), 'utf8');

  const result = runHook('SessionStart', recordedInput('session-start', { project, session }));

  assert.strictEqual(result.code, 0);
  assert.strictEqual(result.json.hookSpecificOutput.hookEventName, 'SessionStart');
  assert.match(result.context, /^\[precedent\] Project memory is on\./);
  assert.ok(result.context.includes('2 instruction lines from the project\'s own instruction files are now tracked'));
  assert.strictEqual(fs.readFileSync(path.join(project, 'CLAUDE.md'), 'utf8'), own, 'CLAUDE.md is byte for byte as it was');
  const added = allFiles(project).sort().filter((f) => !before.includes(f)).map((f) => path.relative(project, f));
  // One file per line taken in, the one-page index of the record, and this checkout's
  // counters with the .gitignore that keeps them out of git.
  assert.deepStrictEqual(added, ['.claude/memory/.gitignore', '.claude/memory/.usage.json', '.claude/memory/INDEX.md',
    '.claude/memory/api-handlers-live-src-api.md', '.claude/memory/run-tests-npm-test.md']);
});

test('bad input never breaks a session: exit 0 and no output', () => {
  for (const event of EVENTS) {
    for (const stdin of ['', 'not json', '{"cwd":', 'null']) {
      const result = runHook(event, stdin);
      assert.strictEqual(result.code, 0, `${event} with ${JSON.stringify(stdin)}`);
      assert.strictEqual(result.stdout, '', `${event} with ${JSON.stringify(stdin)}`);
    }
  }
  const unknown = runHook('NoSuchEvent', '{}');
  assert.strictEqual(unknown.code, 0);
  assert.strictEqual(unknown.stdout, '');
});
