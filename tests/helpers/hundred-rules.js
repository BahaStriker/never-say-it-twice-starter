'use strict';
// A long project for the tests: a hundred rules, written straight into a fixture's record.
const fs = require('fs');
const path = require('path');
const record = require('../../solution/lib/record');

const two = (n) => String(n).padStart(2, '0');

// 40 bans on a command, 30 conventions with nothing a hook could match, and 30 rules for
// ten folders. Dates rise with the number, so the highest number is the newest.
function hundredRules(project) {
  const rule = (n, fields) => record.write(project, {
    ...record.blank(), status: 'active', said_by: 'user (Jane Doe, per git config)', date: `2026-11-${two(1 + (n % 28))}T10:${two(n % 60)}Z`,
    why: `reason number ${n}`, source: `what was said about number ${n}`, ...fields,
  });
  for (let n = 0; n < 40; n++) {
    rule(n, { id: `ban-${two(n)}`, kind: 'prohibition', rule: `Never run \`tool${n} deploy\`.`,
      trigger: { tools: ['Bash'], command_regex: `(^|[;&|]\\s*)tool${n}\\s+deploy(\\s|$)` } });
  }
  for (let n = 0; n < 30; n++) {
    rule(40 + n, { id: `habit-${two(n)}`, kind: 'convention', rule: `Feature flags for the widget${n} screen start with the prefix flag${n}.` });
  }
  for (let n = 0; n < 30; n++) {
    const folder = `src/m${n % 10}`;
    fs.mkdirSync(path.join(project, folder), { recursive: true });
    fs.writeFileSync(path.join(project, folder, 'main.js'), '// main\n');
    // Two rules for the folder and one for a single file in it.
    rule(70 + n, { id: `folder-${two(n)}`, kind: 'convention', rule: `Handlers in module ${n % 10} follow pattern number ${n}.`,
      applies_to: [n < 20 ? `${folder}/**` : `${folder}/main.js`] });
  }
}

module.exports = { hundredRules, two };
