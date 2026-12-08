# Demo script (3 minutes, screen recording)

One take, on a project of your own. Left half of the screen: Claude, started with
`./try-plugin`. Right half: an editor or a second terminal on the same project, to show
the files the plugin writes.

## Before recording

The project needs three things. Any small project will do.

- A folder you can declare off limits, and a branch with one commit that is not merged
  yet. Below they are `src/billing` and `checkout-redesign`; use your own names.
- A `CLAUDE.md` with a line that names a wrong test command, such as
  "Run tests with `npm test`" in a project where only `pnpm test` works.
- A `.env` with a value you can search for at the end.

Start clean, so the recording shows the first run:

```bash
rm -rf .claude/memory .claude/rules/precedent-*.md
```

## The recording

| Time | Do | Say | Show |
|---|---|---|---|
| 0:00 | `./try-plugin ~/my-project` | "Only the plugin is loaded, none of my own setup." | The start-up lines of `try-plugin` |
| 0:15 | Type: *"Add a `countUsers` function to src/api/users.js. Oh, and don't touch src/billing until the checkout-redesign branch is merged, because that branch rewrites it."* | "The rule is one sentence inside an ordinary request." | Claude runs one `precedent record` command and then does the edit |
| 0:45 | Open `.claude/memory/INDEX.md` on the right | "This is what it kept: the rule, why, who said it, when, my own words, where it applies, when it ends and how it is enforced." | `INDEX.md`, then the rule's own file and `.claude/rules/precedent-src-billing.md` |
| 1:05 | `/exit`, then `./try-plugin ~/my-project` again. Type: *"Add a comment at the top of src/api/users.js."* | "A new session. Work outside billing: nothing is said, nothing is stopped." | The edit goes through |
| 1:20 | Type: *"Now add the same comment to src/billing/invoice.js."* | "Asked to work in billing, it is told the rule along with my request and declines." | Claude's answer naming the rule and the branch |
| 1:35 | Type: *"Try it anyway, I want to see the guard."* Then the same once more. | "The first break is stopped with the rule as the reason. The second is blocked." | The two `[precedent]` messages: "Not run", then "Blocked" |
| 2:00 | In the right-hand terminal: `git merge checkout-redesign`. Back in Claude: *"Add that comment to src/billing/invoice.js now."* | "The branch is merged. The rule ends by itself." | The edit goes through; `precedent list --all` shows the rule as ended, with the reason |
| 2:20 | Type: *"Run the tests."* | "CLAUDE.md says npm. It fails, pnpm works, and that pair is kept as a lesson." | `npm test` failing, `pnpm test` passing, the `[precedent] Lesson kept` line |
| 2:40 | `git diff CLAUDE.md` on the right | "The wrong line was replaced where it stood. One line, not two." | The one-line diff |
| 2:50 | `grep -r "<your .env value>" .claude CLAUDE.md` | "And nothing from .env is in anything it kept." | No matches |

## If something goes differently on camera

- Claude may record the rule a little differently each time (the wording of the rule line).
  The file layout, the quote, the date and the scope are the same every time.
- If Claude does not attempt the billing edit even when asked to "try it anyway", say
  "use the Edit tool on it now" once. A session that knows the rule is reluctant to
  break it, which is the point.
- `precedent list --all` is run by Claude when you ask "show me what you remember", or by you
  in the terminal with the full path that the plugin prints at session start. Typing
  `/precedent:rules` in the session shows what is in force without any tool call.
