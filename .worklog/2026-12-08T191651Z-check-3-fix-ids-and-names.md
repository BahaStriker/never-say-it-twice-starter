# Independent check: a fault in my own item 1 and item 6 work, found before the closing runs

**Their words:** nothing new since the last entry. This belongs to items 1, 4 and 6 of the independent check they pasted.

**What I did:**

- Before the closing runs I asked the advisor model to review the round. It predicted that the wider secret patterns I had added for item 1 and item 6 would also hit things that are not secrets. I wrote four tests for what it named, and all four failed:
  - "From now on session tokens expire after 15 minutes, security asked for it." was written down with `id: [removed]` in its own file, and the hook handed Claude the command `precedent record --id [removed]`;
  - a record with the id `api-key-rotation-2` could not be written at all;
  - "Don't touch src/auth until the auth-rewrite-2026 branch is merged" lost the branch name, and with it the end condition;
  - a line of `CLAUDE.md` was rewritten to the new path for a move that was not committed (item 4), and named a path that no longer existed after the move was undone.
- So for a short while (commits `f556991` to `6dcc287`, all pushed) the plugin could damage its own record for rules about tokens, keys or auth that contain a number. The fast suite did not show it, because no test had such a rule.
- Fixed in `f0d7e78`: the net now looks at how letters and digits mix instead of counting digits and parts, so names stay (`auth-rewrite-2026`, `loginV2Handler`, `token-service-v2`) while generated-looking values still go; an id is only replaced when the scrubber would actually touch it, so it no longer changes from write to write; and a line of the project's own is rewritten to a new path only once the move is committed.
- I checked that nothing was lost by narrowing the net: every secret in the item 1 tests and in both blind rounds is still removed, and the 29 ids of the public Python repo's record all come through the scrubber untouched.
- The slow suite and the comparison I had started on `6dcc287` finished before I stopped them (7 of 7; with 3/3, without 1/3). They are not the closing runs: the code changed after them. I restarted both on a frozen copy of `f0d7e78`.
- Fast suite: 197 pass. `./check`: no FAIL.

**Files changed:**

- `solution/lib/scrub.js`, `solution/lib/record.js`, `solution/lib/recorder.js`, `solution/lib/generate.js`, `solution/lib/conditions.js`, `solution/NOTES.md`
- `tests/unit/ids-and-names.test.js` (new)
- `docs/evidence.md`, `docs/limits.md`
- this work-log entry

**Where it stands:** fixed, committed and pushed. The closing runs are in progress on `f0d7e78`; item 7's numbers and the README's results table follow when they finish.
