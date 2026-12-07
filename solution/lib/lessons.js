'use strict';
// Learning from what went wrong. A failed command is noted for a short while (in the
// session's temp state only: its first error line, scrubbed, never the raw output). If one
// of the next few commands is the same thing done another way and it works, that pair is
// the lesson: "Use `pnpm test`, not `npm test`".

const record = require('./record');
const { today } = require('./project');

const WINDOW = 5; // how many Bash calls later a fix still counts

// Ways of starting the same thing. "npm test", "pnpm test" and "yarn test" all run "test".
const RUNNERS = [
  /^(npm run|npm exec|npm|pnpm run|pnpm exec|pnpm dlx|pnpm|yarn run|yarn dlx|yarn|npx|bunx|bun run|bun x|bun)\s+/,
  /^(python3|python|py)\s+-m\s+/,
  /^(python3|python|py)\s+/,
  /^(pip3|pip|uv pip)\s+/,
  /^(docker-compose|docker compose)\s+/,
];
const PACKAGE_MANAGERS = ['pnpm', 'yarn', 'npm', 'bun'];

// Commands that fail as a matter of course, such as a search that finds nothing.
const ROUTINE = /^(grep|rg|egrep|test|\[|ls|cat|find|diff|which|command -v|git (diff|grep|show|log|status)|stat|head|tail)\b/;

const tidy = (command) => String(command).trim().replace(/^(cd\s+\S+\s*&&\s*)+/, '').replace(/\s+/g, ' ');

// The command without its environment settings and without the tool that starts it.
function normalise(command) {
  let c = tidy(command).replace(/^(\w+=("[^"]*"|'[^']*'|\S*)\s+)+/, '');
  for (const runner of RUNNERS) {
    if (runner.test(c)) { c = c.replace(runner, ''); break; }
  }
  return c.trim();
}
const runnerOf = (command) => tidy(command).replace(/^(\w+=\S*\s+)+/, '').split(' ')[0];

// The line of the failure that says the most.
function firstErrorLine(error) {
  const lines = String(error || '').split('\n').map((l) => l.trim()).filter((l) => l && !/^Exit code \d+$/.test(l));
  return (lines.find((l) => /err|not found|no such|cannot|can't|failed|unknown|missing|denied|invalid/i.test(l)) || lines[0] || 'no output').slice(0, 160);
}

// A regex that recognises the failed command when it is tried again, with or without more arguments.
function commandRegex(command) {
  // The program and what it was asked to do: up to three words, stopping at the first option.
  const all = tidy(command).replace(/^(\w+=\S*\s+)+/, '').split(' ');
  const upTo = all.findIndex((w, i) => i > 0 && w.startsWith('-'));
  const words = all.slice(0, Math.min(3, upTo === -1 ? all.length : upTo))
    .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return `(^|[;&|]\\s*)${words.join('\\s+')}(\\s|$)`;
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

// The lesson as a record, ready to be written.
function lessonFrom(failure, worked, taken) {
  const failed = tidy(failure.command);
  const fixed = tidy(worked);
  const manager = runnerOf(fixed);
  const usesManager = PACKAGE_MANAGERS.includes(manager) && runnerOf(failed) !== manager;
  const rule = `Use \`${fixed}\`, not \`${failed}\`.`;
  return {
    ...record.blank(),
    id: record.makeId(`use ${fixed} not ${failed}`, taken),
    rule,
    why: `${usesManager ? `The project uses ${manager}. ` : ''}\`${failed}\` failed with "${failure.line}" and \`${fixed}\` worked`,
    kind: 'lesson',
    status: 'active',
    said_by: 'observed-failure',
    date: today(),
    source: failed,
    applies_to: ['all'],
    trigger: { tools: ['Bash'], command_regex: commandRegex(failed) },
    depends_on: [],
  };
}

module.exports = { WINDOW, normalise, firstErrorLine, commandRegex, isRoutine, fixes, lessonFrom, tidy };
