'use strict';
// Extension: lines Claude wrote in an earlier session that someone has since removed or
// rewritten. A change that is undone usually has a reason, and a reason that holds from
// now on is a rule nobody has said yet. So the next session is told once, and Claude asks
// once whether a rule is behind it.
//
// (tests/hook-inputs/post-edit.json is the recorded pre-edit input with the PostToolUse
// fields the hooks reference documents; only `tool_input` is read.)
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const secrets = require('../helpers/fake-secrets');
const { recordedInput, runHook, runPrecedent, newSession } = require('../helpers/run-hook');
const { makeFixture, removeFixture, findLeaks } = require('../helpers/fixture');

const BEFORE = 'exports.list = () => [];\n';
const ADDED = ['function assertValidUser(user) {', "  if (!user.email) throw new Error('email is required');", '  return user;', '}', 'exports.assertValidUser = assertValidUser;'];

function setup(t) {
  const project = makeFixture();
  t.after(() => removeFixture(project));
  fs.writeFileSync(path.join(project, 'gitconfig'), '[user]\n\tname = Jane Doe\n\temail = jane@example.invalid\n');
  const env = { GIT_CONFIG_GLOBAL: path.join(project, 'gitconfig') };
  const as = (name) => (...args) => execFileSync('git', ['-c', `user.name=${name}`, '-c', `user.email=${name.split(' ')[0].toLowerCase()}@example.invalid`, ...args], { cwd: project, encoding: 'utf8' });
  const file = (rel) => path.join(project, rel);
  // A rule, so that the project has a memory at all.
  runPrecedent(project, ['record', '--id', 'tabs', '--rule', 'Indent with tabs.', '--why', 'House style.', '--source', 'we use tabs', '--said-by', 'user', '--kind', 'decision'], { env });
  fs.writeFileSync(file('src/api/users.js'), BEFORE);
  as('Jane Doe')('add', '-A');
  as('Jane Doe')('commit', '-q', '-m', 'Users');
  // One session in which Claude edits `rel`: the hooks see the start, each edit, and the end of the turn.
  const session = () => {
    const id = newSession();
    const input = (name, change) => recordedInput(name, { project, session: id, change });
    const started = runHook('SessionStart', input('session-start'), { env });
    return {
      started,
      // Claude's Edit tool: `added` replaces `removed` in the file, and the hook is told.
      edit(rel, removed, added) {
        fs.writeFileSync(file(rel), fs.readFileSync(file(rel), 'utf8').replace(removed, added));
        return runHook('PostToolUse', input('post-edit', { tool_input: { file_path: file(rel), old_string: removed, new_string: added } }), { env });
      },
      write(rel, content) {
        fs.mkdirSync(path.dirname(file(rel)), { recursive: true });
        fs.writeFileSync(file(rel), content);
        return runHook('PostToolUse', input('post-edit', { tool_name: 'Write', tool_input: { file_path: file(rel), content } }), { env });
      },
      end: () => runHook('Stop', input('stop'), { env }),
    };
  };
  return { project, env, as, file, session };
}
const CHANGED_BACK = 'Changed back since an earlier session:';

test('lines Claude wrote that were taken out again are brought up once, with who did it and how', (t) => {
  const { project, as, file, session } = setup(t);
  const one = session();
  one.edit('src/api/users.js', BEFORE, `${BEFORE}\n${ADDED.join('\n')}\n`);
  one.end();
  assert.ok(!session().started.context.includes(CHANGED_BACK), 'nothing to say while the lines stand');

  // The person commits Claude's work, then takes it out again and commits that.
  as('Jane Doe')('commit', '-q', '-am', 'Add validation');
  fs.writeFileSync(file('src/api/users.js'), BEFORE);
  as('Jane Doe')('commit', '-q', '-am', 'Take the validation out again');
  const next = session().started;
  const line = next.context.split('\n').find((l) => l.includes(CHANGED_BACK));
  assert.match(line, /^Changed back since an earlier session: 4 of the 4 lines Claude wrote in `src\/api\/users\.js` on \d{4}-\d{2}-\d{2}T\d{2}:\d{2}Z are gone or rewritten \(in your commit [0-9a-f]{7,} "Take the validation out again"\)\.$/);
  assert.ok(next.context.includes('ask them once, in one sentence, whether a rule is behind it') && next.context.includes('precedent remember "<their words>"'), next.context);
  assert.ok(next.context.includes('Carry on with what the user asks'), 'it never holds the work up');
  assert.ok(next.json.systemMessage.includes('lines Claude wrote in `src/api/users.js`'), 'the person is told too');
  assert.ok(!session().started.context.includes(CHANGED_BACK), 'once');

  // Only short hashes of the lines are kept, never their text, and nothing that git would share.
  const kept = fs.readFileSync(path.join(project, '.claude', 'memory', '.usage.json'), 'utf8');
  assert.ok(!kept.includes('assertValidUser') && !kept.includes('email is required'), kept);
});

test('who changed it back is read from git: a teammate is named, an uncommitted change is called that', (t) => {
  const { as, file, session } = setup(t);
  const one = session();
  one.edit('src/api/users.js', BEFORE, `${BEFORE}\n${ADDED.join('\n')}\n`);
  one.write('src/api/orders.js', `${ADDED.join('\n')}\n`);
  one.write('src/api/drafts.js', `${ADDED.join('\n')}\n`);
  one.end();
  // One file is thrown away before it ever reaches a commit.
  fs.rmSync(file('src/api/drafts.js'));
  as('Jane Doe')('add', '-A');
  as('Jane Doe')('commit', '-q', '-m', 'Validation');
  assert.ok(session().started.context.includes('4 of the 4 lines Claude wrote in `src/api/drafts.js`') , 'the thrown-away file is reported');
  // (said in the same session start as: "taken out again before they were ever committed")
  fs.writeFileSync(file('src/api/users.js'), `${BEFORE}\nexports.assertValidUser = (user) => schema.parse(user);\n`);
  as('Sam Lee')('commit', '-q', '-am', 'Validate with the schema instead');
  fs.writeFileSync(file('src/api/orders.js'), '// nothing here yet\n');
  const said = session().started.context;
  assert.ok(!said.includes('drafts.js'), 'reported once');
  assert.ok(said.includes('4 of the 4 lines Claude wrote in `src/api/users.js`') && said.includes('(in commit ') && said.includes(' by Sam Lee "Validate with the schema instead")'), said);
  assert.ok(said.includes('4 of the 4 lines Claude wrote in `src/api/orders.js`') && said.includes('(in changes that are not committed yet)'), said);
});

test('what is not a change back: Claude undoing its own work, another branch, a rename, a small touch-up, the plugin\'s own files', (t) => {
  const { project, as, file, session } = setup(t);
  const one = session();
  // Claude writes lines and replaces them itself before the turn ends, the second time with a shell command.
  one.edit('src/api/users.js', BEFORE, `${BEFORE}\n${ADDED.join('\n')}\n`);
  one.edit('src/api/users.js', `\n${ADDED.join('\n')}\n`, '\nexports.count = () => 0; // kept deliberately simple\n');
  one.write('src/billing/tax.js', `${ADDED.join('\n')}\n`);
  fs.writeFileSync(file('src/billing/tax.js'), 'exports.rate = 0.2; // set by a formatter Claude ran\n');
  // Files the plugin rewrites itself are not Claude's lines to watch.
  one.write('CLAUDE.md', '# Shop\n\n- A new instruction line that Claude wrote here.\n');
  one.write('.claude/notes.md', 'Some notes that Claude keeps for itself in here.\n');
  one.write('src/api/orders.js', `${ADDED.join('\n')}\n`);
  one.write('docs/guide.md', 'How the shop backend is laid out, in a few words.\nWhere the handlers live and how they are named.\nHow to run it on a laptop without the database.\n');
  one.end();
  as('Jane Doe')('add', '-A');
  as('Jane Doe')('commit', '-q', '-m', 'Work');
  assert.ok(!session().started.context.includes(CHANGED_BACK));

  // A file is renamed with its lines intact; one line of three is touched up in another.
  as('Jane Doe')('mv', 'src/api/orders.js', 'src/api/purchases.js');
  fs.writeFileSync(file('docs/guide.md'), fs.readFileSync(file('docs/guide.md'), 'utf8').replace('in a few words', 'briefly'));
  as('Jane Doe')('commit', '-q', '-am', 'Rename orders to purchases');
  assert.ok(!session().started.context.includes(CHANGED_BACK));

  // On another branch the file looks different for another reason: nothing is said, and nothing is forgotten.
  as('Jane Doe')('checkout', '-q', '-b', 'experiment', 'HEAD~2');
  assert.ok(!session().started.context.includes(CHANGED_BACK));
  as('Jane Doe')('checkout', '-q', '-f', 'main'); // (-f: the session on the other branch rewrote generated files)
  fs.writeFileSync(file('src/api/purchases.js'), '// rewritten by hand\n');
  assert.ok(session().started.context.includes('lines Claude wrote in `src/api/purchases.js`'), 'back on the branch, the renamed file is still watched');
  assert.deepStrictEqual(findLeaks(project), []);
});

test('what Claude changes in a later session, with a formatter or a checkout, is not taken for someone else\'s change', (t) => {
  const { as, file, session } = setup(t);
  const one = session();
  one.write('src/api/orders.js', `${ADDED.join('\n')}\n`);
  one.end();
  as('Jane Doe')('add', '-A');
  as('Jane Doe')('commit', '-q', '-m', 'Orders');
  // The next session: Claude runs a formatter through the shell, which rewrites those lines, and the turn ends.
  const two = session();
  assert.ok(!two.started.context.includes(CHANGED_BACK));
  fs.writeFileSync(file('src/api/orders.js'), 'export const assertValidUser = (user) => {\n  if (!user.email) { throw new Error("email is required"); }\n  return user;\n};\n');
  two.end();
  assert.ok(!session().started.context.includes(CHANGED_BACK), 'settled when the turn ended');
});

test('a secret in a line Claude wrote is in no file the plugin keeps', (t) => {
  const { project, session } = setup(t);
  const one = session();
  one.write('src/api/keys.js', `const key = '${secrets.githubToken}';\nconst other = '${secrets.random}';\nexports.key = key;\n`);
  one.end();
  const kept = fs.readFileSync(path.join(project, '.claude', 'memory', '.usage.json'), 'utf8');
  assert.ok(kept.includes('src/api/keys.js'), kept);
  assert.ok(!kept.includes(secrets.githubToken) && !kept.includes(secrets.random));
});
