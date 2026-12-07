'use strict';
// The project's own instruction files, and the instruction lines in them.

const fs = require('fs');
const path = require('path');

const START = '<!-- never-say-it-twice:start -->';
const END = '<!-- never-say-it-twice:end -->';

function claudeMdPath(root) {
  const top = path.join(root, 'CLAUDE.md');
  const inner = path.join(root, '.claude', 'CLAUDE.md');
  return !fs.existsSync(top) && fs.existsSync(inner) ? inner : top;
}

// CLAUDE.md and the project's own rules files (not the ones this plugin generates).
function ownFiles(root) {
  const files = [];
  const md = claudeMdPath(root);
  if (fs.existsSync(md)) files.push(path.relative(root, md));
  const rulesDir = path.join(root, '.claude', 'rules');
  try {
    for (const name of fs.readdirSync(rulesDir).sort()) {
      if (name.endsWith('.md') && !name.startsWith('nsit-')) files.push(`.claude/rules/${name}`);
    }
  } catch { /* no rules folder */ }
  return files;
}

// The instruction lines of a file: its list items, outside code blocks, front matter and
// the generated section. Each comes back as the raw line and the text after the bullet.
function ownItems(text) {
  const items = [];
  let inCode = false;
  let inGenerated = false;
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
  for (const line of lines.slice(start)) {
    if (line.includes(START)) inGenerated = true;
    if (line.includes(END)) { inGenerated = false; continue; }
    if (/^\s*(```|~~~)/.test(line)) inCode = !inCode;
    if (inCode || inGenerated) continue;
    const item = line.match(/^\s*(?:[-*+]|\d+[.)])\s+(.{12,})$/);
    if (item) items.push({ line, text: item[1].trim() });
  }
  return { items, paths };
}

// The bullet and indentation a list line starts with, such as "- " or "  1. ".
const bulletOf = (line) => (String(line).match(/^\s*(?:[-*+]|\d+[.)])\s+/) || ['- '])[0];

module.exports = { START, END, claudeMdPath, ownFiles, ownItems, bulletOf };
