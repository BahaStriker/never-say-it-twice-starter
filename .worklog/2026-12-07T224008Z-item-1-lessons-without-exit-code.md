# Review item 1: lessons from failures that do not show up as an exit code

- **Their words:**

  (No new message. This continues the review list from the previous entry; item 1 is "Job 4 misses failures that don't show up as an exit code".)

- **What I did:**
  - I reproduced their case on this machine first: it has no `python`, no pytest and no Go, and `python3 -m unittest discover -v` prints "Ran 0 tests" and exits 0, as they described.
  - I wrote `tests/unit/lesson-chains.test.js` before changing any code and ran it: 7 of 8 tests failed (the eighth checks that a fixed bug is not mistaken for a lesson, which already held).
  - I then built the five parts they asked for: (a) failures are read from the output, with the signals they listed; (b) commands are grouped by task, and attempts at one task that end in a clean success are noted as a provisional lesson with the first error line as the reason; (c) the Stop hook asks once to keep or drop it, with the command ready; (d) a kept lesson is in the session-start summary and a known failing form is stopped before it runs; (e) unit tests for each, and two slow scenarios.
  - After the fix the same file passed 8 of 8.
  - Two more faults turned up on the way, each with a test I showed failing first. A lesson about `python3 -m unittest ...` would have stopped every `python3` command. And in a real session Claude wrote `ls tests; python3 -m unittest ... | tail -30`, where my code only looked at the part before the `;`.
  - Two older tests changed on purpose, because the behaviour they described changed: a different command for the same task is now noted as a provisional lesson instead of only asked about, and the command a line is "about" is its last task part.
  - Slow scenarios, real sessions, sonnet: their Python fixture passed (session 2's first test command was the working one), a make project passed, and the earlier `npm run test:unit` scenario still passed. 3 of 3.
  - `tests/run`: 95 pass. `./check`: "All good". One commit, `b926fed`, pushed.
  - I started the full slow suite three times on a frozen copy of that commit; it is still running as I write this, so its result is not in this entry.

- **Files changed:**
  - `solution/lib/lessons.js`, `solution/lib/context.js`
  - `solution/lib/events/`: `post-tool-use.js`, `post-tool-use-failure.js`, `stop.js`
  - `tests/unit/lesson-chains.test.js` (new), `tests/unit/lessons.test.js`
  - `tests/e2e/job4-python-no-exit-code.test.js` (new), `tests/e2e/job4-make-other-language.test.js` (new)
  - `tests/helpers/fixture.js`, `tests/helpers/claude.js`
  - this entry

- **Where it stands:** Item 1 is done, apart from the three-tries run that is still going. Items 2 to 7 and the extensions are not started. Not finished.
