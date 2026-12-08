# Second review, item 1: CLAUDE.md stays short on a long project

**Their words:** nothing new since the last entry. This is item 1 of the second review they pasted (quoted in the previous entry as a pasted block): "Keep CLAUDE.md short, even on a long project".

**What I did:**

- I wrote `tests/unit/long-project.test.js` first: 100 rules (40 command bans, 30 conventions with nothing a hook can match, 30 rules for ten folders). Before the change it failed with "70 rules written into CLAUDE.md".
- I added `solution/lib/priority.js` (most important first: blocks, broken before, comes up most, newest; twelve at most) and `solution/lib/usage.js` (how often a rule came up, in `.claude/memory/.usage.json`, written through the same scrubbing write as everything else).
- `CLAUDE.md`'s generated section and the session-start summary now show the same twelve in the same order and end with one line for the rest.
- The rules not shown are still enforced: one with a trigger is stopped at its first touch because the session was not shown it; one without a trigger comes back with a message that is about what it is about, closest fit first, eight at most. The test checks all hundred.
- Rules for a folder now share one rules file per folder; a rule for one file in it says "Only `path`:" on its line.
- One existing test changed on purpose: the flow test called the recorder directly and then expected silence when the same sentence was said again. With the new recall, a session that was never shown the rule gets it back. The test now models what really happens (Claude runs the recorder through Bash, so the session knows the rule), and also checks the new behaviour in a fresh session.
- Fast suite: 135 pass. Commit `b02b6e8`. Not rerun yet: the slow suite (it runs at the end of this list, three times on each model).

**Files changed:**

- `solution/lib/priority.js`, `solution/lib/usage.js` (new)
- `solution/lib/generate.js`, `solution/lib/context.js`, `solution/lib/events/session-start.js`, `solution/lib/events/pre-tool-use.js`, `solution/lib/events/user-prompt-submit.js`
- `solution/NOTES.md`
- `tests/unit/long-project.test.js` (new), `tests/unit/flow.test.js`
- `.worklog/2026-12-08T003336Z-review-2-item-1-short-claude-md.md`

**Where it stands:** item 1 done. Items 2 to 8 and the final slow runs are next.
