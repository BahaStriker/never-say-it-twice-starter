'use strict';
// Job 5 at hook level: the project's own instruction lines are part of the record, and an
// outdated one is replaced where it stands instead of being contradicted further down.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const record = require('../../solution/lib/record');
const { recordedInput, runHook, runNsit, newSession, removeSession } = require('../helpers/run-hook');
const { makeFixture, removeFixture } = require('../helpers/fixture');

function setup(t, { claudeMd } = {}) {
  const project = makeFixture();
  const sessions = [];
  t.after(() => { removeFixture(project); sessions.forEach(removeSession); });
  const git = (...args) => execFileSync('git', ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', ...args], { cwd: project, stdio: 'pipe' });
  if (claudeMd) {
    fs.writeFileSync(path.join(project, 'CLAUDE.md'), claudeMd);
    git('commit', '-q', '-am', 'Instructions');
  }
  const open = () => {
    const session = newSession();
    sessions.push(session);
    const input = (name, change) => recordedInput(name, { project, session, change });
    return {
      start: () => runHook('SessionStart', input('session-start')),
      fails: (command, error) => runHook('PostToolUseFailure', input('post-bash-failure', { tool_input: { command }, error })),
      works: (command) => runHook('PostToolUse', input('post-bash', { tool_input: { command } })),
      edit: (file) => runHook('PreToolUse', input('pre-edit', { tool_input: { file_path: path.join(project, file) } })),
    };
  };
  const md = () => fs.readFileSync(path.join(project, 'CLAUDE.md'), 'utf8');
  return { project, open, git, md };
}
const denied = (result) => (result.json && result.json.hookSpecificOutput.permissionDecision === 'deny'
  ? result.json.hookSpecificOutput.permissionDecisionReason : null);
const count = (text, part) => text.split(part).length - 1;

test("the project's own lines come into the record with where they came from, and CLAUDE.md is not touched", (t) => {
  const { project, open, md } = setup(t);
  const own = md();
  open().start();
  const tests = record.read(project, 'run-tests-npm-test');
  assert.deepStrictEqual([tests.status, tests.said_by, tests.origin, tests.origin_line], ['active', 'CLAUDE.md', 'CLAUDE.md', '- Run tests with `npm test`.']);
  assert.strictEqual(tests.source, 'Run tests with `npm test`.');
  assert.match(tests.why, /written in the project's own CLAUDE\.md, which gives no reason/);
  assert.deepStrictEqual(tests.depends_on, ['npm test']);
  assert.deepStrictEqual(record.read(project, 'api-handlers-live-src-api').depends_on, ['src/api']);
  assert.match(fs.readFileSync(path.join(project, '.claude/memory/run-tests-npm-test.md'), 'utf8'), /^- Said by: the project's own CLAUDE\.md on \d{4}-\d{2}-\d{2}$/m);
  assert.strictEqual(md(), own);

  open().start();
  assert.strictEqual(record.readAll(project).length, 2, 'a second start imports nothing twice');
  assert.strictEqual(md(), own);
});

test('job 5: the lesson from a failed command replaces the wrong line where it stands: one line, not two', (t) => {
  const { project, open, md } = setup(t);
  const s = open();
  s.start();
  s.fails('npm test', 'Exit code 1\nERR_WRONG_PACKAGE_MANAGER: this project uses pnpm. Run: pnpm test');
  const fixed = s.works('pnpm test');
  assert.ok(fixed.context.includes('It replaces "Run tests with `npm test`.", whose line in CLAUDE.md was rewritten in place.'), fixed.context);

  assert.deepStrictEqual(md().split('\n'), [
    '# Fixture shop',
    '',
    'A small shop backend.',
    '',
    `- Use \`pnpm test\`, not \`npm test\`. Why: The project uses pnpm. \`npm test\` failed with "ERR_WRONG_PACKAGE_MANAGER: this project uses pnpm. Run: pnpm test" and \`pnpm test\` worked. (observed-failure, ${record.readAll(project).find((r) => r.kind === 'lesson').date})`,
    '- API handlers live in `src/api/`.',
    '',
  ]);
  const old = record.read(project, 'run-tests-npm-test');
  assert.strictEqual(old.status, 'superseded');
  assert.match(old.ended_reason, /^replaced by use-pnpm-test-not-npm-test on \d{4}-\d{2}-\d{2}$/);

  // The next session reads one line about the test command, and the record agrees.
  const next = open();
  next.start();
  assert.strictEqual(count(md(), 'pnpm test`, not'), 1);
  assert.ok(!md().includes('never-say-it-twice:start'), 'no second copy in a generated section');
  assert.strictEqual(record.readAll(project).filter((r) => r.status === 'active').length, 2);
});

test('job 5: a decision recorded with nsit replaces the line it contradicts; a named line too', (t) => {
  const { project, open, md } = setup(t);
  open().start();
  const saved = runNsit(project, ['record', '--rule', 'Use pnpm, not npm.', '--why', "The lockfile is pnpm's.", '--source', 'we use pnpm here', '--said-by', 'user', '--kind', 'decision']);
  assert.strictEqual(saved.code, 0, saved.out);
  assert.match(saved.out, /replaces: run-tests-npm-test \("Run tests with `npm test`\."\), whose line in CLAUDE\.md was rewritten in place/);
  assert.ok(md().includes("\n- Use pnpm, not npm. Why: The lockfile is pnpm's. (user, "));
  assert.ok(!md().includes('`npm test`') && !md().includes('never-say-it-twice:start'));

  const named = runNsit(project, ['record', '--rule', 'Put HTTP handlers in src/http/.', '--why', 'The api folder is being split.', '--source', 'handlers go in src/http now',
    '--said-by', 'user', '--kind', 'decision', '--project-wide', '--supersedes', 'api-handlers-live-src-api']);
  assert.strictEqual(named.code, 0, named.out);
  assert.ok(md().includes('\n- Put HTTP handlers in src/http/. Why: The api folder is being split. (user, '));
  assert.ok(!md().includes('API handlers live in'));
  assert.strictEqual(md().split('\n').filter((l) => l.startsWith('- ')).length, 2, 'still two instruction lines');

  // Rewording a rule later keeps its one line in step.
  runNsit(project, ['record', '--id', 'use-pnpm-not-npm', '--rule', 'Use pnpm for everything, not npm.']);
  assert.ok(md().includes('\n- Use pnpm for everything, not npm. Why:') && count(md(), 'not npm') === 1, md());
});

test('job 5: saying a rule that is already written does not add it again', (t) => {
  const { project, open, md } = setup(t);
  open().start();
  const own = md();
  const again = runNsit(project, ['record', '--rule', 'Run tests with npm test', '--why', 'That is the test command.', '--source', 'run tests with npm test']);
  assert.match(again.out, /same rule as the existing record/);
  assert.strictEqual(count(md(), 'npm test'), 1);
  assert.ok(!md().includes('never-say-it-twice:start'));
  assert.strictEqual(md().split('\n').length, own.split('\n').length);
});

test('job 5: the same instruction twice under one heading is kept once; under two headings it stays', (t) => {
  const { open, md } = setup(t, { claudeMd: '# Shop\n\n- Run tests with `npm test`.\n- Keep handlers small and focused.\n- Run tests with `npm test`.\n\n## Before a release\n\n- keep handlers small and focused\n- Run tests with `npm test`.\n' });
  open().start();
  assert.strictEqual(md(), '# Shop\n\n- Run tests with `npm test`.\n- Keep handlers small and focused.\n\n## Before a release\n\n- keep handlers small and focused\n- Run tests with `npm test`.\n');
  const again = md();
  open().start();
  assert.strictEqual(md(), again, 'a second start changes nothing');
});

test('job 5: general advice with nothing to check stays in CLAUDE.md and out of the record', (t) => {
  const { project, open, md } = setup(t, { claudeMd: '# Shop\n\n- Keep handlers small and focused.\n- Prefer clarity over cleverness.\n- Don\'t forget to update `src/api/users.js` when the user model changes.\n' });
  const own = md();
  const s = open();
  s.start();
  const records = record.readAll(project);
  assert.deepStrictEqual(records.map((r) => r.rule), ["Don't forget to update `src/api/users.js` when the user model changes."]);
  // "Don't forget to update X" is not "don't update X": editing the file is not stopped.
  assert.strictEqual(records[0].kind, 'decision');
  assert.strictEqual(s.edit('src/api/users.js').stdout, '');
  assert.strictEqual(md(), own);
});

test('jobs 2 and 5: when the code a written line refers to moves, the line is updated in place', (t) => {
  const { project, open, git, md } = setup(t);
  open().start();
  git('mv', 'src/api', 'src/http');
  git('commit', '-q', '-m', 'Rename api to http');

  const start = open().start();
  assert.ok(md().includes('- API handlers live in `src/http/`.') && !md().includes('src/api'), md());
  assert.ok(start.context.includes('"API handlers live in `src/api/`." is STALE: `src/api` moved to `src/http`'), start.context);
  assert.ok(start.context.includes('Its line in CLAUDE.md was updated to the new path.'));
  const old = record.read(project, 'api-handlers-live-src-api');
  assert.strictEqual(old.status, 'stale');
  const now = record.readAll(project).find((r) => r.origin_line === '- API handlers live in `src/http/`.');
  assert.deepStrictEqual([now.status, now.depends_on], ['active', ['src/http']]);
});

test('jobs 2 and 5: a line about code that is missing is flagged, not deleted, and counts again when the code is back', (t) => {
  const { project, open, git, md } = setup(t);
  open().start();
  const own = md();
  git('checkout', '-q', '-b', 'no-api');
  git('rm', '-rq', 'src/api');
  git('commit', '-q', '-m', 'Drop the api on this branch');

  const start = open().start();
  assert.strictEqual(md(), own, 'the line stays: the code may be back after a branch switch');
  assert.ok(start.context.includes('"API handlers live in `src/api/`." is STALE: `src/api` no longer exists'), start.context);
  assert.ok(start.context.includes('Its line in CLAUDE.md still stands; do not rely on it.'));
  assert.strictEqual(record.read(project, 'api-handlers-live-src-api').status, 'stale');
  assert.ok(open().start().context.includes('is STALE'), 'a stale line that still stands is pointed out at every start');

  git('checkout', '-q', 'main');
  const back = open().start();
  assert.ok(back.context.includes('"API handlers live in `src/api/`." is in force AGAIN'), back.context);
  assert.strictEqual(record.read(project, 'api-handlers-live-src-api').status, 'active');
  assert.strictEqual(md(), own);

  // A line removed by hand ends its record.
  fs.writeFileSync(path.join(project, 'CLAUDE.md'), md().replace('- Run tests with `npm test`.\n', ''));
  open().start();
  const gone = record.read(project, 'run-tests-npm-test');
  assert.strictEqual(gone.status, 'ended');
  assert.match(gone.ended_reason, /^its line was removed from CLAUDE\.md/);
});

test('job 5: "use X, not Y" corrects every line that says to use Y, and deletes none', (t) => {
  const { project, open, md } = setup(t, { claudeMd: '# Shop\n\n- Run tests with `npm test`.\n- Build with `npm run build` before a release.\n- The npm registry mirror is documented in `scripts/only-pnpm.js`.\n' });
  open().start();
  const saved = runNsit(project, ['record', '--rule', 'Use pnpm, not npm.', '--why', "The lockfile is pnpm's.", '--source', 'we use pnpm here', '--said-by', 'user', '--kind', 'decision']);
  assert.strictEqual(saved.code, 0, saved.out);
  assert.deepStrictEqual(md().split('\n').slice(2, 5), [
    `- Use pnpm, not npm. Why: The lockfile is pnpm's. (user, ${record.read(project, 'use-pnpm-not-npm').date})`,
    '- Build with `pnpm run build` before a release.',
    '- The npm registry mirror is documented in `scripts/only-pnpm.js`.',
  ]);
  open().start();
  assert.ok(record.readAll(project).some((r) => r.status === 'active' && r.origin_line === '- Build with `pnpm run build` before a release.'), 'the corrected line is tracked');
});

test('job 6: a rule written in CLAUDE.md that keeps getting broken is blocked', (t) => {
  const { project, open, md } = setup(t, { claudeMd: '# Shop\n\n- Never edit files in `src/billing/` by hand: they are generated from the pricing sheet.\n- Never run `git push --force`.\n' });
  const own = md();
  const s = open();
  s.start();
  assert.strictEqual(s.edit('src/api/users.js').stdout, '');
  const first = denied(s.edit('src/billing/invoice.js'));
  assert.match(first, /^\[nsit\] Not run: this action goes against a rule of this project\./);
  assert.ok(first.includes("Said by the project's own CLAUDE.md on "), first);
  assert.match(denied(s.edit('src/billing/invoice.js')), /^\[nsit\] Blocked\. This rule has been broken before \(2 times\)/);

  const bash = (command) => runHook('PreToolUse', recordedInput('pre-bash', { project, session: newSession(), change: { tool_input: { command } } }));
  assert.ok(denied(bash('git push --force origin main')));
  assert.strictEqual(bash('git push origin main').stdout, '');
  assert.strictEqual(md(), own, 'the written rules stay as written');
});

test("the project's own rules files are read with the paths they are scoped to", (t) => {
  const { project, open } = setup(t);
  fs.mkdirSync(path.join(project, '.claude/rules'), { recursive: true });
  fs.writeFileSync(path.join(project, '.claude/rules/api.md'), '---\npaths:\n  - "src/api/**"\n---\n\n# API\n\n- Always validate request bodies before using them.\n');
  open().start();
  const rec = record.readAll(project).find((r) => r.origin === '.claude/rules/api.md');
  assert.deepStrictEqual([rec.rule, rec.applies_to, rec.said_by], ['Always validate request bodies before using them.', ['src/api/**'], 'CLAUDE.md']);
  assert.match(fs.readFileSync(path.join(project, `.claude/memory/${rec.id}.md`), 'utf8'), /^- Said by: the project's own \.claude\/rules\/api\.md on /m);
});

test('a written instruction about how to do a task is not mistaken for a ban on doing it', (t) => {
  const { project, open } = setup(t);
  const s = open();
  s.start();
  const tests = record.read(project, 'run-tests-npm-test');
  assert.deepStrictEqual([tests.kind, tests.applies_to], ['decision', ['task:tests']]);
  const bash = (command, session) => runHook('PreToolUse', recordedInput('pre-bash', { project, session, change: { tool_input: { command } } }));
  // The session read CLAUDE.md, so the command it names simply runs.
  const inputSession = newSession();
  runHook('SessionStart', recordedInput('session-start', { project, session: inputSession }));
  assert.strictEqual(bash('npm test', inputSession).stdout, '');
  assert.strictEqual(bash('pnpm test', inputSession).stdout, '');
  assert.strictEqual(record.read(project, 'run-tests-npm-test').broken_count, 0);
  removeSession(inputSession);
});
