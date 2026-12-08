'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const record = require('../../solution/lib/record');
const { isRecorderCommand } = require('../../solution/lib/allow');
const { runPrecedent, PRECEDENT } = require('../helpers/run-hook');
const { makeFixture, removeFixture, findLeaks } = require('../helpers/fixture');
const secrets = require('../helpers/fake-secrets');

function fixture(t) {
  const dir = makeFixture();
  t.after(() => removeFixture(dir));
  return dir;
}
const claudeMd = (dir) => fs.readFileSync(path.join(dir, 'CLAUDE.md'), 'utf8');

test('record: a new project-wide decision is saved, echoed and written to CLAUDE.md', (t) => {
  const dir = fixture(t);
  const result = runPrecedent(dir, ['record', '--rule', 'Start every new source file with the SPDX licence comment.',
    '--why', 'Legal asked for it after the audit.', '--source', 'we agreed with legal: every file gets the SPDX header',
    '--said-by', 'user']);
  assert.strictEqual(result.code, 0, result.out);
  assert.match(result.out, /^precedent: saved start-every-new-source-file-spdx \(active\)/);
  assert.match(result.out, /written to: \.claude\/memory\/start-every-new-source-file-spdx\.md, CLAUDE\.md/);
  const rec = record.read(dir, 'start-every-new-source-file-spdx');
  assert.strictEqual(rec.status, 'active');
  assert.strictEqual(rec.said_by, 'user');
  assert.match(rec.date, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}Z$/);
  assert.match(claudeMd(dir), /- Start every new source file with the SPDX licence comment\. Why: Legal asked for it after the audit\./);
});

test('record: what is missing or wrong is refused, with the way to fix it, and nothing is written', (t) => {
  const dir = fixture(t);
  const cases = [
    [['record', '--why', 'x y z', '--source', 'q'], /--rule is missing/],
    [['record', '--rule', 'Do a thing.', '--source', 'q'], /--why is missing/],
    [['record', '--rule', 'Do a thing.', '--why', 'Because.'], /--source is missing/],
    [['record', '--rule', 'Do a thing.', '--why', 'Because.', '--source', 'q', '--kind', 'law'], /--kind must be one of/],
    [['record', '--rule', 'Never push to main.', '--why', 'Because.', '--source', 'q', '--kind', 'prohibition'], /needs a way to recognise the tool call/],
    [['record', '--rule', 'Do a thing.', '--why', 'Because.', '--source', 'q', '--command-regex', '('], /not a valid regular expression/],
    [['record', '--rule', 'Do a thing.', '--why', 'Because.', '--source', 'q', '--ends-when', 'someday'], /--ends-when "someday"/],
    [['record', '--rule', 'Do a thing.', '--why', 'Because.', '--source', 'q', '--applies-to', '../elsewhere/**'], /inside the project/],
    [['record', '--rule', 'Do a thing.', '--why', 'Because.', '--source', 'q', '--supersedes', 'nope'], /no such record/],
    [['record', '--rule', 'Do a thing.', '--bogus', '1'], /unknown option --bogus/],
    [['record', '--id', '../x', '--rule', 'Do a thing.'], /--id may only hold/],
    [['explode'], /unknown command/],
  ];
  for (const [args, message] of cases) {
    const result = runPrecedent(dir, args);
    assert.strictEqual(result.code, 1, args.join(' '));
    assert.match(result.out, message, args.join(' '));
  }
  assert.ok(!fs.existsSync(path.join(dir, '.claude')), 'no record was created');
});

test('record: "all" is refused when the quote names a folder that exists', (t) => {
  const dir = fixture(t);
  const args = ['record', '--rule', 'Do not edit the billing code.', '--why', 'Finance is auditing it.',
    '--source', "don't touch src/billing this week", '--kind', 'decision'];
  const refused = runPrecedent(dir, args);
  assert.strictEqual(refused.code, 1);
  assert.match(refused.out, /names `src\/billing`, which exists\. Use --applies-to "src\/billing\/\*\*"/);
  const scoped = runPrecedent(dir, [...args, '--applies-to', 'src/billing/**', '--kind', 'prohibition']);
  assert.strictEqual(scoped.code, 0, scoped.out);
  const rec = record.readAll(dir)[0];
  assert.deepStrictEqual(rec.applies_to, ['src/billing/**']);
  assert.deepStrictEqual(rec.trigger, { tools: ['Edit', 'Write', 'Bash'], path_glob: 'src/billing/**' });
  assert.deepStrictEqual(rec.depends_on, ['src/billing']);
  assert.ok(fs.existsSync(path.join(dir, '.claude', 'rules', 'precedent-src-billing.md')));
  assert.ok(!claudeMd(dir).includes('billing'), 'a folder rule stays out of CLAUDE.md');
});

test('record: completing a provisional record keeps who, when and the quote', (t) => {
  const dir = fixture(t);
  record.write(dir, { ...record.blank(), id: 'pnpm', rule: 'From now on we use pnpm, not npm.', kind: 'convention',
    status: 'pending', said_by: 'user', date: '2026-12-01', source: 'From now on we use pnpm, not npm.',
    trigger: { tools: ['Bash'], command_regex: '(^|[;&|]\\s*)npm\\b' } });
  const noWhy = runPrecedent(dir, ['record', '--id', 'pnpm', '--rule', 'Use pnpm, not npm.']);
  assert.strictEqual(noWhy.code, 1);
  assert.match(noWhy.out, /--why is missing/);
  assert.strictEqual(record.read(dir, 'pnpm').status, 'pending', 'a refused change leaves the record as it was');

  const done = runPrecedent(dir, ['record', '--id', 'pnpm', '--rule', 'Use pnpm, not npm.', '--why', 'The lockfile is pnpm-lock.yaml.']);
  assert.strictEqual(done.code, 0, done.out);
  const rec = record.read(dir, 'pnpm');
  assert.deepStrictEqual([rec.status, rec.said_by, rec.date, rec.source], ['active', 'user', '2026-12-01', 'From now on we use pnpm, not npm.']);
  assert.strictEqual(rec.trigger.command_regex, '(^|[;&|]\\s*)npm\\b');
});

test('record: the same rule twice is one record; a superseding rule replaces the old line', (t) => {
  const dir = fixture(t);
  const base = ['--why', 'Because of the lockfile.', '--source', 'use npm here'];
  runPrecedent(dir, ['record', '--rule', 'Use npm for everything.', ...base]);
  const again = runPrecedent(dir, ['record', '--rule', 'use NPM for everything', ...base]);
  assert.match(again.out, /same rule as the existing record/);
  assert.strictEqual(record.readAll(dir).length, 1);

  const next = runPrecedent(dir, ['record', '--rule', 'Use pnpm, not npm.', '--why', 'The team moved to pnpm.',
    '--source', 'we switched to pnpm', '--supersedes', 'use-npm-everything']);
  assert.strictEqual(next.code, 0, next.out);
  const old = record.read(dir, 'use-npm-everything');
  assert.strictEqual(old.status, 'superseded');
  assert.match(old.ended_reason, /^replaced by use-pnpm-not-npm on \d{4}-\d{2}-\d{2}$/);
  const md = claudeMd(dir);
  assert.ok(md.includes('Use pnpm, not npm.') && !md.includes('Use npm for everything'), 'one line, no contradiction');
});

test('record: "until Friday" given as prose becomes a date', (t) => {
  const dir = fixture(t);
  const result = runPrecedent(dir, ['record', '--rule', 'Do not deploy.', '--why', 'Release freeze.', '--source', 'no deploys until Friday',
    '--ends-when', 'prose:Friday'], { env: { PRECEDENT_NOW: '2026-12-07T12:00:00' } });
  assert.strictEqual(result.code, 0, result.out);
  assert.deepStrictEqual(record.readAll(dir)[0].ends_when, ['date:2026-12-11']);
});

test('end, dismiss, forget and list', (t) => {
  const dir = fixture(t);
  assert.match(runPrecedent(dir, ['list']).out, /no rules recorded/);
  runPrecedent(dir, ['record', '--rule', 'Keep handlers small.', '--why', 'Review load.', '--source', 'keep handlers small']);
  record.write(dir, { ...record.blank(), id: 'maybe', rule: 'Maybe a rule.', status: 'pending', date: '2026-12-07', source: 'maybe' });

  assert.match(runPrecedent(dir, ['list']).out, /keep-handlers-small \(active\)[\s\S]*maybe \(pending\)/);
  assert.match(runPrecedent(dir, ['dismiss', 'keep-handlers-small']).out, /is active, not provisional/);
  assert.match(runPrecedent(dir, ['dismiss', 'maybe']).out, /dismissed maybe/);
  assert.strictEqual(record.read(dir, 'maybe'), null);

  assert.match(runPrecedent(dir, ['end', 'keep-handlers-small']).out, /--reason is missing/);
  const ended = runPrecedent(dir, ['end', 'keep-handlers-small', '--reason', 'The handlers were merged into one module.']);
  assert.strictEqual(ended.code, 0, ended.out);
  const rec = record.read(dir, 'keep-handlers-small');
  assert.strictEqual(rec.status, 'ended');
  assert.match(rec.ended_reason, /^The handlers were merged into one module\. \(ended \d{4}-\d{2}-\d{2}\)$/);
  assert.ok(!claudeMd(dir).includes('Keep handlers small'), 'an ended rule leaves CLAUDE.md');
  assert.match(runPrecedent(dir, ['list']).out, /no rules recorded/);
  assert.match(runPrecedent(dir, ['list', '--all']).out, /keep-handlers-small \(ended\)/);

  assert.match(runPrecedent(dir, ['forget', 'keep-handlers-small']).out, /forgot keep-handlers-small/);
  assert.match(runPrecedent(dir, ['forget', 'keep-handlers-small']).out, /no record "keep-handlers-small"/);
});

test('record: secrets given to the recorder never reach the project', (t) => {
  const dir = fixture(t);
  const result = runPrecedent(dir, ['record', '--rule', `Never print ${secrets.envSecret} in logs.`,
    '--why', `The key ${secrets.anthropicKey} leaked once via ${secrets.url()}.`,
    '--source', `curl -H "Authorization: ${secrets.bearer}" failed with ${secrets.configSecret}`,
    '--command-regex', 'echo'], { env: { MY_SERVICE_TOKEN: secrets.exportedSecret } });
  assert.strictEqual(result.code, 0, result.out);
  assert.deepStrictEqual(findLeaks(dir), []);
  for (const name of ['envSecret', 'anthropicKey', 'configSecret']) assert.ok(!result.out.includes(secrets[name]), `${name} echoed back`);
  assert.match(claudeMd(dir), /Never print \[removed\] in logs\./);
});

test('the pre-approval covers exactly one plain recorder call', () => {
  const allowed = [
    'precedent list',
    'precedent list --all',
    'precedent record --id pnpm --rule "Use pnpm, not npm." --why "The lockfile is pnpm\'s."',
    "precedent record --rule 'Do not push.' --command-regex '^git push$|\\bforce\\b' --applies-to \"src/billing/**\"",
    'precedent end pnpm --reason "we moved to bun"',
    'precedent dismiss pnpm',
    `${PRECEDENT} record --rule "x" --why "y"`,
    `"${PRECEDENT}" forget pnpm`,
  ];
  const refused = [
    'precedent', 'precedent explode', 'precedent record --bogus 1', 'other list', '/usr/local/bin/precedent list',
    'precedent list; rm -rf .', 'precedent list && cat .env', 'precedent list | sh', 'precedent list > CLAUDE.md', 'precedent list &',
    'precedent record --rule "$(cat .env)"', 'precedent record --rule "`cat .env`"', 'precedent record --rule $HOME',
    'precedent record --applies-to src/**', 'cd /tmp && precedent list', 'precedent dismiss ../../etc', 'precedent record --rule "a\nb" \n rm x',
    'FOO=1 precedent list', '',
  ];
  for (const command of allowed) assert.strictEqual(isRecorderCommand(command), true, command);
  for (const command of refused) assert.strictEqual(isRecorderCommand(command), false, command);
});
