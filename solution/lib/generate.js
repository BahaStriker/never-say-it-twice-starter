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

const { START, END, claudeMdPath, ownFiles, ownItems, bulletOf } = require('./own-files');

const NOTE = '<!-- Written from .claude/memory/ by never-say-it-twice. Change a rule with the `nsit` command, not by hand. -->';

const globsOf = (rec) => rec.applies_to.filter((s) => s !== 'all' && !s.startsWith('task:'));
const isProjectWide = (rec) => rec.applies_to.includes('all');
const isPathScoped = (rec) => !isProjectWide(rec) && globsOf(rec).length > 0;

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

// Keeps the project's own files in step with the record, line by line:
//   - a line whose rule was replaced by a newer one becomes that newer rule, in place,
//     so there is one line and no contradiction;
//   - a line about code that moved is rewritten to the new path;
//   - a line whose rule ended or whose code is gone is taken out;
//   - the same instruction twice in one file is kept once.
// Returns the files it changed.
function syncOwnLines(root) {
  const changed = [];
  const clean = scrubberFor(root);
  const records = record.readAll(root);
  for (const file of ownFiles(root)) {
    const full = path.join(root, file);
    const before = readOr(full, null);
    if (before === null) continue;
    const lines = before.split('\n');
    for (const rec of records.filter((r) => r.origin === file)) {
      const at = lines.indexOf(rec.origin_line);
      if (at === -1) continue;
      if (rec.status === 'active') {
        // A rule that was reworded with the recorder: its line follows.
        if (rec.rule !== rec.source || rec.said_by !== 'CLAUDE.md') {
          const wanted = bulletOf(rec.origin_line) + clean(record.oneLine(rec)).replace(/^- /, '');
          if (wanted !== rec.origin_line) {
            lines[at] = wanted;
            Object.assign(rec, record.write(root, { ...rec, origin_line: wanted }));
          }
        }
        continue;
      }
      let replacement = null;
      const replacedBy = rec.status === 'superseded' && (rec.ended_reason.match(/^replaced by ([a-z0-9-]+)/) || [])[1];
      const by = replacedBy && records.find((r) => r.id === replacedBy);
      const moved = rec.status === 'stale' && rec.ended_reason.match(/^`([^`]+)` moved to `([^`]+)`/);
      if (by && by.status === 'active' && isProjectWide(by) && !by.origin) {
        replacement = bulletOf(rec.origin_line) + clean(record.oneLine(by)).replace(/^- /, '');
        Object.assign(by, record.write(root, { ...by, origin: file, origin_line: replacement }));
      } else if (moved && rec.origin_line.includes(moved[1])) {
        replacement = rec.origin_line.split(moved[1]).join(moved[2]);
      }
      if (replacement === null) lines.splice(at, 1); else lines[at] = replacement;
    }
    // The same instruction twice: keep the first.
    const seen = new Set();
    const doubles = new Set();
    for (const { line, text } of ownItems(lines.join('\n')).items) {
      const key = text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
      if (seen.has(key)) doubles.add(line); else seen.add(key);
    }
    for (const line of doubles) lines.splice(lines.lastIndexOf(line), 1);

    const after = lines.join('\n');
    if (after !== before) {
      safeWrite(full, after, root, { keepExistingLines: true });
      changed.push(file);
    }
  }
  return changed;
}

// Rebuilds the generated files. Returns the paths it changed, relative to the project.
function regenerate(root) {
  const changed = syncOwnLines(root);
  const clean = scrubberFor(root);
  // A rule whose line stands in one of the project's own files is not written a second time.
  const active = record.readAll(root).filter((rec) => rec.status === 'active' && !rec.origin);
  const line = (rec) => clean(record.oneLine(rec));

  // CLAUDE.md
  const mdFile = claudeMdPath(root);
  const before = readOr(mdFile, '');
  const after = withSection(before, active.filter(isProjectWide).map(line));
  if (after !== before) {
    safeWrite(mdFile, after, root, { keepExistingLines: true });
    if (!changed.includes(path.relative(root, mdFile))) changed.push(path.relative(root, mdFile));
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

module.exports = { START, END, claudeMdPath, regenerate, syncOwnLines, withSection, isProjectWide, isPathScoped, globsOf };
