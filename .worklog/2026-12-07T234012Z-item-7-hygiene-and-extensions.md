# Review item 7 and the extensions

- **Their words:**

  (No new message. This continues the review list; item 7 is "Hygiene", followed by "Only after 1 to 7 pass": three extensions.)

- **What I did:**
  - **Fake secrets.** I wrote `tests/unit/repo-hygiene.test.js`, which fails if any committed file holds one of the planted test values literally. It failed: seven values in `tests/helpers/fake-secrets.js`, the two the scanner flagged among them. Every value in that file is now put together from pieces at run time, as are the few `NAME=value` examples in the scrubber test. The test passes. I did not rewrite history, so the old values are still in earlier commits.
  - **Work log.** One entry per item of the review list since it arrived, this one included. I did not edit an earlier entry; where one was wrong I said so in the next.
  - **README.** Rewritten with the current behaviour and the evidence: 125 fast tests; seven slow scenarios, among them a Python fixture and a make fixture; three tries each on sonnet and on the default model at commit `3fa191d`, 21 of 21 both; the earlier runs that were not clean, with what each miss was; the corpus result (their 18: 15 written down, 3 shown to Claude, none missed; all 24 R: 18 and 6; the 12 N: none written, 1 shown); the public Python repo; and "Known limits" with what was not run.
  - `solution/NOTES.md` has the facts found in this round and design changes 23 to 34.
  - **Extensions.** "A lesson becomes a check" was already how lessons work and is now shown in the README. I added `nsit why <path>` and the count of sessions in which a rule did not come up, with a pointer in the session summary after 20; tests first, 2 of 2 failing, then passing.
  - The extensions went in before the last milestone runs, so the final figures include them.
  - `tests/run`: 125 pass. `./check`: "All good". Pushed.

- **Files changed:**
  - `tests/helpers/fake-secrets.js`, `tests/unit/scrub.test.js`, `tests/unit/repo-hygiene.test.js` (new)
  - `README.md`, `solution/NOTES.md`
  - `solution/lib/recorder.js`, `solution/lib/record.js`, `solution/lib/allow.js`, `solution/lib/context.js`; `solution/lib/events/` `session-start.js`, `pre-tool-use.js`, `user-prompt-submit.js`
  - `tests/unit/extensions.test.js` (new)
  - this entry

- **Where it stands:** Every item of the review list is done or explained. Open on their side: driving the interactive scenario (`docs/interactive-run.md`), whether to install the public repo's dependencies so job 4 can be run there, a licence, and the demo video.
