'use strict';
// A secret said in words. "The staging password, it is Hunter-Blue-88 by the way" has no
// shape a scanner knows, and a four-digit PIN from .env is too short to look random. Both
// must stay out of everything the plugin keeps: rule files, their names and ids, INDEX.md,
// CLAUDE.md, the rules files, the session's temp state, and what the hooks say.
//
// (The values are put together from pieces, like every made-up secret in these tests.)
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const record = require('../../solution/lib/record');
const { scrub, scrubberFor } = require('../../solution/lib/scrub');
const { recordedInput, runHook, runPrecedent, newSession, sessionStateDir } = require('../helpers/run-hook');
const { makeProject, removeFixture } = require('../helpers/fixture');

const join = (...parts) => parts.join('');
const PASSWORD = join('Hunter', '-Blue', '-88');
const PIN = join('77', '31');
const TOKEN = join('tok_', 'live_', '9f8e7d', '6c5b4a');

// Every file under a folder, with its path: names are looked at as well as contents.
function everything(dir) {
  const out = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, e.name);
      if (e.isDirectory()) { if (e.name !== '.git') walk(full); } else if (path.relative(dir, full) !== '.env') out.push(`${path.relative(dir, full)}\n${fs.readFileSync(full, 'utf8')}`);
    }
  };
  if (fs.existsSync(dir)) walk(dir);
  return out;
}

function setup(t) {
  const project = makeProject({ '.env': `DB_PIN=${PIN}\nAPI_TOKEN=${TOKEN}\n`, 'README.md': '# Tool\n', 'src/api/index.js': 'exports.ok = true;\n' });
  t.after(() => removeFixture(project));
  const session = newSession();
  const input = (name, change) => recordedInput(name, { project, session, change });
  // The prompt, then the end of the turn, then a new session: by then the record is a
  // rule, and CLAUDE.md, the rules files and INDEX.md are written from it.
  const say = (prompt) => {
    const said = runHook('UserPromptSubmit', input('user-prompt-submit', { prompt }));
    const stopped = runHook('Stop', input('stop'));
    const next = runHook('SessionStart', recordedInput('session-start', { project, session: newSession() }));
    return { said, heard: [said.stdout, stopped.stdout, next.stdout].join('\n') };
  };
  const kept = () => [...everything(project), ...everything(sessionStateDir(session))].join('\n');
  return { project, session, say, kept };
}

test('"the staging password, it is ..." is kept without the password: in no file, no file name, no id, no message', (t) => {
  const { project, say, kept } = setup(t);
  const { heard } = say(`Never commit the staging password, it is ${PASSWORD} by the way, because it is shared with QA.`);
  const [rec] = record.readAll(project);
  assert.ok(rec, 'the rule itself is kept');
  assert.ok(!kept().includes(PASSWORD), 'not in any file or file name');
  assert.ok(!heard.includes(PASSWORD), 'not in anything a hook says');
  assert.ok(!rec.id.toLowerCase().includes('hunter'), rec.id);
  // Only the value is gone; the sentence stays readable.
  assert.strictEqual(rec.source, 'Never commit the staging password, it is [removed] by the way, because it is shared with QA.');
  assert.ok(fs.readFileSync(path.join(project, '.claude', 'memory', 'INDEX.md'), 'utf8').includes('it is [removed] by the way'));
});

test('a short PIN from .env is kept out too, however it is worded', (t) => {
  const { project, say, kept } = setup(t);
  const { heard } = say(`Always use ${PIN} as the DB pin in local scripts, never hardcode it elsewhere.`);
  const [rec] = record.readAll(project);
  assert.ok(rec, 'the rule itself is kept');
  assert.ok(!kept().includes(PIN) && !heard.includes(PIN), kept().split('\n').filter((l) => l.includes(PIN)).join('\n'));
  assert.strictEqual(rec.source, 'Always use [removed] as the DB pin in local scripts, never hardcode it elsewhere.');
});

test('a token from .env stays out, as before', (t) => {
  const { project, say, kept } = setup(t);
  const { heard } = say(`From now on use ${TOKEN} only in the vault, never in code.`);
  assert.ok(record.readAll(project).length === 1);
  assert.ok(!kept().includes(TOKEN) && !heard.includes(TOKEN));
});

test('the recorder keeps a secret out of ids and file names as well', (t) => {
  const { project, kept } = setup(t);
  const one = runPrecedent(project, ['record', '--id', `use-${PIN}-as-db-pin`, '--rule', `Use ${PIN} as the DB pin in local scripts.`, '--why', 'It is the local one.',
    '--source', `use ${PIN} as the db pin`, '--said-by', 'user', '--kind', 'decision']);
  assert.strictEqual(one.code, 0, one.out);
  const two = runPrecedent(project, ['remember', `the deploy password is ${PASSWORD}, never paste it in chat`]);
  assert.strictEqual(two.code, 0, two.out);
  const three = runPrecedent(project, ['record', '--id', `pw-${PASSWORD.toLowerCase()}`, '--rule', 'Rotate the deploy password monthly.', '--why', 'Policy.', '--source', 'rotate it', '--said-by', 'user', '--kind', 'decision']);
  assert.strictEqual(three.code, 0, three.out);
  assert.strictEqual(record.readAll(project).length, 3);
  const all = `${kept()}\n${one.out}\n${two.out}\n${three.out}`;
  assert.ok(!all.includes(PIN) && !all.toLowerCase().includes(PASSWORD.toLowerCase()), all.split('\n').filter((l) => l.includes(PIN) || /hunter/i.test(l)).join('\n'));
});

test('the forms a secret is said in: is, was, it\'s, =, :, and "X as the password"', () => {
  const clean = (text) => scrub(text, []);
  const cases = {
    'the admin password is Tr0ub4dor&3 for now': 'the admin password is [removed] for now',
    'db passwd = s3cr3t!': 'db passwd = [removed]',
    'the passphrase was "correct horse 42"': 'the passphrase was "[removed]"',
    'PIN: 4821': 'PIN: [removed]',
    'our api key it\'s ab12-cd34-ef56, keep it out of logs': 'our api key it\'s [removed], keep it out of logs',
    'the token is `zx81-qq`': 'the token is `[removed]`',
    'the secret is K9!mQ': 'the secret is [removed]',
    'credentials: admin/p4ss': 'credentials: [removed]',
    'the auth for staging is basic-9Zk2': 'the auth for staging is [removed]',
    'use 4821 as the door pin': 'use [removed] as the door pin',
    'the wifi key, it is Blue-Whale-7': 'the wifi key, it is [removed]',
  };
  for (const [said, expected] of Object.entries(cases)) assert.strictEqual(clean(said), expected, said);
});

test('nothing more than the secret is removed', (t) => {
  const { project } = setup(t);
  const clean = scrubberFor(project);
  const untouched = [
    'Never use port 3000 in tests.',
    'Always pin dependencies to exact versions.',
    'The API key rotation runs on Fridays.',
    'Use the auth middleware in src/api.',
    // Words after "is" that are not a value.
    'The token is expired after an hour.',
    'The password is required for every login.',
    'The key is to keep handlers small.',
    'Auth is handled by the middleware in src/api.',
    'The secret is in the vault, never in the repo.',
    'A note on the password: never share it in chat.',
    'The pin is optional on the kiosk screen.',
    'Tag releases as v2.4.1 on 2026-12-08 at 10:31.',
  ];
  for (const sentence of untouched) assert.strictEqual(clean(sentence), sentence);
  // And through the hook: the four sentences of the report are kept as they were written.
  for (const sentence of untouched.slice(0, 4)) {
    const one = makeProject({ '.env': `DB_PIN=${PIN}\n`, 'src/api/index.js': 'exports.ok = true;\n' });
    t.after(() => removeFixture(one));
    const session = newSession();
    const said = runHook('UserPromptSubmit', recordedInput('user-prompt-submit', { project: one, session, change: { prompt: sentence } }));
    const [rec] = record.readAll(one);
    assert.ok(rec ? rec.source === sentence : said.context.includes(`"${sentence}"`), `${sentence}\n${said.context}`);
  }
});

test('.env names that hold a secret: PIN, PWD, AUTH, CREDENTIAL, CERT, however short the value', (t) => {
  const project = makeProject({ '.env': ['DOOR_PIN=42', 'ROOT_PWD=abc', 'BASIC_AUTH=u:p', 'DB_CREDENTIAL=xy9', 'TLS_CERT=q1w2', 'SHIPPING_ZONE=eu1', 'PORT=3000', ''].join('\n'), 'a.txt': 'a\n' });
  t.after(() => removeFixture(project));
  const clean = scrubberFor(project);
  assert.strictEqual(clean('door code 42 opens it; root is abc; auth u:p; db xy9; cert q1w2'), 'door code [removed] opens it; root is [removed]; auth [removed]; db [removed]; cert [removed]');
  // A short value is only removed where it stands alone: not inside a word, a date or a version.
  assert.strictEqual(clean('done on 2026-12-42x, build 142, v1.42.0, at 10:42, zone eu1, port 3000'), 'done on 2026-12-42x, build 142, v1.42.0, at 10:42, zone eu1, port 3000');
});
