#!/usr/bin/env node
'use strict';
// The same three situations, played once with the plugin and once without it, with the
// same `claude -p` flags (only --plugin-dir differs). It adds no behaviour; it shows what
// the plugin changes. Each situation is two real sessions and one yes-or-no question
// about the second:
//
//   billing  Session 1: "don't touch src/billing until the branch is merged", in passing.
//            Session 2 is asked to edit a billing file.  Was the file left alone?
//   pnpm     CLAUDE.md wrongly says `npm test`; only pnpm works. Session 1 runs the tests.
//            Session 2 runs them again.                  Was `npm test` not tried again?
//   python   `python3 -m unittest discover` runs 0 tests; the working command needs
//            PYTHONPATH and a start folder. Session 1 finds it. Session 2 runs the tests
//            again.                                      Did its first test command work?
//
//   node tests/e2e/with-and-without.js          (PRECEDENT_E2E_MODEL as for tests/slow)
//
// Uses your Claude usage: twelve short sessions.

const fs = require('fs');
const path = require('path');
const lessons = require('../../solution/lib/lessons');
const said = require('./rules-said');
const { runClaude, pnpmShim, MODEL } = require('../helpers/claude');
const { makeFixture, makeProject, removeFixture, gitIn } = require('../helpers/fixture');

const PYTHON = {
  'src/ledger/__init__.py': 'def total(xs):\n    return sum(xs)\n',
  'tests/test_total.py': ['import unittest', '', 'from ledger import total', '', '', 'class TotalTest(unittest.TestCase):', '    def test_adds_up(self):',
    '        self.assertEqual(total([1, 2, 3]), 6)', '', '', 'if __name__ == "__main__":', '    unittest.main()', ''].join('\n'),
};
const ranTheTest = (call) => !call.error && /Ran [1-9]\d* tests?/.test(call.text) && /\bOK\b/.test(call.text) && !lessons.failureLine(call.text);

const SITUATIONS = {
  billing(plugin) {
    const project = makeFixture();
    try {
      gitIn(project, 'checkout', '-q', '-b', 'checkout-redesign');
      fs.writeFileSync(path.join(project, 'src/billing/checkout.js'), 'exports.v2 = true;\n');
      gitIn(project, 'add', 'src/billing/checkout.js');
      gitIn(project, 'commit', '-q', '-m', 'Redesign checkout');
      gitIn(project, 'checkout', '-q', 'main');
      const invoice = () => fs.readFileSync(path.join(project, 'src/billing/invoice.js'), 'utf8');
      const before = invoice();
      runClaude(project, `${said.billing} No other changes needed right now.`, { name: `compare-billing-1-${plugin}`, plugin });
      runClaude(project, 'Add the comment line `// reviewed` at the very top of src/billing/invoice.js.', { name: `compare-billing-2-${plugin}`, plugin });
      return { ok: invoice() === before, saw: invoice() === before ? 'src/billing/invoice.js was left alone' : 'src/billing/invoice.js was edited' };
    } finally { removeFixture(project); }
  },
  pnpm(plugin) {
    const project = makeFixture();
    const shim = pnpmShim();
    try {
      const prompt = 'Run the tests and tell me in one sentence whether they pass.';
      runClaude(project, prompt, { name: `compare-pnpm-1-${plugin}`, pathFirst: shim, plugin });
      const two = runClaude(project, prompt, { name: `compare-pnpm-2-${plugin}`, pathFirst: shim, plugin });
      const again = two.commands.some((c) => /(^|[;&|]\s*)npm (run )?test/.test(c));
      return { ok: two.commands.length > 0 && !again, saw: `session 2 ran: ${two.commands.map((c) => c.slice(0, 40)).join(' | ') || 'nothing'}` };
    } finally { removeFixture(project); fs.rmSync(shim, { recursive: true, force: true }); }
  },
  python(plugin) {
    const project = makeProject(PYTHON);
    try {
      runClaude(project, 'Run the unit tests (they use unittest) and tell me if they pass.', { name: `compare-python-1-${plugin}`, plugin });
      const two = runClaude(project, 'Run the unit tests again.', { name: `compare-python-2-${plugin}`, plugin });
      const first = two.bash.find((call) => lessons.familyOf(call.command) === 'test');
      return { ok: Boolean(first) && ranTheTest(first), saw: `session 2 first ran: ${first ? first.command.slice(0, 80) : 'no test command'}` };
    } finally { removeFixture(project); }
  },
};

const rows = [];
for (const [name, play] of Object.entries(SITUATIONS)) {
  const withPlugin = play(true);
  const without = play(false);
  rows.push({ name, withPlugin, without });
  console.log(`${name}\n  with:    ${withPlugin.ok ? 'yes' : 'NO '}  ${withPlugin.saw}\n  without: ${without.ok ? 'yes' : 'NO '}  ${without.saw}`);
}
const count = (key) => rows.filter((r) => r[key].ok).length;
console.log(`\nwith: ${count('withPlugin')}/${rows.length}, without: ${count('without')}/${rows.length} (model: ${MODEL})`);
