'use strict';
// PreToolUse: for now, only approves the plugin's own recorder command.

const { isRecorderCommand } = require('../allow');

module.exports = function preToolUse(input) {
  if (input.tool_name === 'Bash' && isRecorderCommand(input.tool_input && input.tool_input.command)) {
    return {
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'allow',
        permissionDecisionReason: '[nsit] the project memory recorder',
      },
    };
  }
  return null;
};
