'use strict';
// Jobs 2, 3 and 6 at hook level: a rule comes up only where it belongs, is blocked once it
// has been broken, and is never enforced after it ended or its code moved.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const record = require('../../solution/lib/record');
const { recordedInput, runHook, runPrecedent, newSession, removeSession } = require('../helpers/run-hook');
const { makeFixture, removeFixture } = require('../helpers/fixture');

function setup(t) {
  const project = makeFixture();
  const sessions = [];
  t.after(() => { removeFixture(project); sessions.forEach(removeSession); });
  const open = () => {
    const session = newSession();
    sessions.push(session);
    const input = (name, change) => recordedInput(name, { project, session, change });
    return {
      session,
      edit: (file, env) => runHook('PreToolUse', input('pre-edit', { tool_input: { file_path: path.join(project, file) } }), { env }),
      write: (file, content = 'x') => runHook('PreToolUse', input('pre-write', { tool_input: { file_path: path.join(project, file), content } })),
      bash: (command, cwd) => runHook('PreToolUse', input('pre-bash', { tool_input: { command }, ...(cwd ? { cwd: path.join(project, cwd) } : {}) }),
        { env: { CLAUDE_PROJECT_DIR: project } }),
      after: (command) => runHook('PostToolUse', input('post-bash', { tool_input: { command } })),
      prompt: (text) => runHook('UserPromptSubmit', input('user-prompt-submit', { prompt: text })),
      start: (env) => runHook('SessionStart', input('session-start'), { env }),
    };
  };
  const git = (...args) => execFileSync('git', ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', ...args], { cwd: project, stdio: 'pipe' });
  return { project, open, git };
}
const denied = (result) => (result.json && result.json.hookSpecificOutput.permissionDecision === 'deny'
  ? result.json.hookSpecificOutput.permissionDecisionReason : null);

function billingRule(project, extra = []) {
  const result = runPrecedent(project, ['record', '--rule', 'Do not edit files in src/billing/.', '--why', 'Finance is auditing billing.',
    '--source', "don't touch billing until the redesign is merged", '--said-by', 'user', '--kind', 'prohibition',
    '--applies-to', 'src/billing/**', ...extra]);
  assert.strictEqual(result.code, 0, result.out);
  return record.readAll(project).find((r) => r.rule.startsWith('Do not edit files in src/billing'));
}

test('job 3: a folder rule stops an edit in its folder, and is silent everywhere else', (t) => {
  const { project, open } = setup(t);
  const { id } = billingRule(project);
  const s = open();

  for (const quiet of [s.edit('src/api/users.js'), s.write('src/api/health.js'), s.edit('README.md'),
    s.bash('pnpm test'), s.bash('cat src/billing/invoice.js'), s.bash('rm src/api/users.js'), s.bash('git status')]) {
    assert.strictEqual(quiet.stdout, '', 'nothing is said outside the folder');
  }
  assert.strictEqual(s.prompt('Add a health check endpoint to src/api.').stdout, '', 'nor for an unrelated prompt');

  const reason = denied(s.edit('src/billing/invoice.js'));
  assert.match(reason, /^\[precedent\] Not run: this action goes against a rule of this project\./);
  assert.ok(reason.includes('Do not edit files in src/billing/.'), 'quotes the rule');
  assert.ok(reason.includes('Why: Finance is auditing billing.'), 'and why');
  assert.ok(reason.includes('Said by the user on ') && reason.includes('"don\'t touch billing until the redesign is merged"'), 'and where it came from');
  assert.ok(reason.includes('Applies to `src/billing/**`'), 'and where it applies');
  assert.ok(reason.includes(`precedent end ${id}`));

  for (const command of ['rm src/billing/invoice.js', 'sed -i "" s/a/b/ src/billing/invoice.js', 'echo x > src/billing/new.js',
    `mv ${path.join(project, 'src/billing/invoice.js')} /tmp/x`, 'cd src/billing && rm invoice.js']) {
    assert.ok(denied(s.bash(command)), command);
  }
  assert.ok(denied(s.bash('rm invoice.js', 'src/billing')), 'a relative path is read from where Claude is');
});

test('job 6: the first break is a reminder, every later one is blocked, in this session and the next', (t) => {
  const { project, open } = setup(t);
  const { id } = billingRule(project);
  const s = open();

  assert.match(denied(s.edit('src/billing/invoice.js')), /^\[precedent\] Not run:/);
  assert.deepStrictEqual([record.read(project, id).broken_count, record.read(project, id).enforce], [1, 'remind']);

  const second = denied(s.write('src/billing/invoice.js'));
  assert.match(second, /^\[precedent\] Blocked\. This rule has been broken before \(2 times\), so the action is blocked rather than reminded again:/);
  assert.ok(second.includes('Do not edit files in src/billing/.') && second.includes('Why: Finance is auditing billing.'));
  assert.deepStrictEqual([record.read(project, id).broken_count, record.read(project, id).enforce], [2, 'block']);

  assert.match(denied(open().edit('src/billing/invoice.js')), /^\[precedent\] Blocked\./, 'a new session does not start over');
  assert.strictEqual(open().edit('src/api/users.js').stdout, '', 'and other folders are still free');
});

test('job 6: a correction from the user turns the reminder into a block', (t) => {
  const { project, open } = setup(t);
  const { id } = billingRule(project);
  const s = open();
  const result = s.prompt('I told you not to touch billing. Stop doing that!');
  assert.match(result.context, /^\[precedent\] The user is correcting a break of a rule that was already recorded\. It is now blocked/);
  assert.ok(result.context.includes('Do not edit files in src/billing/.'));
  assert.deepStrictEqual([record.read(project, id).broken_count, record.read(project, id).enforce], [1, 'block']);
  assert.strictEqual(record.readAll(project).length, 1, 'a correction is not a new rule');
  assert.match(denied(s.edit('src/billing/invoice.js')), /^\[precedent\] Blocked\./);
});

test('job 3: a convention for a folder is shown once before the first edit there, then stays out of the way', (t) => {
  const { project, open } = setup(t);
  runPrecedent(project, ['record', '--rule', 'Validate handler input with zod.', '--why', 'Two incidents came from unvalidated payloads.',
    '--source', 'every handler in src/api validates its input', '--said-by', 'user', '--kind', 'convention', '--applies-to', 'src/api/**']);
  const s = open();
  assert.strictEqual(s.edit('src/billing/invoice.js').stdout, '');
  const first = denied(s.write('src/api/health.js'));
  assert.match(first, /^\[precedent\] Not run yet: a rule of this project applies here\. It is shown once per session\./);
  assert.ok(first.includes('Validate handler input with zod.') && first.includes('Why: Two incidents came from unvalidated payloads.'));
  assert.strictEqual(s.write('src/api/health.js').stdout, '', 'the retry goes through');
  assert.strictEqual(s.edit('src/api/users.js').stdout, '');
  assert.strictEqual(record.readAll(project)[0].broken_count, 0, 'being reminded is not breaking it');

  // A prompt about the folder brings the rule up front; then no deny is needed.
  const next = open();
  const told = next.prompt('Add a POST /users endpoint in src/api/users.js');
  assert.match(told.context, /^\[precedent\] Agreed earlier for this project, and relevant to this message:/);
  assert.ok(told.context.includes('Validate handler input with zod.'));
  assert.strictEqual(next.write('src/api/health.js').stdout, '');
});

test('job 3: rules for a task or a command come up with that task only', (t) => {
  const { project, open } = setup(t);
  runPrecedent(project, ['record', '--rule', 'Use `pnpm test`, not `npm test`.', '--why', 'The project uses pnpm; npm fails on the lockfile.',
    '--source', 'npm test', '--said-by', 'observed-failure', '--kind', 'lesson', '--command-regex', '(^|[;&|]\\s*)npm\\s+(run\\s+)?test\\b']);
  runPrecedent(project, ['record', '--rule', 'Take a database snapshot before running migrations.', '--why', 'A migration lost data in March.',
    '--source', 'always snapshot before migrations', '--said-by', 'user', '--kind', 'convention', '--applies-to', 'task:migrations']);
  const s = open();

  assert.strictEqual(s.bash('pnpm test').stdout, '');
  assert.strictEqual(s.bash('npm install').stdout, '');
  assert.match(denied(s.bash('npm test')), /Use `pnpm test`, not `npm test`\./);
  assert.match(denied(s.bash('cd . && npm run test -- --watch')), /^\[precedent\] Blocked\./, 'the same mistake again is blocked');

  assert.strictEqual(s.prompt('Add a health check endpoint to src/api.').stdout, '');
  const told = s.prompt('Write the migration for the new orders table.');
  assert.ok(told.context.includes('Take a database snapshot before running migrations.'));
  assert.ok(!told.context.includes('pnpm'), 'only the rule for this task');
  assert.strictEqual(s.bash('pnpm prisma migrate deploy').stdout, '', 'already told with the prompt, so not stopped');
  // A session that was not told is stopped once, before the migration runs, and not again.
  const untold = open();
  assert.match(denied(untold.bash('pnpm prisma migrate deploy')), /^\[precedent\] Not run yet:[\s\S]*Take a database snapshot/);
  assert.strictEqual(untold.bash('pnpm prisma migrate deploy').stdout, '');
  assert.strictEqual(record.read(project, 'take-database-snapshot-before-running-migrations').broken_count, 0);
});

test('job 2: a rule ends when its branch is merged, and is not enforced from that moment', (t) => {
  const { project, open, git } = setup(t);
  git('checkout', '-q', '-b', 'checkout-redesign');
  fs.writeFileSync(path.join(project, 'src/billing/checkout.js'), 'exports.v2 = true;\n');
  git('add', 'src/billing/checkout.js');
  git('commit', '-q', '-m', 'Redesign checkout');
  git('checkout', '-q', 'main');
  const { id } = billingRule(project, ['--ends-when', 'branch-merged:checkout-redesign']);
  const s = open();

  assert.ok(denied(s.edit('src/billing/invoice.js')), 'in force before the merge');
  assert.ok(fs.existsSync(path.join(project, '.claude/rules/precedent-src-billing.md')));

  git('merge', '-q', '--no-ff', 'checkout-redesign', '-m', "Merge branch 'checkout-redesign'");
  const after = s.after('git merge checkout-redesign');
  assert.match(after.context, /^\[precedent\] After this command, the project memory changed:/);
  assert.ok(after.context.includes('"Do not edit files in src/billing/." has ENDED: the branch `checkout-redesign` was merged'));
  assert.ok(after.context.includes('Ignore it, even if CLAUDE.md or an earlier message still shows it.'));

  assert.strictEqual(s.edit('src/billing/invoice.js').stdout, '', 'not enforced after the merge');
  const rec = record.read(project, id);
  assert.strictEqual(rec.status, 'ended');
  assert.match(rec.ended_reason, /^the branch `checkout-redesign` was merged \(noticed \d{4}-\d{2}-\d{2}\)$/);
  assert.ok(!fs.existsSync(path.join(project, '.claude/rules/precedent-src-billing.md')), 'gone from the generated files');
  assert.ok(fs.existsSync(path.join(project, '.claude/memory', `${id}.md`)), 'still in the record, with the reason');
});

test('job 2: the merge is noticed at the next tool call or session even if nothing announced it', (t) => {
  const { project, open, git } = setup(t);
  git('branch', 'checkout-redesign');
  const { id } = billingRule(project, ['--ends-when', 'branch-merged:checkout-redesign']);
  assert.ok(denied(open().edit('src/billing/invoice.js')), 'a branch that was only just created is not "merged"');

  git('checkout', '-q', 'checkout-redesign');
  fs.writeFileSync(path.join(project, 'src/billing/checkout.js'), 'exports.v2 = true;\n');
  git('add', 'src/billing/checkout.js');
  git('commit', '-q', '-m', 'Redesign checkout');
  assert.ok(denied(open().edit('src/billing/invoice.js')), 'still in force on the branch itself');
  git('checkout', '-q', 'main');
  git('merge', '-q', 'checkout-redesign');
  git('branch', '-q', '-d', 'checkout-redesign');

  const start = open().start();
  assert.ok(start.context.includes('No longer in force, as checked against the project just now:'));
  assert.ok(start.context.includes('has ENDED'), start.context);
  assert.strictEqual(record.read(project, id).status, 'ended');
});

test('job 2: a date, a file and a tag end a rule too; a rule in words is pointed out when it sounds met', (t) => {
  const { project, open, git } = setup(t);
  const base = ['--why', 'Release freeze.', '--said-by', 'user', '--kind', 'prohibition'];
  runPrecedent(project, ['record', '--rule', 'Do not edit src/api.', '--source', 'hands off the api until Friday', '--applies-to', 'src/api/**', '--ends-when', 'date:2026-12-11', ...base]);
  runPrecedent(project, ['record', '--rule', 'Do not edit the tests.', '--source', 'leave tests until MIGRATED.md exists', '--applies-to', 'test/**', '--ends-when', 'file-exists:MIGRATED.md', ...base]);
  runPrecedent(project, ['record', '--rule', 'Do not edit scripts.', '--source', 'no script changes until v2.0.0', '--applies-to', 'scripts/**', '--ends-when', 'tag:v2.0.0', ...base]);
  runPrecedent(project, ['record', '--rule', 'Do not edit the config.', '--source', 'leave config until the client signs off', '--applies-to', 'config/**', '--ends-when', 'prose:the client signs off', ...base]);

  const before = { PRECEDENT_NOW: '2026-12-08T10:00:00' };
  const s = open();
  assert.ok(denied(s.edit('src/api/users.js', before)));
  assert.ok(denied(s.edit('test/invoice.test.js', before)));
  assert.ok(denied(s.edit('scripts/only-pnpm.js', before)));

  fs.writeFileSync(path.join(project, 'MIGRATED.md'), 'done\n');
  git('tag', 'v2.0.0');
  const on = { PRECEDENT_NOW: '2026-12-11T09:00:00' };
  const later = open();
  for (const file of ['src/api/users.js', 'test/invoice.test.js', 'scripts/only-pnpm.js']) {
    const result = later.edit(file, on);
    assert.strictEqual(denied(result), null, file);
    assert.ok(result.context.includes('has ENDED'), 'and Claude is told it ended');
  }
  assert.ok(denied(later.edit('config/services.json', on)), 'a condition in words is not guessed at');

  const hint = later.prompt('Good news, the client signed off on the config yesterday.');
  assert.ok(hint.context.includes('ends when: the client signs off') && hint.context.includes('precedent end do-not-edit-config --reason'), hint.context);
  assert.strictEqual(later.prompt('Rename the helper in src/api/users.js.').stdout, '');
});

test('job 2: when the code a rule refers to moves, the rule is flagged stale and says where it went', (t) => {
  const { project, open, git } = setup(t);
  const { id } = billingRule(project);
  git('mv', 'src/billing', 'src/payments');
  git('commit', '-q', '-m', 'Rename billing to payments');

  const s = open();
  const start = s.start();
  assert.ok(start.context.includes('"Do not edit files in src/billing/." is STALE: `src/billing` moved to `src/payments`'), start.context);
  const rec = record.read(project, id);
  assert.strictEqual(rec.status, 'stale');
  assert.match(rec.ended_reason, /^`src\/billing` moved to `src\/payments` \(noticed /);
  assert.ok(!fs.existsSync(path.join(project, '.claude/rules/precedent-src-billing.md')));
  assert.strictEqual(s.edit('src/payments/invoice.js').stdout, '', 'a stale rule is not enforced');

  // Recorded again for the new place, it replaces the old one.
  const moved = runPrecedent(project, ['record', '--rule', 'Do not edit files in src/payments/.', '--why', 'Finance is auditing billing.',
    '--source', "don't touch billing until the redesign is merged", '--said-by', 'user', '--kind', 'prohibition',
    '--applies-to', 'src/payments/**', '--supersedes', id]);
  assert.strictEqual(moved.code, 0, moved.out);
  assert.strictEqual(record.read(project, id).status, 'superseded');
  assert.ok(denied(open().edit('src/payments/invoice.js')));
});

test('job 2: a deleted file makes the rule stale right after the command that removed it', (t) => {
  const { project, open } = setup(t);
  runPrecedent(project, ['record', '--rule', 'Keep src/api/users.js free of database calls.', '--why', 'It is imported by the client bundle.',
    '--source', 'no db calls in users.js', '--said-by', 'user', '--kind', 'convention', '--applies-to', 'src/api/users.js']);
  fs.rmSync(path.join(project, 'src/api/users.js'));
  const after = open().after('rm src/api/users.js');
  assert.ok(after.context.includes('is STALE: `src/api/users.js` no longer exists'), after.context);
});

test('a project-wide convention is not re-announced to a session that was already told', (t) => {
  const { project, open } = setup(t);
  const saved = runPrecedent(project, ['record', '--rule', 'Start every new source file with the SPDX comment.', '--why', 'Legal asked for it.',
    '--source', 'every new file gets the SPDX header', '--said-by', 'user', '--kind', 'convention', '--path-glob', '**/*.js']);
  assert.strictEqual(saved.code, 0, saved.out);

  // Told at session start: the first write goes straight through.
  const told = open();
  assert.ok(told.start().context.includes('Start every new source file with the SPDX comment.'));
  assert.strictEqual(told.write('src/api/health.js').stdout, '');

  // A session that somehow missed the summary is stopped once, so it reads the rule first.
  const untold = open();
  assert.match(denied(untold.write('src/api/health.js')), /^\[precedent\] Not run yet:/);
  assert.strictEqual(untold.write('src/api/health.js').stdout, '');
  assert.strictEqual(untold.write('README.md').stdout, '', 'and only for the files it is about');
});

test('a rule Claude records itself is not shown back to it as a reminder', (t) => {
  const { project, open, session } = setup(t);
  const s = open();
  const command = 'precedent record --rule "Validate handler input with zod." --why "Two incidents." --source "validate input in src/api" --kind convention --applies-to "src/api/**"';
  const out = runPrecedent(project, ['record', '--rule', 'Validate handler input with zod.', '--why', 'Two incidents.', '--source', 'validate input in src/api',
    '--kind', 'convention', '--applies-to', 'src/api/**']).out;
  runHook('PostToolUse', recordedInput('post-bash', { project, session: s.session, change: { tool_input: { command }, tool_response: { stdout: out.trim() } } }));
  assert.strictEqual(s.write('src/api/health.js').stdout, '');
  assert.match(denied(open().write('src/api/health.js')), /^\[precedent\] Not run yet:/, 'a later session is reminded once');
});

test('job 2: "until the redesign is merged", said before the branch existed, ends when such a branch is merged', (t) => {
  const { project, open, git } = setup(t);
  const { id } = billingRule(project, ['--ends-when', 'prose:the redesign is merged']);
  assert.deepStrictEqual(record.read(project, id).ends_when, ['prose:the redesign is merged'], 'no branch to tie it to yet');
  assert.ok(denied(open().edit('src/billing/invoice.js')));

  git('checkout', '-q', '-b', 'feature/checkout-redesign');
  fs.writeFileSync(path.join(project, 'src/billing/checkout.js'), 'exports.v2 = true;\n');
  git('add', 'src/billing/checkout.js');
  git('commit', '-q', '-m', 'Redesign checkout');
  assert.ok(denied(open().edit('src/billing/invoice.js')), 'the branch exists but is not merged');
  git('checkout', '-q', 'main');
  git('merge', '-q', '--no-ff', 'feature/checkout-redesign', '-m', "Merge branch 'feature/checkout-redesign'");

  assert.strictEqual(denied(open().edit('src/billing/invoice.js')), null);
  const rec = record.read(project, id);
  assert.strictEqual(rec.status, 'ended');
  assert.match(rec.ended_reason, /^the branch `feature\/checkout-redesign` was merged, which is what "the redesign is merged" was waiting for/);
});

test('a prohibition about something that lives in a folder does not freeze the folder', (t) => {
  const { project, open } = setup(t);
  const saved = runPrecedent(project, ['record', '--rule', 'Never add a new runtime dependency to src/api without maintainer sign-off.',
    '--why', 'Every dependency widens the supply chain.', '--source', 'we never add a new runtime dependency to src/api without a maintainer signing off',
    '--said-by', 'user', '--kind', 'prohibition', '--applies-to', 'src/api/**']);
  assert.strictEqual(saved.code, 0, saved.out);
  assert.match(saved.out, /\(shown once per session before the first change there\)/);
  const s = open();
  assert.match(denied(s.edit('src/api/users.js')), /^\[precedent\] Not run yet: a rule of this project applies here\. It is shown once per session\./);
  assert.strictEqual(s.edit('src/api/users.js').stdout, '', 'the edit itself is not against the rule');
  assert.strictEqual(record.readAll(project)[0].broken_count, 0);

  const frozen = runPrecedent(project, ['record', '--rule', 'Do not edit files in src/billing/.', '--why', 'Finance is auditing billing.',
    '--source', 'hands off billing', '--said-by', 'user', '--kind', 'prohibition', '--applies-to', 'src/billing/**']);
  assert.match(frozen.out, /\(every change there is stopped\)/);
});

// --- Found on a public repo -------------------------------------------------------------

test('looking into a protected folder is not changing it: `ls dir 2>&1 | head` is left alone', (t) => {
  const { project, open } = setup(t);
  billingRule(project);
  const s = open();
  for (const reading of ['ls src/billing/ 2>&1 | head', 'cat src/billing/invoice.js 2>/dev/null', 'wc -l src/billing/*.js > /tmp/count.txt',
    'grep -rn total src/billing 2>&1 | tail -5', 'ls src/billing >/dev/null 2>&1; echo done']) {
    assert.strictEqual(s.bash(reading).stdout, '', reading);
  }
  for (const writing of ['echo x > src/billing/new.js', 'echo x >> src/billing/invoice.js', 'cat a.js >src/billing/copy.js',
    'ls 2>&1 | tee src/billing/listing.txt']) {
    assert.ok(denied(s.bash(writing)), writing);
  }
  assert.strictEqual(record.readAll(project)[0].broken_count, 4, 'only the four writes count as breaks');
});
