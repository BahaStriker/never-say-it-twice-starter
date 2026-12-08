'use strict';
// .claude/memory/INDEX.md: everything that was kept, on one page, rewritten whenever a
// rule changes. The rule files are the record; this is the same record for a reader: for
// every rule the why, who said it and when, their words, where it applies, when it ends
// and how it is enforced, and below that what is no longer in force, with the reason.

const fs = require('fs');
const path = require('path');
const record = require('./record');
const priority = require('./priority');
const { memoryDir } = require('./project');
const { safeWrite } = require('./safe-write');
const { breaksByBeingThere } = require('./match');
const { openFor } = require('./contradictions');

const NAME = 'INDEX.md';
const fileFor = (root) => path.join(memoryDir(root), NAME);

// How a rule is enforced, in a few words. This is what the hooks do with it (see match.js
// and events/pre-tool-use.js); nothing here is a promise that Claude will remember.
function enforcement(rec) {
  const t = rec.trigger || {};
  const blocks = rec.enforce === 'block' || rec.broken_count > 0;
  const stopped = (what) => (blocks ? `${what} is blocked (broken ${rec.broken_count} time${rec.broken_count === 1 ? '' : 's'})`
    : `${what} is stopped: reminded the first time, blocked after that`);
  const isTask = rec.applies_to.some((scope) => scope.startsWith('task:'));
  const hasPlace = t.path_glob || rec.applies_to.some((scope) => scope !== 'all' && !scope.startsWith('task:'));
  if (t.content_regex) return stopped('writing matching text');
  if (t.command_regex && isTask && rec.kind === 'lesson' && rec.said_by === 'observed-failure') {
    return `${stopped('a way of running it that is known to fail')}; shown once per session before another command for that task`;
  }
  if (t.command_regex) return isTask ? 'shown once per session, before the first command of that task runs' : stopped('a matching command');
  if (hasPlace) return breaksByBeingThere(rec) ? stopped('every change there') : 'shown once per session, before the first change there';
  if (isTask) return 'brought up when a message is about that task';
  if (rec.origin) return `stands in ${rec.origin}, which Claude Code reads at every start`;
  return 'told at session start, and brought up when a message is about it';
}

const WHO = { 'observed-failure': 'a failed command', Claude: 'Claude' };
function whoAndWhen(rec) {
  const who = rec.said_by === 'CLAUDE.md' ? `the project's own ${rec.origin || 'CLAUDE.md'}` : WHO[rec.said_by] || rec.said_by;
  return `${who}, ${rec.date}`;
}
function theirWords(rec) {
  if (!rec.source) return 'not kept';
  if (rec.said_by === 'CLAUDE.md' && rec.source === rec.rule) return 'the line as it stands there';
  return rec.said_by === 'observed-failure' ? `\`${rec.source}\`` : `"${rec.source}"`;
}

const STATUS = { superseded: 'replaced' };
const cell = (text) => String(text).replace(/\s+/g, ' ').trim().replace(/\|/g, '\\|');
const table = (head, rows) => [`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...rows.map((cells) => `| ${cells.map(cell).join(' | ')} |`)];

function textFor(records, root) {
  const common = (rec) => [rec.rule, rec.why || 'no reason was given at the time', whoAndWhen(rec), theirWords(rec), record.scopeWords(rec)];
  const active = records.filter((r) => r.status === 'active').sort(priority.mostImportantFirst(root));
  const over = records.filter((r) => ['ended', 'stale', 'superseded'].includes(r.status));
  const noted = records.filter((r) => ['pending', 'unconfirmed'].includes(r.status));
  const lines = ['# Project memory: everything that was kept', '',
    '<!-- Written by precedent from the rule files in this folder, whenever one changes. Change a rule with the `precedent` command, not here. -->', '',
    `${active.length} rule${active.length === 1 ? ' is' : 's are'} in force; ${over.length} ${over.length === 1 ? 'is' : 'are'} no longer in force and kept as history.` +
    ' Each rule has a file of its own in this folder, named after its id.', '',
    '## In force', ''];
  if (active.length) {
    lines.push(...table(['Status', 'Rule', 'Why', 'Who and when', 'Their words', 'Applies to', 'Ends when', 'Enforced'], active.map((rec) => [
      (rec.enforce === 'block' ? 'active, blocks' : 'active') + (openFor(rec, records).length ? `, contradicts ${openFor(rec, records).map((id) => `\`${id}\``).join(', ')}` : ''), ...common(rec),
      rec.ends_when.length ? rec.ends_when.map(record.endWords).join(', or ') : 'never (until someone ends it)', enforcement(rec)])));
  } else lines.push('No rule is in force right now.');
  lines.push('', '## No longer in force', '');
  if (over.length) {
    lines.push(...table(['Status', 'Rule', 'Why', 'Who and when', 'Their words', 'Applied to', 'Why it is no longer in force'],
      over.map((rec) => [STATUS[rec.status] || rec.status, ...common(rec), rec.ended_reason || 'no reason was kept'])));
  } else lines.push('Nothing has ended, gone stale or been replaced yet.');
  if (noted.length) {
    lines.push('', '## Noted, not confirmed (not in force)', '',
      ...table(['Status', 'Rule', 'Why', 'Who and when', 'Their words', 'Would apply to', 'What happens next'], noted.map((rec) => [rec.status, ...common(rec),
        rec.status === 'pending' ? 'waits for Claude to complete or dismiss it in the turn it was said in'
          : 'shown once at the next session start; dropped after two sessions without an answer'])));
  }
  return lines.join('\n') + '\n';
}

// Rewrites the index of one project. Without rules there is no index.
function refresh(root) {
  const records = record.readAll(root);
  const file = fileFor(root);
  if (!records.length) { fs.rmSync(file, { force: true }); return; }
  const text = textFor(records, root);
  let before = null;
  try { before = fs.readFileSync(file, 'utf8'); } catch { /* not there yet */ }
  if (before !== text) safeWrite(file, text, root);
}

// Called once at the end of every hook and every `precedent` command: the projects whose rule
// files were written or removed in this process get their index rewritten.
function refreshChanged() {
  for (const root of record.changedProjects()) refresh(root);
}

module.exports = { NAME, enforcement, refresh, refreshChanged };
