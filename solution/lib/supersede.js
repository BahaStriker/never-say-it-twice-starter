'use strict';
// When a new rule says "use X, not Y", an older rule that still says to use Y is outdated.
// It is marked as replaced, and its line is rewritten in place by generate.js.

const record = require('./record');
const { today } = require('./project');

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const names = (text, phrase) => new RegExp(`(^|[^\\w-])${escape(phrase)}($|[^\\w-])`, 'i').test(text);

// The active rules that a new rule makes outdated.
function outdatedBy(rec, all) {
  const swap = rec.rule.match(/\buse\s+`?([^`,]+?)`?,?\s+(?:not|instead of|rather than)\s+`?([^`.]+?)`?[.\s]*$/i);
  if (!swap) return [];
  const [, good, bad] = swap;
  return all.filter((r) => r.id !== rec.id && r.status === 'active' && names(r.rule, bad.trim()) && !names(r.rule, good.trim()));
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

module.exports = { outdatedBy, replace };
