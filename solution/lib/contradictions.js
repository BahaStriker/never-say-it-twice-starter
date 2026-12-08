'use strict';
// A new rule that contradicts an active one. It is said when the rule is saved, with the
// older rule and who said it, and Claude asks which one wins. The new rule is not held
// back: both stay in force until it is settled, and the newer one carries the open
// question (`contradicts`) where every reader of the record sees it.
//
// Only what code can check exactly counts as a contradiction:
//   1. following one rule would be stopped by the other: a command one tells to run
//      matches the pattern by which the other stops commands, or one tells to add or
//      change things in a folder the other freezes;
//   2. one bans by name what the other tells to use ("stop using prettier" against
//      "format with `prettier`");
//   3. the two say the opposite in nearly the same words ("always squash-merge pull
//      requests" against "never squash-merge pull requests").
// Rules for different folders or different tasks never contradict each other. A line of
// the project's own files that a new rule outdates is replaced where it stands (see
// supersede.js) and is not a contradiction.

const record = require('./record');
const glob = require('./glob');
const supersede = require('./supersede');
const { breaksByBeingThere } = require('./match');

const matches = (regex, text) => { try { return new RegExp(regex).test(text); } catch { return false; } };
const globsOf = (rec) => ((rec.trigger || {}).path_glob ? glob.splitGlobs(rec.trigger.path_glob) : rec.applies_to.filter((s) => s !== 'all' && !s.startsWith('task:')));
const folderOf = (g) => g.replace(/\/?\*.*$/, '');
const tasksOf = (rec) => rec.applies_to.filter((s) => s.startsWith('task:'));

// Could both rules apply to the same thing?
function meet(a, b) {
  const [ga, gb] = [globsOf(a), globsOf(b)];
  if (ga.length && gb.length) {
    return ga.some((x) => gb.some((y) => glob.matches([y], folderOf(x)) || glob.matches([x], folderOf(y)) || folderOf(x) === folderOf(y)));
  }
  const [ta, tb] = [tasksOf(a), tasksOf(b)];
  if (ta.length && tb.length) return ta.some((task) => tb.includes(task));
  return true;
}

// What a rule says not to use, by name: the Y of "use X, not Y", and "stop using Y".
function bannedBy(rec) {
  const swap = supersede.swapOf(rec);
  return [...(swap ? [swap[1]] : []), ...supersede.droppedBy(rec)];
}
// The commands a rule quotes and does not ban.
function commandsToldBy(rec) {
  const banned = bannedBy(rec);
  return [...String(rec.rule).matchAll(/`([^`]+)`/g)].map((m) => m[1].trim())
    .filter((span) => /^[\w./-]+(\s|$)/.test(span) && !banned.some((b) => span === b || span.startsWith(`${b} `)));
}
// The pattern by which a rule stops commands (not one that only says when it comes up).
const stopsCommands = (rec) => ((rec.trigger || {}).command_regex && !(tasksOf(rec).length && rec.kind !== 'lesson') ? rec.trigger.command_regex : '');

// 1. Would following `told` be stopped by `stopper`?
function stoppedBy(told, stopper) {
  const pattern = stopsCommands(stopper);
  if (pattern) {
    // Not when both ban the same thing: then they agree.
    const agree = bannedBy(told).some((b) => matches(pattern, b));
    if (!agree && commandsToldBy(told).some((command) => matches(pattern, command))) return true;
  }
  const frozen = breaksByBeingThere(stopper) ? globsOf(stopper) : [];
  const worksThere = told.kind !== 'prohibition' && /\b(add|put|create|write|place|move|edit|change|update|refactor|rewrite)\b/i.test(told.rule);
  return Boolean(frozen.length) && worksThere && globsOf(told).some((g) => glob.matches(frozen, folderOf(g)) || glob.matches(frozen, `${folderOf(g)}/x`));
}

// Does the text itself speak against the thing it names? ("we've stopped using moment.js")
function speaksAgainst(text, name) {
  const n = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`\\b(stop(ped|ping)?|no longer|not|never|don'?t|avoid|without|off|instead of|rather than)\\s+(\\w+\\s+){0,3}\`?${n}`, 'i').test(text)
    || new RegExp(`${n}\\S*\`?\\s+(is|are|was|were)\\s+(deprecated|gone|banned|retired)`, 'i').test(text);
}

// 2. Does `banner` ban by name what `user` tells to use?
function bansWhatIsUsed(banner, user) {
  const swap = supersede.swapOf(banner);
  // (For "use `uv run pytest`, not `pytest`" the old way is part of the new one: only a
  // line where a command starts with the old way tells to use it. See supersede.js.)
  const tells = (name) => (swap && name === swap[1] ? supersede.usesOldWay(user.rule, swap) : supersede.tellsToUse(user.rule, name));
  return bannedBy(banner).some((name) => name.length >= 3 && tells(name)
    && !bannedBy(user).includes(name) && !speaksAgainst(user.rule, name)
    && !(swap && supersede.names(user.rule, swap[0])));
}

// 3. The opposite in nearly the same words.
const NO = new Set(['never', 'not', 'dont', 'cannot', 'cant', 'without', 'avoid', 'stop', 'forbidden', 'shouldnt', 'mustnt', 'no']);
const FILLER = new Set(['the', 'and', 'for', 'with', 'from', 'that', 'this', 'always', 'must', 'should', 'please', 'use', 'our', 'all', 'any', 'are', 'you', 'now', 'here']);
function wordsOf(text) {
  const all = String(text).toLowerCase().replace(/['’`]/g, '').split(/[^a-z0-9]+/).filter(Boolean);
  const stem = (w) => (w.length > 4 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w);
  return { no: all.some((w) => NO.has(w)), words: new Set(all.filter((w) => w.length >= 3 && !NO.has(w) && !FILLER.has(w)).map(stem)) };
}
function opposite(a, b) {
  // "Use X, not Y" is not a "no": what it rules out is covered by 2.
  if (supersede.swapOf(a) || supersede.swapOf(b)) return false;
  const [x, y] = [wordsOf(a.rule), wordsOf(b.rule)];
  if (x.no === y.no) return false;
  const shared = [...x.words].filter((w) => y.words.has(w)).length;
  return shared >= 3 && shared / Math.min(x.words.size, y.words.size) >= 0.75;
}

// The active rules that `rec` contradicts. A pair that was settled as "both stand" is left alone.
function find(rec, all) {
  if (rec.kind === 'lesson' && rec.said_by === 'observed-failure') return [];
  return all.filter((other) => other.id !== rec.id && other.status === 'active'
    && !rec.stands_with.includes(other.id) && !other.stands_with.includes(rec.id)
    && meet(rec, other)
    && (stoppedBy(rec, other) || stoppedBy(other, rec) || bansWhatIsUsed(rec, other) || bansWhatIsUsed(other, rec) || opposite(rec, other)));
}

// Looks for contradictions of a rule that was just saved and notes them on it. Returns
// the rule as it now stands, and the rules it contradicts.
function flag(root, rec) {
  const against = find(rec, record.readAll(root));
  const ids = against.map((r) => r.id);
  const saved = ids.join(',') === rec.contradicts.join(',') ? rec : record.write(root, { ...rec, contradicts: ids });
  return { saved, against };
}

// What is said at save time.
function notice(rec, against) {
  if (!against.length) return [];
  const lines = against.map((old) => `  CONTRADICTS an active rule: ${old.id}: "${old.rule}" (said by ${record.sourceWords(old)}).`);
  const old = against[0];
  return [...lines,
    '  Both are in force until this is settled. Ask the user which one wins, in one question. Then:',
    `    the new one wins:  precedent record --id ${rec.id} --supersedes ${old.id}`,
    `    the old one wins:  precedent forget ${rec.id}`,
    `    both stand:        precedent record --id ${rec.id} --both-stand`];
}

// The pairs that are still open: [{ rec, other }], newest rule first.
function unsettled(all) {
  const active = all.filter((r) => r.status === 'active');
  const byId = new Map(active.map((r) => [r.id, r]));
  return active.flatMap((rec) => rec.contradicts.filter((id) => byId.has(id)).map((id) => ({ rec, other: byId.get(id) })));
}
const openFor = (rec, all) => (rec.status === 'active' ? rec.contradicts.filter((id) => all.some((r) => r.id === id && r.status === 'active')) : []);

module.exports = { find, flag, notice, unsettled, openFor };
