'use strict';
// What the fourth secret-only blind round showed: adding wordings does not end. Each
// fresh set brought sentences with no word in them that says "secret". So a word that is
// a secret by its shape alone now goes wherever it stands:
//   - a generated token (letters and digits taking turns, upper and lower case);
//   - a password with a symbol inside it, upper case, lower case and a digit;
//   - a run of eighteen or more hex characters;
//   - a generated part in the path of a link, or a generated or hex value in its fragment.
// Names keep their shape: classes with numbers, commits, versions, expressions, links.
// And "pin" is a verb in "pin grpcio to 1.68.1".
const test = require('node:test');
const assert = require('node:assert');

const { scrub } = require('../../solution/lib/scrub');

const join = (...parts) => parts.join('');
const clean = (text) => scrub(text, []);

test('a secret by its shape goes, with no word around it that says what it is', () => {
  const said = {
    [`if the worker stalls again just hand it ${join('8e2b', '6f01', 'ad93', 'c475', 'e0b1')} and it carries on`]: 'if the worker stalls again just hand it [removed] and it carries on',
    [`les agents s'annoncent avec ${join('agt-', '7Wm2', 'Qc9', 'Tx4b')} dorénavant, c'est décidé`]: "les agents s'annoncent avec [removed] dorénavant, c'est décidé",
    [`the sync job logs (tried ${join('Cedar', '+Flint', '57')}) on every attempt, make it quieter`]: 'the sync job logs (tried [removed]) on every attempt, make it quieter',
    [`new people come in through https://rooms.example.org/enter/${join('Hb4nT9', 'wL2qZ6')} then read the setup notes`]: 'new people come in through [removed] then read the setup notes',
    [`take the mockups from https://draw.example.net/b/home-12#s=${join('71c0', '4e9a', 'b35d', 'f268', '0a1e')} and export them`]: 'take the mockups from https://draw.example.net/b/home-12#s=[removed] and export them',
  };
  for (const [text, expected] of Object.entries(said)) assert.strictEqual(clean(text), expected, text);
});

test('names, commits, expressions and links keep their shape', () => {
  for (const text of [
    'Always use Int32Array and Uint8Array, never Float64Array.',
    'Hash only in Argon2idHasher; X509v3Cert, UUIDv7 and Utf8Mb4 stay as they are on iPhone15.',
    'OAuth2ClientV3, Log4j2Appender, Base64ToUtf8 and Wav2Vec2Model are class names.',
    'Compute a+b, C++17 style, x^2+y^2 and price*1.2 in the helper.',
    'Cherry-pick 9f3c2e1ab47d0c56 onto release/2026.12-hotfix3 and pin grpcio to 1.68.1.',
    'We pin every dependency to an exact version, like lodash 4.17.21.',
    'See https://github.com/acme/shop/commit/3fa9c1e7d2b84a6f and https://git.corp.example/platform/api/pull/2291#discussion_r88213.',
    'Check https://search.corp.example/find?q=unlock+screen+pin&page=2&sort=date before touching UnlockScreenV2.',
    'pg-prod-eu2 at 10.42.7.118:6432 runs pgbouncer 1.23.1 with max_client_conn=400 on an m7g.2xlarge.',
    'The branch is fix/login-401-retry2 and the server is app-03.interno.example:8443.',
  ]) assert.strictEqual(clean(text), text);
});

test('"punch in" and "key in" count like "typed"', () => {
  assert.strictEqual(clean(`on the lab door you punch in ${join('4R8', 'T2W')} and wait for the click`), 'on the lab door you punch in [removed] and wait for the click');
});

// After the fifth set (measured once, see docs/evidence.md): a code in groups is also
// written in mixed case, as invite links and share links do.
test('a code in groups of mixed case goes; names with a number in groups stay', () => {
  assert.strictEqual(clean(`trainees get in through https://desk.example.nl/toegang/${join('k4Wm-', '8pZt-', '2RbN')} and then run make setup`),
    'trainees get in through https://desk.example.nl/toegang/[removed] and then run make setup');
  assert.strictEqual(clean(`the spare one is ${join('m3Kd-', 'Qw7x-', '5TnB-', 'z9Lp')}, tape it under the desk`), 'the spare one is [removed], tape it under the desk');
  for (const text of ['Images are Java17-Node18-Ruby3 for now.', 'Use Sprint-12-Review-2026 as the tag.', 'See Phase-2-Step-3-Part-4 of the plan.'])
    assert.strictEqual(clean(text), text);
});
