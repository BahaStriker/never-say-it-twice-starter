'use strict';
// SessionStart: tell Claude what this project's memory holds.
// Skeleton for now: the record does not exist yet, so there is nothing to report.

module.exports = function sessionStart() {
  return {
    hookSpecificOutput: {
      hookEventName: 'SessionStart',
      additionalContext: '[nsit] Project memory is on. No rules are recorded for this project yet.',
    },
  };
};
