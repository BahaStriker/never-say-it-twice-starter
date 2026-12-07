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

// "Use X, not Y" as [X, Y], or null.
function swapOf(rec) {
  const swap = rec.rule.match(/\buse\s+`?([^`,]+?)`?,?\s+(?:not|instead of|rather than)\s+`?([^`.]+?)`?[.\s]*$/i);
  return swap ? [swap[1].trim(), swap[2].trim()] : null;
}

// The active rules that a new rule makes outdated.
function outdatedBy(rec, all) {
  const others = all.filter((r) => r.id !== rec.id && r.status === 'active');
  const swap = swapOf(rec);
  if (swap) return others.filter((r) => tellsToUse(r.rule, swap[1]) && !names(r.rule, swap[0]));
  // A lesson from a failed command, however it is worded: its source is the command that
  // failed, so a line that still tells the reader to run exactly that is outdated.
  if (rec.kind === 'lesson' && rec.said_by === 'observed-failure' && /^[\w./-]+( [\w.:\/=-]+){1,4}$/.test(rec.source)) {
    return others.filter((r) => r.kind !== 'lesson' && tellsToUse(r.rule, rec.source) && !names(rec.rule, r.rule));
  }
  return [];
}

// The line with the outdated way replaced by the new one: "`npm test`" becomes "`pnpm test`".
function rewritten(line, by) {
  const swap = swapOf(by);
  if (!swap) return line;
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

module.exports = { outdatedBy, replace, rewritten, swapOf };
