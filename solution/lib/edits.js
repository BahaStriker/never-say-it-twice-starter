'use strict';
// Lines Claude wrote, and whether they still stand. A change that someone takes out again
// usually has a reason, and a reason that holds from now on is a rule nobody has said yet.
//
//   - After every Edit or Write, the lines it added are noted: as short hashes, never as
//     text, in this checkout's .usage.json (not shared through git).
//   - When a turn ends, the notes are brought in line with the files as they stand, so
//     that what Claude itself undid, reformatted or checked out again does not count.
//   - When a later session starts, a file in which half or more of those lines are gone
//     is reported once: how many lines, and (from git) in whose commit, or that the change
//     is not committed. On another branch than the one the lines were written on, nothing
//     is said and nothing is forgotten. A renamed file is followed.

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const usage = require('./usage');
const conditions = require('./conditions');
const { git, gitUserName, relative, stamp } = require('./project');
const { ownFiles } = require('./own-files');

const MAX_FILES = 200;
const MAX_LINES = 60;

const hash = (text, length) => crypto.createHash('sha1').update(text).digest('hex').slice(0, length);
const normal = (line) => line.trim().replace(/\s+/g, ' ');
// A line that says something: not a lone bracket, not `return;`.
const telling = (line) => normal(line).length >= 12 && /[A-Za-z0-9]{3}/.test(line);
const keysIn = (text) => new Set(String(text || '').split('\n').filter(telling).map((line) => hash(normal(line), 12)));
// The session id itself is long enough to look like a secret to the scrubber.
const sessionKey = (id) => hash(String(id), 8);
const branchOf = (root) => git(root, ['rev-parse', '--abbrev-ref', 'HEAD']) || '';
const read = (root, rel) => { try { return fs.readFileSync(path.join(root, rel), 'utf8'); } catch { return null; } };

// PostToolUse for Edit, Write, MultiEdit and NotebookEdit: note the lines that are new.
function note(input, root) {
  const t = input.tool_input || {};
  const rel = relative(root, t.file_path || t.notebook_path || '');
  // Not the files this plugin rewrites itself, and nothing under .claude/.
  if (!rel || rel.startsWith('.claude/') || ownFiles(root).includes(rel)) return;
  const added = new Set();
  if (input.tool_name === 'Write') {
    // What was in the file before is only known from git: the committed version.
    const before = keysIn(git(root, ['show', `HEAD:./${rel}`]) || '');
    for (const key of keysIn(t.content)) if (!before.has(key)) added.add(key);
  } else {
    for (const edit of Array.isArray(t.edits) ? t.edits : [t]) {
      const before = keysIn(edit.old_string);
      for (const key of keysIn(edit.new_string || edit.new_source)) if (!before.has(key)) added.add(key);
    }
  }
  if (!added.size) return;
  const data = usage.read(root);
  const mine = sessionKey(input.session_id);
  const earlier = data.edits[rel] && data.edits[rel].session === mine ? data.edits[rel].lines : [];
  delete data.edits[rel];
  data.edits[rel] = { at: stamp(), session: mine, branch: branchOf(root), lines: [...new Set([...earlier, ...added])].slice(0, MAX_LINES) };
  // The oldest notes make room.
  for (const old of Object.keys(data.edits).slice(0, Math.max(0, Object.keys(data.edits).length - MAX_FILES))) delete data.edits[old];
  usage.save(root, data);
}

// Stop: what was noted on this branch, in this session or an earlier one, is brought in
// line with the files as they are now. What someone changed between sessions was already
// reported when this session started; what changes during it may be Claude's own doing
// (a formatter, a checkout), so it is settled here and never taken for a change back.
function settle(root) {
  const data = usage.read(root);
  if (!Object.keys(data.edits).length) return;
  const branch = branchOf(root);
  let changed = false;
  for (const [rel, entry] of Object.entries(data.edits)) {
    if (entry.branch && branch && entry.branch !== branch) continue;
    const present = keysIn(read(root, rel));
    const lines = entry.lines.filter((key) => present.has(key));
    if (lines.length === entry.lines.length) continue;
    changed = true;
    if (lines.length) entry.lines = lines; else delete data.edits[rel];
  }
  if (changed) usage.save(root, data);
}

// How the lines went, as far as git knows: the commit that took them out, or that they
// are still in the last commit (so the change is not committed), or that they never were
// in one.
function how(root, rel, entry, me) {
  const mostOf = (text) => { const keys = keysIn(text); return entry.lines.filter((key) => keys.has(key)).length * 2 > entry.lines.length; };
  const at = (commit) => git(root, ['show', `${commit}:./${rel}`]) || (entry.was ? git(root, ['show', `${commit}:./${entry.was}`]) : '') || '';
  if (mostOf(at('HEAD'))) return read(root, rel) === null ? 'the file was deleted, which is not committed yet' : 'in changes that are not committed yet';
  const log = git(root, ['log', '--reverse', '-n', '20', '--format=%H%x09%h%x09%an%x09%s', `--since=${entry.at.replace(/Z$/, ':00Z')}`, '--', rel, entry.was || rel]) || '';
  let wasCommitted = false;
  for (const row of log.split('\n').filter(Boolean)) {
    const [full, short, author, subject] = row.split('\t');
    if (mostOf(at(full))) wasCommitted = true;
    else if (wasCommitted) return `${author === me ? 'in your commit' : 'in commit'} ${short}${author === me ? '' : ` by ${author}`} "${subject}"`;
  }
  return wasCommitted ? 'in a commit git no longer shows for this file' : 'taken out again before they were ever committed';
}

// SessionStart: the files where half or more of the lines an earlier session wrote are
// gone. Each is reported once: [{ rel, gone, total, at, how }]
function changedBack(root, sessionId) {
  const data = usage.read(root);
  if (!Object.keys(data.edits).length) return [];
  const mine = sessionKey(sessionId);
  const branch = branchOf(root);
  const me = gitUserName(root);
  const found = [];
  let changed = false;
  for (const [rel, entry] of Object.entries(data.edits)) {
    if (entry.session === mine || !Array.isArray(entry.lines) || !entry.lines.length) continue;
    if (entry.branch && branch && entry.branch !== branch) continue;
    let now = rel;
    if (read(root, rel) === null) {
      const moved = conditions.movedTo(rel, root);
      if (moved && read(root, moved) !== null) {
        now = moved;
        delete data.edits[rel];
        data.edits[now] = { ...entry, was: rel };
        changed = true;
      }
    }
    const present = keysIn(read(root, now));
    const gone = entry.lines.filter((key) => !present.has(key)).length;
    if (gone * 2 < entry.lines.length) continue;
    found.push({ rel: now, gone, total: entry.lines.length, at: entry.at, how: how(root, now, data.edits[now], me) });
    delete data.edits[now];
    changed = true;
  }
  if (changed) usage.save(root, data);
  return found;
}

module.exports = { note, settle, changedBack };
