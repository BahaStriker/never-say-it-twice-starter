'use strict';
// Reads a prompt the way a careful note-taker would: is there a lasting instruction in it,
// and if so, where does it apply, until when, and why? Plain pattern matching, no model.
// The guesses only have to be good enough to stand on their own; Claude can refine them
// with the recorder.

const fs = require('fs');
const path = require('path');
const { git, now, isoDate, isTracked } = require('./project');

// Wording that marks a decision or an instruction meant to last.
const DECISION = /\b(don't|do not|dont|never|always|from now on|we agreed|we decided|stop|leave\b.*\balone|use\b.*\b(?:not|instead of|rather than)\b|until|no longer|must not)\b/i;
// A sentence is only taken as a ban when it plainly is one. A ban is enforced by stopping
// tool calls, so "don't forget to update docs/api.md" must not be read as "don't update".
//   - a ban on changing something: "never edit src/billing", "leave X alone", "X is off limits"
//   - a ban on running something: "never run `git push --force`"
const NOT = "(?:never|do not|don't|dont|must not|should not|shouldn't|stop)";
const BAN_ON_CHANGING = new RegExp(`^(?:please\\s+)?${NOT}\\s+(?:ever\\s+)?(?:hand-)?(?:edit|touch|modify|change|alter|update|delete|remove|rename|move|rewrite|refactor|write to|editing|touching|modifying|changing)\\b|\\bleave\\b.*\\balone\\b|\\b(?:is|are|stays?) off[- ]limits\\b|^hands off\\b|^stay out of\\b`, 'i');
const BAN_ON_RUNNING = new RegExp(`^(?:please\\s+)?${NOT}\\s+(?:ever\\s+)?(?:run|use|execute|call|running|using)\\b`, 'i');
const CONVENTION = /\b(always|from now on|use\b.*\b(?:not|instead of|rather than)\b)\b/i;

// A task named in words, and the commands that belong to it.
const TASKS = {
  tests: { words: /\b(tests?|testing)\b/i, command: '\\b(test|jest|vitest|pytest)\\b' },
  migrations: { words: /\bmigrat(e|es|ed|ion|ions|ing)\b/i, command: 'migrat' },
  commits: { words: /\bcommit(s|ting|ted)?\b/i, command: '\\bgit\\s+commit\\b' },
  pushes: { words: /\bpush(es|ing|ed)?\b/i, command: '\\bgit\\s+push\\b' },
  deploys: { words: /\bdeploy(s|ing|ed|ment|ments)?\b/i, command: '\\bdeploy' },
};

const SKIP_DIRS = new Set(['node_modules', '.git', 'vendor', 'dist', 'build', '.next', 'target', '.claude']);
// Folder names that are also everyday words; only counted when written as a path.
const TOO_COMMON = new Set(['src', 'app', 'lib', 'test', 'tests', 'docs', 'bin']);

// Text the person pasted is not something they said in passing.
function ownWords(prompt) {
  return String(prompt || '').replace(/<pasted_content[^>]*>[\s\S]*?<\/pasted_content[^>]*>/g, ' ');
}

function sentences(text) {
  return text.split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter(Boolean);
}

// The sentences of a prompt that state a lasting instruction. Empty for questions.
function decisionSentences(prompt) {
  const text = ownWords(prompt).trim();
  if (!text || text.endsWith('?')) return [];
  return sentences(text).filter((s) => !s.endsWith('?') && s.length >= 12 && DECISION.test(s));
}

// Folder names in the project, down to three levels: name -> the paths that have it.
const indexByRoot = new Map(); // walked once per process
function folderIndex(root) {
  if (indexByRoot.has(root)) return indexByRoot.get(root);
  const index = new Map();
  indexByRoot.set(root, index);
  let count = 0;
  const walk = (dir, depth) => {
    let entries;
    try { entries = fs.readdirSync(path.join(root, dir), { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (!e.isDirectory() || SKIP_DIRS.has(e.name) || count >= 2000) continue;
      const rel = dir ? `${dir}/${e.name}` : e.name;
      count++;
      const key = e.name.toLowerCase();
      index.set(key, [...(index.get(key) || []), rel]);
      if (depth < 3) walk(rel, depth + 1);
    }
  };
  walk('', 1);
  return index;
}

// Files and folders of the project that the text names. Folders come back as "<dir>/**".
function pathsIn(text, root) {
  const found = [];
  const add = (glob) => { if (!found.includes(glob)) found.push(glob); };
  const index = folderIndex(root);
  for (const raw of String(text).split(/\s+/)) {
    const token = raw.replace(/^[`'"(\[]+|[`'")\].,;:!?]+$/g, '').replace(/\/\*\*$/, '').replace(/\/+$/, '');
    if (!token || token.includes('..') || path.isAbsolute(token)) continue;
    if (token.includes('/') || /\.[a-z0-9]{1,5}$/i.test(token)) {
      let stat;
      try { stat = fs.statSync(path.join(root, token)); } catch { continue; }
      add(stat.isDirectory() ? `${token}/**` : token);
    } else if (token.length >= 3 && !TOO_COMMON.has(token.toLowerCase())) {
      const hits = index.get(token.toLowerCase());
      if (hits && hits.length === 1) add(`${hits[0]}/**`);
    }
  }
  return found;
}

const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

// "until ..." as a condition code can check, or as prose when it cannot.
function guessEnd(text, root) {
  const m = text.match(/\buntil\s+(.+?)(?=\s+(?:because|since|so that)\b|[.;!]|$)/i);
  if (!m) return [];
  const what = m[1].trim();
  let x;
  if ((x = what.match(/\b(\d{4}-\d{2}-\d{2})\b/))) return [`date:${x[1]}`];
  if ((x = what.match(new RegExp(`\\b(${DAYS.join('|')})\\b`, 'i')))) {
    const date = now();
    const ahead = (DAYS.indexOf(x[1].toLowerCase()) - date.getDay() + 7) % 7 || 7;
    date.setDate(date.getDate() + ahead);
    return [`date:${isoDate(date)}`];
  }
  if (/\btomorrow\b/i.test(what)) {
    const date = now();
    date.setDate(date.getDate() + 1);
    return [`date:${isoDate(date)}`];
  }
  if (/\bmerged?\b/i.test(what)) {
    const branches = (git(root, ['branch', '--format=%(refname:short)']) || '').split('\n').filter(Boolean);
    const words = what.toLowerCase().split(/[^a-z0-9._\/-]+/).filter((w) => w.length >= 3);
    const exact = branches.find((b) => words.includes(b.toLowerCase()));
    const partial = branches.filter((b) => words.some((w) => !['the', 'branch', 'merged', 'merge', 'into', 'main', 'master'].includes(w) && b.toLowerCase().includes(w)));
    if (exact) return [`branch-merged:${exact}`];
    if (partial.length === 1) return [`branch-merged:${partial[0]}`];
  }
  if ((x = what.match(/\b(v?\d+\.\d+(?:\.\d+)?)\b.*\b(tagged|released|is out|ships?)\b/i))) return [`tag:${x[1]}`];
  return [`prose:${what}`];
}

function guessWhy(text) {
  const m = text.match(/\b(because|since|so that|otherwise|due to)\b\s*(.+?)[.;!]*$/i);
  if (!m) return '';
  return /^(because|since|due to)$/i.test(m[1]) ? m[2].trim() : `${m[1]} ${m[2]}`.trim();
}

// The commands a line names in backticks, such as `npm test`.
function commandsIn(text) {
  return [...String(text).matchAll(/`([^`]+)`/g)].map((m) => m[1].trim())
    .filter((c) => /^[a-z][\w.-]*(\s+\S+)+$/.test(c) && !c.includes('/'));
}

const exactCommandRegex = (command) => `(^|[;&|]\\s*)${command.trim().split(/\s+/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+')}(\\s|$)`;

// Everything the hook can work out from one sentence, as the start of a record.
function guessFields(sentence, root) {
  const rule = sentence.replace(/^((oh|ok|okay|also|and|btw|by the way|please|note|fyi|remember|one more thing)[,:]?\s+)+/i, '').trim();
  const fields = {
    rule: rule.charAt(0).toUpperCase() + rule.slice(1),
    why: guessWhy(rule),
    kind: 'decision',
    applies_to: ['all'],
    trigger: {},
    ends_when: guessEnd(rule, root),
    depends_on: [],
  };
  const paths = pathsIn(rule, root);
  const commands = commandsIn(rule);
  const task = Object.keys(TASKS).find((name) => TASKS[name].words.test(rule));
  const swap = rule.match(/\buse\s+[`'"]?([\w.@-]+)[`'"]?,?\s+(?:not|instead of|rather than)\s+[`'"]?([a-z][\w.@-]*)/i);
  if (CONVENTION.test(rule)) fields.kind = 'convention';
  if (paths.length) {
    // About a folder or file. Editing there is against the rule only if the sentence bans
    // changing it; otherwise it is the moment to bring the rule up.
    if (BAN_ON_CHANGING.test(rule)) fields.kind = 'prohibition';
    fields.applies_to = paths;
    fields.depends_on = paths.map((p) => p.replace(/\/\*\*$/, '')).filter((p) => isTracked(root, p));
    fields.trigger = { tools: ['Edit', 'Write', 'Bash'], path_glob: paths.join(',') };
  } else if (swap) {
    // "use pnpm, not npm": the thing to catch is a command that starts with npm.
    fields.trigger = { tools: ['Bash'], command_regex: `(^|[;&|]\\s*)${swap[2].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b` };
  } else if (BAN_ON_RUNNING.test(rule) && commands.length) {
    // "never run `git push --force`": exactly that command, not everything like it.
    fields.kind = 'prohibition';
    fields.trigger = { tools: ['Bash'], command_regex: exactCommandRegex(commands[0]) };
  } else if (task) {
    fields.applies_to = [`task:${task}`];
    fields.trigger = { tools: ['Bash'], command_regex: TASKS[task].command };
  }
  return fields;
}

module.exports = { DECISION, TASKS, ownWords, decisionSentences, pathsIn, commandsIn, exactCommandRegex, guessEnd, guessWhy, guessFields };
