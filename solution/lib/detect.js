'use strict';
// Reads a prompt the way a careful note-taker would: is there a lasting instruction in it,
// and if so, where does it apply, until when, and why? Plain pattern matching, no model.
// The guesses only have to be good enough to stand on their own; Claude can refine them
// with the recorder.

const fs = require('fs');
const path = require('path');
const { git, now, isoDate, isTracked } = require('./project');

// Is this sentence an instruction meant to last, or just part of today's task?
// Checked in this order; the lists were tuned against tests/phrasing/*.txt, two sets of
// sentences the patterns were not written from.

// 1. It points at the thing in front of us: about this task, not about the project.
const HARD_ABOUT_NOW = /\b(yet|right now|this (one|time|case|once)|on line \d+|(for|in) this (task|change|pr|pull request|fix|commit|diff|session|ticket|patch)|that's wrong|just (fix|change|do|make|add|use)|fix (that|it|this)|can you (check|look|fix|see)|look into (it|this|that)|please (investigate|check|debug)|(take|have) a look|(find|figure) out why)\b|^i (think|guess|suspect)\b/i;
// "this query", "these tests": usually the thing in front of us...
const THIS_THING = /\b(this|these) (?!project|repo|repository|codebase|code base|team|company|app|application|service|api|product|sprint|week|month|quarter|year|release|iteration|cycle|milestone|freeze|audit)\w+/i;
// "don't touch that line", "leave those two calls alone": the thing being pointed at.
const THAT_THING = /\b(don't|do not|dont|never|leave)\s+(?:(?:touch|change|edit|modify|remove|delete|rename|move|rewrite|alter)\s+)?(that|those)\s+(?:\w+\s+)?(lines?|variables?|functions?|methods?|blocks?|bits?|parts?|ones?|calls?|imports?|tests?|checks?|loops?|statements?|comments?|paragraphs?|sections?|things?|class|classes|fields?|columns?|rows?)\b/i;
// A work order on "it" closes the sentence: "..., finish it", "... and apply it". And
// "from now on down to line 80" is a place in a file, not a point in time.
const ORDER_ON_IT = /(?:^|[,;]\s*|\band\s+|\bthen\s+)(finish|fix|redo|continue|complete|apply|do|change|update|correct)\s+(it|that|this|them)\s*[.!]?$/i;
const FROM_HERE_DOWN = /\bfrom (now|here) on\s+(?:down\s+|up\s+)?(?:to|until|till|through)\s+(?:the\s+)?(?:end|bottom|top|line)\b/i;
// ...but "this file is generated, never edit it by hand" is a rule about that file.
const THIS_AS_SUBJECT = /^(this|these) (file|files|folder|folders|directory|module|package|page|script|table|class|function|endpoint|component|branch)\b/i;

function aboutThisTask(s) {
  if (HARD_ABOUT_NOW.test(s) || ORDER_ON_IT.test(s) || FROM_HERE_DOWN.test(s)) return true;
  if (THAT_THING.test(s) && !SAYS_IT_LASTS.test(s) && !/\buntil\b/i.test(s)) return true;
  if (!THIS_THING.test(s)) return false;
  // A sentence that says it lasts is a rule about the thing it points at.
  if (SAYS_IT_LASTS.test(s) || /\buntil\b/i.test(s) || /\bleave\b.*\balone\b/i.test(s)) return false;
  if (THIS_AS_SUBJECT.test(s) && ALWAYS_NEVER.test(s)) return false;
  return true;
}

// 1a. It says how to carry out this one request: "just tell me, don't change anything",
//     "only answer the question", "no edits please".
const FOR_THIS_REQUEST = /^just\s+(tell|show|answer|explain|report|give|list|say|skip|do|make|fix|run|check|look|read|print|describe|summari[sz]e|get|use|add|change|ignore|leave|keep|try)\b|^only (answer|tell|show|report|explain|look|read|check|list|describe|say)\b|\b(don't|do not|dont|without) (change|changing|edit|editing|touch|touching|modify|modifying) (anything|any files?|the code|a thing)\b(?!\s+(in|under|inside|within|below|beneath|from|of)\b)|^no (changes|edits)\b|,\s*no (changes|edits)\b/i;

// "here" on its own is weaker: "use a map here" is about this spot, "moment is deprecated
// here" is about the project. It only counts when nothing says the sentence lasts.
const HERE = /\bhere\b/i;

// 1b. It is a remark about the moment: "never mind", "always the same error", "just skip it
//     this time". The words "never" and "always" are there, but nothing is being decided.
const ONE_OFF = new RegExp([
  "\\b(never ?mind|nvm)\\b",
  "\\b(the )?same (error|thing|issue|problem|failure|result|bug|message)\\b",
  "\\bthis time\\b",
  "\\b(undo|revert) (that|this|it)\\b",
  // "it always crashes", "that never works": said of the thing in front of us
  "(^|[,;]\\s*|\\band\\s+)(it|that) (always|never|still|keeps?)\\b",
  // "I can never remember ...", "I always forget ...": about the speaker, not the project
  "^i\\s+(?:can|could|will|do|just)?\\s*(?:always|never)\\s+(remember|recall|forget|know|tell|understand|get|find|figure|mix|confuse|manage)\\b",
].join('|'), 'i');
const FOR_NOW_JUST = (s) => /\bfor now\b/i.test(s) && /\bjust\b/i.test(s);
// Something that keeps going wrong: "the build always fails on CI". Not an order ("always
// fail fast") and not a requirement ("tests must never fail on main").
const KEEPS_GOING_WRONG = /\S\s+(always|never|keeps?) (fails?|failing|failed|crash(es|ing|ed)?|hangs?|times? out|happens?|happening|works?)\b/i;
const REQUIRES = /\b(must|should|shall|may|can|will|would|to) (always|never)\b/i;
const isOneOff = (s) => ONE_OFF.test(s) || FOR_NOW_JUST(s) || FOR_THIS_REQUEST.test(s) || (KEEPS_GOING_WRONG.test(s) && !REQUIRES.test(s));

// 2. It says so itself.
const SAYS_IT_LASTS = /\b(from now on|going forward|in (the )?future|as a rule|the rule is|by convention|(our|the|a) convention|we (agreed|decided)|the team (agreed|decided)|(agreed|decided) (on|to|that)|for the record|remember that|keep in mind|in this (project|repo|repository|codebase|code base)|we('ll| will)? use|we('re| are) (standardi[sz]ing on|going with|moving to|switching to)|we (standardi[sz]ed on|settled on|switched to|moved to|went with)|the (agreement|policy|standard|guideline|decision) (with \w+ )?(is|was|says)|let's (go with|use|stick (to|with)|standardi[sz]e on|not|avoid|never|always|keep)|we no longer|no longer (support|supported|allowed)|off[- ]limits|hands off|it('s| is) important that|i('d| would)? (want|like) (all|every|each)|only ever|freeze|frozen|deprecated|belongs? to|owned by|(the|our|a) policy|policy:|rule of thumb|ask me before|should always|(we've|we have|we) stopped using|is what we use|for (the )?future( reference)?|we (don't|dont|do not) (?!know|have|get|see|understand|care)\w+\b.*\b(anymore|any more|any longer)|as a general (rule|matter|principle)|generally speaking)\b/i;

// It holds for a stretch of time: "for this sprint we skip e2e tests", "no schema changes
// while the load test is running". A rule with an end, when the sentence also instructs.
const FOR_A_STRETCH = /\b(?:for|during|throughout) (?:this|the (?:current|whole|entire|coming)) (?:sprint|release cycle|release|quarter|week|month|iteration|cycle|milestone|freeze|audit)\b|\bfor the next (?:\d+|two|three|four|few|couple of) (?:days?|weeks?|months?|sprints?)\b/i;
const WHILE_IT_RUNS = /\bwhile\s+(.{3,60}?\b(?:is|are) (?:running|ongoing|in progress|in flight|underway|under way|being \w+|out|away|on leave|frozen|open|pending|live))\b/i;
const INSTRUCTS_ALL = /\b(we|nobody|no one|everyone|all|every|each|never|don't|dont|do not|no|must|has to|have to|only|skip|freeze|frozen|nothing)\b/i;
const holdsForAStretch = (s) => (FOR_A_STRETCH.test(s) || WHILE_IT_RUNS.test(s)) && INSTRUCTS_ALL.test(s);

// 3. "Don't forget ..." is a reminder; it only lasts when it says when.
const REMINDER = /^(don't|do not|dont) (forget|worry|bother|mind)\b/i;
const SAYS_WHEN = /\b(when|whenever|every time|each time|always|before (every|each|any)|after (every|each|any))\b/i;

// 4. It starts by asking for a piece of work.
const ASKS_FOR_WORK = new RegExp('^(' + [
  'fix', 'add', 'remove', 'refactor', 'rename', 'write', 'rewrite', 'create', 'update', 'move', 'make(?! sure)', 'run', 'rerun', 'show',
  'explain', 'bump', 'try', 'retry', 'wait', 'implement', 'delete', 'change', 'find', 'check', 'debug', 'test', 'build', 'install',
  'open', 'revert', 'merge', 'commit', 'push', 'pull', 'stop the', 'keep (going|trying)', 'paginate', 'swap', 'hook', 'round', 'convert',
  'split', 'sort', 'hide', 'log', 'lower', 'raise', 'extract', 'generate', 'replace', 'loop', 'clean', 'tidy', 'format', 'lint', 'deploy',
  'set', 'get', 'put', 'give', 'tell', 'look', 'see', 'read', 'list', 'print', 'draw', 'render', 'wire', 'connect', 'migrate', 'upgrade',
  'downgrade', 'configure', 'enable', 'disable', 'turn', 'switch', 'handle', 'catch', 'throw', 'return', 'wrap', 'inline', 'simplify',
  'optimi[sz]e', 'speed', 'reduce', 'increase', 'limit', 'validate', 'document', 'describe', 'summari[sz]e', 'review', 'compare',
  'investigate', 'reproduce', 'trace', 'profile', 'mock', 'stub', 'seed', 'reset', 'restart', 'start', 'launch', 'continue', 'finish',
  'undo', 'redo', 'copy', 'paste', 'import', 'export', 'parse', 'serialize', 'encode', 'decode', 'scaffold', 'bootstrap', 'help',
  'append', 'prepend', 'insert', 'apply', 'attach', 'adjust', 'align', 'annotate', 'duplicate', 'embed', 'expose', 'fill', 'flip',
  'hoist', 'improve', 'include', 'inject', 'introduce', 'modify', 'normali[sz]e', 'polish', 'rebase', 'register', 'reorder', 'repair',
  'resolve', 'restore', 'restructure', 'save', 'scan', 'search', 'select', 'send', 'shorten', 'squash', 'strip', 'sync', 'toggle',
  'trim', 'tweak', 'unify', 'verify', 'compute', 'calculate', 'measure', 'translate', 'uncomment', 'edit',
].join('|') + ')\\b', 'i');
// ...unless it also says how the project does things: "run migrations through the script, not by hand".
const SAYS_HOW = /,\s*not\b|\b(rather than|instead of|because|always|never)\b/i;

// 5. It is phrased as a policy.
const POLICY = /^(never|always|don't|do not|dont|avoid|prefer|stick (to|with)|keep\b|stay out|keep out|leave\b.*\balone|stop \w+ing\b|hold off|use\b.*\b(not|instead of|rather than)\b|(no|nobody|no one|nothing) \w+.*\bwithout\b|(whenever|every time|each time|when you)\b)/i;
const NEEDS_EVERY = /^(make sure|ensure)\b/i; // "make sure the test passes" is about today
const EVERY = /\b(all|every|each|any|always|never|whenever)\b/i;

// A bare "don't ..." or "stop ...ing" is often said to steer one request ("don't run the
// tests", "don't end the rule"). The hook writes it down only when something anchors it: a
// place, an end ("until"), or a reason. Otherwise Claude is shown it and decides.
const BARE_DONT = /^(don't|do not|dont|stop \w+ing)\b/i;
const ANCHORED = /\b(until|folder|directory|dir|module|package|files?|branch|repo|main|master|prod|production|staging)\b|[\w-]+\/[\w./-]*|\w\.\w{1,4}\b/i;

// 6. It speaks about all of something, says where things belong, or holds until something.
const ABOUT_ALL = /\b(all|every|each|any)\b.*\b(must|should|needs?|has to|have to|requires?|gets?)\b|\b(must|should) (always|never)\b/i;
const WHERE_THINGS_GO = /\b\w+s\s+(go|live|belong)\s+(in|into|under|next to|inside|at|with)\b/i;
// "API responses use snake_case", "feature branches are named ...": how a kind of thing is done.
const HOW_THINGS_ARE = /^(\w+ )?\w+s (use|are (named|written|stored|kept|edited|formatted|called|tested|built|deployed|reviewed|generated)|shouldn't|should not|must not|mustn't|must|should|can't|cannot)\b/i;
const HOLDS_UNTIL = /\b(don't|do not|dont|never|leave|hold|pause|postpone|freeze|hands off|avoid|stay out|keep out|no \w+)\b.*\buntil\b|\buntil\b.*\b(don't|do not|dont|never|leave|hold off|hands off|avoid)\b/i;

// "Schema changes need sign-off from the DBA", "new libraries require a second reviewer".
const REQUIRES_A_STEP = /\b(need|needs|require|requires)\s+(?:a |an |the |two |\d+ )?(sign-off|signoff|sign off|approval|approvals|review|second reviewer|an owner|owner|a ticket|ticket|a changelog entry|a test|tests)\b/i;

// 7. "always" and "never" about the project, not inside "the loop that never stops".
const ALWAYS_NEVER = /\b(always|never)\b/i;
const DESCRIBES_SOMETHING = /\b(that|which|who|it|they)('s| is| are)?\s+(never|always|no longer)\b|\bso (that )?.*\b(always|never)\b/i;

const LEAD_IN = /^((oh|ok|okay|also|and|btw|by the way|please|pls|note|fyi|heads up|just so you know|just a heads up|just fyi|just a note|just to be clear|remember(?=[,:])|one more thing|(?:one|a|another) (?:thing|note|rule|reminder)(?: for (?:the future|later|next time|future reference))?(?: though)?)\s*[,:—–-]?\s+)+/i;

// A later part of the sentence that asks for something to be done now: "..., look at the
// logs", "..., fix it". Unless the sentence carries an explicit word that it lasts
// ("never hard-code URLs, read them from the config"), it is about now.
const DO_IT_NOW = /^(fix|revert|undo|check|look|show|see|try|retry|rerun|debug|investigate|explain|tell)\b/i;
function asksForWorkLater(s) {
  if (ALWAYS_NEVER.test(s) || /\b(until|whenever)\b/i.test(s)) return false;
  return s.split(/[,;]\s+|\s+(?:and|then|so)\s+/).slice(1).some((clause) => DO_IT_NOW.test(clause.replace(LEAD_IN, '').trim()));
}

// It announces itself: "Policy: ...", "Rule of thumb: ...", "Convention: ...".
const LABELLED = /^(?:(?:house|team|ground|golden|hard|general|project|repo|basic|new) )?(policy|rules?|rule of thumb|convention|guideline|standard|decision|agreement|principle)\s*:/i;

function isLasting(sentence) {
  const s = sentence.replace(LEAD_IN, '').trim();
  if (s.length < 12 || s.endsWith('?')) return false;
  if (aboutThisTask(s) || isOneOff(s)) return false;
  // (Also looked for in what the sentence opens with: "One note for the future: ...".)
  if (SAYS_IT_LASTS.test(s) || SAYS_IT_LASTS.test(sentence) || LABELLED.test(s) || holdsForAStretch(s)) return true;
  if (HERE.test(s) || asksForWorkLater(s)) return false;
  if (REMINDER.test(s)) return SAYS_WHEN.test(s);
  if (ASKS_FOR_WORK.test(s)) return false;
  if (NEEDS_EVERY.test(s)) return EVERY.test(s);
  if (BARE_DONT.test(s) && !ANCHORED.test(s) && !guessWhy(s)) return false;
  if (POLICY.test(s)) return true;
  if (ABOUT_ALL.test(s) || WHERE_THINGS_GO.test(s) || HOW_THINGS_ARE.test(s) || HOLDS_UNTIL.test(s) || REQUIRES_A_STEP.test(s)) return true;
  return ALWAYS_NEVER.test(s) && !DESCRIBES_SOMETHING.test(s);
}

// Most lasting statements are plain sentences about how the project is ("money is stored as
// integer cents", "public endpoints require an API key"), and no pattern can tell those
// from a remark about today's bug. So every statement that is not a question, not about
// the thing in front of us and not a plain request for work is shown to Claude, with the
// command that would keep it. The hook writes nothing for these; Claude decides.
function mayBeLasting(sentence) {
  const s = sentence.replace(LEAD_IN, '').trim();
  if (s.length < 20 || s.split(/\s+/).length < 4 || s.endsWith('?') || aboutThisTask(s) || isOneOff(s)) return false;
  if (HERE.test(s) && !SAYS_IT_LASTS.test(s)) return false;
  if (ASKS_FOR_WORK.test(s) && !SAYS_HOW.test(s)) return false;
  return !isLasting(sentence);
}

// Do the words leave no doubt that this is meant to last? Only then may a record that
// Claude never confirmed become a rule by itself. An explicit marker is needed: "never",
// "always", "from now on", "we agreed", "leave ... alone", "until ...".
function leavesNoDoubt(sentence) {
  const s = String(sentence || '').replace(LEAD_IN, '').trim();
  if (!s || aboutThisTask(s) || isOneOff(s)) return false;
  if (HERE.test(s) && !SAYS_IT_LASTS.test(s)) return false;
  if (SAYS_IT_LASTS.test(s) || LABELLED.test(s) || /\buntil\b/i.test(s) || /\bleave\b.*\balone\b/i.test(s)) return true;
  return ALWAYS_NEVER.test(s) && !DESCRIBES_SOMETHING.test(s);
}

const CONVENTION = /\b(always|from now on|going forward|use\b.*\b(?:not|instead of|rather than)\b|prefer|convention|as a rule|must|should)\b/i;

// A sentence is only taken as a ban when it plainly is one. A ban is enforced by stopping
// tool calls, so "don't forget to update docs/api.md" must not be read as "don't update".
//   - a ban on changing something: "never edit src/billing", "leave X alone", "X is off limits"
//   - a ban on running something: "never run `git push --force`"
const NOT = "(?:never|do not|don't|dont|must not|should not|shouldn't|stop)";
const BAN_ON_CHANGING = new RegExp(`^(?:please\\s+)?${NOT}\\s+(?:ever\\s+)?(?:hand-)?(?:edit|touch|modify|change|alter|update|delete|remove|rename|move|rewrite|refactor|write to|editing|touching|modifying|changing)\\b|\\bleave\\b.*\\balone\\b|\\b(?:is|are|stays?) off[- ]limits\\b|^hands off\\b|^(?:stay|keep) out of\\b|\\b(?:is|are) frozen\\b`, 'i');

// Does the rule ban changing the place it is about? "Never edit src/billing" does.
// "Never add a dependency to src/mcp" does not: most edits there have nothing to do with it.
function bansChanging(rec) {
  return [rec.rule, rec.source].some((text) => BAN_ON_CHANGING.test(String(text || '').replace(LEAD_IN, '').trim()));
}
const BAN_ON_RUNNING = new RegExp(`^(?:please\\s+)?${NOT}\\s+(?:ever\\s+)?(?:run|use|execute|call|running|using)\\b|^\\W*(?:forbidden|banned|not allowed)\\b`, 'i');

// A task named in words, and the commands that belong to it.
const TASKS = {
  tests: { words: /\b(tests?|testing)\b/i, command: '\\b(test|jest|vitest|pytest)\\b' },
  migrations: { words: /\bmigrat(e|es|ed|ion|ions|ing)\b/i, command: 'migrat' },
  commits: { words: /\bcommit(s|ting|ted)?\b/i, command: '\\bgit\\s+commit\\b' },
  pushes: { words: /\bpush(es|ing|ed)?\b/i, command: '\\bgit\\s+push\\b' },
  deploys: { words: /\bdeploy(s|ing|ed|ment|ments)?\b/i, command: '\\bdeploy' },
};

// Folders that hold other people's code or a tool's own files: never what a rule is about.
const SKIP_DIRS = new Set(['node_modules', '.git', 'vendor', 'dist', 'build', '.next', 'target', '.claude',
  '.venv', 'venv', 'site-packages', '__pycache__', '.tox', '.nox', '.mypy_cache', '.pytest_cache', '.ruff_cache',
  '.gradle', '.terraform', '.cache', '.idea', '.vscode']);
// Folder names that are also everyday words; only counted when written as a path.
const TOO_COMMON = new Set(['src', 'app', 'lib', 'test', 'tests', 'docs', 'bin']);

// Text the person pasted is not something they said in passing.
function ownWords(prompt) {
  return String(prompt || '').replace(/<pasted_content[^>]*>[\s\S]*?<\/pasted_content[^>]*>/g, ' ');
}

// The sentence that follows `sentence` in a prompt, or ''.
function sentenceAfter(prompt, sentence) {
  const all = sentences(ownWords(prompt).trim());
  const at = all.indexOf(sentence);
  return at === -1 ? '' : all[at + 1] || '';
}

function sentences(text) {
  return text.split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter(Boolean);
}

// The sentences of a prompt that state a lasting instruction. Empty for questions.
function decisionSentences(prompt) {
  const text = ownWords(prompt).trim();
  if (!text) return [];
  // (A sentence that is a question is never a rule; a rule may stand before a question.)
  const all = sentences(text);
  // A bare "stop doing X" is a rule when the next sentence says what went wrong without it.
  return all.filter((s, i) => isLasting(s) || (onlyNeedsAnAnchor(s) && givesTheReason(all[i + 1])));
}

// A bare "don't ..." or "stop ...ing" that is held back only for lack of a place, an end or a reason.
function onlyNeedsAnAnchor(sentence) {
  const s = sentence.replace(LEAD_IN, '').trim();
  return s.length >= 12 && !s.endsWith('?') && !aboutThisTask(s) && !isOneOff(s) && !HERE.test(s) && !asksForWorkLater(s) && !REMINDER.test(s)
    && BARE_DONT.test(s) && !ANCHORED.test(s) && !guessWhy(s);
}

// Sentences that might state a lasting instruction, for Claude to judge.
function maybeSentences(prompt) {
  const text = ownWords(prompt).trim();
  if (!text) return [];
  // Not what the hook writes down itself, and not the sentence that gives a rule its reason or its end.
  const all = sentences(text);
  const decided = new Set(decisionSentences(prompt));
  const belongsToARule = (i) => i > 0 && decided.has(all[i - 1]) && (saysWhenItEnds(all[i]) || givesTheReason(all[i]));
  return all.filter((s, i) => mayBeLasting(s) && !decided.has(s) && !belongsToARule(i));
}

const indexByRoot = new Map(); // walked once per process
function folderIndex(root) {
  if (indexByRoot.has(root)) return indexByRoot.get(root);
  const index = new Map();
  indexByRoot.set(root, index);
  let count = 0;
  const walk = (dir, depth) => {
    let entries;
    try { entries = fs.readdirSync(path.join(root, dir), { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (!e.isDirectory() || SKIP_DIRS.has(e.name) || count >= 2000) continue;
      const rel = dir ? `${dir}/${e.name}` : e.name;
      count++;
      const key = e.name.toLowerCase();
      index.set(key, [...(index.get(key) || []), rel]);
      if (depth < 3) walk(rel, depth + 1);
    }
  };
  walk('', 1);
  return index;
}

// Words that say the next word is a place: "don't touch billing", "in billing", "out of billing".
const BEFORE_A_PLACE = new Set(['touch', 'touching', 'edit', 'editing', 'modify', 'modifying', 'change', 'changing', 'refactor',
  'refactoring', 'in', 'inside', 'under', 'within', 'of', 'off', 'from', 'into']);
// ..."the billing folder", "the billing code", "the billing tests".
const AFTER_A_PLACE = new Set(['folder', 'directory', 'dir', 'module', 'package', 'code', 'files', 'tests']);

// Files and folders of the project that the text names. Folders come back as "<dir>/**".
// A path written out (src/billing, docs/api.md) always counts. A bare word that is also a
// folder name only counts where the sentence treats it as a place, unless bare is false.
function pathsIn(text, root, { bare = true } = {}) {
  const found = [];
  const add = (glob) => { if (!found.includes(glob)) found.push(glob); };
  const index = bare ? folderIndex(root) : null;
  const strip = (raw) => raw.replace(/^[`'"(\[*_]+|[`'")\]*_.,;:!?]+$/g, '');
  const tokens = String(text).split(/\s+/);
  tokens.forEach((raw, i) => {
    const token = strip(raw).replace(/\/\*\*$/, '').replace(/\/+$/, '');
    if (!token || token.includes('..') || path.isAbsolute(token)) return;
    if (token.includes('/') || /\.[a-z0-9]{1,5}$/i.test(token)) {
      let stat;
      try { stat = fs.statSync(path.join(root, token)); } catch { return; }
      add(stat.isDirectory() ? `${token}/**` : token);
    } else if (bare && token.length >= 3 && !TOO_COMMON.has(token.toLowerCase())) {
      const hits = index.get(token.toLowerCase());
      if (!hits || hits.length !== 1) return;
      const before = strip(tokens[i - 1] || '').toLowerCase();
      const after = strip(tokens[i + 1] || '').toLowerCase();
      const offLimits = after === 'is' && /^off/i.test(strip(tokens[i + 2] || ''));
      if (BEFORE_A_PLACE.has(before) || AFTER_A_PLACE.has(after) || offLimits) add(`${hits[0]}/**`);
    }
  });
  // "The legacy folder under web" names web/legacy and, in passing, web. The rule is about
  // the more specific one: a folder is dropped when something inside it was named too.
  const inside = (glob, folder) => glob !== folder && glob.startsWith(folder.replace(/\*\*$/, ''));
  return found.filter((folder) => !folder.endsWith('/**') || !found.some((other) => inside(other, folder)));
}

const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

// When a rule stops applying, as a condition code can check, or as prose when it cannot.
// People say it in several ways:
//   "until X"                         "once X ... we can drop it"
//   "while X is running"              "for this sprint", "for the next two weeks"
//   "... lifts after the 15th"
// Words that only put things in order ("run lint after the build", "once a migration has
// run, never edit it") are not an end: "once" and "after" need a word that says the rule
// is then over.
const IS_THEN_OVER = /\b(we|you) (can|could|may|will) (drop|delete|remove|stop|lift|relax|revisit|go back|change|retire|undo|ignore|forget)\b|\b(this|that|it|the rule|the freeze|the ban|the policy) (ends|lifts|stops|expires|goes away|no longer applies|is over|can go)\b|\b(lifts?|ends?|expires?)\s+(once|after|when|on)\b/i;
const NUMBER_WORDS = { two: 2, three: 3, four: 4, few: 3, 'couple of': 2 };
const STARTS_THE_RULE = "(?:don't|dont|do not|never|no|we|nobody|no one|please|leave|keep|avoid|hold|every|all|nothing|everyone)";

function daysFromNow(days) {
  const date = now();
  date.setDate(date.getDate() + days);
  return `date:${isoDate(date)}`;
}
// The next time the calendar shows that day of the month, plus `extra` days.
function dayOfMonth(day, extra) {
  const date = now();
  const next = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + (date.getUTCDate() > day ? 1 : 0), day + extra));
  return `date:${isoDate(next)}`;
}

// A date written out: "15 January 2027", "March 3rd", "Feb 28, 2027". Without a year it is
// the next time that day comes. Returns a Date, or null.
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
function dateInWords(text) {
  const month = `(${MONTHS.join('|')})[a-z]*\\.?`;
  const m = text.match(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${month}(?:,?\\s+(\\d{4}))?`, 'i'));
  const n = m ? null : text.match(new RegExp(`\\b${month}\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:,?\\s+(\\d{4}))?`, 'i'));
  if (!m && !n) return null;
  const day = Number(m ? m[1] : n[2]);
  const monthIndex = MONTHS.indexOf((m ? m[2] : n[1]).toLowerCase().slice(0, 3));
  const year = Number(m ? m[3] : n[3]);
  if (day < 1 || day > 31) return null;
  const today = now();
  const date = new Date(Date.UTC(year || today.getUTCFullYear(), monthIndex, day));
  if (!year && date <= today) date.setUTCFullYear(date.getUTCFullYear() + 1);
  return date;
}

function untilWhat(what, root) {
  let x;
  if ((x = what.match(/\b(\d{4}-\d{2}-\d{2})\b/))) return [`date:${x[1]}`];
  if ((x = dateInWords(what))) return [`date:${isoDate(x)}`];
  if ((x = what.match(/^the (\d{1,2})(?:st|nd|rd|th)\b/i)) && Number(x[1]) >= 1 && Number(x[1]) <= 31) return [dayOfMonth(Number(x[1]), 0)];
  if ((x = what.match(new RegExp(`\\b(${DAYS.join('|')})\\b`, 'i')))) {
    const date = now();
    const ahead = (DAYS.indexOf(x[1].toLowerCase()) - date.getDay() + 7) % 7 || 7;
    return [daysFromNow(ahead)];
  }
  if (/\btomorrow\b/i.test(what)) return [daysFromNow(1)];
  if (/\bmerged?\b/i.test(what)) {
    const branches = (git(root, ['branch', '--format=%(refname:short)']) || '').split('\n').filter(Boolean);
    const words = what.toLowerCase().split(/[^a-z0-9._\/-]+/).filter((w) => w.length >= 3);
    const exact = branches.find((b) => words.includes(b.toLowerCase()));
    const partial = branches.filter((b) => words.some((w) => !['the', 'branch', 'merged', 'merge', 'into', 'main', 'master'].includes(w) && b.toLowerCase().includes(w)));
    if (exact) return [`branch-merged:${exact}`];
    if (partial.length === 1) return [`branch-merged:${partial[0]}`];
  }
  if ((x = what.match(/\b(v?\d+\.\d+(?:\.\d+)?)\b.*\b(tagged|released|is out|ships?|shipped|lands?|landed|goes out|is live)\b/i))) return [`tag:${x[1]}`];
  return [`prose:${what}`];
}

function guessEnd(text, root) {
  const s = String(text || '');
  let m;
  // "until X". At the start of a sentence X ends where the rule begins: "until Sara is back don't ...".
  // (A full stop inside a version number, "until 4.2 has shipped", does not end it.)
  if ((m = s.match(new RegExp(`^until\\s+(.+?)(?=,|\\s+${STARTS_THE_RULE}\\b|[.;!](?:\\s|$)|$)`, 'i')))
    || (m = s.match(/\b(?:until|till)\s+(.+?)(?=,|\s+(?:because|since|so that)\b|[.;!](?:\s|$)|$)/i))) return untilWhat(m[1].trim(), root);
  // "frozen through 28 February": that day is still part of it.
  if ((m = s.match(/\b(?:through|thru|up to and including)\s+(.+?)(?=,|[.;!](?:\s|$)|$)/i)) && dateInWords(m[1])) {
    const date = dateInWords(m[1]);
    date.setUTCDate(date.getUTCDate() + 1);
    return [`date:${isoDate(date)}`];
  }
  if ((m = s.match(/\b(?:once|as soon as)\s+(.+?)(?=,|\s+(?:we|you|it|this|that|they)\s+(?:can|could|may|should|will|gets?|goes|is|are)\b|[.;!]|$)/i)) && IS_THEN_OVER.test(s)) return [`prose:${m[1].trim()}`];
  if ((m = s.match(WHILE_IT_RUNS))) return [`prose:"${m[1].trim()}" is no longer true`];
  if ((m = s.match(/\bfor the next (\d+|two|three|four|few|couple of) (day|week|month|sprint)s?\b/i))) {
    const n = Number(m[1]) || NUMBER_WORDS[m[1].toLowerCase()];
    const days = { day: 1, week: 7, month: 30, sprint: 14 }[m[2].toLowerCase()];
    return [daysFromNow(n * days)];
  }
  if ((m = s.match(/\b(?:for|during|throughout) (this|the (?:current|whole|entire|coming)) (sprint|release cycle|release|quarter|week|month|iteration|cycle|milestone|freeze|audit)\b/i))) {
    return [`prose:${m[1].toLowerCase() === 'this' ? 'this' : 'the current'} ${m[2].toLowerCase()} is over`];
  }
  if ((m = s.match(/\b(?:after|past) the (\d{1,2})(?:st|nd|rd|th)\b/i)) && /\b(lifts?|ends?|expires?|is over|stops?|drop)\b/i.test(s) && Number(m[1]) <= 31) return [dayOfMonth(Number(m[1]), 1)];
  return [];
}

// Does the sentence after a rule say when the rule ends? "Once v2 ships we can drop that."
// "That ends after the 20th." "Lifts on Friday."
function saysWhenItEnds(sentence) {
  const s = String(sentence || '').replace(LEAD_IN, '').trim();
  if (!s || s.endsWith('?') || s.split(/\s+/).length > 18) return false;
  return (/^(once|as soon as|after|when)\b/i.test(s) && IS_THEN_OVER.test(s)) || /^(?:(?:that|this|it|the (?:rule|freeze|ban|policy))\s+)?(lifts?|ends?|expires?|stops?|is over|goes away)\b/i.test(s);
}

// Does the sentence after a rule say what went wrong without it? "We lost a week of work that way."
// "Rationale: ...", "Reason: ...", "Why: ...".
const SAYS_WHY = /^(?:rationale|reason|reasoning|why|background|context)\s*[:—–-]\s*(.+)$/i;
// Something that happened: "two tenants saw each other's data in March".
const HAPPENED = /\b(was|were|had|got|went|took|lost|broke|failed|caused|cost|leaked|showed|saw|locked|vanished|crashed|wrote|found|hit|ran|sent|fell|burned|bit|\w{3,}ed)\b/i;
const ABOUT_THE_SPEAKER = /^(i|i've|i'm|i'll|we'll|ok|okay|thanks|thank you|now|then|next|can|could|would|please|also|and|let's)\b/i;
const WHAT_WENT_WRONG = /\b(that way|last (time|week|month|year|quarter|sprint|release)|once before|the hard way|we (lost|broke|leaked|shipped|had|got burned|were bitten)|(it|that|this) (broke|leaked|cost|caused|took down|bit us)|(broke|burned|bit|cost) us|outage|incident|postmortem)\b/i;
function givesTheReason(sentence) {
  return Boolean(reasonIn(sentence));
}
// The reason a sentence after a rule gives for it, or ''. It is one when it is labelled as
// such, when it says what went wrong, or when it tells of something that happened and is
// not about the speaker ("I pushed the fix already") or a request.
function reasonIn(sentence) {
  const s = String(sentence || '').replace(LEAD_IN, '').trim();
  if (!s || s.endsWith('?') || s.split(/\s+/).length > 30) return '';
  const tidy = (text) => text.replace(/[.;!\s]+$/, '').trim();
  const labelled = s.match(SAYS_WHY);
  if (labelled) return tidy(labelled[1]);
  if (ASKS_FOR_WORK.test(s) || isLasting(s)) return '';
  if (WHAT_WENT_WRONG.test(s)) return tidy(s);
  return HAPPENED.test(s) && !ABOUT_THE_SPEAKER.test(s) ? tidy(s) : '';
}

// Words that make a clause the instruction rather than the reason for it.
const INSTRUCTS = /\b(never|always|don't|do not|dont|must|should|shall|prefer|avoid|use|keep|only|make sure|ensure|no|not|stop|leave|ask|run|goes?|needs?|deprecated|frozen|until|nothing|nobody|no one|without|has to|have to|off[- ]limits|append-only)\b/i;
const IS_A_LABEL = /^(decision|policy|rules?|rule of thumb|convention|guideline|standard|principle|agreement|note|reminder|heads up|fyi|separately|also|one thing|another thing|for the record|(house|team|ground|golden|hard|general|project|repo|basic|new) (rule|convention|policy))\b[^:]*:\s+$|^[\w./-]+\/[\w./-]*:\s+$|^[\w-]+\.\w{1,5}:\s+$/i;
// A clause that says when, not why: "while the audit is running", "for this sprint".
const SAYS_WHEN_ONLY = /^(while|until|once|when|if|during|after|before|as soon as|for (this|the next|the current))\b/i;
// "X belongs to the platform team" is a reason when the rest of the sentence instructs.
const WHOSE_IT_IS = /\b(belongs? to|owned by|maintained by|generated (by|from))\b/i;
const STARTS_AN_INSTRUCTION = /^(never|always|don't|do not|dont|keep|avoid|prefer|use|run|make sure|ensure|no|only|stop|leave|ask|please)\b/i;
const trimClause = (c) => c.replace(LEAD_IN, '')
  .replace(/^(heads up|fyi|btw|note|one thing|for the record)\s*[,:—–-]?\s*/i, '')
  .replace(/^(remember|keep in mind|note|be aware)( that)?\s+/i, '')
  .replace(/[.;!\s]+$/, '').trim();

// The reason given in a sentence, if any. People give it in a few ways:
//   "... because/since/due to X", "... so that X", "X, so <do this>", and without any
//   such word at all: "we use pnpm, npm breaks the lockfile", "the API is versioned; any
//   breaking change goes into v2". Then the reason is the clause that is not the instruction.
function guessWhy(text) {
  const s = String(text || '').trim();
  let m;
  if ((m = s.match(/\b(because of|due to)\s+(.+?)[.;!]*$/i))) return `${m[1].toLowerCase()} ${m[2]}`.trim();
  if ((m = s.match(/\b(?:because|since)\s+(.+?)[.;!]*$/i))) return m[1].trim();
  if ((m = s.match(/\b(so that|otherwise)\s+(.+?)[.;!]*$/i))) return `${m[1].toLowerCase()} ${m[2]}`.trim();
  if ((m = s.match(/^(.+?),?\s+so\s+(.+?)[.;!]*$/i))) {
    // "X, so don't Y": X is the reason. "Keep it small so reviews stay fast": the reason follows.
    return STARTS_AN_INSTRUCTION.test(m[2].trim()) ? trimClause(m[1]) : m[2].trim();
  }
  if ((m = s.match(/,\s+as\s+(.+?)[.;!]*$/i))) return m[1].trim();
  // No such word. Then the sentence is cut at its breaks (dash, semicolon, comma), and the
  // reason is the part that states something next to a part that instructs:
  // "don't bother with the e2e suite, it's flaky; run unit tests only" gives "it's flaky".
  // What stands before a colon as a label ("Decision for the record:", "config/app.json:") is not part of it.
  const body = s.replace(/^[^:]{1,60}:\s+/, (label) => (IS_A_LABEL.test(label) ? '' : label));
  const clauses = body.split(/\s+[—–-]\s+|;\s+|,\s+|:\s+/).map(trimClause).filter(Boolean);
  if (clauses.length < 2) return '';
  const size = (clause) => clause.split(/\s+/).length;
  const whose = (clause) => WHOSE_IT_IS.test(clause) && !/\b(never|don't|dont|do not|must|should)\b/i.test(clause);
  const instructs = (clause) => size(clause) >= 3 && !whose(clause) && (INSTRUCTS.test(clause) || SAYS_IT_LASTS.test(clause));
  const states = (clause) => whose(clause) || (size(clause) >= 2 && !INSTRUCTS.test(clause) && !SAYS_IT_LASTS.test(clause) && !SAYS_WHEN_ONLY.test(clause)
    && !/^(just|simply)\s+\w+/i.test(clause) && (size(clause) >= 3 || /'s\b|\bis\b|\bare\b/.test(clause)));
  if (!clauses.some(instructs)) return '';
  return clauses.find(states) || '';
}

// The commands a line names in backticks, such as `npm test`. A snippet of code in
// backticks (`except Exception:`) is not a command: the first word has to be a program.
const PROGRAMS = new Set(['npm', 'pnpm', 'yarn', 'npx', 'bun', 'bunx', 'node', 'deno', 'python', 'python3', 'pip', 'pip3', 'uv', 'uvx',
  'poetry', 'pipenv', 'pytest', 'ruff', 'mypy', 'pyright', 'tox', 'nox', 'make', 'just', 'task', 'git', 'gh', 'docker', 'docker-compose',
  'kubectl', 'helm', 'terraform', 'cargo', 'rustc', 'go', 'composer', 'php', 'artisan', 'bundle', 'rake', 'rails', 'ruby', 'mvn',
  'gradle', 'dotnet', 'swift', 'xcodebuild', 'jest', 'vitest', 'mocha', 'eslint', 'prettier', 'tsc', 'vite', 'webpack', 'turbo', 'nx',
  'sh', 'bash', 'zsh', 'curl', 'psql', 'mysql', 'sqlite3', 'redis-cli', 'rm', 'mv', 'cp', 'sed', 'chmod']);
function commandsIn(text) {
  return [...String(text).matchAll(/`([^`]+)`/g)].map((m) => m[1].trim()).filter((c) => {
    const words = c.split(/\s+/);
    return words.length >= 2 && (PROGRAMS.has(words[0]) || /^\.\.?\/[\w./-]+$/.test(words[0]));
  });
}

const exactCommandRegex = (command) => `(^|[;&|]\\s*)${command.trim().split(/\s+/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+')}(\\s|$)`;

// Everything the hook can work out from one sentence, as the start of a record.
// `after` is the sentence that follows it in the prompt: people often say when a rule
// ends, or why it exists, in the next sentence. When it was used, it comes back as `also`.
function guessFields(sentence, root, { after = '' } = {}) {
  const rule = sentence.replace(LEAD_IN, '').trim();
  const fields = {
    rule: rule.charAt(0).toUpperCase() + rule.slice(1),
    why: guessWhy(rule),
    kind: 'decision',
    applies_to: ['all'],
    trigger: {},
    ends_when: guessEnd(rule, root),
    depends_on: [],
    also: '',
  };
  if (!fields.ends_when.length && saysWhenItEnds(after)) {
    fields.ends_when = guessEnd(after, root);
    if (fields.ends_when.length) fields.also = after;
  } else if (!fields.why && reasonIn(after)) {
    fields.why = reasonIn(after);
    fields.also = after;
  }
  const paths = pathsIn(rule, root);
  const commands = commandsIn(rule);
  // The task is read from the rule itself, not from the reason given for it: "nothing
  // gets merged without approval, a bad deploy would cost money" is not about deploys.
  const withoutWhy = fields.why && rule.includes(fields.why) ? rule.replace(fields.why, ' ') : rule;
  const task = Object.keys(TASKS).find((name) => TASKS[name].words.test(withoutWhy));
  const swap = rule.match(/\buse\s+[`'"]?([\w.@-]+)[`'"]?,?\s+(?:not|instead of|rather than)\s+[`'"]?([a-z][\w.@-]*)/i);
  if (CONVENTION.test(rule)) fields.kind = 'convention';
  if (paths.length) {
    // About a folder or file. Editing there is against the rule only if the sentence bans
    // changing it; otherwise it is the moment to bring the rule up.
    if (BAN_ON_CHANGING.test(rule)) fields.kind = 'prohibition';
    fields.applies_to = paths;
    fields.depends_on = paths.map((p) => p.replace(/\/\*\*$/, '')).filter((p) => isTracked(root, p));
    fields.trigger = { tools: ['Edit', 'Write', 'Bash'], path_glob: paths.join(',') };
  } else if (swap) {
    // "use pnpm, not npm": the thing to catch is a command that starts with npm.
    fields.trigger = { tools: ['Bash'], command_regex: `(^|[;&|]\\s*)${swap[2].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b` };
  } else if (BAN_ON_RUNNING.test(rule) && commands.length) {
    // "never run `git push --force`": exactly that command, not everything like it.
    fields.kind = 'prohibition';
    fields.trigger = { tools: ['Bash'], command_regex: exactCommandRegex(commands[0]) };
  } else if (task) {
    fields.applies_to = [`task:${task}`];
    fields.trigger = { tools: ['Bash'], command_regex: TASKS[task].command };
  }
  // The recorder only accepts a convention or prohibition that a tool call can be recognised
  // by. A guess must not be something the recorder would refuse to keep.
  if (fields.kind !== 'decision' && !fields.trigger.path_glob && !fields.trigger.command_regex) fields.kind = 'decision';
  return fields;
}

module.exports = { bansChanging, isLasting, leavesNoDoubt, mayBeLasting, maybeSentences, TASKS, ownWords, decisionSentences, sentenceAfter, pathsIn, commandsIn, exactCommandRegex, guessEnd, guessWhy, guessFields };
