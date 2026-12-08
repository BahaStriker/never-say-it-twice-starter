'use strict';
// The recorder behind the `precedent` command. Apart from the hooks, which note what the user
// says, this is the only thing that changes the record. It checks every field, refuses
// what it cannot enforce or explain, rebuilds CLAUDE.md and the rules files, and prints
// what it did so Claude can read it back.

const fs = require('fs');
const path = require('path');
const record = require('./record');
const { projectRoot, today, stamp, isTracked, relative, git } = require('./project');
const { safeWrite } = require('./safe-write');
const check = require('./check');
const glob = require('./glob');
const { scrubberFor, namesSaidWithTheirKind } = require('./scrub');
const { regenerate } = require('./generate');
const { refreshChanged } = require('./index-file');
const supersede = require('./supersede');
const contradictions = require('./contradictions');
const full = (rec) => require('./context').full(rec);
const { TASKS, pathsIn, commandsIn, guessEnd, guessFields, bansChanging } = require('./detect');
const priority = require('./priority');
const { enforcement } = require('./index-file');

// The flags each command takes. `true` marks a flag without a value.
const FLAGS = {
  record: { id: 0, rule: 0, why: 0, kind: 0, 'applies-to': 0, tools: 0, 'path-glob': 0, 'command-regex': 0,
    'content-regex': 0, 'ends-when': 0, 'depends-on': 0, 'said-by': 0, source: 0, supersedes: 0, enforce: 0,
    'project-wide': true, 'both-stand': true },
  remember: {},
  rules: {},
  check: { diff: 0 },
  'install-git-hook': {},
  end: { reason: 0 },
  dismiss: {},
  forget: {},
  list: { all: true },
  why: {},
  help: {},
};

const LISTS = ['applies-to', 'tools', 'ends-when', 'depends-on'];

const USAGE = `precedent: the project's memory, kept in .claude/memory/

  precedent remember "<a rule in your own words, with the reason>"    save it as it was said
  precedent rules                     what is in force here, and how each rule is enforced
  precedent record --rule "<one imperative line>" --why "<the reason>" --source "<the words it came from>"
        [--id <id>]              complete or change an existing record (other fields stay as they are)
        [--kind decision|convention|lesson|prohibition]
        [--applies-to "src/dir/**,other/file.js" | all | task:tests]
        [--path-glob <glob>] [--command-regex <regex>] [--content-regex <regex>] [--tools Edit,Write,Bash]
              how a tool call is recognised as touching this rule; needed for a prohibition
              or convention that applies to the whole project
        [--ends-when branch-merged:<name> | date:YYYY-MM-DD | file-exists:<path> | file-missing:<path>
                     | tag:<name> | "prose:<text>"]
        [--depends-on <path>,<command>,symbol:<name>@<path>]   what the rule refers to
        [--said-by user|Claude|CLAUDE.md|observed-failure] [--enforce remind|block]
        [--supersedes <id>]      the rule this one replaces
        [--project-wide]         keep "all" although the quote names a folder
        [--both-stand]           this rule and the one it was said to contradict both hold
  precedent end <id> --reason "<why it no longer applies>"   (or: precedent end <id> <the reason>)
  precedent dismiss <id>              drop a provisional record that is not a lasting rule
  precedent forget <id>               delete a record
  precedent list [--all]              show the record (--all includes ended ones)
  precedent why <path>                the rules that apply to a file, and where each came from
  precedent check [--diff <file>|-]   hold what is staged (or a diff) against the rules; fails when one is broken
  precedent install-git-hook          run that check before every commit (never installed by itself)
`;

class Problem extends Error {}

// An id given by hand that names a kind of secret, and what follows that word.
const NAMES_A_SECRET = /(?:^|-)(pass(?:word|wd|phrase|code)?|pw|pwd|pin|tokens?|keys?|secrets?|credentials?|auth)-(.+)$/;

function parseArgs(argv) {
  const command = argv[0];
  if (!command || !FLAGS[command]) throw new Problem(`unknown command "${command || ''}". Run: precedent help`);
  const known = FLAGS[command];
  // What follows `remember` is the rule as it was said, whatever it holds.
  if (command === 'remember') return { command, flags: {}, rest: argv.slice(1) };
  const flags = {};
  const rest = [];
  for (let i = 1; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith('--')) { rest.push(arg); continue; }
    const eq = arg.indexOf('=');
    const name = arg.slice(2, eq === -1 ? undefined : eq);
    if (!(name in known)) throw new Problem(`unknown option --${name} for "precedent ${command}". Run: precedent help`);
    if (known[name] === true) { flags[name] = true; continue; }
    const value = eq === -1 ? argv[++i] : arg.slice(eq + 1);
    if (value === undefined) throw new Problem(`--${name} needs a value`);
    // A list option given twice adds up; for any other option the last one counts.
    flags[name] = LISTS.includes(name) && flags[name] !== undefined ? `${flags[name]},${value}` : value;
  }
  return { command, flags, rest };
}

// "a,b" into ["a","b"], leaving commas inside {braces} alone.
function list(text) {
  const out = [];
  let depth = 0;
  let item = '';
  for (const ch of String(text)) {
    if (ch === '{') depth++;
    if (ch === '}') depth--;
    if (ch === ',' && depth === 0) { out.push(item); item = ''; } else item += ch;
  }
  out.push(item);
  return out.map((s) => s.trim()).filter(Boolean);
}

const oneLine = (text, max) => String(text).replace(/\s+/g, ' ').trim().slice(0, max);
const normal = (text) => String(text).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const globsOf = (scope) => scope.filter((s) => s !== 'all' && !s.startsWith('task:'));

// How a tool call is recognised when nothing more specific was given.
function defaultTrigger(scope) {
  const globs = globsOf(scope);
  if (globs.length) return { tools: ['Edit', 'Write', 'Bash'], path_glob: globs.join(',') };
  const task = scope.find((s) => s.startsWith('task:'));
  if (task && TASKS[task.slice(5)]) return { tools: ['Bash'], command_regex: TASKS[task.slice(5)].command };
  return {};
}

function checkRegex(name, value, problems) {
  if (!value) return;
  try { new RegExp(value); } catch (e) { problems.push(`--${name} is not a valid regular expression: ${e.message}`); }
}

function cmdRecord(root, flags) {
  // (The branch a rule is said to end with is a name, in the rule's text as well. And what
  // the rule's own text names with its kind, "never run `npm run X`", is a name in the
  // rule's pattern too.)
  const clean = scrubberFor(root, [...record.endNames(String(flags['ends-when'] || '').split(',').map((item) => item.trim())),
    ...namesSaidWithTheirKind(`${flags.rule || ''} ${flags.source || ''}`)]);
  const text = (name, max) => (flags[name] === undefined ? undefined : oneLine(clean(flags[name]), max));
  const all = record.readAll(root);
  const problems = [];

  if (flags.id !== undefined && !/^[a-z0-9][a-z0-9-]{0,60}$/.test(flags.id)) {
    throw new Problem('--id may only hold lower-case letters, digits and dashes');
  }
  let rec = flags.id ? all.find((r) => r.id === flags.id) : null;
  let note = '';
  if (!rec) {
    // The same rule said twice becomes one record, not two.
    const rule = text('rule', 240);
    const twin = rule && all.find((r) => ['active', 'pending'].includes(r.status) && normal(r.rule) === normal(rule));
    if (twin) { rec = twin; note = ` (same rule as the existing record, updated instead of added)`; }
  }
  const isNew = !rec;
  // (An id that holds a secret, or that names a kind of secret followed by what looks like
  // its value, as in "door-pin-4821", is not taken: the id is then made from the rule as kept.)
  const holdsAValue = (id) => { const m = id.match(NAMES_A_SECRET); return Boolean(m) && (/\d.*\d/.test(m[2]) || /^\d+$/.test(m[2])); };
  const takeId = flags.id && record.safeId(root, flags.id, text('rule', 240) || (rec && rec.rule) || '') === flags.id && !holdsAValue(flags.id);
  if (isNew) rec = { ...record.blank(), id: takeId ? flags.id : '', said_by: 'Claude', date: stamp() };

  for (const [flag, key, max] of [['rule', 'rule', 240], ['why', 'why', 300], ['source', 'source', 240],
    ['kind', 'kind', 20], ['enforce', 'enforce', 10], ['said-by', 'said_by', 90], ['supersedes', 'supersedes', 61]]) {
    const value = text(flag, max);
    if (value !== undefined) rec[key] = value;
  }
  if (flags['applies-to'] !== undefined) {
    const before = rec.trigger || {};
    rec.applies_to = list(clean(flags['applies-to']));
    rec.trigger = defaultTrigger(rec.applies_to);
    // A new scope without a folder keeps what the rule was recognised by: a lesson's
    // pattern for the ways that failed must not be lost by scoping it to its task.
    const generic = Object.values(TASKS).map((task) => task.command);
    if (!globsOf(rec.applies_to).length) {
      if (before.command_regex && !generic.includes(before.command_regex)) rec.trigger = { tools: before.tools || ['Bash'], command_regex: before.command_regex };
      else if (before.content_regex) rec.trigger = { ...rec.trigger, tools: before.tools || rec.trigger.tools, content_regex: before.content_regex };
    }
    if (flags['depends-on'] === undefined) {
      rec.depends_on = globsOf(rec.applies_to).map((g) => g.replace(/\/?\*+.*$/, '')).filter((p) => p && isTracked(root, p));
    }
  }
  if (flags.tools !== undefined) rec.trigger.tools = list(flags.tools);
  for (const [flag, key] of [['path-glob', 'path_glob'], ['command-regex', 'command_regex'], ['content-regex', 'content_regex']]) {
    if (flags[flag] !== undefined) rec.trigger[key] = clean(flags[flag]).trim();
  }
  if (flags['ends-when'] !== undefined) {
    rec.ends_when = list(clean(flags['ends-when'])).map((item) => {
      // "until Friday" and the like become something code can check.
      if (!/^prose:/.test(item)) return item;
      const typed = guessEnd(`until ${item.slice(6)}`, root)[0];
      return typed && !typed.startsWith('prose:') ? typed : item;
    });
  }
  if (flags['depends-on'] !== undefined) rec.depends_on = list(clean(flags['depends-on']));
  // What the rule refers to, when nobody says: the paths it names that exist in the
  // project, and the commands it quotes, as the prompt hook works it out for a rule said
  // in passing. Without it a rule recorded here could never go stale. (Not for a lesson:
  // a file in the command that failed is not what the lesson depends on.)
  else if (rec.kind !== 'lesson' && (isNew || !rec.depends_on.length || flags['applies-to'] !== undefined)) {
    const said = `${rec.rule} ${rec.source}`;
    const named = pathsIn(said, root, { bare: false }).map((p) => p.replace(/\/\*\*$/, '')).filter((p) => isTracked(root, p));
    rec.depends_on = [...new Set([...(flags['applies-to'] !== undefined || isNew ? globsOf(rec.applies_to).map((g) => g.replace(/\/?\*+.*$/, '')).filter((p) => p && isTracked(root, p)) : []),
      ...named, ...commandsIn(said)])];
  }

  // --- checks ---
  if (!rec.rule) problems.push('--rule is missing: one imperative line, such as "Do not edit files in src/billing/."');
  if (!rec.why || rec.why.length < 3) problems.push('--why is missing: the reason behind the rule. If none was given, say so ("The user gave no reason").');
  if (!rec.source) problems.push('--source is missing: a short quote of the words this rule came from, or the command that failed.');
  if (!record.KINDS.includes(rec.kind)) problems.push(`--kind must be one of: ${record.KINDS.join(', ')}`);
  if (!record.ENFORCE.includes(rec.enforce)) problems.push(`--enforce must be one of: ${record.ENFORCE.join(', ')}`);
  // "user" alone says little: the name git knows is added.
  if (rec.said_by === 'user') rec.said_by = record.userSaid(root);
  if (!record.roleOf(rec.said_by)) problems.push(`--said-by must be one of: ${record.SAID_BY.join(', ')}`);
  if (!rec.applies_to.length) rec.applies_to = ['all'];
  for (const scope of rec.applies_to) {
    if (scope === 'all' || /^task:[a-z][a-z0-9-]*$/.test(scope)) continue;
    if (path.isAbsolute(scope) || scope.includes('..')) problems.push(`--applies-to "${scope}": give a path inside the project, such as src/billing/**`);
  }
  // (Not for a lesson: its source is the command that failed, and a file named in that
  // command is not where the lesson applies.)
  if (rec.applies_to.includes('all') && !flags['project-wide'] && rec.kind !== 'lesson') {
    const named = pathsIn(`${rec.source} ${rec.rule}`, root);
    if (named.length) {
      problems.push(`--applies-to is "all", but the rule names ${named.map((n) => `\`${n.replace(/\/\*\*$/, '')}\``).join(', ')}, which exists. ` +
        `Use --applies-to "${named.join(',')}", or add --project-wide if the rule really is for the whole project.`);
    }
  }
  const trigger = rec.trigger || {};
  checkRegex('command-regex', trigger.command_regex, problems);
  checkRegex('content-regex', trigger.content_regex, problems);
  for (const tool of trigger.tools || []) {
    if (!['Edit', 'Write', 'Bash'].includes(tool)) problems.push(`--tools "${tool}": use Edit, Write or Bash`);
  }
  if (['prohibition', 'convention'].includes(rec.kind) && !trigger.path_glob && !trigger.command_regex && !trigger.content_regex) {
    problems.push(`a ${rec.kind} for the whole project needs a way to recognise the tool call it is about. Keep the scope as it is and add one of: ` +
      `--command-regex '<regex for the shell command>', --path-glob "**/*.ext" (the files it is about), --content-regex '<regex for the text written>'. ` +
      'If no tool call can show it, use --kind decision instead.');
  }
  for (const item of rec.ends_when) {
    if (/^(branch-merged|file-exists|file-missing|tag):\S+$/.test(item) || /^date:\d{4}-\d{2}-\d{2}$/.test(item) || /^prose:.+/.test(item)) continue;
    problems.push(`--ends-when "${item}": use branch-merged:<name>, date:YYYY-MM-DD, file-exists:<path>, file-missing:<path>, tag:<name> or "prose:<text>"`);
  }
  const replaced = rec.supersedes ? all.find((r) => r.id === rec.supersedes) : null;
  if (rec.supersedes && !replaced) problems.push(`--supersedes "${rec.supersedes}": no such record. Run: precedent list`);
  if (problems.length) throw new Problem(`not saved:\n  - ${problems.join('\n  - ')}`);

  if (!rec.id) rec.id = record.makeId(rec.rule, all.map((r) => r.id));
  if (['pending', 'unconfirmed'].includes(rec.status) || isNew) { rec.status = 'active'; rec.asked = 0; }
  let saved = record.write(root, rec);
  // The rule it replaces: the one named, and any that still says to do what this one says not to.
  const olds = [...(replaced ? [replaced] : []), ...supersede.outdatedBy(saved, record.readAll(root)).filter((r) => !replaced || r.id !== replaced.id)];
  if (olds.length) saved = supersede.replace(root, saved, olds);
  // "Both stand": the open question is closed, and not raised again for this pair.
  if (flags['both-stand']) saved = record.write(root, { ...saved, stands_with: [...new Set([...saved.stands_with, ...saved.contradicts])], contradicts: [] });
  // Does it contradict a rule that is still in force? Said now, settled by the person.
  const { against } = contradictions.flag(root, saved);
  const changed = regenerate(root);
  saved = record.read(root, saved.id);
  return [`saved ${saved.id} (${saved.status})${note}`, ...show(saved),
    ...olds.map((old) => `  replaces: ${old.id} ("${old.rule}")${old.origin ? `, whose line in ${old.origin} was rewritten in place` : ''}`),
    ...contradictions.notice(saved, against),
    wrote(saved, changed)].join('\n');
}

function show(rec) {
  const t = rec.trigger || {};
  const trigger = [t.tools && t.tools.join('/'), t.path_glob && `path ${t.path_glob}`, t.command_regex && `command /${t.command_regex}/`,
    t.content_regex && `content /${t.content_regex}/`].filter(Boolean).join(', ');
  // What will happen when a tool call is recognised, so nobody is surprised by a block.
  const effect = trigger ? effectOf(rec) : '';
  return [
    `  rule: ${rec.rule}`,
    `  why: ${rec.why || '(none given)'}`,
    `  said by: ${record.sourceWords(rec)}`,
    `  kind: ${rec.kind}; applies to: ${rec.applies_to.join(', ')}${trigger ? `; recognised by: ${trigger}` : ''}${effect ? ` (${effect})` : ''}`,
    rec.ends_when.length ? `  ends when: ${rec.ends_when.join(', ')}` : null,
    rec.ended_reason ? `  ${rec.status}: ${rec.ended_reason}` : null,
  ].filter(Boolean);
}

const wrote = (rec, changed) => `  written to: .claude/memory/${rec.id}.md${changed.length ? ', ' + changed.join(', ') : ''}`;

function mustFind(root, id) {
  if (!id) throw new Problem('give the id of the record. Run: precedent list');
  const rec = /^[a-z0-9][a-z0-9-]{0,60}$/.test(id) ? record.read(root, id) : null;
  if (!rec) throw new Problem(`no record "${id}". Run: precedent list`);
  return rec;
}

// Saves a rule as it was said: the words are the quote, and what code can read from them
// (the reason, a folder, an end, a command) fills in the rest, as for a rule said in passing.
function cmdRemember(root, flags, rest) {
  const words = oneLine(scrubberFor(root)(rest.join(' ')), 240);
  if (!words) throw new Problem('say the rule to remember, with the reason if there is one: precedent remember "never ... because ..."');
  const all = record.readAll(root);
  const twin = all.find((r) => ['active', 'pending'].includes(r.status) && [r.source, r.rule].some((text) => normal(text) === normal(words)));
  if (twin) return [`already kept as ${twin.id} (${twin.status}); nothing was added`, ...show(twin)].join('\n');
  const { also, ...guess } = guessFields(words, root); // (`also` is for the prompt hook: the sentence after the rule)
  let saved = record.write(root, {
    ...record.blank(), ...guess, why: guess.why || 'not stated by the user',
    id: record.makeId(guess.rule, all.map((r) => r.id)), status: 'active', said_by: record.userSaid(root), date: stamp(), source: words,
  });
  const olds = supersede.outdatedBy(saved, record.readAll(root));
  if (olds.length) saved = supersede.replace(root, saved, olds);
  const { against } = contradictions.flag(root, saved);
  const changed = regenerate(root);
  saved = record.read(root, saved.id);
  return [`saved ${saved.id} (${saved.status})`, ...show(saved),
    ...olds.map((old) => `  replaces: ${old.id} ("${old.rule}")${old.origin ? `, whose line in ${old.origin} was rewritten in place` : ''}`),
    ...contradictions.notice(saved, against),
    wrote(saved, changed),
    `  to change its wording, scope or end: precedent record --id ${saved.id} --rule "..." --applies-to "..." --ends-when "..."`].join('\n');
}

// What is in force, for a person: most important first, with how each rule is enforced.
function cmdRules(root) {
  const all = record.readAll(root);
  const active = all.filter((r) => r.status === 'active').sort(priority.mostImportantFirst(root));
  const over = all.filter((r) => ['ended', 'stale', 'superseded'].includes(r.status)).length;
  const history = over ? `${over} more ended, went stale or ${over === 1 ? 'was' : 'were'} replaced; .claude/memory/INDEX.md lists them with the reason.` : '';
  if (!active.length) return ['no rule is in force for this project yet. Say one in passing, or: precedent remember "<the rule, and why>"', history].filter(Boolean).join('\n');
  const lines = [`${active.length} rule${active.length === 1 ? ' is' : 's are'} in force here, most important first.`];
  active.forEach((rec, i) => lines.push(
    `${i + 1}. ${rec.rule} (id: ${rec.id})`,
    `   why: ${rec.why || 'no reason was given at the time'}`,
    `   said by: ${record.sourceWords(rec)}`,
    `   applies to: ${record.scopeWords(rec)}${rec.ends_when.length ? `; ends when: ${rec.ends_when.map(record.endWords).join(', or ')}` : ''}`,
    `   enforced: ${enforcement(rec)}`));
  return [...lines, history].filter(Boolean).join('\n');
}

function cmdEnd(root, flags, rest) {
  const rec = mustFind(root, rest[0]);
  const reason = oneLine(scrubberFor(root)(flags.reason || rest.slice(1).join(' ')), 240);
  if (!reason) throw new Problem('--reason is missing: say why the rule no longer applies');
  const saved = record.write(root, { ...rec, status: 'ended', ended_reason: `${reason} (ended ${today()})` });
  const changed = regenerate(root);
  return [`ended ${saved.id}`, ...show(saved), wrote(saved, changed)].join('\n');
}

function cmdDismiss(root, flags, rest) {
  const rec = mustFind(root, rest[0]);
  if (!['pending', 'unconfirmed'].includes(rec.status)) throw new Problem(`"${rec.id}" is ${rec.status}, not provisional. Use: precedent end ${rec.id} --reason "..." (or precedent forget ${rec.id})`);
  record.remove(root, rec.id);
  return `dismissed ${rec.id}: nothing was kept`;
}

function cmdForget(root, flags, rest) {
  const rec = mustFind(root, rest[0]);
  record.remove(root, rec.id);
  const changed = regenerate(root);
  return `forgot ${rec.id}${changed.length ? `; updated ${changed.join(', ')}` : ''}`;
}

function cmdList(root, flags) {
  const records = record.readAll(root).filter((r) => flags.all || ['active', 'pending', 'unconfirmed'].includes(r.status));
  if (!records.length) return 'no rules recorded for this project yet';
  return records.map((r) => [`${r.id} (${r.status}${r.status === 'active' && r.enforce === 'block' ? ', blocked when broken' : ''})`, ...show(r)].join('\n')).join('\n');
}

// What a rule does when a tool call is recognised, in a few words.
function effectOf(rec) {
  const t = rec.trigger || {};
  if (t.command_regex || t.content_regex) return rec.applies_to.some((a) => a.startsWith('task:')) ? 'shown once per session when the task comes up' : 'a matching call is stopped';
  if (t.path_glob) return rec.kind === 'prohibition' && bansChanging(rec) ? 'every change there is stopped' : 'shown once per session before the first change there';
  return 'kept in CLAUDE.md and told at session start';
}

function cmdWhy(root, flags, rest, cwd) {
  if (!rest[0]) throw new Problem('give a path: precedent why src/some/file.js');
  const rel = relative(root, path.resolve(cwd || process.cwd(), rest[0]));
  if (!rel) throw new Problem(`"${rest[0]}" is not inside this project`);
  const active = record.readAll(root).filter((r) => r.status === 'active');
  const globsOfRule = (r) => (r.trigger.path_glob ? glob.splitGlobs(r.trigger.path_glob) : globsOf(r.applies_to));
  const here = active.filter((r) => globsOfRule(r).length && glob.matches(globsOfRule(r), rel));
  const everywhere = active.filter((r) => !here.includes(r) && r.applies_to.includes('all') && !r.origin);
  const line = (r) => `  ${full(r)}\n    -> ${effectOf(r)}`;
  const head = here.length
    ? `${here.length} rule${here.length === 1 ? ' applies' : 's apply'} to ${rel}${everywhere.length ? `, and ${everywhere.length} to the whole project` : ''}.`
    : `no rule is specific to ${rel}; ${everywhere.length} appl${everywhere.length === 1 ? 'ies' : 'y'} to the whole project.`;
  return [head, ...here.map(line), ...(everywhere.length ? ['  For the whole project:', ...everywhere.map(line)] : [])].join('\n');
}

// Holds what is staged, or a diff, against the rules. Fails (code 1) when a rule is broken.
function cmdCheck(root, flags, rest, cwd) {
  let diff;
  let what = 'the staged changes';
  if (flags.diff !== undefined) {
    what = 'the diff';
    try { diff = fs.readFileSync(flags.diff === '-' ? 0 : path.resolve(cwd || process.cwd(), flags.diff), 'utf8'); } catch { throw new Problem(`cannot read the diff "${flags.diff}"`); }
  } else {
    diff = check.stagedDiff(root);
    if (diff === null) throw new Problem('this is not a git checkout, so nothing is staged. Give a diff instead: precedent check --diff <file>');
  }
  const files = check.parseDiff(diff);
  if (!files.length) return flags.diff !== undefined ? 'the diff changes no file, so there is nothing to check' : 'nothing is staged, so there is nothing to check';
  const result = check.report(files, root, what);
  return { code: result.ok ? 0 : 1, text: result.text };
}

// Makes `precedent check` a pre-commit hook of this checkout. Only ever on request, and
// never over a hook the project already has.
function cmdInstallGitHook(root) {
  const { RECORDER } = require('./context');
  const hooks = git(root, ['rev-parse', '--git-path', 'hooks']);
  if (!hooks) throw new Problem('this is not a git checkout, so there is no pre-commit hook to install');
  const file = path.resolve(root, hooks, 'pre-commit');
  const line = `node "${RECORDER}" check || exit 1`;
  let existing = null;
  try { existing = fs.readFileSync(file, 'utf8'); } catch { /* no hook yet */ }
  if (existing !== null && existing.includes(`"${RECORDER}" check`)) return `already installed: ${file} runs the check before every commit`;
  if (existing !== null) {
    return [`this checkout already has a pre-commit hook (${file}); it was left as it is.`,
      'To check the rules before every commit, add this line to it:', `  ${line}`].join('\n');
  }
  safeWrite(file, ['#!/bin/sh', '# Installed by `precedent install-git-hook`: before every commit, what is staged is held against',
    '# the rules in .claude/memory/. Delete this file to turn it off.',
    `if command -v node >/dev/null 2>&1 && [ -f "${RECORDER}" ]; then`, `  ${line}`, 'fi', ''].join('\n'), root);
  fs.chmodSync(file, 0o755);
  return [`installed ${file}`, '  before every commit, `precedent check` holds what is staged against the rules in .claude/memory/',
    '  a commit that breaks one is refused, with the rule, its why and who said it; delete the file to turn it off'].join('\n');
}

// Runs one command. Returns { code, text }.
function run(argv, cwd) {
  try {
    const { command, flags, rest } = parseArgs(argv);
    if (command === 'help') return { code: 0, text: USAGE };
    const root = projectRoot(cwd);
    const handler = { record: cmdRecord, remember: cmdRemember, rules: cmdRules, end: cmdEnd, dismiss: cmdDismiss, forget: cmdForget,
      list: cmdList, why: cmdWhy, check: cmdCheck, 'install-git-hook': cmdInstallGitHook }[command];
    const answer = handler(root, flags, rest, cwd);
    refreshChanged(); // the one-page INDEX.md follows every change
    require('./usage').rememberRemoved(root); // what the scrubber removed is remembered, as hashes
    if (typeof answer === 'object') return { code: answer.code, text: 'precedent: ' + answer.text };
    return { code: 0, text: 'precedent: ' + answer };
  } catch (error) {
    if (error instanceof Problem) return { code: 1, text: 'precedent: ' + error.message };
    return { code: 1, text: 'precedent: failed: ' + (error && error.message) };
  }
}

module.exports = { run, FLAGS, USAGE, list };
