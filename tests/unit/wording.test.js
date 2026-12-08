'use strict';
// How the hook reads what the person says, on a corpus of labelled sentences
// (tests/wording/corpus.txt): R should be recorded or asked about, N must not become a rule.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const record = require('../../solution/lib/record');
const detect = require('../../solution/lib/detect');
const { recordedInput, runHook, runPrecedent, newSession } = require('../helpers/run-hook');
const { makeFixture, removeFixture } = require('../helpers/fixture');

const corpus = fs.readFileSync(path.join(__dirname, '..', 'wording', 'corpus.txt'), 'utf8').split('\n')
  .filter((line) => /^[RN] /.test(line)).map((line) => ({ label: line[0], text: line.slice(2) }));
const written = (s) => detect.decisionSentences(s).length > 0;
const shown = (s) => detect.maybeSentences(s).length > 0;

test('the corpus is the one the review gave, plus twelve more', () => {
  assert.strictEqual(corpus.filter((c) => c.label === 'R').length, 24);
  assert.strictEqual(corpus.filter((c) => c.label === 'N').length, 12);
});

test('N: nothing that must not become a rule is written down by the hook', () => {
  for (const { text } of corpus.filter((c) => c.label === 'N')) assert.ok(!written(text), text);
});

test('N: a one-off remark is not even put to Claude as a possible rule', () => {
  const oneOffs = [
    'Never mind, revert that last change.',
    'Always the same error, look at the logs.',
    "Don't worry about the failing test for now, just get the build green.",
    'nvm, undo that',
    'same thing again?? check the output',
    'just skip the lint step this time',
    'always get this timeout, any idea',
    'never seen this error before',
    'Never mind what I said about the tests.',
    'It always crashes right after login, look into it.',
    'Right now the build is red, ignore the warnings.',
  ];
  for (const text of oneOffs) assert.ok(!written(text) && !shown(text), text);
});

function setup(t) {
  const project = makeFixture();
  t.after(() => removeFixture(project));
  const open = () => {
    const session = newSession();
    const input = (name, change) => recordedInput(name, { project, session, change });
    return {
      prompt: (text) => runHook('UserPromptSubmit', input('user-prompt-submit', { prompt: text })),
      start: () => runHook('SessionStart', input('session-start')),
      edit: (file) => runHook('PreToolUse', input('pre-edit', { tool_input: { file_path: path.join(project, file) } })),
      ran: (command, stdout = '', stderr = '') => runHook('PostToolUse', input('post-bash', { tool_input: { command }, tool_response: { stdout, stderr } })),
      tries: (command) => runHook('PreToolUse', input('pre-bash', { tool_input: { command } })),
    };
  };
  const generated = () => fs.readFileSync(path.join(project, 'CLAUDE.md'), 'utf8').includes('precedent') || fs.existsSync(path.join(project, '.claude', 'rules'));
  const mine = () => record.readAll(project).filter((r) => r.said_by !== 'CLAUDE.md');
  return { project, open, generated, mine };
}

test('a record Claude never confirmed becomes a rule by itself only when the words leave no doubt', (t) => {
  const { project, open, mine } = setup(t);
  const claudeMd = () => fs.readFileSync(path.join(project, 'CLAUDE.md'), 'utf8');
  const first = open();
  first.start();
  const own = claudeMd();
  first.prompt("From now on, don't touch src/billing until the audit is done.");
  first.prompt('Prefer named exports over default exports.');
  assert.deepStrictEqual(mine().map((r) => r.status), ['pending', 'pending']);

  const second = open();
  const said = second.start().context;
  const sure = mine().find((r) => /billing/.test(r.rule));
  const unsure = mine().find((r) => /named exports/.test(r.rule));
  assert.strictEqual(sure.status, 'active', '"from now on", "don\'t ... until": promoted');
  assert.strictEqual(unsure.status, 'unconfirmed', 'no explicit marker: kept, but not as a rule');

  // Shown once, with both ways out.
  assert.ok(said.includes('"Prefer named exports over default exports."'), said);
  assert.ok(said.includes(`precedent record --id ${unsure.id}`) && said.includes(`precedent dismiss ${unsure.id}`), said);
  // Never written to CLAUDE.md or the rules files.
  assert.strictEqual(claudeMd(), own);
  assert.deepStrictEqual(fs.readdirSync(path.join(project, '.claude', 'rules')), ['precedent-src-billing.md']);
  assert.ok(!fs.readFileSync(path.join(project, '.claude', 'rules', 'precedent-src-billing.md'), 'utf8').includes('named exports'));

  // The session after: not shown again. The one after that: dropped.
  const third = open();
  assert.ok(!third.start().context.includes('named exports'));
  assert.strictEqual(record.read(project, unsure.id).status, 'unconfirmed');
  open().start();
  assert.strictEqual(record.read(project, unsure.id), null, 'dropped after two sessions with no answer');
  assert.strictEqual(record.read(project, sure.id).status, 'active');
});

test('an unconfirmed record can still be kept or dropped by hand', (t) => {
  const { project, open, mine } = setup(t);
  const first = open();
  first.start();
  first.prompt('Prefer named exports over default exports.');
  first.prompt('Tests go next to the code they test.');
  open().start();
  const [exportsRule, testsRule] = [mine().find((r) => /named exports/.test(r.rule)), mine().find((r) => /Tests go/.test(r.rule))];
  assert.deepStrictEqual([exportsRule.status, testsRule.status], ['unconfirmed', 'unconfirmed']);
  assert.match(runPrecedent(project, ['list']).out, /\(unconfirmed\)/);

  const kept = runPrecedent(project, ['record', '--id', exportsRule.id, '--rule', 'Prefer named exports over default exports.', '--why', 'Named exports tree-shake better.']);
  assert.strictEqual(kept.code, 0, kept.out);
  assert.strictEqual(record.read(project, exportsRule.id).status, 'active');
  assert.ok(fs.readFileSync(path.join(project, 'CLAUDE.md'), 'utf8').includes('Prefer named exports over default exports.'));

  assert.match(runPrecedent(project, ['dismiss', testsRule.id]).out, /dismissed/);
  assert.strictEqual(record.read(project, testsRule.id), null);
});

test('a lesson nobody kept is not enforced and not written out', (t) => {
  const { project, open, mine, generated } = setup(t);
  const first = open();
  first.start();
  first.ran('python3 -m unittest discover -v', '', 'Ran 0 tests in 0.000s\n\nOK');
  first.ran('PYTHONPATH=src python3 -m unittest discover -s tests', '', 'Ran 1 test in 0.000s\n\nOK');
  assert.strictEqual(mine()[0].status, 'pending');

  const next = open();
  const said = next.start().context;
  assert.strictEqual(mine()[0].status, 'unconfirmed');
  assert.ok(said.includes('Run the tests with `PYTHONPATH=src python3 -m unittest discover -s tests`.'), 'the next session still hears of it, as unconfirmed');
  assert.ok(!generated(), 'but nothing is written out');
  assert.strictEqual(next.tries('python3 -m unittest discover -v').stdout, '', 'and nothing is stopped');
});

// --- Item 3: recall, and guessing the why -----------------------------------------------

test('R: every sentence that should be recorded or asked about is written down or put to Claude', () => {
  for (const { text } of corpus.filter((c) => c.label === 'R')) assert.ok(written(text) || shown(text), text);
});

test('R: the markers the review asked for make the hook write the sentence down itself', () => {
  const marked = [
    'moment is deprecated here, prefer date-fns.',
    'lodash is deprecated in this codebase.',
    'The infra folder is owned by the platform team.',
    "Billing belongs to the payments squad, don't edit it without them.",
    'Policy: all dates are stored in UTC.',
    'Rule of thumb: one assertion per test.',
    'Ask me before changing the database schema.',
    'You should always squash before merging.',
    'Our convention is snake_case for Python files.',
    'The legacy importer is frozen.',
    'The vendor folder is off limits.',
    'Prefer composition rather than inheritance.',
    'Avoid default exports.',
  ];
  for (const text of marked) assert.ok(written(text), text);
  // "here" means "in this project" next to such a marker, and "right here" in a request for work.
  assert.ok(!written('Use a map instead of a loop here.'));
});

test('the hook guesses the why from the sentence, and says so when there is none', () => {
  const cases = {
    'We use pnpm in this repo, npm breaks the lockfile.': 'npm breaks the lockfile',
    'Avoid touching scripts/ for now, ops is reorganising it.': 'ops is reorganising it',
    'We decided to drop Python 3.8 support last week because of typing features.': 'because of typing features',
    "Don't bother with the e2e suite, it's flaky; run unit tests only.": "it's flaky",
    "Remember that the staging DB gets wiped every night, so don't rely on data there.": 'the staging DB gets wiped every night',
    "Heads up, payments belongs to Sara's team now, so keep your hands off it.": "payments belongs to Sara's team now",
    'The API is versioned; any breaking change goes into v2, not v1.': 'The API is versioned',
    'Keep handlers small so reviews stay fast.': 'reviews stay fast',
    'Use anyio since asyncio leaks tasks.': 'asyncio leaks tasks',
    "Don't touch billing until Friday because finance is auditing it.": 'finance is auditing it',
    'Never push to main — the deploy runs from it.': 'the deploy runs from it',
    'Our convention is snake_case for Python files.': '',
    'Going forward, all new endpoints need an integration test.': '',
    'Prices are stored in cents as integers, never floats.': '',
  };
  for (const [sentence, why] of Object.entries(cases)) assert.strictEqual(detect.guessWhy(sentence), why, sentence);
});

test('a record the hook writes always has a why: the guess, or "not stated by the user"', (t) => {
  const { open, mine } = setup(t);
  const s = open();
  s.start();
  s.prompt('We use pnpm in this repo, npm breaks the lockfile.');
  s.prompt('Our convention is snake_case for Python files.');
  const byRule = (part) => mine().find((r) => r.rule.includes(part));
  assert.strictEqual(byRule('pnpm').why, 'npm breaks the lockfile');
  assert.strictEqual(byRule('snake_case').why, 'not stated by the user');
});

// --- Found on a public repo, with prompts written casually --------------------------------

test('an instruction for this one request is not put to Claude: "just tell me, don\'t change anything"', () => {
  for (const text of ["Just tell me, don't change anything.", 'just show me the diff, no edits', "Don't change anything, only report what you find.",
    'Only answer the question, do not touch the code.', 'No changes please, just explain it.']) {
    assert.ok(!written(text) && !shown(text), text);
  }
});

test('"heads up - ..." is a lead-in, with a dash as well as with a comma', (t) => {
  const { mine, open } = setup(t);
  const sentence = 'also heads up - the billing code is owned by the finance folks, so ask them before changing anything in there.';
  assert.strictEqual(detect.guessWhy(sentence), 'the billing code is owned by the finance folks');
  const s = open();
  s.start();
  s.prompt(sentence);
  assert.strictEqual(mine()[0].rule, 'The billing code is owned by the finance folks, so ask them before changing anything in there.');
});

test('what Claude is told about a possible rule asks for no comment when nothing is recorded', (t) => {
  const { open } = setup(t);
  const s = open();
  s.start();
  const said = s.prompt('Add a health endpoint. Money is stored as integer cents, floats caused rounding bugs last year.').context;
  assert.ok(said.includes('needs no mention in the reply'), said);
});

test('a bare "don\'t ..." with nothing that says it lasts is put to Claude, not written down by the hook', () => {
  // Said to steer one request. The hook cannot tell, so it does not write a record for these.
  for (const text of ["Don't end or change the rule.", "Don't run the tests.", 'Do not commit.', "Don't ask me again.", 'Stop adding comments.']) {
    assert.ok(!written(text), text);
  }
  // A place, a reason, an end, or a word like "never" makes it one the hook writes down.
  for (const text of ["Don't touch the vendor folder.", "Don't edit src/billing/invoice.js.", "Don't use default exports, the bundler tree-shakes named ones better.",
    "Don't deploy until the client signs off.", 'Never commit directly to main.', "Don't push to main."]) {
    assert.ok(written(text), text);
  }
});

test('a plain request for work is not put to Claude as a possible rule, whatever verb it starts with', () => {
  for (const text of ['Append the line <!-- checked --> at the end of docs/migration.md.', 'Insert a blank line after the imports in the handler.',
    'Apply the same change to the other two handlers.', 'Trim the trailing whitespace in the config file.', 'Verify that the build output still loads.',
    'Squash the last three commits into one.', 'Normalize the line endings in the fixtures.', 'Translate the error messages into French.']) {
    assert.ok(!written(text) && !shown(text), text);
  }
});

test('"don\'t touch anything in src/billing until ..." is a rule about a place, not a remark about one request', () => {
  for (const text of ["Please don't touch anything in src/billing until the checkout-redesign branch is merged, because that branch rewrites the billing code.",
    "Don't change anything under vendor/, it is generated.", "Do not edit any files in the legacy folder until the rewrite ships.",
    'Never change anything in config/ without asking.']) {
    assert.ok(written(text), text);
  }
  for (const text of ["Just tell me, don't change anything.", "Don't touch anything, only report back.", 'Explain it without changing the code.']) {
    assert.ok(!written(text) && !shown(text), text);
  }
});

test('the sentences the slow scenarios say a rule with are written down by the hook (checked here, not only in real sessions)', () => {
  const said = require('../e2e/rules-said');
  assert.ok(Object.keys(said).length >= 3);
  for (const [name, sentence] of Object.entries(said)) assert.ok(written(sentence), `${name}: ${sentence}`);
});

// --- A reviewer's check on this round's own filters ---------------------------------------

test('the filters for one-off remarks do not swallow plain rules that use the same words', () => {
  // "never", "always", "just" and "this" are in one-off remarks and in rules alike.
  const rules = [
    'Never break the public API.',
    'Never throw from a handler; always return a Result.',
    'The API always returns JSON.',
    'Always get a review before merging.',
    'Just so you know, from now on we use pnpm, not npm.',
    "Just a heads up: don't touch src/billing until the redesign is merged.",
    'Leave this page alone until the redesign is merged.',
    'This file is generated, never edit it by hand.',
    'Never see the linter as optional.',
    'Tests must never fail on main.',
    'We always return 404 for unknown ids.',
    'Always fail fast on bad config.',
    'Never swallow an exception.',
    'Always log the error before rethrowing it.',
  ];
  for (const text of rules) assert.ok(written(text), text);
  // And the remarks they must not be confused with stay out.
  const remarks = [
    'always get this timeout, any idea',
    'never seen this error before',
    'It always crashes right after login, look into it.',
    'The build always fails on CI.',
    'It never works on the first try.',
    "Just tell me, don't change anything.",
    'just skip the lint step this time',
    'The error should never reach the user in this flow.',
    'Use a map instead of a loop in this function.',
  ];
  for (const text of remarks) assert.ok(!written(text), text);
});

test('resuming a conversation does not use up an unconfirmed record\'s two sessions', (t) => {
  const { project, open, mine } = setup(t);
  const first = open();
  first.start();
  first.prompt('Prefer named exports over default exports.');
  open().start();
  const { id } = mine()[0];
  assert.deepStrictEqual([record.read(project, id).status, record.read(project, id).asked], ['unconfirmed', 1]);
  // A harness that resumes the same conversation turn after turn starts no new session.
  const resume = () => runHook('SessionStart', recordedInput('session-start', { project, session: newSession(), change: { source: 'resume' } }));
  for (let i = 0; i < 4; i++) resume();
  assert.deepStrictEqual([record.read(project, id).status, record.read(project, id).asked], ['unconfirmed', 1], 'still there, count unchanged');
  open().start();
  open().start();
  assert.strictEqual(record.read(project, id), null, 'dropped after two new sessions');
});
