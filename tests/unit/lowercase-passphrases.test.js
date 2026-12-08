'use strict';
// A passphrase written all in lower case, words and a number joined by "-" or "_"
// (marble-comet-58), cannot be told from a branch or a host name by its shape. So such a
// word goes unless it is known:
//   - every word in it is an everyday tech word (build, agent, prod, west, alpine...), a
//     word of the project's rule text, or a word of its file, folder, branch and tag names;
//   - or the word itself is known: it stands in the project's record, is a file, a branch
//     or a tag, or stands in one of the project's files on a line that does not name a secret.
// The plugin's own ids, dates, and names that are known later must come through.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const record = require('../../solution/lib/record');
const { scrub, scrubberFor } = require('../../solution/lib/scrub');
const { recordedInput, runHook, runPrecedent, newSession, removeSession } = require('../helpers/run-hook');
const { makeProject, removeFixture, gitIn } = require('../helpers/fixture');

const join = (...parts) => parts.join('');
const clean = (text) => scrub(text, []);

function everything(dir) {
  const out = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, e.name);
      if (e.isDirectory()) { if (e.name !== '.git') walk(full); } else out.push(`${path.relative(dir, full)}\n${fs.readFileSync(full, 'utf8')}`);
    }
  };
  walk(dir);
  return out.join('\n');
}

test('a passphrase in lower case goes, with no word around it that says what it is', () => {
  const said = {
    [`it is ${join('marble', '-comet', '-58')} now, for the lab I mean`]: 'it is [removed] now, for the lab I mean',
    [`once you are connected feed it ${join('pebble_', 'mango_', '7_drift')} and wait a minute`]: 'once you are connected feed it [removed] and wait a minute',
    [`From now on the nightly job starts with ${join('walnut-', 'ferry-', '63-moss')}, never with my own account.`]: 'From now on the nightly job starts with [removed], never with my own account.',
  };
  for (const [text, expected] of Object.entries(said)) assert.strictEqual(clean(text), expected, text);
});

test('names made of everyday tech words stay, with no project to ask', () => {
  for (const text of [
    'Deploy to eu-west-1 from build-agent-04 on node-18-alpine.',
    'The branch auth-rewrite-2026 holds token-service-v2.',
    'Tag it release-2026-12 and run npm run build-prod-2 on staging-web-03.',
    'Use x86_64-linux-gnu builds and the redis-cache-2 service.',
    'Never use port 3000 in tests.',
    'Never edit src/legacy/v2_helpers.py or docs/release-notes-2026-12.md.',
    'Hosts db-migrate-02.intern and logs-eu-2.example.net are off limits.',
    'The run on 2026-12-08 used commit 3fa9c1e7 and build 4.18.2-rc-1.',
  ]) assert.strictEqual(clean(text), text);
});

test('names the project knows stay; a passphrase that stands on a password line in it still goes', () => {
  const phrase = join('walnut-', 'ferry-', '63-moss');
  const project = makeProject({
    'package.json': '{ "name": "shop", "scripts": { "papaya-lint-3": "eslint ." } }\n',
    'scripts/kiwi-sync-2': '#!/bin/sh\necho ok\n',
    'tests/test_refunds.py': 'def test_plum_refund_after_15min():\n    assert True\n',
    'docker-compose.yml': `services:\n  db:\n    environment:\n      POSTGRES_PASSWORD: ${phrase}\n`,
  });
  try {
    gitIn(project, 'branch', 'mango-checkout-7');
    const here = scrubberFor(project);
    for (const text of [
      'Always run kiwi-sync-2 before a deploy.',
      'Run npm run papaya-lint-3 before every commit.',
      'Billing is off limits until mango-checkout-7 is merged.',
      'The test test_plum_refund_after_15min is flaky, never skip it.',
    ]) assert.strictEqual(here(text), text);
    assert.strictEqual(here(`the db comes up with ${phrase} for now`), 'the db comes up with [removed] for now');
    assert.strictEqual(here(`it is ${join('marble', '-comet', '-58')} now`), 'it is [removed] now');
  } finally { removeFixture(project); }
});

test('the plugin\'s own ids come through: a number in the id, a second record of the same name, a rewrite', () => {
  const project = makeProject({ 'README.md': '# Shop\n' });
  try {
    const one = record.write(project, { ...record.blank(), status: 'active', kind: 'prohibition', said_by: 'user', date: '2026-12-08T10:00Z',
      rule: 'Never use port 3000 in tests.', why: 'the dev server holds it', source: 'never use port 3000 in tests' });
    assert.match(one.id, /3000/);
    const file = path.join(project, '.claude', 'memory', `${one.id}.md`);
    assert.ok(fs.existsSync(file), 'the record is a file named after its id');
    assert.ok(fs.readFileSync(file, 'utf8').includes(`id: ${one.id}`), fs.readFileSync(file, 'utf8'));
    const again = record.write(project, { ...record.readAll(project).find((r) => r.id === one.id), broken_count: 2 });
    assert.strictEqual(again.id, one.id);
    const names = fs.readdirSync(path.join(project, '.claude', 'memory')).filter((name) => name.endsWith('.md') && name !== 'INDEX.md');
    assert.deepStrictEqual(names, [`${one.id}.md`]);
    assert.ok(fs.readFileSync(file, 'utf8').includes('2026-12-08'), 'the date is still there');
  } finally { removeFixture(project); }
});

test('an id given by hand that holds a passphrase is not taken, and the passphrase is nowhere', () => {
  const phrase = join('marble', '-comet', '-58');
  const project = makeProject({ 'README.md': '# Shop\n' });
  try {
    const out = runPrecedent(project, ['record', '--id', `use-${phrase}-for-vpn`, '--rule', 'Always connect through the office gateway first.',
      '--why', 'the build hosts are not reachable otherwise', '--source', 'always connect through the office gateway first', '--said-by', 'user', '--kind', 'decision']);
    assert.strictEqual(record.readAll(project).length, 1);
    assert.ok(!everything(project).includes(phrase), everything(project));
    assert.strictEqual(out.code, 0, out.out);
    assert.ok(!out.out.includes(phrase), out.out);
  } finally { removeFixture(project); }
});

test('what the scrubber remembers of a removed phrase does not eat dates', () => {
  const project = makeProject({ 'README.md': '# Shop\n' });
  try {
    assert.strictEqual(scrubberFor(project)(`it is ${join('kiwi-', 'drop-', '2026-12')} now`), 'it is [removed] now');
    const rec = record.write(project, { ...record.blank(), status: 'active', kind: 'convention', said_by: 'user', date: '2026-12-08T10:00Z',
      rule: 'Releases are cut on the first Monday of 2026-12 and tagged release-2026-12.', why: 'the freeze starts then', source: 'cut on the first monday' });
    const text = fs.readFileSync(path.join(project, '.claude', 'memory', `${rec.id}.md`), 'utf8');
    assert.ok(text.includes('2026-12-08T10:00Z') && text.includes('of 2026-12 and tagged release-2026-12'), text);
  } finally { removeFixture(project); }
});

test('a name that was removed while unknown is kept once the project knows it', () => {
  const name = join('plum-', 'bake-', '9-tart');
  const project = makeProject({ 'README.md': '# Shop\n' });
  const sessions = [newSession(), newSession()];
  const say = (session, prompt) => runHook('UserPromptSubmit', recordedInput('user-prompt-submit', { project, session, change: { prompt } }));
  try {
    // (Said without its kind and not as a command: nothing but the project can tell what it is.)
    say(sessions[0], `From now on always start with ${name} before a deploy, because it warms the cache.`);
    assert.ok(!everything(project).includes(name), 'unknown: removed');
    fs.writeFileSync(path.join(project, name), '#!/bin/sh\necho warm\n');
    say(sessions[1], `From now on always start with ${name} before a release, because it warms the cache.`);
    const rules = record.readAll(project).map((r) => r.rule);
    assert.ok(rules.some((rule) => rule.includes(name)), JSON.stringify(rules));
  } finally { removeFixture(project); sessions.forEach(removeSession); }
});

test('a branch named in a rule stays in the record after the branch is gone', () => {
  const project = makeProject({ 'README.md': '# Shop\n' });
  try {
    gitIn(project, 'branch', 'lychee-cart-8');
    const rec = record.write(project, { ...record.blank(), status: 'active', kind: 'prohibition', said_by: 'user', date: '2026-12-08T10:00Z',
      rule: 'Do not touch src/cart until the branch is merged.', why: 'it is being rewritten', source: 'do not touch src/cart', ends_when: ['branch-merged:lychee-cart-8'] });
    gitIn(project, 'branch', '-D', 'lychee-cart-8');
    const again = record.write(project, { ...record.readAll(project).find((r) => r.id === rec.id), broken_count: 1 });
    assert.deepStrictEqual(again.ends_when, ['branch-merged:lychee-cart-8']);
    assert.deepStrictEqual(record.readAll(project)[0].ends_when, ['branch-merged:lychee-cart-8']);
  } finally { removeFixture(project); }
});

test('asking the project never throws: no such folder, and a folder that is not a repository', () => {
  const phrase = join('marble', '-comet', '-58');
  assert.strictEqual(scrubberFor('/nonexistent/precedent-nowhere')(`it is ${phrase} now`), 'it is [removed] now');
  const bare = fs.mkdtempSync(path.join(fs.realpathSync('/tmp'), 'precedent-bare-'));
  try {
    fs.writeFileSync(path.join(bare, 'quince-relay-4'), 'x\n');
    assert.strictEqual(scrubberFor(bare)(`it is ${phrase} now, start quince-relay-4 first`), 'it is [removed] now, start quince-relay-4 first');
  } finally { fs.rmSync(bare, { recursive: true, force: true }); }
});

// A branch that is named as the end of a rule ("until the kiwi-cart-2 branch is merged")
// is a branch by the person's own words, whether it exists yet or not: the rule keeps it,
// in its text and in its end condition. A passphrase in the same sentence still goes.
test('a branch named as the end of a rule is kept though it does not exist yet', () => {
  const phrase = join('marble', '-comet', '-58');
  const project = makeProject({ 'README.md': '# Shop\n', 'src/billing/invoice.js': 'exports.total = () => 0;\n' });
  const session = newSession();
  try {
    runHook('UserPromptSubmit', recordedInput('user-prompt-submit', { project, session,
      change: { prompt: `From now on do not touch src/billing until the kiwi-cart-2 branch is merged, the rewrite is still moving and the demo box wants ${phrase}.` } }));
    const [rec] = record.readAll(project);
    assert.ok(rec, 'written down');
    // (A branch that does not exist yet is kept as words, not as a condition to check.)
    assert.ok(rec.ends_when.join(' ').includes('kiwi-cart-2'), JSON.stringify(rec.ends_when));
    assert.ok(rec.rule.includes('kiwi-cart-2'), rec.rule);
    assert.ok(!everything(project).includes(phrase), everything(project));
    // The same through the command Claude is given.
    const out = runPrecedent(project, ['record', '--rule', 'Never deploy the cart service until lychee-pay-3 is merged.', '--why', 'the payment change is not in yet',
      '--source', 'never deploy the cart service until lychee-pay-3 is merged', '--said-by', 'user', '--kind', 'decision', '--ends-when', 'branch-merged:lychee-pay-3']);
    assert.strictEqual(out.code, 0, out.out);
    const other = record.readAll(project).find((r) => r.id !== rec.id);
    assert.deepStrictEqual(other.ends_when, ['branch-merged:lychee-pay-3']);
    assert.ok(other.rule.includes('lychee-pay-3'), other.rule);
  } finally { removeFixture(project); removeSession(session); }
});

// The fields the hooks enforce with. A name the project has stays in the pattern and the
// command is stopped; a name it does not have is removed from the pattern, and a pattern
// that lost a part matches nothing: the rule stops enforcing, it never stops something else.
test('a lowercase name in a banned command: known it blocks, unknown it never misfires', () => {
  const decision = (r) => (r.json && r.json.hookSpecificOutput && r.json.hookSpecificOutput.permissionDecision) || 'none';
  const play = (files) => {
    const project = makeProject(files);
    const session = newSession();
    try {
      // (The rule's text does not say what kind of thing it is: see names-said-with-their-kind.test.js for when it does.)
      const out = runPrecedent(project, ['record', '--rule', 'Never use `kiwi-seed-2` here.', '--why', 'it wipes the staging data',
        '--source', 'never use kiwi-seed-2 here', '--said-by', 'user', '--kind', 'prohibition', '--enforce', 'block', '--tools', 'Bash',
        '--command-regex', '(^|[;&|]\\s*)npm\\s+run\\s+kiwi-seed-2(\\s|$)']);
      assert.strictEqual(out.code, 0, out.out);
      const bash = (command) => decision(runHook('PreToolUse', recordedInput('pre-bash', { project, session, change: { tool_input: { command } } })));
      return { rec: record.readAll(project)[0], seed: bash('npm run kiwi-seed-2'), other: bash('npm run d'), build: bash('npm run build') };
    } finally { removeFixture(project); removeSession(session); }
  };
  const known = play({ 'package.json': '{ "name": "shop", "scripts": { "kiwi-seed-2": "node seed.js" } }\n' });
  assert.ok(known.rec.trigger.command_regex.includes('kiwi-seed-2') && known.rec.rule.includes('kiwi-seed-2'), JSON.stringify(known.rec.trigger));
  assert.deepStrictEqual([known.seed, known.other, known.build], ['deny', 'none', 'none']);
  const unknown = play({ 'package.json': '{ "name": "shop", "scripts": { "build": "tsc" } }\n' });
  assert.deepStrictEqual([unknown.seed, unknown.other, unknown.build], ['none', 'none', 'none'], JSON.stringify(unknown.rec.trigger));
});

test('a lesson about a script the project has keeps the script in its pattern', () => {
  const project = makeProject({ 'package.json': '{ "name": "shop", "scripts": { "lychee-lint-3": "eslint ." } }\n' });
  const sessions = [newSession(), newSession()];
  const hook = (session, event, name, change) => runHook(event, recordedInput(name, { project, session, change }));
  try {
    hook(sessions[0], 'PostToolUseFailure', 'post-bash-failure', { tool_input: { command: 'npm run lychee-lint-3' }, error: 'Exit code 1\nERR_WRONG_PACKAGE_MANAGER: this project uses pnpm' });
    hook(sessions[0], 'PostToolUse', 'post-bash', { tool_input: { command: 'pnpm run lychee-lint-3' }, tool_response: { stdout: 'ok', stderr: '', interrupted: false } });
    hook(sessions[0], 'Stop', 'stop', {});
    const lesson = record.readAll(project).find((r) => /pnpm run lychee-lint-3/.test(r.rule));
    assert.ok(lesson, JSON.stringify(record.readAll(project).map((r) => r.rule)));
    const again = hook(sessions[1], 'PreToolUse', 'pre-bash', { tool_input: { command: 'npm run lychee-lint-3' } });
    assert.strictEqual(again.json.hookSpecificOutput.permissionDecision, 'deny');
  } finally { removeFixture(project); sessions.forEach(removeSession); }
});
