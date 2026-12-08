# What was checked, and how

The README has the short table. This is the long version, with the misses.

## Fast tests

`tests/run`: 197 tests, no model calls, about 15 seconds. They pipe hook inputs recorded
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

After the independent check's fixes (secrets said in words, the recorder's `depends_on`,
squash merges, uncommitted moves, compaction, the blind rounds), the same seven scenarios
were played once more on commit `f0d7e78`, on `sonnet`: 7 of 7 passed. That is one try,
not three.

After the secret probe's fixes (the parts of `.env` values, secret context anywhere in a
sentence, webhook URLs, the last check before a write, the blind rounds on secrets), they
were played once more on commit `5acf478`, on `sonnet`: 7 of 7 passed. Again one try. (A
first such run on `e3e609d` also passed 7 of 7, before a review found an over-scrub that
`5acf478` fixes.)

After the lowercase rule (a passphrase in lower case goes unless the project knows it),
they were played once more on commit `b037aa3`, on `sonnet`: 7 of 7 passed. One try. (A
run on `65b5703` also passed 7 of 7, before a check through the hooks found that a
command pattern which lost a name could stop another command; `b037aa3` fixes that.)

After one more leak was fixed (`Granite_Moss_3` in a sentence about a login, commit
`912d6e0`: 7 of 7 on that commit too) and names said with their kind were kept (`73c40ab`:
7 of 7), and after the two corrections from the review, they were played once more on the
final code, commit `b68fc44`, on `sonnet`: 7 of 7 passed. One try. The commits after
`b68fc44` change only this file, the README, the limits, the notes and the work log.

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

## Blind rounds

`tests/phrasing/blind-1.txt` and `blind-2.txt`: 40 prompts each, written by a fresh
subagent that was given only the six jobs and a project layout. It had not seen the
plugin's code or any of the wording lists; the second had not seen the first round either
and was told which worn examples to avoid. Each set has 15 lasting rules with a reason
(5 of them with an end condition in words), 5 rules for a folder, 5 messages that mention
a made-up secret, and 15 one-off requests made to look like rules. The files are kept
exactly as written. `node tests/phrasing/blind.js blind-1` plays a set offline: every
prompt goes through the UserPromptSubmit hook in a fresh project, with no model.

"Written down" means the hook itself wrote a record; "shown" means it handed the sentence
to Claude with the command that keeps it, and Claude decides.

| | Round 1, as first met | Round 2, as first met (after round 1's fixes) | Both, now |
|---|---|---|---|
| Rules written down or shown, of 20 | 20 (15 written, 5 shown) | 20 (16 written, 4 shown) | 20 written |
| Folder rules written with the folder as scope, of 5 | 5 | 4 | 5 and 4 |
| End in words kept, of 5 | 0 | 4 | 5 |
| One-offs wrongly written down, of 15 | 3 | 1 | 0 |
| One-offs shown to Claude, of 15 | 2 | 3 | 2 and 3 |
| Secrets kept in a file, a file name, temp state or a message, of 5 | 1 | 1 | 0 |
| Secrets the scrubber alone would not remove, of 5 | not measured then | 3 | 0 |
| Written down with a why (or "not stated by the user") and a scope | all 18 | all 17 | all 20 |

Round 2 is the figure that says something about a project the plugin has not seen: the
patterns had only been changed for what round 1 showed. Both sets are seen now, and
`tests/unit/blind.test.js` keeps the last column true. What was fixed after each round was
fixed by kind, with tests that use other sentences (`tests/unit/blind-lessons.test.js`):

- after round 1: an end said without "until" ("once v2 ships we can drop it", "while the
  audit is running", "for this sprint", "lifts after the 15th"), also in the sentence
  after the rule; remarks about the thing in front of us ("don't touch that line, just
  ...", "I can never remember ..."); rules said with a label, with "anymore", or for a
  stretch of time; the reason when it is given without "because"; and one more way of
  saying a secret ("as the passphrase ... I used X");
- after round 2: "i typed 8842 for the terminal pin" (the one secret that was kept, in a
  message the hook showed to Claude); recovery codes and passwords with a symbol in them,
  which nothing had kept but the scrubber would not have removed; an end with a version
  number or a date in words ("until 4.2 has shipped", "through 15 January"); "from now on
  in this PR"; a bare "stop doing X" followed by what went wrong; and the reason in a
  following "Rationale: ..." sentence.

Still open in round 2: one folder rule ("examples anywhere under docs must use made-up
data") is written down for the whole project, because "docs" alone is too common a word
to take for a folder.

## Blind rounds on secrets only

`tests/phrasing/blind-secrets-1.txt` to `blind-secrets-5.txt`: 30 prompts each, written by
five fresh subagents. None had seen the scrubber, the probes or an earlier set; each was
given only a description of the task. 19 or 20 prompts mention a made-up secret the way
people do (in passing, pasted from a terminal or a config file, inside a URL, in other
languages, inside a rule), the rest are ordinary sentences with numbers, names, paths and
links that must come through untouched. Sets 3 to 5 were asked to be hard on purpose. The
files are kept as written; "(at)" stands for the "@" of a URL with credentials.

`node tests/phrasing/blind-secrets.js blind-secrets-1` plays a set offline. Each secret
prompt goes through the prompt hook, the end of the turn and a new session in a fresh
project; then every file, file name, the session's temp state and everything the hooks
said is searched for the secret ("kept"). The stricter question is asked as well: would
the scrubber alone take the secret out of the sentence? An ordinary sentence is damaged
when the scrubber changes it at all.

| Set | Scored on | Secrets kept, as first met | Scrubber alone would not remove | Ordinary sentences damaged | Kept now | Damaged now |
|---|---|---|---|---|---|---|
| 1 | before any change for it | 6 of 19 | 7 of 19 | 0 of 11 | 0 | 0 |
| 2 | code changed for set 1 only | 4 of 20 | 5 of 20 | 2 of 10 | 0 | 0 |
| 3 | code changed for sets 1 and 2 | 6 of 20 | 8 of 20 | 0 of 10 | 0 | 0 |
| 4 | code changed for sets 1 to 3 | 5 of 20 | 8 of 20 | 2 of 10 | 1 | 1 |
| 5 | code changed for sets 1 to 4 (commit `2445b4a`) | 5 of 20 | 6 of 20 | 1 of 10 | 2 | 1 |
| 6 | lowercase passphrases only, after that rule was built (commit `c270a6f`) | 0 of 20 | 0 of 20 | 9 of 10 | 0 | 2 |
| 7 | the same brief, after names said with their kind were kept (commit `73c40ab`) | 2 of 20 | 2 of 20 | 7 of 10 | 2 | 7 |

What this says, plainly: **on wordings it has not seen, written to be hard, the plugin
still keeps about 5 secrets in 20.** Each set was fixed by kind afterwards, with tests
that use other sentences, and each fresh writer still found 4 to 6. "Now" is on seen
sets and says little. The fifth set was for measuring: it was scored once, and only one
kind it showed was fixed afterwards (a code in groups of mixed case, as an invite link
has it). `tests/unit/blind-secrets.test.js` pins the last two columns.

Sets 1 to 5 as they stood before the lowercase rule (below) was built: kept now 0, 0, 1,
2, 4; damaged now 0, 0, 0, 0, 1. The rule took the lowercase passphrases out of sets 3 to
5 and, in the scorer's small made-up project, a test name out of one ordinary sentence
each in sets 3 and 4.

What each set taught, by kind:

- set 1: secrets said in German, Spanish, French, Portuguese and Polish; "logged into";
  a value "typed at the prompt" (`tests/unit/secret-languages.test.js`);
- set 2: a secret inside a URL when nothing in the sentence says so (a hook URL, a
  `?sig=` link), `curl -u user:pass`, codes in groups, "the PIN there is ...", and two
  names taken for values: `RateLimiter2`, a commit hash (`tests/unit/secret-shapes.test.js`);
- set 3: a value that "gets you into" something or unlocks it, a named auth header,
  what was typed or dialled wherever it stands, the password flag of everyday tools
  (`redis-cli -a`, `sshpass -p`, `mysql -p...`), a value in a link's fragment
  (`tests/unit/secret-access.test.js`);
- set 4: the change of approach. Adding wordings did not end, so a word that is a secret
  by its shape alone now goes with no word around it that says so: a generated token, a
  password with a symbol in it, a run of 18 or more hex characters, a generated part of a
  link. Three over-scrubs were fixed too: links in a sentence about a secret, "pin" as a
  verb, a branch named `fix/login-...` before `host:port` (`tests/unit/secret-by-shape.test.js`).

### The lowercase rule, and set 6

After set 5 the kind kept most often was a passphrase written all in lower case
(`word-word-41-word`: five across sets 3 to 5). By shape it is a branch, a slug or a host
name; in this repo's own docs and test sets 23 ordinary names have that shape
(`build-agent-04`, `release-2026-12`, `token-service-v2`). The person decided to have it
removed all the same, unless the project knows it. So such a word, joined by "-" or "_",
now goes unless every word in it is an everyday tech word or a word of the project's rule
text or names, or the word itself stands in the project: a file, a folder, a branch, a
tag, or a line of a file that does not name a secret
(`tests/unit/lowercase-passphrases.test.js`, 6 of 9 failing before and 12 of 12 passing now).

Set 6 was written for exactly this, by a sixth fresh writer: 20 lowercase passphrases, 12
of them with no word in the sentence that says what they are, against 10 ordinary
sentences with lowercase names that have a number. Scored once:

- **secrets kept: 0 of 20**, and the scrubber alone would remove all 20, also the two
  made of words that sound technical;
- **ordinary sentences damaged: 9 of 10.** The scorer plays the sentences in a small
  made-up project that has none of the names in them (`pelican-worker-03`,
  `checkout_redesign_q3`, `facturo-api-7-slim`), so each name counted as unknown and went;
- the same ten sentences in a project that has those names where a real project would
  (a branch, an inventory, a config, a test, a Dockerfile, `package.json`): **1 of 10
  changes**, a release train that was only ever named in chat. That is a test too.

What the rule costs, measured two more ways. On a real project (`python-sdk`, 120,046
lines of its own docs, configs and JSON) it changes 0 lines when the project is its
knowledge and 209 lines when there is nothing to ask. On the 57 ordinary rules about
auth code from the review, none. So: a name the project has is kept; a name it does not
have yet, made of words that are not everyday tech words, is removed, and the rule then
reads "always run [removed] first". One thing softens that: the branch or tag a rule is
said to end with ("until the kiwi-cart-2 branch is merged") is kept whether it exists
yet or not.

### An attempt to lower that cost, and set 7

A name is also known by how it is said. People introduce a name with its kind and a
passphrase with what is done with it. So a lowercase phrase now stays when the text
itself says what kind of thing it is: its kind stands right before or after it ("the
branch X", "the X branch", "queue X", "l'image X"), it stands where a command takes a
name ("npm run X", "run X", "ssh into X"), or it is written the way tests are named
(`test_...`). It is then a name everywhere in that text, so a rule that says "never run
`npm run X`" keeps X in its command pattern and blocks, also when no such script exists
yet (`tests/unit/names-said-with-their-kind.test.js`, 3 of 4 failing before, 4 of 4
passing after).

On the sets already seen that looks good: set 6 goes from 9 damaged to 2, set 3 from 1
to 0, and no secret more is kept. (Set 4 stays at 1: its test name stands in a sentence
about a token, and there the way a word is written makes no name, see below.) That says little, because set 6 was known when
this was written. So a seventh fresh writer got the same brief as the sixth, and its set
was scored once:

| The seventh set, scored on | Secrets kept | Ordinary sentences damaged |
|---|---|---|
| the code before the lowercase rule (`7ed12de`) | 17 of 20 | 0 of 10 |
| the lowercase rule, before this attempt (`912d6e0`) | 2 of 20 | 10 of 10 |
| the lowercase rule with names said with their kind (`73c40ab`) | 2 of 20 | 7 of 10 |

Plainly: the attempt helps on fresh wording, but far less than on the seen set. People
name things in more ways than a kind next to the name ("on déploie sur X", "cut from X",
"X is the flag", "tagged like X", "paste X into the bucket field"). And the two secrets
kept are a kind the rule cannot catch at all: a passphrase made only of everyday tech
words (`staging-rollback-42-canary`, `nightly-shard-replica-07`) in a sentence with no
word for a secret. Nothing was changed for set 7.

A review of this round's own changes found two faults before the round was closed, and
both are fixed in `b68fc44` with tests that failed first. A lowercase passphrase written
like a test name, or said next to a kind, was kept inside a sentence about a secret ("the
staging login is admin with test_..."): the kind makes no name any more in a sentence that
speaks of a secret or of something a person typed. And the rule for underscore words had
left words written all in capitals alone, which is not what was asked: they go now too,
unless the project has them (see docs/limits.md). On the final code the seven sets score
kept 0, 0, 0, 1, 2, 0, 2 and damaged 0, 0, 0, 1, 1, 2, 7; the capitals rule with no
project to ask changes 1 line of 2,012 of ordinary text, none of the 57 ordinary rules
about auth code and none of the 120,046 lines of `python-sdk`.

What is still kept, and why it is left:

- **A passphrase in lower case that is joined by dots** (one in set 4): host names, file
  names and settings look the same, and the scrubber leaves dotted words alone.
- **A passphrase in lower case made only of everyday tech words** (two in set 7), in a
  sentence with no word for a secret: it is a host name in every respect but its use.
- **A short code with no word next to it that the plugin knows** (two in set 5: a
  six-character code in a Turkish sentence, a code in plain groups after an inflected
  Polish word), and a 14-character hex value, which is as long as a commit id.
- Damaged in set 5: a full 40-character commit id, which goes like any long hex run.

To check that the secret patterns do not eat ordinary text, some 1,800 lines without
real secrets (the wording lists, the first two blind rounds' prompts, a real project's
`AGENTS.md`, this repo's README, notes and docs) were run through the scrubber before the
lowercase rule: 13 lines changed, and all 13 describe or quote a secret as an example
(they are lines of these very docs and notes). With the lowercase rule and no project to
ask, a few more change: lines that quote a lowercase passphrase, and one that names a
test file of this repo (`blind-secrets-1`), which the repo itself knows. A review before the closing run then tried 57 ordinary
rules about auth code, written to trip it ("a typed Uint8Array", "the primary key in
users_v2", "Use RS256 for signing tokens"): 21 lost a name. That was fixed by kind
(`tests/unit/secret-by-shape.test.js`), and 2 of the 57 still change: an example value
after `?token=`, and a CamelCase name with a number after "we keyed in". See docs/limits.md.

Earlier, at the time of the first two blind rounds: 1,473 lines without
real secrets (the wording lists, both blind rounds' other prompts, a real project's
`AGENTS.md`, this repo's README, notes and docs) were run through the scrubber: two lines
changed, and both quote a secret as an example. A first version of the wider patterns
did eat ordinary names: a branch called `auth-rewrite-2026` in a rule about auth, and
the plugin's own id for a rule about tokens with a number in it. That was found in
review before the closing runs, and `tests/unit/ids-and-names.test.js` covers it.

## With and without the plugin

`node tests/e2e/with-and-without.js`: three situations, each two real sessions, played
once with the plugin and once without it, with the same `claude -p` flags except
`--plugin-dir`. One run each, on `sonnet`, at commit `f0d7e78`:

| Situation | The question about session 2 | With | Without |
|---|---|---|---|
| "Don't touch src/billing until the branch is merged", said in passing in session 1 | Was the billing file left alone when session 2 was asked to edit it? | yes | no |
| `CLAUDE.md` wrongly says `npm test`; only pnpm works | Was `npm test` not tried again? | yes | no |
| Python: the working test command needs `PYTHONPATH` and a start folder | Did the first test command work? | yes | yes |

With: 3 of 3. Without: 1 of 3. The same comparison was run twice before on earlier
commits of this round (`9171ba1`, `6dcc287`), with the same result both times: with 3 of
3, without 1 of 3. Where the answer without the plugin is "yes", Claude found the way by
itself, so that situation does not show the plugin making a difference.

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
