# What was checked, and how

The README has the short table. This is the long version, with the misses.

## Fast tests

`tests/run`: 160 tests, no model calls, about 20 seconds. They pipe hook inputs recorded
from real sessions into the plugin's scripts and look at what comes out and what is
written. Among them:

- The secret tests plant made-up secrets in a prompt, in a failing command and its
  output, in `.env`, in a config file and in the environment, then search the whole
  project tree and the temp state. A test reads the plugin's source and fails if any code
  other than `safe-write.js` writes a file, or if anything uses a network module.
- `long-project.test.js` writes 100 rules: `CLAUDE.md` gets twelve lines and one line for
  the other 58, the session summary shows the same twelve, there is one rules file per
  folder, nothing is written twice, and each of the 100 is still enforced.
- `team.test.js` checks that rule files are byte-identical after sessions that only bring
  a rule up, and that a teammate's commit is announced once.
- `check.test.js` makes a real `git commit` that the installed hook refuses.
- `contradictions.test.js` checks for false alarms on the 100 rules, on the wording
  corpus, and on a case found in a real project's record: none.

## Real sessions

`tests/slow`: seven scenarios, each played with headless Claude Code sessions on a fresh
project, loaded the way `./try-plugin` loads it:

1. a decision said in passing, and a new session asked who decided it, when and why;
2. billing off limits until a branch is merged (jobs 2, 3 and 6 in one project);
3. `npm test` failing and `pnpm test` working (jobs 4 and 5);
4. `npm test` failing and a different command working;
5. a rule going stale after `git mv`;
6. a Python project where no command fails with an exit code (`python3 -m unittest
   discover` runs 0 tests and exits 0);
7. a make project whose `CLAUDE.md` names a test command that does not work.

### Three tries in a row on unchanged plugin code

At commit `04511fd` (the code of this hand-in; later commits change only the README, the
docs and the work log), on a frozen copy of it, three tries in a row per model:

| Model | Try 1 | Try 2 | Try 3 | Total |
|---|---|---|---|---|
| `sonnet` (`claude-sonnet-5-5`) | 7 of 7 | 7 of 7 | 7 of 7 | 21 of 21 |
| Claude Code's default (`claude-fable-5-2`, read from the sessions' own logs) | 7 of 7 | 7 of 7 | 7 of 7 | 21 of 21 |

In none of those sessions did a line about changed-back lines, a contradiction or rules
from someone else appear: those parts stay silent when there is nothing to say.

Earlier rounds, for the record. Each miss was a real fault that is now fixed and covered
by a fast test:

| Commit | Result | The fault |
|---|---|---|
| `2ec3cbb` | 20 of 21 | the recorder refused the very command the hook offered for a lesson |
| `43e4640` | 6 of 7, twice | a fix of mine made "don't touch anything in src/billing" look like a one-off remark |
| `38c9d64` | 20 of 21 on `sonnet` | two attempts in one command line were not told apart |
| `3fa191d` | 21 of 21 on both models | |
| `2e21d53` | 21 of 21 on both models | |

## Wording

`tests/wording/corpus.txt` and `tests/unit/wording.test.js`: 36 labelled sentences, 24 that
should be recorded or asked about (R) and 12 that must not become a rule (N). 24 of them
are a reviewer's; 12 are the author's, in another style (terse, lower case, typos).

- What the hook does by itself: of the 24 R, 18 are written down and 6 are shown to Claude
  with the command that keeps them; none is missed. Of the 12 N, none is written down and
  1 is shown.
- Played through real sessions, one sentence per session after an ordinary request
  (`tests/phrasing/replay.js`, `sonnet`, measured at commit `2e21d53` and not repeated
  since): 24 of 24 R sentences ended up in the record, and 0 of 12 N sentences became a rule.
- `tests/phrasing/` holds four more pairs of lists. On the last pair, which the patterns
  were never tuned on, 12 of 12 lasting statements were recorded and 0 of 12 ordinary
  requests became a rule. In 4 of those 24 "must not" sessions a lesson about how to run
  the tests was kept, rightly: the remark ("always the same error, look at the logs") made
  Claude run them.
- A reviewer's list of plain rules that share words with one-off remarks ("Never break
  the public API.", "The API always returns JSON.", "This file is generated, never edit
  it by hand.") showed that three filters the author had added swallowed all of them.
  They are in the fast suite now, next to the remarks they must not be confused with.

## A real project that is not JavaScript

The plugin was tried through `./try-plugin` on a clone of the public
`modelcontextprotocol/python-sdk` repo (Python, 1,726 files; its `CLAUDE.md` is one line,
`@AGENTS.md`, with 166 lines of instructions behind it), with prompts written for that
repo. Session start took 0.2 s, took 21 instruction lines into the record and changed
none of the project's files.

| Job | What was seen there |
|---|---|
| 1 | A remark was recorded; a new session answered who said it, when and why. |
| 2 | A rule ended when its branch was merged. After a rename, the one `AGENTS.md` line that named the old path was updated where it stood. |
| 3 | The rule stayed out of an unrelated request and came up for its folder. |
| 4 | `pytest tests/shared/test_exceptions.py -q` failed (command not found), `uv run --frozen pytest ...` worked, and the hook itself kept "Use `uv run --frozen pytest`, not `pytest`." The next session's first test command was the working one. Nothing was added to the repo's instruction files, because its `AGENTS.md` already says how tests are run. (Run once the repo's owner had agreed to installing its dependencies.) |
| 5 | A new rule replaced the `AGENTS.md` line it outdated: one line changed. |
| 6 | A ban said in passing was stopped on the first break and blocked on the second; `uv pip install`, forbidden in that project's own file, was stopped. |

That try found fourteen faults, all fixed and covered by tests. The last four: a lesson
was about the one test file instead of the command; it was written out although the
project's own file already said it; a lesson reading "use `uv run --frozen pytest`, not
`pytest`" would have rewritten five of the project's own lines that name `pytest` and are
right as they are; and a folder name inside `.venv` made the project's own folder of that
name ambiguous.

The contradiction check was also run over that repo's record (24 rules in force): it
first raised two false alarms, which are fixed and in the test; it now finds none.

## Single real sessions for the newer parts

Each of these was played once, on `sonnet`, in a project made by `tests/make-demo-project`:

- `/precedent:remember hands off src/billing until the checkout-redesign branch is merged,
  because that branch rewrites it`: saved by the hook with scope `src/billing/**` and the
  end "branch merged"; Claude ran no tool.
- `/precedent:rules`: answered from the hook's result; Claude ran no tool.
- Lines changed back: Claude added a function, the file was put back by hand, and the next
  session answered the question it was asked and then asked once whether a rule was
  behind the change.

`/precedent:why`, `/precedent:end`, `/precedent:forget`, `precedent check`, the git hook,
the team announcement and the contradiction notice are covered by the fast tests only.

## Session start on a long file

Run twice on a 135-line `CLAUDE.md` in a repo with 301 commits: only the two plain bans
among its lines would stop a tool call, the file was byte-identical afterwards, and the
first start took 0.2 s.

## How long the hooks take

Measured on the final code, on a laptop, each hook as its own Node process:

| Where | SessionStart | A tool-call check (PreToolUse) | A prompt (UserPromptSubmit) |
|---|---|---|---|
| A fixture with 100 rules | 0.28 s the first time, 0.15 s after | 0.06 s | 0.08 s |
| The public Python repo's record (30 rule files) | 0.23 to 0.46 s | not measured | not measured |

## By hand

Every run above is headless. An interactive session begins with Claude Code's question
whether you trust the folder, which only a person can answer;
[interactive-run.md](interactive-run.md) is the scenario for a person, prompt by prompt.
It has not been played by the author.
