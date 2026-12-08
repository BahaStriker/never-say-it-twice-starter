'use strict';
// A file a rule depends on is moved and the move is not committed yet. Git has no rename
// to show, so the new place is looked for among the files that are new or changed: one
// with the same content as the old file's last committed version, or failing that the
// only one with the same name.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const record = require('../../solution/lib/record');
const conditions = require('../../solution/lib/conditions');
const { recordedInput, runHook, newSession } = require('../helpers/run-hook');
const { makeProject, removeFixture, gitIn } = require('../helpers/fixture');

const HELPERS = 'exports.format = (d) => d.toISOString().slice(0, 10);\nexports.parse = (s) => new Date(s);\n';

function setup(t) {
  const project = makeProject({ 'src/old_helpers.js': HELPERS, 'src/billing/invoice.js': 'exports.total = () => 0;\n', 'src/billing/tax.js': 'exports.rate = 0.2;\n',
    'lib/index.js': 'exports.ok = true;\n', 'README.md': '# Tool\n' });
  t.after(() => removeFixture(project));
  const at = (rel) => path.join(project, rel);
  const start = () => runHook('SessionStart', recordedInput('session-start', { project, session: newSession() }));
  // The rule, said in passing and written down by the prompt hook; the next session makes it a rule.
  const session = newSession();
  runHook('UserPromptSubmit', recordedInput('user-prompt-submit', { project, session, change: { prompt: 'From now on format dates only with the helpers in src/old_helpers.js, so there is one place for dates.' } }));
  start();
  const rule = () => record.readAll(project).find((r) => r.source.includes('src/old_helpers.js'));
  assert.deepStrictEqual([rule().status, rule().depends_on], ['active', ['src/old_helpers.js']]);
  return { project, at, start, rule };
}

test('a file moved without committing: the rule says where it went', (t) => {
  const { at, start, rule } = setup(t);
  fs.renameSync(at('src/old_helpers.js'), at('src/dates.js'));
  const told = start().context;
  assert.strictEqual(rule().status, 'stale');
  assert.match(rule().ended_reason, /^`src\/old_helpers\.js` moved to `src\/dates\.js`/);
  assert.ok(told.includes('`src/old_helpers.js` moved to `src/dates.js`'), told);
  // Moved back: the rule counts again.
  fs.renameSync(at('src/dates.js'), at('src/old_helpers.js'));
  start();
  assert.strictEqual(rule().status, 'active');
});

test('moved and edited: the only new file of the same name is the new place', (t) => {
  const { project, at } = setup(t);
  fs.mkdirSync(at('lib/dates'), { recursive: true });
  fs.renameSync(at('src/old_helpers.js'), at('lib/dates/old_helpers.js'));
  fs.appendFileSync(at('lib/dates/old_helpers.js'), 'exports.today = () => exports.format(new Date());\n');
  assert.strictEqual(conditions.movedTo('src/old_helpers.js', project), 'lib/dates/old_helpers.js');
});

test('when it is not clear where it went, nothing is claimed', (t) => {
  const { project, at, start, rule } = setup(t);
  // Deleted, with a file of the same name that was always there: that is not a move.
  fs.writeFileSync(at('lib/old_helpers.js'), '// another module of the same name\n');
  gitIn(project, 'add', '-A');
  gitIn(project, 'commit', '-q', '-m', 'Another old_helpers');
  fs.rmSync(at('src/old_helpers.js'));
  assert.strictEqual(conditions.movedTo('src/old_helpers.js', project), null);
  // Two new files of that name, neither with the old content.
  for (const dir of ['a', 'b']) { fs.mkdirSync(at(dir)); fs.writeFileSync(at(`${dir}/old_helpers.js`), `// ${dir}\n`); }
  assert.strictEqual(conditions.movedTo('src/old_helpers.js', project), null);
  start();
  assert.match(rule().ended_reason, /^`src\/old_helpers\.js` no longer exists/);
});

test('a staged `git mv` and a moved folder are found the same way', (t) => {
  const { project, at } = setup(t);
  gitIn(project, 'mv', 'src/old_helpers.js', 'src/dates.js');
  assert.strictEqual(conditions.movedTo('src/old_helpers.js', project), 'src/dates.js');
  fs.renameSync(at('src/billing'), at('src/payments'));
  assert.strictEqual(conditions.movedTo('src/billing', project), 'src/payments');
  // Without git there is nothing to compare with.
  const bare = fs.mkdtempSync(path.join(fs.realpathSync('/tmp'), 'precedent-fixture-'));
  t.after(() => removeFixture(bare));
  assert.strictEqual(conditions.movedTo('src/old_helpers.js', bare), null);
});
