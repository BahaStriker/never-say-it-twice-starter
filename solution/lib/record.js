'use strict';
// The record: one Markdown file per rule in .claude/memory/, with front matter that code
// reads and a short text below it that people read. This is the source of truth; CLAUDE.md
// and .claude/rules/precedent-*.md are written out from it.

const fs = require('fs');
const path = require('path');
const { memoryDir, gitUserName } = require('./project');
const { safeWrite } = require('./safe-write');
const { scrub, knownSecrets, projectWords, alsoKnowing, wordsIn, rememberedIn, wouldBeRemoved } = require('./scrub');

const KINDS = ['decision', 'convention', 'lesson', 'prohibition'];
// pending: noted by a hook in this turn, waiting for Claude to complete or dismiss it.
// unconfirmed: nobody confirmed it and its words left room for doubt: kept, shown once,
//   never written out or enforced, dropped after two sessions.
const STATUSES = ['pending', 'unconfirmed', 'active', 'ended', 'stale', 'superseded'];
const ENFORCE = ['remind', 'block'];
// Who a rule came from. For the user the name git knows is added, because "user" alone
// says little: "user (Jane Doe, per git config)".
const SAID_BY = ['user', 'CLAUDE.md', 'observed-failure', 'Claude'];
const roleOf = (saidBy) => SAID_BY.find((role) => saidBy === role || String(saidBy).startsWith(`${role} (`)) || null;
function userSaid(root) {
  const name = gitUserName(root);
  return name ? `user (${name}, per git config)` : 'user';
}

// Front matter keys, in the order they are written.
const KEYS = ['id', 'rule', 'why', 'kind', 'status', 'enforce', 'said_by', 'date', 'source', 'origin', 'origin_line',
  'applies_to', 'trigger', 'ends_when', 'depends_on', 'broken_count', 'asked', 'supersedes', 'contradicts', 'stands_with', 'ended_reason'];
const TRIGGER_KEYS = ['tools', 'path_glob', 'command_regex', 'content_regex'];

function blank() {
  return {
    id: '', rule: '', why: '', kind: 'decision', status: 'pending', enforce: 'remind',
    said_by: 'user', date: '', source: '',
    // For a rule whose line stands in one of the project's own files (CLAUDE.md, a rules
    // file) rather than in the generated section: which file, and the line as it stands.
    origin: '', origin_line: '',
    applies_to: ['all'], trigger: {},
    ends_when: [], depends_on: [], broken_count: 0,
    asked: 0, // for an unconfirmed record: how many session starts it has been through
    supersedes: '', ended_reason: '',
    // An active rule this one contradicts, while nobody has said which one wins; and the
    // ones it was said to stand beside ("both stand").
    contradicts: [], stands_with: [],
  };
}

// A value is written bare when that reads back as the same string, and as JSON otherwise.
function writeValue(value) {
  if (typeof value === 'string' && /^[A-Za-z0-9_.\/*-]+$/.test(value)) {
    try { JSON.parse(value); } catch { return value; }
  }
  return JSON.stringify(value);
}
function readValue(text) {
  try { return JSON.parse(text); } catch { return text; }
}
const isEmpty = (v) => v === '' || v == null || (Array.isArray(v) && !v.length) || (typeof v === 'object' && !Array.isArray(v) && !Object.keys(v).length);

function serialize(rec) {
  const lines = ['---'];
  for (const key of KEYS) {
    const value = rec[key];
    if (key === 'trigger') {
      const parts = TRIGGER_KEYS.filter((k) => !isEmpty((value || {})[k]));
      if (!parts.length) continue;
      lines.push('trigger:');
      for (const k of parts) lines.push(`  ${k}: ${writeValue(value[k])}`);
    } else if (key === 'asked' ? value > 0 : !isEmpty(value) || key === 'broken_count') {
      lines.push(`${key}: ${writeValue(value)}`);
    }
  }
  lines.push('---', '', ...describe(rec), '');
  return lines.join('\n');
}

function parse(text) {
  const match = String(text).match(/^---\n([\s\S]*?)\n---/);
  if (!match) return null;
  const rec = blank();
  let inTrigger = false;
  for (const line of match[1].split('\n')) {
    const sub = line.match(/^  ([a-z_]+):\s*(.*)$/);
    if (inTrigger && sub) { if (TRIGGER_KEYS.includes(sub[1])) rec.trigger[sub[1]] = readValue(sub[2]); continue; }
    const top = line.match(/^([a-z_]+):\s*(.*)$/);
    if (!top) continue;
    inTrigger = top[1] === 'trigger';
    if (!inTrigger && KEYS.includes(top[1])) rec[top[1]] = readValue(top[2]);
  }
  for (const key of ['applies_to', 'ends_when', 'depends_on', 'contradicts', 'stands_with']) {
    if (!Array.isArray(rec[key])) rec[key] = isEmpty(rec[key]) ? [] : [String(rec[key])];
  }
  if (!rec.applies_to.length) rec.applies_to = ['all'];
  if (rec.trigger.tools && !Array.isArray(rec.trigger.tools)) rec.trigger.tools = [String(rec.trigger.tools)];
  rec.broken_count = Number(rec.broken_count) || 0;
  rec.asked = Number(rec.asked) || 0;
  return rec.id ? rec : null;
}

// --- Saying a record in words -------------------------------------------------------

const WHO = { user: 'the user', 'CLAUDE.md': "the project's CLAUDE.md", 'observed-failure': 'a failed command', Claude: 'Claude' };

function scopeWords(rec) {
  const scope = rec.applies_to || ['all'];
  if (scope.includes('all')) return 'the whole project';
  return scope.map((s) => (s.startsWith('task:') ? `the task "${s.slice(5)}"` : `\`${s}\``)).join(', ');
}

function endWords(predicate) {
  const [type, ...rest] = String(predicate).split(':');
  const value = rest.join(':');
  switch (type) {
    case 'branch-merged': return `the branch \`${value}\` is merged`;
    case 'file-exists': return `\`${value}\` exists`;
    case 'file-missing': return `\`${value}\` is gone`;
    case 'date': return `it is ${value}`;
    case 'tag': return `the tag \`${value}\` exists`;
    default: return value || String(predicate);
  }
}

function sourceWords(rec) {
  let who = WHO[rec.said_by] || rec.said_by;
  if (rec.said_by === 'CLAUDE.md' && rec.origin) who = `the project's own ${rec.origin}`;
  if (roleOf(rec.said_by) === 'user') who = `the ${rec.said_by}`;
  // For a line taken from CLAUDE.md the rule is the quote; saying it twice helps nobody.
  const repeatsTheLine = rec.said_by === 'CLAUDE.md' && rec.source === rec.rule;
  const quote = rec.source && !repeatsTheLine ? `: "${rec.source.replace(/[.\s]+$/, '')}"` : '';
  return `${who} on ${rec.date}${quote}`;
}

// The readable text under the front matter.
function describe(rec) {
  const lines = [`**${rec.rule}**`, ''];
  lines.push(`- Why: ${rec.why || 'no reason was given at the time'}`);
  lines.push(`- Said by: ${sourceWords(rec)}`);
  lines.push(`- Applies to: ${scopeWords(rec)}`);
  if (rec.ends_when.length) lines.push(`- Ends when: ${rec.ends_when.map(endWords).join(', or ')}`);
  if (rec.contradicts.length && rec.status === 'active') lines.push(`- Contradicts: ${rec.contradicts.map((id) => `\`${id}\``).join(', ')} (not settled which one wins)`);
  let status = rec.status;
  if (rec.status === 'pending') status = 'pending: noted from the quote above, not yet confirmed';
  if (rec.status === 'unconfirmed') status = 'unconfirmed: noted from the quote above and never confirmed, so not in force';
  if (rec.status === 'active') status = rec.enforce === 'block' ? 'active, and blocked when broken' : 'active';
  if (rec.ended_reason) status += ` (${rec.ended_reason})`;
  lines.push(`- Status: ${status}`);
  return lines;
}

// One line for CLAUDE.md and the rules files: the rule, the why in a few words, who and when.
function oneLine(rec) {
  const rule = rec.rule.replace(/\s+/g, ' ').trim();
  const why = rec.why ? ` Why: ${rec.why.replace(/\s+/g, ' ').trim().replace(/[.]+$/, '')}.` : '';
  const until = rec.ends_when.length ? ` Until ${rec.ends_when.map(endWords).join(', or ')}.` : '';
  return `- ${/[.!]$/.test(rule) ? rule : rule + '.'}${why}${until} [${rec.said_by}, ${rec.date}]`;
}

// --- Files --------------------------------------------------------------------------

const fileFor = (root, id) => path.join(memoryDir(root), id + '.md');

function readAll(root) {
  let names;
  try { names = fs.readdirSync(memoryDir(root)); } catch { return []; }
  const records = [];
  // (INDEX.md is the one-page summary written by index-file.js, not a rule.)
  for (const name of names.filter((n) => n.endsWith('.md') && n !== 'INDEX.md').sort()) {
    try {
      const rec = parse(fs.readFileSync(path.join(memoryDir(root), name), 'utf8'));
      if (rec) records.push(rec);
    } catch { /* an unreadable file is skipped, not fatal */ }
  }
  return records;
}

function read(root, id) {
  try { return parse(fs.readFileSync(fileFor(root, id), 'utf8')); } catch { return null; }
}

// The projects whose rule files this process has written or removed. Whoever started the
// process (a hook, the `precedent` command) asks once at the end and rewrites their INDEX.md.
const changed = new Set();
function changedProjects() {
  const roots = [...changed];
  changed.clear();
  return roots;
}

// An id is a file name and is quoted in commands, so it must be something the scrubber
// leaves alone wherever it stands: if it would not, a new id is made from the scrubbed
// rule instead (and without its digits, should that still not do). An id that is fine
// stays what it is, however often the record is written.
// The branch or tag a rule ends with is a name by the person's own account ("until the
// kiwi-cart-2 branch is merged"), whether it exists yet or not.
// A branch that does not exist yet is kept as words ("prose:the kiwi-cart-2 branch is
// merged"): there the name is the word that "branch" or "tag" stands next to.
function endNames(endsWhen) {
  const names = [];
  for (const item of Array.isArray(endsWhen) ? endsWhen : []) {
    const exact = /^(?:branch-merged|tag):\s*(\S+)$/.exec(String(item));
    if (exact) names.push(exact[1]);
    if (!/^prose:/.test(String(item))) continue;
    for (const m of String(item).matchAll(/([A-Za-z0-9][\w.\/-]*)\s+(?:branch|tag)\b|\b(?:branch|tag)\s+([A-Za-z0-9][\w.\/-]*)/g)) names.push((m[1] || m[2]).replace(/[.]+$/, ''));
  }
  return names;
}

function safeId(root, id, rule, names = []) {
  const secrets = knownSecrets(root, process.env);
  const remembered = rememberedIn(root);
  // An id is made of the words of its rule: those are known here, on top of what the
  // project knows. A word in an id that is neither (a passphrase) is not taken.
  const known = alsoKnowing(projectWords(root), '', names);
  const cleanRule = scrub(String(rule || 'rule'), secrets, known, remembered);
  // (A word of the id may be another form of a word of the rule: "rotation" for "rotate".)
  const ruleWords = wordsIn(cleanRule);
  const sameStart = (a, b) => { const n = Math.min(4, a.length, b.length); return a.slice(0, n) === b.slice(0, n); };
  const forms = wordsIn(String(id || '')).filter((word) => ruleWords.some((other) => sameStart(word, other)));
  const here = alsoKnowing(known, `${cleanRule} ${forms.join(' ')}`);
  if (id && !wouldBeRemoved(id, secrets, remembered, here)) return id;
  const taken = readAll(root).map((r) => r.id).filter((other) => other !== id);
  const fresh = makeId(cleanRule, taken);
  return wouldBeRemoved(fresh, secrets, remembered, alsoKnowing(here, '', [fresh])) ? makeId(fresh.replace(/\d+/g, ' '), taken) : fresh;
}

function write(root, rec) {
  const names = endNames(rec.ends_when);
  const id = safeId(root, rec.id, rec.rule, names);
  if (id !== rec.id) fs.rmSync(fileFor(root, rec.id), { force: true }); // a file named after a secret does not stay
  safeWrite(fileFor(root, id), serialize({ ...rec, id }), root, { names });
  changed.add(root);
  return read(root, id);
}

function remove(root, id) {
  fs.rmSync(fileFor(root, id), { force: true });
  changed.add(root);
}

// A short id made from the rule's own words, unique among the ids already taken.
const FILLER = new Set(['the', 'a', 'an', 'to', 'of', 'in', 'on', 'for', 'and', 'or', 'is', 'are', 'we', 'it',
  'that', 'this', 'be', 'with', 'from', 'now', 'please', 'you', 'i', 'so', 'as', 'at', 'by']);
function makeId(text, taken = []) {
  const words = String(text).toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, ' ').trim().split(' ')
    .filter((w) => w && !FILLER.has(w));
  let base = words.slice(0, 6).join('-').slice(0, 48).replace(/-+$/, '') || 'rule';
  let id = base;
  for (let n = 2; taken.includes(id); n++) id = `${base}-${n}`;
  return id;
}

module.exports = {
  KINDS, STATUSES, ENFORCE, SAID_BY, roleOf, userSaid, blank, serialize, parse, describe, oneLine, scopeWords, endWords,
  sourceWords, readAll, read, write, remove, changedProjects, makeId, safeId, endNames, fileFor,
};
