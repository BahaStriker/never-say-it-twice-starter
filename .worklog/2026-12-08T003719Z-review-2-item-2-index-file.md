# Second review, item 2: one summary file of everything that was kept

**Their words:** nothing new since the last entry. This is item 2 of the second review they pasted: "One summary file of everything that was kept".

**What I did:**

- I wrote `tests/unit/index-file.test.js` first. Both tests failed with "no such file" for `.claude/memory/INDEX.md`.
- I added `solution/lib/index-file.js`. `INDEX.md` has a table of the rules in force (status, rule, why, who and when, their words, where it applies, when it ends, how it is enforced), most important first, then a table of what ended, went stale or was replaced, each with its reason. Records that were noted and never confirmed are listed in a third, short table as not in force. The review asked for two sections; I added the third only for those records, because they are neither in force nor history.
- It is rewritten at the end of every hook and every `nsit` command in which a rule file was written or removed, through the same scrubbing write as every other file. The test plants a fake token in a rule's why and checks it is not in the index. Without rules there is no `INDEX.md`.
- One existing expectation changed on purpose: the hooks test that lists the files a first session start adds now lists `INDEX.md` too.
- I looked at the index produced for the public Python repo's record (24 rules in force, 3 in history); it reads as intended.
- Fast suite: 137 pass. Commit `edc168c`.

**Files changed:**

- `solution/lib/index-file.js` (new), `solution/lib/record.js`, `solution/lib/match.js`, `solution/lib/recorder.js`, `solution/hooks/run.js`, `solution/NOTES.md`
- `tests/unit/index-file.test.js` (new), `tests/unit/hooks.test.js`
- `.worklog/2026-12-08T003719Z-review-2-item-2-index-file.md`

**Where it stands:** item 2 done. Items 3 to 8 and the final slow runs are next.
