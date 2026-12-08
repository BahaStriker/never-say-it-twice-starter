'use strict';
// Who said it, and when. "user" alone is vague: when git knows a name, the record carries
// it. And the time is kept, not only the day. Both show in the generated line.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const record = require('../../solution/lib/record');
const { recordedInput, runHook, runPrecedent, newSession } = require('../helpers/run-hook');
const { makeFixture, removeFixture, gitIn } = require('../helpers/fixture');

const WHEN = { PRECEDENT_NOW: '2026-12-07T21:40:12Z' };
const JANE = 'user (Jane Doe, per git config)';

function setup(t, { name = 'Jane Doe' } = {}) {
  const project = makeFixture();
  t.after(() => removeFixture(project));
  if (name) gitIn(project, 'config', 'user.name', name);
  const session = newSession();
  const hook = (event, file, change) => runHook(event, recordedInput(file, { project, session, change }), { env: WHEN });
  return { project, hook, mine: () => record.readAll(project).filter((r) => r.said_by !== 'CLAUDE.md') };
}

test('a decision from a prompt records the name git knows, and the time', (t) => {
  const { project, hook, mine } = setup(t);
  hook('SessionStart', 'session-start');
  hook('UserPromptSubmit', 'user-prompt-submit', { prompt: "Don't touch src/billing until Friday because finance is auditing it." });
  const [rec] = mine();
  assert.strictEqual(rec.said_by, JANE);
  assert.strictEqual(rec.date, '2026-12-07T21:40Z');
  const file = fs.readFileSync(path.join(project, '.claude', 'memory', `${rec.id}.md`), 'utf8');
  assert.match(file, /^- Said by: the user \(Jane Doe, per git config\) on 2026-12-07T21:40Z: "Don't touch src\/billing until Friday because finance is auditing it"$/m);

  // Both show in the generated line, in the session summary and in the reason for a deny.
  const kept = runPrecedent(project, ['record', '--id', rec.id, '--rule', 'Do not edit files in src/billing/.'], { env: WHEN });
  assert.strictEqual(kept.code, 0, kept.out);
  const rules = fs.readFileSync(path.join(project, '.claude', 'rules', 'precedent-src-billing.md'), 'utf8');
  assert.match(rules, /^- Do not edit files in src\/billing\/\. Why: finance is auditing it\. Until it is \d{4}-\d{2}-\d{2}\. \[user \(Jane Doe, per git config\), 2026-12-07T21:40Z\]$/m);
  const next = newSession();
  const denied = runHook('PreToolUse', recordedInput('pre-edit', { project, session: next, change: { tool_input: { file_path: path.join(project, 'src/billing/invoice.js') } } }));
  assert.ok(denied.json.hookSpecificOutput.permissionDecisionReason.includes('Said by the user (Jane Doe, per git config) on 2026-12-07T21:40Z: '));
});

test('precedent record --said-by user carries the name too; other sources stay as they are', (t) => {
  const { project, mine } = setup(t);
  runPrecedent(project, ['record', '--rule', 'Write commit messages in the imperative.', '--why', 'The changelog is built from them.',
    '--source', 'commit messages in the imperative please', '--said-by', 'user', '--kind', 'decision'], { env: WHEN });
  runPrecedent(project, ['record', '--rule', 'Keep handlers under fifty lines.', '--why', 'Review load.', '--source', 'noticed while refactoring',
    '--kind', 'decision'], { env: WHEN });
  const [byClaude, byUser] = mine().sort((a, b) => a.said_by.localeCompare(b.said_by));
  assert.deepStrictEqual([byUser.said_by, byUser.date], [JANE, '2026-12-07T21:40Z']);
  assert.deepStrictEqual([byClaude.said_by, byClaude.date], ['Claude', '2026-12-07T21:40Z']);
  const md = fs.readFileSync(path.join(project, 'CLAUDE.md'), 'utf8');
  assert.ok(md.includes('- Write commit messages in the imperative. Why: The changelog is built from them. [user (Jane Doe, per git config), 2026-12-07T21:40Z]'), md);
  assert.ok(md.includes('- Keep handlers under fifty lines. Why: Review load. [Claude, 2026-12-07T21:40Z]'), md);
  assert.strictEqual(runPrecedent(project, ['record', '--rule', 'x y z.', '--why', 'abc', '--source', 'q', '--said-by', 'the boss']).code, 1, 'an unknown source is still refused');
});

test('a lesson carries the time it was seen; without a name in git the record says "user"', (t) => {
  const { project, hook, mine } = setup(t, { name: null });
  hook('PostToolUseFailure', 'post-bash-failure', { tool_input: { command: 'npm test' }, error: 'Exit code 1\nERR_WRONG_PACKAGE_MANAGER: use pnpm' });
  hook('PostToolUse', 'post-bash', { tool_input: { command: 'pnpm test' } });
  hook('UserPromptSubmit', 'user-prompt-submit', { prompt: 'Never push directly to main.' });
  const lesson = mine().find((r) => r.kind === 'lesson');
  const rule = mine().find((r) => r.kind !== 'lesson');
  assert.deepStrictEqual([lesson.said_by, lesson.date], ['observed-failure', '2026-12-07T21:40Z']);
  assert.deepStrictEqual([rule.said_by, rule.date], ['user', '2026-12-07T21:40Z']);
  assert.ok(fs.readFileSync(path.join(project, 'CLAUDE.md'), 'utf8').includes('[observed-failure, 2026-12-07T21:40Z]'));
});
