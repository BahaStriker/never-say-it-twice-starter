# Second review, item 6: team memory through git

**Their words:** nothing new since the last entry. This is item 6 of the second review they pasted ("Team memory through git").

**What I did:**

- I wrote `tests/unit/team.test.js` first; both tests failed.
- The review says rule files can be committed "without merge conflicts". That was not yet true: every session start rewrote a counter inside each rule file. I moved that counter into `.claude/memory/.usage.json` (where item 1 already counts how often a rule comes up) and the plugin now writes a `.gitignore` in `.claude/memory/` that keeps that one file out of git. The test checks that rule files are byte-identical after sessions, tool calls and prompts that only bring a rule up.
- At session start, rules that commits by someone else added, changed or removed since the last session here are announced in one line, to the person (the hook's `systemMessage`) and to Claude, once. "Someone else" is an author name other than `git config user.name`; "since the last session" is the range from the commit the last session started at to the current one.
- `INDEX.md` is now rebuilt at every session start, so it is right after a pull.
- A fault I hit and fixed on the way: the scrubber took the 40-character commit id for a secret and wrote `[removed]` into `.usage.json`, so nothing was ever announced. The id is now kept as 16 characters. The scrubber was right to do that; I did not loosen it.
- One existing expectation changed on purpose: the list of files a first session start adds now has `.gitignore` and `.usage.json` in `.claude/memory/`.
- The README part of this item (commit `.claude/memory/` to share it, or ignore it to keep it personal) is not written yet; it goes into the README rewrite, item 7.
- Fast suite: 149 pass. Commit `57e844a`.

**Files changed:**

- `solution/lib/team.js` (new), `solution/lib/usage.js`, `solution/lib/record.js`, `solution/lib/context.js`, `solution/lib/events/session-start.js`, `solution/lib/events/pre-tool-use.js`, `solution/lib/events/user-prompt-submit.js`, `solution/NOTES.md`
- `tests/unit/team.test.js` (new), `tests/unit/hooks.test.js`
- `.worklog/2026-12-08T010050Z-review-2-item-6-team-memory.md`

**Where it stands:** item 6 done except its README paragraph. Next: item 8 (the hygiene test outside a git checkout), the two extensions, the README, the final slow runs.
