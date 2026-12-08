'use strict';
// Which rules are shown first, and how many. The files Claude Code reads at the start of
// every session have to stay short however long the project runs, so only the rules that
// matter most are written out; the rest stay in the record, where the hooks enforce them
// all the same.
//
// Most important first: a rule that blocks; then one that was broken before (most often
// first); then one that comes up often; then the newest.

const usage = require('./usage');

const LIMIT = 12;

function mostImportantFirst(root) {
  const used = usage.load(root);
  const count = (rec) => Number(used[rec.id]) || 0;
  return (a, b) => (b.enforce === 'block') - (a.enforce === 'block')
    || b.broken_count - a.broken_count
    || count(b) - count(a)
    || (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)
    || (a.id < b.id ? -1 : 1);
}

// { shown: the first LIMIT rules, more: the others }, both most important first.
function split(records, root, limit = LIMIT) {
  const sorted = records.slice().sort(mostImportantFirst(root));
  return { shown: sorted.slice(0, limit), more: sorted.slice(limit) };
}

module.exports = { LIMIT, mostImportantFirst, split };
