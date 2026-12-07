'use strict';
// "Every file write goes through one safeWrite() that scrubs. No other write path exists."
// This test reads the plugin's own source and fails if any other file writes to disk,
// or if the plugin reaches for the network or for another process's model.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const SOLUTION = path.join(__dirname, '..', '..', 'solution');

function sourceFiles(dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...sourceFiles(full));
    else if (e.name.endsWith('.js') || path.basename(dir) === 'bin') out.push(full);
  }
  return out;
}

// Any call of a function that writes a file, through fs or destructured from it.
const WRITES = /\b(writeFile(Sync)?|appendFile(Sync)?|createWriteStream|copyFile(Sync)?|cpSync|renameSync|writeSync|openSync|symlinkSync|linkSync|truncateSync)\s*\(|\bfs\.(promises\.)?(rename|write|open|cp|truncate|symlink|link)\s*\(/;
const NETWORK = /require\(['"](node:)?(http|https|net|tls|dgram|dns|http2)['"]\)|\bfetch\(|XMLHttpRequest|WebSocket/;

test('only safe-write.js writes files', () => {
  const files = sourceFiles(SOLUTION);
  assert.ok(files.length >= 4, 'the plugin source was found');
  for (const file of files) {
    if (path.basename(file) === 'safe-write.js') continue;
    const lines = fs.readFileSync(file, 'utf8').split('\n');
    lines.forEach((line, i) => {
      const code = line.replace(/\/\/.*$/, '');
      assert.ok(!WRITES.test(code), `${path.relative(SOLUTION, file)}:${i + 1} writes a file outside safeWrite(): ${line.trim()}`);
    });
  }
});

test('the plugin makes no network calls', () => {
  for (const file of sourceFiles(SOLUTION)) {
    const text = fs.readFileSync(file, 'utf8');
    assert.ok(!NETWORK.test(text), `${path.relative(SOLUTION, file)} uses the network`);
  }
});
