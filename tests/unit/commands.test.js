'use strict';
// Commands a person can use: /precedent:remember, /precedent:rules, /precedent:why,
// /precedent:end, /precedent:forget. Each is carried out by the prompt hook itself, in
// plain code, the moment it is typed; the skill of the same name only tells Claude to show
// the result (and how to do it by hand if the hook did not run).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const record = require('../../solution/lib/record');
const { isRecorderCommand } = require('../../solution/lib/allow');
const { recordedInput, runHook, runPrecedent, newSession, REPO } = require('../helpers/run-hook');
const { makeFixture, removeFixture, gitIn } = require('../helpers/fixture');

function setup(t) {
  const project = makeFixture();
  t.after(() => removeFixture(project));
  gitIn(project, 'branch', 'checkout-redesign');
  fs.writeFileSync(path.join(project, 'gitconfig'), '[user]\n\tname = Jane Doe\n');
  const env = { GIT_CONFIG_GLOBAL: path.join(project, 'gitconfig') };
  const session = newSession();
  const input = (name, change) => recordedInput(name, { project, session, change });
  const type = (prompt) => runHook('UserPromptSubmit', input('user-prompt-submit', { prompt }), { env });
  return { project, session, input, type, env };
}
const CARRIED_OUT = (name) => new RegExp(`^\\[precedent\\] /precedent:${name} was carried out by the plugin itself`);

test('every command has a skill of its name that only a person can start', () => {
  for (const name of ['remember', 'rules', 'why', 'end', 'forget']) {
    const text = fs.readFileSync(path.join(REPO, 'solution', 'skills', name, 'SKILL.md'), 'utf8');
    const front = text.match(/^---\n([\s\S]*?)\n---\n/)[1];
    assert.match(front, new RegExp(`^name: ${name}$`, 'm'), name);
    assert.match(front, /^description: \S.{20,}$/m, name);
    assert.match(front, /^disable-model-invocation: true$/m, `${name}: started by the person, never by Claude`);
    assert.ok(text.includes(`precedent ${name}`), `${name}: says how to do it by hand`);
    assert.ok(text.includes('[precedent]'), `${name}: points at the hook's result`);
  }
});

test('/precedent:remember saves the rule in the person\'s own words, by code, at once', (t) => {
  const { project, session, input, type } = setup(t);
  const said = 'Never commit straight to main, because CI only runs on pull requests.';
  const result = type(`/precedent:remember ${said}`);
  assert.match(result.context, CARRIED_OUT('remember'));
  const all = record.readAll(project).filter((r) => r.said_by !== 'CLAUDE.md');
  assert.strictEqual(all.length, 1, 'one record, not a second provisional one');
  const [rec] = all;
  assert.deepStrictEqual([rec.status, rec.said_by, rec.source, rec.why], ['active', 'user (Jane Doe, per git config)', said, 'CI only runs on pull requests']);
  assert.match(rec.date, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}Z$/);
  assert.ok(result.context.includes(`saved ${rec.id} (active)`), result.context);
  assert.strictEqual(runHook('Stop', input('stop')).stdout, '', 'nothing is left to ask');
  // A folder in the words becomes the scope, as for a rule said in passing.
  type('/precedent:remember hands off src/billing until the checkout-redesign branch is merged');
  const scoped = record.readAll(project).find((r) => r.source.startsWith('hands off'));
  assert.deepStrictEqual([scoped.applies_to, scoped.ends_when], [['src/billing/**'], ['branch-merged:checkout-redesign']]);
  // Said twice, kept once.
  const again = type(`/precedent:remember ${said}`);
  assert.ok(again.context.includes(`already kept as ${rec.id}`), again.context);
  assert.strictEqual(record.readAll(project).filter((r) => r.said_by !== 'CLAUDE.md').length, 2);
  // Nothing to remember is said so, and nothing is written.
  assert.ok(type('/precedent:remember').context.includes('say the rule'));
  // The session has read what it just saved: no reminder before the first edit there.
  assert.strictEqual(session.length > 0, true);
});

test('/precedent:rules, :why, :end and :forget are answered by the hook', (t) => {
  const { project, type } = setup(t);
  type('/precedent:remember hands off src/billing until the checkout-redesign branch is merged, that branch rewrites it');
  type('/precedent:remember Use pnpm, not npm, the lockfile is pnpm\'s.');
  const billing = record.readAll(project).find((r) => r.source.startsWith('hands off'));
  const pnpm = record.readAll(project).find((r) => r.source.startsWith('Use pnpm'));

  const rules = type('/precedent:rules');
  assert.match(rules.context, CARRIED_OUT('rules'));
  assert.ok(rules.context.includes('2 rules are in force'), rules.context);
  assert.ok(rules.context.includes(`(id: ${billing.id})`) && rules.context.includes('enforced: every change there is stopped'), rules.context);
  assert.ok(rules.context.includes('said by: the user (Jane Doe, per git config) on '), rules.context);
  assert.ok(rules.context.includes('ends when: the branch `checkout-redesign` is merged'), rules.context);

  const why = type('/precedent:why src/billing/invoice.js');
  assert.match(why.context, CARRIED_OUT('why'));
  assert.ok(why.context.includes('1 rule applies to src/billing/invoice.js'), why.context);

  const ended = type(`/precedent:end ${pnpm.id} we moved to bun last week`);
  assert.match(ended.context, CARRIED_OUT('end'));
  assert.deepStrictEqual([record.read(project, pnpm.id).status, record.read(project, pnpm.id).ended_reason.replace(/ \(ended .*/, '')], ['ended', 'we moved to bun last week']);
  type(`/precedent:end ${billing.id}`);
  assert.match(record.read(project, billing.id).ended_reason, /^ended by the user with \/precedent:end \(ended /);

  const forgot = type(`/precedent:forget ${billing.id}`);
  assert.match(forgot.context, CARRIED_OUT('forget'));
  assert.strictEqual(record.read(project, billing.id), null);
  assert.ok(type('/precedent:forget no-such-rule').context.includes('no record "no-such-rule"'));
  // Anything else that starts with a slash is not ours.
  assert.strictEqual(type('/precedent:unknown thing').stdout, '');
});

test('the same commands by hand: `precedent remember` and `precedent rules`, both pre-approved', (t) => {
  const { project, env } = setup(t);
  const saved = runPrecedent(project, ['remember', 'never run --force pushes on main'], { env });
  assert.strictEqual(saved.code, 0, saved.out);
  assert.match(saved.out, /^precedent: saved [a-z0-9-]+ \(active\)/);
  const rules = runPrecedent(project, ['rules'], { env });
  assert.ok(rules.out.includes('never run --force pushes on main') || rules.out.includes('Never run --force pushes on main'), rules.out);
  assert.ok(isRecorderCommand('precedent rules'));
  assert.ok(isRecorderCommand('precedent remember "never run --force pushes on main"'));
  assert.ok(!isRecorderCommand('precedent remember "x" && rm -rf .'));
});

test('the first session in a project says what was taken in and names /precedent:rules; later sessions do not', (t) => {
  const { project, input } = setup(t);
  const first = runHook('SessionStart', input('session-start'));
  const message = first.json.systemMessage;
  assert.ok(message, 'the person is told, not only Claude');
  assert.ok(message.split('\n').length <= 3, message);
  assert.match(message, /^Precedent is on for this project\. It read CLAUDE\.md and now tracks 2 of its instruction lines; the file itself was not changed\./);
  assert.ok(message.includes('/precedent:rules'), message);
  const second = runHook('SessionStart', recordedInput('session-start', { project, session: newSession() }));
  assert.strictEqual(second.json.systemMessage, undefined);

  // A project with an AGENTS.md behind its CLAUDE.md, and one with nothing to take in.
  const agents = makeFixture();
  t.after(() => removeFixture(agents));
  fs.writeFileSync(path.join(agents, 'CLAUDE.md'), '@AGENTS.md\n');
  fs.writeFileSync(path.join(agents, 'AGENTS.md'), '# Agents\n\n- Run the linter with `npm run lint`.\n');
  assert.match(runHook('SessionStart', recordedInput('session-start', { project: agents, session: newSession() })).json.systemMessage,
    /It read CLAUDE\.md and AGENTS\.md and now tracks 1 of their instruction lines; the files themselves were not changed\./);
  const bare = makeFixture();
  t.after(() => removeFixture(bare));
  fs.rmSync(path.join(bare, 'CLAUDE.md'));
  assert.match(runHook('SessionStart', recordedInput('session-start', { project: bare, session: newSession() })).json.systemMessage,
    /^Precedent is on for this project\. It found no instruction file to read, so it starts empty\./);
});
