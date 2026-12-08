# Secret probe, item 4: a last check before anything is written

**Their words:** nothing new since the last entry. This is item 4 of the secret probe they pasted.

**What I did:**

- I wrote `tests/unit/last-check.test.js` first: 2 of its 3 tests failed; the third guards that an ordinary word is never remembered and passed before and after.
- `safeWrite()` now looks once more, right before writing, at the text as it will be written and at the file's name, for every known secret (the `.env` values and their URL parts) and for everything that was removed earlier. A file is never named after a secret: the name is scrubbed too.
- "Every value-like token that the earlier steps removed" needed a memory, and I went one step further than the item says because of what my ten-probe test showed: the earlier steps often run in an earlier process. The hook removes a value because of the sentence it stands in; a moment later Claude, which read the prompt, completes the record with `precedent record` and may say the value again without that sentence ("Keep X out of scripts"). So the scrubber remembers what it removed: the values themselves in memory for the rest of the process, and a 16-character hash of each in the checkout's `.usage.json` for later processes. A later word whose hash is in that list is removed again.
- Only values with a digit or a symbol in them are remembered. That is what the third test checks: after "set auth=true", the word "true" is not taken out of later sentences.
- What I want them to know about the hashes: they are of short and sometimes guessable values, and they are not salted per project. They are in a file the plugin keeps out of git. The secret itself is in no file; a search for it finds nothing. If they would rather not keep even hashes, the memory across processes is one function to turn off, at the cost of probes 1, 2 and 6 failing again in the reworded step.
- One existing expectation changed on purpose: the scrub test that lists the files beside a written record now expects the counters file and its `.gitignore` there too (and still finds no planted secret in them).
- Result: all ten probes pass through the whole pipeline, including the reworded step. The earlier two blind rounds still score as before. Over-scrub check on 1,691 lines of ordinary text: five lines changed, all quoting a secret as an example.
- Fast suite: 218 pass, 0 fail. `./check`: All good.

**Files changed:**

- `solution/lib/scrub.js`, `solution/lib/safe-write.js`, `solution/lib/usage.js`, `solution/lib/record.js`, `solution/lib/recorder.js`, `solution/hooks/run.js`, `solution/NOTES.md`
- `tests/unit/last-check.test.js` (new), `tests/unit/ten-secrets.test.js`, `tests/unit/scrub.test.js`
- this work-log entry

**Where it stands:** item 4 done and committed. Items 1, 2 and 4, the ones they called most important, are in. Item 5 (two blind rounds on secrets) is next.
