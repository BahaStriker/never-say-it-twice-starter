'use strict';
// What this checkout counts about the rules, kept beside them in .claude/memory/.usage.json
// and not inside the rule files:
//   used: how often each rule has come up (a tool call touched it, a prompt was about it);
//   idle: how many sessions in a row each rule has not come up;
//   head: the commit this checkout was at when the last session started;
//   edits: the lines Claude wrote in each file, as short hashes (see edits.js);
//   removed: short hashes of the values the scrubber removed, so that a secret which
//     comes back in other words in a later process is removed again (see scrub.js).
//     Never the values themselves.
// A rule file therefore changes only when the rule does, which is what lets a team commit
// the rule files without ever conflicting on them. The counters are per person: the
// folder's own .gitignore keeps this file out of git.

const fs = require('fs');
const path = require('path');
const { memoryDir } = require('./project');
const { safeWrite } = require('./safe-write');
const { removedHashes } = require('./scrub');

const fileFor = (root) => path.join(memoryDir(root), '.usage.json');
const IGNORE = '# Counters of the precedent plugin for this checkout. The rule files beside it are meant to be shared.\n.usage.json\n';

function read(root) {
  let data = {};
  try { data = JSON.parse(fs.readFileSync(fileFor(root), 'utf8')) || {}; } catch { /* nothing counted yet */ }
  const map = (value) => (value && typeof value === 'object' ? value : {});
  return { used: map(data.used), idle: map(data.idle), head: typeof data.head === 'string' ? data.head : '', edits: map(data.edits),
    removed: Array.isArray(data.removed) ? data.removed.filter((h) => /^[0-9a-f]{16}$/.test(h)) : [] };
}

const MOST_REMEMBERED = 600;

function save(root, data) {
  // Whatever this process removed goes in with every save, so no save can drop it.
  data.removed = [...new Set([...read(root).removed, ...(data.removed || []), ...removedHashes()])].slice(-MOST_REMEMBERED);
  safeWrite(fileFor(root), JSON.stringify(data, null, 1) + '\n', root);
  const ignore = path.join(memoryDir(root), '.gitignore');
  if (!fs.existsSync(ignore)) safeWrite(ignore, IGNORE, root);
}

// { <rule id>: <times it came up> }
const load = (root) => read(root).used;

// These rules came up just now.
function bump(root, ids) {
  if (!ids.length) return;
  const data = read(root);
  for (const id of ids) {
    data.used[id] = (Number(data.used[id]) || 0) + 1;
    delete data.idle[id];
  }
  save(root, data);
}

// A new session starts at commit `head`: each of these rules has gone one more session
// without coming up. Returns those counts, and the commit the last session started at.
function sessionStarted(root, ids, head) {
  const data = read(root);
  const idle = {};
  for (const id of ids) idle[id] = (Number(data.idle[id]) || 0) + 1;
  const lastHead = data.head;
  save(root, { ...data, idle, head: head || data.head });
  return { idle, lastHead };
}

// Keeps the hashes of what this process removed, if there are any that are not kept yet.
function rememberRemoved(root) {
  const mine = removedHashes();
  if (!mine.length) return;
  const data = read(root);
  if (mine.every((hash) => data.removed.includes(hash))) return;
  save(root, data);
}

module.exports = { read, save, load, bump, sessionStarted, rememberRemoved };
