# Extension 1: lines Claude wrote that were changed back

**Their words:** nothing new since the last entry. This is the first of the two extensions from their last message: "(1) at session start, detect through git that the user reverted or rewrote lines Claude changed in an earlier session, and ask once whether a rule is behind it".

**What I did:**

- I asked the advisor model to review my plan for both extensions before building. Its main points for this one, which I followed: git alone cannot know which lines were Claude's (Claude rarely commits), so the hook has to note them; take the state Claude left at the end of the turn as the baseline; say nothing on another branch; follow renames; leave out files the plugin rewrites itself; never hold the work up.
- I wrote `tests/unit/reverted.test.js` first; all four tests failed.
- PostToolUse now also runs for Edit, Write, MultiEdit and NotebookEdit. It notes the lines an edit added as 12-character hashes, never as text, in this checkout's `.usage.json` (not shared through git). Stop settles the note against the files as they stand, so what Claude undid, reformatted or checked out itself does not count.
- At the next session start, a file in which half or more of those lines are gone is reported once, to Claude and to the person, with what git knows: the commit that took the lines out and whose it is (a teammate is named), or that the change is not committed, or that the lines never reached a commit. Claude is told to carry on with the request and ask once, at the end of its reply, whether a rule is behind it.
- My first version named the wrong commit when the lines had never been committed (it took the newest commit that touched the file). The test caught it; the hook now looks for the commit before which the lines were in the file and after which they are not.
- I played it for real on sonnet in a demo project: Claude added a function, I put the file back by hand, and the next session answered the question it was asked and then asked "Is there a rule behind that which should be kept in project memory?". One real run, not three.
- Limits: a change of fewer than half the lines is not reported; lines changed by a Bash command Claude runs after the last Stop of a session would be taken for someone else's change; and for a Write the "added" lines are those not in the committed version of the file.
- Fast suite: 153 pass.

**Files changed:**

- `solution/lib/edits.js` (new), `solution/lib/usage.js`, `solution/lib/context.js`, `solution/lib/events/post-tool-use.js`, `solution/lib/events/stop.js`, `solution/lib/events/session-start.js`, `solution/hooks/hooks.json`, `solution/NOTES.md`
- `tests/unit/reverted.test.js`, `tests/hook-inputs/post-edit.json` (new)
- this work-log entry

**Where it stands:** extension 1 done. Next: extension 2 (a new rule that contradicts an active one), then the README, then the final slow runs.
