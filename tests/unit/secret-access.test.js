'use strict';
// What the third secret-only blind round showed, by kind and with other sentences:
//   - a value that "gets you into" something, or that unlocked it, is a secret, though no
//     word in the sentence says "password";
//   - what was typed, entered or dialled is a secret wherever it stands in the sentence, and
//     right after the verb it goes even when it is written all in lower case or capitals;
//   - the password flag of everyday command-line tools (redis-cli -a, sshpass -p, mysql -p...);
//   - a made-up value in a link's fragment or under an unusual parameter name;
//   - a sentence that names an authentication header (X-...-Sig) is about a secret.
// And what must stay as it is.
const test = require('node:test');
const assert = require('node:assert');

const { scrub } = require('../../solution/lib/scrub');

const join = (...parts) => parts.join('');
const clean = (text) => scrub(text, []);

test('a value that gets someone in, or that unlocked something, goes', () => {
  const said = {
    [`fyi ${join('Tulip', '%Barge', '31')} gets you into the metrics dashboard, has for months`]: 'fyi [removed] gets you into the metrics dashboard, has for months',
    [`${join('Comet', '7Harbor')} still lets me in on the old jump host, nobody changed it`]: '[removed] still lets me in on the old jump host, nobody changed it',
    [`the cabinet unlocks with ${join('Fennel', '-Anchor-', '52')} since the move`]: 'the cabinet unlocks with [removed] since the move',
  };
  for (const [text, expected] of Object.entries(said)) assert.strictEqual(clean(text), expected, text);
});

test('what was typed, entered or dialled goes, wherever it stands', () => {
  const said = {
    [`what I entered at the console on the build box was ${join('Juniper', '_Crate', '40')} and it took it`]: 'what I entered at the console on the build box was [removed] and it took it',
    [`entered ${join('heron4', '-fern', '-ladle')} on the lab laptop and it opened right away`]: 'entered [removed] on the lab laptop and it opened right away',
    [`para abrir el armario marca ${join('C4T', '9R2')} y espera el pitido`]: 'para abrir el armario marca [removed] y espera el pitido',
    [`dann tippe ${join('Q8W', '3Z6')} ein und drück die Raute`]: 'dann tippe [removed] ein und drück die Raute',
  };
  for (const [text, expected] of Object.entries(said)) assert.strictEqual(clean(text), expected, text);
});

test('the password flag of everyday command-line tools goes', () => {
  const said = {
    [`redis-cli -h queue.internal -a ${join('Wk4n', 'Tz8pLq2')} INFO hangs since the patch`]: 'redis-cli -h queue.internal -a [removed] INFO hangs since the patch',
    [`sshpass -p ${join('Birch', '#Lane', '64')} ssh ops@gateway uptime works from my laptop only`]: 'sshpass -p [removed] ssh ops@gateway uptime works from my laptop only',
    [`mysql -u app -p${join('Sorrel', '9Gate')} shopdb < seed.sql says access denied`]: 'mysql -u app -p[removed] shopdb < seed.sql says access denied',
    [`podman login registry.example.org -u builder -p ${join('Moss', '+Rail', '18')} fails on the runner`]: 'podman login registry.example.org -u builder -p [removed] fails on the runner',
  };
  for (const [text, expected] of Object.entries(said)) assert.strictEqual(clean(text), expected, text);
});

test('a made-up value in a link, in the fragment or under any parameter name, goes', () => {
  const said = {
    [`join here: https://board.example.org/accept#k=${join('Zp3Lm8', 'Qv1Xc6')} does it open for you`]: 'join here: https://board.example.org/accept#k=[removed] does it open for you',
    [`the preview is https://preview.example.dev/app?share=${join('hT5nB2', 'wK9dR4')}&tab=logs for today`]: 'the preview is https://preview.example.dev/app?share=[removed]&tab=logs for today',
  };
  for (const [text, expected] of Object.entries(said)) assert.strictEqual(clean(text), expected, text);
});

test('a sentence that names an authentication header is about a secret', () => {
  const value = join('5ad9', '03e1', 'c7b2', '4f68');
  assert.strictEqual(clean(`the partner API wants ${value} in X-Partner-Sig, the old one stopped working`),
    'the partner API wants [removed] in X-Partner-Sig, the old one stopped working');
});

test('ordinary sentences with the same words stay as they are', () => {
  for (const text of [
    'Never use port 3000 in tests.',
    'Use the auth middleware in src/api.',
    'Log in with the admin account only through SSO.',
    'The API key rotation runs on Fridays.',
    'Always mention ticket 88231 in release notes.',
    'Never edit src/legacy/v2_helpers.py.',
    'I typed npm run build into the terminal and it failed on node 20.11.1.',
    'She entered 5000 in the amount field and the form accepted it.',
    'The feature flag unlocks checkout-v2 for tier 2 customers.',
    'The X-Request-Id header must be logged on every call.',
    'Run redis-cli -h cache.internal -p 6380 PING before the deploy.',
    'ssh -p 2222 deploy@bastion-2 is how we reach the build box.',
    'mysql -u app -p shopdb asks for the password, never put it on the command line.',
    'docker run -p 8080:8080 api-gateway:2.4.1 starts the gateway.',
    'Docs: https://docs.example.com/v3/config?section=pooling&lang=en#max-connections.',
    'The page https://shop.example.com/search?q=usb-c+hub&page=2&sort=price_asc renders twice.',
    'Cherry-pick 9f3c2ab71e4d onto release/2026.12 and bump the version to 4.18.2.',
    'Rename OrderSync2 to OrderSyncV3 and keep the sha256sum check.',
    'The webhook times out on 10.42.7.19:8443, see OPS-5521 and branch fix/webhook-retry-3.',
    'The test test_reset_code_expires_after_15min is flaky on build-agent-04 with seed 48213.',
  ]) assert.strictEqual(clean(text), text);
});
