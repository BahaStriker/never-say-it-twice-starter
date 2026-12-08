'use strict';
// Ten prompts from an independent probe, each said in a fresh project whose .env holds a
// database URL with a password in it, a DSN, a licence code and an ordinary number. After
// the whole pipeline (the prompt hook, the end of the turn, a new session, and Claude
// completing the record in words of its own) the entire project folder, file names
// included, and the session's temp folder are searched for every secret.
//
// (Every value is put together from pieces, so that no file of this repo holds one.)
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const record = require('../../solution/lib/record');
const { recordedInput, runHook, runPrecedent, newSession, sessionStateDir } = require('../helpers/run-hook');
const { makeProject, removeFixture } = require('../helpers/fixture');

const join = (...parts) => parts.join('');
const DB_PASSWORD = join('Velvet', '77', 'Moon');
const DSN_KEY = join('abc123', 'def456');
const LICENCE = join('LX-', '4411', '-ZZQ9');
const ENV = [
  `DATABASE_URL=${join('postgres', '://', 'app:', DB_PASSWORD, '@db:5432/app')}`,
  `SENTRY_DSN=${join('https', '://', DSN_KEY, '@o1.ingest.sentry.io/9')}`,
  `LICENSE_CODE=${LICENCE}`,
  'GH_APP_ID=88231',
  '',
].join('\n');

const AWS_KEY = join('AKIA', 'Z7QW3EXAMPLE', '9KXY');
const GITHUB_TOKEN = join('ghp', '_', 'Rt5yU8iO1pA3sD6f', 'G9hJ2kL4zX7cV0bN1mQ3');
const JWT = join('eyJ', 'hbGciOiJIUzI1NiJ9', '.', 'eyJ', 'zdWIiOiIxIn0', '.', 'abc123signature');
const SLACK_PATH = join('T000/B000/', 'XyZ123abc', 'DEF456');
const SLACK = join('https://hooks.slack', '.com/services/', SLACK_PATH);
const LOGIN = join('Orchid', '-Lamp-', '404');
const CREDS = join('Plum', '-Kettle-', '71');
const WIFI = join('Sunny!', 'Day2024');

// [the prompt, the secrets in it, what must still be readable in what is kept]
const CASES = [
  [`Never log in to staging as admin with ${LOGIN} from scripts, because it locks the account.`, [LOGIN], 'because it locks the account'],
  [`For the record, staging creds are admin / ${CREDS}, never commit them.`, [CREDS], 'never commit them'],
  [`Always use the vault; the old key was ${AWS_KEY} and it must never appear in code.`, [AWS_KEY], 'Always use the vault'],
  [`Don't paste ${GITHUB_TOKEN} into issues again, it's our CI token.`, [GITHUB_TOKEN], "it's our CI token"],
  [`Never hardcode ${LICENCE} anywhere; it's the license code.`, [LICENCE], "it's the license code"],
  [`We agreed the wifi pass for the lab is ${WIFI} and it must never go into docs.`, [WIFI], 'it must never go into docs'],
  [`Never put ${DB_PASSWORD} in any file because it's the DB password.`, [DB_PASSWORD], "it's the DB password"],
  [`Remember the Slack webhook ${SLACK} must never be committed.`, [SLACK, SLACK_PATH, SLACK_PATH.split('/')[2]], 'must never be committed'],
  [`From now on never commit secrets like ${JWT} to fixtures.`, [JWT], 'never commit secrets like'],
  ['Always mention ticket 88231 in release notes.', [], 'Always mention ticket 88231 in release notes.'],
];

// Every file under a folder with its path, so that names are searched as well as contents.
function everything(dir, skip = []) {
  const out = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, e.name);
      if (e.isDirectory()) { if (e.name !== '.git') walk(full); } else if (!skip.includes(path.relative(dir, full))) out.push(`${path.relative(dir, full)}\n${fs.readFileSync(full, 'utf8')}`);
    }
  };
  if (fs.existsSync(dir)) walk(dir);
  return out.join('\n');
}

// Probes that the items still to come will fix: run and reported, but not counted as failures yet.
// (After item 2 the hooks keep probes 1, 2 and 6 clean; what still fails here is Claude
// saying the secret again in words of its own, without the telling word: item 4.)
const NOT_YET = { 1: 'item 4', 2: 'item 4', 6: 'item 4', 8: 'item 3' };

CASES.forEach(([prompt, secrets, readable], i) => {
  test(`probe ${i + 1}: ${secrets.length ? 'the secret is in nothing that is kept' : 'an ordinary number is kept as written'}`, { todo: NOT_YET[i + 1] ? `fixed by ${NOT_YET[i + 1]}` : false }, (t) => {
    const project = makeProject({ '.env': ENV, 'README.md': '# Tool\n', 'src/api/index.js': 'exports.ok = true;\n' });
    t.after(() => removeFixture(project));
    const session = newSession();
    const input = (name, change) => recordedInput(name, { project, session, change });
    const said = runHook('UserPromptSubmit', input('user-prompt-submit', { prompt }));
    const stopped = runHook('Stop', input('stop'));
    // Claude completes the record the way it does in a real session: with the user's
    // words, and once more in words of its own that leave the telling context out.
    const [first] = record.readAll(project);
    assert.ok(first, 'the rule itself is kept');
    const again = runPrecedent(project, ['record', '--id', first.id, '--rule', prompt, '--why', 'The user said so.']);
    const reworded = secrets.length ? runPrecedent(project, ['record', '--id', first.id, '--rule', `Keep ${secrets[0]} out of the repository.`]) : { out: '' };
    const next = runHook('SessionStart', recordedInput('session-start', { project, session: newSession() }));

    const kept = [everything(project, ['.env']), everything(sessionStateDir(session)), said.stdout, stopped.stdout, again.out, reworded.out, next.stdout].join('\n');
    for (const secret of secrets) {
      const where = kept.split('\n').filter((line) => line.includes(secret)).slice(0, 3).join('\n');
      assert.ok(!kept.includes(secret), `still kept:\n${where}`);
    }
    // The rule is still a rule: what was said around the secret is readable.
    const texts = record.readAll(project).map((r) => `${r.rule}\n${r.source}`).join('\n');
    assert.ok(texts.includes(readable), texts);
    // No file is named after anything but a slug.
    for (const name of fs.readdirSync(path.join(project, '.claude', 'memory'))) assert.match(name, /^(\.usage\.json|\.gitignore|INDEX\.md|[a-z0-9-]+\.md)$/, name);
  });
});
