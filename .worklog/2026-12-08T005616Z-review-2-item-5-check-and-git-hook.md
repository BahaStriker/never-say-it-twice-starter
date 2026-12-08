# Second review, item 5: `precedent check` and the git hook

**Their words:** nothing new since the last entry. This is item 5 of the second review they pasted ("Rules that work outside Claude too"), under the new name: `precedent check` and `precedent install-git-hook`.

**What I did:**

- I wrote `tests/unit/check.test.js` first; its three tests failed.
- I added `solution/lib/check.js` and two commands. `precedent check` holds what is staged (or `--diff <file>`, or `-` for standard input) against the rules in force. It finds a change in a folder a rule bans changing, an added line with text a rule forbids (`console.log(`), and a forbidden command added to a script, a Makefile, a `package.json` script or a CI workflow. For each broken rule it prints the rule, its why, who said it and what broke it, and it exits 1. It writes nothing: the test compares the record byte for byte before and after.
- A convention for a folder that is touched is listed as "also agreed for what is changed here" and does not fail the check, because a diff cannot show whether a convention was followed.
- `precedent install-git-hook` writes a pre-commit hook that runs the check. It runs only when asked, the plugin does not pre-approve it for Claude, and it never overwrites an existing hook: then it prints the line to add. The test makes a real `git commit` in a fixture: refused when a rule is broken, accepted otherwise.
- A limit I wrote into the notes: a teammate without Claude still needs Node and a copy of the plugin folder for either command, because the hook calls the plugin's own script by its path on that machine.
- Fast suite: 147 pass. Commit `1ed0a49`.

**Files changed:**

- `solution/lib/check.js` (new), `solution/lib/recorder.js`, `solution/lib/allow.js`, `solution/NOTES.md`
- `tests/unit/check.test.js` (new)
- `.worklog/2026-12-08T005616Z-review-2-item-5-check-and-git-hook.md`

**Where it stands:** item 5 done. Next: item 6 (team memory through git), item 8, the two extensions, the README, the final slow runs.
