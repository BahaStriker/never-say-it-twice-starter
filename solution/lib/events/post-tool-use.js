'use strict';
// PostToolUse, after an edit: the lines Claude wrote are noted (see edits.js).
// PostToolUse (Bash), after a command that worked:
//   - if it fixes a command that failed a moment ago, keep the pair as a lesson;
//   - if it moves, removes or merges things, check right away whether a rule has ended
//     or lost the code it refers to, and say so.

const conditions = require('../conditions');
const state = require('../state');
const { isRecorderCommand } = require('../allow');
const { projectRoot } = require('../project');
const record = require('../record');
const lessons = require('../lessons');
const edits = require('../edits');
const { note: noteFailure } = require('./post-tool-use-failure');
const supersede = require('../supersede');
const { regenerate } = require('../generate');
const { scrubberFor } = require('../scrub');
const { TAG, full, lessonNotice } = require('../context');

const MOVES_THINGS = /(^|[;&|]\s*)(rm|mv)\b|\bgit\s+(mv|rm|merge|checkout|switch|pull|rebase|tag|branch|reset|cherry-pick)\b/;

module.exports = function postToolUse(input) {
  // An edit: the lines Claude wrote are noted, so a later session can tell when they were taken out again.
  if (['Edit', 'Write', 'MultiEdit', 'NotebookEdit'].includes(input.tool_name)) {
    edits.note(input, projectRoot(input.cwd));
    return null;
  }
  if (input.tool_name !== 'Bash') return null;
  let command = String((input.tool_input && input.tool_input.command) || '');

  // A rule Claude has just recorded is one it has read: no reminder needed this session.
  if (isRecorderCommand(command)) {
    const saved = String((input.tool_response && input.tool_response.stdout) || '').match(/^precedent: saved ([a-z0-9-]+) /);
    if (saved) {
      const session = state.load(input.session_id);
      if (!session.shown.includes(saved[1])) {
        session.shown.push(saved[1]);
        state.save(input.session_id, session, projectRoot(input.cwd));
      }
    }
    return null;
  }

  // A failure does not always arrive as one: behind a pipe ("npm test 2>&1 | tail") or from a
  // tool that exits 0 after doing nothing ("Ran 0 tests"), it arrives here. The output tells.
  const response = input.tool_response || {};
  let output = `${response.stdout || ''}\n${response.stderr || ''}`;
  if (!lessons.lookingAround(command) && lessons.failureLine(output)) {
    // Several attempts in one line, the last of which worked: note the others as failed
    // and carry on with the last as the success it was.
    const several = lessons.attemptsIn(command, output);
    if (!several) return noteFailure(input, 'PostToolUse', command, output);
    for (const failed of several.failed) noteFailure(input, 'PostToolUse', failed, output);
    command = several.worked;
    output = several.output;
  }

  const root = projectRoot(input.cwd);
  const parts = [];

  // Did this command fix one that failed a moment ago? Then that is how the project works.
  const session = state.load(input.session_id);
  const before = JSON.stringify(session);
  // Failures were stored scrubbed, so compare them with this command scrubbed the same way.
  const worked = scrubberFor(root)(command);
  let keptByItself = false;
  if (session.failures.length) {
    session.bashCalls = (session.bashCalls || 0) + 1;
    const recent = session.failures.filter((f) => session.bashCalls - f.at <= lessons.WINDOW);
    // Every recent failure that this command is another way of starting: one lesson for all.
    const fixed = recent.filter((f) => lessons.fixes(f, worked));
    keptByItself = fixed.length > 0;
    if (fixed.length) {
      const all = record.readAll(root);
      const lesson = lessons.lessonFrom(fixed, worked, all.map((r) => r.id));
      if (!all.some((r) => ['active', 'pending'].includes(r.status) && r.rule === lesson.rule)) {
        let saved = record.write(root, lesson);
        // An older line that still says to use the command that failed is replaced, in place.
        const olds = supersede.outdatedBy(saved, all);
        if (olds.length) saved = supersede.replace(root, saved, olds);
        regenerate(root);
        session.shown.push(saved.id);
        parts.push([`${TAG} Lesson kept for later sessions, from the failure and the fix just seen:`, full(saved),
          ...olds.map((old) => `It replaces "${old.rule}"${old.origin ? `, whose line in ${old.origin} was rewritten in place` : ''}. Ignore that older line, even where it still shows.`)].join('\n'));
      }
    }
    // The fixed one is settled, and a command that works now is no longer a failure.
    session.failures = recent.filter((f) => !fixed.includes(f) && f.command !== lessons.tidy(worked));
    // A different command that may be the right way: remembered until the turn ends, when
    // Claude is asked once whether it is a lesson.
    for (const failure of session.failures) {
      if (!failure.asked && lessons.looksRelated(failure, worked)) failure.instead = lessons.tidy(worked).slice(0, 200);
    }
  }

  // Attempts at one task (test, build, lint, ...) that end in a clean success: the working
  // command is how the task runs here, whatever the failed attempts looked like.
  const family = lessons.familyOf(worked);
  if (family && lessons.cleanSuccess(family, output)) {
    const final = lessons.tidy(worked);
    const attempts = (session.attempts || []).filter((a) => a.family === family);
    const since = [];
    for (let i = attempts.length - 1; i >= 0 && !attempts[i].ok; i--) since.unshift(attempts[i]);
    // Not the same command (that was a bug, fixed in between), and not what was just kept.
    const failures = since.filter((a) => a.command !== final && !lessons.fixes(a, worked));
    if (failures.length && !keptByItself) {
      const all = record.readAll(root);
      const lesson = lessons.chainLesson(family, failures, worked, all.map((r) => r.id));
      if (!all.some((r) => r.kind === 'lesson' && ['active', 'pending'].includes(r.status) && r.rule === lesson.rule)) {
        const saved = record.write(root, lesson);
        session.pending = [...session.pending, saved.id];
        session.shown.push(saved.id);
        parts.push(lessonNotice(saved));
      }
      // These failures are accounted for; the end of the turn asks about the lesson, not about them.
      session.failures = session.failures.filter((f) => !failures.some((a) => a.command === f.command));
    }
    session.attempts = [...(session.attempts || []), { family, command: final, ok: true }].slice(-20);
  }
  if (JSON.stringify(session) !== before) state.save(input.session_id, session, root);

  if (MOVES_THINGS.test(command)) {
    const changed = conditions.review(root);
    if (changed.length) parts.push([`${TAG} After this command, the project memory changed:`, ...changed.map(conditions.overrideLine)].join('\n'));
  }
  if (!parts.length) return null;
  return { hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: parts.join('\n\n') } };
};
