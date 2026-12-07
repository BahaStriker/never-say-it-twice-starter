# Review item 6: beyond sonnet, by hand, and on a public repo that is not JavaScript

- **Their words:**

  (No new message. This continues the review list; item 6 is "Consistency and generalisation".)

- **What I did:**
  - **Public repo, not JS.** I used the clone of the public `modelcontextprotocol/python-sdk` repo (Python) and played the jobs through `./try-plugin` with prompts I wrote for that repo, in a casual style. Shown there: job 1 (a remark about who owns `examples/` was recorded; a new session answered who, when and why), job 3 (the rule stayed out of an unrelated request and came up when asked to edit that folder), job 6 (a ban said in passing was stopped on the first break and blocked on the second; `uv pip install`, forbidden in that project's own `AGENTS.md`, was stopped), job 2 (a rule tied to a branch that did not exist yet ended after I created and merged it; after a rename, the one `AGENTS.md` line naming the old path was updated in place) and job 5 (a new rule replaced the `AGENTS.md` line it outdated).
  - Job 4 I did not run on that repo. Its tests need the project's dependencies installed, and I did not download and run a third party's code for it. Job 4 is shown on the Python and make fixtures instead.
  - That repo found six more faults, each fixed with a test I showed failing first, one commit each: an instruction for one request ("just tell me, don't change anything") was put to Claude as a possible rule; a read-only `ls ... 2>&1 | head` in a protected folder was blocked; a bare "don't end or change the rule" in my own prompt was recorded as a rule; a plain request starting with "Append" was put to Claude; a rule Claude reworded no longer replaced the line it outdated; "heads up - ..." with a dash was kept in the rule text.
  - **Interactive run.** I tried to drive `./try-plugin` through a pseudo-terminal. It starts with Claude Code's question whether to trust the folder. Answering that for them is not mine to do, so I stopped there and wrote `docs/interactive-run.md`: the scenario prompt by prompt with what should happen at each step, and `tests/make-demo-project` to make the project. They said they would drive it.
  - **Beyond sonnet.** I ran the seven slow scenarios three times with the default model (`claude-fable-5-2`, no `--model`) and three times with sonnet, on a frozen copy of each commit so that my editing did not disturb the runs.
  - The milestone runs were not all clean, and I am listing every one. On `2ec3cbb`, sonnet: 20 of 21 (the recorder refused the command the hook itself offered for a lesson). On `43e4640`, sonnet: 6 of 7 in each of the two tries I read (a fix of mine from an hour earlier had made "don't touch anything in src/billing" look like a one-off remark). On `1fd3ca2`: sonnet 21 of 21, default 7 of 7. On `38c9d64`: default 21 of 21, sonnet 20 of 21 (two attempts in one command line were not told apart). On `3fa191d`, the last plugin code: sonnet 21 of 21, default 21 of 21.
  - Each of those misses is fixed and has a fast test now. The fast suite also checks that the sentences the slow scenarios say a rule with are still written down by the hook, so that kind of regression shows without real sessions.
  - One mistake of mine in this stretch: commit `dc5b431` says "tests/run: 120 pass" while one of its two new tests failed. I had chained the commands so that the commit ran regardless. I corrected it in `1fd3ca2` and now commit only after the test command has printed "fail 0".
  - A safety check of Claude Code stopped one of my clean-up commands, because it deleted a path computed on the fly. Nothing ran. I removed the one temp folder by its literal path instead.

- **Files changed:**
  - `solution/lib/`: `detect.js`, `match.js`, `supersede.js`, `recorder.js`, `lessons.js`, `context.js`; `solution/lib/events/post-tool-use.js`
  - `tests/unit/`: `wording`, `enforce`, `clean`, `lesson-chains` tests
  - `tests/e2e/rules-said.js` (new) and the three scenarios that use it; `tests/e2e/job4-python-no-exit-code.test.js`
  - `tests/make-demo-project` (new), `docs/interactive-run.md` (new)
  - this entry

- **Where it stands:** Item 6 is done as far as I can do it: the default model and sonnet figures are in, the public non-JS repo covers five of the six jobs, and the interactive run is written out for them to drive. Not done by me: the interactive run itself, and job 4 on the public repo.
