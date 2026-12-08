'use strict';
// Stop: asked once, at the end of the turn it belongs to, and never twice.
//   - A record noted from this turn's prompt that is still provisional: complete or dismiss it.
//   - A lesson noted from attempts at a task in this turn: keep or drop it.
//   - A command that failed, followed by a different command that worked: is that a lesson?
//     (The same thing started another way was already kept without asking.)

const record = require('../record');
const state = require('../state');
const lessons = require('../lessons');
const edits = require('../edits');
const { projectRoot } = require('../project');
const { TAG } = require('../context');

module.exports = function stop(input) {
  // What Claude wrote in this session is settled against the files as they stand now.
  edits.settle(projectRoot(input.cwd), input.session_id);
  const session = state.load(input.session_id);
  const open = session.failures.filter((f) => f.instead && !f.asked);
  if (!session.pending.length && !open.length) return null;

  const root = projectRoot(input.cwd);
  const ids = session.pending;
  session.pending = [];
  for (const failure of open) failure.asked = true;
  state.save(input.session_id, session, root);
  if (input.stop_hook_active) return null;

  const reasons = [];
  const waiting = ids.map((id) => record.read(root, id)).filter((rec) => rec && rec.status === 'pending');
  for (const rec of waiting) {
    if (rec.kind === 'lesson') {
      reasons.push(`${TAG} A possible lesson from this turn is waiting: ${rec.rule} Why: ${rec.why}. ` +
        `If that is how this project does it, keep it with: precedent record --id ${rec.id} (add --rule "..." or --why "..." to improve the wording). ` +
        `If it was a one-off, such as a bug that was fixed in between, drop it with: precedent dismiss ${rec.id}`);
    } else {
      reasons.push(`${TAG} The provisional record \`${rec.id}\` (from: "${rec.source}") is still waiting. ` +
        `Complete it with the recorder: precedent record --id ${rec.id} --rule "..." --why "..." ` +
        `or, if it is not a lasting rule for this project, run: precedent dismiss ${rec.id}`);
    }
  }
  const lessonsKept = record.readAll(root).filter((r) => r.kind === 'lesson');
  for (const failure of open) {
    if (lessonsKept.some((r) => r.source.includes(failure.command) || r.rule.includes(failure.command))) continue;
    reasons.push(`${TAG} In this turn \`${failure.command}\` failed with: ${failure.line}. Later \`${failure.instead}\` worked. ` +
      'If that is how this project does it, it is kept for later sessions with: ' +
      `precedent record --kind lesson --said-by observed-failure --source '${failure.command}' ` +
      `--rule 'Use \`${failure.instead}\`, not \`${failure.command}\`.' --why '<what the failure showed>' --command-regex '${lessons.commandRegex(failure.command)}' ` +
      'If the failure was a one-off, such as a bug that is now fixed, nothing needs to be recorded.');
  }
  if (!reasons.length) return null;
  return { decision: 'block', reason: reasons.join('\n') };
};
