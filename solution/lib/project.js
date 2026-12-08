'use strict';
// Where things live: the project folder, the record inside it, and per-session temp state.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const real = (p) => { try { return fs.realpathSync(p); } catch { return path.resolve(p); } };

// Runs git in the project. Returns its output, or null when git fails or takes too long.
// Runs git in a folder. Returns what it printed (trimmed, unless `raw`), or null when git
// is missing, the folder is not a repository, or the command failed.
function git(root, args, { raw = false } = {}) {
  try {
    const out = execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 4000 });
    return raw ? out : out.trim();
  } catch {
    return null;
  }
}

// The one folder the record belongs to. Claude Code sets CLAUDE_PROJECT_DIR for hooks and it
// stays put when Claude runs `cd`, unlike the cwd in the hook input. Without it (the
// recorder started by hand, say) the nearest folder that already has a record wins, then
// the top of the git repo, then the current folder.
function projectRoot(cwd) {
  const fromEnv = process.env.CLAUDE_PROJECT_DIR;
  if (fromEnv && fs.existsSync(fromEnv)) return real(fromEnv);
  const start = real(cwd || process.cwd());
  const top = git(start, ['rev-parse', '--show-toplevel']);
  if (!top) return start;
  const gitTop = real(top);
  for (let dir = start; dir.startsWith(gitTop); dir = path.dirname(dir)) {
    if (fs.existsSync(path.join(dir, '.claude', 'memory'))) return dir;
    if (dir === gitTop) break;
  }
  return gitTop;
}

const memoryDir = (root) => path.join(root, '.claude', 'memory');

// State that only matters during one session lives outside the project, in the temp folder.
function sessionDir(sessionId) {
  const safe = String(sessionId || 'unknown').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 80) || 'unknown';
  return path.join(os.tmpdir(), 'precedent-' + safe);
}

// Today's date. PRECEDENT_NOW lets the tests pick the day.
function now() {
  const fixed = process.env.PRECEDENT_NOW && new Date(process.env.PRECEDENT_NOW);
  return fixed && !isNaN(fixed) ? fixed : new Date();
}
function isoDate(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
const today = () => isoDate(now());

// The moment something was said or seen, to the minute, in UTC: 2026-12-07T21:40Z.
const stamp = () => now().toISOString().slice(0, 16) + 'Z';

// The name git has for whoever is working here, or '' when it has none.
function gitUserName(root) {
  return (git(root, ['config', 'user.name']) || '').replace(/[\r\n"()]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
}

// The path as the project sees it: relative, with forward slashes. Null when outside the project.
function relative(root, file) {
  const rel = path.relative(root, real(path.resolve(root, file)));
  if (rel.startsWith('..') || path.isAbsolute(rel)) return null;
  return rel.split(path.sep).join('/');
}

// Is this path part of the project's code, as git sees it? A rule should only depend on
// such paths: a build folder that comes and goes must not make a rule look stale.
// Outside a git repo, existing is enough. The list of tracked files is read once per process.
const trackedByRoot = new Map();
function isTracked(root, rel) {
  const clean = String(rel).replace(/\/\*\*$/, '').replace(/\/+$/, '');
  if (!trackedByRoot.has(root)) {
    const listing = git(root, ['ls-files']);
    let tracked = null;
    if (listing !== null) {
      tracked = new Set();
      for (const file of listing.split('\n')) {
        // The file and every folder above it.
        for (let p = file; p && p !== '.'; p = path.posix.dirname(p)) {
          if (tracked.has(p)) break;
          tracked.add(p);
        }
      }
    }
    trackedByRoot.set(root, tracked);
  }
  const tracked = trackedByRoot.get(root);
  return tracked ? tracked.has(clean) : fs.existsSync(path.join(root, clean));
}

module.exports = { isTracked, projectRoot, memoryDir, sessionDir, git, gitUserName, now, today, stamp, isoDate, relative, real };
