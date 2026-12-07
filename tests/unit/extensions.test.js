'use strict';
// Extensions beyond the six jobs.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const record = require('../../solution/lib/record');
const { isRecorderCommand } = require('../../solution/lib/allow');
const { recordedInput, runHook, runNsit, newSession } = require('../helpers/run-hook');
const { makeFixture, removeFixture } = require('../helpers/fixture');

function setup(t) {
  const project = makeFixture();
  t.after(() => removeFixture(project));
  const add = (...args) => { const r = runNsit(project, ['record', ...args]); assert.strictEqual(r.code, 0, r.out); };
  add('--rule', 'Do not edit files in src/billing/.', '--why', 'Finance is auditing billing.', '--source', 'hands off billing until the audit is done',
    '--said-by', 'user', '--kind', 'prohibition', '--applies-to', 'src/billing/**');
  add('--rule', 'Validate handler input with zod.', '--why', 'Two incidents came from unvalidated payloads.', '--source', 'validate input in src/api',
    '--said-by', 'user', '--kind', 'convention', '--applies-to', 'src/api/**');
  add('--rule', 'Write commit messages in the imperative.', '--why', 'The changelog is built from them.', '--source', 'imperative commit messages please',
    '--said-by', 'user', '--kind', 'decision');
  return project;
}

test('nsit why <path>: the rules that apply to a file, and where each came from', (t) => {
  const project = setup(t);
  const billing = runNsit(project, ['why', 'src/billing/invoice.js']);
  assert.strictEqual(billing.code, 0, billing.out);
  assert.match(billing.out, /^nsit: 1 rule applies to src\/billing\/invoice\.js, and 1 to the whole project\./);
  assert.ok(billing.out.includes('Do not edit files in src/billing/. Why: Finance is auditing billing. Said by the user on '), billing.out);
  assert.ok(billing.out.includes('"hands off billing until the audit is done"'), 'with the quote');
  assert.ok(billing.out.includes('every change there is stopped'), 'and what it does');
  assert.ok(billing.out.includes('Write commit messages in the imperative.'), 'the project-wide rule is listed too');
  assert.ok(!billing.out.includes('zod'), 'a rule for another folder is not');

  const api = runNsit(project, ['why', path.join(project, 'src/api/users.js')]);
  assert.match(api.out, /^nsit: 1 rule applies to src\/api\/users\.js/);
  assert.ok(api.out.includes('Validate handler input with zod.') && api.out.includes('shown once per session before the first change there'));

  assert.match(runNsit(project, ['why', 'README.md']).out, /^nsit: no rule is specific to README\.md; 1 applies to the whole project\./);
  assert.strictEqual(runNsit(project, ['why']).code, 1);
  assert.strictEqual(runNsit(project, ['why', '../outside.txt']).code, 1);
  // Claude can run it without a permission prompt, like the other nsit commands.
  assert.ok(isRecorderCommand('nsit why src/billing/invoice.js'));
  assert.ok(!isRecorderCommand('nsit why src/billing/invoice.js; cat .env'));
});

test('a rule that has not come up in a long time is pointed out for retirement, and coming up resets the count', (t) => {
  const project = setup(t);
  const env = { NSIT_RETIRE_AFTER: '3' };
  const start = () => runHook('SessionStart', recordedInput('session-start', { project, session: newSession() }), { env }).context;
  const flagged = (context) => context.includes('has not come up in');

  assert.ok(!flagged(start()) && !flagged(start()), 'not after one or two sessions');
  // The api rule comes up in the third session: an edit in its folder.
  const session = newSession();
  runHook('SessionStart', recordedInput('session-start', { project, session }), { env });
  runHook('PreToolUse', recordedInput('pre-edit', { project, session, change: { tool_input: { file_path: path.join(project, 'src/api/users.js') } } }), { env });

  const said = start();
  assert.ok(said.includes('"Do not edit files in src/billing/." has not come up in 4 sessions'), said);
  assert.ok(said.includes('nsit end do-not-edit-files-src-billing --reason'), 'with the way to retire it');
  assert.ok(!said.includes('"Validate handler input with zod." has not come up'), 'the rule that came up is not flagged');
  assert.ok(!said.includes('"Write commit messages in the imperative." has not come up'), 'nor a rule no tool call can show');
  assert.strictEqual(record.read(project, 'do-not-edit-files-src-billing').status, 'active', 'flagged, not retired');
});
