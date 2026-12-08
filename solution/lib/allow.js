'use strict';
// Decides whether a Bash command is exactly one call of this plugin's own recorder, so the
// PreToolUse hook can approve it and recording never waits on a permission prompt.
// Anything else in the command (a second command, a pipe, a redirect, a substitution)
// means no approval from here; the normal permission rules then decide.

const fs = require('fs');
const { RECORDER } = require('./context');
const { FLAGS } = require('./recorder');

// Splits a command into words the way a shell would, or returns null when the command
// contains anything a shell would act on beyond plain quoting.
function shellWords(command) {
  const words = [];
  let word = '';
  let has = false;
  let quote = null;
  for (let i = 0; i < command.length; i++) {
    const ch = command[i];
    if (quote === "'") {
      if (ch === "'") quote = null; else word += ch;
    } else if (quote === '"') {
      if (ch === '"') quote = null;
      else if (ch === '$' || ch === '`') return null;
      else if (ch === '\\' && '"\\$`'.includes(command[i + 1])) word += command[++i];
      else word += ch;
    } else if (ch === "'" || ch === '"') {
      quote = ch; has = true;
    } else if (ch === ' ' || ch === '\t') {
      if (has) { words.push(word); word = ''; has = false; }
    } else if (';&|<>()$`\n\r\\{}!*?~#'.includes(ch)) {
      return null;
    } else {
      word += ch; has = true;
    }
  }
  if (quote) return null;
  if (has) words.push(word);
  return words;
}

function isRecorderCommand(command) {
  const words = shellWords(String(command || '').trim());
  if (!words || words.length < 2) return false;
  const [program, name, ...rest] = words;
  if (program !== 'precedent') {
    try { if (fs.realpathSync(program) !== fs.realpathSync(RECORDER)) return false; } catch { return false; }
  }
  const known = FLAGS[name];
  if (!known) return false;
  // What follows `remember` is the rule in words; the shell has nothing to act on in it
  // (shellWords made sure of that), so any words are fine.
  if (name === 'remember') return true;
  // Installing a git hook is the person's decision: the normal permission rules decide.
  if (name === 'install-git-hook') return false;
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i];
    if (!arg.startsWith('--')) {
      // The only bare word a command takes is a record id, or for `why` a path in the project.
      if (name === 'end' && i > 0) continue; // the reason, in words, after the id
      const fits = name === 'why' ? /^[\w.@\/-]{1,300}$/.test(arg) && !arg.split('/').includes('..') : /^[a-z0-9][a-z0-9-]{0,60}$/.test(arg);
      if (!fits) return false;
      continue;
    }
    const eq = arg.indexOf('=');
    const flag = arg.slice(2, eq === -1 ? undefined : eq);
    if (!(flag in known)) return false;
    if (known[flag] !== true && eq === -1) i++; // its value is the next word
  }
  return true;
}

module.exports = { isRecorderCommand, shellWords };
