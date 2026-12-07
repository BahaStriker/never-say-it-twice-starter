'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const { scrub, knownSecrets, parseEnvFile, MARK } = require('../../solution/lib/scrub');
const { safeWrite } = require('../../solution/lib/safe-write');
const secrets = require('../helpers/fake-secrets');
const { makeFixture, removeFixture, findLeaks } = require('../helpers/fixture');

test('every known shape of secret is removed', () => {
  const shaped = {
    anthropicKey: secrets.anthropicKey,
    githubToken: secrets.githubToken,
    githubPat: secrets.githubPat,
    npmToken: secrets.npmToken,
    awsKeyId: secrets.awsKeyId,
    slackToken: secrets.slackToken,
    jwt: secrets.jwt,
    random: secrets.random,
    configSecret: secrets.configSecret,
  };
  for (const [name, value] of Object.entries(shaped)) {
    const out = scrub(`before ${value} after`, []);
    assert.ok(!out.includes(value), `${name} was not removed`);
    assert.strictEqual(out, `before ${MARK} after`, `${name}: the text around it must stay`);
  }
});

test('a bearer token goes, the word Bearer stays', () => {
  const out = scrub(`curl -H "Authorization: ${secrets.bearer}" https://api.example.com`, []);
  assert.ok(!out.includes(secrets.bearer.split(' ')[1]));
  assert.ok(out.includes(`Bearer ${MARK}`));
});

test('a password in a URL goes, the scheme and host stay', () => {
  const out = scrub(`DATABASE_URL is ${secrets.url()}`, []);
  assert.ok(!out.includes(secrets.urlPassword));
  assert.ok(out.includes('postgres:' + '//' + MARK + '@db.internal:5432/app'));
});

test('a whole private key block goes', () => {
  const out = scrub(`key:\n${secrets.pem()}\nend`, []);
  assert.ok(!out.includes(secrets.pemBody));
  assert.ok(!out.includes('PRIVATE KEY'));
  assert.ok(out.endsWith('\nend'));
});

test('NAME=value goes when the name says it is a secret', () => {
  assert.strictEqual(scrub('API_TOKEN=abc123def', []), `API_TOKEN=${MARK}`);
  assert.strictEqual(scrub('export DB_PASSWORD="s3cr3t!x"', []), `export DB_PASSWORD="${MARK}"`);
  assert.strictEqual(scrub('{"apiKey": "abc123def"}', []), `{"apiKey": "${MARK}"}`);
});

test('ordinary text, paths and names are left alone', () => {
  const plain = [
    "Don't touch src/billing/** until the checkout-redesign branch is merged.",
    'Use `pnpm test`, not `npm test`, because the project uses pnpm.',
    'src/components/UserProfileSettingsPage.tsx moved to src/pages/settings/Profile.tsx',
    'said on 2026-12-07 by the user: "leave the invoice page alone until Friday"',
    'the function calculateMonthlyRecurringRevenueForAccount in src/billing/revenue.js',
    'never_commit_generated_files_to_the_repository_again',
    'The keyboard shortcut is described in docs/keys.md; the password field is required.',
  ];
  for (const line of plain) assert.strictEqual(scrub(line, []), line);
});

test('.env files are read the way dotenv reads them', () => {
  const pairs = parseEnvFile('A=1\nexport B="two words" # note\nC=three # note\n# D=4\n  E = \'5\'\n');
  assert.deepStrictEqual(pairs, [['A', '1'], ['B', 'two words'], ['C', 'three'], ['E', '5']]);
});

test('values from the project .env and from the environment are known secrets', (t) => {
  const dir = makeFixture();
  t.after(() => removeFixture(dir));
  const known = knownSecrets(dir, { MY_API_TOKEN: secrets.exportedSecret, HOME: '/somewhere/long/enough' });
  assert.ok(known.includes(secrets.envSecret), 'value with a secret-looking name');
  assert.ok(known.includes(secrets.envShortSecret), 'short value with a secret-looking name');
  assert.ok(known.includes(secrets.envLongValue), 'long value with an ordinary name');
  assert.ok(known.includes(secrets.exportedSecret), 'exported variable with a secret-looking name');
  assert.ok(!known.includes('development'), 'a single plain word is not a secret');
  assert.ok(!known.includes('3000'), 'a short ordinary value is not a secret');
  assert.ok(!known.includes('/somewhere/long/enough'), 'an exported variable with an ordinary name is not a secret');
});

test('safeWrite: nothing planted reaches the fixture tree', (t) => {
  const dir = makeFixture();
  t.after(() => removeFixture(dir));
  process.env.NSIT_TEST_TOKEN = secrets.exportedSecret;
  t.after(() => { delete process.env.NSIT_TEST_TOKEN; });

  assert.deepStrictEqual(findLeaks(dir), [], 'the fixture starts clean outside the planted files');

  // Each planted secret as it would really appear. urlPassword and pemBody are only
  // secret inside their URL and key block, so they are planted through url() and pem().
  const everything = Object.entries(secrets)
    .filter(([name]) => name !== 'urlPassword' && name !== 'pemBody')
    .map(([, value]) => (typeof value === 'function' ? value.call(secrets) : value))
    .join('\n');
  const target = path.join(dir, '.claude', 'memory', 'leak-test.md');
  safeWrite(target, `rule: keep this line\n${everything}\n`, dir);

  const written = fs.readFileSync(target, 'utf8');
  assert.ok(written.startsWith('rule: keep this line\n'), 'ordinary text is kept');
  assert.deepStrictEqual(findLeaks(dir), []);
  assert.deepStrictEqual(fs.readdirSync(path.dirname(target)), ['leak-test.md'], 'no temp file is left behind');
});

test('the leak check itself works: an unscrubbed write is found', (t) => {
  const dir = makeFixture();
  t.after(() => removeFixture(dir));
  fs.writeFileSync(path.join(dir, 'notes.txt'), `oops ${secrets.envSecret}`);
  assert.deepStrictEqual(findLeaks(dir), ['notes.txt: envSecret']);
});
