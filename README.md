# precedent: a project memory for Claude Code

A Claude Code plugin that learns a project while you work, notices when something stops
being true, and brings back the right thing at the moment it matters.

You say "don't touch billing until the redesign is merged" once, in passing. The plugin
writes it down with who said it, when and why. A later session is told about it when it
goes near billing, is stopped if it edits there anyway, and is left alone once the branch
is merged.

## What it does

| Job | What happens |
|---|---|
| Remember what was agreed, and why | A lasting instruction in a prompt is written down by a hook, with your words, your name from git, the time and the reason. Claude tidies the wording in the same turn. A plain statement the hook cannot be sure about ("money is stored as integer cents") is shown to Claude with the command that keeps it. The next session is told what was kept at start-up. |
| Know when a rule stops applying | A rule can end when a branch is merged, a date arrives, a file appears or goes, or a tag exists. That is checked against the project before the rule is used. A rule about code that moved or disappeared is flagged as stale, with the new place when git knows it. |
| Apply a rule only where it belongs | A rule for a folder or a task stays out of `CLAUDE.md`. It comes up when the prompt is about that folder or task, or when Claude is about to change something there, and nowhere else. |
| Learn from what went wrong | Attempts at one task (test, build, lint, run, install, migrate) that end in a command that works are kept as a lesson: how the task runs here, and which form failed with which error. A failure is read from the output too, because Claude pipes output through `tail` and some tools exit 0 after doing nothing ("Ran 0 tests"). The next session is told the lesson and stopped before it runs a form that is known to fail. |
| Keep the instructions clean | Lines already in your `CLAUDE.md`, or in the `AGENTS.md` it imports, are part of the record. A newer rule replaces the line it outdates where it stands, so there is one line and no contradiction. Saying a rule twice does not add it twice. A one-off remark does not become a rule. |
| Stop a rule being broken again | The first time a tool call goes against a rule it is stopped with the rule as the reason. From the second time it is blocked. This holds for rules written in `CLAUDE.md` too. |

What is deterministic is done by hooks and plain code: noticing, recording, checking,
enforcing, rewriting. Where judgement is needed (is this plain sentence meant to last? was
that failure a wrong command or a bug?), the hook puts the question to Claude every time,
with the command ready, and never leaves it to Claude to think of it.

## Install

```text
/plugin install precedent --marketplace BahaStriker/never-say-it-twice-starter
```

To try it on a project without installing, from a clone of this repo:

```bash
./try-plugin ~/some-project
```

It needs Node.js 18 or later on the PATH (built and tested on Node 22), and git for the
checks that look at branches, tags and renames. It has no dependencies to install. If Node
is missing, the hooks do nothing and the session is not disturbed.

## How it works

A structured record is the source of truth. It is written out to the files Claude Code
reads by itself, and hooks enforce it.

| Hook | What it does |
|---|---|
| SessionStart | Takes the instruction lines of your `CLAUDE.md`, and of the files it imports with `@`, into the record. Checks every rule's end condition and the code it refers to. Rewrites the generated files. Tells Claude which rules are in force and which ones no longer are, even if `CLAUDE.md` still shows them. |
| UserPromptSubmit | Writes a provisional record when the prompt holds a lasting instruction. Shows Claude any other statement that might be meant to last, with the command that keeps it. Brings up rules for the folder or task the prompt is about. Turns a correction ("I told you...") into a block. |
| PreToolUse | Stops an edit or a command that goes against a rule. Shows a rule once before the first change in its folder. Never acts on a rule that has ended. Approves the plugin's own `precedent` command. |
| PostToolUse, PostToolUseFailure | Notes a failed command, from its exit code or from its output, and the attempts at the same task around it. Re-checks the rules after `git merge`, `git mv`, `rm` and the like. |
| Stop | Asks once for a provisional record, or a lesson noted in this turn, to be kept or dropped. |

Facts about Claude Code that shaped this (all checked, see `solution/NOTES.md`):

- Context a PreToolUse hook adds arrives after the tool has run. So anything Claude must
  know before acting is a deny: Claude reads the reason and tries again.
- `CLAUDE.md` is read before the SessionStart hook finishes and is not read again during a
  session. So what the hook says at start-up is what counts for that session; the files
  it rewrites are for the next one.
- `.claude/` is protected: Claude's own Write and Edit are refused there. Only the hooks
  and the `precedent` command write the record.

## What it writes, and where

Everything it keeps is in your project, in plain Markdown.

| Where | What | When |
|---|---|---|
| `.claude/memory/<id>.md` | The record: one file per rule. Front matter for code, a few lines below it for people. Ended, stale, replaced and unconfirmed rules stay here with the reason. | When a rule is noted, completed, broken, ended or replaced |
| `CLAUDE.md`, between `<!-- precedent:start -->` and `<!-- precedent:end -->` | One line per active rule for the whole project: the rule, the reason, who said it and when. Always rebuilt from the record. | When such a rule changes |
| Your own lines, in `CLAUDE.md`, in a file it imports with `@` (an `AGENTS.md`, say) or in your own `.claude/rules` files | A line is rewritten where it stands when a newer rule replaces it, when a newer rule corrects the command it names, or when git says the code it names was renamed. The same line twice under one heading is kept once. All other lines are written back byte for byte. | Only in those cases |
| `.claude/rules/precedent-<folder>.md` | Rules for a folder, with `paths:` front matter. Always rebuilt from the record. | When such a rule changes |
| The system temp folder, `precedent-<session id>/state.json` | What matters during one session only: which rules were already shown, the first error line of a recent failed command. Never in the project. | During a session |

It writes nothing into the plugin's own folder, and nothing anywhere else.

If the project has an `AGENTS.md` and no `CLAUDE.md`, Claude Code reads the `AGENTS.md`, and
would stop doing so the moment a `CLAUDE.md` appears. So when the plugin has to create a
`CLAUDE.md` there, the file starts with `@AGENTS.md`.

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
| `asked`, `unused` | For an unconfirmed record, the session starts it has been through; for an active rule, the session starts since it last came up |
| `origin`, `origin_line` | For a rule whose line stands in one of your own files: which file, and the line |

**Unconfirmed.** A record the hook noted and Claude neither completed nor dismissed becomes
a rule by itself only when its words leave no doubt ("never", "always", "from now on", "we
agreed", "leave ... alone", "until ..."). Otherwise it is kept as `unconfirmed`: never
written to `CLAUDE.md` or the rules files, never enforced, shown once at the next session
start with the two commands that keep or drop it, and deleted after two sessions without
an answer.

## The `precedent` command

`precedent` is the only thing besides the hooks that changes the record. Claude runs it; you can
too. The plugin approves it by itself, and only when the command is exactly one plain call
of it, so recording never waits on a permission prompt.

```text
precedent record --rule "..." --why "..." --source "..."   add a rule, or complete one with --id
precedent end <id> --reason "..."                          a rule no longer applies
precedent dismiss <id>                                     drop a provisional or unconfirmed record
precedent forget <id>                                      delete a record
precedent list [--all]                                     show the record
precedent why <path>                                       the rules that apply to a file
```

`precedent record` checks what it is given. It refuses a rule without a reason or a source, a
rule for the whole project when the quote names a folder that exists, and a prohibition
that no tool call could be recognised by. It says what a saved rule will do: every change
in its folder stopped, shown once before the first change, or a matching command stopped.
`precedent help` lists every option.

## Extensions

- **A lesson becomes a check.** A lesson about a command is also a deny pattern, without
  anyone writing one: after `npm test` failed and `pnpm test` worked, `npm test` is stopped
  in later sessions with the lesson as the reason, and blocked if tried again.
- **`precedent why <path>`** lists the rules that apply to a file, each with its reason, who said
  it, when, the quote, and what it does there:

  ```text
  precedent: 1 rule applies to src/billing/invoice.js.
    - Do not edit files in src/billing/. Why: that branch rewrites it. Said by the user (Jane Doe, per git config) on 2026-12-07T21:40Z: "Oh, and don't touch src/billing until the checkout-redesign branch is merged, because that branch rewrites it". Applies to `src/billing/**`. Ends when the branch `checkout-redesign` is merged. (id: dont-touch-src-billing-until-checkout)
      -> every change there is stopped
  ```

- **Rules that never come up are pointed out.** Each session start counts, for every rule a
  tool call or a prompt could bring up, one more session in which it did not. After 20
  (`PRECEDENT_RETIRE_AFTER`), the session summary names the rule with the command that retires
  it. Nothing is retired without a person.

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

- **Fast tests** (`tests/run`): 127 tests, no model calls. They pipe hook inputs recorded
  from real sessions into the plugin's scripts and look at what comes out and what is
  written. The secret tests plant made-up secrets in a prompt, in a failing command and
  its output, in `.env`, in a config file and in the environment, then search the whole
  project tree and the temp state.
- **Real sessions** (`tests/slow`): seven scenarios, each played with headless Claude Code
  sessions on a fresh project, loaded the way `./try-plugin` loads it:
  a decision said in passing; billing off limits until a branch is merged; `npm test`
  failing and `pnpm test` working; `npm test` failing and a different command working; a
  rule going stale after `git mv`; a Python project where no command fails with an exit
  code (`python3 -m unittest discover` runs 0 tests and exits 0); and a make project
  whose `CLAUDE.md` names a test command that does not work.
- **Three tries in a row on unchanged plugin code** (commit `2e21d53`, on a frozen copy of
  it): with `sonnet` 21 of 21 passed, with Claude Code's default model at the time
  (`claude-fable-5-2`, read from the sessions' own logs) 21 of 21 passed. The commit
  before it, `3fa191d`, gave the same on both.
  The runs before those were not all clean, and each miss was a real fault that is now
  fixed and covered by a fast test: 20 of 21 on `2ec3cbb` (the recorder refused the very
  command the hook offered for a lesson), 6 of 7 twice on `43e4640` (a fix of mine made
  "don't touch anything in src/billing" look like a one-off remark), 20 of 21 on `38c9d64`
  (two attempts in one command line were not told apart).
- **Wording** (`tests/wording/corpus.txt`, `tests/unit/wording.test.js`): 36 labelled
  sentences, 24 that should be recorded or asked about (R) and 12 that must not become a
  rule (N); 24 of them are a reviewer's, 12 are mine in another style (terse, lower case,
  typos). What the hook does by itself: of the 24 R, 18 are written down and 6 are shown
  to Claude, none is missed; of the 12 N, none is written down and 1 is shown.
  Played through real sessions, one sentence per session after an ordinary request
  (`tests/phrasing/replay.js`, commit `2e21d53`, `sonnet`): 24 of 24 R sentences ended up
  in the record, and 0 of 12 N sentences became a rule. `tests/phrasing/` holds four
  more pairs of lists; on the last pair, which the patterns were never tuned on, 12 of 12
  lasting statements were recorded and 0 of 12 ordinary requests became a rule. In 4 of
  those 24 "must not" sessions a lesson about how to run the tests was kept, rightly:
  the remark ("always the same error, look at the logs") made Claude run them.
- **A check on the filters themselves.** A reviewer's list of plain rules that share
  words with one-off remarks ("Never break the public API.", "The API always returns
  JSON.", "This file is generated, never edit it by hand.") showed that three filters I
  had added swallowed all of them. They are in the fast suite now, next to the remarks
  they must not be confused with.
- **A real project that is not JavaScript.** The plugin was tried through `./try-plugin`
  on a clone of the public `modelcontextprotocol/python-sdk` repo (Python, 1,726 files;
  its `CLAUDE.md` is one line, `@AGENTS.md`, with 166 lines of instructions behind it),
  with prompts written for that repo. Session start took 0.2 s, took 21 instruction lines
  into the record and changed none of the project's files. Shown there: job 1 (a remark
  recorded; a new session answered who, when and why), job 2 (a rule ended when its branch
  was merged; after a rename the one `AGENTS.md` line that named the old path was updated
  where it stood), job 3 (the rule stayed out of an unrelated request and came up for its
  folder), job 5 (a new rule replaced the `AGENTS.md` line it outdated, one line changed)
  and job 6 (a ban said in passing: stopped on the first break, blocked on the second;
  and `uv pip install`, forbidden in that project's own file, was stopped). Job 4 was run
  there too once the person had agreed to installing the repo's dependencies: `pytest
  tests/shared/test_exceptions.py -q` failed (command not found), `uv run --frozen pytest
  ...` worked, and the hook itself kept "Use `uv run --frozen pytest`, not `pytest`."; the
  next session's first test command was the working one, and nothing was added to the
  repo's instruction files, because its `AGENTS.md` already says how tests are run. That
  try found fourteen faults in all, fixed and covered by tests.
- **Session start on a long file.** Run twice on a 135-line `CLAUDE.md` in a repo with 301
  commits: only the two plain bans among its lines would stop a tool call, the file was
  byte-identical afterwards, and the first start took 0.2 s.
- **By hand.** Every run above is headless. An interactive session begins with Claude
  Code's question whether you trust the folder, which only a person can answer;
  `docs/interactive-run.md` is the scenario for a person, prompt by prompt.

## Known limits

- **What the hook writes down by itself is found by pattern matching**, on English wording.
  A lasting statement in plainer words is not written down by the hook; it is shown to
  Claude, and Claude records it. That second step worked in every measurement above, but
  it is Claude's judgement, not code. The patterns were tuned on the lists in this repo;
  wording far from those lists will fall to the second step more often.
- **A record nobody confirmed is only kept as a rule when its words leave no doubt.** A
  real rule said in doubtful words and never confirmed is dropped after two sessions.
- **A lesson needs a command that works.** Attempts at a task that all fail teach nothing,
  and a fix in another task family, or one that shares nothing with the failed command, is
  not connected to it. Whether a failed attempt was a wrong command or a bug that was
  fixed in between is left to Claude, once, at the end of the turn.
- **Failures are read from the output by a fixed list of signs** ("command not found",
  "Ran 0 tests", "Traceback", ...). A tool that fails quietly in other words is only seen
  through its exit code.
- **Paths in a Bash command are read from its words.** A path built by a script or a
  variable is not seen. Edit and Write calls are matched exactly.
- **A prohibition for a folder stops every change there only when it bans changing that
  folder** ("never edit X", "leave X alone", "X is off limits"). A prohibition about
  something else that lives there ("never add a dependency to X") is shown once before the
  first change, and Claude decides. `precedent record` says which of the two a saved rule is.
- **Only plain bans are enforced without review.** A line the plugin read by pattern alone
  stops a tool call only if it plainly bans changing a named path or running a quoted
  command. Anything else is a reminder until it is recorded with `precedent`.
- **A convention for a folder can be reminded but not blocked**: the plugin cannot tell a
  compliant edit from a non-compliant one unless the rule has a command or content pattern.
- **An end condition in words** ("until the client signs off") is not checked by code,
  except when it mentions a merge and a branch with a matching name is merged. Otherwise
  the plugin points it out when a prompt sounds like it happened.
- **Renames are found through `git log`**, in the last 300 commits. Without git, a moved
  path is reported as missing.
- **Only instruction lines that name a tracked path, a quoted command or a scope are
  taken from `CLAUDE.md`** into the record. General advice stays where it is, untouched.
  Imports are followed to Markdown files only, four hops deep, and not into a README.
- **An edit that Claude Code rejects before running hooks** (text that does not match the
  file) never reaches the plugin.
- **Per-session temp state is not cleaned up by the plugin**; the system's temp folder is.
- **Not run:** an interactive session driven by me; the install command above (it is the
  one the challenge gives; running it would install into the tester's own setup); and any
  model other than the two named. Tested on macOS with Claude Code 2.1.308 and Node 22.
  Windows path handling is untested.

## In this repo

```text
solution/                the plugin
  hooks/                 hooks.json, and run.js: the one entry point for every hook
  lib/                   the record, the scrubber, the checks; lib/events/ has one file per hook
  bin/precedent               the recorder command
  skills/                tells Claude when and how to use precedent
  NOTES.md               platform facts I verified, and what they changed in the design
tests/                   tests/run (fast), tests/slow (real sessions), tests/wording and
                         tests/phrasing (how prompts are read), tests/make-demo-project
docs/demo-script.md      the 3-minute demo
docs/interactive-run.md  one scenario by hand, prompt by prompt
planning/                the prompt this build started from
.worklog/                the work log, kept as the plugin was built
try-plugin, check        the challenge's helpers, unchanged
```
