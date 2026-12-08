'use strict';
// What the first secret-only blind round showed, by kind and with sentences that are not
// the blind ones: a secret said in another language, after "logged into" or "signed into",
// and a value that someone typed, entered or pasted somewhere.
const test = require('node:test');
const assert = require('node:assert');

const { scrub } = require('../../solution/lib/scrub');

const join = (...parts) => parts.join('');
const clean = (text) => scrub(text, []);

test('a secret said in German, Spanish, French, Portuguese, Polish, Dutch, Italian or Russian', () => {
  const said = {
    [`das Kennwort für die Demo ist ${join('Winter!', 'Berg8')}, bitte nicht weitergeben`]: 'das Kennwort für die Demo ist [removed], bitte nicht weitergeben',
    [`la clave del servidor de pruebas es ${join('Rio#', 'Azul55')}`]: 'la clave del servidor de pruebas es [removed]',
    [`voici le mdp du compte démo: ${join('Lavande', '_62$')}`]: 'voici le mdp du compte démo: [removed]',
    [`a chave da API é ${join('Sabia*', '447')} por enquanto`]: 'a chave da API é [removed] por enquanto',
    [`hasło do bazy testowej to ${join('Wisla-', 'Gdansk-31')}`]: 'hasło do bazy testowej to [removed]',
    [`het wachtwoord van de testserver is ${join('Tulp&', 'Molen73')}`]: 'het wachtwoord van de testserver is [removed]',
    [`la chiave del portale è ${join('Vespa9', 'Roma!')}`]: 'la chiave del portale è [removed]!',
    [`пароль от стенда ${join('Zima2024', 'Sneg')}, не коммить`]: 'пароль от стенда [removed], не коммить',
  };
  for (const [text, expected] of Object.entries(said)) assert.strictEqual(clean(text), expected, text);
});

test('after "logged into" and "signed into", and a value that was typed, entered or pasted', () => {
  const said = {
    [`I signed into the admin panel with ${join('Juniper-', 'Fox-27')} and saw nothing`]: 'I signed into the admin panel with [removed] and saw nothing',
    [`she logged into prod as ops using ${join('Cedar', '55', 'Wren')}`]: 'she logged into prod as ops using [removed]',
    [`I pasted ${join('Quill7', 'Stone=')} into the unlock dialog and nothing happened`]: 'I pasted [removed] into the unlock dialog and nothing happened',
    [`at the prompt he entered ${join('Birch', '-Loon-', '63')} twice`]: 'at the prompt he entered [removed] twice',
  };
  for (const [text, expected] of Object.entries(said)) assert.strictEqual(clean(text), expected, text);
});

test('ordinary sentences in those languages and with those verbs stay as written', () => {
  for (const text of [
    'Die Tests laufen auf Node18 mit dem Schlüsselwort async.',
    'La clave de la migración es no romper la API v2 de pedidos.',
    'Le jeton expire après 15 minutes, voir docs/auth/tokens.md.',
    'Het wachtwoordbeleid vraagt 12 tekens, zie de wiki.',
    'I typed 42 in the page size box and the list came back empty.',
    'I entered the release-2026-12 branch name in the form.',
    'He pasted the stack trace from StripeHandler.php into ticket OPS-4412.',
    'We logged into the incident channel at 10:42 and rolled back to v2.14.3.',
  ]) assert.strictEqual(clean(text), text);
});
