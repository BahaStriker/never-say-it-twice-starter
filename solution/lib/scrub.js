'use strict';
// Takes secrets out of text before it is written anywhere.
// Used by safeWrite(), which is the only function in this plugin that writes files.

const fs = require('fs');
const path = require('path');

const MARK = '[removed]';

// A variable with one of these in its name holds a secret.
const SECRET_NAME = /KEY|TOKEN|SECRET|PASSWORD|PASS|DSN|PRIVATE/i;
// In a .env file the net is wider: nothing there is the shell's own, such as PWD.
const SECRET_NAME_IN_ENV_FILE = /KEY|TOKEN|SECRET|PASSWORD|PASS|PW|DSN|PRIVATE|AUTH|CRED|SALT|CERT|SIGN|WEBHOOK|ACCESS/i;

// Known shapes of secrets. The first group is the same list ./check uses.
const SHAPES = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g, MARK],
  [/sk-(?:ant-)?[A-Za-z0-9_-]{20,}/g, MARK],
  [/(?:ghp|gho|ghs|ghu|ghr)_[A-Za-z0-9]{30,}/g, MARK],
  [/github_pat_[A-Za-z0-9_]{30,}/g, MARK],
  [/npm_[A-Za-z0-9]{30,}/g, MARK],
  [/AKIA[0-9A-Z]{16}/g, MARK],
  [/xox[abprs]-[A-Za-z0-9-]{10,}/g, MARK],
  // user:password in a URL. The scheme and the host stay readable.
  [/([a-z][a-z0-9+.-]*:\/\/)[^\/\s:@]+:[^\/\s@]+@/gi, '$1' + MARK + '@'],
  [/\b(Bearer)\s+[A-Za-z0-9._~+\/-]{20,}=*/gi, '$1 ' + MARK],
  // JSON web tokens.
  [/eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, MARK],
  // NAME=value, where the name says it is a secret.
  [/\b([A-Za-z0-9_.-]*(?:KEY|TOKEN|SECRET|PASSWORD|PASSWD|DSN)[A-Za-z0-9_.-]*\s*=\s*)(["']?)[^\s"']{6,}\2/gi, '$1$2' + MARK + '$2'],
  // "name": "value" in JSON or YAML, same idea.
  [/(["']?[A-Za-z0-9_.-]*(?:KEY|TOKEN|SECRET|PASSWORD|PASSWD|DSN)[A-Za-z0-9_.-]*["']?\s*:\s*)(["'])[^\s"']{6,}\2/gi, '$1$2' + MARK + '$2'],
];

// A long run of letters and digits that looks random rather than like a name.
const LONG_RUN = /[A-Za-z0-9+_=-]{24,}/g;

function looksRandom(s) {
  const letters = (s.match(/[A-Za-z]/g) || []).length;
  const digits = (s.match(/[0-9]/g) || []).length;
  if (/^[0-9a-fA-F]{32,}$/.test(s)) return true; // hashes and hex keys
  if (!letters || !digits) return false; // plain words, long_snake_case_names
  // Names joined by - or _ whose parts are whole words or whole numbers, such as
  // "until-2026-12-11-release". A random token mixes letters and digits inside its parts.
  if (/[-_]/.test(s) && s.split(/[-_]+/).every((part) => /^[A-Za-z]*$/.test(part) || /^[0-9]{1,4}$/.test(part) || /^[0-9]{2}T[0-9]{4,6}Z$/.test(part))) return false;
  if (digits >= 6) return true;
  // Names change between upper case, lower case and digits rarely. Random strings do it all the time.
  let changes = 0;
  const kind = (c) => (/[a-z]/.test(c) ? 1 : /[A-Z]/.test(c) ? 2 : /[0-9]/.test(c) ? 3 : 4);
  for (let i = 1; i < s.length; i++) if (kind(s[i]) !== kind(s[i - 1])) changes++;
  return changes / s.length >= 0.45;
}

// Reads NAME=value lines from one .env file.
function parseEnvFile(text) {
  const pairs = [];
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_.-]*)\s*=\s*(.*)$/);
    if (!m) continue;
    let value = m[2].trim();
    const quoted = value.match(/^(["'])([\s\S]*)\1\s*(?:#.*)?$/);
    if (quoted) value = quoted[2];
    else value = value.replace(/\s+#.*$/, '');
    pairs.push([m[1], value]);
  }
  return pairs;
}

// Finds .env files in the project: the top folder and up to three folders down.
function findEnvFiles(projectDir) {
  const found = [];
  const skip = new Set(['node_modules', '.git', 'vendor', 'dist', 'build', '.next', 'target']);
  const walk = (dir, depth) => {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (found.length >= 50) return;
      const full = path.join(dir, e.name);
      if (e.isFile() && /^\.env(\..+)?$/.test(e.name)) found.push(full);
      else if (e.isDirectory() && depth < 3 && !skip.has(e.name)) walk(full, depth + 1);
    }
  };
  walk(projectDir, 0);
  return found;
}

// Values of ordinary settings that are never secrets.
const EVERYDAY_VALUES = new Set(['production', 'development', 'localhost', 'postgresql', 'memcached', 'undefined', 'anonymous',
  'testing', 'staging', 'preview', 'sandbox', 'verbose', 'enabled', 'disabled', 'default', 'database', 'filesystem']);

const fromEnvFiles = new Map(); // one read of the .env files per project and process

function envFileSecrets(projectDir) {
  if (fromEnvFiles.has(projectDir)) return fromEnvFiles.get(projectDir);
  const values = new Set();
  // A path inside the project, such as UPLOAD_DIR=storage/uploads, is not a secret, and
  // removing it would break the globs of rules about that folder. It still counts as a
  // project path after the folder itself was moved, as long as it starts in a real one.
  const isProjectPath = (value) => {
    if (!/^[\w.-]+(\/[\w.-]+)*\/?$/.test(value) || value.includes('..')) return false;
    if (value.split('/').some((part) => part.length >= 24 && looksRandom(part))) return false;
    try {
      return fs.existsSync(path.join(projectDir, value)) || (value.includes('/') && fs.existsSync(path.join(projectDir, value.split('/')[0])));
    } catch { return false; }
  };
  for (const file of findEnvFiles(projectDir)) {
    let text;
    try {
      if (fs.statSync(file).size > 200000) continue;
      text = fs.readFileSync(file, 'utf8');
    } catch { continue; }
    for (const [name, value] of parseEnvFile(text)) {
      if (!value) continue;
      if (SECRET_NAME_IN_ENV_FILE.test(name) && value.length >= 4) values.add(value);
      // Other long values too, except the few words that every .env file holds and
      // every rule may use: removing "production" would damage ordinary rules.
      else if (value.length > 8 && !EVERYDAY_VALUES.has(value.toLowerCase()) && !isProjectPath(value)) values.add(value);
    }
  }
  fromEnvFiles.set(projectDir, values);
  return values;
}

// The exact strings that must never be written: values from the project's .env files
// and from this process's environment.
function knownSecrets(projectDir, env) {
  const values = new Set(projectDir ? envFileSecrets(projectDir) : []);
  for (const [name, value] of Object.entries(env || {})) {
    if (SECRET_NAME.test(name) && value && value.length >= 6) values.add(value);
  }
  // Longest first, so a secret that contains another one goes as a whole.
  return [...values].sort((a, b) => b.length - a.length);
}

function scrub(text, secrets) {
  let out = String(text);
  for (const value of secrets || []) out = out.split(value).join(MARK);
  for (const [shape, replacement] of SHAPES) out = out.replace(shape, replacement);
  out = out.replace(LONG_RUN, (run) => (looksRandom(run) ? MARK : run));
  return out;
}

// A scrub function for one project, for text that is about to be shortened or stored.
// Scrub first, shorten after: a secret cut in half no longer matches anything.
function scrubberFor(projectDir) {
  const secrets = knownSecrets(projectDir, process.env);
  return (text) => scrub(text, secrets);
}

module.exports = { scrub, scrubberFor, knownSecrets, parseEnvFile, MARK };
