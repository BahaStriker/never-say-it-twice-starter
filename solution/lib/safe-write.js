'use strict';
// The only place in this plugin that writes a file. Everything is scrubbed first.

const fs = require('fs');
const path = require('path');
const { scrub, knownSecrets } = require('./scrub');

// Writes text to file after taking secrets out. projectDir says where to look for .env files.
// Returns the text that was written.
function safeWrite(file, text, projectDir) {
  const clean = scrub(text, knownSecrets(projectDir, process.env));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  // Write next to the target, then swap, so a reader never sees half a file.
  const temp = file + '.' + process.pid + '.tmp';
  fs.writeFileSync(temp, clean);
  fs.renameSync(temp, file);
  return clean;
}

module.exports = { safeWrite };
