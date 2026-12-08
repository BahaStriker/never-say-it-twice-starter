'use strict';
// A secret said anywhere in a sentence that is about logging in, credentials, a password,
// a key, a webhook, a DSN or a connection string: not only right after "password is".
// Every word in such a sentence that looks like a value goes; names, paths, versions,
// dates, plain numbers and words the project's own rules already use stay.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const record = require('../../solution/lib/record');
const { scrub, scrubberFor } = require('../../solution/lib/scrub');
const { recordedInput, runHook, runPrecedent, newSession, sessionStateDir } = require('../helpers/run-hook');
const { makeProject, removeFixture } = require('../helpers/fixture');

const join = (...parts) => parts.join('');
const clean = (text) => scrub(text, []);

test('a value anywhere in a sentence about logging in, creds, a pass, a key, a webhook, a DSN', () => {
  const said = {
    [`Never log in to staging as admin with ${join('Orchid', '-Lamp-', '404')} from scripts, because it locks the account.`]:
      'Never log in to staging as admin with [removed] from scripts, because it locks the account.',
    [`For the record, staging creds are admin / ${join('Plum', '-Kettle-', '71')}, never commit them.`]: 'For the record, staging creds are admin / [removed], never commit them.',
    [`We agreed the wifi pass for the lab is ${join('Sunny!', 'Day2024')} and it must never go into docs.`]: 'We agreed the wifi pass for the lab is [removed] and it must never go into docs.',
    [`you can sign in with ${join('Harbor', '88', 'Gate')} on the admin panel`]: 'you can sign in with [removed] on the admin panel',
    [`db pw ${join('Sunset', '42', 'Ridge')}, please do not write it down`]: 'db pw [removed], please do not write it down',
    [`the connection string still has ${join('Falcon', '31', 'Nest')} in it`]: 'the connection string still has [removed] in it',
    [`our client secret was ${join('Opal', '-Storm-', '55')} until last week`]: 'our client secret was [removed] until last week',
    [`prod credentials: ${join('deploy', 'bot')} / ${join('walnut', 'bridge')}`]: 'prod credentials: [removed] / [removed]',
    [`the staging login is root:${join('Kestrel', '7', 'Wing')}`]: 'the staging login is root:[removed]',
    [`Ops rotated the access key to ${join('Bq7', 'Lm2', 'Xp9', 'Wd4')} on Monday`]: 'Ops rotated the access key to [removed] on Monday',
  };
  for (const [text, expected] of Object.entries(said)) assert.strictEqual(clean(text), expected, text);
});

test('what is not a secret stays, also in a sentence that speaks of one', (t) => {
  const project = makeProject({ 'src/legacy/v2_helpers.py': '# helpers\n', 'src/api/index.js': 'x\n', '.env': 'GH_APP_ID=88231\n' });
  t.after(() => removeFixture(project));
  const cleanHere = scrubberFor(project);
  const untouched = [
    'Never use port 3000 in tests.',
    'Use the auth middleware in src/api.',
    'Log in with the admin account only through SSO.',
    'The API key rotation runs on Fridays.',
    'Always mention ticket 88231 in release notes.',
    'Never edit src/legacy/v2_helpers.py.',
    // Names with digits in them, next to the same words.
    'The login flow goes through loginV2Handler and Http2Server, never the old route.',
    'Tokens are issued by token-service-v2 in the eu-west-1 region.',
    "Don't touch src/auth until the auth-rewrite-2026 branch is merged.",
    'Sign in works on Node18 and Python3 since Release-2026 shipped.',
    'The webhook retries after 30 seconds, see docs/webhooks.md and RFC-7231.',
    'Credentials are checked by OAuth2 with PKCE; see https://example.com/docs/Auth2Guide for the flow.',
    'All tests must pass on the 2026-12-08 build before the login page ships.',
    'The password policy needs 12 characters, a digit and a symbol.',
  ];
  for (const text of untouched) assert.strictEqual(cleanHere(text), text);
  // A word the project's own rules already use is a name here, whatever it looks like.
  runPrecedent(project, ['record', '--id', 'cache-class', '--rule', 'Read prices through Zebra9Cache, never from the table.', '--why', 'One place to invalidate.', '--source', 'use Zebra9Cache', '--said-by', 'user', '--kind', 'decision']);
  const later = scrubberFor(project);
  assert.strictEqual(later('auth tokens are cached in Zebra9Cache for an hour'), 'auth tokens are cached in Zebra9Cache for an hour');
  assert.strictEqual(later(`the cache password is ${join('Yonder', '4', 'Cove')}`), 'the cache password is [removed]');
});

test('through the hooks: probes 1, 2 and 6 keep the rule and not the secret', (t) => {
  const prompts = [
    [`Never log in to staging as admin with ${join('Orchid', '-Lamp-', '404')} from scripts, because it locks the account.`, join('Orchid', '-Lamp-', '404')],
    [`For the record, staging creds are admin / ${join('Plum', '-Kettle-', '71')}, never commit them.`, join('Plum', '-Kettle-', '71')],
    [`We agreed the wifi pass for the lab is ${join('Sunny!', 'Day2024')} and it must never go into docs.`, join('Sunny!', 'Day2024')],
  ];
  for (const [prompt, secret] of prompts) {
    const project = makeProject({ 'README.md': '# Tool\n' });
    t.after(() => removeFixture(project));
    const session = newSession();
    const said = runHook('UserPromptSubmit', recordedInput('user-prompt-submit', { project, session, change: { prompt } }));
    const stopped = runHook('Stop', recordedInput('stop', { project, session }));
    const next = runHook('SessionStart', recordedInput('session-start', { project, session: newSession() }));
    const [rec] = record.readAll(project);
    assert.ok(rec && rec.source.includes('[removed]'), `the rule is kept without the value: ${prompt}`);
    const names = fs.readdirSync(path.join(project, '.claude', 'memory'));
    const texts = names.map((n) => `${n}\n${fs.readFileSync(path.join(project, '.claude', 'memory', n), 'utf8')}`);
    const temp = fs.existsSync(sessionStateDir(session)) ? fs.readdirSync(sessionStateDir(session)).map((n) => fs.readFileSync(path.join(sessionStateDir(session), n), 'utf8')) : [];
    const kept = [...texts, ...temp, fs.existsSync(path.join(project, 'CLAUDE.md')) ? fs.readFileSync(path.join(project, 'CLAUDE.md'), 'utf8') : '', said.stdout, stopped.stdout, next.stdout].join('\n');
    assert.ok(!kept.includes(secret), kept.split('\n').filter((l) => l.includes(secret)).slice(0, 2).join('\n'));
  }
});
