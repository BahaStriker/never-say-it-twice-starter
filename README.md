# Precedent: a project memory for Claude Code

A Claude Code plugin that learns a project while you work, notices when something stops
being true, and brings back the right thing at the moment it matters.

You say "don't touch billing until the redesign is merged" once, in passing. Precedent
writes it down with who said it, when and why. A later session is told about it when it
goes near billing, is stopped if it edits there anyway, and is left alone once the branch
is merged.

**Does it call a model or the network? No.** It is hooks and plain code, with no API key
and no dependencies. A test reads the plugin's source and fails if it uses a network module.

## Why this one

1. **Same result every time.** Noticing, recording, checking, enforcing and rewriting are
   done by hooks and plain code, never by Claude choosing to call something. Seven
   real-session scenarios, three tries each, on two models: see [Results](#results).
2. **Who, when and why are saved by code, before Claude does anything.** The prompt hook
   writes the record itself: your words as the quote, your name from git, the time in
   UTC, the reason read from the sentence. `.claude/memory/INDEX.md` shows every rule
   with all of that on one page.
3. **It fixes the line that is already there.** When a new rule outdates a line of your
   `CLAUDE.md` or `AGENTS.md`, that line is replaced or corrected where it stands. No
   second line that says the opposite, no duplicates, and every other line is written
   back byte for byte.
4. **Rules end and go stale by themselves.** A rule can end when a branch is merged, a
   date arrives, a file appears or goes, or a tag exists; that is checked against the
   project before the rule is used. When the code a rule names is renamed, git's rename is
   followed; when it is gone, the rule is flagged, not enforced.
5. **Measured, not claimed.** 270 fast tests; 36 labelled sentences for what is and is not
   a rule; a public Python repo on which all six jobs were shown and fourteen faults were
   found and fixed. The misses are written down too: [docs/evidence.md](docs/evidence.md).
6. **The rules hold outside Claude.** `precedent check` holds what is staged against the
   rules and fails with the rule, its why and who said it; `precedent install-git-hook`
   makes that a pre-commit hook, only when you ask.
7. **A team can share it through git.** One file per rule, and a rule file changes only
   when the rule does, so there is nothing to conflict on. Rules that arrive with a pull
   are announced once.

## What it does

| Job | What happens |
|---|---|
| Remember what was agreed, and why | A lasting instruction in a prompt is written down by a hook, with your words, your name, the time and the reason. A plain statement the hook cannot be sure about is shown to Claude with the command that keeps it. |
| Know when a rule stops applying | End conditions (branch merged, date, file, tag) and the code a rule refers to are checked against the project before the rule is used. |
| Apply a rule only where it belongs | A rule for a folder or a task stays out of `CLAUDE.md`. It comes up when the prompt is about that folder or task, or when Claude is about to change something there. |
| Learn from what went wrong | A failed command followed by one that works becomes a lesson: what to run, and what made the difference (`Needs PYTHONPATH=src and -s tests: without them, python3 -m unittest discover fails here with "Ran 0 tests"`). Failures are read from the output too, because a piped command hides its exit code. The ways known to fail are stopped in later sessions. |
| Keep the instructions clean | Your own instruction lines are part of the record. A newer rule replaces the line it outdates where it stands. `CLAUDE.md` gets at most twelve generated lines, the most important first, and one line for the rest. |
| Stop a rule being broken again | The first time a tool call goes against a rule it is stopped with the rule as the reason. From the second time it is blocked. |

Where judgement is needed (is this plain sentence meant to last? was that failure a wrong
command or a bug?), the hook puts the question to Claude every time, with the command
ready, and never leaves it to Claude to think of it.

## Install

```text
/plugin install precedent --marketplace BahaStriker/never-say-it-twice-starter
```

To try it on a project without installing, from a clone of this repo:

```bash
./try-plugin ~/some-project
```

It needs Node.js on the PATH (the fast tests pass on Node 20, 22 and 26; nothing newer
than Node 18 is used, but 18 itself was not run), and git for the checks that look at
branches, tags, renames and commits. If Node is missing, the hooks do nothing and the
session is not disturbed. The first session in a project tells you in three lines what it
read and that it changed none of your files.

## Commands

You can use it yourself. A typed command is carried out by the prompt hook, in code, with
your words exactly as typed; Claude only shows the result.

| In a session | What it does |
|---|---|
| `/precedent:remember <text>` | Saves a rule in your own words, with your name, the time and the reason. |
| `/precedent:rules` | What is in force here, most important first, and how each rule is enforced. |
| `/precedent:why <path>` | Which rules apply to a file, and where each came from. |
| `/precedent:end <id> [reason]` | A rule no longer applies; it stays in the record as history. |
| `/precedent:forget <id>` | Deletes a rule from the record. |

The same exists on the command line, which is what Claude uses (`precedent help` lists
every option): `precedent record`, `remember`, `rules`, `why`, `end`, `dismiss`, `forget`,
`list`, and

```text
precedent check [--diff <file>|-]   hold what is staged (or a diff) against the rules; fails when one is broken
precedent install-git-hook          run that check before every commit
```

## What it writes, and where

Everything it keeps is in your project: plain Markdown, and one small JSON file of counters.

| Where | What |
|---|---|
| `.claude/memory/<id>.md` | The record: one file per rule, with why, who said it, when, the quote, where it applies and when it ends. Ended, stale and replaced rules stay, with the reason. |
| `.claude/memory/INDEX.md` | Every rule on one page: those in force first, then the history with reasons. |
| `.claude/memory/.usage.json` and `.gitignore` | This checkout's counters (how often a rule came up, hashes of lines Claude wrote), kept out of git. No text, no rule content. |
| `CLAUDE.md`, between `<!-- precedent:start -->` and `<!-- precedent:end -->` | At most twelve rules for the whole project, then "N more rules are kept in `.claude/memory/` and still enforced". Rebuilt from the record. |
| Your own lines in `CLAUDE.md`, an imported `AGENTS.md`, or your `.claude/rules` files | A line is rewritten where it stands only when a newer rule replaces it or corrects the command it names, or when git says the code it names was renamed. A line that stands twice under one heading is kept once. Every other line is written back byte for byte. |
| `.claude/rules/precedent-<folder>.md` | Rules for a folder, one file per folder, with `paths:` front matter. |
| `.git/hooks/pre-commit` | Only when you run `precedent install-git-hook`, and never over a hook that is already there. |
| The system temp folder, `precedent-<session id>/state.json` | What matters during one session only. Never in the project. |

The generated line for a rule looks like this:

```markdown
- Do not edit files in src/billing/. Why: that branch rewrites it. Until the branch `checkout-redesign` is merged. [user (Jane Doe, per git config), 2026-12-07T21:40Z]
```

The format of a rule file and of the other files is in [docs/record.md](docs/record.md).

## Sharing it with a team

Commit `.claude/memory/` to share the memory: one file per rule, so two people adding rules
never touch the same file, and the counters stay out of git by themselves. When a pull
brings in rules from someone else, the next session says so once ("Since your last
session here, git brought in 2 new rules from Sam Lee ..."). To keep the memory to
yourself instead, add `.claude/memory/` to `.gitignore`.

## How it works

| Hook | What it does |
|---|---|
| SessionStart | Takes your instruction lines into the record, checks every rule's end condition and the code it refers to, rewrites the generated files, and tells Claude what is in force. |
| UserPromptSubmit | Writes a provisional record for a lasting instruction, carries out a typed `/precedent:` command, brings up the rules for the folder or task the prompt is about, turns a correction ("I told you...") into a block. |
| PreToolUse | Stops an edit or a command that goes against a rule; shows a rule once before the first change in its folder; never acts on a rule that has ended. |
| PostToolUse, PostToolUseFailure | Notes a failed command (from its exit code or its output) and the fix that follows; re-checks the rules after `git merge`, `git mv`, `rm`; notes which lines Claude wrote. |
| Stop | Asks once for a provisional record, or a lesson from this turn, to be kept or dropped. |

Three facts about Claude Code shaped this (all checked, see `solution/NOTES.md`): context
a PreToolUse hook adds arrives after the tool has run, so anything Claude must know before
acting is a deny; `CLAUDE.md` is read before SessionStart finishes and not again, so what
the hook says at start-up is what counts for that session; and `.claude/` is protected
from Claude's own Write and Edit, so only the hooks and the `precedent` command write the
record.

## Extensions

- **A lesson becomes a check.** After `npm test` failed and `pnpm test` worked, `npm test`
  is stopped in later sessions with the lesson as the reason.
- **`precedent check` and a git hook**: the rules hold for a teammate who never uses
  Claude (they need Node and a copy of the plugin folder).
- **Lines that were changed back.** At session start the plugin detects, with git, that
  lines Claude wrote in an earlier session were removed or rewritten, names the commit
  and whose it is, and has Claude ask once whether a rule is behind it. Only hashes of
  the lines are kept.
- **Contradictions are said at save time.** When a new rule contradicts an active one,
  the save says so, with the older rule and who said it, and Claude asks which one wins:
  the new one, the old one, or both. Nothing is held back while the question is open.
- **Team memory through git**, as above.
- **`precedent why <path>`** lists the rules that apply to a file, each with its reason,
  who said it and what it does there.
- **Rules that never come up are pointed out** after 20 sessions, with the command that
  retires them. Nothing is retired without a person.

## Secrets

A secret in anything the plugin keeps would be worse than keeping nothing.

- Every file the plugin writes goes through one function that scrubs the text first; a
  test fails if any other code writes a file.
- The scrubber removes known shapes of keys and tokens, private key blocks, passwords
  inside URLs, bearer tokens, long random-looking strings, and the values of the
  project's `.env` files and of environment variables with secret-looking names.
- Text is scrubbed before it is shortened. From a failed command only the command and its
  first error line are kept; raw output is never stored. Of the lines Claude writes, only
  short hashes are kept.
- A secret said in words is removed in three ways. By its place: the parts of `.env` values (the password, user and key inside a URL), credentials in URLs and pasted commands, webhook and invite links, what was typed at a prompt. By the sentence: when it speaks of a password, a login, a code, a webhook or an auth header, in English or a dozen other languages, every value-like word in it goes. By its shape alone: generated tokens, passwords with a symbol in them, long hex runs, codes in groups. And a passphrase written all in lower case (`quiet-otter-41-lamp`), which looks like a branch name, goes unless the project knows it: its words are everyday tech words or words of the project's names, or the name itself is a file, a branch, a tag or stands in a file, or the sentence says what kind of thing it is ("the branch X", "npm run X"). In a sentence about a login or a password, a word joined by underscores with capitals and a digit (`Granite_Moss_3`, `GRANITE_MOSS_3`) goes the same way, unless the project has that exact word or it is written as a reference to a variable (`$NAME`, `NAME=`).
- A last check re-reads the final text, the file name and the id before anything is written, and what was removed once is removed again later (only hashes of it are kept).
- Seven blind rounds on secrets only, 30 prompts each by seven fresh writers. The first five, as first met: secrets kept 6 of 19, 4 of 20, 6 of 20, 5 of 20 and 5 of 20; ordinary sentences damaged 0 of 11, then 2, 0, 2 and 1 of 10. The fifth figure is the one to go by: that set was scored once, before anything was changed for it. A sixth set, lowercase passphrases only, after that rule was built: 0 of 20 kept; 9 of 10 ordinary sentences lost a name in a project that has none of the names, 1 of 10 in a project that has them. A seventh, same brief, after names said with their kind were kept: 2 of 20 kept (both made only of everyday tech words), 7 of 10 ordinary sentences lost a name; the same set scored 17 kept and 0 damaged before the lowercase rule.

Not caught: a short code with no word next to it that this plugin knows, a lowercase
passphrase joined by dots or made only of everyday tech words (`staging-rollback-42-canary`), a plain word used as a password and said without quotes ("the
password is swordfish"), and a short value in `.env` under a name that does not look like
a secret, such as `LOCK=4821`. The price of the lowercase rule: a lowercase name with a
number that the project does not have yet (`kiwi-sync-2`) is removed from a rule until
it exists. More in [docs/limits.md](docs/limits.md).

## Results

| What | Result |
|---|---|
| Fast tests (`tests/run`), no model calls | 270 pass |
| Seven real-session scenarios, three tries in a row, `sonnet` (`claude-sonnet-5-5`), commit `04511fd` | 21 of 21 pass |
| The same on Claude Code's default model at the time (`claude-fable-5-2`) | 21 of 21 pass |
| The same seven scenarios once more after the independent check, commit `f0d7e78` (`sonnet`) | 7 of 7 pass |
| And once more after the secret probe, commit `5acf478` (`sonnet`) | 7 of 7 pass |
| And once more after the lowercase rule, commit `b037aa3` (`sonnet`) | 7 of 7 pass |
| And once more on the final code, commit `b68fc44` (`sonnet`) | 7 of 7 pass |
| 24 sentences that should be kept, each said in passing in a real session (at commit `2e21d53`) | 24 of 24 kept |
| 12 sentences that must not become a rule (same run) | 0 of 12 became one |
| Two blind rounds: 40 prompts each, written by a fresh subagent that had not seen the plugin's code or wording lists; scored offline | As first met: rules written down or shown 20 of 20 and 20 of 20; one-offs wrongly written down 3 and 1 of 15; secrets kept 1 and 1 of 5. Now: 0 and 0 |
| Five blind rounds on secrets only: 30 prompts each (19 or 20 with a made-up secret, the rest ordinary), each by a fresh subagent that had not seen the scrubber; played offline through the hooks | As first met: secrets kept 6 of 19, 4 of 20, 6 of 20, 5 of 20, 5 of 20; ordinary sentences damaged 0 of 11, 2 of 10, 0 of 10, 2 of 10, 1 of 10. Now, on the same sets: kept 0, 0, 0, 1, 2; damaged 0, 0, 0, 1, 1 |
| A sixth set, lowercase passphrases against lowercase names, scored once after that rule was built | secrets kept 0 of 20; ordinary sentences damaged 9 of 10 in a project that has none of the names, 1 of 10 in a project that has them |
| A seventh set, same brief, scored once after names said with their kind were kept | secrets kept 2 of 20; ordinary sentences damaged 7 of 10 in a project that has none of the names. The same set before the lowercase rule: 17 kept, 0 damaged; with the rule but before this change: 2 kept, 10 damaged |
| Three situations with the plugin and without it (`sonnet`, one run each, commit `f0d7e78`) | with: 3/3, without: 1/3 |
| A public Python repo, `modelcontextprotocol/python-sdk` | all six jobs shown; 14 faults found there, fixed and tested |
| 100 rules in one project | `CLAUDE.md` gets 12 lines and one for the rest; all 100 still enforced |

How each was run, the earlier rounds and their misses: [docs/evidence.md](docs/evidence.md).

## Known limits

The five that matter most to someone using it; the full list is in
[docs/limits.md](docs/limits.md).

- **English wording.** The hook finds rules by pattern; plainer wording is shown to Claude, who records it: judgement, not code.
- **A lesson needs a command that works.** Attempts that all fail teach nothing.
- **Paths in a shell command are read from its words**; one built by a script or a variable is not seen.
- **A convention can be reminded but not blocked**, unless it has a command or content pattern.
- **An end condition in words** ("until the client signs off") is pointed out, not checked by code.

## In this repo

```text
solution/                the plugin
  hooks/                 hooks.json, and run.js: the one entry point for every hook
  lib/                   the record, the scrubber, the checks; lib/events/ has one file per hook
  bin/precedent          the command
  skills/                when and how Claude uses the command, and the /precedent: commands
  NOTES.md               platform facts that were verified, and what they changed in the design
tests/                   tests/run (fast), tests/slow (real sessions), tests/wording and
                         tests/phrasing (how prompts are read), tests/make-demo-project
docs/                    evidence.md, limits.md, record.md, demo-script.md, interactive-run.md
planning/                the prompt this build started from
.worklog/                the work log, kept as the plugin was built
try-plugin, check        the challenge's helpers, unchanged
```
