'use strict';
// SessionStart: bring the record up to date, write it out, and tell Claude what holds.
// CLAUDE.md was already read by the time this runs, so what is said here is what counts
// for this session; the regenerated files are for the next one.

const record = require('../record');
const state = require('../state');
const conditions = require('../conditions');
const { projectRoot, git } = require('../project');
const { regenerate, isProjectWide, launchFiles } = require('../generate');
const { importLines } = require('../imports');
const { refresh: refreshIndex } = require('../index-file');
const { ownFiles } = require('../own-files');
const { leavesNoDoubt } = require('../detect');
const { sessionSummary } = require('../context');
const priority = require('../priority');
const usage = require('../usage');
const team = require('../team');
const edits = require('../edits');
const contradictions = require('../contradictions');
const { scrubberFor } = require('../scrub');

// What the person is told the first time: what was read, what is tracked, and how to look.
function welcome(files, tracked) {
  const names = files.length > 1 ? `${files.slice(0, -1).join(', ')} and ${files[files.length - 1]}` : files[0];
  const one = files.length === 1;
  const took = !files.length ? 'It found no instruction file to read, so it starts empty.'
    : tracked ? `It read ${names} and now tracks ${tracked} of ${one ? 'its' : 'their'} instruction lines; the file${one ? ' itself was' : 's themselves were'} not changed.`
      : `It read ${names} and found no instruction line it can check, so it starts empty; the file${one ? ' itself was' : 's themselves were'} not changed.`;
  return [`Precedent is on for this project. ${took}`,
    'Say a rule in passing and it is kept with who said it, when and why, and enforced by hooks.',
    '/precedent:rules shows what is in force; /precedent:remember <text> saves a rule in your own words.'].join('\n');
}

module.exports = function sessionStart(input) {
  const root = projectRoot(input.cwd);

  const newConversation = input.source === 'startup' || input.source === 'clear';
  // The first session in this project: nothing has been kept here yet.
  const firstTime = input.source === 'startup' && !record.readAll(root).length;
  // The lines already in the project's own CLAUDE.md and rules files are rules too.
  const imported = importLines(root);
  let records = record.readAll(root);

  // A record still provisional from an earlier session: nobody completed or dismissed it.
  // If its words leave no doubt ("from now on", "never", "until ...") it becomes a rule as
  // the user said it. Otherwise it is kept as unconfirmed: shown once, never written out or
  // enforced, and dropped after two sessions without an answer.
  // (After a compaction or a resume the turn may still be running: nothing is touched.)
  const promoted = [];
  const unconfirmed = [];
  // Only a new conversation counts as a session here. Resuming one, as a harness may do
  // for every turn, must not use up the two sessions an unconfirmed record is kept for.
  if (input.source === 'startup' || input.source === 'clear') {
    for (const rec of records) {
      if (rec.status === 'pending') {
        if (record.roleOf(rec.said_by) === 'user' && leavesNoDoubt(rec.source)) promoted.push(contradictions.flag(root, record.write(root, { ...rec, status: 'active' })).saved);
        else unconfirmed.push(record.write(root, { ...rec, status: 'unconfirmed', asked: 1 }));
      } else if (rec.status === 'unconfirmed') {
        if (rec.asked >= 2) record.remove(root, rec.id);
        else record.write(root, { ...rec, asked: rec.asked + 1 });
      }
    }
    records = record.readAll(root);
  }
  // A rule that a tool call or a prompt could bring up, and that has not come up for many
  // sessions, may not matter any more. It is pointed out; ending it is the person's call.
  // (Counted per checkout, beside the rule files and not in them: see usage.js.)
  const retireAfter = Number(process.env.PRECEDENT_RETIRE_AFTER) || 20;
  let idle = [];
  let news = '';
  if ((input.source === 'startup' || input.source === 'clear') && records.length) {
    const canComeUp = (rec) => rec.trigger.path_glob || rec.trigger.command_regex || rec.applies_to.some((a) => a !== 'all');
    // (Sixteen characters of the commit id: the whole of it looks like a secret to the
    // scrubber, which would take it out of the file it is kept in.)
    const head = git(root, ['rev-parse', '--short=16', 'HEAD']) || '';
    const counted = usage.sessionStarted(root, records.filter((rec) => rec.status === 'active' && !rec.origin && canComeUp(rec)).map((rec) => rec.id), head);
    idle = records.filter((rec) => counted.idle[rec.id] >= retireAfter).map((rec) => ({ rec, sessions: counted.idle[rec.id] }));
    // Rules that came in through git from someone else since the last session here.
    const arrived = team.arrivedSince(root, counted.lastHead, head);
    news = team.newsLine(arrived);
    // A rule that came in that way may contradict one that was agreed here.
    for (const a of arrived) if (a.how === 'new' && a.rec.status === 'active') contradictions.flag(root, a.rec);
    if (arrived.length) records = record.readAll(root);
  }
  let overrides = [];
  // Lines the project wrote in CLAUDE.md itself are already in front of Claude and are not
  // repeated. What the record added is told, with who said it, when and why: the most
  // important rules in full, the others as a count. Those come up where they apply.
  const tell = () => priority.split(records.filter((r) => r.status === 'active' && isProjectWide(r) && r.said_by !== 'CLAUDE.md'), root);
  let told = tell();
  if (records.length) {
    // Has anything ended, or lost the code it refers to, since last time?
    const changed = [...imported.replaced, ...imported.removed, ...conditions.review(root)];
    regenerate(root);
    importLines(root);
    records = record.readAll(root);
    told = tell();
    // A stale line that still stands in a file Claude has just read is pointed out every time.
    const standing = records.filter((r) => r.status === 'stale' && r.origin && !changed.some((c) => c.id === r.id) && !/ moved to /.test(r.ended_reason));
    overrides = [...changed, ...standing].map(conditions.overrideLine);
    // A new or restarted conversation has been shown this summary and the files Claude
    // Code loads at launch: the rules for the whole project, and every line that stands
    // in CLAUDE.md or in a file it imports.
    const session = state.load(input.session_id);
    const atLaunch = launchFiles(root);
    const shown = records.filter((r) => r.status === 'active' && (told.shown.includes(r) || atLaunch.includes(r.origin))).map((r) => r.id);
    // After a compaction or a resume the turn may still be running: what is waiting to be
    // completed at its end stays. What Claude "was shown" is reset either way, because the
    // context it was shown in is gone: a folder rule is shown again before the next edit.
    const pending = newConversation ? [] : session.pending;
    if (shown.length || session.shown.length || session.pending.length) state.save(input.session_id, { ...session, shown, pending }, root);
    // The one page that lists everything is rebuilt from the rule files at every start,
    // also when nothing changed here: rule files may have come in with a pull.
    refreshIndex(root);
  }

  // Lines an earlier session wrote that someone has taken out or rewritten since: said once.
  const clean = scrubberFor(root);
  const back = newConversation ? edits.changedBack(root, input.session_id) : [];
  const backLines = back.slice(0, 3).map((b) => clean(`Changed back since an earlier session: ${b.gone} of the ${b.total} line${b.total === 1 ? '' : 's'} Claude wrote in \`${b.rel}\` on ${b.at} ${b.gone === 1 ? 'is' : 'are'} gone or rewritten (${b.how}).`));
  if (back.length > 3) backLines.push(`The same goes for ${back.length - 3} more file${back.length === 4 ? '' : 's'}.`);
  const toPerson = [firstTime ? welcome(ownFiles(root), imported.added.length) : '', clean(news),
    back.length ? `Precedent noticed that lines Claude wrote in ${back.slice(0, 3).map((b) => `\`${b.rel}\``).join(', ')} were changed back since an earlier session. Claude will ask once whether a rule is behind it.` : '',
  ].filter(Boolean).join('\n');

  return {
    // What the person is told: once what was taken in, and whatever is news to them.
    // Everything else goes to Claude.
    ...(toPerson ? { systemMessage: toPerson } : {}),
    hookSpecificOutput: {
      hookEventName: 'SessionStart',
      additionalContext: sessionSummary(records, { wide: told.shown, more: told.more.length, news: clean(news), open: contradictions.unsettled(records), changedBack: backLines, promoted, unconfirmed, overrides, idle, imported: imported.added.length }),
    },
  };
};
