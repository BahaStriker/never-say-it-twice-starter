'use strict';
// The last check before anything is written. safeWrite() looks at the final text and at
// the file name once more for every known secret and for every value that was removed
// earlier, in this process or in an earlier one. What was removed is remembered as a short
// hash, never as text, so that a secret which comes back in other words (Claude completing
// a record without the telling word next to it) is removed again.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const record = require('../../solution/lib/record');
const { safeWrite } = require('../../solution/lib/safe-write');
const { scrubberFor } = require('../../solution/lib/scrub');
const { recordedInput, runHook, runPrecedent, newSession } = require('../helpers/run-hook');
const { makeProject, removeFixture } = require('../helpers/fixture');

const join = (...parts) => parts.join('');
const LOGIN = join('Orchid', '-Lamp-', '404');
const DB_PASSWORD = join('Velvet', '77', 'Moon');

function everything(dir) {
  const out = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, e.name);
      if (e.isDirectory()) { if (e.name !== '.git') walk(full); } else if (e.name !== '.env') out.push(`${path.relative(dir, full)}\n${fs.readFileSync(full, 'utf8')}`);
    }
  };
  walk(dir);
  return out.join('\n');
}

test('a secret that was removed once is removed again when it comes back in other words, in a later process', (t) => {
  const project = makeProject({ 'README.md': '# Tool\n' });
  t.after(() => removeFixture(project));
  const session = newSession();
  runHook('UserPromptSubmit', recordedInput('user-prompt-submit', { project, session, change: { prompt: `Never log in to staging as admin with ${LOGIN} from scripts, because it locks the account.` } }));
  const [rec] = record.readAll(project);
  // Claude completes the record and says the value again, with nothing next to it that marks it as a secret.
  const one = runPrecedent(project, ['record', '--id', rec.id, '--rule', `Keep ${LOGIN} out of scripts.`, '--why', `Using ${LOGIN} there locks the account.`]);
  assert.strictEqual(one.code, 0, one.out);
  const two = runPrecedent(project, ['remember', `${LOGIN} must not show up in the CI logs either`]);
  const three = runPrecedent(project, ['record', '--id', `use-${LOGIN.toLowerCase()}`, '--rule', 'Rotate the staging login monthly.', '--why', 'Policy.', '--source', 'rotate it', '--said-by', 'user', '--kind', 'decision']);
  // A later session mentions it in passing.
  const later = runHook('UserPromptSubmit', recordedInput('user-prompt-submit', { project, session: newSession(), change: { prompt: `From now on ${LOGIN} is only typed by hand, never stored.` } }));
  const kept = [everything(project), one.out, two.out, three.out, later.stdout].join('\n');
  assert.ok(!kept.includes(LOGIN), kept.split('\n').filter((l) => l.includes(LOGIN)).slice(0, 3).join('\n'));
  // Not in lower case either: an id given by hand that holds it is not taken.
  assert.ok(!kept.toLowerCase().includes(LOGIN.toLowerCase()), kept.split('\n').filter((l) => l.toLowerCase().includes(LOGIN.toLowerCase())).slice(0, 3).join('\n'));
  assert.strictEqual(record.read(project, rec.id).rule, 'Keep [removed] out of scripts.');
  // What is remembered is a hash, in this checkout's counters file, which git does not share.
  const counters = JSON.parse(fs.readFileSync(path.join(project, '.claude', 'memory', '.usage.json'), 'utf8'));
  assert.ok(Array.isArray(counters.removed) && counters.removed.length >= 1 && counters.removed.every((h) => /^[0-9a-f]{16}$/.test(h)), JSON.stringify(counters.removed));
});

test('safeWrite looks once more at the text and at the file name, whoever built them', (t) => {
  const project = makeProject({ '.env': `DATABASE_URL=${join('postgres', '://', 'app:', DB_PASSWORD, '@db:5432/app')}\n`, 'README.md': '# Tool\n' });
  t.after(() => removeFixture(project));
  // A known secret in a file name and in the text.
  safeWrite(path.join(project, 'notes', `about-${DB_PASSWORD}.md`), `the value is ${DB_PASSWORD}\n`, project);
  assert.deepStrictEqual(fs.readdirSync(path.join(project, 'notes')), ['about-removed.md']);
  assert.strictEqual(fs.readFileSync(path.join(project, 'notes', 'about-removed.md'), 'utf8'), 'the value is [removed]\n');
  // A value that was removed earlier in this process because of the sentence it stood in,
  // and that now stands in a text and a file name with nothing around it.
  const clean = scrubberFor(project);
  assert.strictEqual(clean(`the staging login is ${LOGIN}`), 'the staging login is [removed]');
  safeWrite(path.join(project, 'notes', `${LOGIN}.txt`), `first line\n${LOGIN}\nlast line\n`, project);
  assert.ok(!everything(project).includes(LOGIN), everything(project));
  assert.strictEqual(fs.readFileSync(path.join(project, 'notes', 'removed.txt'), 'utf8'), 'first line\n[removed]\nlast line\n');
});

test('only what looks like a value is remembered: an ordinary word that was removed once is not taken out of later text', (t) => {
  const project = makeProject({ 'README.md': '# Tool\n' });
  t.after(() => removeFixture(project));
  const out = runPrecedent(project, ['remember', 'From now on set auth=true in the local config, staging needs it.']);
  assert.strictEqual(out.code, 0, out.out);
  const later = runPrecedent(project, ['remember', 'It is true for all handlers that they return plain objects, always.']);
  assert.ok(later.out.includes('true for all handlers'), later.out);
  assert.ok(record.readAll(project).some((r) => r.source.includes('It is true for all handlers')));
});
