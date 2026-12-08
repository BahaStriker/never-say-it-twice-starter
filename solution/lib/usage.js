'use strict';
// How often each rule has come up in this checkout: when a tool call touched it, or a
// prompt was about it. Kept beside the rules in .claude/memory/.usage.json and not inside
// the rule files, so that a rule file only changes when the rule does.

const fs = require('fs');
const path = require('path');
const { memoryDir } = require('./project');
const { safeWrite } = require('./safe-write');

const fileFor = (root) => path.join(memoryDir(root), '.usage.json');

// { <rule id>: <times it came up> }
function load(root) {
  try {
    const counts = JSON.parse(fs.readFileSync(fileFor(root), 'utf8'));
    return counts && typeof counts === 'object' ? counts : {};
  } catch { return {}; }
}

function bump(root, ids) {
  if (!ids.length) return;
  const counts = load(root);
  for (const id of ids) counts[id] = (Number(counts[id]) || 0) + 1;
  safeWrite(fileFor(root), JSON.stringify(counts, null, 1) + '\n', root);
}

module.exports = { load, bump };
