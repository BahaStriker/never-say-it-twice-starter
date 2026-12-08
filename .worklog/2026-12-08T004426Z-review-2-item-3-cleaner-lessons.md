# Second review, item 3: cleaner lessons

**Their words:**

> Add two extensions: (1) at session start, detect through git that the user reverted or rewrote lines Claude changed in an earlier session, and ask once whether a rule is behind it; (2) when a new rule contradicts an active one, say so at save time and ask which one wins. Add a test for each, and list both under Extensions in the README.
>
> Also rename the Plugin (Project name) to "Precedent" aswell as the /nsit commands to /precedent

(That message arrived while I was finishing item 3 of the second review, "Cleaner lessons", which is what this entry is about. The two extensions and the rename are not started.)

**What I did:**

- I wrote two tests first, with the reviewer's own example command. Both failed: the lesson read `PYTHONDONTWRITEBYTECODE=1 PYTHONPATH=src python3 -m unittest discover -s tests` for the whole project, and a lesson whose working command was a failed one with more behind it (`npm test` / `npm test -- --runInBand`) had no "what made the difference" in its why.
- Lessons about how a task runs now leave out flags and settings that only change what is printed or left behind, say in the why what was added ("Needs `PYTHONPATH=src` and `-s tests`: without them, ... fails here with ..."), and apply to the task (`task:tests`), not to everything.
- A task lesson comes back with a message about that task and before the first other command for it; the ways known to fail are stopped every time; the command the lesson recommends is never stopped.
- While doing this I found that a task lesson would have deleted the `CLAUDE.md` line it outdates instead of taking its place (an existing test caught it). Fixed: it still replaces that line where it stands.
- Limits I am aware of and wrote into `solution/NOTES.md`: whether a setting changed the result cannot be known without running the command again, which a hook must not do, so the settings left out are a fixed list of ones that never do. And a lesson of the kind "use `pnpm test`, not `npm test`" stays a rule for the whole project, because it says which runner the project uses; only the "run the tests with ..." kind is scoped to the task. That second point is my reading of the item, not something they said.
- Six older test expectations changed on purpose (the new wording of the why, the task scope, a lesson no longer told at every session start).
- Fast suite: 139 pass. Commit `0b40978`. I started the three job 4 slow scenarios on sonnet from a frozen copy of that commit, in the background; the result is not in yet.

**Files changed:**

- `solution/lib/lessons.js`, `solution/lib/match.js`, `solution/lib/generate.js`, `solution/lib/index-file.js`, `solution/NOTES.md`
- `tests/unit/lesson-chains.test.js`
- `.worklog/2026-12-08T004426Z-review-2-item-3-cleaner-lessons.md`

**Where it stands:** item 3 done in the fast suite; its slow run is in progress. Next: the rename to Precedent (before item 4, because item 4 adds the slash commands that carry the name), then items 4 to 8, the two new extensions, the README, and the final slow runs.
