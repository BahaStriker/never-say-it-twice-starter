# Renamed to Precedent

**Their words:** nothing new since the last entry. This is the second half of their last message, quoted in the previous entry: "Also rename the Plugin (Project name) to "Precedent" aswell as the /nsit commands to /precedent".

**What I did:**

- I renamed the plugin and its marketplace entry to `precedent`, and the command from `nsit` to `precedent`. They asked for the plugin name and the slash commands; I renamed the command-line tool, the `[nsit]` message tag, the markers of the generated section in `CLAUDE.md`, the rules-file prefix and the test settings as well, so that one name is used everywhere. That wider rename is my reading, not something they spelled out.
- It was a mechanical replace in `solution/`, `tests/`, `docs/`, `README.md` and `.claude-plugin/` (46 files), with `solution/bin/nsit` moved to `solution/bin/precedent`. I did not touch the earlier work-log entries, `planning/kickoff-prompt.md`, `check`, `try-plugin` or the work-log part of `CLAUDE.md`. The GitHub repo keeps its name.
- I broke a test helper's export during the replace (13 test files failed to load), saw it in the next run and fixed it before committing.
- Fast suite: 139 pass. `claude plugin validate solution` passes. Commit `92ec765`.
- The job 4 slow scenarios I had started on the commit before the rename (`0b40978`, sonnet, frozen copy) finished: 3 of 3 passed, one try. No slow run has been done after the rename yet.

**Files changed:** 46 files under `solution/`, `tests/`, `docs/`, plus `README.md`, `.claude-plugin/marketplace.json`, `solution/NOTES.md`; `solution/bin/nsit` renamed to `solution/bin/precedent`; `.worklog/2026-12-08T004638Z-renamed-to-precedent.md`.

**Where it stands:** rename done and pushed. Next: item 4 of the second review (slash commands and the first-run note), then items 5, 6 and 8, the two new extensions, the README (item 7, last because it describes the rest), and the final slow runs.
