'use strict';
// Writes the record out to the files Claude Code reads by itself:
//   - rules for the whole project: a managed section in CLAUDE.md;
//   - rules for certain folders: .claude/rules/nsit-<folder>.md with `paths:`.
// Both are always rebuilt from the record. Only active rules are written; ended, stale,
// superseded and pending ones stay in the record only. Rules for a task are in neither
// file: the hooks bring those up when the task comes up.

const fs = require('fs');
const path = require('path');
const record = require('./record');
const { safeWrite } = require('./safe-write');
const { scrubberFor } = require('./scrub');

const START = '<!-- never-say-it-twice:start -->';
const END = '<!-- never-say-it-twice:end -->';
const NOTE = '<!-- Written from .claude/memory/ by never-say-it-twice. Change a rule with the `nsit` command, not by hand. -->';

const globsOf = (rec) => rec.applies_to.filter((s) => s !== 'all' && !s.startsWith('task:'));
const isProjectWide = (rec) => rec.applies_to.includes('all');
const isPathScoped = (rec) => !isProjectWide(rec) && globsOf(rec).length > 0;

function claudeMdPath(root) {
  const top = path.join(root, 'CLAUDE.md');
  const inner = path.join(root, '.claude', 'CLAUDE.md');
  return !fs.existsSync(top) && fs.existsSync(inner) ? inner : top;
}

const readOr = (file, fallback) => { try { return fs.readFileSync(file, 'utf8'); } catch { return fallback; } };

// The text of CLAUDE.md with the managed section replaced, added or taken out.
function withSection(text, lines) {
  const section = lines.length ? [START, '## Project memory', NOTE, ...lines, END].join('\n') : '';
  const from = text.indexOf(START);
  const to = text.indexOf(END);
  if (from !== -1 && to > from) {
    const before = text.slice(0, from);
    const after = text.slice(to + END.length);
    if (section) return before + section + after;
    // Taken out: close the gap, so the file is as it was before the section was added.
    const head = before.trim() ? before.replace(/\n+$/, '\n') : '';
    const tail = after.replace(/^\n+/, '');
    return head && tail ? `${head}\n${tail}` : head + tail;
  }
  if (!section) return text;
  if (!text.trim()) return section + '\n';
  return text.replace(/\n*$/, '\n\n') + section + '\n';
}

function rulesFileName(globs, taken) {
  const base = 'nsit-' + (globs.map((g) => g.replace(/\/?\*+.*$/, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '')).filter(Boolean).join('-').slice(0, 60) || 'scoped');
  let name = base;
  for (let n = 2; taken.has(name + '.md'); n++) name = `${base}-${n}`;
  return name + '.md';
}

// Rebuilds the generated files. Returns the paths it changed, relative to the project.
function regenerate(root) {
  const changed = [];
  const clean = scrubberFor(root);
  const active = record.readAll(root).filter((rec) => rec.status === 'active');
  const line = (rec) => clean(record.oneLine(rec));

  // CLAUDE.md
  const mdFile = claudeMdPath(root);
  const before = readOr(mdFile, '');
  const after = withSection(before, active.filter(isProjectWide).map(line));
  if (after !== before) {
    safeWrite(mdFile, after, root, { keepExistingLines: true });
    changed.push(path.relative(root, mdFile));
  }

  // .claude/rules/nsit-*.md, one file per set of globs
  const rulesDir = path.join(root, '.claude', 'rules');
  const groups = new Map();
  for (const rec of active.filter(isPathScoped)) {
    const key = globsOf(rec).slice().sort().join('\n');
    groups.set(key, [...(groups.get(key) || []), rec]);
  }
  const wanted = new Map();
  for (const [key, recs] of [...groups.entries()].sort()) {
    const globs = key.split('\n');
    const text = ['---', 'paths:', ...globs.map((g) => `  - ${JSON.stringify(g)}`), '---', NOTE, '',
      `# Rules for ${globs.join(', ')}`, '', ...recs.map(line), ''].join('\n');
    wanted.set(rulesFileName(globs, wanted), text);
  }
  let existing = [];
  try { existing = fs.readdirSync(rulesDir).filter((n) => /^nsit-.*\.md$/.test(n)); } catch { /* no rules folder */ }
  for (const name of existing) {
    if (wanted.has(name)) continue;
    fs.rmSync(path.join(rulesDir, name), { force: true });
    changed.push(`.claude/rules/${name}`);
  }
  for (const [name, text] of wanted) {
    const file = path.join(rulesDir, name);
    if (readOr(file, null) === text) continue;
    safeWrite(file, text, root);
    changed.push(`.claude/rules/${name}`);
  }
  return changed;
}

module.exports = { START, END, regenerate, withSection, isProjectWide, isPathScoped, globsOf };
