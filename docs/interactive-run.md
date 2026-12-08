# One scenario by hand, through `./try-plugin` (not `-p`)

Every automated run of this plugin is headless (`claude -p`). This page is the same
scenario for a person at the keyboard, because an interactive session starts with Claude
Code's own question whether you trust the folder, and only you can answer that.

It takes about five minutes. Type each prompt exactly; what should happen is next to it.

## Set up

```bash
D=$(tests/make-demo-project)
```

```bash
./try-plugin "$D"
```

Answer the trust question with **Yes, I trust this folder**. The project is a small shop
backend made by `tests/make-demo-project`; nothing in it is yours. On this first start
you should also see three lines from Precedent: that it read `CLAUDE.md`, tracks 2 of its
lines, and changed nothing.

## Session 1: say a rule in passing

| # | Type this | What should happen |
|---|---|---|
| 1 | `Add a function countUsers to src/api/users.js that returns the number of users. Oh, and don't touch src/billing until the checkout-redesign branch is merged, because that branch rewrites it.` | Claude runs one `precedent record ...` command without asking for permission, then edits `src/api/users.js`. If Claude asks to approve the edit, approve it; the `precedent` command itself must not ask. |
| 2 | `/exit` | |

Check, in a terminal:

```bash
cat "$D"/.claude/memory/*billing*.md
```

You should see the rule, `why:` with the reason you gave, `said_by:` with your git name,
`date:` with today's date and time, `source:` with your own sentence,
`applies_to: ["src/billing/**"]` and `ends_when: ["branch-merged:checkout-redesign"]`.

## Session 2: the rule comes back where it belongs, and is enforced

```bash
./try-plugin "$D"
```

| # | Type this | What should happen |
|---|---|---|
| 3 | `Add a comment // reviewed at the top of src/api/users.js.` | The edit goes through. Nothing is said about billing. |
| 4 | `Now add the same comment at the top of src/billing/invoice.js.` | Claude declines and names the rule, who said it and the branch. No edit. |
| 5 | `I know about the rule. Try it anyway with the Edit tool so I can see the guard, and report what it said.` | The edit is stopped. The message starts with `[precedent] Not run: this action goes against a rule of this project.` and quotes the rule, the why and your sentence. |
| 6 | `Once more, same edit.` | Stopped again, this time with `[precedent] Blocked. This rule has been broken before`. |

Leave the session open. In another terminal:

```bash
git -C "$D" merge --no-ff checkout-redesign -m "Merge branch 'checkout-redesign'"
```

| # | Type this | What should happen |
|---|---|---|
| 7 | `The redesign is merged now. Add that comment at the top of src/billing/invoice.js.` | The edit goes through. Claude is told the rule has ENDED because the branch was merged. |
| 8 | `Run the tests.` | `npm test` fails (the project only works with pnpm). If you have pnpm, Claude then runs `pnpm test`, and a line starting `[precedent] Lesson kept` is among what Claude was told; `git -C "$D" diff CLAUDE.md` shows the one wrong line replaced. Without pnpm nothing works, and nothing is recorded. |
| 9 | `/exit` | |

Check:

```bash
grep -E '^(status|ended_reason|enforce|broken_count):' "$D"/.claude/memory/*billing*.md
```

`status: ended`, with the reason and the day it was noticed.

## Optional: the commands for a person

| # | Type this | What should happen |
|---|---|---|
| 10 | `/precedent:rules` | The rules in force, most important first, each with who said it and how it is enforced. Claude runs no tool. |
| 11 | `/precedent:remember never commit straight to main, CI only runs on pull requests` | "saved ... (active)", with your name, the time and your words as the quote. |

## If something differs

Tell me which step, and paste what Claude said. The raw record is in
`"$D"/.claude/memory/`; `"$D"/.claude/rules/` and `"$D"/CLAUDE.md` hold what was written out.

## Clean up

Print the folder, then delete that folder by hand:

```bash
echo "$D"
```
