# The round's own filters swallowed plain rules; final figures

- **Their words:**

  (No new message. This still belongs to the review list they sent: the last check before I report back.)

- **What I did:**
  - I asked the reviewer model to look at the whole round. It predicted that three filters I had added against one-off remarks would also reject plain rules, because they ran before the explicit markers, and that none of my lists would show it.
  - I checked with twelve sentences such as "Never break the public API.", "The API always returns JSON.", "Just so you know, from now on we use pnpm, not npm." and "This file is generated, never edit it by hand." All twelve came out as neither written down nor shown. So for that wording job 1 would have failed on every try, with 125 tests passing.
  - I wrote the test first (it failed), then fixed the three filters: "this <thing>" only means "this task" when nothing says the sentence lasts; "just" only starts a one-request instruction with a verb of doing; a symptom is "it always crashes" or "the build always fails", not any "always" or "never" before a verb. The remarks those filters were for are still rejected; they are in the same test.
  - Two smaller things from the same review. An unconfirmed record's count of sessions rose on every resume, so a harness that resumes per turn would have dropped it within one conversation; it now counts new conversations only (test first, failing). And the skill text still described the old way of keeping a lesson.
  - I checked which model the "default model" runs had really used, from the sessions' own logs: `claude-fable-5-2`, and no model variable was inherited from my shell.
  - Final runs on a frozen copy of `2e21d53`: seven scenarios, three tries, sonnet 21 of 21 and default model 21 of 21.
  - The wording figure in the README was older than this round's detector changes, so I measured it again through real sessions on `2e21d53` (sonnet): 24 of 24 R sentences of the corpus ended up in the record, 0 of 12 N sentences became a rule; on the held-out pair 12 of 12 and 0 of 12. In four of the "must not" sessions a lesson about running the tests was kept, because the remark made Claude run them; my script had counted those as "kept", and now tells a rule from a lesson.
  - README updated with these figures. `tests/run`: 127 pass. `./check`: "All good". Pushed.

- **Files changed:**
  - `solution/lib/detect.js`, `solution/lib/events/session-start.js`, `solution/skills/project-memory/SKILL.md`
  - `tests/unit/wording.test.js`, `tests/phrasing/replay.js`
  - `README.md`
  - this entry

- **Where it stands:** Every item of the review list is done or explained, and the figures in the README are from the final plugin code. Waiting for them on: driving the interactive scenario, whether to install the public repo's dependencies for job 4 there, a licence, the demo video, and pulling `main` in the parent folder.
