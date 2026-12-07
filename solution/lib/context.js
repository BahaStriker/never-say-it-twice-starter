'use strict';
// The words the hooks put into the conversation. Written as facts about the project, and
// always starting with [nsit] so they can be told apart from everything else.

const path = require('path');
const record = require('./record');
const { isProjectWide } = require('./generate');

const TAG = '[nsit]';
const RECORDER = path.join(__dirname, '..', 'bin', 'nsit');

// A rule with everything a later session needs: what, why, who said it, when, and where.
function full(rec) {
  const why = rec.why ? ` Why: ${rec.why.replace(/[.]+$/, '')}.` : '';
  const until = rec.ends_when.length ? ` Ends when ${rec.ends_when.map(record.endWords).join(', or ')}.` : '';
  return `- ${rec.rule}${/[.!]$/.test(rec.rule) ? '' : '.'}${why} Said by ${record.sourceWords(rec)}. Applies to ${record.scopeWords(rec)}.${until} (id: ${rec.id})`;
}

// How to use the recorder, in two lines.
function recorderHelp() {
  return `Rules are kept in .claude/memory/ and only the \`nsit\` command writes there (it is pre-approved; full path: ${RECORDER}). ` +
    'When the user states a lasting rule or decision, record it with `nsit record --rule "..." --why "..." --source "<their words>"`; `nsit list` shows the record, `nsit help` the options.';
}

// What a new session is told.
function sessionSummary(records, { promoted = [] } = {}) {
  const active = records.filter((r) => r.status === 'active');
  const wide = active.filter(isProjectWide);
  const scoped = active.length - wide.length;
  const lines = [];
  if (!active.length) {
    lines.push(`${TAG} Project memory is on. No rules are recorded for this project yet.`);
  } else {
    lines.push(`${TAG} Project memory. These rules were agreed for this project and are in force:`);
    lines.push(...wide.map(full));
    if (scoped) lines.push(`${scoped} more rule${scoped === 1 ? ' applies' : 's apply'} only to certain folders or tasks; ${scoped === 1 ? 'it is' : 'they are'} shown when that folder or task comes up.`);
  }
  if (promoted.length) {
    const n = promoted.length;
    lines.push(`${n} rule${n === 1 ? ' was' : 's were'} noted in an earlier session and kept in the user's own words. ` +
      'A rule whose wording is vague can be refined with `nsit record --id <id> --rule "..." --why "..."`.');
  }
  lines.push(recorderHelp());
  return lines.join('\n');
}

// What Claude is told when the hook has just saved a provisional record from the prompt.
function pendingNotice(rec) {
  const guess = [
    `rule: ${rec.rule}`,
    `why: ${rec.why || '(not found in the message)'}`,
    `kind: ${rec.kind}`,
    `applies to: ${rec.applies_to.join(', ')}`,
    rec.ends_when.length ? `ends when: ${rec.ends_when.join(', ')}` : null,
  ].filter(Boolean).join('; ');
  return [
    `${TAG} This message seems to state a lasting rule or decision, so a provisional record was saved: id \`${rec.id}\`, quote: "${rec.source}".`,
    `Current guess: ${guess}.`,
    `It is completed in this turn with one command, giving only the fields that need improving (one imperative line for the rule, the real reason for the why):`,
    `  nsit record --id ${rec.id} --rule "..." --why "..." [--kind decision|convention|lesson|prohibition] [--applies-to "src/dir/**"|all|task:tests] [--command-regex "..."] [--ends-when branch-merged:<name>|date:YYYY-MM-DD|file-exists:<path>|file-missing:<path>|tag:<name>|"prose:<text>"]`,
    `If the message holds no lasting rule for this project, the record is removed with: nsit dismiss ${rec.id}`,
    `Both commands are pre-approved (full path: ${RECORDER}). The rest of the user's request is handled as usual.`,
  ].join('\n');
}

module.exports = { TAG, RECORDER, full, recorderHelp, sessionSummary, pendingNotice };
