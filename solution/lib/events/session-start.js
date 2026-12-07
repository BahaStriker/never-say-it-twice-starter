'use strict';
// SessionStart: bring the record up to date, write it out, and tell Claude what holds.
// CLAUDE.md was already read by the time this runs, so what is said here is what counts
// for this session; the regenerated files are for the next one.

const record = require('../record');
const state = require('../state');
const conditions = require('../conditions');
const { projectRoot } = require('../project');
const { regenerate, isProjectWide, launchFiles } = require('../generate');
const { importLines } = require('../imports');
const { sessionSummary } = require('../context');

module.exports = function sessionStart(input) {
  const root = projectRoot(input.cwd);

  // The lines already in the project's own CLAUDE.md and rules files are rules too.
  const imported = importLines(root);
  let records = record.readAll(root);

  // A record still provisional from an earlier session is kept as the user said it, so
  // nothing is lost. (After a compaction the turn may still be running: leave it alone.)
  const promoted = [];
  if (input.source !== 'compact') {
    for (const rec of records.filter((r) => r.status === 'pending')) {
      promoted.push(record.write(root, { ...rec, status: 'active' }));
    }
  }
  let overrides = [];
  if (records.length) {
    // Has anything ended, or lost the code it refers to, since last time?
    const changed = [...imported.replaced, ...imported.removed, ...conditions.review(root)];
    regenerate(root);
    importLines(root);
    records = record.readAll(root);
    // A stale line that still stands in a file Claude has just read is pointed out every time.
    const standing = records.filter((r) => r.status === 'stale' && r.origin && !changed.some((c) => c.id === r.id) && !/ moved to /.test(r.ended_reason));
    overrides = [...changed, ...standing].map(conditions.overrideLine);
    // A new or restarted conversation has been shown this summary and the files Claude
    // Code loads at launch: the rules for the whole project, and every line that stands
    // in CLAUDE.md or in a file it imports.
    const session = state.load(input.session_id);
    const atLaunch = launchFiles(root);
    const shown = records.filter((r) => r.status === 'active' && (isProjectWide(r) || atLaunch.includes(r.origin))).map((r) => r.id);
    if (shown.length || session.shown.length || session.pending.length) state.save(input.session_id, { ...session, shown, pending: [] }, root);
  }

  return {
    hookSpecificOutput: {
      hookEventName: 'SessionStart',
      additionalContext: sessionSummary(records, { promoted, overrides, imported: imported.added.length }),
    },
  };
};
