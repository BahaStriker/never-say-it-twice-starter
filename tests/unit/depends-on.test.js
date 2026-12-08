'use strict';
// A rule Claude records directly must be able to go stale like one the prompt hook wrote
// down: the recorder works out what the rule refers to (the paths that exist in the
// project, the commands it quotes) when nobody says so with --depends-on.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const record = require('../../solution/lib/record');
const { recordedInput, runHook, runPrecedent, newSession } = require('../helpers/run-hook');
const { makeProject, removeFixture, gitIn } = require('../helpers/fixture');

function setup(t) {
  const project = makeProject({ 'src/old_helpers.js': 'exports.format = (d) => d.toISOString();\n', 'src/api/index.js': 'exports.ok = true;\n', 'README.md': '# Tool\n' });
  t.after(() => removeFixture(project));
  const run = (...args) => { const out = runPrecedent(project, args); assert.strictEqual(out.code, 0, out.out); return out.out; };
  const start = () => runHook('SessionStart', recordedInput('session-start', { project, session: newSession() }));
  return { project, run, start };
}

test('a rule recorded with the command goes stale when the file it names is moved', (t) => {
  const { project, run, start } = setup(t);
  run('record', '--rule', 'Format dates only with the helpers in src/old_helpers.js.', '--why', 'one place for dates', '--source', 'format dates with src/old_helpers.js',
    '--said-by', 'user', '--kind', 'convention', '--applies-to', 'all', '--project-wide', '--content-regex', 'toLocaleDateString');
  const [rec] = record.readAll(project);
  assert.deepStrictEqual(rec.depends_on, ['src/old_helpers.js']);
  assert.deepStrictEqual(rec.applies_to, ['all'], 'what it refers to is not where it applies');

  gitIn(project, 'mv', 'src/old_helpers.js', 'src/dates.js');
  gitIn(project, 'commit', '-q', '-m', 'Rename the date helpers');
  const told = start().context;
  const after = record.read(project, rec.id);
  assert.strictEqual(after.status, 'stale');
  assert.match(after.ended_reason, /^`src\/old_helpers\.js` moved to `src\/dates\.js`/);
  assert.ok(told.includes('moved to `src/dates.js`'), told);
});

test('completing a record with --id fills in what is missing; what was given stays', (t) => {
  const { project, run } = setup(t);
  // As the hook would leave a record whose sentence named no path it could read.
  record.write(project, { ...record.blank(), id: 'dates', status: 'pending', said_by: 'user', date: '2026-12-08T09:00Z', rule: 'Dates', why: 'x', source: 'format dates with the old helpers' });
  run('record', '--id', 'dates', '--rule', 'Format dates with `src/old_helpers.js`; check with `npm run lint` in src/api.', '--why', 'One place for dates.', '--project-wide');
  assert.deepStrictEqual(record.read(project, 'dates').depends_on, ['src/old_helpers.js', 'src/api', 'npm run lint']);
  // Said explicitly: that is what counts, now and when the record is touched again.
  run('record', '--id', 'dates', '--depends-on', 'src/api', '--project-wide');
  run('record', '--id', 'dates', '--why', 'One place for dates, agreed in March.', '--project-wide');
  assert.deepStrictEqual(record.read(project, 'dates').depends_on, ['src/api']);
});

test('what is not taken as something the rule refers to', (t) => {
  const { project, run } = setup(t);
  // A path that does not exist, and a rule that names none.
  run('record', '--id', 'plain', '--rule', 'Never add a file called src/secrets.js; keep commits small.', '--why', 'Policy.', '--source', 'no secrets file', '--said-by', 'user', '--kind', 'decision');
  assert.deepStrictEqual(record.read(project, 'plain').depends_on, []);
  // A lesson: the file in the command that failed is not what the lesson depends on.
  run('record', '--id', 'lesson', '--kind', 'lesson', '--said-by', 'observed-failure', '--source', 'node src/api/index.js --strict',
    '--rule', 'Start it with `npm start`, not `node src/api/index.js`.', '--why', 'The entry point needs the env file.');
  assert.deepStrictEqual(record.read(project, 'lesson').depends_on, []);
  // A rule for a folder still depends on that folder, as before.
  run('record', '--id', 'api', '--kind', 'convention', '--rule', 'Handlers return plain objects.', '--why', 'The router serialises them.', '--source', 'plain objects',
    '--said-by', 'user', '--applies-to', 'src/api/**');
  assert.deepStrictEqual(record.read(project, 'api').depends_on, ['src/api']);
  assert.ok(fs.existsSync(path.join(project, '.claude', 'memory', 'api.md')));
});
