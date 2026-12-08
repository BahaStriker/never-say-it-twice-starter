'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const record = require('../../solution/lib/record');
const detect = require('../../solution/lib/detect');
const { regenerate, withSection, START, END } = require('../../solution/lib/generate');
const { makeFixture, removeFixture } = require('../helpers/fixture');

const sample = () => ({
  ...record.blank(),
  id: 'billing-frozen',
  rule: 'Do not edit files in src/billing/.',
  why: 'The checkout redesign rewrites billing: "edits would conflict".',
  kind: 'prohibition',
  status: 'active',
  said_by: 'user',
  date: '2026-12-07',
  source: "don't touch billing until the checkout-redesign branch is merged",
  applies_to: ['src/billing/**'],
  trigger: { tools: ['Edit', 'Write', 'Bash'], path_glob: 'src/billing/**', command_regex: '\\b(test|jest)\\b' },
  ends_when: ['branch-merged:checkout-redesign'],
  depends_on: ['src/billing'],
});

test('a record reads back exactly as it was written', () => {
  const rec = sample();
  assert.deepStrictEqual(record.parse(record.serialize(rec)), rec);
});

test('the file says why, who, when, the quote and where it applies, in words', () => {
  const text = record.serialize(sample());
  assert.match(text, /^- Why: The checkout redesign rewrites billing/m);
  assert.match(text, /^- Said by: the user on 2026-12-07: "don't touch billing until the checkout-redesign branch is merged"$/m);
  assert.match(text, /^- Applies to: `src\/billing\/\*\*`$/m);
  assert.match(text, /^- Ends when: the branch `checkout-redesign` is merged$/m);
});

test('ids are made from the rule and never collide', () => {
  assert.strictEqual(record.makeId("Don't touch billing until Friday"), 'dont-touch-billing-until-friday');
  assert.strictEqual(record.makeId('Use pnpm, not npm', ['use-pnpm-not-npm']), 'use-pnpm-not-npm-2');
  assert.strictEqual(record.makeId('!!!'), 'rule');
});

test('decisions are found; questions and ordinary requests are not', () => {
  const yes = [
    "Add a health endpoint. Oh and don't touch billing until Friday because finance is auditing it.",
    'From now on we use pnpm, not npm.',
    'We agreed that every handler validates its input.',
    'Leave the invoice page alone until the redesign is merged.',
    'Never commit directly to main.',
  ];
  const no = [
    'Add a health endpoint to src/api.',
    'Why do we never commit to main?',
    'Should we always validate input?',
    'Fix the failing test in test/invoice.test.js',
    '<pasted_content id="x">\nNever do this. Always do that.\n</pasted_content id="x">',
    '',
  ];
  for (const prompt of yes) assert.strictEqual(detect.decisionSentences(prompt).length, 1, prompt);
  for (const prompt of no) assert.deepStrictEqual(detect.decisionSentences(prompt), [], prompt);
});

test('the guess from one sentence: scope, end, why and kind', (t) => {
  const dir = makeFixture();
  t.after(() => removeFixture(dir));
  process.env.PRECEDENT_NOW = '2026-12-07T12:00:00'; // a Monday
  t.after(() => { delete process.env.PRECEDENT_NOW; });
  execFileSync('git', ['branch', 'checkout-redesign'], { cwd: dir });

  const friday = detect.guessFields("Oh and don't touch billing until Friday because finance is auditing it.", dir);
  assert.strictEqual(friday.rule, "Don't touch billing until Friday because finance is auditing it.");
  assert.strictEqual(friday.kind, 'prohibition');
  assert.deepStrictEqual(friday.applies_to, ['src/billing/**']);
  assert.deepStrictEqual(friday.ends_when, ['date:2026-12-11']);
  assert.strictEqual(friday.why, 'finance is auditing it');
  assert.deepStrictEqual(friday.trigger, { tools: ['Edit', 'Write', 'Bash'], path_glob: 'src/billing/**' });

  const merged = detect.guessFields('Leave src/billing/invoice.js alone until the redesign is merged.', dir);
  assert.deepStrictEqual(merged.applies_to, ['src/billing/invoice.js']);
  assert.deepStrictEqual(merged.ends_when, ['branch-merged:checkout-redesign']);

  const pnpm = detect.guessFields("From now on we use pnpm, not npm, because the lockfile is pnpm's.", dir);
  assert.strictEqual(pnpm.kind, 'convention');
  assert.deepStrictEqual(pnpm.applies_to, ['all']);
  assert.ok(new RegExp(pnpm.trigger.command_regex).test('npm test'));
  assert.ok(new RegExp(pnpm.trigger.command_regex).test('cd app && npm install'));
  assert.ok(!new RegExp(pnpm.trigger.command_regex).test('pnpm test'));

  const tests = detect.guessFields('Always run the tests with --runInBand.', dir);
  assert.deepStrictEqual(tests.applies_to, ['task:tests']);

  const prose = detect.guessFields("Don't deploy until the client signs off.", dir);
  assert.deepStrictEqual(prose.ends_when, ['prose:the client signs off']);
});

test('a word that is also a folder name only scopes a rule where the sentence treats it as a place', (t) => {
  const dir = makeFixture();
  t.after(() => removeFixture(dir));
  const scope = (sentence) => detect.guessFields(sentence, dir).applies_to;
  for (const place of ["Don't touch billing until Friday.", 'Stay out of billing.', 'Leave the billing code alone.',
    'Hands off billing for now.', 'billing is off limits this sprint.', 'Never skip the billing tests.']) {
    assert.deepStrictEqual(scope(place), ['src/billing/**'], place);
  }
  for (const word of ['Customer billing: always round half up.', 'We discussed billing with finance and agreed to keep invoices immutable.',
    'Prefer the api over scraping.']) {
    assert.deepStrictEqual(scope(word).filter((s) => s.startsWith('src/')), [], word);
  }
  // Code in backticks is not a command; a real command is.
  assert.deepStrictEqual(detect.commandsIn('Wrap it in `except (OSError, PermissionError):` and run `uv run --frozen pytest` or `./scripts/test fast`.'),
    ['uv run --frozen pytest', './scripts/test fast']);
  const banned = detect.guessFields('FORBIDDEN: `uv pip install`, `@latest` syntax', dir);
  assert.strictEqual(banned.kind, 'prohibition');
  assert.ok(new RegExp(banned.trigger.command_regex).test('uv pip install requests') && !new RegExp(banned.trigger.command_regex).test('uv add requests'));
});

test('the managed section is added, replaced and removed without touching other lines', () => {
  const own = '# Shop\n\n- Run tests with `npm test`.\n';
  const added = withSection(own, ['- Rule one.']);
  assert.ok(added.startsWith(own), 'own lines first, untouched');
  assert.ok(added.includes(`${START}\n## Project memory\n`) && added.trimEnd().endsWith(END));
  const replaced = withSection(added, ['- Rule two.']);
  assert.ok(replaced.includes('- Rule two.') && !replaced.includes('- Rule one.'));
  assert.strictEqual(replaced.split(START).length, 2, 'still one section');
  assert.strictEqual(withSection(replaced, []), own, 'removing it gives the original file back');
  assert.strictEqual(withSection('', []), '', 'no rules, no file content');
});

test('regenerate: project-wide rules go to CLAUDE.md, folder rules to .claude/rules, the rest stay in the record', (t) => {
  const dir = makeFixture();
  t.after(() => removeFixture(dir));
  const own = fs.readFileSync(path.join(dir, 'CLAUDE.md'), 'utf8');

  record.write(dir, sample());
  record.write(dir, { ...sample(), id: 'use-pnpm', rule: 'Use pnpm, not npm.', why: "The lockfile is pnpm's.", kind: 'convention',
    applies_to: ['all'], trigger: { tools: ['Bash'], command_regex: '\\bnpm\\b' }, ends_when: [], depends_on: [] });
  record.write(dir, { ...sample(), id: 'tests-in-band', rule: 'Run tests with --runInBand.', applies_to: ['task:tests'], ends_when: [] });
  record.write(dir, { ...sample(), id: 'old-rule', rule: 'An ended rule.', status: 'ended', applies_to: ['all'] });
  record.write(dir, { ...sample(), id: 'not-yet', rule: 'A pending rule.', status: 'pending', applies_to: ['all'] });

  assert.deepStrictEqual(regenerate(dir).sort(), ['.claude/rules/precedent-src-billing.md', 'CLAUDE.md']);
  const md = fs.readFileSync(path.join(dir, 'CLAUDE.md'), 'utf8');
  assert.ok(md.startsWith(own), "the project's own lines are untouched");
  const section = md.slice(md.indexOf(START));
  assert.match(section, /^- Use pnpm, not npm\. Why: The lockfile is pnpm's\. \[user, 2026-12-07\]$/m);
  for (const absent of ['src/billing', 'runInBand', 'ended rule', 'pending rule']) assert.ok(!section.includes(absent), absent);

  const rules = fs.readFileSync(path.join(dir, '.claude', 'rules', 'precedent-src-billing.md'), 'utf8');
  assert.ok(rules.startsWith('---\npaths:\n  - "src/billing/**"\n---\n'));
  assert.match(rules, /^- Do not edit files in src\/billing\/\. Why: .* Until the branch `checkout-redesign` is merged\. \[user, 2026-12-07\]$/m);
  assert.ok(!rules.includes('pnpm'));

  assert.deepStrictEqual(regenerate(dir), [], 'a second run changes nothing');

  // When the rules end, the generated lines go and the project's file is as it was.
  record.write(dir, { ...sample(), status: 'ended' });
  record.write(dir, { ...record.read(dir, 'use-pnpm'), status: 'superseded' });
  regenerate(dir);
  assert.strictEqual(fs.readFileSync(path.join(dir, 'CLAUDE.md'), 'utf8'), own);
  assert.ok(!fs.existsSync(path.join(dir, '.claude', 'rules', 'precedent-src-billing.md')));
  assert.strictEqual(record.readAll(dir).length, 5, 'every rule is still in the record');
});
