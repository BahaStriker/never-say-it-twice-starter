'use strict';
// Job 4 at hook level: a failed command and the fix that followed become a lesson, and the
// next session is stopped before it makes the same mistake.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const record = require('../../solution/lib/record');
const lessons = require('../../solution/lib/lessons');
const { recordedInput, runHook, runNsit, newSession, sessionStateDir, removeSession } = require('../helpers/run-hook');
const { isRecorderCommand } = require('../../solution/lib/allow');
const { makeFixture, removeFixture, allFiles, findLeaks } = require('../helpers/fixture');
const secrets = require('../helpers/fake-secrets');

const NPM_ERROR = 'Exit code 1\n\n> fixture-shop@ test\n> node scripts/only-pnpm.js && node --test test/invoice.test.js\n\nERR_WRONG_PACKAGE_MANAGER: this project uses pnpm. Run: pnpm test';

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
      fails: (command, error = NPM_ERROR, env) => runHook('PostToolUseFailure', input('post-bash-failure', { tool_input: { command }, error }), { env }),
      works: (command) => runHook('PostToolUse', input('post-bash', { tool_input: { command } })),
      tries: (command) => runHook('PreToolUse', input('pre-bash', { tool_input: { command } })),
      stateFiles: () => { try { return fs.readdirSync(sessionStateDir(session)).map((n) => path.join(sessionStateDir(session), n)); } catch { return []; } },
    };
  };
  return { project, open };
}
const denied = (result) => (result.json && result.json.hookSpecificOutput.permissionDecision === 'deny'
  ? result.json.hookSpecificOutput.permissionDecisionReason : null);

test('the same thing started another way is recognised; different things are not', () => {
  const pair = (failed, worked) => lessons.fixes({ command: failed }, worked);
  assert.ok(pair('npm test', 'pnpm test'));
  assert.ok(pair('npm run build', 'yarn build'));
  assert.ok(pair('npm test', 'NODE_ENV=test npm test'));
  assert.ok(pair('npx jest src', 'cd . && pnpm exec jest src'));
  assert.ok(pair('pytest -q', 'python3 -m pytest -q'));
  assert.ok(pair('npm test 2>&1 | tail -30', 'pnpm test 2>&1 | tail -30'), 'whatever the output is piped into does not matter');
  assert.ok(pair('npm test', 'pnpm test; echo "exit=$?"'));
  assert.strictEqual(lessons.tidy('cd app && npm test 2>&1 | tail -30'), 'npm test');
  assert.strictEqual(lessons.tidy('npm ci && npm test > out.log'), 'npm ci && npm test');
  assert.ok(!pair('npm test', 'npm test'), 'the same command again is not a fix');
  assert.ok(!pair('npm test | tail', 'npm test 2>&1 | head'), 'nor is the same command piped differently');
  assert.ok(!pair('npm test', 'pnpm build'));
  assert.ok(!pair('npm test', 'ls'));
  assert.ok(!pair('ls missing-dir', 'ls'));
  const regex = new RegExp(lessons.commandRegex('npm test -- --watch'));
  for (const hit of ['npm test', 'npm  test --watch', 'cd app && npm test']) assert.ok(regex.test(hit), hit);
  for (const miss of ['pnpm test', 'npm testing', 'npm run build', 'echo npm test']) assert.ok(!regex.test(miss), miss);
});

test('the first error line is the error, not npm echoing the script', () => {
  const out = "Exit code 1\n\n> shop@ test\n> node -e \"console.error('ERR_NEEDS_STAGING: no database'); process.exit(1)\"\n\nERR_NEEDS_STAGING: no database";
  assert.strictEqual(lessons.firstErrorLine(out), 'ERR_NEEDS_STAGING: no database');
  assert.strictEqual(lessons.firstErrorLine('Exit code 2'), 'no output');
});

test('job 4: a failure is noted in the session only; the fix that follows becomes a lesson', (t) => {
  const { project, open } = setup(t);
  const s = open();
  const before = allFiles(project).sort();

  const failed = s.fails('npm test');
  assert.match(failed.context, /^\[nsit\] `npm test` failed with: ERR_WRONG_PACKAGE_MANAGER: this project uses pnpm\. Run: pnpm test\./);
  assert.deepStrictEqual(allFiles(project).sort(), before, 'a failure alone writes nothing into the project');
  assert.strictEqual(s.fails('npm test').stdout, '', 'the same failure is not announced twice');

  assert.strictEqual(s.works('git status').stdout, '', 'an unrelated command is not a fix');
  const fixed = s.works('pnpm test');
  assert.match(fixed.context, /^\[nsit\] Lesson kept for later sessions, from the failure and the fix just seen:/);

  const [lesson, ...rest] = record.readAll(project);
  assert.deepStrictEqual(rest, []);
  assert.strictEqual(lesson.rule, 'Use `pnpm test`, not `npm test`.');
  assert.strictEqual(lesson.why, 'The project uses pnpm. `npm test` failed with "ERR_WRONG_PACKAGE_MANAGER: this project uses pnpm. Run: pnpm test" and `pnpm test` worked');
  assert.deepStrictEqual([lesson.kind, lesson.status, lesson.said_by, lesson.source], ['lesson', 'active', 'observed-failure', 'npm test']);
  assert.match(lesson.date, /^\d{4}-\d{2}-\d{2}$/);
  assert.deepStrictEqual(lesson.applies_to, ['all']);
  assert.match(fs.readFileSync(path.join(project, 'CLAUDE.md'), 'utf8'), /^- Use `pnpm test`, not `npm test`\. Why: The project uses pnpm\./m);

  assert.strictEqual(s.works('pnpm test').stdout, '', 'the lesson is kept once');
  assert.strictEqual(record.readAll(project).length, 1);
});

test('job 4: the next session is stopped before it makes the same mistake, and blocked if it insists', (t) => {
  const { project, open } = setup(t);
  const first = open();
  first.fails('npm test');
  first.works('pnpm test');

  const next = open();
  assert.strictEqual(next.tries('pnpm test').stdout, '');
  const reminder = denied(next.tries('npm test'));
  assert.match(reminder, /^\[nsit\] Not run: this action goes against a rule of this project\./);
  assert.ok(reminder.includes('Use `pnpm test`, not `npm test`.') && reminder.includes('The project uses pnpm.'));
  assert.ok(reminder.includes('Said by a failed command on '), 'says where the lesson came from');
  assert.match(denied(next.tries('npm test -- --watch')), /^\[nsit\] Blocked\./);
  assert.strictEqual(record.readAll(project)[0].enforce, 'block');
});

test('a fix only counts within the next five commands, and routine failures are not noted', (t) => {
  const { project, open } = setup(t);
  const s = open();
  s.fails('npm test');
  for (let i = 0; i < 5; i++) s.works(`echo ${i}`);
  assert.strictEqual(s.works('pnpm test').stdout, '');
  assert.deepStrictEqual(record.readAll(project), []);

  const other = open();
  for (const routine of ['grep -r TODO src', 'ls missing-dir', 'test -f nope.txt', 'git diff --exit-code']) {
    assert.strictEqual(other.fails(routine, 'Exit code 1').stdout, '', routine);
  }
  assert.deepStrictEqual(other.stateFiles(), []);
});

test('secrets in a failing command, in its output and in the environment are not kept anywhere', (t) => {
  const { project, open } = setup(t);
  const s = open();
  const env = { MY_SERVICE_TOKEN: secrets.exportedSecret };
  const command = `API_KEY=${secrets.anthropicKey} npm run deploy -- --token ${secrets.githubToken} --db ${secrets.url()}`;
  const error = `Exit code 1\nError: request to ${secrets.url()} failed, token ${secrets.envSecret} rejected (${secrets.exportedSecret})\n${secrets.pem()}\nAuthorization: ${secrets.bearer}`;
  const failed = s.fails(command, error, env);
  assert.match(failed.context, /^\[nsit\] /);
  const fixed = runHook('PostToolUse', recordedInput('post-bash', { project, session: s.session,
    change: { tool_input: { command: command.replace('npm run deploy', 'pnpm run deploy') } } }), { env });

  assert.strictEqual(record.readAll(project).length, 1, 'the lesson was still kept');
  assert.ok(s.stateFiles().length > 0);
  assert.deepStrictEqual(findLeaks(project, s.stateFiles()), []);
  for (const [name, value] of Object.entries(secrets)) {
    const needle = typeof value === 'function' ? value.call(secrets) : value;
    assert.ok(!failed.stdout.includes(needle) && !fixed.stdout.includes(needle), `${name} in hook output`);
  }
});

test('job 4: a failure hidden behind a pipe is still a failure, and its fix still a lesson', (t) => {
  const { project, open } = setup(t);
  const s = open();
  const piped = (command, stdout) => runHook('PostToolUse', recordedInput('post-bash', { project, session: s.session,
    change: { tool_input: { command }, tool_response: { stdout, stderr: '' } } }));

  const failed = piped('npm test 2>&1 | tail -30', '> test\n> node scripts/only-pnpm.js && node --test test/invoice.test.js\n\nERR_WRONG_PACKAGE_MANAGER: this project uses pnpm. Run: pnpm test');
  assert.match(failed.context, /^\[nsit\] `npm test` failed with: ERR_WRONG_PACKAGE_MANAGER: this project uses pnpm\. Run: pnpm test\./);
  assert.deepStrictEqual(record.readAll(project), []);

  assert.match(piped('pnpm test 2>&1 | tail -30', 'ERR_PNPM_NO_SCRIPT Missing script: test').context, /`pnpm test` failed with/, 'a second quiet failure is noted, not paired');
  assert.deepStrictEqual(record.readAll(project), []);
  const fixed = piped('pnpm test 2>&1 | tail -30', '# tests 1\n# pass 1\n# fail 0');
  assert.match(fixed.context, /^\[nsit\] Lesson kept/);
  assert.strictEqual(record.readAll(project)[0].rule, 'Use `pnpm test`, not `npm test`.');

  // Output that merely mentions an error word, from a command that hides nothing, is not a failure.
  const other = open();
  assert.strictEqual(runHook('PostToolUse', recordedInput('post-bash', { project, session: other.session,
    change: { tool_input: { command: 'cat notes.txt' }, tool_response: { stdout: 'Error: this is just text', stderr: '' } } })).stdout, '');
});

test('job 4: when the fix is a different command, Claude is asked once at the end of the turn whether it is a lesson', (t) => {
  const { project, open } = setup(t);
  const s = open();
  const stop = (change) => runHook('Stop', recordedInput(change ? 'stop-active' : 'stop', { project, session: s.session }));
  s.fails('npm test', 'Exit code 1\nERR_NEEDS_STAGING: the full suite needs the staging database. Run the unit tests with: npm run test:unit');
  assert.strictEqual(s.works('git status').stdout, '');
  assert.strictEqual(s.works('npm run test:unit').stdout, '', 'a different command is not kept without asking');
  assert.deepStrictEqual(record.readAll(project), []);

  const asked = stop();
  assert.strictEqual(asked.json.decision, 'block');
  assert.match(asked.json.reason, /^\[nsit\] In this turn `npm test` failed with: ERR_NEEDS_STAGING: [^\n]*\. Later `npm run test:unit` worked\./);
  // The command it offers is one the plugin approves by itself.
  const offered = asked.json.reason.match(/nsit record --kind lesson .*--command-regex '[^']*'/)[0].replace('<what the failure showed>', 'The full suite needs the staging database.');
  assert.ok(isRecorderCommand(offered), offered);
  assert.strictEqual(stop().stdout, '', 'asked once');

  // Recorded as offered, it replaces the line in CLAUDE.md that still said to run npm test.
  runHook('SessionStart', recordedInput('session-start', { project, session: newSession() }));
  const saved = runNsit(project, ['record', '--kind', 'lesson', '--said-by', 'observed-failure', '--source', 'npm test',
    '--rule', 'Use `npm run test:unit`, not `npm test`.', '--why', 'The full suite needs the staging database.', '--command-regex', '(^|[;&|]\\s*)npm\\s+test(\\s|$)']);
  assert.strictEqual(saved.code, 0, saved.out);
  const md = fs.readFileSync(path.join(project, 'CLAUDE.md'), 'utf8');
  assert.ok(md.includes('- Use `npm run test:unit`, not `npm test`.') && !md.includes('Run tests with `npm test`'), md);
  const next = open();
  assert.ok(denied(next.tries('npm test')));
  assert.strictEqual(next.tries('npm run test:unit').stdout, '');
});

test('job 4: a lesson Claude words in its own way still replaces the line that named the failed command', (t) => {
  const { project, open } = setup(t);
  runHook('SessionStart', recordedInput('session-start', { project, session: newSession() }));
  const saved = runNsit(project, ['record', '--kind', 'lesson', '--said-by', 'observed-failure', '--source', 'npm test',
    '--rule', 'Run the unit tests with `npm run test:unit`.', '--why', '`npm test` needs the staging database and fails locally.']);
  assert.strictEqual(saved.code, 0, saved.out);
  const md = fs.readFileSync(path.join(project, 'CLAUDE.md'), 'utf8');
  assert.ok(md.includes('- Run the unit tests with `npm run test:unit`.') && !md.includes('Run tests with `npm test`'), md);
  assert.strictEqual(md.split('\n').filter((l) => /test/.test(l)).length, 1, 'one line about the tests');
  // A turn in which nothing related worked afterwards is not asked about.
  const s = open();
  s.fails('npm run deploy', 'Exit code 1\nError: no credentials');
  s.works('git status');
  assert.strictEqual(runHook('Stop', recordedInput('stop', { project, session: s.session })).stdout, '');
});
