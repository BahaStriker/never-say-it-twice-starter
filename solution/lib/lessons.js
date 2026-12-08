'use strict';
// Learning from what went wrong. A failed command is noted for a short while (in the
// session's temp state only: its first error line, scrubbed, never the raw output). If one
// of the next few commands is the same thing done another way and it works, that pair is
// the lesson: "Use `pnpm test`, not `npm test`".

const record = require('./record');
const { stamp } = require('./project');

const WINDOW = 5; // how many Bash calls later a fix still counts

// Ways of starting the same thing. "npm test", "pnpm test" and "yarn test" all run "test".
const RUNNERS = [
  /^(npm run|npm exec|npm|pnpm run|pnpm exec|pnpm dlx|pnpm|yarn run|yarn dlx|yarn|npx|bunx|bun run|bun x|bun)\s+/,
  /^(python3|python|py)\s+-m\s+/,
  /^(python3|python|py)\s+/,
  /^(pip3|pip|uv pip)\s+/,
  /^(docker-compose|docker compose)\s+/,
  // Tools that run a command inside the project's own environment, with their options.
  /^(uv run|uvx|poetry run|pipenv run|pdm run|hatch run|rye run|conda run|bundle exec|mise exec|mise x|dotenv run|dotenv)(\s+--?[\w-]+(=\S+)?)*\s+(--\s+)?/,
];
const PACKAGE_MANAGERS = ['pnpm', 'yarn', 'npm', 'bun'];

// Commands that fail as a matter of course, such as a search that finds nothing.
const ROUTINE = /^(grep|rg|egrep|test|\[|ls|cat|find|diff|which|command -v|git (diff|grep|show|log|status)|stat|head|tail)\b/;

// The parts of a command line, split where the shell would start another command (; && ||
// and new lines), with whatever each part's output is piped or redirected into taken off.
// Quotes are respected: `node -e "a; b"` is one part.
function parts(command) {
  const out = [];
  let part = '';
  let quote = null;
  let piped = false; // inside "| tail -30" and the like: skipped until the next command
  const text = String(command);
  const push = () => { if (part.trim()) out.push(part.replace(/\s+/g, ' ').trim()); part = ''; piped = false; };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const two = text.slice(i, i + 2);
    if (quote) {
      if (!piped) part += ch;
      if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      if (!piped) part += ch;
    } else if (two === '&&' || two === '||') { push(); i++; }
    else if (ch === ';' || ch === '\n') push();
    else if (ch === '|') piped = true;
    else if (!piped && />/.test(ch)) { part = part.replace(/\s*\d?&?$/, ''); piped = true; } // 2>&1, > file
    else if (!piped) part += ch;
  }
  push();
  return out;
}

// The command a line is really about: `ls tests; python3 -m unittest ... | tail -30` is
// about the unittest run. It is the last part that is an attempt at a task; when no part
// is, the first part (after any `cd`).
function tidy(command) {
  const all = parts(command).filter((p) => !/^cd(\s|$)/.test(p));
  for (let i = all.length - 1; i >= 0; i--) if (familyOfPart(all[i])) return all[i];
  return all[0] || '';
}

// A failure does not always come with a failing exit code. Claude pipes output through
// `| tail`, adds `|| true`, and some tools exit 0 after doing nothing ("Ran 0 tests"). So
// the output is read too. Each of these, on a line of the output, means the command failed.
const FAILURE_SIGNS = [
  /command not found/i,
  /No module named/,
  /ModuleNotFoundError/,
  /\bRan 0 tests\b/,
  /\bno tests ran\b/i,
  /(^|[^0-9.])0 passed\b/,
  /npm ERR!/,
  /^error:/i,
  /\bFAILED\b/,
  /Traceback \(most recent call last\)/,
  /cannot find/i,
  /not recognized/i,
  /No such file or directory/,
  /\bERR_[A-Z0-9_]{3,}/,
  /ELIFECYCLE|exited with code [1-9]/,
];

// The first line of the output that shows a failure, or null when nothing does.
function failureLine(output) {
  for (const raw of String(output || '').split('\n')) {
    const line = raw.trim();
    // Not the lines where npm echoes the script it is about to run.
    if (!line || line.startsWith('>')) continue;
    if (FAILURE_SIGNS.some((sign) => sign.test(line))) return line.slice(0, 160);
  }
  return null;
}

// What a command is for. Attempts at the same task belong together even when the commands
// have nothing else in common: `go test ./...` and `make test` are both "test".
const FAMILIES = [
  ['migrate', /\bmigrat/i],
  ['test', /\b(tests?|pytest|unittest|jest|vitest|mocha|rspec|phpunit|ctest|tox|nox)\b|\btest:[\w-]+/i],
  ['lint', /\b(lint|eslint|ruff|flake8|pylint|prettier|fmt|format|clippy|rubocop|mypy|pyright|typecheck|type-check|stylelint)\b/i],
  ['build', /\b(build|compile|tsc|webpack|rollup|package|assemble)\b/i],
  ['install', /\b(npm|pnpm|yarn|bun|pip3?|uv|poetry|pipenv|bundle|composer|cargo|go|brew|gem)\s+(install|add|ci|sync|i|update|mod download|get)\b/i],
  ['run', /\b(start|serve|dev|runserver|up)\b|\b(go|cargo|make) run\b/i],
];
// Commands that look around or move files: never an attempt at a task.
const NOT_A_TASK = /^(echo|printf|cd|ls|cat|head|tail|grep|rg|egrep|find|git|pwd|which|wc|sed|awk|less|more|stat|file|tree|mkdir|touch|rm|mv|cp|chmod|export|source|test|\[|command|type|env|precedent)\b/;

const stripEnv = (part) => part.replace(/^(\w+=("[^"]*"|'[^']*'|\S*)\s+)+/, '');

function familyOfPart(part) {
  const c = stripEnv(part);
  if (!c || NOT_A_TASK.test(c) || /^\S+\s+--?(version|help)\b/.test(c)) return null;
  const family = FAMILIES.find(([, pattern]) => pattern.test(c));
  return family ? family[0] : null;
}

const familyOf = (command) => familyOfPart(tidy(command));
const lookingAround = (command) => NOT_A_TASK.test(stripEnv(tidy(command)));

// A line that holds several attempts at one task, such as
//   `cmd-a 2>&1 | tail; echo ---; cmd-b 2>&1 | tail`
// with output that shows a failure and then, after it, a run that looks clean: the earlier
// attempts failed and the last one worked. Returns { failed: [commands], worked, output }
// (output being what came after the last failure), or null when the line is not like that.
function attemptsIn(command, output) {
  const tasks = parts(command).filter((p) => !/^cd(\s|$)/.test(p)).filter(familyOfPart);
  if (tasks.length < 2 || new Set(tasks.map(familyOfPart)).size !== 1) return null;
  const lines = String(output || '').split('\n');
  let last = -1;
  lines.forEach((line, i) => { if (failureLine(line)) last = i; });
  if (last === -1) return null;
  const after = lines.slice(last + 1).filter((line) => line.trim() && !/^[-=*_\s]+$/.test(line));
  if (!after.length) return null;
  return { failed: tasks.slice(0, -1), worked: tasks[tasks.length - 1], output: after.join('\n') };
}

// A success worth learning from: nothing in the output says otherwise, and there is output
// (a linter that finds nothing is allowed to say nothing).
function cleanSuccess(family, output) {
  return !failureLine(output) && (family === 'lint' || String(output || '').trim() !== '');
}

// The command without its environment settings and without the tool that starts it.
function normalise(command) {
  let c = tidy(command).replace(/^(\w+=("[^"]*"|'[^']*'|\S*)\s+)+/, '');
  // A runner may start another: `uv run python -m pytest` is `pytest`.
  for (let hops = 0; hops < 3; hops++) {
    const runner = RUNNERS.find((r) => r.test(c) && c.replace(r, '').trim());
    if (!runner) break;
    c = c.replace(runner, '');
  }
  return c.trim();
}
const runnerOf = (command) => tidy(command).replace(/^(\w+=\S*\s+)+/, '').split(' ')[0];

// The line of the failure that says the most.
function firstErrorLine(error) {
  const sign = failureLine(error);
  if (sign) return sign;
  // Not the "Exit code" line, and not the lines where npm echoes the script it is about to run.
  const lines = String(error || '').split('\n').map((l) => l.trim()).filter((l) => l && !/^Exit code \d+$/.test(l) && !l.startsWith('>'));
  return (lines.find((l) => /err|not found|no such|cannot|can't|failed|unknown|missing|denied|invalid/i.test(l)) || lines[0] || 'no output').slice(0, 160);
}

// How a command pattern ends: at the end of the line, a space, or where the shell starts
// something else (`cmd; next`, `cmd|tail`, `(cmd)`).
const END = '($|[\\s;&|)])';

// A regex that recognises the failed command when it is tried again, with or without more arguments.
function commandRegex(command) {
  // The program and what it was asked to do: up to four words, stopping at the first option
  // once there are two. (`python3 -m unittest discover -s tests` is "python3 -m unittest
  // discover", not "python3": the lesson must not stop every use of the program.)
  const all = tidy(command).replace(/^(\w+=\S*\s+)+/, '').split(' ');
  const words = [];
  for (const word of all) {
    if (words.length >= 4 || (word.startsWith('-') && words.filter((w) => !w.startsWith('-')).length >= 2)) break;
    words.push(word);
  }
  return `(^|[;&|]\\s*)${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+')}${END}`;
}

// A regex that recognises exactly this command (more arguments may follow).
function exactRegex(command) {
  const words = tidy(command).replace(/^(\w+=\S*\s+)+/, '').split(' ').map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return `(^|[;&|]\\s*)${words.join('\\s+')}${END}`;
}

function isRoutine(command) {
  return ROUTINE.test(tidy(command));
}

// Does `worked` fix `failure`? Same thing, started differently.
function fixes(failure, worked) {
  const a = tidy(failure.command);
  const b = tidy(worked);
  return a !== b && normalise(a) && normalise(a) === normalise(b);
}

// Could `worked` be another way of doing what `failure` tried? Not the same thing started
// differently (that is a fix, and needs nobody's judgement), but a command that shares a
// word with it: `npm test` and `npm run test:unit`, or `make test`.
function looksRelated(failure, worked) {
  const parts = (command) => normalise(command).toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 3);
  const failed = parts(failure.command);
  const now = new Set(parts(worked));
  // The program itself ("git") is shared by too many commands to mean anything.
  const telling = failed.length > 1 ? failed.slice(1) : failed;
  return tidy(worked) !== tidy(failure.command) && telling.some((w) => now.has(w));
}

// A lesson is about the command, not about the one file or the options it was run with:
// `pytest tests/a.py -q` failing and `uv run pytest tests/a.py -q` working says something
// about `pytest`. What the working command and every failed one end with is left out, as
// long as it is a path or an option (never a word such as `test` or `discover`) and what
// remains is still an attempt at a task: `node scripts/build.js` does not become `node`.
function generalise(failedForms, worked) {
  const droppable = (word) => word.startsWith('-') || word.includes('/') || word === '.' || /\.[A-Za-z]\w{0,4}$/.test(word);
  let failed = failedForms.map((form) => form.split(' '));
  let work = worked.split(' ');
  let best = { failed, work };
  for (;;) {
    const last = work[work.length - 1];
    if (work.length < 2 || !droppable(last) || failed.some((form) => form.length < 2 || form[form.length - 1] !== last)) break;
    work = work.slice(0, -1);
    failed = failed.map((form) => form.slice(0, -1));
    if ([work, ...failed].every((form) => familyOfPart(form.join(' ')))) best = { failed, work };
  }
  return { failed: [...new Set(best.failed.map((form) => form.join(' ')))], worked: best.work.join(' ') };
}

// The lesson as a record, ready to be written: the failed commands that `worked` is
// another way of starting, and `worked`.
function lessonFrom(failures, worked, taken) {
  const general = generalise([...new Set(failures.map((f) => tidy(f.command)))], tidy(worked));
  const [failed, ...others] = general.failed;
  const fixed = general.worked;
  const manager = runnerOf(fixed);
  const usesManager = PACKAGE_MANAGERS.includes(manager) && runnerOf(failed) !== manager;
  const rule = `Use \`${fixed}\`, not \`${failed}\`.`;
  return {
    ...record.blank(),
    id: record.makeId(`use ${fixed} not ${failed}`, taken),
    rule,
    why: `${usesManager ? `The project uses ${manager}. ` : ''}\`${failed}\` failed with "${failures[0].line}" and \`${fixed}\` worked` +
      (others.length ? `. Also failed: ${others.map((c) => `\`${c}\``).join(', ')}` : ''),
    kind: 'lesson',
    status: 'active',
    said_by: 'observed-failure',
    date: stamp(),
    source: failed,
    applies_to: ['all'],
    trigger: { tools: ['Bash'], command_regex: general.failed.map(commandRegex).join('|') },
    depends_on: [],
  };
}

// What changes how a command's output looks or what it leaves behind, and never whether
// it works: left out of a lesson about running tests, linting or building.
const ONLY_OUTPUT = /^(-v+|--verbose|-q+|--quiet|--silent|--colou?r(=\S+)?|--no-colou?r|--no-header|--progress|--no-progress)$/;
const ONLY_OUTPUT_SETTING = /^(PYTHONDONTWRITEBYTECODE|PYTHONUNBUFFERED|FORCE_COLOR|NO_COLOR|CLICOLOR|CLICOLOR_FORCE|PY_COLORS|TERM|COLUMNS|LINES|PAGER|GIT_PAGER|NODE_NO_WARNINGS|NPM_CONFIG_COLOR)=/;
const isSetting = (word) => /^\w+=/.test(word);
function essential(command, family) {
  if (!['test', 'lint', 'build'].includes(family)) return command;
  const words = command.split(' ');
  const kept = words.filter((word, i) => !(isSetting(word) && words.slice(0, i).every(isSetting) ? ONLY_OUTPUT_SETTING.test(word) : ONLY_OUTPUT.test(word)));
  return kept.some((word) => !isSetting(word)) ? kept.join(' ') : command;
}

// When `worked` is `failed` with things added, those things: `PYTHONPATH=src` in front,
// `-s tests` behind. Null when the two differ in any other way.
function addedTo(failed, worked) {
  const base = failed.split(' ');
  const groups = [];
  let group = [];
  let i = 0;
  const close = () => { if (group.length) groups.push(group.join(' ')); group = []; };
  for (const word of worked.split(' ')) {
    if (i < base.length && base[i] === word) { i++; close(); }
    else if (isSetting(word)) { close(); groups.push(word); }
    else group.push(word);
  }
  close();
  return i === base.length && groups.length ? groups : null;
}

// The task a lesson belongs to, as a scope: a lesson about running the tests applies to
// running the tests, not to everything.
const TASK_OF = { test: 'tests', migrate: 'migrations', build: 'build', lint: 'lint', install: 'install', run: 'start' };
const taskOf = (command) => TASK_OF[familyOf(command)] || null;
// The command a lesson says to use: the first one it quotes that is not one of the ways
// it knows to fail. (Claude may reword a lesson into "do not run `a`; run `b`".)
function recommended(rec) {
  const pattern = rec.trigger && rec.trigger.command_regex;
  const fails = (command) => { try { return Boolean(pattern) && !/\[removed\\?\]/.test(pattern) && new RegExp(pattern).test(command); } catch { return false; } };
  return [...String(rec.rule).matchAll(/`([^`]+)`/g)].map((m) => m[1]).find((command) => !fails(command)) || '';
}
// Is this command line the recommended command, give or take what only changes its output?
function follows(rec, command) {
  const want = recommended(rec);
  return Boolean(want) && (String(command).includes(want) || essential(tidy(command), familyOf(command)).includes(want));
}

const HOW = { test: 'Run the tests with', build: 'Build with', lint: 'Lint with', install: 'Install dependencies with',
  migrate: 'Run the migrations with', run: 'Start it with' };

// A lesson about how a task runs in this project, from attempts that failed and one that
// worked. It is provisional: Claude keeps or drops it, because only someone who saw the
// turn can tell a wrong command from a bug that was fixed in between.
function chainLesson(family, failures, worked, taken) {
  const asRun = [...new Set(failures.map((f) => f.command))].slice(0, 5);
  const general = generalise(asRun.map((c) => essential(c, family)), essential(tidy(worked), family));
  const final = general.worked;
  const forms = general.failed;
  // What made the difference, when the working command is a failed one with things added.
  const at = forms.findIndex((form) => addedTo(form, final));
  const base = at === -1 ? forms[0] : forms[at];
  const added = at === -1 ? null : addedTo(base, final);
  const others = forms.filter((form) => form !== base);
  const line = (failures.find((f) => essential(f.command, family).startsWith(base)) || failures[0]).line;
  const list = (items) => (items.length > 1 ? `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}` : items[0]);
  const why = added
    ? `Needs ${list(added.map((a) => `\`${a}\``))}: without ${added.length === 1 ? 'it' : 'them'}, \`${base}\` fails here with "${line}"`
    : `\`${base}\` fails here: ${line}`;
  // Recognised by the forms that are known to fail, and by nothing else: never by the
  // command the lesson recommends, which may be a failed form with more behind it.
  const regexFor = (form) => (new RegExp(exactRegex(form)).test(final) ? `${exactRegex(form).slice(0, -END.length)}\\s*($|[;&|)]|\\d?>)` : exactRegex(form));
  return {
    ...record.blank(),
    id: record.makeId(`${family} ${final}`, taken),
    rule: `${HOW[family]} \`${final}\`.`,
    why: why + (others.length ? `. Also failed: ${others.map((c) => `\`${c}\``).join(', ')}` : ''),
    kind: 'lesson',
    status: 'pending',
    said_by: 'observed-failure',
    date: stamp(),
    source: asRun[at === -1 ? 0 : at],
    applies_to: [`task:${TASK_OF[family]}`],
    trigger: { tools: ['Bash'], command_regex: forms.map(regexFor).join('|') },
    depends_on: [],
  };
}

module.exports = { WINDOW, normalise, firstErrorLine, failureLine, familyOf, cleanSuccess, commandRegex, exactRegex, isRoutine, fixes,
  looksRelated, lookingAround, attemptsIn, generalise, essential, addedTo, taskOf, recommended, follows, lessonFrom, chainLesson, tidy };
