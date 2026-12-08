---
name: project-memory
description: Use when the user states a rule, decision, convention or prohibition meant to last beyond this message ("from now on", "never", "we agreed", "leave X alone until Y"), corrects the same mistake again, says something no longer applies, asks what was agreed, or when a message tagged [precedent] asks for a record to be completed. Explains the `precedent` command that keeps this project's memory.
---

# Project memory

This project's rules are kept in `.claude/memory/`, one file per rule. `CLAUDE.md` (the part between the
`precedent` markers) and `.claude/rules/precedent-*.md` are written from that record. Never edit any of
these by hand: `.claude/` is protected and the files are regenerated. The `precedent` command is the only way to
change the record, and it is pre-approved, so it never needs a permission prompt. Run it as a single plain
command: no `cd`, pipes or `&&`, and put values in quotes.

## When a message tagged `[precedent]` asks you to complete a record

The plugin has already saved the user's words, the date and a first guess. In the same turn, either complete it:

```bash
precedent record --id <id> --rule "Do not edit files in src/billing/." --why "The checkout redesign rewrites billing; edits would conflict."
```

or, if the message held no lasting rule for this project, drop it:

```bash
precedent dismiss <id>
```

Give only the fields that need improving; the rest stays as guessed. Then carry on with what the user asked.

## When a message tagged `[precedent]` quotes what the user just said

The plugin could not tell by itself whether those statements are meant to last. You can. For each one that
is a rule, decision, convention, constraint or fact about how this project works, run `precedent record` once, in
the same turn, with `--said-by user` and their words as `--source`. For a remark about the task at hand (a
description of today's bug, a one-off request) record nothing.

## When a message tagged `[precedent]` says a possible lesson was noted

Attempts at a task failed and then one worked, and the plugin noted how the task runs here. If that is how
this project does it, keep the lesson with the command the message gives, `precedent record --id <id>`; add
`--rule "..."` or `--why "..."` only to improve the wording. If the failure was a one-off, such as a bug you
then fixed, drop it with `precedent dismiss <id>`.

## Writing a good record

- `--rule`: one imperative line that still makes sense months later, without "we" or "from now on".
- `--why`: the real reason, in the user's terms. If they gave none, say so; do not invent one.
- `--source`: a short quote of the words it came from (already filled in when the plugin noted it).
- `--applies-to`: the narrowest true scope. A folder (`"src/billing/**"`), a file, `task:tests` (also
  `task:migrations`, `task:commits`, `task:pushes`, `task:deploys`), or `all`. A rule about one folder must not be `all`.
- `--kind`: `prohibition` (never do X), `convention` (do it this way), `decision` (a choice that was made),
  `lesson` (what a failure taught).
- How the rule is enforced follows from how it is recognised:
  - a `prohibition` for a folder (`--applies-to "src/billing/**"`) stops every edit there;
  - a command pattern with `--applies-to all` (`--command-regex '(^|[;&|] *)npm\b'`) stops every command that matches;
  - a `convention` for a folder, and any rule for a task (`--applies-to task:tests`), is shown once per session
    before the first edit or command there, and never blocks.
- A prohibition or convention for the whole project needs a way to be recognised in a tool call: `--command-regex`,
  `--content-regex`, or `--path-glob "**/*.ext"`. Keep the scope as the user meant it; do not narrow it to get past this.
- `--ends-when`: when the rule stops applying, if the user said so: `branch-merged:<name>`, `date:YYYY-MM-DD`,
  `file-exists:<path>`, `file-missing:<path>`, `tag:<name>`, or `"prose:<their words>"` when none of these fits.
- `--supersedes <id>`: when the new rule replaces an older one, so there is one line and no contradiction.

## Other moments

- The user says a rule no longer applies, or its condition is met: `precedent end <id> --reason "..."`.
- A command failed and you found what works instead: record a lesson with `--kind lesson --said-by observed-failure
  --source "<the failed command>"`.
- The user asks what was agreed: `precedent list` (add `--all` for ended rules). Answer with who said it, when and why.
- The user asks which rules apply to a file: `precedent why <path>`.
- A message at session start lists a record as noted but never confirmed: keep it with `precedent record --id <id>
  --rule "..." --why "..."` if it is a real rule of this project, or drop it with `precedent dismiss <id>`.
