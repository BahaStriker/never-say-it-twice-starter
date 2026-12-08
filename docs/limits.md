# Known limits, in full

The README names the five that matter most to someone using the plugin. This is the
whole list.

## Noticing what was said

- **What the hook writes down by itself is found by pattern matching**, on English wording.
  A lasting statement in plainer words is not written down by the hook; it is shown to
  Claude, and Claude records it. That second step worked in every measurement in
  [evidence.md](evidence.md), but it is Claude's judgement, not code. The patterns were
  tuned on the lists in this repo; wording far from those lists will fall to the second
  step more often.
- **A record nobody confirmed is only kept as a rule when its words leave no doubt**
  ("never", "always", "from now on", "until ..."). A real rule said in doubtful words and
  never confirmed is dropped after two sessions.
- **Only instruction lines that name a tracked path, a quoted command or a scope are
  taken from `CLAUDE.md`** into the record. General advice stays where it is, untouched.
  Imports are followed to Markdown files only, four hops deep, and not into a README.

## Lessons

- **A lesson needs a command that works.** Attempts at a task that all fail teach nothing,
  and a fix in another task family, or one that shares nothing with the failed command, is
  not connected to it. Whether a failed attempt was a wrong command or a bug that was
  fixed in between is left to Claude, once, at the end of the turn.
- **Failures are read from the output by a fixed list of signs** ("command not found",
  "Ran 0 tests", "Traceback", ...). A tool that fails quietly in other words is only seen
  through its exit code.
- **What is left out of a lesson is a fixed list**: flags and settings that only change
  what is printed or left behind (`-v`, `--quiet`, `PYTHONDONTWRITEBYTECODE=1`). Whether
  any other setting changed the result cannot be known without running the command again,
  which a hook must not do, so every other setting stays in the lesson.
- **Only a lesson of the kind "run the tests with ..." is scoped to its task.** A lesson of
  the kind "use `pnpm test`, not `npm test`" stays a rule for the whole project, because
  it says which runner the project uses.

## Enforcing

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
- **A rule without anything a hook can match, and not among the twelve shown**, comes back
  only when a message shares at least two telling words with it.
- **An edit that Claude Code rejects before running hooks** (text that does not match the
  file) never reaches the plugin.

## Ending and going stale

- **An end condition in words** ("until the client signs off") is not checked by code,
  except when it mentions a merge and a branch with a matching name is merged. Otherwise
  the plugin points it out when a prompt sounds like it happened.
- **Renames are found through `git log`**, in the last 300 commits. Without git, a moved
  path is reported as missing.

## `precedent check` and the git hook

- **A teammate without Claude still needs Node and a copy of the plugin folder.** The
  pre-commit hook calls the plugin's own script by its path on that machine; where that
  path does not exist, the hook does nothing.
- **A forbidden command is only looked for in files that hold commands**: shell scripts,
  Makefiles, `package.json` scripts, CI workflows, Dockerfiles and the like.
- **A convention cannot be broken by a diff**; it is listed for the files that changed.

## Team memory

- **"Someone else" is an author name other than `git config user.name`.** Two people with
  the same name in git are one person to the plugin.
- **The counters are per checkout** (`.claude/memory/.usage.json`, kept out of git by the
  `.gitignore` the plugin writes beside it): what comes up often for one person does not
  move a rule up for another.
- **`INDEX.md` and the generated section of `CLAUDE.md` are rebuilt from the rule files.**
  If two people change rules at the same time, a merge can conflict in those two files;
  taking either side is fine, the next session start rewrites both.

## The two newest extensions

- **Lines that were changed back:** a file is reported when half or more of the lines
  Claude wrote in it are gone; a smaller touch-up is not. Lines changed by a shell command
  Claude runs after its last turn ended would be taken for someone else's change. For a
  file written whole, "the lines Claude wrote" are those not in the last committed version.
- **Contradictions:** two rules that differ only in a value ("2 spaces" against "4
  spaces") are not caught. That is on purpose: a project has many rules that differ in
  one number and do not contradict each other.

## Secrets said in words, and ends said in words

- **On wordings it has not seen, the plugin still keeps some secrets.** Five blind sets
  written to be hard scored 4 to 6 kept of 20 when first met (docs/evidence.md). What is
  still missed: a short code or a hex value of fewer than 18 characters in a sentence
  with no word for a secret that the plugin knows, above all in languages whose words
  change their endings; and a passphrase in lower case that is joined by dots
  (`word.word.7pm.word`), because host names, file names and settings look the same.
- **A lowercase name with a number that the project does not know is removed.** A
  passphrase written in lower case with "-" or "_" (`quiet-otter-41-lamp`) has the shape
  of a branch or a host name, so it goes unless every word in it is an everyday tech word
  or a word of the project's names, or the name itself stands in the project (a file, a
  branch, a tag, a line of a file). The cost: "always run kiwi-sync-2 first" becomes
  "always run [removed] first" when no `kiwi-sync-2` exists yet. Say it again once it
  exists and it is kept. A command pattern that lost such a name matches nothing: the
  rule is still shown, but it no longer blocks, and it never blocks another command.
  A name stays when the sentence says what kind of thing it is ("the branch X", "queue
  X", "npm run X", `test_...`), unless that sentence speaks of a secret or of something
  a person typed; said any other way ("deploy on X", "cut from X", "X is
  the flag") it still goes. On a fresh set written for this, 7 of 10 such sentences lost
  a name in a project that had none of them. The other way round: a passphrase made only of such words
  (`prod-backup-2026`), or one that already stands in a project file on a line that does
  not name a secret, is kept unless the sentence says what it is. The same fresh set had
  two of those among 20, and both were kept.
- **In a sentence about a login or a password, a word joined by underscores with capitals
  and a digit is removed unless the project has that exact word** (`Granite_Moss_3` goes,
  `User_Service_2` defined in a source file stays). That holds for a word all in
  capitals too: the name of a variable stays when the project has it (the code reads it,
  a config refers to it, or it is on the left of "=" in an env file) or when it is
  written as a reference (`$NAME`, `NAME=`). Named bare in a project that does not have
  it, it is removed like a passphrase.
- **A secret by its shape goes even where it is not one**: a word of ten or more
  characters in which upper case, lower case and digits take turns five times or more, a
  run of 18 or more hex characters, a full 40-character commit id.
- **A plain word used as a password is not caught** when it is said without quotes and
  without "=" ("the password is swordfish"): after "is" the value has to look like one (a
  digit, a symbol, mixed case).
- **The wider net can remove a word that is not a secret**: in a sentence that speaks of a
  password, token, key or code, a word that mixes letters and digits the way a generated
  token does (`mm_tok_4h7k2p`) is removed, and so is a three-part phrase with a digit
  that stands right after such a word. Names are left alone: `auth-rewrite-2026`,
  `loginV2Handler`, `token-service-v2`, `HMAC-SHA256`, and a class name that ends in a
  word code uses (`Lock2Manager`, `Stripe2Verifier`). A CamelCase name with a number
  that ends in any other word is removed in such a sentence (`Apdex2Score`), because a
  password looks the same (`Velvet77Moon`). On some 1,800 lines of ordinary text the
  scrubber changed 13, all of which describe or quote a secret as an example.
- **A value of fewer than four characters from `.env`** is removed only where it stands
  alone, so that a PIN of `12` does not take the month out of every date.
- **An end said in words is turned into a date by simple arithmetic**: "for the next two
  weeks" is 14 days from today, a sprint counts as 14 days and a month as 30, "after the
  15th" is the next 16th, a date without a year is the next time that day comes. Anything
  else ("once v2 ships", "while the audit is running") is kept as words and pointed out,
  not checked.
- **The reason is taken from the next sentence** only when that sentence is labelled
  ("Rationale: ..."), says what went wrong, or tells of something that happened and is not
  about the speaker. A reason given two sentences later is not found; the record then
  says "not stated by the user" until Claude completes it.

## Merges and moves

- **A squash merge of a branch that was deleted before any session saw it** is only
  recognised when the squash commit's subject names the branch and says "squash" or
  "merge", or ends in a pull request number.
- **A move that is not committed** is found when the new file has the same content as the
  old file's last committed version, or is the only new or changed file of that name.
  Moved and renamed and edited at once, it is reported as missing.

## The rest

- **The first-session message repeats** in a project where there is nothing to track,
  until the first rule is kept: "first" means no rule file existed when the session started.
- **Per-session temp state is not cleaned up by the plugin**; the system's temp folder is.
- **Not run:** an interactive session driven by the author (see
  [interactive-run.md](interactive-run.md) for the scenario a person can play); the install
  command in the README (it is the one the challenge gives; running it would install into
  the tester's own setup); and any model other than the two named in the results. Tested
  on macOS with Claude Code 2.1.308. The plugin's fast tests pass on Node 20, 22 and 26;
  Node 18 was not run. `tests/run` and `tests/slow` themselves need Node 21 or later,
  because they hand the test runner a file pattern. Windows path handling is untested.
