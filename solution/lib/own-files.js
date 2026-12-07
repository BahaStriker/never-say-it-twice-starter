'use strict';
// The project's own instruction files, and the instructions in them.

const fs = require('fs');
const path = require('path');

const START = '<!-- never-say-it-twice:start -->';
const END = '<!-- never-say-it-twice:end -->';

const exists = (root, rel) => fs.existsSync(path.join(root, rel));

// The file the generated section goes into.
function claudeMdPath(root) {
  return !exists(root, 'CLAUDE.md') && exists(root, '.claude/CLAUDE.md') ? path.join(root, '.claude', 'CLAUDE.md') : path.join(root, 'CLAUDE.md');
}

// A project with an AGENTS.md and no CLAUDE.md: Claude Code reads the AGENTS.md. The day a
// CLAUDE.md appears it reads only that, so a CLAUDE.md this plugin creates must import it.
function agentsMdOnly(root) {
  return !exists(root, 'CLAUDE.md') && !exists(root, '.claude/CLAUDE.md') && exists(root, 'AGENTS.md');
}

// Files that are not instructions even when a CLAUDE.md pulls them in with "@".
const NOT_INSTRUCTIONS = /^(readme|changelog|license|licence|contributing|code_of_conduct|security)/i;

// The files `@path` imports in a text, relative to the file that holds it. Imports inside
// code spans and code blocks do not count, as in Claude Code itself.
function importsIn(text, fromFile, root) {
  const found = [];
  let inCode = false;
  for (const line of text.split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) { inCode = !inCode; continue; }
    if (inCode) continue;
    for (const m of line.replace(/`[^`]*`/g, '').matchAll(/(?:^|\s)@((?:\\ |[^\s`])+)/g)) {
      const target = path.normalize(path.join(path.dirname(fromFile), m[1].replace(/\\ /g, ' ')));
      if (target.startsWith('..') || path.isAbsolute(target)) continue;
      if (!/\.md$/i.test(target) || NOT_INSTRUCTIONS.test(path.basename(target))) continue;
      try { if (fs.statSync(path.join(root, target)).isFile()) found.push(target.split(path.sep).join('/')); } catch { /* not there */ }
    }
  }
  return found;
}

// The instruction files Claude Code loads when a session starts: CLAUDE.md (or, without
// one, AGENTS.md) and what they import, up to four hops.
function launchFiles(root) {
  let entry = ['CLAUDE.md', '.claude/CLAUDE.md'].filter((f) => exists(root, f));
  if (!entry.length) entry = ['AGENTS.md', '.claude/AGENTS.md'].filter((f) => exists(root, f));
  const files = [];
  const visit = (file, hops) => {
    if (files.includes(file) || files.length >= 20) return;
    files.push(file);
    if (hops >= 4) return;
    let text;
    try { text = fs.readFileSync(path.join(root, file), 'utf8'); } catch { return; }
    for (const imported of importsIn(text, file, root)) visit(imported, hops + 1);
  };
  for (const file of entry) visit(file, 0);
  return files;
}

// Every instruction file of the project's own: the ones loaded at launch, and its rules
// files (not the ones this plugin generates).
function ownFiles(root) {
  const files = launchFiles(root);
  try {
    for (const name of fs.readdirSync(path.join(root, '.claude', 'rules')).sort()) {
      if (name.endsWith('.md') && !name.startsWith('nsit-')) files.push(`.claude/rules/${name}`);
    }
  } catch { /* no rules folder */ }
  return files;
}

const BULLET = /^\s*(?:[-*+]|\d+[.)])\s+/;

// The instructions of a file: its list items, outside code blocks, front matter and the
// generated section. An item wrapped over several lines is one item. Each comes back as
//   line:  the item exactly as it stands in the file (all its lines)
//   text:  what it says, on one line
//   at, count: where it stands, as a line index and a number of lines
function ownItems(text) {
  const items = [];
  const lines = text.split('\n');
  let start = 0;
  let paths = [];
  if (lines[0] === '---') {
    const end = lines.indexOf('---', 1);
    if (end !== -1) {
      paths = lines.slice(1, end).map((l) => l.match(/^\s*-\s*["']?([^"']+)["']?\s*$/)).filter(Boolean).map((m) => m[1]);
      start = end + 1;
    }
  }
  let inCode = false;
  let inGenerated = false;
  for (let i = start; i < lines.length; i++) {
    const line = lines[i];
    if (line.includes(START)) inGenerated = true;
    if (line.includes(END)) { inGenerated = false; continue; }
    if (/^\s*(```|~~~)/.test(line)) inCode = !inCode;
    if (inCode || inGenerated || !BULLET.test(line)) continue;
    // The lines that continue this item: indented, not empty, not an item of their own.
    let count = 1;
    while (i + count < lines.length && /^\s+\S/.test(lines[i + count]) && !BULLET.test(lines[i + count]) && !/^\s*(```|~~~)/.test(lines[i + count])) count++;
    const said = lines.slice(i, i + count).map((l, n) => (n ? l.trim() : l.replace(BULLET, '').trim())).join(' ');
    if (said.length >= 12) items.push({ line: lines.slice(i, i + count).join('\n'), text: said, at: i, count });
    i += count - 1;
  }
  return { items, paths };
}

// Where an item stands in a file's lines now: its line index, or -1.
function findItem(lines, block) {
  const wanted = block.split('\n');
  for (let i = 0; i + wanted.length <= lines.length; i++) {
    if (lines[i] === wanted[0] && wanted.every((w, n) => lines[i + n] === w)) return i;
  }
  return -1;
}

// The bullet and indentation a list item starts with, such as "- " or "  1. ".
const bulletOf = (line) => (String(line).match(BULLET) || ['- '])[0];

module.exports = { START, END, claudeMdPath, agentsMdOnly, launchFiles, ownFiles, ownItems, findItem, bulletOf };
