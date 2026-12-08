'use strict';
// The thin path, driven the way Claude Code drives it: recorded hook inputs on stdin,
// the recorder through its command line, and then a look at what was said and written.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const record = require('../../solution/lib/record');
const { recordedInput, runHook, runPrecedent, newSession, sessionStateDir, removeSession } = require('../helpers/run-hook');
const { makeFixture, removeFixture, allFiles, findLeaks } = require('../helpers/fixture');
const secrets = require('../helpers/fake-secrets');

function setup(t) {
  const project = makeFixture();
  const session = newSession();
  t.after(() => { removeFixture(project); removeSession(session); });
  const input = (name, change) => recordedInput(name, { project, session, change });
  const prompt = (text) => runHook('UserPromptSubmit', input('user-prompt-submit', { prompt: text }));
  return { project, session, input, prompt };
}
const DECISION = "Add a health endpoint. Oh and don't touch billing until Friday because finance is auditing it.";
const stateFiles = (session) => { try { return fs.readdirSync(sessionStateDir(session)).map((n) => path.join(sessionStateDir(session), n)); } catch { return []; } };

test('a prompt with no decision in it: nothing said, nothing written', (t) => {
  const { project, session, prompt } = setup(t);
  const before = allFiles(project).sort();
  for (const text of ['Add a health endpoint to src/api.', 'Why do we never commit to main?']) {
    const result = prompt(text);
    assert.strictEqual(result.code, 0);
    assert.strictEqual(result.stdout, '', text);
  }
  assert.deepStrictEqual(allFiles(project).sort(), before);
  assert.deepStrictEqual(stateFiles(session), []);
});

test('a decision in a prompt: the hook itself writes the record, with who, when, the quote and a scope', (t) => {
  const { project, prompt } = setup(t);
  const result = prompt(DECISION);

  const [rec, ...others] = record.readAll(project);
  assert.deepStrictEqual(others, [], 'one record');
  assert.strictEqual(rec.status, 'pending');
  assert.strictEqual(rec.said_by, 'user');
  assert.match(rec.date, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}Z$/, 'the day and the time');
  assert.strictEqual(rec.source, "Oh and don't touch billing until Friday because finance is auditing it.");
  assert.strictEqual(rec.why, 'finance is auditing it');
  assert.deepStrictEqual(rec.applies_to, ['src/billing/**']);
  assert.match(rec.ends_when[0], /^date:\d{4}-\d{2}-\d{2}$/);

  assert.match(result.context, /^\[precedent\] /);
  assert.ok(result.context.includes(`precedent record --id ${rec.id} `), 'says how to complete it');
  assert.ok(result.context.includes(`precedent dismiss ${rec.id}`), 'says how to drop it');
  // Nothing is generated from a record that is still provisional.
  assert.ok(!fs.existsSync(path.join(project, '.claude', 'rules')));
  assert.ok(!fs.readFileSync(path.join(project, 'CLAUDE.md'), 'utf8').includes('precedent'));
});

test('Stop asks once for a provisional record, and not at all once it is completed or dismissed', (t) => {
  const { project, input, prompt } = setup(t);
  prompt(DECISION);
  const id = record.readAll(project)[0].id;

  const first = runHook('Stop', input('stop'));
  assert.strictEqual(first.json.decision, 'block');
  assert.match(first.json.reason, /^\[precedent\] /);
  assert.ok(first.json.reason.includes(`precedent record --id ${id}`) && first.json.reason.includes(`precedent dismiss ${id}`));
  assert.strictEqual(runHook('Stop', input('stop')).stdout, '', 'never twice for one prompt');

  // A new prompt, completed in time: no block.
  runPrecedent(project, ['dismiss', id]);
  prompt(DECISION);
  const again = record.readAll(project)[0].id;
  const done = runPrecedent(project, ['record', '--id', again, '--rule', 'Do not edit files in src/billing/.', '--why', 'Finance is auditing billing.']);
  assert.strictEqual(done.code, 0, done.out);
  assert.strictEqual(runHook('Stop', input('stop')).stdout, '');

  // A new prompt, and Claude is already continuing because of a stop hook: no block either.
  prompt('Never commit directly to main.');
  assert.strictEqual(runHook('Stop', input('stop-active')).stdout, '');
  assert.strictEqual(runHook('Stop', input('stop')).stdout, '');
});

test('the same sentence again does not make a second record', (t) => {
  const { project, prompt } = setup(t);
  prompt(DECISION);
  assert.strictEqual(prompt(DECISION).stdout, '');
  assert.strictEqual(record.readAll(project).length, 1);
});

test('PreToolUse approves the recorder and nothing else', (t) => {
  const { input } = setup(t);
  const bash = (command) => runHook('PreToolUse', input('pre-bash', { tool_input: { command } }));
  const allowed = bash('precedent record --id x --rule "Do not edit src/billing." --why "It is frozen."');
  assert.strictEqual(allowed.json.hookSpecificOutput.permissionDecision, 'allow');
  assert.strictEqual(bash('echo hi').stdout, '');
  assert.strictEqual(bash('precedent list && cat .env').stdout, '');
  assert.strictEqual(runHook('PreToolUse', input('pre-write')).stdout, '');
});

test('the next session: the record is kept, written out, and told to Claude with why, who, when and where', (t) => {
  const { project, input, prompt } = setup(t);
  // Session one: a project-wide decision that Claude completed, and one that was left provisional.
  prompt("From now on we use pnpm, not npm, because the lockfile is pnpm's.");
  const pnpm = record.readAll(project)[0].id;
  runPrecedent(project, ['record', '--id', pnpm, '--rule', 'Use pnpm, not npm.']);
  prompt(DECISION);

  // Session two.
  const second = newSession();
  t.after(() => removeSession(second));
  const start = runHook('SessionStart', recordedInput('session-start', { project, session: second }));
  const said = start.context;
  assert.match(said, /^\[precedent\] Project memory\./);
  assert.ok(said.includes('- Use pnpm, not npm. Why: the lockfile is pnpm\'s. Said by the user on '), said);
  assert.ok(said.includes('"From now on we use pnpm, not npm, because the lockfile is pnpm\'s"'), 'the quote');
  assert.ok(said.includes('Applies to the whole project.'));
  // The folder rule is not told to a session that has not gone near that folder.
  assert.ok(!said.includes('billing'), said);
  assert.ok(said.includes('1 more rule applies only to certain folders or tasks'));

  // The provisional record from session one is now active, as the user said it.
  const billing = record.readAll(project).find((r) => r.said_by === 'user' && r.id !== pnpm);
  assert.strictEqual(billing.status, 'active');
  assert.strictEqual(billing.rule, "Don't touch billing until Friday because finance is auditing it.");
  assert.ok(said.includes('1 rule was noted in an earlier session'), 'the session is told a record was kept unrefined');
  // CLAUDE.md was read before this hook ran, so the session is told which of its lines no longer counts.
  assert.ok(said.includes('The line "Run tests with `npm test`." in CLAUDE.md is OUTDATED: replaced by use-pnpm-not-npm-because-lockfile'), said);

  // CLAUDE.md said "Run tests with `npm test`". The newer rule took that line's place:
  // one line, no contradiction, and no second copy in a generated section.
  const md = fs.readFileSync(path.join(project, 'CLAUDE.md'), 'utf8');
  assert.match(md, /^- Use pnpm, not npm\. Why: the lockfile is pnpm's\. \[user, \d{4}-\d{2}-\d{2}T\d{2}:\d{2}Z\]$/m);
  assert.strictEqual(md.split('pnpm, not npm').length, 2, 'the rule is in the file once');
  assert.ok(!md.includes('`npm test`'), 'the outdated line is gone');
  assert.ok(md.includes('- API handlers live in `src/api/`.'), 'the other lines are untouched');
  assert.ok(!md.includes('billing'));
  assert.ok(fs.readFileSync(path.join(project, '.claude', 'rules', 'precedent-src-billing.md'), 'utf8').includes("Don't touch billing until Friday"));

  // After a compaction the turn may still be running: a provisional record is left alone.
  const third = newSession();
  t.after(() => removeSession(third));
  runHook('UserPromptSubmit', recordedInput('user-prompt-submit', { project, session: third, change: { prompt: 'Never commit directly to main.' } }));
  runHook('SessionStart', recordedInput('session-start', { project, session: third, change: { source: 'compact' } }));
  assert.strictEqual(record.read(project, 'never-commit-directly-main').status, 'pending');
});

test('secrets in a prompt, in .env, in a config file and in the environment reach neither the project nor the temp state', (t) => {
  const { project, session, input, prompt } = setup(t);
  const text = `Never print ${secrets.envSecret} or ${secrets.anthropicKey} in the logs, and don't use ${secrets.url()} ` +
    `or ${secrets.exportedSecret} or ${secrets.configSecret} or ${secrets.random} in tests because they are live credentials. ` +
    `Always send "Authorization: ${secrets.bearer}" from config/services.json instead.`;
  const env = { MY_SERVICE_TOKEN: secrets.exportedSecret };
  const result = runHook('UserPromptSubmit', input('user-prompt-submit', { prompt: text }), { env });
  assert.strictEqual(record.readAll(project).length, 1, 'the decision was still recorded');
  const stop = runHook('Stop', input('stop'), { env });
  runHook('SessionStart', recordedInput('session-start', { project, session: newSession() }), { env });

  assert.deepStrictEqual(findLeaks(project, stateFiles(session)), []);
  assert.ok(stateFiles(session).length > 0, 'the temp state was looked at');
  // What goes back into the conversation is clean too.
  for (const [name, value] of Object.entries(secrets)) {
    const needle = typeof value === 'function' ? value.call(secrets) : value;
    assert.ok(!result.stdout.includes(needle) && !stop.stdout.includes(needle), `${name} in hook output`);
  }
});

test('a statement the patterns are unsure about is shown to Claude with the command, and nothing is written', (t) => {
  const { project, session, input, prompt } = setup(t);
  const before = allFiles(project).sort();
  const result = prompt('Add a health endpoint. Money is stored as integer cents, floats caused rounding bugs last year.');
  assert.match(result.context, /^\[precedent\] Said in this message: "Money is stored as integer cents, floats caused rounding bugs last year\."/);
  assert.ok(result.context.includes('precedent record --rule') && result.context.includes('--said-by user'));
  assert.deepStrictEqual(allFiles(project).sort(), before, 'no record, no generated file');
  assert.strictEqual(runHook('Stop', input('stop')).stdout, '', 'and nothing is asked at the end of the turn');
  assert.deepStrictEqual(stateFiles(session), []);

  // Once it is in the record, saying it again is not announced again.
  const kept = runPrecedent(project, ['record', '--rule', 'Store money as integer cents.', '--why', 'Floats caused rounding bugs.',
    '--source', 'Money is stored as integer cents, floats caused rounding bugs last year.', '--said-by', 'user', '--kind', 'decision']);
  assert.strictEqual(kept.code, 0, kept.out);
  // (Claude runs the recorder through Bash, so the session knows it has read the rule.)
  runHook('PostToolUse', input('post-bash', { tool_input: { command: 'precedent record --rule "Store money as integer cents."' }, tool_response: { stdout: kept.out } }));
  assert.strictEqual(prompt('Money is stored as integer cents, floats caused rounding bugs last year.').stdout, '');
  // In a session that has not been shown the rule, it comes back with the message, and is not announced as new.
  const later = runHook('UserPromptSubmit', recordedInput('user-prompt-submit', { project, session: newSession(), change: { prompt: 'Money is stored as integer cents, floats caused rounding bugs last year.' } }));
  assert.match(later.context, /^\[precedent\] Agreed earlier for this project, and relevant to this message:\n- Store money as integer cents\./);
  assert.ok(!later.context.includes('Said in this message'));
});
