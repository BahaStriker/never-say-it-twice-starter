'use strict';
// The only place in this plugin that writes a file. Everything is scrubbed first.

const fs = require('fs');
const path = require('path');
const { scrub, knownSecrets, projectWords } = require('./scrub');

// Writes text to file after taking secrets out. projectDir says where to look for .env files.
// Returns the text that was written.
//
// keepExistingLines is for files the project owns, CLAUDE.md above all: a line that is
// already in the file on disk is written back exactly as it was, so the plugin never
// damages text it did not write. Every new or changed line is still scrubbed.
function safeWrite(file, text, projectDir, { keepExistingLines = false } = {}) {
  const secrets = knownSecrets(projectDir, process.env);
  const known = projectWords(projectDir);
  let clean = scrub(text, secrets, known);
  if (keepExistingLines && clean !== text) {
    let existing = new Set();
    try { existing = new Set(fs.readFileSync(file, 'utf8').split('\n')); } catch { /* new file */ }
    clean = String(text).split('\n')
      .map((line) => (existing.has(line) ? line : scrub(line, secrets, known)))
      .join('\n');
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  // Write next to the target, then swap, so a reader never sees half a file.
  const temp = file + '.' + process.pid + '.tmp';
  fs.writeFileSync(temp, clean);
  fs.renameSync(temp, file);
  return clean;
}

module.exports = { safeWrite };
