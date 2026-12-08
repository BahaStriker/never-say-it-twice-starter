# The record

Everything the plugin keeps is in the project, in plain Markdown: one file per rule in
`.claude/memory/`. `INDEX.md` in the same folder is the whole record on one page.

A record looks like this:

```markdown
---
id: dont-touch-src-billing-until-checkout
rule: "Do not edit files in src/billing/."
why: "that branch rewrites it"
kind: prohibition
status: active
enforce: remind
said_by: "user (Jane Doe, per git config)"
date: "2026-12-07T21:40Z"
source: "Oh, and don't touch src/billing until the checkout-redesign branch is merged, because that branch rewrites it."
applies_to: ["src/billing/**"]
trigger:
  tools: ["Edit","Write","Bash"]
  path_glob: src/billing/**
ends_when: ["branch-merged:checkout-redesign"]
depends_on: ["src/billing"]
broken_count: 0
---

**Do not edit files in src/billing/.**

- Why: that branch rewrites it
- Said by: the user (Jane Doe, per git config) on 2026-12-07T21:40Z: "Oh, and don't touch src/billing until the checkout-redesign branch is merged, because that branch rewrites it"
- Applies to: `src/billing/**`
- Ends when: the branch `checkout-redesign` is merged
- Status: active
```

and the line generated from it, here in `.claude/rules/precedent-src-billing.md`:

```markdown
- Do not edit files in src/billing/. Why: that branch rewrites it. Until the branch `checkout-redesign` is merged. [user (Jane Doe, per git config), 2026-12-07T21:40Z]
```

| Field | Meaning |
|---|---|
| `rule`, `why` | One imperative line, and the reason behind it. When the hook wrote the record and the sentence gave no reason, `why` says "not stated by the user". |
| `said_by`, `date`, `source` | Where it came from: `user` with the name git has, `CLAUDE.md`, `observed-failure` or `Claude`; the moment in UTC, to the minute; a short quote, or the command that failed |
| `applies_to` | Path globs, `task:<name>` (tests, migrations, commits, pushes, deploys), or `all` |
| `trigger` | How a tool call is recognised as touching the rule: tools, a path glob, a command pattern, a content pattern |
| `ends_when` | `branch-merged:<name>`, `date:<YYYY-MM-DD>`, `file-exists:<path>`, `file-missing:<path>`, `tag:<name>`, or `prose:<text>` for what only a person can judge |
| `depends_on` | The paths and commands the rule refers to |
| `kind` | `decision`, `convention`, `lesson` or `prohibition` |
| `status` | `pending`, `unconfirmed`, `active`, `ended`, `stale` or `superseded`, with `ended_reason` |
| `enforce`, `broken_count` | `remind` or `block`, and how often it was broken |
| `asked` | For an unconfirmed record, the session starts it has been through |
| `supersedes` | The rule this one replaced |
| `contradicts`, `stands_with` | An active rule this one contradicts while nobody has said which one wins; and the rules it was said to stand beside |
| `origin`, `origin_line` | For a rule whose line stands in one of your own files: which file, and the line |

**Unconfirmed.** A record the hook noted and Claude neither completed nor dismissed becomes
a rule by itself only when its words leave no doubt ("never", "always", "from now on", "we
agreed", "leave ... alone", "until ..."). Otherwise it is kept as `unconfirmed`: never
written to `CLAUDE.md` or the rules files, never enforced, shown once at the next session
start with the two commands that keep or drop it, and deleted after two sessions without
an answer.

## Beside the rule files

| File | What it holds |
|---|---|
| `.claude/memory/INDEX.md` | Every rule on one page. First the rules in force, most important first: status, rule, why, who and when, their words, where it applies, when it ends, how it is enforced. Then what ended, went stale or was replaced, each with its reason. Rewritten whenever a rule file changes, and at every session start. |
| `.claude/memory/.usage.json` | What this checkout counts: how often each rule came up, how many sessions in a row it did not, the commit the last session started at (16 characters of it), and short hashes of the lines Claude wrote in each file. No text of any line, no rule content. |
| `.claude/memory/.gitignore` | One entry, `.usage.json`, so the counters stay out of git while the rule files can be committed. |
