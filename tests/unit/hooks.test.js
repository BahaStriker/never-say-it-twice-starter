'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const { recordedInput, runHook, REPO } = require('../helpers/run-hook');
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

test('SessionStart: answers with [nsit] context and writes nothing into the project', (t) => {
  const project = makeFixture();
  t.after(() => removeFixture(project));
  const before = allFiles(project).sort();

  const result = runHook('SessionStart', recordedInput('session-start', { project }));

  assert.strictEqual(result.code, 0);
  assert.strictEqual(result.json.hookSpecificOutput.hookEventName, 'SessionStart');
  assert.match(result.json.hookSpecificOutput.additionalContext, /^\[nsit\] /);
  assert.deepStrictEqual(allFiles(project).sort(), before);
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
