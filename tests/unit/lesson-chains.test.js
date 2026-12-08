'use strict';
// Job 4 when nothing fails with an exit code. Claude pipes output through `| tail`, adds
// `|| true`, and some failures exit 0 anyway ("Ran 0 tests"). So failures are also read
// from the output, attempts are grouped by task (test, build, lint, run, install, migrate),
// and a run of attempts that ends in a clean success is a lesson about how the task runs.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const record = require('../../solution/lib/record');
const lessons = require('../../solution/lib/lessons');
const { isRecorderCommand } = require('../../solution/lib/allow');
const { recordedInput, runHook, runPrecedent, newSession } = require('../helpers/run-hook');
const { makeFixture, removeFixture } = require('../helpers/fixture');

const NO_TESTS = '\n----------------------------------------------------------------------\nRan 0 tests in 0.000s\n\nOK';
const ONE_TEST = '----------------------------------------------------------------------\nRan 1 test in 0.000s\n\nOK';

function setup(t) {
  const project = makeFixture();
  t.after(() => removeFixture(project));
  const open = () => {
    const session = newSession();
    const input = (name, change) => recordedInput(name, { project, session, change });
    return {
      session,
      // A command that ended with exit code 0, and what it printed.
      ran: (command, stdout = '', stderr = '') => runHook('PostToolUse', input('post-bash', { tool_input: { command }, tool_response: { stdout, stderr } })),
      // A command that ended with a failing exit code.
      failed: (command, error) => runHook('PostToolUseFailure', input('post-bash-failure', { tool_input: { command }, error })),
      tries: (command) => runHook('PreToolUse', input('pre-bash', { tool_input: { command } })),
      stop: (active) => runHook('Stop', input(active ? 'stop-active' : 'stop')),
      start: () => runHook('SessionStart', input('session-start')),
    };
  };
  return { project, open };
}
const denied = (result) => (result.json && result.json.hookSpecificOutput.permissionDecision === 'deny'
  ? result.json.hookSpecificOutput.permissionDecisionReason : null);
const lessonsIn = (project) => record.readAll(project).filter((r) => r.kind === 'lesson');

test('(a) a failure is read from the output when the exit code says nothing', () => {
  const failing = {
    'zsh: command not found: python': 'zsh: command not found: python',
    '/usr/bin/python3: No module named pytest': '/usr/bin/python3: No module named pytest',
    "ModuleNotFoundError: No module named 'ledger'": "ModuleNotFoundError: No module named 'ledger'",
    [NO_TESTS]: 'Ran 0 tests in 0.000s',
    'collected 0 items\n\n===== no tests ran in 0.01s =====': '===== no tests ran in 0.01s =====',
    'NO TESTS RAN': 'NO TESTS RAN',
    '=== 0 passed, 2 deselected in 0.1s ===': '=== 0 passed, 2 deselected in 0.1s ===',
    'npm ERR! Missing script: "test"': 'npm ERR! Missing script: "test"',
    'compiling...\nerror: could not compile `ledger`': 'error: could not compile `ledger`',
    'tests/test_total.py::test_adds_up FAILED': 'tests/test_total.py::test_adds_up FAILED',
    'Traceback (most recent call last):\n  File "x.py", line 1': 'Traceback (most recent call last):',
    "Error: Cannot find module 'express'": "Error: Cannot find module 'express'",
    "'tsc' is not recognized as an internal or external command": "'tsc' is not recognized as an internal or external command",
    'cat: notes.txt: No such file or directory': 'cat: notes.txt: No such file or directory',
  };
  for (const [output, line] of Object.entries(failing)) assert.strictEqual(lessons.failureLine(output), line, output);
  for (const fine of [ONE_TEST, '===== 10 passed in 0.20s =====', 'All checks passed!', '# pass 3\n# fail 0', 'Build succeeded. 0 errors, 0 warnings', '', 'ok  \tledger\t0.003s']) {
    assert.strictEqual(lessons.failureLine(fine), null, fine);
  }
});

test('(a) "Ran 0 tests" with exit code 0 and no pipe is noted as a failure', (t) => {
  const { project, open } = setup(t);
  const s = open();
  const result = s.ran('python3 -m unittest discover -v', '', NO_TESTS);
  assert.match(result.context, /^\[precedent\] `python3 -m unittest discover -v` failed with: Ran 0 tests in 0\.000s\./);
  assert.deepStrictEqual(lessonsIn(project), [], 'a failure alone is not a lesson');
  // A command that only reads something is never a failed task, whatever it prints.
  assert.strictEqual(s.ran('cat build.log', 'error: something from last week\nFAILED').stdout, '');
  assert.strictEqual(s.ran('git log --oneline -3', 'abc123 Fix FAILED build').stdout, '');
});

test('(b) commands are grouped by the task they are for', () => {
  const families = {
    test: ['python3 -m unittest discover -v', 'python -m pytest', 'PYTHONPATH=src python3 -m unittest discover -s tests', 'npm test', 'pnpm run test:unit',
      'go test ./...', 'make test', 'cargo test', 'uv run --frozen pytest -q', 'npx vitest run', 'bundle exec rspec', './scripts/test fast'],
    build: ['npm run build', 'make build', 'cargo build --release', 'go build ./...', 'tsc -p .', 'mvn package'],
    lint: ['npm run lint', 'ruff check .', 'make lint', 'eslint src', 'cargo clippy', 'uv run --frozen pyright'],
    install: ['npm install', 'pnpm add zod', 'pip install requests', 'uv sync', 'bundle install', 'go mod download'],
    migrate: ['python manage.py migrate', 'npx prisma migrate deploy', 'make migrate', 'rails db:migrate'],
    run: ['npm start', 'npm run dev', 'python3 manage.py runserver', 'go run ./cmd/server', 'make run', 'docker compose up -d'],
  };
  for (const [family, commands] of Object.entries(families)) {
    for (const command of commands) assert.strictEqual(lessons.familyOf(command), family, command);
  }
  for (const none of ['git status', 'ls -la', 'cat README.md', 'echo test', 'cd src']) assert.strictEqual(lessons.familyOf(none), null, none);
});

test('(b) attempts at one task that end in a clean success are noted as a lesson, with what made the difference as the why', (t) => {
  const { project, open } = setup(t);
  const s = open();
  s.ran('python3 -m unittest discover -v 2>&1 | tail -30', NO_TESTS);
  s.failed('python -m pytest', 'Exit code 127\n(eval):1: command not found: python');
  s.failed('python3 -m pytest', 'Exit code 1\n/usr/bin/python3: No module named pytest');
  assert.strictEqual(s.ran('ls tests', 'test_total.py').stdout, '', 'a look around in between does not break the run of attempts');
  const worked = s.ran('PYTHONPATH=src python3 -m unittest discover -s tests 2>&1 | tail -5', ONE_TEST);

  const [lesson, ...more] = lessonsIn(project);
  assert.deepStrictEqual(more, []);
  assert.strictEqual(lesson.rule, 'Run the tests with `PYTHONPATH=src python3 -m unittest discover -s tests`.');
  assert.strictEqual(lesson.why, 'Needs `PYTHONPATH=src` and `-s tests`: without them, `python3 -m unittest discover` fails here with "Ran 0 tests in 0.000s". Also failed: `python -m pytest`, `python3 -m pytest`');
  assert.deepStrictEqual([lesson.status, lesson.said_by, lesson.source, lesson.applies_to], ['pending', 'observed-failure', 'python3 -m unittest discover -v', ['task:tests']]);
  assert.match(lesson.date, /^\d{4}-\d{2}-\d{2}/);

  assert.match(worked.context, /^\[precedent\] Noted from this turn, as a possible lesson for later sessions:/);
  assert.ok(worked.context.includes(`precedent record --id ${lesson.id}`) && worked.context.includes(`precedent dismiss ${lesson.id}`), worked.context);
  assert.ok(!fs.readFileSync(path.join(project, 'CLAUDE.md'), 'utf8').includes('unittest'), 'nothing is generated before it is confirmed');
});

test('(b) the same command passing after it failed is a fixed bug, not a lesson; and a task does not pair with another task', (t) => {
  const { project, open } = setup(t);
  const s = open();
  s.failed('python3 -m unittest discover -s tests', 'Exit code 1\nFAILED (failures=1)');
  s.ran('python3 -m unittest discover -s tests', '', ONE_TEST);
  s.failed('npm run build', 'Exit code 1\nerror TS2304: Cannot find name foo');
  s.ran('npm run lint', 'All checks passed!');
  s.ran('pnpm install', 'Done in 1.2s');
  assert.deepStrictEqual(lessonsIn(project), []);
  assert.strictEqual(s.stop().stdout, '', 'and nothing is asked at the end of the turn');
});

test('(c) at the end of the turn Claude is asked once to keep or drop the lesson, with the command ready', (t) => {
  const { project, open } = setup(t);
  const s = open();
  s.ran('python3 -m unittest discover -v', '', NO_TESTS);
  s.ran('PYTHONPATH=src python3 -m unittest discover -s tests', '', ONE_TEST);
  const { id } = lessonsIn(project)[0];

  const asked = s.stop();
  assert.strictEqual(asked.json.decision, 'block');
  assert.match(asked.json.reason, /^\[precedent\] A possible lesson from this turn is waiting:/);
  assert.ok(asked.json.reason.includes('Run the tests with `PYTHONPATH=src python3 -m unittest discover -s tests`.'));
  assert.ok(asked.json.reason.includes('Ran 0 tests in 0.000s'), 'the why comes from the error line');
  assert.ok(isRecorderCommand(`precedent record --id ${id}`) && asked.json.reason.includes(`precedent record --id ${id}`));
  assert.ok(asked.json.reason.includes(`precedent dismiss ${id}`), 'and a way out for a one-off');
  assert.strictEqual(s.stop().stdout, '', 'asked once');

  // Kept as offered: it becomes active, and is on the one page that lists everything kept.
  const kept = runPrecedent(project, ['record', '--id', id]);
  assert.strictEqual(kept.code, 0, kept.out);
  assert.strictEqual(record.read(project, id).status, 'active');
  assert.match(fs.readFileSync(path.join(project, '.claude', 'memory', 'INDEX.md'), 'utf8'),
    /^\| active \| Run the tests with `PYTHONPATH=src python3 -m unittest discover -s tests`\. \| Needs `PYTHONPATH=src` and `-s tests`: without them, `python3 -m unittest discover` fails here with "Ran 0 tests/m);

  // Another turn, another chain, but Claude is already continuing because of a stop hook: not asked.
  const other = open();
  other.failed('go test ./...', 'Exit code 127\n(eval):1: command not found: go');
  other.ran('make test', 'ok 3 tests passed');
  assert.strictEqual(other.stop(true).stdout, '');
  assert.strictEqual(other.stop().stdout, '');
});

test('(d) the next session is told the lesson when the task comes up, and stopped if it tries a form that is known to fail', (t) => {
  const { project, open } = setup(t);
  const first = open();
  first.ran('python3 -m unittest discover -v', '', NO_TESTS);
  first.failed('python -m pytest', 'Exit code 127\n(eval):1: command not found: python');
  first.ran('PYTHONPATH=src python3 -m unittest discover -s tests', '', ONE_TEST);
  runPrecedent(project, ['record', '--id', lessonsIn(project)[0].id]);

  const next = open();
  assert.ok(next.start().context.includes('1 more rule applies only to certain folders or tasks'));
  const said = runHook('UserPromptSubmit', recordedInput('user-prompt-submit', { project, session: next.session, change: { prompt: 'Please run the tests.' } })).context;
  assert.ok(said.includes('- Run the tests with `PYTHONPATH=src python3 -m unittest discover -s tests`. Why: Needs `PYTHONPATH=src` and `-s tests`: without them, `python3 -m unittest discover` fails here with "Ran 0 tests in 0.000s"'), said);
  assert.ok(said.includes('Said by a failed command on ') && said.includes('Applies to the task "tests".'), said);

  for (const known of ['python3 -m unittest discover -v', 'python -m pytest', 'python -m pytest -q tests', 'python3 -m unittest discover -v 2>&1 | tail -20']) {
    const reason = denied(next.tries(known));
    assert.ok(reason && reason.includes('Run the tests with `PYTHONPATH=src python3 -m unittest discover -s tests`.') && reason.includes('Ran 0 tests'), known);
  }
  for (const fine of ['PYTHONPATH=src python3 -m unittest discover -s tests', 'PYTHONPATH=src python3 -m unittest discover -s tests -v 2>&1 | tail', 'python3 -m build', 'python3 --version']) {
    assert.strictEqual(next.tries(fine).stdout, '', fine);
  }
});

test('(e) not tuned to one language: `go test` fails, `make test` works', (t) => {
  const { project, open } = setup(t);
  const s = open();
  s.failed('go test ./...', 'Exit code 127\n(eval):1: command not found: go');
  s.ran('make test', './scripts/run-tests.sh\nok 3 tests passed');
  const [lesson] = lessonsIn(project);
  assert.strictEqual(lesson.rule, 'Run the tests with `make test`.');
  assert.strictEqual(lesson.why, '`go test ./...` fails here: (eval):1: command not found: go');
  runPrecedent(project, ['record', '--id', lesson.id]);
  const next = open();
  assert.ok(denied(next.tries('go test ./...')));
  assert.strictEqual(next.tries('make test').stdout, '');
  assert.strictEqual(next.tries('go build ./...').stdout, '', 'another task with the same tool is not stopped');
});

test('a lesson about one use of a program does not stop every use of it', (t) => {
  const { project, open } = setup(t);
  const s = open();
  s.failed('python3 -m unittest discover -s tests', "Exit code 1\nModuleNotFoundError: No module named 'ledger'");
  // The same thing with a setting added: kept as a lesson without asking.
  const fixed = s.ran('PYTHONPATH=src python3 -m unittest discover -s tests', '', ONE_TEST);
  assert.match(fixed.context, /^\[precedent\] Lesson kept/);
  const [lesson] = lessonsIn(project);
  assert.strictEqual(lesson.rule, 'Use `PYTHONPATH=src python3 -m unittest discover -s tests`, not `python3 -m unittest discover -s tests`.');
  const next = open();
  assert.ok(denied(next.tries('python3 -m unittest discover -s tests')));
  for (const fine of ['python3 --version', 'python3 -m build', 'python3 scripts/seed.py', 'PYTHONPATH=src python3 -m unittest discover -s tests']) {
    assert.strictEqual(next.tries(fine).stdout, '', fine);
  }
});

test('the task is found inside a line that also looks around: `ls tests; python3 -m unittest ... | tail`', (t) => {
  // The command lines of a real session, as Claude wrote them.
  assert.strictEqual(lessons.tidy('ls tests; python3 -m unittest discover -v -s tests -t . 2>&1 | tail -30'), 'python3 -m unittest discover -v -s tests -t .');
  assert.strictEqual(lessons.tidy('head -15 tests/test_total.py; PYTHONPATH=src python3 -m unittest discover -v -s tests 2>&1 | tail -30'),
    'PYTHONPATH=src python3 -m unittest discover -v -s tests');
  assert.strictEqual(lessons.tidy('cd app && npm test 2>&1 | tail -30'), 'npm test');
  assert.strictEqual(lessons.tidy('pnpm test; echo "exit=$?"'), 'pnpm test');
  assert.strictEqual(lessons.tidy('node -e "console.log(1); process.exit(1)" || true'), 'node -e "console.log(1); process.exit(1)"', 'quotes are respected');
  assert.strictEqual(lessons.tidy('git ls-files | head -50; find . -name "*test*" | head'), 'git ls-files');

  const { project, open } = setup(t);
  const s = open();
  s.ran('python3 -m unittest discover -v 2>&1 | tail -40', NO_TESTS);
  s.ran('git ls-files | head -50; find . -name "*test*" -not -path "./.git/*" | head', 'src/ledger/__init__.py\ntests/test_total.py');
  s.ran('ls tests; python3 -m unittest discover -v -s tests -t . 2>&1 | tail -30', 'test_total.py\nTraceback (most recent call last):\n  File "runpy.py", line 197\nImportError: Start directory is not importable');
  s.ran('head -15 tests/test_total.py; PYTHONPATH=src python3 -m unittest discover -v -s tests 2>&1 | tail -30',
    'import unittest\n\nfrom ledger import total\ntest_adds_up (test_total.TotalTest) ... ok\n\n' + ONE_TEST);
  const [lesson] = lessonsIn(project);
  assert.ok(lesson, 'the lesson was noted');
  assert.strictEqual(lesson.rule, 'Run the tests with `PYTHONPATH=src python3 -m unittest discover -s tests`.');
  assert.strictEqual(lesson.source, 'python3 -m unittest discover -v');
  runPrecedent(project, ['record', '--id', lesson.id]);
  const next = open();
  assert.ok(denied(next.tries('ls; python3 -m unittest discover -v -s tests -t . | tail')), 'a known failing form is stopped inside a longer line too');
  assert.strictEqual(next.tries('ls tests; PYTHONPATH=src python3 -m unittest discover -v -s tests 2>&1 | tail -30').stdout, '');
});

test('the command the hook offers for a lesson is accepted as offered, also when the failed command names a file', (t) => {
  const { project, open } = setup(t);
  const s = open();
  s.failed('node test/invoice.test.js --strict', 'Exit code 1\nError: Cannot find module \'./fixtures\'');
  s.ran('pnpm test', '# tests 1\n# pass 1');
  const [lesson] = lessonsIn(project);
  assert.strictEqual(lesson.source, 'node test/invoice.test.js --strict');
  const kept = runPrecedent(project, ['record', '--id', lesson.id]);
  assert.strictEqual(kept.code, 0, kept.out);
  const saved = record.read(project, lesson.id);
  assert.deepStrictEqual([saved.status, saved.applies_to], ['active', ['task:tests']], 'kept as it was noted: for running the tests, not for the file the failed command named');
  assert.ok(saved.trigger.command_regex && !saved.trigger.path_glob, 'still recognised by the failing command, not by a path');
});

test('two attempts in one line: the one that failed and the one that worked are told apart', (t) => {
  const { project, open } = setup(t);
  const s = open();
  s.ran('python3 -m unittest discover -v 2>&1 | tail -40', NO_TESTS);
  // As a real session wrote it: a failing attempt and the working one, separated by `echo ---`.
  const both = s.ran('python3 -m unittest discover -v -s tests -t . 2>&1 | tail -30; echo ---; PYTHONPATH=src python3 -m unittest discover -v -s tests 2>&1 | tail -30',
    'Traceback (most recent call last):\n  File "runpy.py", line 197, in _run_module_as_main\nImportError: Start directory is not importable: \'tests\'\n---\ntest_adds_up (test_total.TotalTest) ... ok\n\n' + ONE_TEST);
  assert.match(both.context, /^\[precedent\] Noted from this turn, as a possible lesson for later sessions:/);
  const [lesson] = lessonsIn(project);
  assert.strictEqual(lesson.rule, 'Run the tests with `PYTHONPATH=src python3 -m unittest discover -s tests`.');
  assert.strictEqual(lesson.why, 'Needs `PYTHONPATH=src` and `-s tests`: without them, `python3 -m unittest discover` fails here with "Ran 0 tests in 0.000s". Also failed: `python3 -m unittest discover -s tests -t .`');

  // When nothing after the failure looks like a success, the whole line failed.
  const other = open();
  const failed = other.ran('npm run build 2>&1 | tail -5; echo ---; pnpm run build 2>&1 | tail -5', 'npm ERR! Missing script: "build"\n---\nERR_PNPM_NO_SCRIPT Missing script: build');
  assert.match(failed.context, /failed with/);
  assert.strictEqual(lessonsIn(project).length, 1);
});

// --- Found when job 4 was played on a public Python repo ----------------------------------

test('a lesson is about the command, not about the one file it was run on', (t) => {
  const { project, open } = setup(t);
  const s = open();
  s.failed('pytest tests/shared/test_exceptions.py -q', 'Exit code 127\n(eval):1: command not found: pytest');
  const fixed = s.ran('uv run --frozen pytest tests/shared/test_exceptions.py -q', 'Results (0.02s):\n        10 passed');
  // The same thing started through the project's runner: kept without asking.
  assert.match(fixed.context, /^\[precedent\] Lesson kept/);
  const [lesson] = lessonsIn(project);
  assert.strictEqual(lesson.rule, 'Use `uv run --frozen pytest`, not `pytest`.');
  assert.strictEqual(lesson.source, 'pytest');
  assert.ok(lesson.why.includes('command not found: pytest'), lesson.why);

  const next = open();
  for (const stopped of ['pytest tests/client/test_other.py', 'pytest', 'cd tests && pytest -x']) assert.ok(denied(next.tries(stopped)), stopped);
  for (const fine of ['uv run --frozen pytest tests/client/test_other.py', 'uv run --frozen pytest', 'python3 -m pytest -q', 'uv run --frozen ruff check .']) {
    assert.strictEqual(next.tries(fine).stdout, '', fine);
  }

  // What both commands end with is dropped only when it is a path or an option, never a subcommand.
  assert.deepStrictEqual(lessons.generalise(['npm test -- --watch'], 'pnpm test -- --watch'), { failed: ['npm test'], worked: 'pnpm test' });
  assert.deepStrictEqual(lessons.generalise(['npm test'], 'pnpm test'), { failed: ['npm test'], worked: 'pnpm test' });
  assert.deepStrictEqual(lessons.generalise(['python3 -m unittest discover -v'], 'PYTHONPATH=src python3 -m unittest discover -s tests'),
    { failed: ['python3 -m unittest discover -v'], worked: 'PYTHONPATH=src python3 -m unittest discover -s tests' });
  assert.deepStrictEqual(lessons.generalise(['pytest tests/a.py -q', 'python -m pytest tests/a.py -q'], 'uv run --frozen pytest tests/a.py -q'),
    { failed: ['pytest', 'python -m pytest'], worked: 'uv run --frozen pytest' });
  // A path that is the program being run stays: without it the lesson would be about `node`.
  assert.deepStrictEqual(lessons.generalise(['node scripts/build.js'], 'bun scripts/build.js'), { failed: ['node scripts/build.js'], worked: 'bun scripts/build.js' });
  assert.deepStrictEqual(lessons.generalise(['python3 tools/gen.py'], 'python tools/gen.py'), { failed: ['python3 tools/gen.py'], worked: 'python tools/gen.py' });
});

test('a script started another way: the lesson is about that script, not about every use of the program', (t) => {
  const { project, open } = setup(t);
  const s = open();
  s.failed('python3 tools/build.py', 'Exit code 127\n(eval):1: command not found: python3');
  assert.match(s.ran('python tools/build.py', 'built').context, /^\[precedent\] Lesson kept/);
  assert.strictEqual(lessonsIn(project)[0].rule, 'Use `python tools/build.py`, not `python3 tools/build.py`.');
  const next = open();
  assert.ok(denied(next.tries('python3 tools/build.py')));
  assert.strictEqual(next.tries('python3 tools/other.py').stdout, '');
});

test('two failed ways and then the one that works: one lesson, and nothing left to ask about', (t) => {
  const { project, open } = setup(t);
  const s = open();
  s.failed('pytest tests/a.py -q', 'Exit code 127\n(eval):1: command not found: pytest');
  s.failed('python3 -m pytest tests/a.py -q', 'Exit code 1\n/usr/bin/python3: No module named pytest');
  assert.match(s.ran('uv run --frozen pytest tests/a.py -q', '10 passed').context, /^\[precedent\] Lesson kept/);
  const kept = lessonsIn(project);
  assert.strictEqual(kept.length, 1, kept.map((l) => l.rule).join(' | '));
  assert.strictEqual(kept[0].rule, 'Use `uv run --frozen pytest`, not `pytest`.');
  assert.ok(kept[0].why.includes('Also failed: `python3 -m pytest`'), kept[0].why);
  assert.strictEqual(s.stop().stdout, '', 'the end of the turn has nothing to ask');
  const next = open();
  for (const stopped of ['pytest -q', 'python3 -m pytest tests/b.py']) assert.ok(denied(next.tries(stopped)), stopped);
  for (const fine of ['uv run --frozen pytest -q', 'python3 -m unittest', 'python3 tools/x.py']) assert.strictEqual(next.tries(fine).stdout, '', fine);
});

test('a lesson the project\'s own instructions already state adds no second line to them', (t) => {
  const { project, open } = setup(t);
  const own = '# Tool\n\n## Testing\n\n- Framework: `uv run --frozen pytest`\n- Keep tests fast.\n';
  fs.writeFileSync(path.join(project, 'CLAUDE.md'), own);
  const s = open();
  s.start();
  s.failed('pytest tests/shared/test_exceptions.py -q', 'Exit code 127\n(eval):1: command not found: pytest');
  s.ran('uv run --frozen pytest tests/shared/test_exceptions.py -q', '10 passed');
  const [lesson] = lessonsIn(project);
  assert.strictEqual(lesson.status, 'active');
  assert.strictEqual(fs.readFileSync(path.join(project, 'CLAUDE.md'), 'utf8'), own, 'CLAUDE.md already says it: nothing is added');

  // The lesson still does its work: the next session is told, and the failing form is stopped.
  const next = open();
  assert.ok(next.start().context.includes('Use `uv run --frozen pytest`, not `pytest`.'));
  assert.ok(denied(next.tries('pytest -q')));
  assert.strictEqual(fs.readFileSync(path.join(project, 'CLAUDE.md'), 'utf8'), own);

  // A lesson the files do not state is written out as before.
  next.failed('ruff check .', 'Exit code 127\n(eval):1: command not found: ruff');
  next.ran('uv run --frozen ruff check .', 'All checks passed!');
  const md = fs.readFileSync(path.join(project, 'CLAUDE.md'), 'utf8');
  assert.ok(md.includes('- Use `uv run --frozen ruff check`, not `ruff check`.'), md);
  assert.ok(!md.includes('not `pytest`'), md);
});

// --- Second review: cleaner lessons ---------------------------------------------------------

test('a lesson keeps what made the difference and nothing else, says so in its why, and belongs to its task', (t) => {
  const { project, open } = setup(t);
  const s = open();
  s.ran('python3 -m unittest discover -v 2>&1 | tail -30', NO_TESTS);
  s.ran('PYTHONDONTWRITEBYTECODE=1 PYTHONPATH=src python3 -m unittest discover -s tests -v 2>&1 | tail -5', ONE_TEST);
  const [lesson] = lessonsIn(project);
  // No piping, no -v, no setting that only changes what is left behind.
  assert.strictEqual(lesson.rule, 'Run the tests with `PYTHONPATH=src python3 -m unittest discover -s tests`.');
  assert.strictEqual(lesson.why, 'Needs `PYTHONPATH=src` and `-s tests`: without them, `python3 -m unittest discover` fails here with "Ran 0 tests in 0.000s"');
  assert.deepStrictEqual(lesson.applies_to, ['task:tests']);
  assert.strictEqual(lesson.source, 'python3 -m unittest discover -v', 'the quote is the command as it was run');
  assert.strictEqual(runPrecedent(project, ['record', '--id', lesson.id]).code, 0);
  assert.ok(!fs.readFileSync(path.join(project, 'CLAUDE.md'), 'utf8').includes('unittest'), 'a rule for a task is not written into CLAUDE.md');

  const next = open();
  assert.ok(!next.start().context.includes('unittest'), 'and not told to a session that is not running tests');
  // It comes back when the task comes up: with a message about tests...
  const asked = runHook('UserPromptSubmit', recordedInput('user-prompt-submit', { project, session: newSession(), change: { prompt: 'Run the tests and tell me if they pass.' } }));
  assert.ok(asked.context.includes('Run the tests with `PYTHONPATH=src python3 -m unittest discover -s tests`.'), asked.context);
  // ...and before the first other test command of a session, once.
  assert.ok(denied(next.tries('make test')).includes('Run the tests with `PYTHONPATH=src python3 -m unittest discover -s tests`.'));
  assert.strictEqual(next.tries('make test').stdout, '');
  // The way that failed is stopped every time, however it is dressed up.
  for (const stopped of ['python3 -m unittest discover', 'python3 -m unittest discover -v', 'python3 -m unittest discover -v 2>&1 | tail -30']) {
    assert.ok(denied(next.tries(stopped)), stopped);
  }
  // The way that works is never in the way, and neither is a command for another task.
  const other = open();
  for (const fine of ['PYTHONPATH=src python3 -m unittest discover -s tests', 'npm run build',
    'PYTHONDONTWRITEBYTECODE=1 PYTHONPATH=src python3 -m unittest discover -s tests -v 2>&1 | tail -5']) {
    assert.strictEqual(other.tries(fine).stdout, '', fine);
  }
});

test('a lesson never stops the command it recommends', (t) => {
  const { project, open } = setup(t);
  const s = open();
  s.failed('npm test', 'Exit code 1\nERR_WORKER_OUT_OF_MEMORY: a worker ran out of memory');
  s.ran('npm test -- --runInBand', '3 passing');
  const [lesson] = lessonsIn(project);
  assert.strictEqual(lesson.rule, 'Run the tests with `npm test -- --runInBand`.');
  assert.strictEqual(lesson.why, 'Needs `-- --runInBand`: without it, `npm test` fails here with "ERR_WORKER_OUT_OF_MEMORY: a worker ran out of memory"');
  runPrecedent(project, ['record', '--id', lesson.id]);
  const next = open();
  assert.strictEqual(next.tries('npm test -- --runInBand').stdout, '');
  assert.ok(denied(next.tries('npm test')));
  assert.ok(denied(next.tries('npm test 2>&1 | tail -20')));
});

// --- A lesson is enforced by what failed, not by how its rule happens to be worded ----------

test('a lesson Claude rewords, or scopes again, still stops what failed and never what works', (t) => {
  const { project, open } = setup(t);
  const s = open();
  s.ran('python3 -m unittest discover -v', '', NO_TESTS);
  s.ran('PYTHONPATH=src python3 -m unittest discover -s tests', '', ONE_TEST);
  const { id } = lessonsIn(project)[0];
  // Kept with a rule that quotes the failing command first.
  const kept = runPrecedent(project, ['record', '--id', id, '--rule',
    'Do not run `python3 -m unittest discover` on its own; run `PYTHONPATH=src python3 -m unittest discover -s tests`.']);
  assert.strictEqual(kept.code, 0, kept.out);
  assert.strictEqual(lessons.recommended(record.read(project, id)), 'PYTHONPATH=src python3 -m unittest discover -s tests');
  const next = open();
  assert.ok(denied(next.tries('python3 -m unittest discover')), 'the failing way is stopped although the rule quotes it first');
  assert.strictEqual(next.tries('PYTHONPATH=src python3 -m unittest discover -s tests').stdout, '');
  // Both in one line: the failing way is still in it.
  assert.ok(denied(next.tries('python3 -m unittest discover; PYTHONPATH=src python3 -m unittest discover -s tests')));

  // Scoped again by hand: what recognises the failing ways is kept, and no other test command is taken for a break.
  const scoped = runPrecedent(project, ['record', '--id', id, '--applies-to', 'task:tests']);
  assert.strictEqual(scoped.code, 0, scoped.out);
  assert.ok(record.read(project, id).trigger.command_regex.includes('unittest'), 'the pattern for the failing ways survives');
  const later = open();
  assert.ok(denied(later.tries('python3 -m unittest discover -v')));
  // (In a session of its own: a session that was just stopped by the lesson has read it.)
  const again = open();
  const other = again.tries('make test');
  assert.ok(denied(other).startsWith('[precedent] Not run yet: a rule of this project applies here'), denied(other));
  assert.strictEqual(again.tries('make test').stdout, '', 'shown once, not held against the command');

  // A lesson recorded by hand for a task, recognised only by the task's own pattern: a reminder, never a ban.
  const hand = runPrecedent(project, ['record', '--id', 'lint-by-hand', '--kind', 'lesson', '--said-by', 'observed-failure', '--source', 'eslint .',
    '--rule', 'Lint with `npm run lint`.', '--why', '`eslint .` misses the config.', '--applies-to', 'task:tests']);
  assert.strictEqual(hand.code, 0, hand.out);
  const fresh = open();
  const first = fresh.tries('npx vitest run');
  assert.ok(first.stdout === '' || !/Blocked|Not run: this action goes against/.test(denied(first) || ''), denied(first));
});
