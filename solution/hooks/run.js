#!/usr/bin/env node
'use strict';
// Entry point for every hook: node run.js <Event>, with the hook input as JSON on stdin.
// A hook must never break a session, so every error ends in exit 0 with no output.
// Blocking is only ever done through the JSON a handler returns, never through exit 2.

const fs = require('fs');
const path = require('path');

const HANDLERS = {
  SessionStart: 'session-start',
  UserPromptSubmit: 'user-prompt-submit',
  PreToolUse: 'pre-tool-use',
  PostToolUse: 'post-tool-use',
  PostToolUseFailure: 'post-tool-use-failure',
  Stop: 'stop',
};

function main() {
  const name = HANDLERS[process.argv[2]];
  if (!name) return;
  const input = JSON.parse(fs.readFileSync(0, 'utf8'));
  if (!input || typeof input !== 'object') return;
  const handler = require(path.join(__dirname, '..', 'lib', 'events', name + '.js'));
  const output = handler(input);
  if (output) process.stdout.write(JSON.stringify(output));
  // Whatever the handler changed in the record, the one-page INDEX.md follows.
  require(path.join(__dirname, '..', 'lib', 'index-file.js')).refreshChanged();
}

try {
  main();
} catch (error) {
  // Shown only when asked for, and never written to disk.
  if (process.env.PRECEDENT_DEBUG) process.stderr.write('[precedent] ' + (error && error.stack) + '\n');
}
process.exitCode = 0;
