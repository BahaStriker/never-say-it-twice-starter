'use strict';
// PreToolUse: the authority on where a rule applies and whether it is enforced.
// Context added here reaches Claude only after the tool has run, so anything Claude must
// know before acting is a deny: the reason carries the rule, and Claude tries again.
//
//   - A call that goes against a rule (a prohibited path or command) is denied every time:
//     as a reminder the first time, as a block once the rule has been broken before.
//   - A call in a rule's territory (editing a file in a folder with a convention) is denied
//     once per session, so the rule is read before the first edit and not after it.
//   - A rule whose end condition is met, or whose code has moved, is never enforced.
//   - The plugin's own recorder command is approved, so recording never waits on a prompt.

const record = require('../record');
const state = require('../state');
const usage = require('../usage');
const conditions = require('../conditions');
const { projectRoot } = require('../project');
const { regenerate } = require('../generate');
const { isRecorderCommand } = require('../allow');
const { touches } = require('../match');
const { TAG, denyReason } = require('../context');

const answer = (fields) => ({ hookSpecificOutput: { hookEventName: 'PreToolUse', ...fields } });

module.exports = function preToolUse(input) {
  if (input.tool_name === 'Bash' && isRecorderCommand(input.tool_input && input.tool_input.command)) {
    return answer({ permissionDecision: 'allow', permissionDecisionReason: `${TAG} the project memory recorder` });
  }

  const root = projectRoot(input.cwd);
  const hits = [];
  const over = [];
  for (const rec of record.readAll(root).filter((r) => r.status === 'active')) {
    const how = touches(rec, input, root);
    if (!how) continue;
    // Look again before acting on it: it may have ended since the session started.
    const changed = conditions.check(rec, root);
    if (changed) { over.push(changed); continue; }
    // It came up: that is what the count of unused sessions is about.
    hits.push({ rec: rec.unused ? record.write(root, { ...rec, unused: 0 }) : rec, how });
  }
  if (over.length) regenerate(root);
  usage.bump(root, hits.map((hit) => hit.rec.id));

  const session = state.load(input.session_id);
  const stop = hits.filter((hit) => hit.how === 'breaks' || !session.shown.includes(hit.rec.id));
  if (!stop.length) {
    if (!over.length) return null;
    return answer({ additionalContext: [`${TAG} Checked before this action:`, ...over.map(conditions.overrideLine)].join('\n') });
  }

  for (const hit of stop) {
    if (hit.how === 'breaks') {
      hit.repeat = hit.rec.enforce === 'block' || hit.rec.broken_count > 0;
      hit.rec = record.write(root, { ...hit.rec, broken_count: hit.rec.broken_count + 1, enforce: hit.repeat ? 'block' : hit.rec.enforce });
    }
    if (!session.shown.includes(hit.rec.id)) session.shown.push(hit.rec.id);
  }
  state.save(input.session_id, session, root);
  return answer({ permissionDecision: 'deny', permissionDecisionReason: denyReason(stop) });
};
