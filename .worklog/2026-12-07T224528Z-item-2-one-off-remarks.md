# Review item 2: one-off remarks must not become rules

- **Their words:**

  (No new message. This continues the review list; item 2 is "One-off remarks become permanent rules".)

- **What I did:**
  - I put their 24-sentence corpus, word for word, into `tests/wording/corpus.txt` and added 12 sentences of my own in another style (terse, lower case, typos), six of them labelled N.
  - I scored the code as it was: 17 of their 18 R sentences were handled (12 written down, 5 shown to Claude), one was missed, and the two N sentences they named were wrongly written down.
  - I wrote `tests/unit/wording.test.js` and ran it before changing anything: 5 of 6 tests failed.
  - (a) The detector now rejects remarks about the moment. (b) A provisional record is only made active by itself when its words leave no doubt; otherwise it becomes `unconfirmed`, which is never written out or enforced, is shown once at the next session start with both commands, and is dropped after two sessions. (c) The corpus test is in place.
  - After the fix the file passed 6 of 6, and the whole fast suite 101 of 101.
  - One of the new tests showed something I had not planned: the hook guessed "convention" for a rule that no tool call can be recognised by, and the recorder then refused to keep it. The guess is now "decision" in that case.
  - My first version of the "asks for work now" rule was too broad: it moved "Never hard-code URLs, read them from the config module." from written down to only shown. An older test caught that, and I narrowed the rule so an explicit "never" or "always" still counts.
  - The one R sentence still missed ("moment is deprecated here, prefer date-fns.") belongs to item 3 and is not fixed in this commit.
  - The three-tries run of item 1 finished on the frozen copy of `b926fed`: 7 of 7 scenarios, three times, 21 of 21 (sonnet).
  - One commit, pushed.

- **Files changed:**
  - `solution/lib/detect.js`, `solution/lib/record.js`, `solution/lib/context.js`, `solution/lib/recorder.js`, `solution/lib/events/session-start.js`
  - `tests/wording/corpus.txt` (new), `tests/unit/wording.test.js` (new)
  - this entry

- **Where it stands:** Items 0, 1 and 2 are done. Items 3 to 7 and the extensions are not started. Not finished.
