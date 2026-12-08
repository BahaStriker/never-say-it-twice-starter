'use strict';
// Team memory through git. Rules are one file per rule inside the project, so a team can
// commit .claude/memory/ and share it. Two things make that work:
//   - a rule file changes only when the rule does (counters live in .usage.json, which
//     the folder's own .gitignore keeps out of git), so two people never conflict on it;
//   - rules that arrive through git from someone else are announced once.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const record = require('../../solution/lib/record');
const { recordedInput, runHook, runPrecedent, newSession } = require('../helpers/run-hook');
const { makeFixture, removeFixture } = require('../helpers/fixture');

function setup(t) {
  const project = makeFixture();
  t.after(() => removeFixture(project));
  fs.writeFileSync(path.join(project, 'gitconfig'), '[user]\n\tname = Jane Doe\n\temail = jane@example.invalid\n');
  const env = { GIT_CONFIG_GLOBAL: path.join(project, 'gitconfig') };
  const as = (name) => (...args) => execFileSync('git', ['-c', `user.name=${name}`, '-c', `user.email=${name.split(' ')[0].toLowerCase()}@example.invalid`, ...args], { cwd: project, encoding: 'utf8' });
  const start = () => runHook('SessionStart', recordedInput('session-start', { project, session: newSession() }), { env });
  const memory = path.join(project, '.claude', 'memory');
  const ruleFiles = () => Object.fromEntries(fs.readdirSync(memory).filter((n) => n.endsWith('.md') && n !== 'INDEX.md').map((n) => [n, fs.readFileSync(path.join(memory, n), 'utf8')]));
  return { project, env, as, start, memory, ruleFiles };
}

test('a rule file changes only when the rule does: counters stay out of it and out of git', (t) => {
  const { project, env, as, start, memory, ruleFiles } = setup(t);
  runPrecedent(project, ['record', '--id', 'api-style', '--kind', 'convention', '--rule', 'Handlers in src/api return plain objects.', '--why', 'The router serialises them.',
    '--source', 'handlers return plain objects', '--said-by', 'user', '--applies-to', 'src/api/**'], { env });
  start();
  const before = ruleFiles();
  // Sessions come and go, the rule comes up in a tool call and in a prompt: none of that is a change to a rule.
  const session = newSession();
  for (let i = 0; i < 3; i++) start();
  runHook('PreToolUse', recordedInput('pre-edit', { project, session, change: { tool_input: { file_path: path.join(project, 'src/api/users.js') } } }), { env });
  runHook('UserPromptSubmit', recordedInput('user-prompt-submit', { project, session: newSession(), change: { prompt: 'Add a handler in src/api for orders.' } }), { env });
  start();
  assert.deepStrictEqual(ruleFiles(), before);
  // What is counted is kept per checkout, and the folder itself tells git to leave it out.
  assert.ok(fs.existsSync(path.join(memory, '.usage.json')));
  assert.match(fs.readFileSync(path.join(memory, '.gitignore'), 'utf8'), /^\.usage\.json$/m);
  as('Jane Doe')('add', '-A');
  const staged = as('Jane Doe')('diff', '--cached', '--name-only');
  assert.ok(staged.includes('.claude/memory/api-style.md') && staged.includes('.claude/memory/INDEX.md'), staged);
  assert.ok(!staged.includes('.usage.json'), staged);
});

test('rules that arrive through git from someone else are announced once, to the person and to Claude', (t) => {
  const { project, env, as, start, memory } = setup(t);
  runPrecedent(project, ['record', '--id', 'old-export', '--kind', 'decision', '--rule', 'Keep the old export format.', '--why', 'A customer still reads it.',
    '--source', 'keep the old export for now', '--said-by', 'user'], { env });
  assert.ok(!start().context.includes('since your last session'), 'nothing to announce in the first session');
  as('Jane Doe')('add', '-A');
  as('Jane Doe')('commit', '-q', '-m', 'Project memory');
  assert.ok(!start().context.includes('since your last session'), 'my own commit is not news to me');

  // A teammate commits two new rules and ends one.
  const sam = { ...record.blank(), status: 'active', said_by: 'user (Sam Lee, per git config)', date: '2026-12-01T09:00Z', why: 'Agreed in the retro.' };
  record.write(project, { ...sam, id: 'no-friday-deploys', rule: 'No deploys on Fridays.', source: 'no more Friday deploys' });
  record.write(project, { ...sam, id: 'squash-merges', rule: 'Merge pull requests by squashing.', source: 'we squash from now on' });
  record.write(project, { ...record.read(project, 'old-export'), status: 'ended', ended_reason: 'the customer moved to the new format (ended 2026-12-02)' });
  as('Sam Lee')('add', '.claude/memory/no-friday-deploys.md', '.claude/memory/squash-merges.md', '.claude/memory/old-export.md');
  as('Sam Lee')('commit', '-q', '-m', 'Rules from the retro');

  const next = start();
  const line = 'Since your last session here, git brought in 2 new rules from Sam Lee ("No deploys on Fridays."; "Merge pull requests by squashing.") and 1 changed by Sam Lee ("Keep the old export format.", now ended).';
  assert.ok(next.context.includes(line), next.context);
  assert.ok(next.json.systemMessage.includes(line), JSON.stringify(next.json.systemMessage));
  // They are rules like any other from here on: told, written out, and on the one page.
  assert.ok(next.context.includes('- No deploys on Fridays. Why: Agreed in the retro. Said by the user (Sam Lee, per git config)'), next.context);
  assert.ok(fs.readFileSync(path.join(project, 'CLAUDE.md'), 'utf8').includes('- Merge pull requests by squashing.'));
  const index = fs.readFileSync(path.join(memory, 'INDEX.md'), 'utf8');
  assert.ok(index.includes('| active | No deploys on Fridays.') && index.includes('| ended | Keep the old export format.'), index);

  // Announced once.
  const after = start();
  assert.ok(!after.context.includes('since your last session') && after.json.systemMessage === undefined, after.context);
});
