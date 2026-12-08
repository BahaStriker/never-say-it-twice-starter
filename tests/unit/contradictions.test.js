'use strict';
// Extension: a new rule that contradicts an active one. It is said at save time, with the
// older rule and who said it, and Claude asks which one wins. Nothing is held back: both
// stay in force until it is settled, in one of three ways (the new one wins, the old one
// wins, both stand).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const record = require('../../solution/lib/record');
const contradictions = require('../../solution/lib/contradictions');
const detect = require('../../solution/lib/detect');
const { recordedInput, runHook, runPrecedent, newSession } = require('../helpers/run-hook');
const { makeFixture, removeFixture } = require('../helpers/fixture');
const { hundredRules } = require('../helpers/hundred-rules');

function setup(t) {
  const project = makeFixture();
  t.after(() => removeFixture(project));
  fs.writeFileSync(path.join(project, 'gitconfig'), '[user]\n\tname = Jane Doe\n\temail = jane@example.invalid\n');
  const env = { GIT_CONFIG_GLOBAL: path.join(project, 'gitconfig') };
  const run = (...args) => { const out = runPrecedent(project, args, { env }); assert.strictEqual(out.code, 0, out.out); return out.out; };
  const said = (id, rule, ...more) => run('record', '--id', id, '--rule', rule, '--why', 'Agreed in the team.', '--source', rule, '--said-by', 'user', '--kind', 'decision', ...more);
  const start = () => runHook('SessionStart', recordedInput('session-start', { project, session: newSession() }), { env });
  return { project, env, run, said, start };
}
const UNSETTLED = 'Not settled which one wins';

test('a rule that says the opposite of an active one: said at save time with who said the older one, and three ways to settle it', (t) => {
  const { project, run, said, start } = setup(t);
  said('always-squash', 'Always squash-merge pull requests.');
  const out = run('remember', 'Never squash-merge pull requests, we want the full history.');
  const id = out.match(/saved ([a-z0-9-]+) \(active\)/)[1];
  for (const expected of [
    'CONTRADICTS an active rule: always-squash: "Always squash-merge pull requests."',
    'said by the user (Jane Doe, per git config) on ',
    'Both are in force until this is settled. Ask the user which one wins, in one question. Then:',
    `the new one wins:  precedent record --id ${id} --supersedes always-squash`,
    `the old one wins:  precedent forget ${id}`,
    `both stand:        precedent record --id ${id} --both-stand`,
  ]) assert.ok(out.includes(expected), `${expected}\n---\n${out}`);
  // Nothing is held back, and the record shows the open question.
  assert.deepStrictEqual([record.read(project, id).status, record.read(project, id).contradicts, record.read(project, 'always-squash').status], ['active', ['always-squash'], 'active']);
  assert.ok(fs.readFileSync(path.join(project, '.claude', 'memory', 'INDEX.md'), 'utf8').includes('| active, contradicts `always-squash` | Never squash-merge pull requests'));
  assert.ok(fs.readFileSync(path.join(project, '.claude', 'memory', `${id}.md`), 'utf8').includes('- Contradicts: `always-squash` (not settled which one wins)'));
  // A session that starts before it is settled is told, shortly.
  const told = start().context;
  assert.ok(told.includes(`${UNSETTLED}: "Never squash-merge pull requests, we want the full history." (${id}) contradicts "Always squash-merge pull requests." (always-squash).`), told);

  // The new one wins.
  const settled = run('record', '--id', id, '--supersedes', 'always-squash');
  assert.ok(!settled.includes('CONTRADICTS'), settled);
  assert.deepStrictEqual([record.read(project, 'always-squash').status, record.read(project, id).contradicts], ['superseded', []]);
  assert.ok(!start().context.includes(UNSETTLED));
});

test('a rule that tells to run what an active rule stops, or bans by name what one tells to use', (t) => {
  const { project, run, said, start } = setup(t);
  // The older rule stops a command; the new one tells to run it.
  run('record', '--id', 'no-publish', '--kind', 'prohibition', '--rule', 'Never run `npm publish` by hand.', '--why', 'Releases go through CI.',
    '--source', 'never publish by hand', '--said-by', 'user', '--command-regex', '(^|[;&|]\\s*)npm\\s+publish\\b');
  const release = said('release-next', 'Release a preview with `npm publish --tag next`.');
  assert.ok(release.includes('CONTRADICTS an active rule: no-publish: "Never run `npm publish` by hand."'), release);
  // Both stand (a preview is not a release): said once, and not raised again when the rule is edited.
  assert.ok(!run('record', '--id', 'release-next', '--both-stand').includes('CONTRADICTS'));
  assert.ok(!run('record', '--id', 'release-next', '--why', 'Previews are how testers get builds.').includes('CONTRADICTS'));
  assert.deepStrictEqual([record.read(project, 'release-next').contradicts, record.read(project, 'release-next').stands_with], [[], ['no-publish']]);
  assert.ok(!start().context.includes(UNSETTLED));

  // The older rule, said by a person, tells to use a tool; the new one says to stop using it.
  said('format-prettier', 'Format with `prettier` before committing.');
  const stop = said('no-prettier', 'Stop using prettier, it fights the linter.');
  assert.ok(stop.includes('CONTRADICTS an active rule: format-prettier:'), stop);
  // The old one wins: the new one is forgotten, and nothing is left open.
  run('forget', 'no-prettier');
  assert.ok(!start().context.includes(UNSETTLED));

  // And the other way round: an active rule bans by name what the new one tells to use.
  said('pnpm-only', 'Use pnpm, not npm.');
  assert.ok(said('npm-release', 'Use npm for the release scripts.').includes('CONTRADICTS an active rule: pnpm-only:'));
  // A new rule that tells to work in a folder an active rule freezes.
  run('record', '--id', 'billing-frozen', '--kind', 'prohibition', '--rule', 'Do not change files in src/billing.', '--why', 'A branch rewrites it.',
    '--source', "don't touch src/billing", '--said-by', 'user', '--applies-to', 'src/billing/**');
  const add = run('record', '--id', 'providers', '--kind', 'convention', '--rule', 'Add new payment providers under src/billing/providers.', '--why', 'One place.',
    '--source', 'providers go in src/billing/providers', '--said-by', 'user', '--applies-to', 'src/billing/providers/**');
  assert.ok(add.includes('CONTRADICTS an active rule: billing-frozen:'), add);
});

test('said in passing: the provisional record carries the contradiction, and Claude is told to ask which one wins', (t) => {
  const { project, env, said } = setup(t);
  said('always-squash', 'Always squash-merge pull requests.');
  const prompt = runHook('UserPromptSubmit', recordedInput('user-prompt-submit', { project, session: newSession(),
    change: { prompt: 'Add a health endpoint. From now on never squash-merge pull requests, we want the full history.' } }), { env });
  assert.ok(prompt.context.includes('CONTRADICTS an active rule: always-squash: "Always squash-merge pull requests."'), prompt.context);
  assert.ok(prompt.context.includes('Ask the user which one wins, in one question.'), prompt.context);
  const pending = record.readAll(project).find((r) => r.status === 'pending');
  assert.deepStrictEqual(pending.contradicts, ['always-squash']);
});

test('a contradicting rule that arrives through git is raised at the next session start', (t) => {
  const { project, env, said, start } = setup(t);
  const git = (name) => (...args) => execFileSync('git', ['-c', `user.name=${name}`, '-c', 'user.email=x@example.invalid', ...args], { cwd: project, encoding: 'utf8' });
  said('always-squash', 'Always squash-merge pull requests.');
  start();
  git('Jane Doe')('add', '-A');
  git('Jane Doe')('commit', '-q', '-m', 'Memory');
  start();
  record.write(project, { ...record.blank(), id: 'no-squash', status: 'active', said_by: 'user (Sam Lee, per git config)', date: '2026-12-01T09:00Z',
    rule: 'Never squash-merge pull requests.', why: 'We want the full history.', source: 'no more squashing' });
  git('Sam Lee')('add', '.claude/memory/no-squash.md');
  git('Sam Lee')('commit', '-q', '-m', 'A rule from Sam');
  const told = start().context;
  assert.ok(told.includes('1 new rule from Sam Lee'), told);
  assert.ok(told.includes(`${UNSETTLED}: "Never squash-merge pull requests." (no-squash) contradicts "Always squash-merge pull requests." (always-squash).`), told);
  assert.ok(env);
});

test('no false alarms: a hundred similar rules, the wording corpus, near-duplicates, other folders, and what is replaced by itself', (t) => {
  const { project, run, said } = setup(t);
  const pairs = (root) => { const all = record.readAll(root).filter((r) => r.status === 'active'); return all.flatMap((rec) => contradictions.find(rec, all).map((other) => `${rec.id} / ${other.id}`)); };

  // A hundred rules, many of which differ in one number only.
  const long = makeFixture();
  t.after(() => removeFixture(long));
  hundredRules(long);
  assert.deepStrictEqual(pairs(long), []);

  // The sentences of the wording corpus that are rules, kept as the hook would keep them.
  const corpus = makeFixture();
  t.after(() => removeFixture(corpus));
  const sentences = fs.readFileSync(path.join(__dirname, '..', 'wording', 'corpus.txt'), 'utf8').split('\n').filter((l) => l.startsWith('R ')).map((l) => l.slice(2));
  sentences.forEach((sentence, i) => record.write(corpus, { ...record.blank(), ...detect.guessFields(sentence, corpus), id: `r${i}`, status: 'active', said_by: 'user', date: '2026-12-01T09:00Z', source: sentence }));
  assert.ok(sentences.length >= 24);
  assert.deepStrictEqual(pairs(corpus), []);

  // Found on the public Python repo's record: a lesson about how a command is started, and
  // the project's own lines that already start it the right way.
  const python = makeFixture();
  t.after(() => removeFixture(python));
  const line = (id, rule) => record.write(python, { ...record.blank(), id, rule, source: rule, status: 'active', said_by: 'CLAUDE.md', origin: 'AGENTS.md', origin_line: `- ${rule}`, date: '2026-08-16' });
  line('framework', 'Framework: `uv run --frozen pytest`');
  line('cross-version', 'Cross-version testing: `uv run --frozen --python 3.11 pytest ...` to run one version.');
  record.write(python, { ...record.blank(), id: 'lesson', kind: 'lesson', status: 'active', said_by: 'observed-failure', date: '2026-12-08T00:26Z', source: 'pytest',
    rule: 'Use `uv run --frozen pytest`, not `pytest`.', why: 'x', trigger: { tools: ['Bash'], command_regex: '(^|[;&|]\\s*)pytest(\\s|$)' } });
  assert.deepStrictEqual(pairs(python), []);

  // Two rules that say the same thing, the same words about two folders, and unrelated rules.
  said('billing-1', 'Do not edit files in src/billing.', '--applies-to', 'src/billing/**', '--kind', 'prohibition');
  assert.ok(!said('billing-2', 'Never touch src/billing until Friday.', '--applies-to', 'src/billing/**', '--kind', 'prohibition').includes('CONTRADICTS'));
  said('api-tabs', 'Always indent with tabs in this folder.', '--applies-to', 'src/api/**', '--kind', 'convention');
  assert.ok(!said('billing-tabs', 'Never indent with tabs in this folder.', '--applies-to', 'src/billing/**', '--kind', 'convention').includes('CONTRADICTS'));
  assert.ok(!said('cents', 'Money is stored as integer cents.').includes('CONTRADICTS'));
  // A line of CLAUDE.md that a new rule outdates is replaced where it stands, as before: nothing to ask.
  runHook('SessionStart', recordedInput('session-start', { project, session: newSession() }));
  const pnpm = run('remember', 'Use pnpm, not npm, the lockfile is pnpm\'s.');
  assert.ok(pnpm.includes('replaces: run-tests-npm-test') && !pnpm.includes('CONTRADICTS'), pnpm);
  assert.deepStrictEqual(pairs(project), []);
});
