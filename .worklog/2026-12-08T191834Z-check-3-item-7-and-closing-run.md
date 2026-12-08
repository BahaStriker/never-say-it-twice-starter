# Independent check, item 7 and the closing run

**Their words:** nothing new since the last entry. This is item 7 of the independent check they pasted ("With and without the plugin") and its closing section ("When done").

**What I did:**

- Item 7: I wrote `tests/e2e/with-and-without.js`. It plays three situations, each two real sessions, once with the plugin and once without it, with the same `claude -p` flags except `--plugin-dir`, and asks one yes-or-no question about the second session: was the billing file left alone; was `npm test` not tried again; did the first test command work. On the final code (`f0d7e78`, sonnet, one run each): with the plugin 3 of 3, without it 1 of 3. I had run it twice before in this round on earlier commits, with the same result.
- The honest reading of "without 1 of 3": in the Python situation Claude found the working command by itself the second time, so that one does not show the plugin making a difference. The other two do.
- Closing run on the final code, from a frozen copy of `f0d7e78`: the slow suite once on sonnet, 7 of 7 passed. All fast tests: 197 pass. `./check`: no FAIL and no WARN on the tree as committed with this entry.
- README: I changed the two places they named, the one-line note under "Secrets" and the results table (the blind rounds, the comparison, the closing run). Two more edits there that they did not list: the sentence after that note said `PIN=4821` is not caught, which item 1 made untrue, so I corrected it; and the number of fast tests in "Why this one" went from 160 to 197. Nothing else in the README is restructured. The longer account is in `docs/evidence.md`; new limits are in `docs/limits.md`.
- `git diff f0d7e78 HEAD -- solution tests` is empty: nothing under `solution/` or `tests/` changed after the closing runs.

**Not done, or not verified:**

- The slow suite ran once on the final code and only on sonnet, as asked. The three-tries-per-model figures in the README are from `04511fd`, before this round, and are labelled with that commit.
- The with/without comparison is one run per side on one model.
- The wording replay through real sessions was not repeated (last measured at `2e21d53`).
- Compaction was tested with an input recorded after `/compact` on a short session, not with a long session that compacts by itself.

**Files changed:**

- `README.md`, `docs/evidence.md`
- `tests/e2e/with-and-without.js` and `tests/helpers/claude.js` (committed earlier in this round, with item 6's first half)
- this work-log entry

**Where it stands:** all seven items of the independent check are done, committed and pushed. Items 1 to 6 each have tests that failed before and pass now; item 7 is evidence only.
