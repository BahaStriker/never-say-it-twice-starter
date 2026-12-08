'use strict';
// Takes secrets out of text before it is written anywhere.
// Used by safeWrite(), which is the only function in this plugin that writes files.

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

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
  // Webhook URLs: whoever has one can post. They go as a whole. (What ends the sentence stays.)
  [/https?:\/\/hooks\.slack\.com\/(?:services|workflows|triggers)\/[^\s"'`<>)\]]*[^\s"'`<>)\].,;:!?]/gi, MARK],
  [/https?:\/\/(?:[\w-]+\.)?discord(?:app)?\.com\/api\/webhooks\/[^\s"'`<>)\]]*[^\s"'`<>)\].,;:!?]/gi, MARK],
  [/https?:\/\/[\w.-]*webhook\.office\.com\/[^\s"'`<>)\]]*[^\s"'`<>)\].,;:!?]/gi, MARK],
  // user:password in a URL. The scheme and the host stay readable.
  [/([a-z][a-z0-9+.-]*:\/\/)[^\/\s:@]+:[^\/\s@]+@/gi, '$1' + MARK + '@'],
  [/\b(Bearer)\s+[A-Za-z0-9._~+\/-]{20,}=*/gi, '$1 ' + MARK],
  // JSON web tokens.
  [/eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, MARK],
  // NAME=value, where the name says it is a secret.
  [/\b([A-Za-z0-9_.-]*(?:KEY|TOKEN|SECRET|PASSWORD|PASSWD|DSN)[A-Za-z0-9_.-]*\s*=\s*)(["']?)(?![$<{])[^\s"']{6,}\2/gi, '$1$2' + MARK + '$2'],
  // The same for names that are only a secret as a word of their own, with shorter values:
  // DB_PIN=4821, ROOT_PWD=abcd, BASIC_AUTH=..., X_CREDENTIAL=..., TLS_CERT=...
  [/\b((?:[A-Za-z0-9]+[_.-])*(?:PIN|PWD|AUTH|CREDENTIALS?|CERT)(?:[_.-][A-Za-z0-9]+)*\s*=\s*)(["']?)(?![$<{])[^\s"']{4,}\2/gi, '$1$2' + MARK + '$2'],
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
const SECRET_WORD = '(?:pass(?:word|wd|phrase|code)s?|pin(?:\\s?code)?|tokens?|api[ -]?keys?|keys?|secrets?|credentials?|creds|pw|pwd|dsn|auth|otp|(?:recovery|backup|access|security|verification|one[- ]time|unlock|door|entry|gate|alarm)\\s+codes?)';
// "key rotation", "token lifetime", "auth middleware": about the thing, not its value.
const NOT_A_VALUE_NEXT = '(?!\\s+(?:algorithm|rotation|type|format|length|size|name|prefix|file|path|policy|store|manager|vault|field|column|header|middleware|flow|scheme|provider|server|service|endpoint|url|expiry|lifetime|ttl|hashing|signing|validation|verification|generation|encryption|handling|storage|refresh|exchange|bucket|pattern|template)\\b)';
const A_VALUE = '(`[^`\\n]+`|"[^"\\n]+"|\'[^\'\\n]+\'|[^\\s,;"\'`]+)';
const SAID_AFTER = new RegExp(`\\b(${SECRET_WORD}\\b${NOT_A_VALUE_NEXT}(?:\\s+(?:for|of|to|on|in)\\s+(?:[\\w.-]+\\s+){0,3}?[\\w.-]+)?(?:\\s+(?:there|here|now|currently|still|today))?\\s*,?\\s*)((?:(?:it\\s+|that\\s+)?(?:is|was)\\s+|it'?s\\s+|=\\s*|:\\s*))${A_VALUE}( +[a-z]+)?`, 'gi');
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
const A_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const A_SHORT_HASH = /^[0-9a-f]{7,12}$/; // what git prints for a commit

function looksMadeUp(word) {
  if (word.length < 6 || !/[A-Za-z]/.test(word) || !/\d/.test(word)) return false;
  if (A_UUID.test(word) || A_SHORT_HASH.test(word)) return false;
  if (/[!@#$%^&*+=~]/.test(word)) return true;
  const plain = word.replace(/[-_]/g, '');
  if (/^[A-Z0-9_-]+$/.test(word)) return plain.length >= 8 && switches(plain) >= 3;
  if (plain === word) return switches(word) >= 3;
  return word.split(/[-_]+/).some((part) => part.length >= 4 && switches(part) >= 2);
}
// A sentence is about a secret when it speaks of one of the words above, or of logging in,
// signing in, a "pass" (the noun: "the wifi pass", "pass for the lab"), a webhook or a
// connection string; when it says that something gets someone in or what a thing unlocks
// with ("Tulip%Barge31 gets you into the dashboard", "the safe unlocks with ..."); or when
// it names an authentication header (X-Partner-Sig).
// In such a sentence every word that looks like a value goes, wherever it stands: "never
// log in to staging as admin with Orchid-Lamp-404 from scripts".
const ABOUT_A_SECRET = new RegExp([
  `\\b${SECRET_WORD}\\b${NOT_A_VALUE_NEXT}`,
  '\\b(?:logins?|log(?:ged|ging|s)?[ -]?in(?:to)?|sign(?:ed|ing|s)?[ -]?in(?:to)?|signin|webhooks?|conn(?:ection)? strings?)\\b',
  '\\b(?:the|a|my|our|your|wifi|wi-fi|admin|root|db|database|staging|prod|production|guest|lab)\\s+pass\\b|\\bpass\\s+(?:for|is|was)\\b|\\bpass\\s*[:=]',
  '\\b(?:gets?|got|lets?)\\s+(?:you|me|us|them|him|her|anyone|people|everyone)\\s+in(?:to|side)?\\b|\\bunlock(?:s|ed|ing)?\\s+(?:\\w+\\s+){0,2}?(?:with|using|via)\\b',
  '\\bX-[\\w-]*(?:Key|Token|Secret|Auth|Sig|Signature)\\b',
].join('|'), 'i');

// The same in other languages. People say secrets in the language they think in:
// "das Passwort lautet ...", "la contraseña es ...", "le mot de passe est ...", "a senha é ...".
// A word counts only as a whole word ("Schlüsselwort" is not "Schlüssel").
const SECRET_WORDS_ELSEWHERE = ['passwort', 'passwörter', 'kennwort', 'kennwörter', 'schlüssel', 'geheimnis', 'zugangsdaten', 'anmeldedaten',
  'zugangscode', 'losungswort', 'contraseña', 'contraseñas', 'clave', 'claves', 'llave', 'secreto', 'credenciales', 'código de acceso',
  'mot de passe', 'mots de passe', 'mdp', 'clé', 'clef', 'jeton', 'identifiants', "code d'accès", 'senha', 'senhas', 'chave', 'chaves',
  'segredo', 'credenciais', 'palavra-passe', 'chiave', 'chiavi', "parola d'ordine", 'segreto', 'credenziali', 'codice di accesso',
  'wachtwoord', 'wachtwoorden', 'sleutel', 'inloggegevens', 'toegangscode', 'hasło', 'hasła', 'haslo', 'klucz', 'sekret',
  'dane logowania', 'kod dostępu', 'lösenord', 'adgangskode', 'passord', 'salasana', 'heslo', 'jelszó', 'parolă', 'şifre', 'sifre',
  'пароль', 'пароля', 'ключ', 'токен', 'секрет', 'codice', 'código', 'codigo', 'kod', 'kód', 'koodi'];
const ABOUT_A_SECRET_ELSEWHERE = new RegExp(`(?<![\\p{L}\\p{N}])(?:${SECRET_WORDS_ELSEWHERE.join('|')})(?![\\p{L}\\p{N}])`, 'iu');
// "pin" is also something one does: "pin grpcio to 1.68.1", "we pin every action to a commit".
const TO_PIN = /(^|[,;:]\s*|\b(?:we|you|i|to|and|then|please|always|never|should|must|can|will|let's|lets|not|also|just)\s+)pin(?=\s+(?!is\b|was\b|code\b|number\b)[\w@.\/-]+)/gi;
const aboutASecret = (sentence) => ABOUT_A_SECRET.test(sentence.replace(TO_PIN, '$1fix')) || ABOUT_A_SECRET_ELSEWHERE.test(sentence);

// Names that take a number: Node18, Http2Server, OAuth2, Release-2026, sha256, Uint8Array, I18nProvider.
const TAKES_A_NUMBER = new Set(['sha', 'md', 'utf', 'iso', 'rfc', 'aes', 'rsa', 'hs', 'rs', 'es', 'ed', 'auth', 'oauth', 'http', 'https', 'ipv', 'base',
  'argon', 'bcrypt', 'scrypt', 'pbkdf', 'node', 'python', 'py', 'java', 'jdk', 'jre', 'php', 'ruby', 'go', 'ios', 'android', 'chrome', 'firefox',
  'safari', 'windows', 'win', 'ubuntu', 'debian', 'macos', 'html', 'css', 'mp', 'web', 'net', 'sql', 'tls', 'ssl', 'ssh', 'api', 'app', 'gen',
  'rev', 'ver', 'version', 'build', 'step', 'phase', 'test', 'case', 'page', 'line', 'port', 'issue', 'ticket', 'pr', 'task', 'sprint',
  'release', 'chapter', 'section', 'figure', 'table', 'level', 'tier', 'type', 'mode', 'plan', 'option', 'round', 'day', 'week', 'month',
  'year', 'quarter', 'q', 'h', 's', 'ec', 'k', 'x', 'v', 'log', 'neo', 'route', 'react', 'vue', 'angular', 'dotnet', 'core', 'gpt', 'model',
  'curve', 'secp', 'int', 'uint', 'bigint', 'float', 'bit', 'byte', 'vec', 'vector', 'mat', 'matrix', 'point', 'rgb', 'a', 'b', 'c', 'd', 'e', 'i', 'l', 'm', 'p', 't', 'u', 'w']);
const isAName = (piece) => { const m = piece.match(/^([A-Za-z]+)\d{1,5}[a-z]{0,2}$/); return Boolean(m) && TAKES_A_NUMBER.has(m[1].toLowerCase()); };

// A class name ends in a word that code uses: OrderSync3Api, Bucket4jLimiter, Lock2Manager,
// PasswordPolicy2024. (Not "Login", "Admin", "Test" or "Pass": people end passwords in those.)
const CODE_WORDS = new Set(['api', 'manager', 'limiter', 'policy', 'handler', 'service', 'client', 'controller', 'guard', 'provider', 'factory',
  'repository', 'repo', 'config', 'job', 'worker', 'middleware', 'router', 'schema', 'dto', 'request', 'response', 'listener', 'adapter',
  'builder', 'parser', 'validator', 'exception', 'error', 'impl', 'interface', 'module', 'plugin', 'component', 'screen', 'form', 'helper',
  'utils', 'util', 'store', 'array', 'buffer', 'stream', 'logger', 'hook', 'context', 'reducer', 'sheet', 'spec', 'model', 'entity', 'mapper',
  'resolver', 'serializer', 'migration', 'seeder', 'command', 'query', 'event', 'queue', 'cache', 'engine', 'runner', 'driver', 'wrapper',
  'proxy', 'gateway', 'fixture', 'verifier', 'saga', 'server', 'session', 'scheduler', 'dispatcher', 'executor', 'processor', 'generator',
  'iterator', 'observer', 'subscriber', 'publisher', 'consumer', 'producer', 'monitor', 'tracker', 'checker', 'loader', 'renderer',
  'formatter', 'converter', 'encoder', 'decoder', 'transformer', 'connector', 'connection', 'registry', 'container', 'interceptor',
  'strategy', 'decorator', 'facade', 'exporter', 'importer', 'notifier', 'mailer', 'sender', 'receiver', 'signer', 'hasher', 'tokenizer',
  'authenticator', 'authorizer', 'backend', 'frontend', 'endpoint', 'widget', 'dialog', 'modal', 'payload', 'webhook', 'cron', 'daemon']);
function isAClassName(word) {
  if (!/^[A-Za-z][A-Za-z0-9]*$/.test(word)) return false;
  const pieces = word.split(/(?<=[a-z0-9])(?=[A-Z])/);
  return pieces.length >= 2 && CODE_WORDS.has(pieces[pieces.length - 1].replace(/\d+$/, '').toLowerCase());
}

// Does a word look like a value someone chose or copied, rather than a name?
//   - it is six characters or more;
//   - it has a symbol inside it (Sunny!Day2024), or mixes letters and digits;
//   - it is not written all in lower case (an identifier, a branch, a slug) or all in
//     capitals (HMAC-SHA256, PR-4521), unless letters and digits switch the way they do in
//     a generated token (see looksMadeUp);
//   - joined words need two words before their number (Orchid-Lamp-404, not Release-2026);
//   - in a CamelCase word the digits must not belong to a name (Velvet77Moon, not
//     loginV2Handler or Http2Server), and the word must not end like a class (Lock2Manager).
function looksLikeASecretValue(word) {
  if (word.length < 6) return false;
  // A symbol with letters or digits on both sides of it: not the "=" that ends `API_KEY=`.
  if (/[A-Za-z0-9][!@#$%^&*+=~]+[A-Za-z0-9]/.test(word)) return true;
  if (!/[A-Za-z]/.test(word) || !/\d/.test(word)) return false;
  if (looksMadeUp(word)) return true;
  if (/^[a-z0-9_-]+$/.test(word) || /^[A-Z0-9_-]+$/.test(word)) return false;
  if (isAClassName(word)) return false;
  // One digit, at the very end of one unbroken word: RateLimiter2, SessionStore2. A class
  // with a number, not a value. (Not Granite_Moss_3 or Plum-Kettle-7: words joined by "_"
  // or "-" are looked at part by part below, and an identifier among them is known by the
  // project, see knownHere().)
  if (/^[A-Za-z]+\d$/.test(word)) return false;
  const parts = word.split(/[-_]+/);
  if (parts.length > 1 && parts.every((part) => /^[A-Za-z]+$/.test(part) || /^\d+$/.test(part))) return parts.filter((part) => /^[A-Za-z]+$/.test(part)).length >= 2;
  const pieces = parts.flatMap((part) => part.split(/(?<=[a-z0-9])(?=[A-Z])/));
  return pieces.some((piece) => /\d/.test(piece) && !isAName(piece));
}

// `known` are words the project's own rule text already uses: names here, whatever they look like.
// A word joined by underscores (User_Service_2) is an identifier when the project has it:
// it is a file or a folder, or it stands in one of the project's files on a line that
// does not name a secret. The same "unless the project knows it" as for a passphrase in
// lower case (see phraseIsKnown); a word the project does not have is a value.
// Written all in capitals it is how variables are named (DB_PASSWORD_2), and a passphrase
// can be written that way too (GRANITE_MOSS_3): the project decides here as well. A
// variable's name is known where the code reads it, where a config refers to it, and on
// the left of "=" in the project's env files (only the names are read there). And it is a
// name by the way it is written: $NAME, ${NAME}, NAME=.
const AN_IDENTIFIER = /^[A-Za-z][A-Za-z0-9]*(?:_[A-Za-z0-9]+)+$/;
const IN_CAPITALS = /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+$/;
const inCapitalsWithADigit = (word) => IN_CAPITALS.test(word) && /\d/.test(word);
function knownHere(word, known) {
  if (!known) return false;
  if (known.has(word)) return true;
  if (!AN_IDENTIFIER.test(word) || !known.projectDir) return false;
  try {
    const dir = known.projectDir;
    return namesOf(dir).whole.has(word) || envNamesOf(dir).has(word) || standsInAFile(dir, word);
  } catch { return false; }
}

function valuesInSentencesAboutASecret(text, known) {
  // (Sentences end at a full stop, "!" or "?" followed by a space: not inside "River!Stone2021".)
  return text.split(/(?<=[.!?]\s)|(?<=\n)/).map((whole) => {
    let sentence = whole;
    if (!aboutASecret(sentence)) return typedValues(sentence, known);
    sentence = rightAfterTyped(sentence, known);
    // A URL with a long random part in its path or query (a signed link, a hook of some
    // other service) goes as a whole.
    // (So does one that already lost a part: what is left of a secret URL says where it led.)
    const withoutSecretUrls = sentence.replace(/https?:\/\/(?:\[removed\]|[^\s"'`<>)[\]])*(?:\[removed\]|[^\s"'`<>)[\].,;:!?])/gi, (url) => {
      if (url.includes(MARK)) return MARK;
      const rest = url.replace(/^https?:\/\/[^\/?#]+/i, '');
      return rest.split(/[\/?&=#.:_-]+/).some((part) => part.length >= 20 && /[A-Za-z]/.test(part) && /\d/.test(part)) ? MARK : url;
    });
    // Whole words only, and not part of a path, a file name, a URL or a version.
    return outsideLinks(withoutSecretUrls, (piece) => piece.replace(/(^|[^A-Za-z0-9_\/.-])([A-Za-z0-9][A-Za-z0-9_!@#$%^&*+=~-]{5,})(?![A-Za-z0-9_-]|\/|\.[A-Za-z0-9])/g, (all, before, found) => {
      // What ends the sentence is not part of the word.
      const tail = (found.match(/[!?]+$/) || [''])[0];
      const whole = found.slice(0, found.length - tail.length);
      // `NAME=value`: the name stays, the value is what is looked at.
      const assigned = whole.match(/^([A-Za-z_][A-Za-z0-9_]*=)(.*)$/);
      const name = assigned ? assigned[1] : '';
      const word = assigned ? assigned[2] : whole;
      // (A reference is a name: $NAME, ${NAME}, {NAME}.)
      const aValue = looksLikeASecretValue(word) || (inCapitalsWithADigit(word) && !/[${]/.test(before));
      return aValue && !knownHere(word, known) ? `${before}${name}${MARK}${tail}` : all;
    }));
  }).join('');
}

// What someone typed, entered, dialled or pasted is often a secret, whatever the sentence
// is about: "I typed Harbor9Maple+ at the sudo prompt", "what I entered at the console was
// Juniper_Crate40", "you punch in 4R8T2W". Two things go:
//   - the word right after the verb, when it has a letter and a digit in it and is not a
//     name that takes a number or a commit: also one written all in lower case or all in
//     capitals ("entered heron4-fern-ladle", "marca C4T9R2");
//   - any word that looks like a value, anywhere in a sentence in which a person typed,
//     entered, keyed in, punched in or dialled something.
// These are everyday words in programming too, so they count only where someone did it: a
// person before the verb ("I typed", "we just keyed in", "you punch in"), or the verb at
// the start of the sentence or the clause ("Typed ... at the prompt", "..., typed ...").
// "A typed Uint8Array", "values entered by the user", "the primary key in users_v2" and
// "dial retries down" are not that. Neither is "I typed npm run build".
const SOMEONE = '(?:I|we|you|he|she|they|someone|somebody|nobody|everyone)';
const DID_TYPE = '(?:typed|entered|keyed in|punched in|dial(?:l)?ed)';
const DOES_TYPE = '(?:punch(?:es)? in|keys? in|dials?)';
const A_FEW_WORDS = '(?:(?:just|then|always|also|still|have|had|simply)\\s+){0,2}';
const A_PERSON_TYPED = `\\b${SOMEONE}\\s+${A_FEW_WORDS}(?:${DID_TYPE}|${DOES_TYPE})`;
const A_PERSON_PASTED = `\\b${SOMEONE}\\s+${A_FEW_WORDS}pasted`;
const TYPED_AT_THE_START = `(?:^|[,;:]\\s|\\band\\s|\\bthen\\s)\\s*(?:${DID_TYPE}|pasted)(?!\\s+by\\b)`;
const TYPED_ELSEWHERE = ['marca', 'marqué', 'teclea', 'tecleé', 'tapez', 'saisis', 'tippe', 'getippt', 'eingegeben', 'digita', 'digitato',
  'inserisci', 'digite', 'digitei', 'wpisz', 'wpisałem', 'toets', 'getypt'];
const A_WORD = '([A-Za-z0-9][A-Za-z0-9_!@#$%^&*+=~-]{5,})(?![A-Za-z0-9_-]|\\/|\\.[A-Za-z0-9])';
const RIGHT_AFTER_TYPED = new RegExp(`((?:${A_PERSON_TYPED}|${A_PERSON_PASTED}|${TYPED_AT_THE_START}|(?<![\\p{L}\\p{N}])(?:${TYPED_ELSEWHERE.join('|')}))\\s+)${A_WORD}`, 'giu');
const SAYS_TYPED = new RegExp(A_PERSON_TYPED, 'i');
const typedRightAfter = (word) => looksLikeASecretValue(word)
  || (/[A-Za-z]/.test(word) && /\d/.test(word) && !isAName(word) && !A_SHORT_HASH.test(word) && !/^v?\d+(?:[._-]\d+)*$/i.test(word));

function rightAfterTyped(sentence, known) {
  return sentence.replace(RIGHT_AFTER_TYPED, (all, verb, found) => {
    const tail = (found.match(/[!?]+$/) || [''])[0];
    const word = found.slice(0, found.length - tail.length);
    return typedRightAfter(word) && !(known && known.has(word)) ? `${verb}${MARK}${tail}` : all;
  });
}

function typedValues(sentence, known) {
  const isKnown = (word) => knownHere(word, known);
  const out = rightAfterTyped(sentence, known);
  if (!SAYS_TYPED.test(out)) return out;
  return out.replace(new RegExp(`(^|[^A-Za-z0-9_\\/.-])${A_WORD}`, 'g'), (all, before, found) => {
    const tail = (found.match(/[!?]+$/) || [''])[0];
    const word = found.slice(0, found.length - tail.length);
    const aValue = looksLikeASecretValue(word) || (inCapitalsWithADigit(word) && !/[${]/.test(before));
    return aValue && !isKnown(word) ? `${before}${MARK}${tail}` : all;
  });
}

// "staging creds are admin / Plum-Kettle-71", "the login is root:Kestrel7Wing": a pair. The
// second half goes whatever it looks like; the first stays when it is an everyday account
// name. Not "login is email/password based": a word for a kind of secret is not a value.
// Not "fix/login-401-retry2 ... is host:8443" either: a branch name, and a host with its port.
const A_PAIR = /(?<![\w\/.-])((?:creds|credentials?|logins?|log-?in details|account details)\b(?![-_\/])(?:[^.;!?\n]{0,40}?\b(?:are|is|was|were)\s+|\s*[:=–-]\s*))([^\s\/,;:|]{2,})(\s*[\/:|]\s*)([^\s,;]{3,})/gi;
const A_KIND_OF_SECRET = /^(pass(word|wd|phrase|code)?s?|pw|pwd|pin|tokens?|keys?|secrets?|otp|sso|oauth\d?|ldap|saml|2fa|mfa|based|only|required|optional)$/i;

// After "is", "was" or ":" a value has a letter or a digit in it (not the `**` of Markdown
// after "Secrets:") and a digit, a symbol, mixed case, or three joined parts.
const looksLikeAValue = (v) => /[A-Za-z0-9]/.test(v) && (/\d/.test(v) || /[!@#$%^&*+~]/.test(v) || /[a-z][A-Z]/.test(v) || (v.match(/[-_]/g) || []).length >= 2);

function saidInWords(text, known) {
  let out = text.replace(SAID_AFTER, (all, lead, link, value, next) => {
    const quote = /^[`"']/.test(value) ? value[0] : '';
    const inner = quote ? value.slice(1, -1) : value;
    if (inner.includes(MARK)) return all;
    // A reference to a variable or a placeholder is not a value: $DB_PASSWORD, ${TOKEN}, <your key>.
    // Neither is a pattern with placeholders in it: sess:{userId}:{deviceId}, user:<id>:profile.
    if (/^[$<{]/.test(inner) || /\{[\w.]+\}|<[\w.]+>|%[sd]\b/.test(inner)) return all;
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
  // "use RS256 for signing tokens", "use Argon2id for password hashing": the name of an
  // algorithm, or secrets in the plural after "for", say how it is done, not what the secret is.
  out = out.replace(SAID_TYPED, (all, verb, value, rest) => {
    if (!looksLikeAValue(value) || value.includes(MARK) || value.includes('/')) return all;
    if (isAName(value) || isAClassName(value) || /^\s+for\s+(?!(?:the|my|our|a|its)\b).*(?:tokens|keys|passwords|secrets|codes)$/i.test(rest)) return all;
    return `${verb}${MARK}${rest}`;
  });
  out = out.replace(A_PAIR, (all, lead, user, between, pass) => {
    const tail = (pass.match(/[.!?)]+$/) || [''])[0];
    const value = pass.slice(0, pass.length - tail.length);
    if (A_KIND_OF_SECRET.test(value) || A_KIND_OF_SECRET.test(user) || value.includes(MARK) || !value) return all;
    // A host and its port are not a pair: "the server is app-03.example.com:8443".
    if (between.trim() === ':' && /\.[a-z]{2,}$/i.test(user) && /^\d{2,5}$/.test(value)) return all;
    const first = EVERYDAY_USERS.has(user.toLowerCase()) || user.includes(MARK) ? user : MARK;
    return `${lead}${first}${between}${MARK}${tail}`;
  });
  return valuesInSentencesAboutASecret(out, known);
}

// A secret inside a URL, whatever the sentence around it is about:
//   - the value of a parameter, in the query or the fragment, that is named like a secret
//     (sig, token, key, ...), or that is made up whatever its name (#inv=Rk4Tq9Bz2Wd7);
//   - a hook URL (.../hooks/..., .../webhook/...) with a made-up part: the whole URL;
//   - a path part of sixteen characters or more that mixes upper case, lower case and
//     digits the way a generated token does (a share link): the whole URL.
// A commit link, a docs link and a search URL stay as they are.
const SECRET_PARAM = /([?&#](?:[\w.-]*(?:token|secret|password|passwd|signature)[\w.-]*|sig|key|apikey|api_key|pwd|pass|auth|otp)=)([^&#]{4,})/gi;
function secretsInUrls(text) {
  return text.replace(/https?:\/\/[^\s"'`<>)\]]*[^\s"'`<>)\].,;:!?]/gi, (url) => {
    const rest = url.replace(/^https?:\/\/[^\/?#]+/i, '');
    const path = rest.split(/[?#]/)[0];
    const generated = (part) => part.length >= 16 && /[a-z]/.test(part) && /[A-Z]/.test(part) && /\d/.test(part) && switches(part) >= 4;
    const madeUp = (part) => part.length >= 12 && /[A-Za-z]/.test(part) && /\d/.test(part) && switches(part) >= 3 && !A_SHORT_HASH.test(part);
    const parts = path.split('/').filter(Boolean);
    if (parts.some(generated) || parts.some((part) => secretByShape(part))) return MARK;
    if (/\/(?:hooks?|webhooks?)\//i.test(path) && parts.some(madeUp)) return MARK;
    return url.replace(SECRET_PARAM, (all, name, value) => (value.startsWith(MARK.slice(0, -1)) ? all : `${name}${MARK}`))
      .replace(/([?&#][\w.-]+=)([A-Za-z0-9_-]{12,})(?=$|[&#])/g, (all, name, value) => ((/[a-z]/.test(value) && /[A-Z]/.test(value) && /\d/.test(value) && switches(value) >= 3) || secretByShape(value) ? `${name}${MARK}` : all));
  });
}

// A secret in a pasted command or header: `curl -u user:pass`, `--password value`,
// `--token=value`, `X-Api-Key: value`, and the password flag of everyday tools
// (`redis-cli -a value`, `sshpass -p value`, `mysql -pvalue`, `docker login -p value`).
// A reference to a variable ($DB_PASSWORD) is not one, and neither is a port (`ssh -p 2222`).
const A_FLAG_VALUE = '([^\\s"\'`$<{-][^\\s"\'`]*)';
const PASSWORD_FLAGS = [
  new RegExp(`(\\bredis-cli\\b[^\\n|;&]*?\\s(?:-a|--pass)\\s+)${A_FLAG_VALUE}`, 'g'),
  new RegExp(`(\\bsshpass\\s+-p\\s*)${A_FLAG_VALUE}`, 'g'),
  new RegExp(`(\\b(?:docker|podman|nerdctl|buildah|skopeo|helm registry)\\s+login\\b[^\\n|;&]*?\\s-p\\s+)${A_FLAG_VALUE}`, 'g'),
  new RegExp(`(\\b(?:mysql|mysqldump|mysqladmin|mariadb|mariadb-dump)\\b[^\\n|;&]*?\\s-p)${A_FLAG_VALUE}`, 'g'),
];
function secretsInCommands(text) {
  let out = text.replace(/((?:^|\s)(?:-u|--user)\s+[^\s:$<{]+:)([^\s"'`$<{][^\s"'`]*)/g, `$1${MARK}`);
  out = out.replace(/(--(?:password|passwd|pass|token|secret|api-key|apikey|auth-token|access-token|client-secret|private-key))(=|\s+)([^\s"'`$<{-][^\s"'`]*)/gi,
    (all, flag, between, value) => (between === '=' || looksLikeAValue(value) ? `${flag}${between}${MARK}` : all));
  out = out.replace(/((?:X-[\w-]*(?:Key|Token|Secret|Auth|Signature)[\w-]*|Api-Key|Private-Token)\s*:\s*)([^\s"'`$<{][^\s"'`]*)/gi,
    (all, name, value) => (looksLikeAValue(value) ? `${name}${MARK}` : all));
  for (const flag of PASSWORD_FLAGS) out = out.replace(flag, (all, lead, value) => (value.startsWith(MARK) ? all : `${lead}${MARK}`));
  return out;
}

// A code written in groups of capitals and digits, three groups or more, of which at least
// two mix letters and digits: a recovery code, a licence key (9TR4-KW2X-7MZ1). Not a UUID,
// a date with a number, or a part number of two groups.
// The same in mixed case, as an invite link has it (k4Wm-8pZt-2RbN): there a group counts
// when its digit is not simply a number after a name (Java17-Node18-Ruby3 stays).
function codesInGroups(text) {
  const inCapitals = text.replace(/(?<![A-Za-z0-9-])[A-Z0-9]{4,6}(?:-[A-Z0-9]{4,6}){2,5}(?![A-Za-z0-9-])/g, (code) => {
    const mixed = code.split('-').filter((group) => /[A-Z]/.test(group) && /\d/.test(group)).length;
    return mixed >= 2 && !A_UUID.test(code) ? MARK : code;
  });
  return inCapitals.replace(/(?<![A-Za-z0-9-])[A-Za-z0-9]{4,6}(?:-[A-Za-z0-9]{4,6}){2,5}(?![A-Za-z0-9-])/g, (code) => {
    if (!/[a-z]/.test(code) || !/[A-Z]/.test(code) || A_UUID.test(code)) return code;
    const mixed = code.split('-').filter((group) => /[A-Za-z]/.test(group) && /\d/.test(group) && !/^[A-Za-z]+\d+$/.test(group)).length;
    return mixed >= 2 ? MARK : code;
  });
}

// Some words are secrets by their shape alone, whatever the sentence says:
//   - a generated token: ten characters or more of upper case, lower case and digits, in
//     which letters and digits take turns five times or more (rnr-4Tq8Zx2Lm6);
//   - a password with a symbol inside it, upper case, lower case and a digit (Harbor+Mist42);
//   - a run of eighteen or more hex characters with letters and digits in it (a key, a seed;
//     a commit is written with 7 to 16 or with all 40, and those 40 already go as a long run).
// Names do not look like this: Int32Array, Argon2idHasher, X509v3Cert, UUIDv7, a+b, C++17.
const turns = (word) => word.split('').filter((c, i) => i > 0 && /\d/.test(c) !== /\d/.test(word[i - 1])).length;
function secretByShape(word) {
  if (word.length < 8 || word.includes(MARK)) return false;
  if (/^[0-9a-f]{18,}$/i.test(word) && /[a-f]/i.test(word) && /\d/.test(word)) return true;
  if (!/[a-z]/.test(word) || !/[A-Z]/.test(word) || !/\d/.test(word)) return false;
  if (/[A-Za-z0-9][!#$%^&*+~]+[A-Za-z0-9]/.test(word)) return true;
  return word.split(/[-_]+/).some((part) => part.length >= 10 && /^[A-Za-z0-9]+$/.test(part) && /[a-z]/.test(part) && /[A-Z]/.test(part) && turns(part) >= 5);
}

// Text outside the links in it: a link without credentials is not a value, and what is
// secret inside a link is for secretsInUrls.
const A_LINK = /(https?:\/\/[^\s"'`<>)\]]*[^\s"'`<>)\].,;:!?])/i;
const outsideLinks = (text, change) => text.split(A_LINK).map((piece, i) => (i % 2 ? piece : change(piece))).join('');

function secretsByShape(text, known) {
  return outsideLinks(text, (piece) => piece.replace(/(^|[^A-Za-z0-9_\/.-])([A-Za-z0-9][A-Za-z0-9_!#$%^&*+~-]{7,})(?![A-Za-z0-9_-]|\/|\.[A-Za-z0-9])/g, (all, before, found) => {
    const tail = (found.match(/[!?]+$/) || [''])[0];
    const word = found.slice(0, found.length - tail.length);
    return secretByShape(word) && !(known && known.has(word)) ? `${before}${MARK}${tail}` : all;
  }));
}

// A passphrase written all in lower case: words and a number joined by "-" or "_"
// (marble-comet-58, pebble_mango_7_drift). By its shape it is a branch, a slug or a host
// name, so shape cannot decide. What decides is whether the word is known:
//   - every word in it (three letters or more) is an everyday tech word, a word of the
//     project's own rule text, or a word of its file, folder, branch and tag names;
//   - or the word itself is known: it stands in the project's record, is the name of a
//     file, a folder, a branch or a tag, or stands in one of the project's files on a line
//     that does not name a secret ("POSTGRES_PASSWORD: marble-comet-58" teaches nothing).
// An unknown one goes, wherever it stands. The project is only asked when the cheap
// checks do not settle it, within a fixed budget, and nothing of it is kept.
// Words joined by dots are left alone: they are host names, file names and settings.
const EVERYDAY_TECH_WORDS = new Set(`
  prod production dev devel development staging stage stg test tests testing uat demo preview sandbox local localhost int
  integration perf load canary nightly live internal external public private
  build builds builder agent agents runner runners worker workers node nodes host hosts server servers srv database dbs sql
  cache queue broker redis postgres postgresql mysql maria mariadb mongo mongodb kafka rabbit rabbitmq elastic elasticsearch
  search api apis app apps web www cdn proxy gateway vpn vpc nat dns cluster pod pods svc service services job jobs cron task
  tasks batch lambda function func edge origin backend frontend front back mobile ios android desktop client admin portal
  dashboard console panel site sites store shop bucket buckets storage volume disk backup backups replica replicas primary
  secondary master main slave leader follower reader writer read write shard zone region rack bastion jump jumphost relay
  mail smtp imap ftp sftp ssh ldap ingress egress router switch firewall monitor monitoring metrics logs log logging trace
  tracing alert alerts grafana prometheus kibana sentry jenkins gitlab github bitbucket docker kube kubernetes helm terraform
  ansible vault consul nginx apache haproxy envoy istio
  west east north south central northeast northwest southeast southwest aws gcp azure cloud europe america asia global
  release releases hotfix feature feat fix bugfix patch beta alpha lts stable latest next current old new legacy version ver
  sprint milestone quarter week day month year rewrite refactor cleanup upgrade update migrate migration migrations rollout
  rollback freeze launch review notes plan
  alpine ubuntu debian centos rhel fedora slim bullseye bookworm buster jammy focal noble linux gnu musl amd arm aarch darwin
  win windows macos mac osx bsd unknown
  nodejs python ruby java php golang rust dotnet deno bun npm pnpm yarn pip poetry gem cargo maven gradle composer webpack
  vite babel eslint prettier jest mocha pytest phpunit rspec junit cypress playwright selenium chrome chromium firefox safari
  react vue angular svelte nuxt express django flask rails laravel symfony spring fastapi graphql rest grpc http https tcp udp
  tls ssl json xml yaml yml csv html css scss sass typescript javascript bash shell
  auth login logout signup signin oauth sso token session user users account accounts profile order orders payment payments
  pay billing invoice invoices checkout cart catalog product products inventory shipping customer customers email
  notification notifications sms push report reports export import sync restore upload download file files image images
  media video audio doc docs data config configs settings core common shared utils util lib libs src pkg cmd bin scripts
  tools infra ops devops platform base module modules plugin plugins theme
  unit smoke regression stress bench benchmark fixture fixtures mock stub spec suite case flaky retry retries timeout
  blue green red one two first second tmp temp draft wip poc mvp sample example hello world foo bar baz
  claude sonnet opus haiku fable gpt gemini llama mistral turbo mini pro flash model precedent
  min mins sec secs minute hour daily weekly monthly
  deploy deployment run start stop restart install setup init clean lint format check compile bundle publish serve watch debug
  the and for with from into onto over under until till after before since when while where what which who how why not
  never always only also just still then than that this these those there here are was were has have had will would can
  could should must may might does did done use used using per via any all each every some none both more most less least
  other same such own out off down about above below between through during again once
`.split(/\s+/).filter(Boolean));
// (The last three lines: what scripts do, and the small words that slugs and ids are joined with.)
const isEveryday = (word) => EVERYDAY_TECH_WORDS.has(word) || (word.endsWith('s') && EVERYDAY_TECH_WORDS.has(word.slice(0, -1)));

const A_PHRASE = /^[a-z0-9]+(?:[-_][a-z0-9]+){2,}$/;
const wordsIn = (word) => word.toLowerCase().match(/[a-z]{3,}/g) || [];
// Two words or more and a digit: build-agent-04 and marble-comet-58, not eu-west-1 or 2026-12-08.
const isALowercasePhrase = (word) => A_PHRASE.test(word) && /\d/.test(word) && new Set(wordsIn(word)).size >= 2;

// What the project's names and files know. Kept in memory for this process only.
const SKIPPED_FOLDERS = new Set(['.git', 'node_modules', 'vendor', 'dist', 'build', 'target', '.venv', 'venv', '__pycache__', '.next', '.cache', 'coverage']);
const NAMED_LIKE_A_SECRET = /(^|\/)\.env|secret|credential|passw|htpasswd|\.netrc|id_rsa|id_ed25519|\.(?:pem|key|p12|pfx|jks|keystore)$/i;
const NOT_TEXT = /\.(?:png|jpe?g|gif|webp|ico|pdf|zip|gz|tgz|bz2|xz|7z|jar|war|class|so|dylib|dll|exe|bin|woff2?|ttf|eot|otf|mp[34]|mov|avi|wav|sqlite3?|db|lock|min\.js|map)$/i;
const NAMES_A_SECRET_ON_THE_LINE = /pass(?:word|wd|phrase|code)?|pwd|secret|token|api[_-]?key|private[_-]?key|credential|\bpin\b/i;
const MOST_NAMES = 20000;
const MOST_FILES = 2000;
const MOST_BYTES_A_FILE = 256 * 1024;
const MOST_BYTES = 8 * 1024 * 1024;
const projects = new Map();

function gitLines(dir, args) {
  try {
    return execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 4000, maxBuffer: 32 * 1024 * 1024 }).split('\0').join('\n').split('\n').filter(Boolean);
  } catch { return null; }
}

function walked(dir) {
  const out = [];
  const walk = (folder, depth) => {
    if (depth > 6 || out.length >= MOST_NAMES) return;
    let entries = [];
    try { entries = fs.readdirSync(path.join(dir, folder), { withFileTypes: true }); } catch { return; }
    for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const rel = folder ? `${folder}/${entry.name}` : entry.name;
      if (entry.isDirectory()) { if (!SKIPPED_FOLDERS.has(entry.name)) walk(rel, depth + 1); } else if (entry.isFile()) out.push(rel);
      if (out.length >= MOST_NAMES) return;
    }
  };
  walk('', 0);
  return out;
}

function projectKnowledge(dir) {
  if (projects.has(dir)) return projects.get(dir);
  const knowledge = { names: null, texts: null, envNames: null, asked: new Map() };
  projects.set(dir, knowledge);
  return knowledge;
}

// The names of the project: its files and folders, branches and tags. Whole, and as words.
function namesOf(dir) {
  const knowledge = projectKnowledge(dir);
  if (knowledge.names) return knowledge.names;
  const whole = new Set();
  const words = new Set();
  let files = [];
  try {
    if (fs.statSync(dir).isDirectory()) files = (gitLines(dir, ['ls-files', '-co', '--exclude-standard', '-z']) || walked(dir)).sort().slice(0, MOST_NAMES);
  } catch { files = []; }
  const refs = files.length || fs.existsSync(path.join(dir, '.git')) ? (gitLines(dir, ['for-each-ref', '--format=%(refname:short)', 'refs/heads', 'refs/remotes', 'refs/tags']) || []).slice(0, 2000) : [];
  for (const name of [...files, ...refs]) {
    if (name.startsWith('.claude/memory/')) continue;
    for (const part of name.split('/')) {
      whole.add(part);
      whole.add(part.replace(/\.[A-Za-z0-9]+$/, ''));
      for (const word of wordsIn(part)) words.add(word);
    }
  }
  for (const ref of refs) whole.add(ref);
  knowledge.names = { whole, words, files };
  return knowledge.names;
}

// The names (never the values) on the left of "=" in the project's env files.
function envNamesOf(dir) {
  const knowledge = projectKnowledge(dir);
  if (!knowledge.envNames) {
    knowledge.envNames = new Set();
    for (const file of findEnvFiles(dir)) {
      try { for (const [name] of parseEnvFile(fs.readFileSync(file, 'utf8'))) knowledge.envNames.add(name); } catch { /* unreadable: knows nothing */ }
    }
  }
  return knowledge.envNames;
}

// Does the word stand in one of the project's files, on a line that does not name a
// secret? Or as a reference, which is a name on any line: $WORD, ${WORD}, env.WORD.
function standsInAFile(dir, word) {
  const knowledge = projectKnowledge(dir);
  if (knowledge.asked.has(word)) return knowledge.asked.get(word);
  if (!knowledge.texts) {
    knowledge.texts = [];
    let bytes = 0;
    for (const rel of namesOf(dir).files) {
      if (knowledge.texts.length >= MOST_FILES || bytes >= MOST_BYTES) break;
      if (rel.startsWith('.claude/') || NAMED_LIKE_A_SECRET.test(rel) || NOT_TEXT.test(rel)) continue;
      try {
        const file = path.join(dir, rel);
        const size = fs.statSync(file).size;
        if (!size || size > MOST_BYTES_A_FILE) continue;
        const text = fs.readFileSync(file, 'utf8');
        if (text.includes('\0')) continue;
        bytes += size;
        knowledge.texts.push(text);
      } catch { /* a file that cannot be read knows nothing */ }
    }
  }
  let found = false;
  for (const text of knowledge.texts) {
    for (let at = text.indexOf(word); at !== -1 && !found; at = text.indexOf(word, at + word.length)) {
      const before = text[at - 1] || ' ';
      const after = text[at + word.length] || ' ';
      if (/[A-Za-z0-9_-]/.test(before) || /[A-Za-z0-9_-]/.test(after)) continue;
      const line = text.slice(text.lastIndexOf('\n', at) + 1, (text.indexOf('\n', at) + 1 || text.length + 1) - 1);
      if (/[${.]/.test(before) || !NAMES_A_SECRET_ON_THE_LINE.test(line.split(word).join(' '))) found = true;
    }
    if (found) break;
  }
  knowledge.asked.set(word, found);
  return found;
}

// `known` is what projectWords() returns: the words of the project's rule text, with the
// project's folder on it. Without it only the everyday words count.
function phraseIsKnown(word, known) {
  try {
    if (known && known.has(word)) return true;
    const unknown = wordsIn(word).filter((part) => !isEveryday(part) && !(known && known.parts && known.parts.has(part)));
    if (!unknown.length) return true;
    const dir = known && known.projectDir;
    if (!dir) return false;
    // A record's id: its file is there (looked up now, since the record may be a moment old).
    if (fs.existsSync(path.join(dir, '.claude', 'memory', `${word}.md`))) return true;
    const names = namesOf(dir);
    if (names.whole.has(word) || unknown.every((part) => names.words.has(part))) return true;
    return standsInAFile(dir, word);
  } catch { return false; }
}

// A name is also known by how it is said. People introduce a name with its kind and a
// passphrase with what is done with it (entered, typed, given, wanted, used with). So a
// lowercase phrase is a name when, somewhere in the text at hand,
//   - its kind stands right before or right after it: "the branch X", "the X branch",
//     "queue X", "bucket X", "die Datenbank X";
//   - it stands where a command takes a name: "npm run X", "run X", "ssh into X";
//   - or it is written the way tests are named: test_...
// It is then a name everywhere in that text: a rule that says "never run `npm run X`"
// keeps X in its pattern too. Not a kind: "key", "pass", "account", "user", "network",
// and nothing joined by "is" ("the database is X" may follow "the password for"). And
// none of this in a sentence that speaks of a secret or of something a person typed.
const KINDS = ['branch', 'tag', 'release', 'host', 'hostname', 'server', 'machine', 'box', 'vm', 'instance', 'cluster', 'namespace', 'container',
  'image', 'pod', 'service', 'queue', 'topic', 'stream', 'bucket', 'database', 'db', 'table', 'schema', 'collection', 'flag', 'script', 'job',
  'pipeline', 'workflow', 'package', 'module', 'library', 'plugin', 'repo', 'repository', 'environment', 'env', 'region', 'zone', 'suite',
  'fixture', 'migration', 'chart', 'lambda'];
const KINDS_ELSEWHERE = ['datenbank', 'skript', 'zweig', 'paket', 'rechner', 'warteschlange', 'tabelle', 'branche', 'serveur', 'paquet', 'conteneur',
  'dépôt', 'rama', 'servidor', 'imagen', 'paquete', 'cola', 'contenedor', 'repositorio', 'tabla', 'imagem', 'pacote', 'fila', 'tabela',
  'repositório', 'immagine', 'pacchetto', 'coda', 'tabella', 'pakket', 'wachtrij', 'gałąź', 'serwer', 'obraz', 'pakiet', 'kolejka', 'skrypt'];
const KIND_BEFORE = new RegExp(`(?<![\\p{L}\\p{N}_-])(?:${[...KINDS, ...KINDS_ELSEWHERE].join('|')})(?:\\s+(?:named|called))?\\s+[\`"'(]?$`, 'iu');
const KIND_AFTER = new RegExp(`^[\`"')]?\\s+(?:${KINDS.join('|')})(?![\\p{L}\\p{N}_-])`, 'iu');
const COMMAND_BEFORE = /(?:(?<![\w-])(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?|(?<![\w-])run(?:s|ning)?\s+|(?<![\w-])ssh\s+(?:in)?to\s+|(?<![\w-])(?:merge|checkout|check out|rebase onto|deploy(?:s|ed)? to)\s+)[`"']?$/i;
const NAMED_LIKE_A_TEST = /^test_|_(?:test|spec)$/;
const A_PHRASE_IN_TEXT = /(^|[^A-Za-z0-9_\/.-])([a-z0-9]+(?:[-_][a-z0-9]+){2,})(?![A-Za-z0-9_-]|\/|\.[A-Za-z0-9])/g;

function namesSaidWithTheirKind(text) {
  const names = new Set();
  for (const sentence of String(text || '').split(/(?<=[.!?]\s)|(?<=\n)/)) {
    // Not in a sentence that speaks of a secret, and not where a person typed something:
    // there a word of this shape is what the sentence is about, however it is written
    // ("the login is admin with test_falcon_22_drift").
    if (aboutASecret(sentence) || SAYS_TYPED.test(sentence)) continue;
    for (const m of sentence.matchAll(A_PHRASE_IN_TEXT)) {
      const word = m[2];
      if (!isALowercasePhrase(word)) continue;
      const at = m.index + m[1].length;
      const lead = sentence.slice(Math.max(0, at - 48), at);
      const tail = sentence.slice(at + word.length, at + word.length + 32);
      if (NAMED_LIKE_A_TEST.test(word) || KIND_BEFORE.test(lead) || COMMAND_BEFORE.test(lead) || KIND_AFTER.test(tail)) names.add(word);
    }
  }
  return names;
}

function lowercasePhrases(text, known, taken) {
  const said = namesSaidWithTheirKind(text);
  return outsideLinks(text, (piece) => piece.replace(A_PHRASE_IN_TEXT, (all, before, word) => {
    if (!isALowercasePhrase(word) || said.has(word) || phraseIsKnown(word, known)) return all;
    if (taken) taken.push(word);
    return `${before}${MARK}`;
  }));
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

// What was removed is remembered, so that it is removed again wherever it comes back: in
// another text of this process (the values themselves, in memory only), and in a later
// process (a short hash of each, kept in the checkout's counters file; see usage.js).
// A secret is often removed because of the sentence it stands in ("log in with X"); said
// again without that sentence ("keep X out of scripts") it would otherwise pass.
const removedNow = new Set();
const hashOf = (value) => crypto.createHash('sha256').update(`precedent:${value}`).digest('hex').slice(0, 16);

// The words of a text as they could be said again: split at spaces, quotes and brackets,
// then also at the marks inside URLs and assignments, and the runs of parts of a joined
// word ("use-orchid-lamp-404" holds "orchid-lamp-404").
function wordsOf(text) {
  const found = new Set();
  for (const raw of String(text).split(/[\s"'`()\[\]<>,;]+/)) {
    const word = raw.replace(/[.!?:]+$/, '');
    if (!word) continue;
    found.add(word);
    for (const part of word.split(/[\/@:=?&|]+/)) if (part) found.add(part.replace(/[.!?]+$/, ''));
    const parts = word.split(/([-_])/);
    if (parts.length > 2 && parts.length <= 17) {
      for (let i = 0; i < parts.length; i += 2) for (let j = i + 2; j < parts.length; j += 2) found.add(parts.slice(i, j + 1).join(''));
    }
  }
  return found;
}
// Only what looks like a value is remembered, never an ordinary word: a digit or a symbol in it.
// And never a date or a part of one ("2026-12" out of "kiwi-drop-2026-12"): it would take the date out of everything written later.
const A_DATE = /^(?:(?:19|20)\d{2}[-_]\d{1,2}(?:[-_]\d{1,2})?|\d{1,2}[-_]\d{1,2})$/;
const worthRemembering = (value) => value.length >= 4 && value.length <= 200 && !value.includes(MARK) && !A_DATE.test(value) && (/\d/.test(value) || /[!@#$%^&*+~]/.test(value));
const takeOut = (text, value) => (value.length >= 6 ? text.split(value).join(MARK) : text.replace(alone(value), MARK));

// The hashes of what earlier processes removed in this project.
function rememberedIn(projectDir) {
  if (!projectDir) return new Set();
  try {
    const kept = JSON.parse(fs.readFileSync(path.join(projectDir, '.claude', 'memory', '.usage.json'), 'utf8')).removed;
    return new Set(Array.isArray(kept) ? kept : []);
  } catch { return new Set(); }
}
// The hashes of what this process removed: each value as it was, and in lower case (an id is lower case).
const removedHashes = () => [...removedNow].flatMap((value) => [hashOf(value), hashOf(value.toLowerCase())]);

// `known` (optional) are words that are names in this project: see projectWords().
// `remembered` (optional) are the hashes from rememberedIn().
function scrub(text, secrets, known, remembered) {
  const before = String(text);
  let out = before;
  for (const value of secrets || []) out = value.length >= 4 ? out.split(value).join(MARK) : out.replace(alone(value), MARK);
  for (const [shape, replacement] of SHAPES) out = out.replace(shape, replacement);
  out = codesInGroups(secretsInCommands(secretsInUrls(out)));
  out = saidInWords(out, known);
  out = secretsByShape(out, known);
  const phrases = [];
  out = lowercasePhrases(out, known, phrases);
  out = out.replace(LONG_RUN, (run) => (looksRandom(run) ? MARK : run));
  // What just went is remembered. Of a lowercase phrase only the whole: its parts are
  // ordinary words and numbers ("kettle-2027" out of "harbor-kettle-2027").
  if (out !== before) {
    for (const word of wordsOf(before)) {
      if (!worthRemembering(word) || out.includes(word)) continue;
      if (phrases.some((phrase) => phrase !== word && phrase.includes(word))) continue;
      removedNow.add(word);
    }
  }
  // ...and what went before, here or in an earlier process, goes again. Unless it is a
  // lowercase phrase that is known by now: the branch exists, the script was added.
  const knownByNow = (word) => isALowercasePhrase(word) && phraseIsKnown(word, known);
  for (const value of removedNow) if (out.includes(value) && !knownByNow(value)) out = takeOut(out, value);
  if (remembered && remembered.size) {
    for (const word of wordsOf(out)) {
      if (!worthRemembering(word) || knownByNow(word)) continue;
      if (remembered.has(hashOf(word)) || remembered.has(hashOf(word.toLowerCase()))) out = takeOut(out, word);
    }
  }
  return out;
}

// The second net, right before a file is written: every known secret and everything this
// process removed, looked for once more in the text as it will be written.
function lastCheck(text, secrets, known) {
  let out = String(text);
  for (const value of secrets || []) if (out.includes(value)) out = takeOut(out, value);
  for (const value of removedNow) if (out.includes(value) && !(isALowercasePhrase(value) && phraseIsKnown(value, known))) out = takeOut(out, value);
  return out;
}

// A scrub function for one project, for text that is about to be shortened or stored.
// Scrub first, shorten after: a secret cut in half no longer matches anything.
// `names` are words that are names by the person's own account: the branch or tag that a
// rule ends with ("until the kiwi-cart-2 branch is merged"), whether it exists yet or not.
function scrubberFor(projectDir, names = []) {
  const secrets = knownSecrets(projectDir, process.env);
  const known = names.length ? alsoKnowing(projectWords(projectDir), '', names) : projectWords(projectDir);
  const remembered = rememberedIn(projectDir);
  return (text) => scrub(text, secrets, known, remembered);
}

// The words the project's own rule text already uses (.claude/memory and .claude/rules):
// a word that stands in a rule from earlier is a name of this project, not a secret that
// was just said. Two kinds are collected: words that could be taken for a value, and
// lowercase phrases (ids, branches); and of every word its parts, for phraseIsKnown().
// The set carries the project's folder, so that the same knowledge is asked on every path.
function projectWords(projectDir) {
  const words = new Set();
  words.parts = new Set();
  words.projectDir = projectDir || '';
  if (!projectDir) return words;
  for (const dir of [path.join(projectDir, '.claude', 'memory'), path.join(projectDir, '.claude', 'rules')]) {
    let names = [];
    try { names = fs.readdirSync(dir).filter((name) => name.endsWith('.md')); } catch { continue; }
    for (const name of names.slice(0, 500)) {
      let text = '';
      try { text = fs.readFileSync(path.join(dir, name), 'utf8'); } catch { continue; }
      for (const m of text.matchAll(/[A-Za-z0-9][A-Za-z0-9_!@#$%^&*+=~-]{5,}/g)) {
        if (looksLikeASecretValue(m[0]) || isALowercasePhrase(m[0]) || inCapitalsWithADigit(m[0])) words.add(m[0]);
      }
      for (const part of wordsIn(text)) words.parts.add(part);
    }
  }
  return words;
}

// The same knowledge, and on top of it the words of one more text, and words that are
// known whole: for an id, which is made from its rule, and for the file a record is in.
function alsoKnowing(known, text, whole = []) {
  const more = new Set([...(known || []), ...whole]);
  more.parts = new Set([...((known && known.parts) || []), ...wordsIn(String(text || ''))]);
  more.projectDir = (known && known.projectDir) || '';
  return more;
}

// Would this one word be changed by the scrubber, wherever it stands? Asked about ids:
// an id is a file name and is quoted in commands, so it has to come through untouched.
function wouldBeRemoved(word, secrets, remembered, known) {
  return scrub(word, secrets, known, remembered) !== word || looksLikeASecretValue(word);
}

module.exports = { scrub, scrubberFor, knownSecrets, projectWords, alsoKnowing, wordsIn, namesSaidWithTheirKind, rememberedIn, removedHashes, lastCheck, wouldBeRemoved, parseEnvFile, MARK };
