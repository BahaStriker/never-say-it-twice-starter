# never-say-it-twice: a project memory for Claude Code

A Claude Code plugin that learns a project while you work, notices when something stops
being true, and brings back the right thing at the moment it matters.

You say "don't touch billing until the redesign is merged" once, in passing. The plugin
writes it down with who said it, when and why. A later session is told about it when it
goes near billing, is stopped if it edits there anyway, and is left alone once the branch
is merged.

## What it does

| Job | What happens |
|---|---|
| Remember what was agreed, and why | A lasting instruction in a prompt is written down by a hook, with your words, the date and the reason. Claude tidies the wording in the same turn. A plain statement the hook cannot be sure about ("money is stored as integer cents") is shown to Claude with the command that keeps it. The next session is told what was kept at start-up. |
| Know when a rule stops applying | A rule can end when a branch is merged, a date arrives, a file appears or goes, or a tag exists. That is checked against the project before the rule is used. A rule about code that moved or disappeared is flagged as stale, with the new place when git knows it. |
| Apply a rule only where it belongs | A rule for a folder or a task stays out of `CLAUDE.md`. It comes up when the prompt is about that folder or task, or when Claude is about to edit there, and nowhere else. |
| Learn from what went wrong | When a command fails and the same thing started another way works (`npm test`, then `pnpm test`), that pair is kept as a lesson. When a different command works instead (`npm run test:unit`), Claude is asked once, at the end of the turn, whether that is a lesson. The next session is stopped before it runs the command that failed. |
| Keep the instructions clean | Lines already in your `CLAUDE.md` are part of the record. A newer rule replaces the line it outdates where it stands, so there is one line and no contradiction. Saying a rule twice does not add it twice. |
| Stop a rule being broken again | The first time a tool call goes against a rule it is stopped with the rule as the reason. From the second time it is blocked. This holds for rules written in `CLAUDE.md` too. |

The important steps are done by hooks and plain code. Nothing depends on Claude deciding to
remember something or to look something up.

## Install

```text
/plugin install never-say-it-twice --marketplace BahaStriker/never-say-it-twice-starter
```

To try it on a project without installing, from a clone of this repo:

```bash
./try-plugin ~/some-project
```

It needs Node.js 18 or later on the PATH (it was built and tested on Node 22), and git for the checks that look at branches,
tags and renames. It has no dependencies to install. If Node is missing, the hooks do
nothing and the session is not disturbed.

## How it works

A structured record is the source of truth. It is written out to the files Claude Code
reads by itself, and hooks enforce it.

| Hook | What it does |
|---|---|
| SessionStart | Takes the instruction lines of your `CLAUDE.md`, and of the files it imports with `@`, into the record. Checks every rule's end condition and the code it refers to. Rewrites the generated files. Tells Claude which rules are in force and which ones no longer are, even if `CLAUDE.md` still shows them. |
| UserPromptSubmit | Writes a provisional record when the prompt holds a lasting instruction. Shows Claude any other statement that might be meant to last, with the command that keeps it. Brings up rules for the folder or task the prompt is about. Turns a correction ("I told you...") into a block. |
| PreToolUse | Stops an edit or a command that goes against a rule. Shows a rule once before the first edit in its folder. Never acts on a rule that has ended. Approves the plugin's own `nsit` command. |
| PostToolUse, PostToolUseFailure | Notes a failed command and pairs it with its fix. Re-checks the rules after `git merge`, `git mv`, `rm` and the like. |
| Stop | Asks once for a provisional record to be completed or dismissed, and once whether a failed command followed by a different working one is a lesson. |

Two facts about Claude Code shaped this (both checked, see `solution/NOTES.md`):

- Context a PreToolUse hook adds arrives after the tool has run. So anything Claude must
  know before acting is a deny: Claude reads the reason and tries again.
- `CLAUDE.md` is read before the SessionStart hook finishes and is not read again during a
  session. So what the hook says at start-up is what counts for that session; the files
  it rewrites are for the next one.

## What it writes, and where

Everything it keeps is in your project, in plain Markdown.

| Where | What | When |
|---|---|---|
| `.claude/memory/<id>.md` | The record: one file per rule. Front matter for code, a few lines below it for people. Ended, stale and replaced rules stay here with the reason. | When a rule is noted, completed, broken, ended or replaced |
| `CLAUDE.md`, between `<!-- never-say-it-twice:start -->` and `<!-- never-say-it-twice:end -->` | One line per active rule for the whole project, with the reason in a few words. Always rebuilt from the record. | When such a rule changes |
| Your own lines, in `CLAUDE.md`, in a file it imports with `@` (an `AGENTS.md`, say) or in your own `.claude/rules` files | A line is rewritten where it stands when a newer rule replaces it, when a newer rule corrects the command it names, or when git says the code it names was renamed. The same line twice under one heading is kept once. All other lines are written back byte for byte. | Only in those cases |
| `.claude/rules/nsit-<folder>.md` | Rules for a folder, with `paths:` front matter. Always rebuilt from the record. | When such a rule changes |
| The system temp folder, `nsit-<session id>/state.json` | What matters during one session only: which rules were already shown, the first error line of a recent failed command. Never in the project. | During a session |

It writes nothing into the plugin's own folder, and nothing anywhere else.

If the project has an `AGENTS.md` and no `CLAUDE.md`, Claude Code reads the `AGENTS.md`, and
would stop doing so the moment a `CLAUDE.md` appears. So when the plugin has to create a
`CLAUDE.md` there, the file starts with `@AGENTS.md`.

A record looks like this:

```markdown
---
id: do-not-edit-files-src-billing
rule: "Do not edit files in src/billing/."
why: "The checkout-redesign branch rewrites the billing code; edits now would conflict."
kind: prohibition
status: active
enforce: remind
said_by: user
date: 2026-12-07
source: "don't touch src/billing until the checkout-redesign branch is merged, because that branch rewrites it"
applies_to: ["src/billing/**"]
trigger:
  tools: ["Edit","Write","Bash"]
  path_glob: src/billing/**
ends_when: ["branch-merged:checkout-redesign"]
depends_on: ["src/billing"]
broken_count: 0
---

**Do not edit files in src/billing/.**

- Why: The checkout-redesign branch rewrites the billing code; edits now would conflict.
- Said by: the user on 2026-12-07: "don't touch src/billing until the checkout-redesign branch is merged, because that branch rewrites it"
- Applies to: `src/billing/**`
- Ends when: the branch `checkout-redesign` is merged
- Status: active
```

| Field | Meaning |
|---|---|
| `rule`, `why` | One imperative line, and the reason behind it |
| `said_by`, `date`, `source` | Where it came from: `user`, `CLAUDE.md`, `observed-failure` or `Claude`; the day; a short quote, or the command that failed |
| `applies_to` | Path globs, `task:<name>` (tests, migrations, commits, pushes, deploys), or `all` |
| `trigger` | How a tool call is recognised as touching the rule: tools, a path glob, a command pattern, a content pattern |
| `ends_when` | `branch-merged:<name>`, `date:<YYYY-MM-DD>`, `file-exists:<path>`, `file-missing:<path>`, `tag:<name>`, or `prose:<text>` for what only a person can judge |
| `depends_on` | The paths and commands the rule refers to |
| `kind` | `decision`, `convention`, `lesson` or `prohibition` |
| `status` | `pending`, `active`, `ended`, `stale` or `superseded`, with `ended_reason` |
| `enforce`, `broken_count` | `remind` or `block`, and how often it was broken |
| `origin`, `origin_line` | For a rule whose line stands in one of your own files: which file, and the line |

## The `nsit` command

`nsit` is the only thing besides the hooks that changes the record. Claude runs it; you can
too. The plugin approves it by itself, and only when the command is exactly one plain call
of it, so recording never waits on a permission prompt.

```text
nsit record --rule "..." --why "..." --source "..."   add a rule, or complete one with --id
nsit end <id> --reason "..."                          a rule no longer applies
nsit dismiss <id>                                     drop a provisional record
nsit forget <id>                                      delete a record
nsit list [--all]                                     show the record
```

`nsit record` checks what it is given. It refuses a rule without a reason or a source, a
rule for the whole project when the quote names a folder that exists, and a prohibition
that no tool call could be recognised by. `nsit help` lists every option.

## Secrets

A secret in anything the plugin keeps would be worse than keeping nothing, so:

- Every file the plugin writes goes through one function that scrubs the text first. A
  test reads the plugin's source and fails if any other code writes a file.
- The scrubber removes known shapes of keys and tokens, private key blocks, passwords
  inside URLs, bearer tokens, long random-looking strings, `NAME=value` where the name
  says it is a secret, and the values of environment variables with secret-looking names.
- From the project's `.env` files it removes every value whose name looks like a secret
  (four characters or more), and every other value longer than eight characters.
- Text is scrubbed before it is shortened, so half a secret is never left behind.
- From a failed command only the command and its first error line are kept, scrubbed,
  and only in the session's temp state. Raw output is never stored.

What is kept from `.env` on purpose, and only under a name that does not look like a
secret: values of eight characters or fewer (`PORT=3000`), a short fixed list of everyday
words (`production`, `development`, `localhost` and the like), and a path inside the
project (`UPLOAD_DIR=storage/uploads`). Removing those would damage ordinary rules. So a
short secret under an ordinary name, such as `PIN=4821`, is not caught.

## No model calls, no network calls

The plugin makes no model calls and no network calls of its own. All the understanding is
done by the Claude session that is already running; the plugin's own code is pattern
matching, file reads and local `git` commands. A test reads the source and fails if it
uses a network module.

## What was checked, and how

- `tests/run`: 85 fast tests, no model calls. They pipe hook inputs recorded from real
  sessions into the plugin's scripts and look at what comes out and what is written. The
  secret tests plant made-up secrets in a prompt, in a failing command and its output, in
  `.env`, in a config file and in the environment, then search the whole project tree and
  the temp state.
- `tests/slow`: five scenarios played with real headless Claude Code sessions on a fresh
  project, loaded the way `./try-plugin` loads it: a decision said in passing; billing off
  limits until a branch is merged; `npm test` failing and `pnpm test` working; `npm test`
  failing and a different command working; a rule going stale after `git mv`.
- The five scenarios were run three times in a row on unchanged plugin code (commit
  `88b5b17`, model `sonnet`): 15 of 15 passed. Earlier versions passed the same way (12 of
  12 at `7373dc9`, 15 of 15 at `21717d6`). On Claude Code's default model only an early
  version has been run, once: 4 of 4.
- **A real project.** The plugin was tried through `./try-plugin` on a clone of the public
  `modelcontextprotocol/python-sdk` repo (1,726 files; its `CLAUDE.md` is one line,
  `@AGENTS.md`, with 166 lines of instructions behind it). Session start took 0.2 s, took
  21 of its instruction lines into the record, and changed none of the project's files. In
  four real sessions: a decision said in passing was recorded with its reason; a new
  session answered who said it, when and why; an ordinary edit in the folder the rule is
  about went through; and `uv pip install`, which that project's own `AGENTS.md` forbids,
  was stopped. That try also found four faults, all fixed and now covered by tests:
  imports were not followed, a bullet wrapped over several lines was cut to its first line,
  a word that happened to be a folder name scoped a rule to that folder, and a prohibition
  about one thing in a folder would have stopped every edit there.
- **Reading prompts.** `tests/phrasing/` holds four pairs of lists: sentences that state
  something lasting, and ordinary requests. The first pair was used to tune the patterns;
  each later pair was written after the patterns had changed and scored before anything
  was changed again. On those unseen lists the patterns alone wrote down 13 of 20, 5 of 15
  and 2 of 12 lasting sentences: plain statements such as "public endpoints require an API
  key" cannot be told from a remark about today's bug by pattern. That is why every
  statement is now also shown to Claude. Played through real sessions
  (`tests/phrasing/replay.js`, model `sonnet`), the last unseen pair gave: 12 of 12
  lasting sentences recorded, 0 of 12 ordinary requests recorded as a rule.
- Session start was run twice on a 135-line `CLAUDE.md` in a repo with 301 commits: 58
  lines were taken into the record, only the two plain bans among them would stop a tool
  call, `CLAUDE.md` was byte-identical afterwards, and the first start took 218 ms.

## Known limits

- **What the hook writes down by itself is found by pattern matching**, on English wording
  ("never", "from now on", "we agreed", "all X must", "until ..."). A lasting statement in
  plainer words is not written down by the hook; it is shown to Claude, and Claude records
  it. That second step worked 12 times out of 12 in the measurement above, but it is
  Claude's judgement, not code. A record that Claude did not complete keeps the plugin's
  own guess at scope and reason.
- **Paths in a Bash command are read from its words.** A path built by a script or a
  variable is not seen. Edit and Write calls are matched exactly.
- **A prohibition for a folder stops every change there only when it bans changing that
  folder** ("never edit X", "leave X alone", "X is off limits"). A prohibition about
  something else that lives there ("never add a dependency to X") is shown once before the
  first change, and Claude decides. `nsit record` says which of the two a saved rule is.
- **Only plain bans are enforced without review.** A line the plugin read by pattern alone
  stops a tool call only if it plainly bans changing a named path or running a quoted
  command. Anything else is a reminder until it is recorded with `nsit`.
- **A convention for a folder can be reminded but not blocked**: the plugin cannot tell a
  compliant edit from a non-compliant one unless the rule has a command or content pattern.
- **An end condition in words** ("until the client signs off") is not checked by code. The
  plugin points it out when a prompt sounds like it happened; ending it is one command.
- **A lesson is kept without asking only when the fix is the same thing started another
  way** (another package manager or runner, an added environment setting) within the next
  five commands. When a different command worked, Claude is asked once whether it is a
  lesson. A fix that shares no word with the failed command is not noticed.
- **A failure hidden behind a pipe** is recognised from common error wording in the
  output, not from the exit code.
- **Renames are found through `git log`**, in the last 300 commits. Without git, a moved
  path is reported as missing.
- **Only instruction lines that name a tracked path, a quoted command or a scope are
  taken from `CLAUDE.md`** into the record. General advice stays where it is, untouched.
  Imports are followed to Markdown files only, four hops deep, and not into a README.
- **An edit that Claude Code rejects before running hooks** (text that does not match the
  file) never reaches the plugin.
- **Per-session temp state is not cleaned up by the plugin**; the system's temp folder is.
- Tested on macOS with Claude Code 2.1.308 and Node 22. Windows path handling is untested.

## In this repo

```text
solution/            the plugin
  hooks/             hooks.json, and run.js: the one entry point for every hook
  lib/               the record, the scrubber, the checks; lib/events/ has one file per hook
  bin/nsit           the recorder command
  skills/            tells Claude when and how to use nsit
  NOTES.md           platform facts I verified, and what they changed in the design
tests/               tests/run (fast), tests/slow (real sessions), tests/phrasing (how prompts are read)
docs/demo-script.md  the 3-minute demo
.worklog/            the work log, kept as the plugin was built
try-plugin, check    the challenge's helpers, unchanged
```
