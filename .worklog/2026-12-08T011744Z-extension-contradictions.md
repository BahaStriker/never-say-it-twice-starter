# Extension 2: a new rule that contradicts an active one

**Their words:** nothing new since the last entry. This is the second extension from their last message: "(2) when a new rule contradicts an active one, say so at save time and ask which one wins".

**What I did:**

- I followed the advisor model's review of my plan: run the check after the automatic replace of outdated `CLAUDE.md` lines (job 5 depends on that); count only what code can check exactly; do not hold the new rule back; give three ways to settle, so a false alarm can be dismissed; and test for false alarms on the 100-rule fixture and the wording corpus.
- I wrote `tests/unit/contradictions.test.js` first; it failed (the module did not exist).
- A rule that is saved while an active rule says otherwise now says so in the save's own output: the older rule, who said it, "Ask the user which one wins, in one question", and the three commands (new wins, old wins, both stand). This covers `precedent record`, `precedent remember`, `/precedent:remember`, the provisional record a hook writes, a rule promoted at session start, and a rule that arrives through git.
- The new rule is saved and in force. The open question is on the newer rule (`contradicts`), in `INDEX.md`, and in one line at each session start until it is settled.
- What counts as a contradiction: a command one rule tells to run matches the pattern by which the other stops commands; one tells to add or change things in a folder the other freezes; one bans by name what the other tells to use; or the two say the opposite in nearly the same words. Rules for different folders or tasks never contradict.
- The false-alarm test did its job twice. On the wording corpus, two sentences that both retire the same tool were taken for a contradiction. And when I ran the check over the public Python repo's real record (24 rules), the lesson "use `uv run --frozen pytest`, not `pytest`" was taken to contradict two of the project's own lines that already follow it. Both are fixed and both cases are in the test now. Result: no contradiction found on the 100-rule fixture, the corpus, or that record.
- What it does not catch: two rules that differ in a value ("2 spaces" against "4 spaces"). I left that out on purpose, because the 100-rule fixture has many rules that differ in one number only and are not contradictions.
- I did not play this extension in a real session; it is covered by the fast tests only.
- Fast suite: 158 pass.

**Files changed:**

- `solution/lib/contradictions.js` (new), `solution/lib/record.js`, `solution/lib/recorder.js`, `solution/lib/supersede.js`, `solution/lib/index-file.js`, `solution/lib/context.js`, `solution/lib/events/session-start.js`, `solution/lib/events/user-prompt-submit.js`, `solution/NOTES.md`
- `tests/unit/contradictions.test.js`, `tests/helpers/hundred-rules.js` (new), `tests/unit/long-project.test.js`
- this work-log entry

**Where it stands:** both extensions done. Next: the README (item 7 of the second review, plus the Extensions list they asked for), then three slow runs on each model.
