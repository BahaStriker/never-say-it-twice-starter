# Independent check, item 1: secrets said in words

**Their words:**

> [pasted: an independent check of commit `b92ca51` with seven items to fix in order (secrets said in words; rules recorded directly never go stale; a squash merge does not end a rule; an uncommitted move does not say where the file went; rules after compaction; a blind test round written by fresh subagents; with and without the plugin), each with tests that fail before and pass after, a commit after each item and a one-line note so they can push; about 150 lines]

**What I did:**

- I wrote `tests/unit/secrets-in-words.test.js` first, with the seven sentences of the report. The made-up secrets are put together from pieces, so no file in the repo holds one. Before the fix 5 of 7 tests failed; the token case and the "don't over-scrub" case passed, as they should before and after.
- The scrubber now removes the value that follows `password`, `passwd`, `passphrase`, `pin`, `token`, `api key`, `key`, `secret`, `credential(s)` or `auth` in the forms the report lists, and in "X as the password". Only the value goes: the kept quote reads "...the staging password, it is [removed] by the way...".
- After "is", "was" and ":" the value must look like one (a digit, a symbol, mixed case, or quotes). That is what keeps "The token is expired after an hour", "A note on the password: never share it in chat" and the report's four sentences exactly as written. The cost: a plain dictionary word used as a password ("the password is swordfish") is not caught unless it is quoted or follows "=".
- `.env`: `PIN` as a word of its own now counts as a secret-looking name (`PWD`, `AUTH`, `CRED...` and `CERT` already did), and under such a name every value is removed, however short. A value of fewer than four characters is removed only where it stands alone, not inside a date, a time, a version or a longer word; otherwise a PIN of "12" would take the month out of every date the plugin writes. That guard is my addition to "however short".
- Ids and file names: the hook, the lessons code and the imports already built ids from scrubbed text. The recorder took an `--id` as given; it no longer takes one that holds a secret. As a second line of defence `record.write` checks every id it writes and makes a new one from the scrubbed rule if needed.
- I also scrubbed 990 lines of ordinary text (the wording lists, a real project's `AGENTS.md`, the README, the notes) to look for over-scrubbing: one line changed, the README's own example `PIN=4821`, which is now caught.
- Fast suite: 167 pass. `./check`: no FAIL.

**Files changed:**

- `solution/lib/scrub.js`, `solution/lib/record.js`, `solution/lib/recorder.js`, `solution/NOTES.md`
- `tests/unit/secrets-in-words.test.js` (new)
- this work-log entry

**Where it stands:** item 1 done and committed. The README's note under "Secrets" is updated at the end, with the results table, as they asked. Items 2 to 7 are next.
