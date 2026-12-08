# Independent check, item 2: rules recorded directly never go stale

**Their words:** nothing new since the last entry. This is item 2 of the independent check they pasted ("Rules Claude records directly never go stale").

**What I did:**

- I wrote `tests/unit/depends-on.test.js` first, with the report's exact command. Before the fix 2 of its 3 tests failed: the record had no `depends_on`. The third test passed before and after; it guards what must not be taken (a path that does not exist, a lesson's failed command).
- The recorder now works out what a rule refers to when `--depends-on` is not given: the paths named in `--rule`, `--source` and `--applies-to` that exist in the project, and the commands the rule quotes. It does so for a new record, and for one completed with `--id` whose `depends_on` is still empty. An explicit `--depends-on` stays as given when the record is edited later.
- The report's steps now end as asked: after `git mv src/old_helpers.js src/dates.js` and a commit, SessionStart marks the rule stale with "`src/old_helpers.js` moved to `src/dates.js`".
- One decision of mine: a lesson is left out, because the file in a command that failed is not what the lesson depends on (the lesson "use `npm start`, not `node src/api/index.js`" should not go stale when that file is renamed).
- Fast suite: 170 pass. `./check`: no FAIL.

**Files changed:**

- `solution/lib/recorder.js`, `solution/NOTES.md`
- `tests/unit/depends-on.test.js` (new)
- this work-log entry

**Where it stands:** item 2 done and committed. Items 3 to 7 are next.
