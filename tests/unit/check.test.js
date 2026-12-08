'use strict';
// Rules that work outside Claude too. `precedent check` holds the staged changes (or a
// diff) against the saved rules and fails when one is broken, naming the rule, its why and
// who said it. `precedent install-git-hook` makes that a pre-commit hook, only when asked.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const record = require('../../solution/lib/record');
const { isRecorderCommand } = require('../../solution/lib/allow');
const { runPrecedent, PRECEDENT } = require('../helpers/run-hook');
const { makeFixture, removeFixture, gitIn } = require('../helpers/fixture');

function setup(t) {
  const project = makeFixture();
  t.after(() => removeFixture(project));
  fs.writeFileSync(path.join(project, 'gitconfig'), '[user]\n\tname = Jane Doe\n\temail = jane@example.invalid\n');
  const env = { GIT_CONFIG_GLOBAL: path.join(project, 'gitconfig') };
  const run = (...args) => runPrecedent(project, args, { env });
  const ok = (...args) => { const out = run(...args); assert.strictEqual(out.code, 0, out.out); return out; };
  ok('record', '--id', 'billing-frozen', '--kind', 'prohibition', '--rule', 'Do not change files in src/billing.', '--why', 'The checkout-redesign branch rewrites it.',
    '--source', "don't touch src/billing until the redesign is merged", '--said-by', 'user', '--applies-to', 'src/billing/**');
  ok('record', '--id', 'no-force-push', '--kind', 'prohibition', '--rule', 'Never run `git push --force`.', '--why', 'It rewrote a shared branch once.',
    '--source', 'never force-push, it cost us a day', '--said-by', 'user', '--command-regex', 'git\\s+push\\s+(-f\\b|--force\\b)');
  ok('record', '--id', 'no-console-log', '--kind', 'prohibition', '--rule', 'No console.log in src.', '--why', 'Logs go through the logger.',
    '--source', 'no console.log in src please, use the logger', '--said-by', 'user', '--applies-to', 'src/**', '--content-regex', 'console\\.log\\(');
  ok('record', '--id', 'api-style', '--kind', 'convention', '--rule', 'Handlers in src/api return plain objects.', '--why', 'The router serialises them.',
    '--source', 'handlers return plain objects', '--said-by', 'user', '--applies-to', 'src/api/**');
  const write = (file, text) => { fs.mkdirSync(path.dirname(path.join(project, file)), { recursive: true }); fs.writeFileSync(path.join(project, file), text); };
  const stage = (file, text) => { write(file, text); gitIn(project, 'add', file); };
  return { project, run, ok, write, stage, env };
}

test('precedent check: staged changes that break a rule are named with the rule, its why and who said it, and it fails', (t) => {
  const { project, run, stage } = setup(t);
  const before = fs.readdirSync(path.join(project, '.claude', 'memory')).map((name) => fs.readFileSync(path.join(project, '.claude', 'memory', name), 'utf8'));

  // Nothing staged, then a change that breaks nothing.
  assert.deepStrictEqual([run('check').code, run('check').out], [0, 'precedent: nothing is staged, so there is nothing to check\n']);
  stage('docs/notes.md', '# Notes\n');
  const fine = run('check');
  assert.strictEqual(fine.code, 0, fine.out);
  assert.match(fine.out, /^precedent: the staged changes break none of the 4 rules in force \(1 file checked\)/);

  // A forbidden folder, forbidden content, and a forbidden command in a script.
  stage('src/billing/invoice.js', 'exports.total = () => 0;\n');
  stage('src/api/users.js', 'exports.list = () => {\n  console.log("listing");\n  return [];\n};\n');
  stage('scripts/release.sh', '#!/bin/sh\nset -e\ngit push --force origin main\n');
  const broken = run('check');
  assert.strictEqual(broken.code, 1, broken.out);
  assert.match(broken.out, /^precedent: 3 rules are broken by the staged changes\./);
  for (const expected of [
    'Do not change files in src/billing. (id: billing-frozen)',
    '    why: The checkout-redesign branch rewrites it.',
    '    said by: the user (Jane Doe, per git config) on ',
    '"don\'t touch src/billing until the redesign is merged"',
    '    broken by: src/billing/invoice.js is changed',
    'No console.log in src. (id: no-console-log)',
    '    broken by: src/api/users.js:2: console.log("listing");',
    'Never run `git push --force`. (id: no-force-push)',
    '    broken by: scripts/release.sh:3: git push --force origin main',
  ]) assert.ok(broken.out.includes(expected), `${expected}\n---\n${broken.out}`);
  // A convention is not something a diff can break: it is pointed out, and does not fail the check.
  assert.ok(broken.out.includes('Also agreed for what is changed here') && broken.out.includes('Handlers in src/api return plain objects. (id: api-style)'), broken.out);
  assert.ok(!broken.out.includes('docs/notes.md'));

  // Checking changes nothing in the record: no counter, no status.
  const after = fs.readdirSync(path.join(project, '.claude', 'memory')).map((name) => fs.readFileSync(path.join(project, '.claude', 'memory', name), 'utf8'));
  assert.deepStrictEqual(after, before);

  // A rule that has ended is not held against anyone.
  run('end', 'billing-frozen', '--reason', 'the redesign is merged');
  const later = run('check');
  assert.ok(later.code === 1 && later.out.includes('2 rules are broken') && !later.out.includes('billing-frozen'), later.out);
});

test('precedent check --diff: a diff from anywhere is checked the same way', (t) => {
  const { project, run } = setup(t);
  const diff = ['diff --git a/src/billing/tax.js b/src/billing/tax.js', 'new file mode 100644', '--- /dev/null', '+++ b/src/billing/tax.js', '@@ -0,0 +1,2 @@',
    '+exports.rate = 0.2;', '+console.log(exports.rate);',
    'diff --git a/README.md b/README.md', '--- a/README.md', '+++ b/README.md', '@@ -1 +1,2 @@', ' # Shop', '+More words.', ''].join('\n');
  fs.writeFileSync(path.join(project, 'change.diff'), diff);
  const result = run('check', '--diff', 'change.diff');
  assert.strictEqual(result.code, 1, result.out);
  assert.match(result.out, /^precedent: 2 rules are broken by the diff\./);
  assert.ok(result.out.includes('broken by: src/billing/tax.js is added') && result.out.includes('broken by: src/billing/tax.js:2: console.log(exports.rate);'), result.out);
  // From standard input too, as in `git diff main... | precedent check --diff -`.
  const piped = spawnSync('node', [PRECEDENT, 'check', '--diff', '-'], { cwd: project, input: diff, encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: project } });
  assert.strictEqual(piped.status, 1, piped.stdout);
});

test('precedent install-git-hook: only when asked, never over an existing hook, and then a commit that breaks a rule is refused', (t) => {
  const { project, run, ok, stage, env } = setup(t);
  const hook = path.join(project, '.git', 'hooks', 'pre-commit');
  assert.ok(!fs.existsSync(hook), 'nothing is installed by itself');
  assert.ok(isRecorderCommand('precedent check'), 'Claude may run the check without asking');
  assert.ok(!isRecorderCommand('precedent install-git-hook'), 'installing a git hook is never approved by the plugin itself');

  const installed = ok('install-git-hook');
  assert.match(installed.out, /^precedent: installed .*pre-commit/);
  assert.ok(fs.statSync(hook).mode & 0o100, 'it can be run');
  assert.ok(fs.readFileSync(hook, 'utf8').includes(`"${PRECEDENT}" check`));
  assert.match(ok('install-git-hook').out, /already installed/);

  const commit = (message) => spawnSync('git', ['commit', '-m', message], { cwd: project, encoding: 'utf8', env: { ...process.env, ...env, GIT_CONFIG_NOSYSTEM: '1' } });
  stage('src/billing/invoice.js', 'exports.total = () => 1;\n');
  const refused = commit('Change billing');
  assert.notStrictEqual(refused.status, 0, 'the commit is refused');
  assert.ok(`${refused.stdout}${refused.stderr}`.includes('Do not change files in src/billing. (id: billing-frozen)'), refused.stderr);
  assert.ok(`${refused.stdout}${refused.stderr}`.includes('The checkout-redesign branch rewrites it.'));
  gitIn(project, 'reset', '-q', 'HEAD', 'src/billing/invoice.js');
  stage('docs/notes.md', '# Notes\n');
  assert.strictEqual(commit('Add notes').status, 0, 'a commit that breaks nothing goes through');

  // A hook of the project's own is left as it is; the line to add is printed.
  const own = '#!/bin/sh\nnpm run lint\n';
  fs.writeFileSync(hook, own);
  const kept = run('install-git-hook');
  assert.strictEqual(kept.code, 0, kept.out);
  assert.strictEqual(fs.readFileSync(hook, 'utf8'), own, 'not overwritten');
  assert.ok(kept.out.includes('already has a pre-commit hook') && kept.out.includes(`"${PRECEDENT}" check`), kept.out);
  assert.ok(record.readAll(project).length >= 4);
});
