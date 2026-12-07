'use strict';
// How the hook reads what the person says, on a corpus of labelled sentences
// (tests/wording/corpus.txt): R should be recorded or asked about, N must not become a rule.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const record = require('../../solution/lib/record');
const detect = require('../../solution/lib/detect');
const { recordedInput, runHook, runNsit, newSession } = require('../helpers/run-hook');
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
  const generated = () => fs.readFileSync(path.join(project, 'CLAUDE.md'), 'utf8').includes('never-say-it-twice') || fs.existsSync(path.join(project, '.claude', 'rules'));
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
  assert.ok(said.includes(`nsit record --id ${unsure.id}`) && said.includes(`nsit dismiss ${unsure.id}`), said);
  // Never written to CLAUDE.md or the rules files.
  assert.strictEqual(claudeMd(), own);
  assert.deepStrictEqual(fs.readdirSync(path.join(project, '.claude', 'rules')), ['nsit-src-billing.md']);
  assert.ok(!fs.readFileSync(path.join(project, '.claude', 'rules', 'nsit-src-billing.md'), 'utf8').includes('named exports'));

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
  assert.match(runNsit(project, ['list']).out, /\(unconfirmed\)/);

  const kept = runNsit(project, ['record', '--id', exportsRule.id, '--rule', 'Prefer named exports over default exports.', '--why', 'Named exports tree-shake better.']);
  assert.strictEqual(kept.code, 0, kept.out);
  assert.strictEqual(record.read(project, exportsRule.id).status, 'active');
  assert.ok(fs.readFileSync(path.join(project, 'CLAUDE.md'), 'utf8').includes('Prefer named exports over default exports.'));

  assert.match(runNsit(project, ['dismiss', testsRule.id]).out, /dismissed/);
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
