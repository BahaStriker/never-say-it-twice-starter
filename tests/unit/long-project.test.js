'use strict';
// A long project: a hundred rules. The files Claude Code reads stay short, the rules that
// matter most come first, nothing is written twice, and every rule is still enforced,
// because enforcing is the hooks' work and does not depend on what CLAUDE.md shows.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const record = require('../../solution/lib/record');
const usage = require('../../solution/lib/usage');
const { START, END } = require('../../solution/lib/own-files');
const { recordedInput, runHook, newSession } = require('../helpers/run-hook');
const { makeFixture, removeFixture } = require('../helpers/fixture');

const denied = (result) => (result.json && result.json.hookSpecificOutput.permissionDecision === 'deny'
  ? result.json.hookSpecificOutput.permissionDecisionReason : null);
const two = (n) => String(n).padStart(2, '0');

// 40 bans on a command, 30 conventions with nothing a hook could match, and 30 rules for
// ten folders. Dates rise with the number, so the highest number is the newest.
function hundredRules(project) {
  const rule = (n, fields) => record.write(project, {
    ...record.blank(), status: 'active', said_by: 'user (Jane Doe, per git config)', date: `2026-11-${two(1 + (n % 28))}T10:${two(n % 60)}Z`,
    why: `reason number ${n}`, source: `what was said about number ${n}`, ...fields,
  });
  for (let n = 0; n < 40; n++) {
    rule(n, { id: `ban-${two(n)}`, kind: 'prohibition', rule: `Never run \`tool${n} deploy\`.`,
      trigger: { tools: ['Bash'], command_regex: `(^|[;&|]\\s*)tool${n}\\s+deploy(\\s|$)` } });
  }
  for (let n = 0; n < 30; n++) {
    rule(40 + n, { id: `habit-${two(n)}`, kind: 'convention', rule: `Feature flags for the widget${n} screen start with the prefix flag${n}.` });
  }
  for (let n = 0; n < 30; n++) {
    const folder = `src/m${n % 10}`;
    fs.mkdirSync(path.join(project, folder), { recursive: true });
    fs.writeFileSync(path.join(project, folder, 'main.js'), '// main\n');
    // Two rules for the folder and one for a single file in it.
    rule(70 + n, { id: `folder-${two(n)}`, kind: 'convention', rule: `Handlers in module ${n % 10} follow pattern number ${n}.`,
      applies_to: [n < 20 ? `${folder}/**` : `${folder}/main.js`] });
  }
}

test('a hundred rules: CLAUDE.md and the summary stay short, the most important rules first, nothing twice, all still enforced', (t) => {
  const project = makeFixture();
  t.after(() => removeFixture(project));
  hundredRules(project);
  // What makes a rule important, in this order: it blocks; it was broken before; it comes
  // up often; it is new.
  record.write(project, { ...record.read(project, 'ban-03'), enforce: 'block', broken_count: 2 });
  record.write(project, { ...record.read(project, 'habit-07'), enforce: 'block' });
  record.write(project, { ...record.read(project, 'ban-11'), broken_count: 3 });
  record.write(project, { ...record.read(project, 'ban-02'), broken_count: 1 });
  usage.bump(project, ['habit-01', 'habit-01', 'habit-01', 'ban-20']);

  const session = newSession();
  const input = (name, change) => recordedInput(name, { project, session, change });
  const started = runHook('SessionStart', input('session-start'));

  // CLAUDE.md: twelve rules, then one line for the rest.
  const md = fs.readFileSync(path.join(project, 'CLAUDE.md'), 'utf8');
  const section = md.slice(md.indexOf(START), md.indexOf(END)).split('\n');
  const written = section.filter((line) => line.startsWith('- '));
  assert.strictEqual(written.length, 12, `${written.length} rules written into CLAUDE.md`);
  const expectFirst = ['Never run `tool3 deploy`.', 'Feature flags for the widget7 screen', 'Never run `tool11 deploy`.', 'Never run `tool2 deploy`.',
    'Feature flags for the widget1 screen', 'Never run `tool20 deploy`.'];
  expectFirst.forEach((start, i) => assert.ok(written[i].startsWith(`- ${start}`), `line ${i + 1}: ${written[i]}`));
  // The rest of the twelve are the newest, newest first.
  const dates = written.slice(6).map((line) => line.match(/, (2026-[^\]]+)\]$/)[1]);
  assert.deepStrictEqual(dates, dates.slice().sort().reverse());
  assert.strictEqual(section[section.length - 2], '58 more rules are kept in `.claude/memory/` and still enforced. `precedent list` shows them all.');
  assert.ok(md.split('\n').length <= 30, `CLAUDE.md has ${md.split('\n').length} lines`);

  // Rules for a folder: one file per folder, not one per rule or per pattern.
  const rulesDir = path.join(project, '.claude', 'rules');
  const files = fs.readdirSync(rulesDir).sort();
  assert.deepStrictEqual(files, Array.from({ length: 10 }, (_, k) => `precedent-src-m${k}.md`));
  const m3 = fs.readFileSync(path.join(rulesDir, 'precedent-src-m3.md'), 'utf8');
  assert.deepStrictEqual(m3.split('\n').filter((line) => line.startsWith('  - ')), ['  - "src/m3/**"', '  - "src/m3/main.js"']);
  assert.strictEqual(m3.split('\n').filter((line) => line.startsWith('- ')).length, 3);
  assert.ok(m3.includes('- Only `src/m3/main.js`: Handlers in module 3 follow pattern number 23.'), m3);

  // Nothing is written twice anywhere.
  const everything = [md, ...files.map((name) => fs.readFileSync(path.join(rulesDir, name), 'utf8'))].join('\n');
  for (const rec of record.readAll(project)) {
    const times = everything.split(rec.rule).length - 1;
    assert.ok(times <= 1, `${rec.id} is written ${times} times`);
  }

  // What the session is told: the same twelve in the same order, and the count of the rest.
  const told = started.context.split('\n').filter((line) => line.startsWith('- '));
  assert.strictEqual(told.length, 12);
  assert.deepStrictEqual(told.map((line) => line.match(/\(id: ([a-z0-9-]+)\)$/)[1]),
    written.map((line) => record.readAll(project).find((r) => line.startsWith(`- ${r.rule}`)).id));
  assert.ok(started.context.includes('58 more rules are in force'), started.context.slice(-900));
  assert.ok(started.context.length < 6000, `the summary is ${started.context.length} characters`);

  // Every one of the hundred is still enforced.
  for (let n = 0; n < 40; n++) {
    const reason = denied(runHook('PreToolUse', input('pre-bash', { tool_input: { command: `tool${n} deploy --now` } })));
    assert.ok(reason && reason.includes(`Never run \`tool${n} deploy\`.`), `ban-${two(n)}: ${reason}`);
  }
  for (let k = 0; k < 10; k++) {
    const reason = denied(runHook('PreToolUse', input('pre-edit', { tool_input: { file_path: path.join(project, `src/m${k}/main.js`) } })));
    for (const n of [k, k + 10, k + 20]) assert.ok(reason && reason.includes(`pattern number ${n}.`), `folder-${two(n)}: ${reason}`);
  }
  // A rule with nothing a hook could match is brought up when a message is about what it
  // is about: the closest fit first, and each rule once per session.
  let heard = started.context;
  for (let n = 0; n < 30; n++) {
    const prompt = runHook('UserPromptSubmit', input('user-prompt-submit', { prompt: `Add a feature flag for the widget${n} screen that hides the banner.` }));
    const first = prompt.context.split('\n')[1] || '';
    assert.ok(heard.includes(`start with the prefix flag${n}.`) || first.includes(`start with the prefix flag${n}.`), `habit-${two(n)}: ${prompt.context}`);
    assert.ok(prompt.context.split('\n').length <= 9, 'at most eight rules are brought up with one message');
    heard += prompt.context;
  }
  // Coming up is counted: that is what "comes up most often" goes by.
  assert.strictEqual(usage.load(project)['ban-20'], 2);
});
