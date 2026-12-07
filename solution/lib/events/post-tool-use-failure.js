'use strict';
// PostToolUseFailure (Bash): keep a short note of the failure, so that the fix can be
// recognised when it comes. Only the command and its first error line are kept, both
// scrubbed, and only in the session's temp state.

const state = require('../state');
const { projectRoot } = require('../project');
const { scrubberFor } = require('../scrub');
const { isRecorderCommand } = require('../allow');
const lessons = require('../lessons');
const { TAG } = require('../context');

module.exports = function postToolUseFailure(input) {
  if (input.tool_name !== 'Bash' || input.is_interrupt) return null;
  const raw = String((input.tool_input && input.tool_input.command) || '');
  if (!raw || isRecorderCommand(raw) || lessons.isRoutine(raw)) return null;

  const root = projectRoot(input.cwd);
  const clean = scrubberFor(root);
  // Scrub before shortening, so no half of a secret is left behind.
  const command = lessons.tidy(clean(raw)).slice(0, 200);
  const line = clean(lessons.firstErrorLine(input.error));

  const session = state.load(input.session_id);
  session.bashCalls = (session.bashCalls || 0) + 1;
  const seen = session.failures.some((f) => f.command === command);
  session.failures = [...session.failures.filter((f) => f.command !== command), { command, line, at: session.bashCalls }].slice(-10);
  state.save(input.session_id, session, root);
  if (seen) return null;
  return {
    hookSpecificOutput: {
      hookEventName: 'PostToolUseFailure',
      additionalContext: `${TAG} \`${command}\` failed with: ${line}. If another way of doing this works in this project, it is kept as a lesson ` +
        'for later sessions (the same thing started with a different tool is noticed by itself; anything else can be recorded with ' +
        '`nsit record --kind lesson --said-by observed-failure --source "<the failed command>" --rule "..." --why "..."`).',
    },
  };
};
