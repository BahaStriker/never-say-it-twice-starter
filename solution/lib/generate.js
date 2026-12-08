'use strict';
// Writes the record out to the files Claude Code reads by itself:
//   - rules for the whole project: a managed section in CLAUDE.md;
//   - rules for certain folders: .claude/rules/precedent-<folder>.md with `paths:`.
// Both are always rebuilt from the record. Only active rules are written; ended, stale,
// superseded and pending ones stay in the record only. Rules for a task are in neither
// file: the hooks bring those up when the task comes up.

const fs = require('fs');
const path = require('path');
const record = require('./record');
const { safeWrite } = require('./safe-write');
const { scrubberFor } = require('./scrub');
const supersede = require('./supersede');
const priority = require('./priority');
const { git } = require('./project');

const { START, END, claudeMdPath, agentsMdOnly, launchFiles, ownFiles, ownItems, findItem, bulletOf } = require('./own-files');

const NOTE = '<!-- Written from .claude/memory/ by precedent. Change a rule with the `precedent` command, not by hand. -->';

const globsOf = (rec) => rec.applies_to.filter((s) => s !== 'all' && !s.startsWith('task:'));
const isProjectWide = (rec) => rec.applies_to.includes('all');
const isPathScoped = (rec) => !isProjectWide(rec) && globsOf(rec).length > 0;

// Is this path as it is in the last commit? (Nothing staged, changed or untracked there.)
const isCommitted = (root, rel) => git(root, ['status', '--porcelain', '--', rel]) === '';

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

// The folder a rule is for: `src/billing/**` and `src/billing/invoice.js` are both rules
// for src/billing. A pattern with no folder of its own (`**/*.sql`) stands for itself.
function folderOf(rec, root) {
  const first = globsOf(rec)[0];
  const upToWildcard = first.replace(/\/?[^/]*\*.*$/, '');
  if (!upToWildcard) return first;
  if (upToWildcard !== first) return upToWildcard;
  let isFolder = false;
  try { isFolder = fs.statSync(path.join(root, first)).isDirectory(); } catch { isFolder = !/\.[A-Za-z0-9]+$/.test(first); }
  return isFolder || !first.includes('/') ? first : path.posix.dirname(first);
}

function rulesFileName(folder, taken) {
  const base = 'precedent-' + (folder.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'scoped');
  let name = base;
  for (let n = 2; taken.has(name + '.md'); n++) name = `${base}-${n}`;
  return name + '.md';
}

// What the generated section ends with when not every rule is shown.
const moreLine = (n) => `${n} more rule${n === 1 ? ' is' : 's are'} kept in \`.claude/memory/\` and still enforced. \`precedent list\` shows them all.`;

// Keeps the project's own files in step with the record, line by line:
//   - a line whose rule was replaced by a newer one becomes that newer rule, in place,
//     so there is one line and no contradiction;
//   - a line about code that git says was renamed is rewritten to the new path;
//   - a line about code that is simply missing stays (it may be back after a branch
//     switch); the session is told it is stale;
//   - the same instruction twice under one heading is kept once.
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
    // In the order the lines stand in the file, so the first outdated line is the one a
    // newer rule takes the place of.
    const inFile = records.filter((r) => r.origin === file && findItem(lines, r.origin_line) !== -1)
      .sort((a, b) => findItem(lines, a.origin_line) - findItem(lines, b.origin_line));
    // Puts new text (or nothing) where an item stands, however many lines it has.
    const put = (at, block, text) => lines.splice(at, block.split('\n').length, ...(text === null ? [] : text.split('\n')));
    for (const rec of inFile) {
      const at = findItem(lines, rec.origin_line);
      if (at === -1) continue;
      if (rec.status === 'active') {
        // A rule that was reworded with the recorder: its line follows.
        if (rec.rule !== rec.source || rec.said_by !== 'CLAUDE.md') {
          const wanted = bulletOf(rec.origin_line) + clean(record.oneLine(rec)).replace(/^- /, '');
          if (wanted !== rec.origin_line) {
            put(at, rec.origin_line, wanted);
            Object.assign(rec, record.write(root, { ...rec, origin_line: wanted }));
          }
        }
        continue;
      }
      // A line is only ever taken out when a rule recorded on purpose replaces it. Whatever
      // the plugin worked out by itself rewrites the line or leaves it standing.
      let replacement = rec.origin_line;
      const replacedBy = rec.status === 'superseded' && (rec.ended_reason.match(/^replaced by ([a-z0-9-]+)/) || [])[1];
      const by = replacedBy && records.find((r) => r.id === replacedBy);
      const moved = rec.status === 'stale' && rec.ended_reason.match(/^`([^`]+)` moved to `([^`]+)`/);
      if (by && by.status === 'active' && (isProjectWide(by) || by.kind === 'lesson') && !by.origin && !supersede.startsItAnotherWay(supersede.swapOf(by))) {
        // The newer rule takes the old line's place: a rule for the whole project, or a
        // lesson about the task the line was about. (Not when it only changes how a command
        // is started: the line may say more than that, so it is corrected where it stands.)
        replacement = bulletOf(rec.origin_line) + clean(record.oneLine(by)).replace(/^- /, '');
        Object.assign(by, record.write(root, { ...by, origin: file, origin_line: replacement }));
      } else if (by && by.status === 'active' && supersede.swapOf(by)) {
        // A second line that names the outdated way: the newer rule already has its place,
        // so this one is corrected where it stands.
        replacement = supersede.rewritten(rec.origin_line, by);
      } else if (by && by.status === 'active' && by.supersedes === rec.id) {
        replacement = null; // replaced on purpose by a rule that lives elsewhere
      } else if (moved && rec.origin_line.includes(moved[1]) && fs.existsSync(path.join(root, moved[2])) && isCommitted(root, moved[2])) {
        // (Only for a move that is committed. One that is not may be undone in a moment,
        // and the line would then name a path that does not exist.)
        replacement = rec.origin_line.split(moved[1]).join(moved[2]);
      }
      if (replacement !== rec.origin_line) put(at, rec.origin_line, replacement);
    }
    // The same instruction twice under one heading: keep the first. (Under two different
    // headings it may be there on purpose.)
    const heading = (at) => { for (let i = at; i >= 0; i--) if (/^#{1,6}\s/.test(lines[i])) return i; return -1; };
    const seen = new Set();
    const doubles = [];
    for (const item of ownItems(lines.join('\n')).items) {
      const key = `${heading(item.at)}\n${item.text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()}`;
      if (seen.has(key)) doubles.push(item); else seen.add(key);
    }
    for (const item of doubles.reverse()) lines.splice(item.at, item.count);

    const after = lines.join('\n');
    if (after !== before) {
      safeWrite(full, after, root, { keepExistingLines: true });
      changed.push(file);
    }
  }
  return changed;
}

// A lesson from a failed command says "use this command". When the project's own files
// already tell the reader to use exactly that command, writing the lesson out would say it
// twice. The lesson stays in the record and in force (the session is told, and the failing
// command is stopped); it is only not written into the files a second time.
function alreadyWritten(rec, root) {
  if (rec.kind !== 'lesson' || rec.said_by !== 'observed-failure') return false;
  const command = (rec.rule.match(/`([^`]+)`/) || [])[1];
  if (!command) return false;
  return ownFiles(root).some((file) => {
    let generated = false;
    return readOr(path.join(root, file), '').split('\n').some((line) => {
      if (line.includes(START)) generated = true;
      if (line.includes(END)) { generated = false; return false; }
      return !generated && supersede.tellsToUse(line, command);
    });
  });
}

// Rebuilds the generated files. Returns the paths it changed, relative to the project.
function regenerate(root) {
  const changed = syncOwnLines(root);
  const clean = scrubberFor(root);
  // A rule whose line stands in one of the project's own files is not written a second time.
  const active = record.readAll(root).filter((rec) => rec.status === 'active' && !rec.origin && !alreadyWritten(rec, root));
  const line = (rec) => clean(record.oneLine(rec));

  // CLAUDE.md
  const mdFile = claudeMdPath(root);
  const before = readOr(mdFile, '');
  // Only the rules that matter most are written out; the hooks enforce the others too.
  const wide = priority.split(active.filter(isProjectWide), root);
  let after = withSection(before, [...wide.shown.map(line), ...(wide.more.length ? [moreLine(wide.more.length)] : [])]);
  // Creating a CLAUDE.md next to an AGENTS.md would make Claude Code stop reading the
  // AGENTS.md, unless the new file imports it.
  if (!before && after && agentsMdOnly(root)) after = `@AGENTS.md\n\n${after}`;
  if (after !== before) {
    safeWrite(mdFile, after, root, { keepExistingLines: true });
    if (!changed.includes(path.relative(root, mdFile))) changed.push(path.relative(root, mdFile));
  }

  // .claude/rules/precedent-*.md, one file per folder. Claude Code loads it when a file under
  // one of its paths is read. A rule for less than the whole folder says so on its line.
  const rulesDir = path.join(root, '.claude', 'rules');
  const groups = new Map();
  for (const rec of active.filter(isPathScoped).sort(priority.mostImportantFirst(root))) {
    const folder = folderOf(rec, root);
    groups.set(folder, [...(groups.get(folder) || []), rec]);
  }
  const wanted = new Map();
  for (const [folder, recs] of [...groups.entries()].sort()) {
    const globs = [...new Set(recs.flatMap(globsOf))].sort();
    const whole = (rec) => globsOf(rec).some((g) => g.replace(/\/\*\*?$/, '') === folder || g === folder);
    const scoped = (rec) => (whole(rec) || globs.length === 1 ? line(rec) : line(rec).replace(/^- /, `- Only ${globsOf(rec).map((g) => `\`${g}\``).join(', ')}: `));
    const text = ['---', 'paths:', ...globs.map((g) => `  - ${JSON.stringify(g)}`), '---', NOTE, '',
      `# Rules for ${folder}`, '', ...recs.map(scoped), ''].join('\n');
    wanted.set(rulesFileName(folder, wanted), text);
  }
  let existing = [];
  try { existing = fs.readdirSync(rulesDir).filter((n) => /^precedent-.*\.md$/.test(n)); } catch { /* no rules folder */ }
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

module.exports = { START, END, claudeMdPath, launchFiles, regenerate, syncOwnLines, withSection, isProjectWide, isPathScoped, globsOf };
