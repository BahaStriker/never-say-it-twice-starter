'use strict';
// UserPromptSubmit: when the person states something meant to last, the hook itself writes
// a provisional record, with their words, the date and its best guess at the rest. Claude
// is then asked to complete it. Nothing depends on Claude choosing to remember.

const record = require('../record');
const state = require('../state');
const { projectRoot, today } = require('../project');
const { scrubberFor } = require('../scrub');
const { decisionSentences, guessFields } = require('../detect');
const { pendingNotice } = require('../context');

module.exports = function userPromptSubmit(input) {
  const root = projectRoot(input.cwd);
  const session = state.load(input.session_id);
  const hadPending = session.pending.length > 0;
  session.pending = [];
  const parts = [];

  const found = decisionSentences(input.prompt);
  if (found.length) {
    // Scrub before anything is shortened or stored.
    const clean = scrubberFor(root);
    const source = clean(found.slice(0, 2).join(' ')).replace(/\s+/g, ' ').slice(0, 240);
    const all = record.readAll(root);
    const known = all.find((r) => r.source === source && ['active', 'pending'].includes(r.status));
    if (!known) {
      const guess = guessFields(clean(found[0]).slice(0, 240), root);
      const rec = record.write(root, {
        ...record.blank(), ...guess,
        id: record.makeId(guess.rule, all.map((r) => r.id)),
        status: 'pending', said_by: 'user', date: today(), source,
      });
      session.pending = [rec.id];
      parts.push(pendingNotice(rec));
    }
  }

  if (session.pending.length || hadPending) state.save(input.session_id, session, root);
  if (!parts.length) return null;
  return { hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: parts.join('\n\n') } };
};
