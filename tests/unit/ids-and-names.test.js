'use strict';
// The scrubber must not eat what is not a secret: the plugin's own ids (which are file
// names, and which the hooks hand to Claude in commands), and the names a rule is about
// (a branch, an identifier), even when the sentence speaks of tokens, keys or auth.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const record = require('../../solution/lib/record');
const { scrub } = require('../../solution/lib/scrub');
const { recordedInput, runHook, runPrecedent, newSession } = require('../helpers/run-hook');
const { makeProject, removeFixture, gitIn } = require('../helpers/fixture');

function setup(t) {
  const project = makeProject({ 'src/auth/session.js': 'exports.start = () => ({});\n', 'README.md': '# Shop\n' });
  t.after(() => removeFixture(project));
  const session = newSession();
  const hook = (event, name, change) => runHook(event, recordedInput(name, { project, session, change }));
  const files = () => fs.readdirSync(path.join(project, '.claude', 'memory')).filter((n) => n.endsWith('.md') && n !== 'INDEX.md');
  return { project, hook, files };
}

test('a rule about tokens with a number in it keeps a usable id, in its file, its file name and the hook\'s message', (t) => {
  const { project, hook, files } = setup(t);
  const said = hook('UserPromptSubmit', 'user-prompt-submit', { prompt: 'From now on session tokens expire after 15 minutes, security asked for it.' });
  const [name] = files();
  const id = name.replace(/\.md$/, '');
  const text = fs.readFileSync(path.join(project, '.claude', 'memory', name), 'utf8');
  assert.match(id, /^[a-z0-9-]+$/);
  assert.ok(text.includes(`\nid: ${id}\n`), text.slice(0, 200));
  assert.ok(said.context.includes(`precedent record --id ${id} `) && !said.context.includes('--id [removed]'), said.context);
  // Completing it does not rename it, however often it is written.
  for (let i = 0; i < 3; i++) assert.strictEqual(runPrecedent(project, ['record', '--id', id, '--why', `Security asked for it (${i}).`]).code, 0);
  assert.deepStrictEqual(files(), [name]);
  const index = fs.readFileSync(path.join(project, '.claude', 'memory', 'INDEX.md'), 'utf8');
  assert.ok(index.includes('session tokens expire after 15 minutes') && !index.includes('[removed]'), index);
  const told = runHook('SessionStart', recordedInput('session-start', { project, session: newSession() })).context;
  assert.ok(told.includes(`(id: ${id})`), told);
});

test('an id given by hand that names a kind of secret and a number is fine when it is not a value; written twice, it stays', (t) => {
  const { project, files } = setup(t);
  for (let i = 0; i < 2; i++) {
    const out = runPrecedent(project, ['record', '--id', 'api-key-rotation-2', '--rule', 'Rotate API keys every 90 days.', '--why', `Policy (${i}).`, '--source', 'rotate keys every 90 days', '--said-by', 'user', '--kind', 'decision']);
    assert.strictEqual(out.code, 0, out.out);
  }
  assert.deepStrictEqual(files(), ['api-key-rotation-2.md']);
  assert.strictEqual(record.read(project, 'api-key-rotation-2').why, 'Policy (1).');
});

test('names in a rule about auth, tokens or keys stay: a branch, an identifier, a version', (t) => {
  const { project, hook } = setup(t);
  gitIn(project, 'branch', 'auth-rewrite-2026');
  hook('UserPromptSubmit', 'user-prompt-submit', { prompt: "Don't touch src/auth until the auth-rewrite-2026 branch is merged, it replaces the session code." });
  const [rec] = record.readAll(project);
  assert.deepStrictEqual(rec.ends_when, ['branch-merged:auth-rewrite-2026']);
  assert.ok(rec.source.includes('auth-rewrite-2026'), rec.source);
  const clean = (text) => scrub(text, []);
  for (const text of [
    'The auth flow goes through loginV2Handler and never through the old route.',
    'Tokens are issued by token-service-v2 in the eu-west-1 region.',
    'The release-2026-12 branch holds the key rotation work.',
    'API keys are checked in step-3 of the build-and-deploy-2 pipeline.',
    'Use the oauth2-proxy sidecar for auth, version 7.5.1.',
  ]) assert.strictEqual(clean(text), text);
});

test('a line of CLAUDE.md is not rewritten for a move that is not committed', (t) => {
  const project = makeProject({ 'src/old_helpers.js': 'exports.format = (d) => d.toISOString();\n', 'CLAUDE.md': '# Tool\n\n- Format dates with the helpers in `src/old_helpers.js`.\n- Keep handlers small.\n' });
  t.after(() => removeFixture(project));
  const own = fs.readFileSync(path.join(project, 'CLAUDE.md'), 'utf8');
  const start = () => runHook('SessionStart', recordedInput('session-start', { project, session: newSession() })).context;
  const md = () => fs.readFileSync(path.join(project, 'CLAUDE.md'), 'utf8');
  start();
  fs.renameSync(path.join(project, 'src/old_helpers.js'), path.join(project, 'src/dates.js'));
  assert.ok(start().includes('moved to `src/dates.js`'), 'the session is told where it went');
  assert.strictEqual(md(), own, 'the line stays while the move is not committed');
  // Moved back: nothing names a path that does not exist.
  fs.renameSync(path.join(project, 'src/dates.js'), path.join(project, 'src/old_helpers.js'));
  start();
  assert.strictEqual(md(), own);
  assert.ok(record.readAll(project).every((r) => r.status === 'active'));
  // Committed, the line follows, as before.
  gitIn(project, 'mv', 'src/old_helpers.js', 'src/dates.js');
  gitIn(project, 'commit', '-q', '-m', 'Rename the date helpers');
  start();
  assert.ok(md().includes('- Format dates with the helpers in `src/dates.js`.'), md());
});
