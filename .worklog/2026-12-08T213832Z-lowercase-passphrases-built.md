# The lowercase-passphrase rule, built

**Their words:**

> Build it

**What I did:**

- They answered my question from the last reply: yes, remove all-lowercase passphrases unless the project knows them. I had recommended leaving it.
- Before writing code I asked the advisor to check the design. It named four things that would break (what the scrubber remembers eating dates; ids judged differently on different paths; a passphrase that already stands on a password line of a project file; a "same text" loophole) and told me to measure dot-joined words separately. I left dot-joined words out of the rule and dropped the "same text" idea.
- I wrote the tests first (`tests/unit/lowercase-passphrases.test.js`): 6 of 9 failed on `7ed12de`, 3 were guards that passed.
- I built the rule in `solution/lib/scrub.js`: a word written all in lower case, two words or more and a number joined by "-" or "_", goes unless it is known. Known means: every word in it is an everyday tech word (a fixed list I wrote before running any blind set again), a word of the project's rule text, or a word of its file, folder, branch and tag names; or the word itself stands in the record, is a file, a branch or a tag, or stands in a project file on a line that does not name a secret. The project is asked only when needed, within a budget, and nothing of it is written anywhere.
- With it I changed: `safeWrite`, `scrubberFor`, `record.safeId` and `wouldBeRemoved` now pass the same knowledge; an id is judged with the words of its rule; of a removed phrase only the whole is remembered, never a date; a phrase that is known by now is no longer removed because it once was.
- The full fast suite then showed five existing tests failing. Two were real gaps I fixed (a record's id in the hook's message, looked up while the record was a moment old; an id given by hand that uses another form of a rule's word). Two showed words missing from my list ("deploy", and the small words slugs are joined with, like "and", "until"); I added build verbs and small words. One was a sentence of my own from an earlier round that names a test the fixture does not have; I changed that sentence, since the new rule removes it by design.
- A sixth fresh subagent wrote a set for exactly this (20 lowercase passphrases, 10 ordinary sentences with lowercase names). Scored once on `c270a6f`: **secrets kept 0 of 20; ordinary sentences damaged 9 of 10.** The scorer's made-up project has none of those names. The same ten in a project that has the names: 1 of 10 changes. Both are tests now. This cost is larger than what I told them before they decided ("can eat names like eu-west-1"), and I am saying so in my reply.
- After seeing that, I added one thing (not for set 6's sentences; its score did not change): the branch or tag a rule is said to end with is kept as a name whether it exists yet or not. Test failing before, passing after.
- Other measurements: on the python-sdk clone (120,046 lines of its own docs and configs) the rule changes 0 lines with the project as knowledge and 209 with nothing to ask. Hooks on a 100-rule project: 26 to 126 ms. The prompt hook on the clone with a lookup: up to 281 ms.
- Blind sets on secrets now: kept 0, 0, 0, 1, 2, 0; ordinary damaged 0, 0, 1, 1, 1, 9.
- Fast suite: 256 pass, 0 fail. Slow suite once on a frozen copy of `65b5703` (`sonnet`): 7 of 7. `./check`: All good.
- README: the Secrets section (the lowercase rule, set 6, "Not caught"), the results table (fast-test count, the blind rows, the closing run). `docs/evidence.md`, `docs/limits.md` and `solution/NOTES.md` (note 70) say what was built and what it costs. NOTES 68 said this was not built; I left it and added note 70.
- I kept the commits local until the slow suite had passed, then pushed.

**Files changed:**

- `solution/lib/scrub.js`, `solution/lib/safe-write.js`, `solution/lib/record.js`, `solution/lib/recorder.js`, `solution/lib/events/user-prompt-submit.js`, `solution/NOTES.md`
- `tests/unit/lowercase-passphrases.test.js` (new), `tests/unit/blind-secrets.test.js`, `tests/unit/secret-access.test.js`, `tests/phrasing/blind-secrets-6.txt` (new)
- `README.md`, `docs/evidence.md`, `docs/limits.md`
- this work-log entry

**Where it stands:** done and pushed. If they would rather not pay the price in names, `7ed12de` is the last commit without this rule.
