# Second review, item 7: the README; a last review round; the final slow runs

**Their words:** nothing new since the last entry. This covers item 7 of the second review they pasted ("A README that sells the project"), the Extensions list from their later message, and the closing step of the second review: "run the slow tests 3 times on the default model and on sonnet, update the results in the README, and make sure `./check` passes".

**What I did:**

- Before the final runs I asked the advisor model to review the whole round. It found a real gap in my item 3 work, which I confirmed with a failing test before fixing: a lesson that Claude rewords as "do not run `a`; run `b`" took `a` for the command it recommends and let it through; and scoping a lesson again replaced its pattern for the failing ways with a generic one. Both are fixed (commit `04511fd`), together with three smaller things from the same review: a command pattern did not match `cmd; next` without a space; `/precedent:rules` on a hundred rules was longer than a hook may hand over; and a formatter Claude runs in a later session could have been reported as someone else's change. I put these in one commit, which departs from the earlier "one commit per fix" rule: they came from one review and touch the same files.
- I had started the six slow tries on the commit before that (`f21c85d`). I stopped them when the gap was found. What had finished by then was clean (sonnet 15 of 15 scenarios, default model 12 of 12), but those runs do not count for the final code and are not in the README.
- I rewrote the README (333 lines before, 220 now): a "Why this one" section near the top with the evidence for each point, one line that answers the model question, a short results table, the five limits that matter most in one line each, the commands a person can use, how to share the memory through git, and the Extensions list with the two new ones. The long parts moved to `docs/evidence.md` (how each thing was checked, with the earlier misses), `docs/limits.md` (the full list, with the limits of everything added in this round) and `docs/record.md` (the file format).
- Final slow runs, on a frozen copy of `04511fd`, three tries in a row per model: `sonnet` (`claude-sonnet-5-5`) passed 7, 7 and 7 of 7, so 21 of 21; Claude Code's default model (`claude-fable-5-2`, read from the sessions' own logs) passed 7, 7 and 7 of 7, so 21 of 21. I checked each of the six result files for 7 tests, 0 failures and its own exit line, not only for "ok" lines.
- After the last try I searched all session logs of those runs for lines about changed-back lines, contradictions and rules from someone else: none in any of the 114 logs, as it should be when there is nothing to say.
- `git diff 04511fd HEAD -- solution tests` is empty: nothing under `solution/` or `tests/` changed after the runs.
- While the tries ran I ran the fast suite on other Node versions: it passes on Node 20, 22 and 26. Node 18 is not installed here and was not run, so the README no longer says "18 or later" as if that had been checked. `tests/run` itself needs Node 21 or later because it hands the runner a file pattern; I left that as it is, so that nothing under `tests/` changes after the runs.
- `./check`: no FAIL and no WARN on the tree as committed with this entry.

**Two readings of mine that are theirs to overrule:**

- Item 3 says a lesson about tests applies to running tests, not to everything. I scoped the "run the tests with ..." kind of lesson to its task. A lesson of the kind "use `pnpm test`, not `npm test`" still applies to the whole project, because it says which runner the project uses and because it is what replaces the wrong line in `CLAUDE.md`.
- They asked to rename the plugin and the slash commands to Precedent. I also renamed the command-line tool (`nsit` to `precedent`), the message tag, the markers in `CLAUDE.md` and the rules-file prefix, so one name is used everywhere.

**Not done, or not verified:**

- The wording replay through real sessions (24 of 24 kept, 0 of 12 became a rule) was measured at commit `2e21d53` and not repeated on the final code.
- Extension 2 (contradictions), `precedent check`, the git hook, the team announcement, and `/precedent:why`, `:end`, `:forget` are covered by fast tests only; no real session was played for them.
- An interactive session (not `-p`) has not been played by me; `docs/interactive-run.md` is for them to drive.

**Files changed:**

- `README.md`, `docs/evidence.md`, `docs/limits.md`, `docs/record.md` (new), `docs/demo-script.md`
- `solution/lib/lessons.js`, `solution/lib/match.js`, `solution/lib/recorder.js`, `solution/lib/edits.js`, `solution/lib/events/stop.js`, `solution/lib/events/user-prompt-submit.js`, `solution/NOTES.md`
- `tests/unit/lesson-chains.test.js`, `tests/unit/long-project.test.js`, `tests/unit/reverted.test.js`
- this work-log entry

**Where it stands:** done: all eight items of the second review, both extensions, and the rename, with the final results in the README. Waiting for them on three things only they can do or decide: the two readings above; playing `docs/interactive-run.md` by hand; and the licence and the demo video, which were open before this round.
