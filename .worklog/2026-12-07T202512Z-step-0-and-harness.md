# Step 0 and the test harness skeleton

- **Their words:**

  [pasted: the build brief for the hackathon entry, about 230 lines. It covers the goal (a Claude Code plugin in `solution/` that learns a project, notices when something stops being true and brings it back when it matters), the deadline (Wed 9 Dec, 09:00 CET), the git rules (work on `main`, commit and push after every working step, never squash, rebase or force-push, first check that `origin` is their own repo), how it is scored, the six jobs, "Step 0: verify the platform before building on it", the design ("direction B": a structured record written out to Claude Code's instruction files and enforced by hooks), the secrets rules, the test harness, an hour-by-hour timeline, and how we work (plan first, small checkable steps, never claim a job works without a harness run, keep the work log).]

- **What I did:**
  - I read `README.md`, `CLAUDE.md`, `try-plugin` and `check`.
  - I checked `git remote -v`: `origin` is a repo under the same GitHub name as the git user, and its page answers publicly. This session runs in a git worktree on its own branch, because `main` is checked out in the parent folder, so I commit here and push the branch head to `origin main`.
  - I tried to push. It failed: GitHub refuses the SSH key this machine offers, and no HTTPS login is stored. I did not change the remote or any git setting. The commits exist only locally.
  - I did step 0. I read the docs pages named in the brief and built a throwaway plugin (in a temp folder, not in the repo) that logged every hook input, then ran six short headless sessions with it. I wrote the answers into `solution/NOTES.md` under "Platform facts", each marked as seen in a probe or taken from the docs, followed by what they change in the design.
  - I built the plugin skeleton: `hooks/hooks.json` for six events, `hooks/run.js` as the single entry point that always exits 0, the secret scrubber, and `safeWrite()` as the only code that writes files.
  - I built the fast test layer: a fixture project builder (under `/tmp`), nine hook inputs recorded from the probe sessions, and 15 unit tests run by `tests/run`. Two failed on the first run (one real bug with `null` input, one mistake in my test); I fixed both and all 15 pass.
  - I loaded the real plugin in one headless session on a fresh fixture: it is listed in `system/init` with no plugin errors, its hooks ran, and the fixture was left unchanged.
  - I ran `./check`: plugin valid, no secrets; README still fails because it is still the brief, as planned until after the freeze.
  - I committed the work locally in one commit, then this entry in a second one.

- **Files changed:**
  - `solution/NOTES.md`
  - `solution/hooks/hooks.json`, `solution/hooks/run.js`
  - `solution/lib/scrub.js`, `solution/lib/safe-write.js`, `solution/lib/events/session-start.js`
  - `tests/run`, `tests/helpers/fixture.js`, `tests/helpers/run-hook.js`, `tests/helpers/fake-secrets.js`
  - `tests/hook-inputs/*.json` (nine recorded inputs)
  - `tests/unit/scrub.test.js`, `tests/unit/hooks.test.js`, `tests/unit/write-path.test.js`
  - `.worklog/2026-12-07T202512Z-step-0-and-harness.md`

- **Where it stands:** The hour-3 checkpoint is met (step 0 notes written, harness skeleton running, hook unit tests passing). Not finished: none of the six jobs is built yet. Blocked on pushing: nothing has reached `origin`, and they need to fix GitHub access for this machine (or push the branch themselves) before the deadline. Waiting for them on that, and on whether they accept the design changes listed in `solution/NOTES.md`.
