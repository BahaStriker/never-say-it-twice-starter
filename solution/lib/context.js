'use strict';
// The words the hooks put into the conversation. Written as facts about the project, and
// always starting with [precedent] so they can be told apart from everything else.

const path = require('path');
const record = require('./record');
const { isProjectWide } = require('./generate');

const TAG = '[precedent]';
const RECORDER = path.join(__dirname, '..', 'bin', 'precedent');

// A rule with everything a later session needs: what, why, who said it, when, and where.
function full(rec) {
  const why = rec.why ? ` Why: ${rec.why.replace(/[.]+$/, '')}.` : '';
  const until = rec.ends_when.length ? ` Ends when ${rec.ends_when.map(record.endWords).join(', or ')}.` : '';
  return `- ${rec.rule}${/[.!]$/.test(rec.rule) ? '' : '.'}${why} Said by ${record.sourceWords(rec)}. Applies to ${record.scopeWords(rec)}.${until} (id: ${rec.id})`;
}

// How to use the recorder, in two lines.
function recorderHelp() {
  return `Rules are kept in .claude/memory/ and only the \`precedent\` command writes there (it is pre-approved; full path: ${RECORDER}). ` +
    'When the user states a lasting rule or decision, record it with `precedent record --rule "..." --why "..." --source "<their words>"`; `precedent list` shows the record, `precedent help` the options.';
}

// What a new session is told.
// `wide` are the rules for the whole project that are shown in full (the most important
// ones, see priority.js) and `more` is how many others there are.
function sessionSummary(records, { wide = [], more = 0, news = '', changedBack = [], open = [], promoted = [], unconfirmed = [], overrides = [], idle = [], imported = 0 } = {}) {
  const active = records.filter((r) => r.status === 'active');
  const scoped = active.filter((r) => !isProjectWide(r) && r.said_by !== 'CLAUDE.md').length;
  const lines = [];
  if (wide.length) {
    lines.push(`${TAG} Project memory. These rules were agreed for this project and are in force:`);
    lines.push(...wide.map(full));
    if (more) lines.push(`${more} more rule${more === 1 ? ' is' : 's are'} in force and kept in .claude/memory/. Each is brought up, or stops the action, where it applies; \`precedent list\` shows them all.`);
  } else {
    lines.push(`${TAG} Project memory is on.${active.length ? '' : ' No rules are in force right now.'}`);
  }
  if (news) lines.push(news);
  if (scoped) lines.push(`${scoped} more rule${scoped === 1 ? ' applies' : 's apply'} only to certain folders or tasks; ${scoped === 1 ? 'it is' : 'they are'} shown when that folder or task comes up.`);
  if (imported) lines.push(`${imported} instruction line${imported === 1 ? '' : 's'} from the project's own instruction files ${imported === 1 ? 'is' : 'are'} now tracked in the record, so a line that goes out of date can be replaced where it stands.`);
  if (promoted.length) {
    const n = promoted.length;
    lines.push(`${n} rule${n === 1 ? ' was' : 's were'} noted in an earlier session and kept in the user's own words. ` +
      'A rule whose wording is vague can be refined with `precedent record --id <id> --rule "..." --why "..."`.');
  }
  if (unconfirmed.length) {
    lines.push('Noted in an earlier session but never confirmed, so NOT in force. Each is shown this once:');
    for (const rec of unconfirmed) {
      lines.push(rec.kind === 'lesson'
        ? `- ${rec.rule} Why: ${rec.why}. To keep it: precedent record --id ${rec.id}  To drop it: precedent dismiss ${rec.id}`
        : `- "${rec.source}" To keep it: precedent record --id ${rec.id} --rule "..." --why "..."  To drop it: precedent dismiss ${rec.id}`);
    }
  }
  if (overrides.length) {
    lines.push('No longer in force, as checked against the project just now:', ...overrides);
  }
  for (const { rec, sessions } of idle) {
    lines.push(`The rule "${rec.rule}" has not come up in ${sessions} sessions. If it no longer matters, it is retired with: precedent end ${rec.id} --reason "..."`);
  }
  for (const { rec, other } of open.slice(0, 3)) {
    lines.push(`Not settled which one wins: "${rec.rule}" (${rec.id}) contradicts "${other.rule}" (${other.id}). Both are in force. ` +
      `When the user says which: precedent record --id ${rec.id} --supersedes ${other.id} (the newer wins), precedent forget ${rec.id} (the older wins), ` +
      `or precedent record --id ${rec.id} --both-stand.`);
  }
  if (changedBack.length) {
    lines.push(...changedBack,
      'If that was done for a reason that should hold from now on, it belongs in the project memory. Carry on with what the user asks; ' +
      'at the end of your reply, ask them once, in one sentence, whether a rule is behind it. If they name one, keep it with: ' +
      'precedent remember "<their words>". This is not brought up again.');
  }
  lines.push(recorderHelp());
  return lines.join('\n');
}

// What Claude is told when the hook has just saved a provisional record from the prompt.
function pendingNotice(rec) {
  const guess = [
    `rule: ${rec.rule}`,
    `why: ${rec.why}`,
    `kind: ${rec.kind}`,
    `applies to: ${rec.applies_to.join(', ')}`,
    rec.ends_when.length ? `ends when: ${rec.ends_when.join(', ')}` : null,
  ].filter(Boolean).join('; ');
  return [
    `${TAG} This message seems to state a lasting rule or decision, so a provisional record was saved: id \`${rec.id}\`, quote: "${rec.source}".`,
    `Current guess: ${guess}.`,
    `It is completed in this turn with one command, giving only the fields that need improving (one imperative line for the rule, the real reason for the why):`,
    `  precedent record --id ${rec.id} --rule "..." --why "..." [--kind decision|convention|lesson|prohibition] [--applies-to "src/dir/**"|all|task:tests] [--command-regex "..."] [--ends-when branch-merged:<name>|date:YYYY-MM-DD|file-exists:<path>|file-missing:<path>|tag:<name>|"prose:<text>"]`,
    `If the message holds no lasting rule for this project, the record is removed with: precedent dismiss ${rec.id}`,
    `Both commands are pre-approved (full path: ${RECORDER}). The rest of the user's request is handled as usual.`,
  ].join('\n');
}

// What Claude is told when a sentence might be a lasting rule but the hook is not sure
// enough to write it down itself.
function maybeNotice(quotes, more) {
  return [
    `${TAG} Said in this message: ${quotes.map((q) => `"${q}"`).join('; ')}${more ? `; and ${more} more statement${more === 1 ? '' : 's'}` : ''}.`,
    'Anything in it that is meant to hold beyond the task at hand (a rule, a decision, a convention, a constraint, a fact about how this project works) is kept, in this turn, with one pre-approved command per item:',
    '  precedent record --rule "<one imperative line>" --why "<the reason given, or that none was given>" --source "<their words>" --said-by user [--applies-to "src/dir/**"|task:tests|all]',
    'What only concerns the current task, such as a description of the bug at hand, is not recorded, and that needs no mention in the reply.',
  ].join('\n');
}

// What Claude is told when attempts at a task ended in a command that works.
function lessonNotice(rec) {
  return [
    `${TAG} Noted from this turn, as a possible lesson for later sessions:`,
    full(rec),
    `If that is how this project does it, keep it with: precedent record --id ${rec.id} (add --rule "..." or --why "..." to improve the wording).`,
    `If it was a one-off, such as a bug that was fixed in between, drop it with: precedent dismiss ${rec.id}`,
  ].join('\n');
}

// Why a tool call was stopped. The rule, its reason and where it came from are all quoted,
// so Claude can act on it without looking anything up.
function denyReason(hits) {
  const lines = [];
  for (const { rec, how, repeat } of hits) {
    if (how === 'breaks' && repeat) {
      lines.push(`${TAG} Blocked. This rule has been broken before (${rec.broken_count} time${rec.broken_count === 1 ? '' : 's'}), so the action is blocked rather than reminded again:`);
    } else if (how === 'breaks') {
      lines.push(`${TAG} Not run: this action goes against a rule of this project.`);
    } else {
      lines.push(`${TAG} Not run yet: a rule of this project applies here. It is shown once per session.`);
    }
    lines.push(full(rec));
    if (how === 'breaks') {
      lines.push(`Do it the way the rule says. If the user has just asked for exactly this action, tell them this rule stands in the way; ` +
        `once they say it no longer applies, end it with: precedent end ${rec.id} --reason "..."`);
    } else {
      lines.push('Repeat the action in a way that follows the rule.');
    }
  }
  return lines.join('\n');
}

// Rules that fit what the user is asking about, brought up with the prompt.
function recallNotice(records) {
  return [`${TAG} Agreed earlier for this project, and relevant to this message:`, ...records.map(full)].join('\n');
}

module.exports = { TAG, RECORDER, full, recorderHelp, sessionSummary, pendingNotice, maybeNotice, lessonNotice, denyReason, recallNotice };
