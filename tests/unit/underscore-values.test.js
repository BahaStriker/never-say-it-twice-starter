'use strict';
// A leak found on 60d7d93: "Rule: the SFTP login is deploy@files.acme.test with
// Granite_Moss_3, never paste it in tickets." kept the passphrase. The rule that a word
// with one digit at its very end is a class name (RateLimiter2) also covered words joined
// by "_" or "-". Now, in a sentence that speaks of a login, creds, a password and the
// like, a word joined by underscores with capitals and a digit in it is a secret, unless
// that exact word stands in the project: the same "unless the project knows it" as for
// lowercase passphrases. So an identifier the project defines (User_Service_2) stays.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const record = require('../../solution/lib/record');
const { scrub, scrubberFor } = require('../../solution/lib/scrub');
const { recordedInput, runHook, newSession, removeSession, sessionStateDir } = require('../helpers/run-hook');
const { makeProject, removeFixture } = require('../helpers/fixture');

const join = (...parts) => parts.join('');
const PHRASE = join('Granite', '_Moss', '_3');
const SAID = `Rule: the SFTP login is deploy@files.acme.test with ${PHRASE}, never paste it in tickets.`;

function everything(dir) {
  const out = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, e.name);
      if (e.isDirectory()) { if (e.name !== '.git') walk(full); } else out.push(`${path.relative(dir, full)}\n${fs.readFileSync(full, 'utf8')}`);
    }
  };
  if (fs.existsSync(dir)) walk(dir);
  return out.join('\n');
}

test('the reported sentence: the passphrase goes, the account and the host stay', () => {
  assert.strictEqual(scrub(SAID, []), 'Rule: the SFTP login is deploy@files.acme.test with [removed], never paste it in tickets.');
});

test('the reported sentence through the hooks: the passphrase is in no file, no file name, no temp state, no message', () => {
  const project = makeProject({ 'README.md': '# Shop\n', 'src/api/users.js': 'exports.list = () => [];\n' });
  const session = newSession();
  try {
    const said = runHook('UserPromptSubmit', recordedInput('user-prompt-submit', { project, session, change: { prompt: SAID } }));
    const stopped = runHook('Stop', recordedInput('stop', { project, session }));
    const next = runHook('SessionStart', recordedInput('session-start', { project, session: newSession() }));
    const all = [everything(project), everything(sessionStateDir(session)), said.stdout, stopped.stdout, next.stdout].join('\n');
    assert.ok(!all.includes(PHRASE), all);
    assert.ok(record.readAll(project).length >= 1, 'the rule itself is written down');
  } finally { removeFixture(project); removeSession(session); }
});

test('other words of that kind go too, in a sentence about a secret', () => {
  const said = {
    [`the staging creds are in the vault, ${join('Plum', '_Kettle', '_7')} is only for the demo login`]: 'the staging creds are in the vault, [removed] is only for the demo login',
    [`never sign in to the reports box with ${join('Harbor', '_Finch', '_Lane', '_4')} from a script`]: 'never sign in to the reports box with [removed] from a script',
    [`the admin password changed, it is ${join('North', '_Gate9')} from today`]: 'the admin password changed, it is [removed] from today',
    // The same cause kept a one-digit passphrase joined by hyphens.
    [`log in to the kiosk with ${join('Plum', '-Kettle', '-7')} and check the menu`]: 'log in to the kiosk with [removed] and check the menu',
  };
  for (const [text, expected] of Object.entries(said)) assert.strictEqual(scrub(text, []), expected, text);
});

test('an identifier the project defines stays in such a sentence', () => {
  const project = makeProject({
    'README.md': '# Shop\n',
    'src/services/user_service.py': 'class User_Service_2:\n    def login(self, name):\n        return name\n',
    'src/Billing/Invoice_Mapper_3.php': '<?php\nclass Invoice_Mapper_3 {}\n',
  });
  const session = newSession();
  try {
    const here = scrubberFor(project);
    for (const text of [
      'Rule: the login flow always goes through User_Service_2, never around it.',
      'Never log the password in User_Service_2 or in Invoice_Mapper_3.',
      'The token check lives in Invoice_Mapper_3, keep the credentials out of it.',
    ]) assert.strictEqual(here(text), text);
    // A passphrase in the same sentence still goes, and so does a word the project does not have.
    assert.strictEqual(here(`the login for User_Service_2 on staging is deploy with ${PHRASE}`), 'the login for User_Service_2 on staging is deploy with [removed]');
    // And through the hook: the rule is written down with the identifier in it.
    runHook('UserPromptSubmit', recordedInput('user-prompt-submit', { project, session, change: { prompt: 'Rule: the login flow always goes through User_Service_2, never around it, because it does the rate limiting.' } }));
    const rules = record.readAll(project).map((r) => r.rule);
    assert.ok(rules.some((rule) => rule.includes('User_Service_2')), JSON.stringify(rules));
  } finally { removeFixture(project); removeSession(session); }
});

test('names that are not such words stay, with no project to ask', () => {
  for (const text of [
    'The login handler is in RateLimiter2 and SessionStore2.',
    'Read the password from DB_PASSWORD_2 and AUTH0_CLIENT_SECRET, never from the code.',
    'The token is checked in step_2 of the login flow, see Phase_2 in the docs.',
    'Never use port 3000 in tests.',
    'Log in with the admin account only through SSO.',
    'Never edit src/legacy/v2_helpers.py.',
  ]) assert.strictEqual(scrub(text, []), text);
});
