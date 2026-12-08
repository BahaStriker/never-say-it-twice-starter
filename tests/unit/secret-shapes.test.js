'use strict';
// What the second secret-only blind round showed, by kind and with other sentences:
// secrets in URLs and in pasted commands when nothing in the sentence says "secret",
// codes written in groups, "the PIN there is ...", and names that are not secrets
// (a class name ending in a digit, a commit hash). A UUID is still removed, as it was
// before: many API keys are UUIDs.
const test = require('node:test');
const assert = require('node:assert');

const { scrub } = require('../../solution/lib/scrub');

const join = (...parts) => parts.join('');
const clean = (text) => scrub(text, []);

test('a secret inside a URL goes, whatever the sentence is about', () => {
  const said = {
    [`alerts go to https://chat.acme.example/hooks/incoming/${join('mT7pK2wQ', '9xLc4Rb8')} from the deploy job`]: 'alerts go to [removed] from the deploy job',
    [`grab https://dl.example.com/export.csv?sig=${join('p9Xc3Nw0', 'Rt5Jb2Ld')}&fmt=csv before noon`]: 'grab https://dl.example.com/export.csv?sig=[removed]&fmt=csv before noon',
    [`the report is at https://share.example.com/f/${join('Qw8ZxT3n', 'Lp6VbK1m')}/q4.pdf`]: 'the report is at [removed]',
    [`open https://app.example.com/callback?state=ok&access_token=${join('ab12', 'cd34ef')} in the browser`]: 'open https://app.example.com/callback?state=ok&access_token=[removed] in the browser',
  };
  for (const [text, expected] of Object.entries(said)) assert.strictEqual(clean(text), expected, text);
});

test('a secret in a pasted command or header goes', () => {
  const said = {
    [`curl -u exports:${join('Red$', 'Kite27')} https://api.example.com/v1/run fails from CI`]: 'curl -u exports:[removed] https://api.example.com/v1/run fails from CI',
    [`mysql --user=app --password ${join('Lark', '8Reed')} shopdb gives access denied`]: 'mysql --user=app --password [removed] shopdb gives access denied',
    [`deploy --token=${join('plainword', 'value')} --env staging`]: 'deploy --token=[removed] --env staging',
    [`curl -H "X-Api-Key: ${join('kq3', 'T8zR1mW')}" https://api.example.com/ping`]: 'curl -H "X-Api-Key: [removed]" https://api.example.com/ping',
  };
  for (const [text, expected] of Object.entries(said)) assert.strictEqual(clean(text), expected, text);
});

test('codes written in groups, a code said in Italian, and "the PIN there is ..."', () => {
  const said = {
    [`licence for the build box: ${join('DOCX-', '41QD-', 'ZZ83-', 'K0PT')}, please add the install step`]: 'licence for the build box: [removed], please add the install step',
    [`il codice di sblocco che mi hanno mandato è ${join('9TR4-', 'KW2X-', '7MZ1')}`]: 'il codice di sblocco che mi hanno mandato è [removed]',
    [`the door PIN there is ${join('4417', 'bc')}, only for the demo kiosk`]: 'the door PIN there is [removed], only for the demo kiosk',
    [`staging password currently is ${join('otter', '9')}`]: 'staging password currently is [removed]',
  };
  for (const [text, expected] of Object.entries(said)) assert.strictEqual(clean(text), expected, text);
});

test('names stay: a class ending in a digit, a commit hash, a reference to a variable, ordinary URLs', () => {
  for (const text of [
    'The token bucket in RateLimiter2 allows 20 per minute.',
    'git bisect says commit 3fa9c1e7 broke the sign in redirect.',
    'ResetPasswordForm2.tsx line 88 shows the wrong error for an expired token.',
    'Link the auth docs from AuthClientV3 and SessionStore2.',
    'See https://github.com/acme/shop/commit/3fa9c1e7d2b84a6f for the login fix.',
    'Open https://docs.example.com/guides/auth/v3#refresh-tokens and https://example.com/hooks/overview.',
    'curl -u $CI_USER:$CI_PASS https://api.example.com/v1/run is how the pipeline calls it.',
    'Run mysqldump --password=$DB_PASSWORD shopdb from the cron job.',
    'The X-Api-Key: header is required on every call.',
    'Part number AB12-CD34 and order 2026-12-08-0042 are on the invoice.',
    'The search page is https://shop.example.com/search?q=red+shoes&page=2&code=SUMMER.',
  ]) assert.strictEqual(clean(text), text);
});
