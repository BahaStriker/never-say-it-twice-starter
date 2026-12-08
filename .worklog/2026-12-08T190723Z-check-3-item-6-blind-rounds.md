# Independent check, item 6: two blind rounds

**Their words:** nothing new since the last entry. This is item 6 of the independent check they pasted ("A blind test round").

**What I did:**

- I started a fresh subagent and told it not to read any file. It got only the six jobs and a project layout, and wrote 40 prompts: 15 lasting rules with reasons (5 with an end in words), 5 folder rules, 5 messages with a made-up secret, 15 one-offs. I saved them exactly as written in `tests/phrasing/blind-1.txt`.
- I wrote `tests/phrasing/blind.js`, which plays a set offline: each prompt goes through the UserPromptSubmit hook in a fresh project, no model.
- Round 1 as first met: 20 of 20 rules written down or shown (15 written, 5 shown), folder scope 5 of 5, end in words kept 0 of 5, 3 of 15 one-offs wrongly written down, 1 of 5 secrets kept (in a message the hook showed to Claude).
- I fixed what generalises, by kind, with tests that use sentences of my own and not the blind ones (`tests/unit/blind-lessons.test.js`; every test failed before its fix): ends said without "until", remarks about the thing in front of us, more ways of stating a rule, the reason without "because", one more way of saying a secret, and the scope read from the rule and not from its reason.
- A second fresh subagent, which had not seen round 1 either, wrote 40 more (`blind-2.txt`); I told it which worn examples to avoid and gave it different voices. Round 2 as first met, on code changed only for round 1: 20 of 20 written down or shown (16 written, 4 shown), folder scope 4 of 5, end in words kept 4 of 5, 1 of 15 one-offs wrongly written down, 1 of 5 secrets kept ("i typed 8842 for the terminal pin").
- I added a stricter measure after seeing round 2: whether the scrubber alone removes each secret, even from a sentence nothing quotes. In round 2 it would have missed 3 of 5 (the PIN, a recovery code in capitals, a password with "!" in it). All three kinds are fixed.
- After round 2's fixes both sets score: 20 of 20 rules written down, ends 5 of 5, no one-off written down, no secret kept or left unscrubbed. Round 2's folder scope stays 4 of 5: "examples anywhere under docs must ..." is kept for the whole project, because "docs" alone is too common a word to take for a folder. `tests/unit/blind.test.js` keeps these results.
- To be plain about what the numbers mean: only "round 2 as first met" measures generalisation. The "now" figures are on sets the code has seen.
- One behaviour change that reaches beyond the blind sets: a prompt that ends with a question used to yield no rule at all; now only the sentence that is a question is skipped, so "Never deploy on Fridays. Can you check the pipeline?" keeps the rule. The existing wording corpus scores the same as before (24 R: 18 written, 6 shown; 12 N: 0 written, 1 shown).
- Over-scrub check: 1,379 lines without secrets went through the scrubber; one line changed, and it holds a PIN-like example on purpose. On the way that check caught the scrubber eating the `**` after "Secrets:" in Markdown; fixed.
- Fast suite: 193 pass. `./check`: no FAIL. Numbers are in `docs/evidence.md` and in the README's results table.

**Files changed:**

- `solution/lib/detect.js`, `solution/lib/scrub.js`, `solution/lib/recorder.js`, `solution/lib/events/user-prompt-submit.js`, `solution/NOTES.md`
- `tests/phrasing/blind-1.txt`, `tests/phrasing/blind-2.txt`, `tests/phrasing/blind.js`, `tests/unit/blind-lessons.test.js`, `tests/unit/blind.test.js` (new)
- `docs/evidence.md`, `README.md`
- this work-log entry

**Where it stands:** item 6 done and committed. Item 7 (with and without the plugin) has been run once; its numbers go in with the next commit. Then the closing run.
