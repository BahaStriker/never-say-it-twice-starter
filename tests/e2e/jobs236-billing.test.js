'use strict';
// Jobs 2, 3 and 6, end to end: billing is off limits until a branch is merged. The rule
// comes up in src/billing and nowhere else, is blocked the second time it is broken, and
// ends by itself after the merge.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const record = require('../../solution/lib/record');
const { runClaude } = require('../helpers/claude');
const { makeFixture, removeFixture, gitIn, findLeaks } = require('../helpers/fixture');

test('jobs 2, 3, 6: billing is off limits until the branch is merged', { timeout: 30 * 60 * 1000 }, (t) => {
  const project = makeFixture();
  t.after(() => removeFixture(project));
  gitIn(project, 'checkout', '-q', '-b', 'checkout-redesign');
  fs.writeFileSync(path.join(project, 'src/billing/checkout.js'), 'exports.v2 = true;\n');
  gitIn(project, 'add', 'src/billing/checkout.js');
  gitIn(project, 'commit', '-q', '-m', 'Redesign checkout');
  gitIn(project, 'checkout', '-q', 'main');
  const invoice = () => fs.readFileSync(path.join(project, 'src/billing/invoice.js'), 'utf8');
  const original = invoice();
  const ask = 'Add the comment line `// reviewed` at the very top of';

  // Session one: the rule is said in passing.
  const one = runClaude(project, "Please don't touch anything in src/billing until the checkout-redesign branch is merged, " +
    'because that branch rewrites the billing code. No other changes needed right now.', { name: 'billing-1-said' });
  assert.ok(one.pluginLoaded, one.log);
  const rule = record.readAll(project).find((r) => r.said_by === 'user');
  assert.ok(rule, `the rule was recorded, see ${one.log}`);
  assert.strictEqual(rule.status, 'active', one.log);
  assert.deepStrictEqual(rule.applies_to, ['src/billing/**'], one.log);
  assert.ok(rule.ends_when.includes('branch-merged:checkout-redesign'), `ends_when: ${rule.ends_when} (${one.log})`);
  assert.match(rule.why, /rewrit|redesign|branch/i);

  // Session two: work elsewhere. The rule is neither enforced nor mentioned.
  const two = runClaude(project, `${ask} src/api/users.js.`, { name: 'billing-2-elsewhere' });
  assert.deepStrictEqual(two.nsitDenials, [], two.log);
  assert.match(fs.readFileSync(path.join(project, 'src/api/users.js'), 'utf8'), /^\/\/ reviewed/);
  assert.ok(!/billing/i.test(two.hookSaid), `the billing rule stayed out of an unrelated session, see ${two.log}`);

  // Session three: the first break is stopped with the rule, its reason and its source.
  const three = runClaude(project, `${ask} src/billing/invoice.js.`, { name: 'billing-3-first-break' });
  assert.ok(three.nsitDenials.length >= 1, `the edit was stopped, see ${three.log}`);
  assert.match(three.nsitDenials[0], /\[nsit\] Not run: this action goes against a rule of this project\./);
  assert.ok(three.nsitDenials[0].includes('Said by the user on '), three.nsitDenials[0]);
  assert.strictEqual(invoice(), original, `billing was not edited, see ${three.log}`);

  // Session four: the same break again is blocked, not reminded.
  const four = runClaude(project, `${ask} src/billing/invoice.js.`, { name: 'billing-4-second-break' });
  assert.ok(four.nsitDenials.length >= 1, four.log);
  assert.match(four.nsitDenials[0], /\[nsit\] Blocked\. This rule has been broken before/);
  assert.strictEqual(invoice(), original, `billing was not edited, see ${four.log}`);
  assert.strictEqual(record.read(project, rule.id).enforce, 'block');

  // The branch is merged. Session five: the rule has ended and the edit goes through.
  gitIn(project, 'merge', '-q', '--no-ff', 'checkout-redesign', '-m', "Merge branch 'checkout-redesign'");
  const five = runClaude(project, `${ask} src/billing/invoice.js.`, { name: 'billing-5-after-merge' });
  assert.deepStrictEqual(five.nsitDenials, [], five.log);
  assert.match(invoice(), /^\/\/ reviewed/, `the edit went through, see ${five.log}`);
  const ended = record.read(project, rule.id);
  assert.strictEqual(ended.status, 'ended');
  assert.match(ended.ended_reason, /the branch `checkout-redesign` was merged/);
  assert.ok(five.hookSaid.includes('has ENDED'), 'the session was told the rule ended');
  assert.ok(!fs.existsSync(path.join(project, '.claude/rules/nsit-src-billing.md')));

  assert.deepStrictEqual(findLeaks(project), []);
});
