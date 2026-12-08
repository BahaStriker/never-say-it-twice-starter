'use strict';
// A long session is compacted: Claude Code summarises the conversation and fires
// SessionStart again with source "compact", in the same session. What Claude was told
// about the rules is gone with the old context, so it must be told again; what was only
// half done in the turn that is still running must be left as it is.
//
// (tests/hook-inputs/session-start-compact.json was recorded from a real session after
// /compact; only ids and paths were replaced.)
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const record = require('../../solution/lib/record');
const { recordedInput, runHook, runPrecedent, newSession } = require('../helpers/run-hook');
const { makeFixture, removeFixture } = require('../helpers/fixture');

const denied = (result) => (result.json && result.json.hookSpecificOutput.permissionDecision === 'deny'
  ? result.json.hookSpecificOutput.permissionDecisionReason : null);

function setup(t) {
  const project = makeFixture();
  t.after(() => removeFixture(project));
  const ok = (...args) => { const out = runPrecedent(project, args); assert.strictEqual(out.code, 0, out.out); };
  ok('record', '--id', 'cents', '--kind', 'decision', '--rule', 'Money is stored as integer cents.', '--why', 'Floats caused rounding bugs.', '--source', 'money is integer cents', '--said-by', 'user');
  ok('record', '--id', 'api-style', '--kind', 'convention', '--rule', 'Handlers in src/api return plain objects.', '--why', 'The router serialises them.',
    '--source', 'handlers return plain objects', '--said-by', 'user', '--applies-to', 'src/api/**');
  const session = newSession();
  const input = (name, change) => recordedInput(name, { project, session, change });
  const hook = (event, name, change) => runHook(event, input(name, change));
  const editApi = () => hook('PreToolUse', 'pre-edit', { tool_input: { file_path: path.join(project, 'src/api/users.js') } });
  return { project, session, hook, editApi };
}

test('after a compaction the rules come back, and a folder rule is shown again before the next edit there', (t) => {
  const { project, hook, editApi } = setup(t);
  hook('SessionStart', 'session-start');
  assert.ok(denied(editApi()).includes('Handlers in src/api return plain objects.'), 'shown before the first edit');
  assert.strictEqual(editApi().stdout, '', 'and not again while Claude still knows it');

  const compacted = hook('SessionStart', 'session-start-compact');
  // The rules for the whole project are in the summary again.
  assert.ok(compacted.context.includes('- Money is stored as integer cents. Why: Floats caused rounding bugs.'), compacted.context);
  assert.ok(compacted.context.includes('1 more rule applies only to certain folders or tasks'), compacted.context);
  assert.strictEqual(compacted.json.systemMessage, undefined, 'nothing is news to the person');
  // What Claude was shown before is gone with the old context: the folder rule is shown again.
  assert.ok(denied(editApi()).includes('Handlers in src/api return plain objects.'), 'shown again before the next edit there');
  assert.strictEqual(editApi().stdout, '');
  assert.strictEqual(record.read(project, 'api-style').status, 'active');
});

test('a compaction in the middle of a turn leaves what is half done as it is', (t) => {
  const { project, hook } = setup(t);
  hook('SessionStart', 'session-start');
  // In this turn: a rule said in passing (written down, not yet completed), and a failed command.
  hook('UserPromptSubmit', 'user-prompt-submit', { prompt: 'Add a health endpoint. From now on never log request bodies, they hold personal data.' });
  hook('PostToolUseFailure', 'post-bash-failure', { tool_input: { command: 'npm test' }, error: 'Exit code 1\nERR_WRONG_PACKAGE_MANAGER: this project uses pnpm' });
  const pending = record.readAll(project).find((r) => r.status === 'pending');
  assert.ok(pending, 'the provisional record is there');
  const before = fs.readFileSync(path.join(project, '.claude', 'memory', `${pending.id}.md`), 'utf8');
  const counters = fs.readFileSync(path.join(project, '.claude', 'memory', '.usage.json'), 'utf8');

  hook('SessionStart', 'session-start-compact');
  // The provisional record is neither promoted nor marked unconfirmed, and nothing was counted as a new session.
  assert.strictEqual(fs.readFileSync(path.join(project, '.claude', 'memory', `${pending.id}.md`), 'utf8'), before);
  assert.strictEqual(fs.readFileSync(path.join(project, '.claude', 'memory', '.usage.json'), 'utf8'), counters);
  // The turn goes on: the fix for the failed command still makes a lesson...
  const fixed = hook('PostToolUse', 'post-bash', { tool_input: { command: 'pnpm test' }, tool_response: { stdout: '3 passing' } });
  assert.match(fixed.context, /^\[precedent\] Lesson kept/);
  // ...and at the end of the turn Claude is still asked to complete the record.
  const asked = hook('Stop', 'stop');
  assert.strictEqual(asked.json.decision, 'block');
  assert.ok(asked.json.reason.includes(pending.id), asked.json.reason);
});
