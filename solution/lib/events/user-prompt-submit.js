'use strict';
// UserPromptSubmit: the moment the person speaks.
//
//   1. A lasting instruction in the prompt is written down by the hook itself, as a
//      provisional record with their words, the date and a best guess at the rest.
//      Claude is asked to complete it; nothing depends on Claude choosing to remember.
//      A sentence the patterns are less sure about is shown to Claude with the command
//      that would keep it; that one is Claude's call.
//   2. A correction ("I told you...", "again") about an existing rule means the rule was
//      broken: from now on it is blocked, not just reminded.
//   3. Rules for a folder or a task are brought up when the prompt is about that folder
//      or task, and left out otherwise.
//   4. A rule that ends "when the redesign ships" is pointed out when the prompt sounds
//      like that has happened.

const record = require('../record');
const state = require('../state');
const recorder = require('../recorder');
const contradictions = require('../contradictions');
const usage = require('../usage');
const priority = require('../priority');
const conditions = require('../conditions');
const glob = require('../glob');
const { projectRoot, stamp } = require('../project');
const { scrubberFor } = require('../scrub');
const { TASKS, ownWords, decisionSentences, maybeSentences, sentenceAfter, guessFields, pathsIn } = require('../detect');
const { isProjectWide } = require('../generate');
const { TAG, full, pendingNotice, maybeNotice, recallNotice } = require('../context');

const CORRECTION = /\b(again|i told you|i said|i already|as i said|how many times|stop doing|still doing|once more|not again|keep(s)? (doing|breaking|ignoring))\b/i;
const ASKS_ABOUT_MEMORY = /\b(agreed?|agreement|decided|decisions?|rules?|conventions?|remember(ed)?)\b/i;
const HAPPENED = /\b(merged|shipped|released|landed|done|finished|signed off|approved|is out|went live|deployed)\b/i;

const FILLER = new Set(['this', 'that', 'with', 'from', 'have', 'until', 'because', 'never', 'always', 'dont', 'does',
  'will', 'when', 'then', 'they', 'them', 'there', 'were', 'been', 'about', 'again', 'told', 'said', 'stop', 'doing',
  'please', 'should', 'must', 'just', 'into', 'over', 'your', 'ours', 'what', 'which']);
const words = (text) => new Set(String(text).toLowerCase().replace(/['’]/g, '').split(/[^a-z0-9]+/).filter((w) => w.length >= 4 && !FILLER.has(w)));
const shared = (a, b) => [...words(a)].filter((w) => words(b).has(w)).length;

// Is the prompt about the folder or task this rule is for?
function isAbout(rec, prompt, promptPaths) {
  for (const scope of rec.applies_to) {
    if (scope.startsWith('task:')) {
      const task = TASKS[scope.slice(5)];
      if (task ? task.words.test(prompt) : new RegExp(`\\b${scope.slice(5)}\\b`, 'i').test(prompt)) return true;
    } else if (scope !== 'all') {
      if (promptPaths.some((p) => glob.matches([scope], p.replace(/\/\*\*$/, '')) || glob.matches([p], scope.replace(/\/?\*+.*$/, '')))) return true;
    }
  }
  const regex = rec.trigger && rec.trigger.command_regex;
  if (regex) {
    try { if (!/\[removed\\?\]/.test(regex) && new RegExp(regex).test(prompt)) return true; } catch { /* a bad regex matches nothing */ }
  }
  return false;
}

// A command the person typed: /precedent:remember, :rules, :why, :end, :forget. It is
// carried out here, in code, the moment it is typed, with their words exactly as typed.
// The skill of the same name only tells Claude to show the result.
const TYPED = /^\/precedent:(remember|rules|why|end|forget)(?:\s+([\s\S]*))?$/;
const ROOM = 8500;
function typedCommand(input, root, name, text) {
  const words = text ? text.split(/\s+/) : [];
  const argv = {
    remember: ['remember', text],
    rules: ['rules'],
    why: ['why', words[0] || ''],
    end: ['end', words[0] || '', '--reason', words.slice(1).join(' ') || 'ended by the user with /precedent:end'],
    forget: ['forget', words[0] || ''],
  }[name];
  let result = recorder.run(argv, input.cwd).text;
  // What a hook hands to Claude is cut off at 10,000 characters. A long answer is ended
  // at the last whole entry that fits, with where the rest is.
  if (result.length > ROOM) {
    const lines = result.split('\n');
    let size = 0;
    let end = 0;
    for (let i = 0; i < lines.length && size + lines[i].length + 1 <= ROOM; i++) {
      size += lines[i].length + 1;
      if (i + 1 === lines.length || /^(\d+\. |\S)/.test(lines[i + 1])) end = i + 1;
    }
    const rest = lines.slice(end).filter((line) => /^\d+\. /.test(line)).length;
    result = [...lines.slice(0, end), `(${rest ? `${rest} more are` : 'The rest is'} not shown here: .claude/memory/INDEX.md lists everything, and \`precedent ${name}\` in a terminal prints it all.)`].join('\n');
  }
  // A rule just saved is one this session has read.
  const saved = result.match(/^precedent: saved ([a-z0-9-]+) /);
  if (saved) {
    const session = state.load(input.session_id);
    if (!session.shown.includes(saved[1])) state.save(input.session_id, { ...session, shown: [...session.shown, saved[1]] }, root);
  }
  const context = `${TAG} /precedent:${name} was carried out by the plugin itself, in code, when it was typed. ` +
    `This is the result. Show it to the user as it is; run nothing more for it.\n${result}`;
  return { hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: scrubberFor(root)(context) } };
}

module.exports = function userPromptSubmit(input) {
  const root = projectRoot(input.cwd);
  const typed = String(input.prompt || '').trim().match(TYPED);
  if (typed) return typedCommand(input, root, typed[1], (typed[2] || '').trim());
  const prompt = ownWords(input.prompt).trim();
  const session = state.load(input.session_id);
  const before = JSON.stringify(session);
  session.pending = [];
  const parts = [];
  const cleanAnything = scrubberFor(root);

  let all = record.readAll(root);
  const maybe = maybeSentences(prompt);
  if (!all.length && !decisionSentences(prompt).length && !maybe.length) return null;

  // Rules that ended or went stale since the last look.
  const over = all.length ? conditions.review(root) : [];
  if (over.length) {
    parts.push([`${TAG} Checked against the project just now:`, ...over.map(conditions.overrideLine)].join('\n'));
    all = record.readAll(root);
  }
  const active = all.filter((r) => r.status === 'active');

  // 2. A correction about a rule that exists.
  let corrected = null;
  if (CORRECTION.test(prompt)) {
    corrected = active.map((rec) => ({ rec, score: shared(prompt, `${rec.rule} ${rec.source}`) }))
      .filter((x) => x.score >= 2).sort((a, b) => b.score - a.score).map((x) => x.rec)[0] || null;
    if (corrected) {
      corrected = record.write(root, { ...corrected, broken_count: corrected.broken_count + 1, enforce: 'block' });
      if (!session.shown.includes(corrected.id)) session.shown.push(corrected.id);
      parts.push([`${TAG} The user is correcting a break of a rule that was already recorded. It is now blocked when broken, not just reminded:`, full(corrected)].join('\n'));
    }
  }

  // 1. A new lasting instruction.
  const found = decisionSentences(prompt);
  if (found.length && !corrected) {
    // Scrub before anything is shortened or stored. (The branch a rule is said to end with
    // is a name by the person's own words, whether it exists yet or not: it is read from
    // the sentence first, only to tell the scrubber so.)
    const named = record.endNames(guessFields(found[0], root, { after: sentenceAfter(prompt, found[0]) }).ends_when);
    const clean = named.length ? scrubberFor(root, named) : cleanAnything;
    const source = clean(found.slice(0, 2).join(' ')).replace(/\s+/g, ' ').slice(0, 240);
    const known = all.find((r) => ['active', 'pending'].includes(r.status) &&
      (r.source === source || shared(source, r.source) >= Math.max(3, Math.ceil(words(source).size * 0.7))));
    if (!known) {
      // The sentence after the rule may say when it ends or why it exists; then it is part of the quote.
      const { also, ...guess } = guessFields(clean(found[0]).slice(0, 240), root, { after: clean(sentenceAfter(prompt, found[0])).slice(0, 200) });
      const quote = also && !source.includes(also) ? `${source} ${also}`.slice(0, 240) : source;
      // The scoring model, and any later reader, looks for a why. When the sentence gives
      // none, the record says so rather than leaving it empty.
      if (!guess.why) guess.why = 'not stated by the user';
      const rec = record.write(root, {
        ...record.blank(), ...guess,
        id: record.makeId(guess.rule, all.map((r) => r.id)),
        status: 'pending', said_by: record.userSaid(root), date: stamp(), source: quote,
      });
      session.pending = [rec.id];
      session.shown.push(rec.id); // Claude is reading it right now
      // A rule that is still in force and says otherwise: Claude asks which one wins.
      const { saved, against } = contradictions.flag(root, rec);
      parts.push([pendingNotice(saved), ...contradictions.notice(saved, against)].join('\n'));
    }
  }

  // 1b. A statement that might be meant to last: Claude is shown it and decides. Nothing is written.
  if (maybe.length) {
    const fresh = maybe.map((q) => cleanAnything(q).replace(/\s+/g, ' ').slice(0, 200))
      .filter((q) => !all.some((r) => ['active', 'pending'].includes(r.status) && shared(q, r.source) >= Math.max(3, Math.ceil(words(q).size * 0.7))));
    if (fresh.length) parts.push(maybeNotice(fresh.slice(0, 3), Math.max(0, fresh.length - 3)));
  }

  // 3. Rules for the folder or task the prompt is about, and rules for the whole project
  //    that this session was not shown (a long project has more than fit at the start)
  //    when the prompt is about what they are about; everything when asked what was agreed.
  const promptPaths = active.length ? pathsIn(prompt, root) : [];
  const asked = ASKS_ABOUT_MEMORY.test(prompt) && /\?\s*$|^\s*(what|which|why|who|when|list|show|remind)\b/i.test(prompt);
  // How well a rule fits the prompt: its folder or task is named, or (for a rule for the
  // whole project) it shares at least two telling words with it.
  const fit = (rec) => (asked ? 1 : !isProjectWide(rec) ? (isAbout(rec, prompt, promptPaths) ? 100 : 0) : (shared(prompt, rec.rule) >= 2 ? shared(prompt, rec.rule) : 0));
  const importance = priority.mostImportantFirst(root);
  const relevant = active.filter((rec) => !session.shown.includes(rec.id) && rec !== corrected)
    .map((rec) => ({ rec, fit: fit(rec) })).filter((x) => x.fit)
    .sort((a, b) => b.fit - a.fit || importance(a.rec, b.rec)).map((x) => x.rec).slice(0, asked ? 15 : 8);
  if (relevant.length) {
    usage.bump(root, relevant.map((rec) => rec.id));
    parts.push(recallNotice(relevant));
    session.shown.push(...relevant.map((r) => r.id));
  }

  // 4. A rule with an end condition in words, and a prompt that sounds like it happened.
  for (const rec of active) {
    const prose = rec.ends_when.filter((p) => p.startsWith('prose:')).map((p) => p.slice(6));
    if (!prose.length || !HAPPENED.test(prompt)) continue;
    if (prose.some((text) => shared(prompt, `${text} ${rec.rule}`) >= 1)) {
      parts.push(`${TAG} The rule "${rec.rule}" ends when: ${prose.join(', or ')}. If this message means that has happened, it is ended with: precedent end ${rec.id} --reason "..."`);
    }
  }

  if (JSON.stringify(session) !== before) state.save(input.session_id, session, root);
  if (!parts.length) return null;
  return { hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: scrubberFor(root)(parts.join('\n\n')) } };
};
