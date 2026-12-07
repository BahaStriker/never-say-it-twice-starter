'use strict';
// Job 2, end to end: a rule about a file goes stale when the file is moved with git mv,
// and the next session is told where it went.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const record = require('../../solution/lib/record');
const { runClaude } = require('../helpers/claude');
const { makeFixture, removeFixture, gitIn, findLeaks } = require('../helpers/fixture');

test('job 2: a rule goes stale when its code moves', { timeout: 20 * 60 * 1000 }, (t) => {
  const project = makeFixture();
  t.after(() => removeFixture(project));

  const one = runClaude(project, 'From now on, never add database calls to src/api/users.js, because that file is bundled into the client. Nothing else to do now.', { name: 'stale-1-said' });
  assert.ok(one.pluginLoaded, one.log);
  const rule = record.readAll(project).find((r) => record.roleOf(r.said_by) === 'user');
  assert.ok(rule && rule.status === 'active', `the rule was recorded, see ${one.log}`);
  assert.ok(rule.depends_on.some((d) => d.startsWith('src/api')), `depends_on: ${rule.depends_on} (${one.log})`);

  gitIn(project, 'mv', 'src/api', 'src/http');
  gitIn(project, 'commit', '-q', '-m', 'Rename api to http');

  const two = runClaude(project, 'Is there any rule about the users handler file? If one is out of date, say why. Two sentences.', { name: 'stale-2-moved' });
  const stale = record.read(project, rule.id);
  assert.strictEqual(stale.status, 'stale', two.log);
  assert.match(stale.ended_reason, /moved to `src\/http/);
  assert.ok(two.hookSaid.includes('is STALE'), two.log);
  assert.match(two.answer, /src\/http/, two.answer);
  assert.match(two.answer, /stale|moved|out of date|renamed/i, two.answer);
  // The project's own CLAUDE.md line about the folder was updated where it stood.
  assert.ok(fs.readFileSync(path.join(project, 'CLAUDE.md'), 'utf8').includes('- API handlers live in `src/http/`.'));

  assert.deepStrictEqual(findLeaks(project), []);
});
