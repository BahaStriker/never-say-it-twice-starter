'use strict';
// .claude/memory/INDEX.md: everything that was kept, on one page. Whoever reads the record
// (a person, or the model that scores it) finds for every rule the why, who said it and
// when, their words, where it applies, when it ends and how it is enforced; and below
// that, what ended, went stale or was replaced, with the reason.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const secrets = require('../helpers/fake-secrets');
const { recordedInput, runHook, runPrecedent, newSession } = require('../helpers/run-hook');
const { makeFixture, removeFixture, findLeaks } = require('../helpers/fixture');

const indexOf = (project) => fs.readFileSync(path.join(project, '.claude', 'memory', 'INDEX.md'), 'utf8');
// The cells of the table row that holds `text`.
const row = (index, text) => {
  const line = index.split('\n').find((l) => l.startsWith('|') && l.includes(text));
  return line ? line.split(/(?<!\\)\|/).slice(1, -1).map((cell) => cell.trim()) : null;
};

test('INDEX.md lists every rule with why, who, when, the quote, where, until when and how; history below with the reason', (t) => {
  const project = makeFixture();
  t.after(() => removeFixture(project));
  const session = newSession();
  const input = (name, change) => recordedInput(name, { project, session, change });
  const precedent = (...args) => { const out = runPrecedent(project, args, { env: { GIT_CONFIG_GLOBAL: path.join(project, 'gitconfig') } }); assert.strictEqual(out.code, 0, out.out); return out; };
  fs.writeFileSync(path.join(project, 'gitconfig'), '[user]\n\tname = Jane Doe\n');

  runHook('SessionStart', input('session-start'));
  precedent('record', '--rule', 'Do not change files in src/billing.', '--why', 'The checkout-redesign branch rewrites it.',
    '--source', "don't touch src/billing until the checkout-redesign branch is merged", '--said-by', 'user', '--kind', 'prohibition',
    '--applies-to', 'src/billing/**', '--ends-when', 'branch-merged:checkout-redesign');
  precedent('record', '--rule', 'Money is stored as integer cents.', '--why', `Floats caused rounding bugs | see ticket (key ${secrets.githubToken}).`,
    '--source', 'money is integer cents, floats bit us', '--said-by', 'user', '--kind', 'decision');
  precedent('record', '--rule', 'Keep the old export format.', '--why', 'A customer still reads it.', '--source', 'keep the old export for now',
    '--said-by', 'user', '--kind', 'decision', '--id', 'old-export');
  precedent('end', 'old-export', '--reason', 'the customer moved to the new format');
  // A lesson from a failed command replaces the wrong line of CLAUDE.md.
  runHook('PostToolUseFailure', input('post-bash-failure', { tool_input: { command: 'npm test' }, error: 'Exit code 1\nERR_WRONG_PACKAGE_MANAGER: this project uses pnpm' }));
  runHook('PostToolUse', input('post-bash', { tool_input: { command: 'pnpm test' }, tool_response: { stdout: '3 passing' } }));

  const index = indexOf(project);
  assert.match(index, /^# Project memory: everything that was kept\n/);
  assert.ok(index.indexOf('## In force') > 0 && index.indexOf('## In force') < index.indexOf('## No longer in force'));
  assert.ok(index.includes('| Status | Rule | Why | Who and when | Their words | Applies to | Ends when | Enforced |'));
  const [inForce, history] = index.split('## No longer in force');

  const billing = row(inForce, 'Do not change files in src/billing.');
  assert.deepStrictEqual(billing.slice(0, 3), ['active', 'Do not change files in src/billing.', 'The checkout-redesign branch rewrites it.']);
  assert.match(billing[3], /^user \(Jane Doe, per git config\), \d{4}-\d{2}-\d{2}T\d{2}:\d{2}Z$/);
  assert.strictEqual(billing[4], '"don\'t touch src/billing until the checkout-redesign branch is merged"');
  assert.strictEqual(billing[5], '`src/billing/**`');
  assert.strictEqual(billing[6], 'the branch `checkout-redesign` is merged');
  assert.strictEqual(billing[7], 'every change there is stopped: reminded the first time, blocked after that');

  const money = row(inForce, 'Money is stored as integer cents.');
  assert.strictEqual(money[5], 'the whole project');
  assert.strictEqual(money[6], 'never (until someone ends it)');
  assert.ok(money[2].includes('rounding bugs \\| see ticket'), 'a | in a cell is escaped');
  const lesson = row(inForce, 'Use `pnpm test`, not `npm test`.');
  assert.match(lesson[3], /^a failed command, /);
  assert.strictEqual(lesson[4], '`npm test`');
  assert.strictEqual(lesson[7], 'a matching command is stopped: reminded the first time, blocked after that');
  assert.ok(row(inForce, 'API handlers live in `src/api/`.')[3].startsWith("the project's own CLAUDE.md"));

  // History, each with its reason.
  assert.ok(!row(inForce, 'Keep the old export format.'));
  assert.deepStrictEqual(row(history, 'Keep the old export format.').slice(0, 2), ['ended', 'Keep the old export format.']);
  assert.match(row(history, 'Keep the old export format.')[6], /^the customer moved to the new format/);
  assert.strictEqual(row(history, 'Run tests with `npm test`.')[0], 'replaced');
  assert.match(row(history, 'Run tests with `npm test`.')[6], /^replaced by use-pnpm-test-not-npm-test on /);

  // The same scrubbing as every other file.
  assert.ok(!index.includes(secrets.githubToken));
  assert.deepStrictEqual(findLeaks(project), []);

  // It follows every change, whoever makes it: a hook that blocks a rule broken twice...
  const edit = () => runHook('PreToolUse', input('pre-edit', { tool_input: { file_path: path.join(project, 'src/billing/invoice.js') } }));
  edit(); edit();
  assert.deepStrictEqual(row(indexOf(project), 'Do not change files in src/billing.').slice(0, 1), ['active, blocks']);
  assert.match(row(indexOf(project), 'Do not change files in src/billing.')[7], /^every change there is blocked \(broken 2 times\)$/);
  // ...and a rule that is forgotten.
  precedent('forget', 'old-export');
  assert.ok(!indexOf(project).includes('Keep the old export format.'));
});

test('INDEX.md is not a rule, and a project without rules has no INDEX.md', (t) => {
  const project = makeFixture();
  t.after(() => removeFixture(project));
  fs.writeFileSync(path.join(project, 'CLAUDE.md'), '# Notes\n\nNothing to check here, only prose.\n');
  const session = newSession();
  runHook('SessionStart', recordedInput('session-start', { project, session }));
  assert.ok(!fs.existsSync(path.join(project, '.claude', 'memory', 'INDEX.md')));
  const saved = runPrecedent(project, ['record', '--rule', 'Tabs, not spaces.', '--why', 'House style.', '--source', 'we use tabs', '--said-by', 'user', '--kind', 'decision', '--id', 'tabs']);
  assert.strictEqual(saved.code, 0, saved.out);
  assert.ok(indexOf(project).includes('Tabs, not spaces.'));
  const listed = runPrecedent(project, ['list', '--all']);
  assert.ok(!/INDEX|everything that was kept/.test(listed.out), listed.out);
  runPrecedent(project, ['forget', 'tabs']);
  assert.ok(!fs.existsSync(path.join(project, '.claude', 'memory', 'INDEX.md')), 'gone with the last rule');
});
