'use strict';
// Takes secrets out of text before it is written anywhere.
// Used by safeWrite(), which is the only function in this plugin that writes files.

const fs = require('fs');
const path = require('path');

const MARK = '[removed]';

// A variable with one of these in its name holds a secret.
const SECRET_NAME = /KEY|TOKEN|SECRET|PASSWORD|PASS|DSN|PRIVATE/i;
// In a .env file the net is wider: nothing there is the shell's own, such as PWD. PIN only
// counts as a word of its own (DB_PIN, PINCODE), not inside SHIPPING or MAPPING.
const SECRET_NAME_IN_ENV_FILE = /KEY|TOKEN|SECRET|PASSWORD|PASS|PW|DSN|PRIVATE|AUTH|CRED|SALT|CERT|SIGN|WEBHOOK|ACCESS|(^|[_.-])PIN(CODE)?S?([_.-]|$)/i;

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
  // The same for names that are only a secret as a word of their own, with shorter values:
  // DB_PIN=4821, ROOT_PWD=abcd, BASIC_AUTH=..., X_CREDENTIAL=..., TLS_CERT=...
  [/\b((?:[A-Za-z0-9]+[_.-])*(?:PIN|PWD|AUTH|CREDENTIALS?|CERT)(?:[_.-][A-Za-z0-9]+)*\s*=\s*)(["']?)[^\s"']{4,}\2/gi, '$1$2' + MARK + '$2'],
  // "name": "value" in JSON or YAML, same idea.
  [/(["']?[A-Za-z0-9_.-]*(?:KEY|TOKEN|SECRET|PASSWORD|PASSWD|DSN)[A-Za-z0-9_.-]*["']?\s*:\s*)(["'])[^\s"']{6,}\2/gi, '$1$2' + MARK + '$2'],
];

// A secret said in words: "the staging password, it is Hunter-Blue-88 by the way". There is
// no shape to go by, only the word before the value. The value goes; the sentence stays.
//   <word> [for/of ...] [,] is | was | it is | it's | = | :   <value>
//   <value> as the <word>
// After "is", "was" or ":" only something that looks like a value is removed (it has a
// digit or a symbol, mixes cases, or is quoted), so "the token is expired" and "a note on
// the password: never share it" stay as they are. After "=" anything is a value.
const SECRET_WORD = '(?:pass(?:word|wd|phrase|code)s?|pin(?:\\s?code)?|tokens?|api[ -]?keys?|keys?|secrets?|credentials?|auth|otp|(?:recovery|backup|access|security|verification|one[- ]time|unlock|door|entry|gate|alarm)\\s+codes?)';
// "key rotation", "token lifetime", "auth middleware": about the thing, not its value.
const NOT_A_VALUE_NEXT = '(?!\\s+(?:algorithm|rotation|type|format|length|size|name|prefix|file|path|policy|store|manager|vault|field|column|header|middleware|flow|scheme|provider|server|service|endpoint|url|expiry|lifetime|ttl)\\b)';
const A_VALUE = '(`[^`\\n]+`|"[^"\\n]+"|\'[^\'\\n]+\'|[^\\s,;"\'`]+)';
const SAID_AFTER = new RegExp(`\\b(${SECRET_WORD}\\b${NOT_A_VALUE_NEXT}(?:\\s+(?:for|of|to|on|in)\\s+(?:[\\w.-]+\\s+){0,3}?[\\w.-]+)?\\s*,?\\s*)((?:(?:it\\s+|that\\s+)?(?:is|was)\\s+|it'?s\\s+|=\\s*|:\\s*))${A_VALUE}( +[a-z]+)?`, 'gi');
const SAID_BEFORE = new RegExp(`(^|[\\s"'\`(])([^\\s,;"'\`]+)(\\s+as\\s+(?:(?:the|our|a|my)\\s+)?(?:[\\w-]+\\s+){0,2}${SECRET_WORD}\\b${NOT_A_VALUE_NEXT})`, 'gi');
const UNITS = /^ +(?:ms|seconds?|secs?|minutes?|mins?|hours?|days?|weeks?|months?|years?|digits?|characters?|chars?|bytes?|bits?|times|percent|attempts?|tries|retries)$/i;

// "As the passphrase for the archive I used X", "the password ... we chose X".
const SAID_USED = new RegExp(`\\b(${SECRET_WORD}\\b[^.;!?\\n]{0,40}?\\b(?:I|we)\\s+(?:used|use|chose|picked|set|entered|typed|went with)\\s+)${A_VALUE}`, 'gi');

// "I typed 8842 for the terminal pin", "we entered X as the code".
const SAID_TYPED = new RegExp(`\\b((?:typed|entered|used|use|set|chose|picked|put|put in|keyed in|punched in)\\s+)([^\\s,;"'\`]+)(\\s+(?:for|as)\\s+(?:(?:the|my|our|a|its)\\s+)?(?:[\\w-]+\\s+){0,2}${SECRET_WORD}\\b${NOT_A_VALUE_NEXT})`, 'gi');

// Right after the word, with nothing in between: "the admin password Quartz-Finch-73",
// "the recovery code 7HQ2-M9XK-44TD". Here a phrase of three parts with a digit counts.
const SAID_NEXT = new RegExp(`\\b(${SECRET_WORD}\\b${NOT_A_VALUE_NEXT}\\s+)([A-Za-z0-9][A-Za-z0-9_!@#$%^&*+=~-]{5,})(?![A-Za-z0-9_-]|\\/|\\.[A-Za-z0-9])`, 'gi');
const aPhraseWithADigit = (word) => /\d/.test(word) && /[A-Za-z]/.test(word) && (word.match(/[-_]/g) || []).length >= 2 && !/^[a-z]+(-[a-z]+)*-v?\d{1,2}$/.test(word);

// Anywhere in a sentence that speaks of a password, token, key and the like: a word that
// looks made up rather than named. Names have digits too (auth-rewrite-2026, loginV2Handler,
// token-service-v2, HMAC-SHA256), so the test is how letters and digits are mixed:
//   - a symbol inside it (River!Stone2021);
//   - a part that switches between letters and digits at least twice (mm_tok_4h7k2p);
//   - one unbroken word that switches at least three times (Kx9mT4vQ2pLw7Zr);
//   - all capitals, eight characters or more, switching at least three times (4KP7-Q2ZM-88RA).
const SPEAKS_OF_A_SECRET = new RegExp(`\\b${SECRET_WORD}\\b${NOT_A_VALUE_NEXT}`, 'i');
const switches = (word) => word.split('').filter((c, i) => i > 0 && /\d/.test(c) !== /\d/.test(word[i - 1])).length;
function looksMadeUp(word) {
  if (word.length < 6 || !/[A-Za-z]/.test(word) || !/\d/.test(word)) return false;
  if (/[!@#$%^&*+=~]/.test(word)) return true;
  const plain = word.replace(/[-_]/g, '');
  if (/^[A-Z0-9_-]+$/.test(word)) return plain.length >= 8 && switches(plain) >= 3;
  if (plain === word) return switches(word) >= 3;
  return word.split(/[-_]+/).some((part) => part.length >= 4 && switches(part) >= 2);
}
function madeUpWordsNearASecretWord(text) {
  // (Sentences end at a full stop, "!" or "?" followed by a space: not inside "River!Stone2021".)
  return text.split(/(?<=[.!?]\s)|(?<=\n)/).map((sentence) => {
    if (!SPEAKS_OF_A_SECRET.test(sentence)) return sentence;
    // Whole words only, and not part of a path, a file name or a version.
    return sentence.replace(/(^|[^A-Za-z0-9_\/.-])([A-Za-z0-9][A-Za-z0-9_!@#$%^&*+=~-]{5,})(?![A-Za-z0-9_-]|\/|\.[A-Za-z0-9])/g, (all, before, found) => {
      // What ends the sentence is not part of the word.
      const tail = (found.match(/[!?]+$/) || [''])[0];
      const word = found.slice(0, found.length - tail.length);
      return looksMadeUp(word) ? `${before}${MARK}${tail}` : all;
    });
  }).join('');
}

// (Something with a letter or a digit in it: not the `**` of Markdown after "Secrets:".)
const looksLikeAValue = (v) => /[A-Za-z0-9]/.test(v) && (/\d/.test(v) || /[!@#$%^&*+~]/.test(v) || /[a-z][A-Z]/.test(v) || (v.match(/[-_]/g) || []).length >= 2);

function saidInWords(text) {
  let out = text.replace(SAID_AFTER, (all, lead, link, value, next) => {
    const quote = /^[`"']/.test(value) ? value[0] : '';
    const inner = quote ? value.slice(1, -1) : value;
    if (inner.includes(MARK)) return all;
    const after = next || '';
    if (quote) return `${lead}${link}${quote}${MARK}${quote}${after}`;
    if (link.trim() === '=') return `${lead}${link}${MARK}${after}`;
    // What ends the sentence is not part of the value.
    const tail = (inner.match(/[.!?)]+$/) || [''])[0];
    const core = inner.slice(0, inner.length - tail.length);
    // "the token is valid for 30 minutes", "the pin is 4 digits": a number of something.
    if (/^\d{1,4}$/.test(core) && UNITS.test(after)) return all;
    return looksLikeAValue(core) ? `${lead}${link}${MARK}${tail}${after}` : all;
  });
  out = out.replace(SAID_BEFORE, (all, before, value, rest) => (looksLikeAValue(value) && !value.includes(MARK) && !value.includes('/') ? `${before}${MARK}${rest}` : all));
  out = out.replace(SAID_USED, (all, lead, value) => {
    const tail = (value.match(/[.!?),]+$/) || [''])[0];
    const core = value.slice(0, value.length - tail.length);
    return looksLikeAValue(core) && !core.includes(MARK) && !core.includes('/') ? `${lead}${MARK}${tail}` : all;
  });
  out = out.replace(SAID_NEXT, (all, lead, found) => {
    const tail = (found.match(/[!?]+$/) || [''])[0];
    const word = found.slice(0, found.length - tail.length);
    return !word.includes(MARK) && (aPhraseWithADigit(word) || looksMadeUp(word)) ? `${lead}${MARK}${tail}` : all;
  });
  out = out.replace(SAID_TYPED, (all, verb, value, rest) => (looksLikeAValue(value) && !value.includes(MARK) && !value.includes('/') ? `${verb}${MARK}${rest}` : all));
  return madeUpWordsNearASecretWord(out);
}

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

// A value that is a URL or a connection string holds secrets in its parts. Each of these
// is a secret on its own, apart from the value as a whole:
//   - the password in a URL (scheme, "://", user:pass, "@host"), and the user when it is longer than three
//     characters and not an everyday account name (removing "admin" would damage rules);
//   - the key of a DSN, https://<key>@host;
//   - the value of a query parameter named like a secret (token, key, secret, sig, ...);
//   - the second half of a bare user:pass pair (only where the caller says the value may
//     be one: a timestamp or a list of flags also has a colon in it).
const EVERYDAY_USERS = new Set(['admin', 'administrator', 'root', 'user', 'users', 'postgres', 'postgresql', 'mysql', 'mariadb', 'redis', 'mongo',
  'mongodb', 'rabbit', 'rabbitmq', 'guest', 'default', 'ubuntu', 'debian', 'service', 'www-data', 'dev', 'prod', 'staging', 'local',
  'localhost', 'anonymous', 'git', 'ssh', 'ftp', 'mail', 'support', 'info', 'noreply', 'system', 'master', 'main', 'test', 'tests',
  'demo', 'example', 'api', 'app', 'web', 'worker', 'backend', 'frontend', 'server', 'client', 'reporting', 'readonly', 'reader', 'writer',
  'cache', 'queue', 'database', 'broker', 'search', 'storage', 'proxy', 'gateway']);
function secretParts(value, { mayBeAPair = false } = {}) {
  const parts = [];
  const add = (part) => {
    if (!part) return;
    parts.push(part);
    // As it is written in a URL, and as it really is.
    try { const plain = decodeURIComponent(part); if (plain !== part) parts.push(plain); } catch { /* not percent-encoded */ }
  };
  const user = (name) => { if (name.length > 3 && !EVERYDAY_USERS.has(name.toLowerCase())) add(name); };
  for (const m of String(value).matchAll(/[a-z][a-z0-9+.-]*:\/\/([^\/\s:@]+)(?::([^\/\s@]*))?@/gi)) {
    if (m[2] === undefined) add(m[1]); // a DSN: the key stands where the user would
    else { add(m[2]); user(m[1]); }
  }
  // The query string of a URL only: `;key=value` also stands in many things that are not URLs.
  const query = /^[a-z][a-z0-9+.-]*:\/\/[^\s?#]*\?([^\s#]+)/i.exec(String(value));
  if (query) for (const m of `&${query[1]}`.matchAll(/&([\w.-]*(?:token|key|secret|sig|signature|password|passwd|pwd|auth)[\w.-]*)=([^&#\s]+)/gi)) add(m[2]);
  // user:pass, one colon, the second half not a number: "reporting:MintTea55", not "db:5432" or "10:30".
  const pair = mayBeAPair ? String(value).match(/^([A-Za-z][\w.@-]{1,40}):([^\s:@\/\\]{4,})$/) : null;
  if (pair && !/^\d+$/.test(pair[2]) && !/^\d{4}-\d{2}-\d{2}/.test(pair[1])) { add(pair[2]); user(pair[1]); }
  return parts;
}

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
      for (const part of secretParts(value, { mayBeAPair: true })) values.add(part);
      // Under a name that says it is a secret, every value counts, however short.
      if (SECRET_NAME_IN_ENV_FILE.test(name)) values.add(value);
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
    if (!value) continue;
    if (SECRET_NAME.test(name) && value.length >= 6) values.add(value);
    // A URL with credentials in it, whatever the variable is called: the whole and its parts.
    const parts = secretParts(value, { mayBeAPair: /AUTH|CRED|LOGIN|USERPASS|BASIC/i.test(name) });
    if (parts.length) values.add(value);
    for (const part of parts) values.add(part);
  }
  // Longest first, so a secret that contains another one goes as a whole.
  return [...values].sort((a, b) => b.length - a.length);
}

// A known secret of fewer than four characters is only removed where it stands alone: not
// inside a word, a number, a date, a time or a version. Otherwise a PIN of "12" would
// take the month out of every date the plugin writes.
const alone = (value) => new RegExp(`(?<![A-Za-z0-9]|[0-9][-:./])${value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Za-z0-9]|[-:./][0-9])`, 'g');

function scrub(text, secrets) {
  let out = String(text);
  for (const value of secrets || []) out = value.length >= 4 ? out.split(value).join(MARK) : out.replace(alone(value), MARK);
  for (const [shape, replacement] of SHAPES) out = out.replace(shape, replacement);
  out = saidInWords(out);
  out = out.replace(LONG_RUN, (run) => (looksRandom(run) ? MARK : run));
  return out;
}

// A scrub function for one project, for text that is about to be shortened or stored.
// Scrub first, shorten after: a secret cut in half no longer matches anything.
function scrubberFor(projectDir) {
  const secrets = knownSecrets(projectDir, process.env);
  return (text) => scrub(text, secrets);
}

// Would this one word be changed by the scrubber, wherever it stands? Asked about ids:
// an id is a file name and is quoted in commands, so it has to come through untouched.
function wouldBeRemoved(word, secrets) {
  return scrub(word, secrets) !== word || looksMadeUp(word);
}

module.exports = { scrub, scrubberFor, knownSecrets, wouldBeRemoved, parseEnvFile, MARK };
