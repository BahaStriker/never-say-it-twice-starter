'use strict';
// The only place in this plugin that writes a file. Everything is scrubbed first.

const fs = require('fs');
const path = require('path');
const { scrub, knownSecrets, projectWords, alsoKnowing, rememberedIn, lastCheck, MARK } = require('./scrub');

// Writes text to file after taking secrets out. projectDir says where to look for .env files.
// Returns the text that was written.
//
// keepExistingLines is for files the project owns, CLAUDE.md above all: a line that is
// already in the file on disk is written back exactly as it was, so the plugin never
// damages text it did not write. Every new or changed line is still scrubbed.
//
// Right before writing, the text as it will be written and the file's name are looked at
// once more for every known secret and for everything that was removed earlier, in this
// process or (by its hash) in an earlier one: a second net for text that was put together
// somewhere else, in some other way. The unscrubbed text is never written.
//
// names are words that are names by the person's own account (see record.endNames).
function safeWrite(target, text, projectDir, { keepExistingLines = false, names = [] } = {}) {
  const secrets = knownSecrets(projectDir, process.env);
  // (A record is in a file named after its id, and record.safeId() has looked at the id:
  // inside its own file the id is a known word.)
  const name = path.basename(target);
  const known = alsoKnowing(projectWords(projectDir), '', [name.replace(/\.[A-Za-z0-9]+$/, ''), ...names]);
  const remembered = rememberedIn(projectDir);
  const cleaned = (part) => lastCheck(scrub(part, secrets, known, remembered), secrets, known);
  let clean = cleaned(text);
  if (keepExistingLines && clean !== text) {
    let existing = new Set();
    try { existing = new Set(fs.readFileSync(target, 'utf8').split('\n')); } catch { /* new file */ }
    clean = String(text).split('\n')
      .map((line) => (existing.has(line) ? line : cleaned(line)))
      .join('\n');
  }
  // A file is not named after a secret either.
  const safeName = cleaned(name).split(MARK).join('removed');
  const file = safeName === name ? target : path.join(path.dirname(target), safeName);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  // Write next to the target, then swap, so a reader never sees half a file.
  const temp = file + '.' + process.pid + '.tmp';
  fs.writeFileSync(temp, clean);
  fs.renameSync(temp, file);
  // What this process removed is remembered for later ones (as hashes, in the counters file).
  if (projectDir && name !== '.usage.json') require('./usage').rememberRemoved(projectDir);
  return clean;
}

module.exports = { safeWrite };
