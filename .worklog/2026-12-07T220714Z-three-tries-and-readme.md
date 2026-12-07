# Three tries, the README, and a detector that was weaker than it looked

- **Their words:**

  Yes, go on

- **What I did:**
  - I ran the four slow scenarios three times in a row on unchanged code: 12 of 12 passed (model: sonnet).
  - I wrote the README in place of the brief, the 3-minute demo script, and set the marketplace owner, the plugin author and the descriptions. `./check` then said "All good". I ran the scenarios once on Claude Code's default model: 4 of 4. I pushed.
  - I asked the reviewer model for a review. It pointed out that every pass so far used prompts I had written, which match patterns I had written.
  - I checked that. I wrote 36 natural ways of stating a lasting rule and 36 ordinary requests and scored the detector on them: it wrote down 9 of 36 rules and wrongly flagged 15 of 36 requests. The pattern list was not good enough.
  - I rewrote the detector as a staged check and scored it on three further pairs of lists, each written after the patterns had changed and scored before I changed anything again: 13 of 20, 5 of 15 and 2 of 12 lasting sentences written down. Plain statements ("public endpoints require an API key") cannot be read by pattern.
  - So I added a second net: every statement that is not a question, not about the task at hand and not a plain request is shown to Claude with the prompt, with the command that keeps it. I measured that with real sessions on the last unseen pair: 12 of 12 lasting sentences were recorded, and none of the 12 ordinary requests was recorded as a rule.
  - Following the same review I added: a question at the end of the turn when a command failed and a different command worked (with a new slow scenario for it); a lesson replacing the line that names the failed command, however the lesson is worded; a "merged" condition in words being checked against branches created later; and a stricter scrubber (letters-only `.env` values are removed too, except a short fixed list of everyday words).
  - I reran everything on the new code: 81 unit tests pass, and the five slow scenarios passed three times in a row, 15 of 15 (model: sonnet). The default model has not been run on the new code.
  - I updated the README and `solution/NOTES.md` with the measurements, the new limits and the design changes. I extended the skill text after the three-tries run; the hooks and library code were not changed after it.
  - I pushed after each working step, with the key the user pointed me to.

- **Files changed:**
  - `README.md`, `docs/demo-script.md`, `.claude-plugin/marketplace.json`
  - `solution/.claude-plugin/plugin.json`, `solution/NOTES.md`, `solution/skills/project-memory/SKILL.md`
  - `solution/lib/`: `detect.js`, `context.js`, `scrub.js`, `conditions.js`, `lessons.js`, `supersede.js`
  - `solution/lib/events/`: `user-prompt-submit.js`, `post-tool-use.js`, `stop.js`
  - `tests/phrasing/` (eight lists and `replay.js`), `tests/unit/phrasing.test.js`, additions to five other unit test files
  - `tests/e2e/job4-other-command.test.js`, `tests/helpers/claude.js`, `tests/helpers/run-hook.js`, `tests/slow`
  - `.worklog/2026-12-07T220714Z-three-tries-and-readme.md`

- **Where it stands:** Not finished, but in a state that could be handed in: `./check` has no FAIL, everything is on `origin main`. Not done: the plugin has only been run headless, never interactively through `./try-plugin` on a real project; the install command in the README is the one the brief gives and has not been run; no licence was added; the demo video is theirs to record. Waiting for them on which project to try it on, and on the open decisions listed in my reply.
