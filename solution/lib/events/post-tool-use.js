'use strict';
// PostToolUse (Bash): after a command that moves, removes or merges things, check right
// away whether a rule has ended or lost the code it refers to, and say so.

const conditions = require('../conditions');
const { projectRoot } = require('../project');
const { TAG } = require('../context');

const MOVES_THINGS = /(^|[;&|]\s*)(rm|mv)\b|\bgit\s+(mv|rm|merge|checkout|switch|pull|rebase|tag|branch|reset|cherry-pick)\b/;

module.exports = function postToolUse(input) {
  if (input.tool_name !== 'Bash') return null;
  const command = String((input.tool_input && input.tool_input.command) || '');
  if (!MOVES_THINGS.test(command)) return null;
  const changed = conditions.review(projectRoot(input.cwd));
  if (!changed.length) return null;
  return {
    hookSpecificOutput: {
      hookEventName: 'PostToolUse',
      additionalContext: [`${TAG} After this command, the project memory changed:`, ...changed.map(conditions.overrideLine)].join('\n'),
    },
  };
};
