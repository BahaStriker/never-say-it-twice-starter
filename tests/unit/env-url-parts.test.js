'use strict';
// A .env value that is a URL or a connection string holds secrets in its parts: the
// password in a URL (scheme, "://", user:pass, "@host"), the key of a DSN, a token in the query string, the
// second half of a user:pass pair. Each part is a known secret on its own, in the project's
// .env files and in the environment of the hook's process.
const test = require('node:test');
const assert = require('node:assert');

const { scrubberFor, knownSecrets } = require('../../solution/lib/scrub');
const { makeProject, removeFixture } = require('../helpers/fixture');

const join = (...parts) => parts.join('');
const DB_PASSWORD = join('Velvet', '77', 'Moon');
const DSN_KEY = join('abc123', 'def456');
const QUERY_TOKEN = join('tk', '_9fQ2', 'mZ81');
const PAIR_PASSWORD = join('Mint', 'Tea', '55');
const ENCODED = join('p%40ss', 'W0rd%21');     // p@ssW0rd! as it stands in a URL
const DECODED = join('p@ss', 'W0rd!');

test('the parts of a URL in .env are known secrets: password, DSN key, query token, user:pass pair', (t) => {
  const project = makeProject({
    '.env': [
      `DATABASE_URL=${join('postgres', '://', 'app:', DB_PASSWORD, '@db:5432/app')}`,
      `SENTRY_DSN=${join('https', '://', DSN_KEY, '@o1.ingest.sentry.io/9')}`,
      `REPORTS_URL=https://reports.example.com/export?format=csv&access_token=${QUERY_TOKEN}&page=2`,
      `BASIC=${join('reporting', ':', PAIR_PASSWORD)}`,
      `MQ_URL=${join('amqp', '://', 'shopworker:', ENCODED, '@mq.internal/vhost')}`,
      'GH_APP_ID=88231',
      'UPSTREAM=db.internal:5432',
      '',
    ].join('\n'),
    'README.md': '# Tool\n',
  });
  t.after(() => removeFixture(project));
  const clean = scrubberFor(project);
  assert.strictEqual(clean(`Never put ${DB_PASSWORD} in any file because it's the DB password.`), "Never put [removed] in any file because it's the DB password.");
  assert.strictEqual(clean(`If Sentry is down, ${DSN_KEY} was probably rotated again.`), 'If Sentry is down, [removed] was probably rotated again.');
  assert.strictEqual(clean(`the export link needs ${QUERY_TOKEN} appended`), 'the export link needs [removed] appended');
  assert.strictEqual(clean(`reporting logs in with ${PAIR_PASSWORD}`), 'reporting logs in with [removed]');
  // The password as it is written in the URL, and as it really is.
  assert.strictEqual(clean(`mq wants ${ENCODED} or ${DECODED}, I never remember which`), 'mq wants [removed] or [removed], I never remember which');
  // A user name longer than three characters that is not an everyday one goes too.
  assert.strictEqual(clean('the shopworker account is for the queue only'), 'the [removed] account is for the queue only');
  // What is not a secret stays: a short or everyday user, a host, a port, an ordinary number.
  for (const text of ['Run the app with the reporting profile on port 5432.', 'db.internal answers on 5432; format=csv, page 2.',
    'Always mention ticket 88231 in release notes.', 'Log in with the admin account only through SSO.']) assert.strictEqual(clean(text), text);
});

test('the same for the environment of the process', () => {
  const env = { BROKER: join('redis', '://', 'cache:', DB_PASSWORD, '@cache:6379/0'), TRACING: join('https', '://', DSN_KEY, '@trace.example.com/2'), HOME: '/home/someone', PORT: '8080' };
  const secrets = knownSecrets(null, env);
  assert.ok(secrets.includes(DB_PASSWORD) && secrets.includes(DSN_KEY), secrets.join(' '));
  assert.ok(secrets.includes(env.BROKER), 'and the whole value');
  assert.ok(!secrets.includes('cache') && !secrets.includes('8080') && !secrets.includes('/home/someone'), secrets.join(' '));
});
