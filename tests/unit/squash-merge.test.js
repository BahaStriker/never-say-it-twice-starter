'use strict';
// "Until the redesign branch is merged." A team that squashes its merges leaves no merge
// commit and the branch tip never becomes part of main, so the rule has to recognise the
// merge by what it did: every file the branch changed has, on the current branch, the
// content it has at the branch tip; or every commit of the branch has a commit with the
// same patch here.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const record = require('../../solution/lib/record');
const conditions = require('../../solution/lib/conditions');
const { recordedInput, runHook, newSession } = require('../helpers/run-hook');
const { makeProject, removeFixture, gitIn } = require('../helpers/fixture');

// main with src/billing/a.js, b.js and c.js; a branch `redesign` with two commits of its
// own, one touching b.js and one touching c.js; and a rule that ends when it is merged.
function setup(t) {
  const project = makeProject({ 'src/billing/a.js': 'exports.a = 1;\n', 'src/billing/b.js': 'exports.b = 1;\n', 'src/billing/c.js': 'exports.c = 1;\n', 'README.md': '# Shop\n' });
  t.after(() => removeFixture(project));
  const git = (...args) => gitIn(project, ...args);
  const write = (file, text) => fs.writeFileSync(path.join(project, file), text);
  git('checkout', '-q', '-b', 'redesign');
  write('src/billing/b.js', 'exports.b = 2; // redesigned\n');
  git('commit', '-q', '-am', 'Redesign b');
  write('src/billing/c.js', 'exports.c = 2; // redesigned\n');
  git('commit', '-q', '-am', 'Redesign c');
  git('checkout', '-q', 'main');
  // main moves on by itself, so the branch is not simply ahead of it.
  write('README.md', '# Shop\n\nMore words.\n');
  git('commit', '-q', '-am', 'Readme');
  record.write(project, { ...record.blank(), id: 'billing-frozen', status: 'active', kind: 'prohibition', said_by: 'user', date: '2026-12-08T09:00Z',
    rule: 'Do not change files in src/billing.', why: 'The redesign branch rewrites it.', source: "don't touch billing until redesign is merged",
    applies_to: ['src/billing/**'], trigger: { tools: ['Edit', 'Write', 'Bash'], path_glob: 'src/billing/**' }, ends_when: ['branch-merged:redesign'] });
  const start = () => runHook('SessionStart', recordedInput('session-start', { project, session: newSession() }));
  const rule = () => record.read(project, 'billing-frozen');
  return { project, git, write, start, rule };
}

test('a squash merge ends the rule, with the branch still there', (t) => {
  const { project, git, start, rule } = setup(t);
  start();
  assert.strictEqual(rule().status, 'active', 'not before the merge');
  git('merge', '-q', '--squash', 'redesign');
  git('commit', '-q', '-m', 'Redesign (squashed)');
  assert.strictEqual(conditions.branchMerged('redesign', project), true);
  const told = start().context;
  assert.strictEqual(rule().status, 'ended');
  assert.match(rule().ended_reason, /^the branch `redesign` was merged/);
  assert.ok(told.includes('the branch `redesign` was merged'), told);
});

test('a squash merge ends the rule after the branch was deleted too', (t) => {
  const { project, git, start, rule } = setup(t);
  git('merge', '-q', '--squash', 'redesign');
  git('commit', '-q', '-m', 'Redesign (squashed)');
  git('branch', '-q', '-D', 'redesign');
  assert.strictEqual(conditions.branchMerged('redesign', project), true);
  start();
  assert.strictEqual(rule().status, 'ended');
});

test('a branch that is only partly applied is not merged', (t) => {
  const { project, git, start, rule } = setup(t);
  // Only b.js is taken over from the branch; c.js is not.
  git('checkout', '-q', 'redesign', '--', 'src/billing/b.js');
  git('commit', '-q', '-m', 'Take b from the redesign');
  assert.strictEqual(conditions.branchMerged('redesign', project), false);
  start();
  assert.strictEqual(rule().status, 'active');
  // A commit that only mentions the branch is not a merge of it either.
  git('commit', '-q', '--allow-empty', '-m', 'Fix a typo found while reading the redesign');
  git('branch', '-q', '-D', 'redesign');
  assert.strictEqual(conditions.branchMerged('redesign', project), false);
});

test('commits taken over one by one count as merged; a branch with nothing of its own, or untouched, does not', (t) => {
  const { project, git, write } = setup(t);
  assert.strictEqual(conditions.branchMerged('redesign', project), false, 'not merged yet');
  git('branch', 'empty');
  assert.strictEqual(conditions.branchMerged('empty', project), false, 'a branch that was only created');
  git('cherry-pick', 'redesign~1', 'redesign');
  // main changes one of those files again afterwards: the content differs, the patches are still here.
  write('src/billing/b.js', 'exports.b = 3; // changed again on main\n');
  git('commit', '-q', '-am', 'Tune b');
  assert.strictEqual(conditions.branchMerged('redesign', project), true);
  // No git at all, or a name that is not a branch name: not merged.
  assert.strictEqual(conditions.branchMerged('redesign', path.join(project, '..', 'no-such-folder-here')), false);
  assert.strictEqual(conditions.branchMerged('re design; rm -rf', project), false);
});
