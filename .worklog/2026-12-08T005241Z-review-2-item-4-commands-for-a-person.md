# Second review, item 4: commands a person can use

**Their words:** nothing new since the last entry. This is item 4 of the second review they pasted ("Commands a person can use"), with the names from their later message: `/precedent:...` instead of `/nsit:...`.

**What I did:**

- Before building, I checked one thing in a real headless session instead of assuming it: whether the prompt hook sees a typed plugin command. It does, as typed. So the hook carries the command out itself, in code, and Claude only shows the result.
- I wrote `tests/unit/commands.test.js` first; all five tests failed.
- `/precedent:remember <text>` saves an active rule with the person's git name, the time, their words as the quote, and what code can read from the words (the reason, a folder, an end such as a branch). `/precedent:rules` lists what is in force, most important first, with how each rule is enforced. `/precedent:why <path>`, `/precedent:end <id> [reason]` and `/precedent:forget <id>` do what they say.
- Each command has a skill of its name with `disable-model-invocation: true`, so only a person can start it. The skill tells Claude to show the hook's result, and how to do the same by hand if no hook ran.
- The same exists on the command line: `precedent remember "..."`, `precedent rules`, `precedent end <id> <reason>`; all pre-approved like the other recorder commands.
- The first session in a project now tells the person (not only Claude) in three lines which files were read, how many lines are tracked, that no file was changed, and names `/precedent:rules`.
- I played `/precedent:remember ...` and `/precedent:rules` in a demo project through real sessions on sonnet: the rule was saved by the hook with scope `src/billing/**` and end "branch merged", and Claude ran no tool in either session. `/precedent:why`, `:end` and `:forget` were not played in a real session; they are covered by the fast tests only.
- One thing to know: "first session" means no rule file existed when the session started, so a project with nothing to track gets the three lines again until its first rule is kept.
- Fast suite: 144 pass. Commit `109533e`.

**Files changed:**

- `solution/skills/remember/SKILL.md`, `solution/skills/rules/SKILL.md`, `solution/skills/why/SKILL.md`, `solution/skills/end/SKILL.md`, `solution/skills/forget/SKILL.md` (new)
- `solution/lib/recorder.js`, `solution/lib/allow.js`, `solution/lib/events/user-prompt-submit.js`, `solution/lib/events/session-start.js`, `solution/NOTES.md`
- `tests/unit/commands.test.js` (new)
- `.worklog/2026-12-08T005241Z-review-2-item-4-commands-for-a-person.md`

**Where it stands:** item 4 done. Next: item 5 (`precedent check` and the git hook), item 6, item 8, the two extensions, the README, the final slow runs.
