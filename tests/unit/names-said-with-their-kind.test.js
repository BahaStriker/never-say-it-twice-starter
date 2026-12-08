'use strict';
// The cost of the lowercase rule: a lowercase name with a number that the project does
// not have is removed like a passphrase. An attempt to lower that cost without keeping a
// passphrase: a word is a name when the sentence itself says what kind of thing it is.
//   - its kind stands right before or right after it: "the branch X", "the X branch",
//     "queue X", "bucket X", "die Datenbank X";
//   - it stands where a command takes a name: "npm run X", "run X", "ssh into X";
//   - it is written the way tests are named: test_...
// A passphrase is not introduced like that: it is entered, typed, given, wanted, used with.
const test = require('node:test');
const assert = require('node:assert');

const record = require('../../solution/lib/record');
const { scrub } = require('../../solution/lib/scrub');
const { recordedInput, runHook, runPrecedent, newSession, removeSession } = require('../helpers/run-hook');
const { makeProject, removeFixture } = require('../helpers/fixture');

const join = (...parts) => parts.join('');
const clean = (text) => scrub(text, []);

test('a lowercase name said with its kind stays, with no project to ask', () => {
  for (const text of [
    'Never force-push to the branch orchard-refund-2.',
    'The otter-ledger-3 branch is frozen until the audit ends.',
    'Jobs on the queue parcel_retry_v2 are never purged by hand.',
    'Always build from the image nimbus-api-4-slim.',
    'Uploads go to the bucket willow-exports-2025, never to local disk.',
    'Run npm run sorrel-lint-2 before every commit.',
    'Always run plover-sync-3 after a migration.',
    'ssh into heron-worker-07 only through the bastion.',
    'The test test_parcel_refund_after_30_days must never be skipped.',
    'Die Datenbank lager_stufe_2 wird nie direkt migriert.',
    'The flag basket_redesign_q4 stays off for customers.',
    'Our package tidepool-icons-v3 is pinned, never bump it by hand.',
  ]) assert.strictEqual(clean(text), text);
});

test('a passphrase is still removed, also near such words', () => {
  const one = join('marble', '-comet', '-58');
  const two = join('walnut-', 'ferry-', '63-moss');
  const three = join('pebble_', 'mango_', '7_drift');
  const said = {
    [`it is ${one} now, for the lab I mean`]: 'it is [removed] now, for the lab I mean',
    [`when the server asks, give it ${one} and wait`]: 'when the server asks, give it [removed] and wait',
    [`the branch office wifi wants ${two} before it lets you on`]: 'the branch office wifi wants [removed] before it lets you on',
    [`after you run the script, enter ${three} at the prompt`]: 'after you run the script, enter [removed] at the prompt',
    [`From now on the nightly job starts with ${two}, never with my own account.`]: 'From now on the nightly job starts with [removed], never with my own account.',
    [`the build box unlocks once someone walks over and feeds it ${three}`]: 'the build box unlocks once someone walks over and feeds it [removed]',
  };
  for (const [text, expected] of Object.entries(said)) assert.strictEqual(clean(text), expected, text);
});

test('a rule about a command the project does not have yet keeps the name, in its text and in its pattern', () => {
  const decision = (r) => (r.json && r.json.hookSpecificOutput && r.json.hookSpecificOutput.permissionDecision) || 'none';
  const project = makeProject({ 'package.json': '{ "name": "shop", "scripts": { "build": "tsc" } }\n' });
  const session = newSession();
  try {
    const out = runPrecedent(project, ['record', '--rule', 'Never run `npm run kiwi-seed-2` here.', '--why', 'it wipes the staging data',
      '--source', 'never run npm run kiwi-seed-2 here', '--said-by', 'user', '--kind', 'prohibition', '--enforce', 'block', '--tools', 'Bash',
      '--command-regex', '(^|[;&|]\\s*)npm\\s+run\\s+kiwi-seed-2(\\s|$)']);
    assert.strictEqual(out.code, 0, out.out);
    const [rec] = record.readAll(project);
    assert.ok(rec.rule.includes('kiwi-seed-2') && rec.trigger.command_regex.includes('kiwi-seed-2'), JSON.stringify([rec.rule, rec.trigger]));
    const bash = (command) => decision(runHook('PreToolUse', recordedInput('pre-bash', { project, session, change: { tool_input: { command } } })));
    assert.deepStrictEqual([bash('npm run kiwi-seed-2'), bash('npm run d'), bash('npm run build')], ['deny', 'none', 'none']);
  } finally { removeFixture(project); removeSession(session); }
});

test('through the prompt hook: the rule is written down with the name, a passphrase beside it is not', () => {
  const phrase = join('marble', '-comet', '-58');
  const project = makeProject({ 'README.md': '# Shop\n' });
  const session = newSession();
  try {
    runHook('UserPromptSubmit', recordedInput('user-prompt-submit', { project, session,
      change: { prompt: `From now on never force-push to the branch orchard-refund-2, because finance reviews every commit there. The review box wants ${phrase} by the way.` } }));
    const all = record.readAll(project);
    assert.ok(all.some((r) => r.rule.includes('orchard-refund-2')), JSON.stringify(all.map((r) => r.rule)));
    assert.ok(!JSON.stringify(all).includes(phrase));
  } finally { removeFixture(project); removeSession(session); }
});

// Found in review: the kind does not make a name in a sentence that speaks of a secret,
// or in one where a person typed something. There a word of that shape is what the
// sentence is about, however it is written.
test('in a sentence about a secret the kind does not make a name', () => {
  const said = {
    [`the staging login is admin with ${join('test_falcon', '_22_drift')}`]: 'the staging login is admin with [removed]',
    [`my sudo password on the build box ${join('cactus_violin', '44_marble')}, use it if the installer stops`]: 'my sudo password on the build box [removed], use it if the installer stops',
    [`at the prompt I typed ${join('test_otter', '_41_lamp')} and it let me in`]: 'at the prompt I typed [removed] and it let me in',
  };
  for (const [text, expected] of Object.entries(said)) assert.strictEqual(clean(text), expected, text);
});
