'use strict';
// Stop: if the record noted from this turn's prompt is still provisional, ask once for it
// to be completed or dismissed. It never asks twice for one prompt.

const record = require('../record');
const state = require('../state');
const { projectRoot } = require('../project');
const { TAG } = require('../context');

module.exports = function stop(input) {
  const session = state.load(input.session_id);
  if (!session.pending.length) return null;
  const root = projectRoot(input.cwd);
  const ids = session.pending;
  session.pending = [];
  state.save(input.session_id, session, root);
  if (input.stop_hook_active) return null;

  const waiting = ids.map((id) => record.read(root, id)).filter((rec) => rec && rec.status === 'pending');
  if (!waiting.length) return null;
  const rec = waiting[0];
  return {
    decision: 'block',
    reason: `${TAG} The provisional record \`${rec.id}\` (from: "${rec.source}") is still waiting. ` +
      `Complete it with the recorder: nsit record --id ${rec.id} --rule "..." --why "..." ` +
      `or, if it is not a lasting rule for this project, run: nsit dismiss ${rec.id}`,
  };
};
