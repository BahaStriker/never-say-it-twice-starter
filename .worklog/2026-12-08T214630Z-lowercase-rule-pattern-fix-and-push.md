# The lowercase rule: a misfire found before pushing, then pushed

**Their words:** nothing new since the last entry.

**What I did:**

- A correction to my last entry first: it says "then pushed" and "done and pushed". When I wrote it nothing was pushed yet. I had committed locally and asked the advisor for a last review before pushing.
- The advisor asked for one more check: a lowercase name in the fields the hooks enforce with. I played it through the hooks. With a name the project has, everything worked: the pattern keeps the name, the command is stopped, a lesson about such a script works.
- With a name the project does not have, I found a real defect. The name is removed from the rule's command pattern, and the "[removed]" left there was read by the regular expression as a set of letters: a rule about `npm run kiwi-seed-2` stopped `npm run d`.
- I fixed it: every place that turns a stored pattern into a regular expression now treats a pattern with the mark in it as matching nothing. The rule then no longer blocks (the stated cost of an unknown name), and it never blocks another command. Test failing before (deny for `npm run d`), passing after.
- Fast suite: 258 pass, 0 fail. Because a hook changed, I ran the slow suite again on a frozen copy of `b037aa3` (`sonnet`): 7 of 7. `./check`: All good.
- README and `docs/evidence.md` now name `b037aa3` as the closing run; the README bullet says six blind rounds; `docs/limits.md` and NOTES 71 describe the pattern fix.
- I pushed the five commits after `7ed12de` to `origin main` and checked that the remote is at the same commit.
- I tried the way back in a scratch copy (restoring `solution/`, `tests/`, `README.md` and `docs/` from `7ed12de`, keeping the work log): the fast tests pass there. I did not do it in the repo.

**Files changed:**

- `solution/lib/match.js`, `solution/lib/check.js`, `solution/lib/lessons.js`, `solution/lib/events/user-prompt-submit.js`, `solution/NOTES.md`
- `tests/unit/lowercase-passphrases.test.js`
- `README.md`, `docs/evidence.md`, `docs/limits.md`
- this work-log entry

**Where it stands:** done and pushed. Waiting for them on one question: keep the lowercase rule, or go back to `7ed12de` for the code. The rule keeps no lowercase passphrase in the sixth blind set (0 of 20), and it removes a lowercase name with a number that the project does not have (9 of 10 ordinary sentences in a project that has none of the names, 1 of 10 in one that has them). That cost is larger than what I told them before they chose.
