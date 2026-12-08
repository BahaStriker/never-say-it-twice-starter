'use strict';
// When a new rule says "use X, not Y", an older rule that still says to use Y is outdated.
// It is marked as replaced, and its line is rewritten in place by generate.js.

const record = require('./record');
const { today } = require('./project');

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const word = (phrase) => `(^|[^\\w-])${escape(phrase)}($|[^\\w-])`;
const names = (text, phrase) => new RegExp(word(phrase), 'i').test(text);
// The line tells the reader to use it: named as a word of its own inside backticks, or
// after "use", "run", "with". ("npm" is not named by `scripts/only-pnpm.js`.)
function tellsToUse(text, phrase) {
  const p = escape(phrase);
  const inCode = new RegExp(`\`(?:[^\`]*[^\\w\`-])?${p}(?:[^\\w\`-][^\`]*)?\``, 'i');
  const afterVerb = new RegExp(`\\b(use|using|run|running|with|via)\\s+${p}($|[^\\w-])`, 'i');
  return inCode.test(text) || afterVerb.test(text);
}

// "Use X, not Y" as [X, Y], or null. Read from the rule as it was recorded and, failing
// that, from the words it came from: Claude may reword "use X, not Y" into "type check
// with X; do not use Y", but the user's own sentence still says which way is out.
const SWAPS = [
  /\buse\s+`([^`]+)`\s*,?\s+(?:and\s+)?(?:not|instead of|rather than)\s+`([^`]+)`/i,
  /\buse\s+`?([^`,]+?)`?,?\s+(?:not|instead of|rather than)\s+`?([^`.,;]+?)`?(?=[.,;\s]*$|,|;)/i,
];
function swapIn(text) {
  for (const pattern of SWAPS) {
    const m = String(text || '').match(pattern);
    if (m) return [m[1].trim(), m[2].trim()];
  }
  return null;
}
const swapOf = (rec) => swapIn(rec.rule) || swapIn(rec.source);

// A swap that only changes how the same command is started: "use `uv run pytest`, not
// `pytest`". The old way is then a word of the new one, and of many lines that are right
// as they are: `uv run --python 3.11 pytest`, `coverage run -m pytest`, `pytest.ini`. Such
// a swap is about a line only where a command starts with the old way: first in a code span.
const startsItAnotherWay = (swap) => Boolean(swap) && names(swap[0], swap[1]);
const whereACommandStarts = (phrase) => new RegExp(`(\`(?:\\w+=\\S*\\s+)*)${escape(phrase)}(?=[\\s\`]|$)`, 'gi');
const usesOldWay = (text, swap) => (startsItAnotherWay(swap) ? whereACommandStarts(swap[1]).test(text) : tellsToUse(text, swap[1]));

// What a rule says is no longer the way, without saying what replaces it:
// "do not use pyright", "stop using ruff format", "`npm publish` is deprecated".
const DROPPED = [
  /\b(?:do not|don't|dont|never|no longer|stop)\s+(?:use|using|run|running)\s+`([^`]+)`/ig,
  /\b(?:do not|don't|dont|never|no longer)\s+(?:use|run)\s+([a-z][\w.-]*)\b/ig,
  /\bstop\s+(?:using|running)\s+([a-z][\w.-]*(?:\s+[a-z][\w.-]*)?)\b/ig,
  /\bmoved? off\s+`?([a-z][\w.-]*)`?/ig,
  /`([^`]+)`\s+(?:is|are)\s+deprecated\b/ig,
  /\b([a-z][\w.-]*)\s+is\s+deprecated\b/ig,
];
function droppedBy(rec) {
  const found = [];
  for (const text of [rec.rule, rec.source]) {
    for (const pattern of DROPPED) for (const m of String(text || '').matchAll(pattern)) found.push(m[1].trim());
  }
  return [...new Set(found)].filter((phrase) => phrase.length >= 3);
}

// The active rules that a new rule makes outdated.
function outdatedBy(rec, all) {
  const others = all.filter((r) => r.id !== rec.id && r.status === 'active');
  const swap = swapOf(rec);
  const found = new Set();
  if (swap) for (const r of others) if (usesOldWay(r.rule, swap) && !names(r.rule, swap[0])) found.add(r);
  // Only lines that stand in the project's own files: those are the ones that would
  // otherwise go on telling Claude to do what the new rule says not to.
  for (const phrase of droppedBy(rec)) {
    for (const r of others) if (r.origin && tellsToUse(r.rule, phrase) && !(swap && names(r.rule, swap[0]))) found.add(r);
  }
  // A lesson from a failed command, however it is worded: its source is the command that
  // failed, so a line that still tells the reader to run exactly that is outdated.
  if (rec.kind === 'lesson' && rec.said_by === 'observed-failure' && /^[\w./-]+( [\w.:\/=-]+){1,4}$/.test(rec.source)) {
    for (const r of others) if (r.kind !== 'lesson' && tellsToUse(r.rule, rec.source) && !names(rec.rule, r.rule)) found.add(r);
  }
  return others.filter((r) => found.has(r));
}

// The line with the outdated way replaced by the new one: "`npm test`" becomes "`pnpm test`".
function rewritten(line, by) {
  const swap = swapOf(by);
  if (!swap) return line;
  if (startsItAnotherWay(swap)) return line.replace(whereACommandStarts(swap[1]), (m, before) => `${before}${swap[0]}`);
  return line.replace(new RegExp(word(swap[1]), 'gi'), (m, before, after) => `${before}${swap[0]}${after}`);
}

// Marks the old rules as replaced by the new one. Returns the new rule as saved.
function replace(root, by, olds) {
  for (const old of olds) {
    if (old.id === by.id) continue;
    record.write(root, { ...old, status: 'superseded', ended_reason: `replaced by ${by.id} on ${today()}` });
  }
  if (!by.supersedes && olds.length) return record.write(root, { ...by, supersedes: olds[0].id });
  return by;
}

module.exports = { outdatedBy, replace, rewritten, swapOf, droppedBy, names, startsItAnotherWay, tellsToUse, usesOldWay };
