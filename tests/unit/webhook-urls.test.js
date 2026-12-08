'use strict';
// A webhook URL is a secret as a whole: whoever has it can post. Slack, Discord and Teams
// webhooks are removed wherever they stand; any other URL with a long random part in its
// path or query is removed when the sentence is about a secret.
const test = require('node:test');
const assert = require('node:assert');

const { scrub } = require('../../solution/lib/scrub');

const join = (...parts) => parts.join('');
const clean = (text) => scrub(text, []);
const SLACK = join('https://hooks.slack', '.com/services/', 'T000/B000/', 'XyZ123abc', 'DEF456');
const DISCORD = join('https://discord', '.com/api/webhooks/', '1182', '3344', '5566/', 'aB3dE6gH9jK2', 'mN5pQ8rS1t');
const TEAMS = join('https://acme.webhook', '.office.com/webhookb2/', '1a2b3c4d', '@5e6f/IncomingWebhook/', 'f00dbabe', '1234');
const SIGNED = join('https://files.example.com/d/', '9fK2mQ7xL0pR', '4tV8wZ1cB6nH', '?download=1');
const WITH_QUERY = join('https://api.example.com/v1/hooks?id=42&sig=', 'Zx81Qm29Lp47', 'Rt63Vb05Kd18');

test('Slack, Discord and Teams webhook URLs are removed as a whole, wherever they stand', () => {
  assert.strictEqual(clean(`Remember the Slack webhook ${SLACK} must never be committed.`), 'Remember the Slack webhook [removed] must never be committed.');
  assert.strictEqual(clean(`alerts go to ${DISCORD}, and to ${TEAMS}.`), 'alerts go to [removed], and to [removed].');
  assert.strictEqual(clean(`post to (${SLACK}) when the build is red`), 'post to ([removed]) when the build is red');
});

test('a URL with a long random part is removed as a whole in a sentence about a secret', () => {
  assert.strictEqual(clean(`the signed link ${SIGNED} works like a password, never paste it in tickets`), 'the signed link [removed] works like a password, never paste it in tickets');
  assert.strictEqual(clean(`Our webhook is ${WITH_QUERY} since March.`), 'Our webhook is [removed] since March.');
});

test('ordinary URLs stay, also in a sentence about a secret', () => {
  for (const text of [
    'The webhook guide is at https://api.slack.com/messaging/webhooks.',
    'See https://github.com/acme/shop/pull/123 for the token rotation change.',
    'Log in at https://staging.example.com/admin/login?next=/orders and check the banner.',
    'The password policy is documented in https://example.com/docs/security/password-policy-2026.html.',
    'Docs: https://hooks.example.com/about and https://discord.com/developers/docs/intro.',
  ]) assert.strictEqual(clean(text), text);
});
