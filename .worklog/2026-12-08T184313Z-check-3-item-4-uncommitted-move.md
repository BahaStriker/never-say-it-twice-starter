# Independent check, item 4: a move that isn't committed

**Their words:** nothing new since the last entry. This is item 4 of the independent check they pasted ("A move that isn't committed doesn't say where the file went").

**What I did:**

- I wrote `tests/unit/moved-uncommitted.test.js` first, with the report's steps: a rule captured from a prompt by the hook, `mv src/old_helpers.js src/dates.js` without a commit, then SessionStart. Before the fix 3 of 4 tests failed ("no longer exists"); the fourth passed before and must keep passing: when it is not clear where a file went, nothing is claimed.
- When git's history has no rename for a missing path, the plugin now looks at the new and changed files in the working tree: a staged `git mv` says it outright; otherwise a file with the same content as the old file's last committed version; failing that, the only new or changed file of the same name. It reports "moved to `src/dates.js`", as for a committed rename. Moving the file back makes the rule active again.
- I added one thing the report did not ask for, because the same gap was there: a folder that is moved without a commit is found through its files.
- What does not count, on purpose: a file of the same name that was always in the project, and two candidates at once.
- My first version had no effect: the old code returned early when git's history had no rename, before the new lookup was reached. The tests showed it and I fixed that line.
- Fast suite: 178 pass. `./check`: no FAIL.

**Files changed:**

- `solution/lib/conditions.js`, `solution/lib/project.js`, `solution/NOTES.md`
- `tests/unit/moved-uncommitted.test.js` (new)
- this work-log entry

**Where it stands:** item 4 done and committed. That is the four items they called most important. Items 5 to 7 are next.
