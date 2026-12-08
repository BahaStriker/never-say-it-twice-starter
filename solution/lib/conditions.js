'use strict';
// Is a rule still true? Two questions, both answered from the project itself:
//   - has its end condition been met (ends_when)?
//   - does what it refers to still exist (depends_on), or did the code move?
// A rule that fails either check leaves the generated files but stays in the record,
// with the reason.

const fs = require('fs');
const path = require('path');
const record = require('./record');
const { git, today } = require('./project');
const { regenerate } = require('./generate');
const { findItem } = require('./own-files');
const { importLines } = require('./imports');

// The reason an end condition is met, or null while it is not.
function endReason(predicate, root) {
  const at = String(predicate).indexOf(':');
  const type = predicate.slice(0, at);
  const value = predicate.slice(at + 1);
  switch (type) {
    case 'date':
      return today() >= value ? `the date ${value} was reached` : null;
    case 'file-exists':
      return fs.existsSync(path.join(root, value)) ? `\`${value}\` now exists` : null;
    case 'file-missing':
      return fs.existsSync(path.join(root, value)) ? null : `\`${value}\` is gone`;
    case 'tag':
      return git(root, ['tag', '-l', value]) ? `the tag \`${value}\` exists` : null;
    case 'branch-merged':
      return branchMerged(value, root) ? `the branch \`${value}\` was merged` : null;
    default:
      // In words. Only a person can say, with one exception: "the redesign is merged",
      // said before any such branch existed, is checked against the branches there are now.
      return /\bmerged?\b/i.test(value) ? mergedInWords(value, root) : null;
  }
}

const NOT_A_BRANCH_NAME = new Set(['the', 'branch', 'merged', 'merge', 'into', 'main', 'master', 'until', 'that', 'this', 'with',
  'feature', 'release', 'been', 'gets', 'work', 'done', 'finished', 'ready', 'pull', 'request']);

// A branch whose name holds a word of the condition, and that has been merged.
function mergedInWords(text, root) {
  const wanted = text.toLowerCase().split(/[^a-z0-9._\/-]+/).filter((w) => w.length >= 4 && !NOT_A_BRANCH_NAME.has(w));
  if (!wanted.length) return null;
  const current = (git(root, ['branch', '--format=%(refname:short)']) || '').split('\n');
  // Branches already deleted after their merge are still named in merge commits and in this checkout's history.
  const past = `${git(root, ['log', '--merges', '--format=%s', '-n', '200']) || ''}\n${git(root, ['reflog', 'show', '--format=%gs', '-n', '300', 'HEAD']) || ''}`
    .split('\n').map((line) => (line.match(/^Merge branch '([^']+)'/) || line.match(/^merge ([^:\s]+):/) || [])[1]);
  const names = [...new Set([...current, ...past].filter(Boolean))];
  const hit = names.find((name) => wanted.some((w) => name.toLowerCase().includes(w)) && branchMerged(name, root));
  return hit ? `the branch \`${hit}\` was merged, which is what "${text}" was waiting for` : null;
}

// Was the branch merged into the current one? Three ways a merge shows:
//   - its tip is part of the current branch (a merge commit, or a fast-forward);
//   - it was squashed: every file it changed has, here, the content it has at its tip;
//   - its commits were taken over one by one: each has a commit with the same patch here.
// A branch that was deleted afterwards is recognised by what named it: a merge commit, this
// checkout's own history of merges, or a commit that says it squashed or merged it.
// Without git, or with a name that is not a branch name, the answer is no.
function branchMerged(name, root) {
  if (!/^[\w.\/-]+$/.test(name)) return false;
  const current = git(root, ['rev-parse', '--abbrev-ref', 'HEAD']);
  if (current === null || current === name) return false;
  const ref = `refs/heads/${name}`;
  const exists = git(root, ['rev-parse', '--verify', '--quiet', ref]);
  if (exists) {
    if (git(root, ['merge-base', '--is-ancestor', ref, 'HEAD']) !== null) {
      // Its tip is part of the current branch, and it had work of its own. A branch that
      // was only just created is also "part of" the current branch, but nothing was merged.
      const history = git(root, ['reflog', 'show', '--format=%gs', ref]);
      return history === null || history.split('\n').filter(Boolean).length > 1;
    }
    return squashed(ref, root) || takenOver(ref, root);
  }
  // Deleted after the merge: the merge commit still names it, and so does this checkout's
  // own history of what was merged here (which also covers a fast-forward).
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const merges = [git(root, ['log', '--merges', '--format=%s', '-n', '200']) || '',
    (git(root, ['reflog', 'show', '--format=%gs', '-n', '300', 'HEAD']) || '').split('\n').filter((l) => l.startsWith('merge ')).join('\n')].join('\n');
  if (merges.split('\n').some((subject) => new RegExp(`(^|[\\s'"/])${escaped}($|[\\s'":])`).test(subject))) return true;
  // A squash merge leaves an ordinary commit. It counts when its subject names the branch
  // ("checkout-redesign" or "Checkout redesign") and says it was squashed or merged, or
  // carries a pull request number the way hosted squash merges do.
  const words = name.toLowerCase().split(/[-_\/.]+/).filter(Boolean).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[-_\\/. ]+');
  const namesIt = new RegExp(`(^|[^a-z0-9])${words}($|[^a-z0-9])`, 'i');
  return (git(root, ['log', '--no-merges', '--format=%s', '-n', '300']) || '').split('\n')
    .some((subject) => namesIt.test(subject) && /\b(squash(ed)?|merged?)\b|\(#\d+\)\s*$/i.test(subject));
}

// Squashed: the branch has commits of its own, and every file they changed has the same
// content on the current branch as at the branch tip.
function squashed(ref, root) {
  const base = git(root, ['merge-base', 'HEAD', ref]);
  if (!base) return false;
  const files = (git(root, ['diff', '--name-only', '-z', base, ref]) || '').split('\0').filter(Boolean);
  if (!files.length || files.length > 400) return false;
  // `git diff --quiet` fails when there is a difference, which the guard turns into null.
  return git(root, ['diff', '--quiet', ref, 'HEAD', '--', ...files]) !== null;
}

// Taken over commit by commit (cherry-picked, or rebased and merged): `git cherry` marks a
// commit of the branch with "-" when a commit with the same patch is on the current branch.
function takenOver(ref, root) {
  const marks = (git(root, ['cherry', 'HEAD', ref]) || '').split('\n').filter(Boolean);
  return marks.length > 0 && marks.every((line) => line.startsWith('-'));
}

// Where a missing path went, if git recorded a rename. Looks at the last 300 commits only.
function movedTo(dep, root) {
  const log = git(root, ['log', '--diff-filter=R', '-M', '--name-status', '--format=', '-n', '300']);
  if (log === null) return null; // no git here
  for (const line of log.split('\n')) {
    const [status, from, to] = line.split('\t');
    if (!status || !status.startsWith('R') || !from || !to) continue;
    if (from === dep) return to;
    if (from.startsWith(dep + '/')) {
      // A folder moved: take the new folder from the first file that moved out of it.
      const rest = from.slice(dep.length);
      if (to.endsWith(rest)) return to.slice(0, to.length - rest.length);
      return path.posix.dirname(to);
    }
  }
  return movedWithoutCommit(dep, root);
}

// A move that is not committed yet leaves no rename in git's history. The new place is
// then looked for among the files that are new or changed in the working tree:
//   - a staged rename (`git mv`) says it outright;
//   - a file with the same content as the old file's last committed version;
//   - failing that, the only new or changed file with the same name.
// For a folder, the first of its files that can be found this way gives the new folder.
// A file of that name that was always there is not a new place.
function movedWithoutCommit(dep, root) {
  const status = git(root, ['status', '--porcelain', '-z', '--untracked-files=all'], { raw: true });
  if (status === null) return null;
  // Paths in the status are counted from the top of the repository.
  const prefix = git(root, ['rev-parse', '--show-prefix']) || '';
  const here = (file) => (file.startsWith(prefix) ? file.slice(prefix.length) : null);
  const fresh = [];
  const entries = status.split('\0');
  for (let i = 0; i < entries.length; i++) {
    if (entries[i].length < 4) continue;
    const code = entries[i].slice(0, 2);
    const file = here(entries[i].slice(3));
    if (code[0] === 'R' || code[0] === 'C') {
      const from = here(entries[++i] || '');
      if (file && from === dep) return file;
      if (file && from && from.startsWith(`${dep}/`) && file.endsWith(from.slice(dep.length))) return file.slice(0, file.length - (from.length - dep.length));
    }
    if (file && !code.includes('D') && !file.startsWith('.claude/')) fresh.push(file);
  }
  if (!fresh.length) return null;

  const whereFileWent = (old) => {
    const before = git(root, ['show', `HEAD:./${old}`], { raw: true });
    if (before !== null) {
      const same = fresh.slice(0, 2000).find((file) => {
        try { return fs.statSync(path.join(root, file)).size === Buffer.byteLength(before) && fs.readFileSync(path.join(root, file), 'utf8') === before; } catch { return false; }
      });
      if (same) return same;
    }
    const named = fresh.filter((file) => path.posix.basename(file) === path.posix.basename(old) && file !== old);
    return named.length === 1 ? named[0] : null;
  };

  // A folder: where one of its files went tells where the folder went.
  const inside = (git(root, ['ls-tree', '-r', '--name-only', 'HEAD', '--', `${dep}/`]) || '').split('\n').filter(Boolean);
  if (!inside.length) return whereFileWent(dep);
  for (const old of inside.slice(0, 5)) {
    const now = whereFileWent(old);
    const rest = old.slice(dep.length);
    if (now && now.endsWith(rest) && now.length > rest.length) return now.slice(0, now.length - rest.length);
  }
  return null;
}

// The reason a rule is stale, or null. Only paths are checked; commands and symbols are kept as notes.
function staleReason(rec, root) {
  for (const dep of rec.depends_on || []) {
    const symbol = dep.match(/^symbol:([^@]+)@(.+)$/);
    const file = symbol ? symbol[2] : dep;
    if (!symbol && (!/[\/.]/.test(file) || /\s/.test(file))) continue; // a command, not a path
    if (/[*?{]/.test(file)) continue;
    const full = path.join(root, file);
    if (!fs.existsSync(full)) {
      const moved = movedTo(file.replace(/\/+$/, ''), root);
      return moved ? `\`${file}\` moved to \`${moved}\`` : `\`${file}\` no longer exists`;
    }
    if (symbol) {
      try {
        if (!fs.readFileSync(full, 'utf8').includes(symbol[1])) return `\`${symbol[1]}\` is no longer in \`${file}\``;
      } catch { /* unreadable: say nothing */ }
    }
  }
  return null;
}

function lineStillStands(rec, root) {
  try { return findItem(fs.readFileSync(path.join(root, rec.origin), 'utf8').split('\n'), rec.origin_line) !== -1; } catch { return false; }
}

// Checks one rule. Returns the updated record when it ended, went stale, or came back
// (its code is there again, after a branch switch for instance); else null.
function check(rec, root) {
  // Its code is there again. (A line of the project's own that was rewritten to a new path
  // after a committed move is tracked by a record of its own; the old one stays as it is.
  // A line that still stands as it was, after a move that was undone, counts again.)
  if (rec.status === 'stale' && !staleReason(rec, root) && (!(rec.origin && / moved to /.test(rec.ended_reason)) || lineStillStands(rec, root))) {
    return record.write(root, { ...rec, status: 'active', ended_reason: '' });
  }
  if (rec.status !== 'active') return null;
  for (const predicate of rec.ends_when || []) {
    const reason = endReason(predicate, root);
    if (reason) return record.write(root, { ...rec, status: 'ended', ended_reason: `${reason} (noticed ${today()})` });
  }
  const stale = staleReason(rec, root);
  if (stale) return record.write(root, { ...rec, status: 'stale', ended_reason: `${stale} (noticed ${today()})` });
  return null;
}

// Checks every active rule and rebuilds the generated files when something changed.
// Returns the records that ended or went stale.
function review(root) {
  const changed = record.readAll(root).map((rec) => check(rec, root)).filter(Boolean);
  if (changed.length) {
    regenerate(root);
    importLines(root); // a line rewritten in place is a line to keep track of
  }
  return changed;
}

// One line telling Claude that a rule no longer holds, whatever older text still says.
function overrideLine(rec) {
  if (rec.status === 'active') return `- The rule "${rec.rule}" is in force AGAIN: the code it refers to is back. (id: ${rec.id})`;
  if (rec.status === 'superseded') {
    return `- The line "${rec.rule}"${rec.origin ? ` in ${rec.origin}` : ''} is OUTDATED: ${rec.ended_reason}. Ignore it, even where it still shows. (id: ${rec.id})`;
  }
  const what = rec.status === 'stale' ? 'is STALE' : 'has ENDED';
  const hint = rec.status === 'stale'
    ? ` It is no longer enforced. If it should follow the code, record it again for the new place with \`precedent record --supersedes ${rec.id} ...\`.`
    : ' Ignore it, even if CLAUDE.md or an earlier message still shows it.';
  const inPlace = rec.origin ? (/ moved to /.test(rec.ended_reason)
    ? ` Its line in ${rec.origin} was updated to the new path.`
    : ` Its line in ${rec.origin} still stands; do not rely on it.`) : '';
  return `- The rule "${rec.rule}" ${what}: ${rec.ended_reason}.${rec.origin ? inPlace : hint} (id: ${rec.id})`;
}

module.exports = { endReason, branchMerged, movedTo, staleReason, check, review, overrideLine };
