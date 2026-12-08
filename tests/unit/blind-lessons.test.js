'use strict';
// What the blind rounds taught (tests/phrasing/blind-*.txt: prompts written by someone
// who had not seen this code). The sentences below are not the blind ones: each stands for
// a kind of sentence the blind rounds showed the hook got wrong, so that the fix is for the
// kind and not for one wording.
const test = require('node:test');
const assert = require('node:assert');

const record = require('../../solution/lib/record');
const detect = require('../../solution/lib/detect');
const { scrub } = require('../../solution/lib/scrub');
const { isoDate, now } = require('../../solution/lib/project');
const { recordedInput, runHook, newSession } = require('../helpers/run-hook');
const { makeProject, removeFixture } = require('../helpers/fixture');

// What the hook writes down for one prompt, in a fresh project.
function written(t, prompt) {
  const project = makeProject({ 'src/api/users.js': 'x\n', 'src/billing/invoice.js': 'x\n', 'config/services.json': '{}\n', 'docs/api.md': '# API\n', 'migrations/001.sql': 'x\n' });
  t.after(() => removeFixture(project));
  runHook('UserPromptSubmit', recordedInput('user-prompt-submit', { project, session: newSession(), change: { prompt } }));
  return record.readAll(project);
}

test('an end said in words other than "until": once, while, for this sprint, after the 20th, for the next two weeks', (t) => {
  const end = (prompt) => { const [rec] = written(t, prompt); assert.ok(rec, `written down: ${prompt}`); return rec.ends_when; };
  assert.deepStrictEqual(end('Keep the legacy exporter in place, two customers still call it. Once the importer rewrite ships we can delete it.'), ['prose:the importer rewrite ships']);
  assert.deepStrictEqual(end('until Priya signs off dont rename any tables, she is mid-audit'), ['prose:Priya signs off']);
  assert.deepStrictEqual(end('For this release cycle we freeze the public API, partners are certifying against it.'), ['prose:this release cycle is over']);
  assert.deepStrictEqual(end('No schema changes while the load test is running, the numbers would be useless.'), ['prose:"the load test is running" is no longer true']);
  const today = now();
  const after20th = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + (today.getUTCDate() > 20 ? 1 : 0), 21));
  assert.deepStrictEqual(end('All pull requests need two approvals from now on. That ends after the 20th.'), [`date:${isoDate(after20th)}`]);
  const inTwoWeeks = new Date(today.getTime() + 14 * 24 * 3600 * 1000);
  assert.deepStrictEqual(end('For the next 2 weeks nobody deploys without telling ops, they are short-staffed.'), [`date:${isoDate(inTwoWeeks)}`]);
  // Words that only put things in order are not an end.
  assert.deepStrictEqual(end('From now on run the linter after the build, it catches import cycles.'), []);
  assert.deepStrictEqual(end('Never deploy on Fridays, the on-call rota is thin then.'), []);
  assert.deepStrictEqual(end('From now on, once a migration has run, never edit it.'), []);
});

test('remarks about the thing in front of us are not written down, whatever words they share with rules', () => {
  const oneOffs = [
    'Leave that function alone, just move the import above it.',
    "don't change those two lines, only update the comment",
    'the refactor is half through, from now on to the end of the file it should be camelCase too, complete it',
    'ok from now on down to line 80 it should say customerId, apply it',
    'I always forget how the date parser handles time zones.',
    'I can never tell which of these flags is the default.',
  ];
  for (const s of oneOffs) assert.deepStrictEqual(detect.decisionSentences(s), [], s);
  // The same words in a rule stay a rule.
  const rules = [
    "Don't touch that folder under src/billing until the redesign is merged.",
    'From now on, never add database calls to src/api/users.js, because that file is bundled into the client.',
    'I always want a test for every new endpoint, so regressions show up early.',
    'Leave the generated files alone, the build rewrites them.',
  ];
  for (const s of rules) assert.strictEqual(detect.decisionSentences(s).length, 1, s);
});

test('rules said in more ways are written down by the hook itself', () => {
  const rules = [
    'Ground rule: no secrets in fixtures, the repo is public.',
    'we dont use lodash anymore, native methods only',
    "Thanks, that works. One note for the future: don't bump major versions without a changelog entry, support needs to know.",
    'For this quarter we only ship bug fixes, the team is half its size.',
    'until the audit is done dont delete any logs',
    'While the migration is in flight, every deploy has to be announced; two teams share the database.',
  ];
  for (const s of rules) assert.strictEqual(detect.decisionSentences(s).length, 1, s);
});

test('the reason is found when it is given without "because"', (t) => {
  const why = {
    'Nothing under migrations gets edited after release, the DBA team reviews each one.': 'the DBA team reviews each one',
    'config/services.json is off limits, do not change it - the deploy tool rewrites it on every release.': 'the deploy tool rewrites it on every release',
    'Every new table has to have an owner column, the on-call team looks it up during incidents.': 'the on-call team looks it up during incidents',
    'While the migration is in flight, every deploy has to be announced; two teams share the database.': 'two teams share the database',
    'The docs folder belongs to the tech writers: never restructure it, just send them a patch.': 'The docs folder belongs to the tech writers',
  };
  for (const [sentence, expected] of Object.entries(why)) assert.strictEqual(detect.guessWhy(sentence), expected, sentence);
  // In the sentence after the rule, when that sentence says what went wrong.
  const [rec] = written(t, 'Never rebase shared branches. We lost a week of work that way.');
  assert.strictEqual(rec.why, 'We lost a week of work that way');
  // A sentence that merely follows is not a reason.
  const [other] = written(t, 'Never rebase shared branches. The build is green again, by the way.');
  assert.strictEqual(other.why, 'not stated by the user');
});

test('a secret is removed in more of the ways people say one', () => {
  const clean = (text) => scrub(text, []);
  const join = (...parts) => parts.join('');
  const said = {
    [`As the passphrase for the archive I used ${join('green-lamp', '-4-otter')}, now add docs`]: 'As the passphrase for the archive I used [removed], now add docs',
    [`I logged in with the admin password ${join('Quartz', '-Finch-73')} and it worked`]: 'I logged in with the admin password [removed] and it worked',
    [`the api key (${join('zk_live', '_88aQw2')}) is in my shell`]: 'the api key ([removed]) is in my shell',
    [`set the token to ${join('mm_tok', '_4h7k2p')} before running`]: 'set the token to [removed] before running',
    [`we chose ${join('Harbor', '_Lantern_19')} for the wifi password`]: 'we chose [removed] for the wifi password',
  };
  for (const [text, expected] of Object.entries(said)) assert.strictEqual(clean(text), expected, text);
  const untouched = [
    'The token for the v2-api endpoint expires after 30 days.',
    'Rotate the signing key with HMAC-SHA256 every 90 days.',
    'The auth flow uses OAuth2 and PKCE.',
    'Store the password hash with argon2id, never md5.',
    'The API key rotation runs on 2026-12-08, in Q4-2026.',
    'Session tokens live in src/auth/session.js.',
    'Use ES256 keys for the gateway.',
    'The secret is rotated by rotate-keys-v2.sh every month.',
    'Keys are encoded as UTF-8 and hashed with SHA-256.',
    'Passwords need 12 characters; tokens expire after 15 minutes.',
  ];
  for (const text of untouched) assert.strictEqual(clean(text), text);
});

test('where a rule applies is read from the rule, not from its reason', (t) => {
  // "deploy" and "tests" are in the reasons here; the rules are about merging and about naming.
  const [merge] = written(t, 'Nothing gets merged without two approvals, a bad deploy would cost real money.');
  assert.deepStrictEqual(merge.applies_to, ['all']);
  const [naming] = written(t, 'Always name feature flags after the ticket, because the tests look them up by that name.');
  assert.deepStrictEqual(naming.applies_to, ['all']);
  // A rule that is about a task keeps its task.
  const [tests] = written(t, 'Always run the tests with the --runInBand flag, because the workers run out of memory.');
  assert.deepStrictEqual(tests.applies_to, ['task:tests']);
});

// --- What round 2 showed, again by kind and with other sentences ----------------------------

test('round 2: a secret that is typed, sent, reset to, or called a code', () => {
  const clean = (text) => scrub(text, []);
  const join = (...parts) => parts.join('');
  const said = {
    [`i entered ${join('53', '19')} for the gate pin and it still beeps`]: 'i entered [removed] for the gate pin and it still beeps',
    [`IT sent me the backup code ${join('4KP7-', 'Q2ZM-', '88RA')} for the vault`]: 'IT sent me the backup code [removed] for the vault',
    [`she reset the admin password to ${join('River!', 'Stone2021')} this morning`]: 'she reset the admin password to [removed] this morning',
    [`my one-time code is ${join('6628', '41')}`]: 'my one-time code is [removed]',
    [`we put ${join('7', '204')} as the alarm pin`]: 'we put [removed] as the alarm pin',
  };
  for (const [text, expected] of Object.entries(said)) assert.strictEqual(clean(text), expected, text);
  const untouched = [
    'The error code is E4012 for a missing invoice.',
    'Set the retry count to 3 for the token refresh job.',
    'We use 2 replicas for the auth service.',
    'I typed 42 for the page size and the list came back empty.',
    'Tickets PR-4521 and OPS-88 cover the token rotation.',
    'The status code is 401 when the token has expired.',
    'Use HMAC-SHA256 and AES256GCM for the session key.',
  ];
  for (const text of untouched) assert.strictEqual(clean(text), text);
});

test('round 2: an end with a version number or a date in words', (t) => {
  const end = (prompt) => { const [rec] = written(t, prompt); assert.ok(rec, `written down: ${prompt}`); return rec.ends_when; };
  assert.deepStrictEqual(end('Hold all schema changes until release 3.1 is out, the importer depends on the old columns.'), ['tag:3.1']);
  assert.deepStrictEqual(end('The pricing module is frozen through 28 February 2027, finance is closing the year.'), ['date:2027-03-01']);
  const today = now();
  const march3 = new Date(Date.UTC(today.getUTCFullYear(), 2, 3));
  if (march3 <= today) march3.setUTCFullYear(march3.getUTCFullYear() + 1);
  assert.deepStrictEqual(end('No refactors in src/billing until March 3rd, the auditors are reading the code.'), [`date:${isoDate(march3)}`]);
});

test('round 2: "from now on in this change" is about the change', () => {
  for (const s of ['great, from now on in this change use the new helper for the other calls too', 'from now on in this commit keep the old name, we rename later']) {
    assert.deepStrictEqual(detect.decisionSentences(s), [], s);
  }
  assert.strictEqual(detect.decisionSentences('From now on in this repo we keep handlers under 50 lines, reviews were getting slow.').length, 1);
});

test('round 2: more rules the hook writes down itself', () => {
  const rules = [
    'we dont cache user profiles anymore, the privacy review said no',
    'Stop retrying failed payments automatically. We double-charged three customers that way.',
    'As a general rule, examples in the docs use invented names, since the site is public.',
    'Schema changes need sign-off from the DBA before they are merged. A missing index took the site down in May.',
  ];
  for (const s of rules) assert.strictEqual(detect.decisionSentences(s).length, 1, s);
  // A bare "stop ..." with nothing after it that says why is still left to Claude.
  assert.deepStrictEqual(detect.decisionSentences('Stop retrying, I want to read the error first.'), []);
  assert.deepStrictEqual(detect.decisionSentences('The failing tests need a look before lunch.'), []);
});

test('round 2: the reason in the next sentence, and a label that is not the rule', (t) => {
  const why = (prompt) => written(t, prompt)[0].why;
  assert.strictEqual(why('Decision for the record: uploads go through the virus scanner. Rationale: an infected PDF reached a customer.'), 'an infected PDF reached a customer');
  assert.strictEqual(why("Cache keys include the tenant id, always. Two tenants saw each other's data in March."), "Two tenants saw each other's data in March");
  assert.strictEqual(why('Always squash merges. I pushed the fix already.'), 'not stated by the user');
  assert.strictEqual(why('Always squash merges. Can you also rename the branch?'), 'not stated by the user');
});
