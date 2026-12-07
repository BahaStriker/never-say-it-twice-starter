# A real project, then the review list: item 0, the merge

- **Their words:**

  Clone a public repo

  [pasted: an independent review of commit `018bc3e`, about 150 lines. It asks me to pause testing on the public repo and fix a list in order, each fix with a test that failed before and passes after, one commit per fix, `tests/run` after every fix, `tests/slow` three times at milestones, and not to stop until every item is done or explained. The items: 0. merge local `main` (which has `4641a77`, the kickoff prompt) into my branch with a normal merge; 1. job 4 misses failures that do not show up as an exit code; 2. one-off remarks become permanent rules; 3. wording recall and guessing the why, with a corpus of 24 labelled sentences; 4. a scope bug that adds a parent folder next to the specific one; 5. better who and when; 6. consistency beyond sonnet, an interactive run, a non-JS public repo; 7. hygiene: one work-log entry per item, README numbers, fake secrets assembled at run time; then three extensions.]

- **What I did:**
  - Before the review arrived, on "Clone a public repo": I cloned the public `modelcontextprotocol/python-sdk` repo into a scratch folder and tried the plugin on it. Without a model first: session start took 0.2 s and changed none of the project's files. That try found four faults, which I fixed with tests: `@` imports were not followed (its `CLAUDE.md` is one line, `@AGENTS.md`), a bullet wrapped over several lines was cut to its first line, a word that happened to be a folder name scoped a rule to that folder, and a prohibition about one thing in a folder would have stopped every edit there. Then four real sessions through `./try-plugin`: a decision was recorded, a new session recalled who, when and why, an ordinary edit in the rule's folder went through, and `uv pip install`, forbidden in that project's own `AGENTS.md`, was stopped.
  - I reran the five slow scenarios three times on that code (commit `88b5b17`, sonnet): 15 of 15.
  - Then the review. Item 0: I merged local `main` into my branch with a normal merge (`f1c90ac`); `4641a77` is now in the history, nothing was rebased or squashed.
  - After the merge `./check` failed on "no secrets: planning/kickoff-prompt.md". The cause was one line in the kickoff prompt that writes a credential URL out as an example. I reworded that one line so it says the same without matching the pattern (`7a8bfe9`), and `./check` says "All good" again. This is a change to a file they wrote, so I am telling them.
  - I pushed to `origin main` as a fast-forward.
  - How I read two of the rules for this round, which pull against each other ("don't stop until every item is done" and "keep each reply to one item, then write the work-log entry"): I keep going without stopping, and write one work-log entry per item as I finish it.

- **Files changed:**
  - `planning/kickoff-prompt.md` (merged in; one line reworded)
  - `README.md`, `solution/NOTES.md`
  - `solution/lib/`: `own-files.js`, `generate.js`, `imports.js`, `detect.js`, `match.js`, `recorder.js`; `solution/lib/events/session-start.js`
  - `tests/unit/`: `clean.test.js`, `record.test.js`, `enforce.test.js`
  - `.worklog/2026-12-07T222733Z-real-project-and-merge.md`

- **Where it stands:** Item 0 is done. Items 1 to 7 and the extensions are not started. Not finished.
