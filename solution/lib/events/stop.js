'use strict';
// Stop: two things are asked for once, at the end of the turn they belong to, and never twice.
//   - A record noted from this turn's prompt that is still provisional: complete or dismiss it.
//   - A command that failed, followed by a different command that worked: is that a lesson?
//     (The same thing started another way was already kept without asking.)

const record = require('../record');
const state = require('../state');
const lessons = require('../lessons');
const { projectRoot } = require('../project');
const { TAG } = require('../context');

module.exports = function stop(input) {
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
  if (waiting.length) {
    const rec = waiting[0];
    reasons.push(`${TAG} The provisional record \`${rec.id}\` (from: "${rec.source}") is still waiting. ` +
      `Complete it with the recorder: nsit record --id ${rec.id} --rule "..." --why "..." ` +
      `or, if it is not a lasting rule for this project, run: nsit dismiss ${rec.id}`);
  }
  const lessonsKept = record.readAll(root).filter((r) => r.kind === 'lesson');
  for (const failure of open) {
    if (lessonsKept.some((r) => r.source.includes(failure.command) || r.rule.includes(failure.command))) continue;
    reasons.push(`${TAG} In this turn \`${failure.command}\` failed with: ${failure.line}. Later \`${failure.instead}\` worked. ` +
      'If that is how this project does it, it is kept for later sessions with: ' +
      `nsit record --kind lesson --said-by observed-failure --source '${failure.command}' ` +
      `--rule 'Use \`${failure.instead}\`, not \`${failure.command}\`.' --why '<what the failure showed>' --command-regex '${lessons.commandRegex(failure.command)}' ` +
      'If the failure was a one-off, such as a bug that is now fixed, nothing needs to be recorded.');
  }
  if (!reasons.length) return null;
  return { decision: 'block', reason: reasons.join('\n') };
};
