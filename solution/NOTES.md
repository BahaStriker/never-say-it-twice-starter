# Notes

## Platform facts

Checked on 2026-12-07 with Claude Code 2.1.308 on macOS, against the docs
(`hooks`, `memory`, `plugins-reference`, `plugins/components`, `headless`,
`permission-modes`, `plugin-evals`) and with a throwaway plugin that logged every
hook input during five `claude -p` runs. "Probe" means I saw it happen; "docs"
means the docs say so and I did not test it.

### Hook output

| What | Exact JSON | How checked |
|---|---|---|
| Add context | `{"hookSpecificOutput":{"hookEventName":"<Event>","additionalContext":"..."}}` | probe: SessionStart, UserPromptSubmit, PreToolUse |
| Deny a tool call | `{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"..."}}` | probe |
| Allow a tool call | same with `"permissionDecision":"allow"`; the reason only goes to the debug log | probe |
| Keep Claude from stopping | `{"decision":"block","reason":"..."}` on Stop | probe |

- A deny reaches Claude as an error tool result: `PreToolUse:Bash hook error: <reason>`.
  Claude read it and retried the same command, and the retry ran. The denied call is
  also listed in the final `result.permission_denials`, next to ordinary permission
  denials. So tests must look for the `[precedent]` reason, not for "a denial".
- A Stop block reaches Claude as a user message `Stop hook feedback:\n<reason>`. The next
  Stop input has `stop_hook_active: true`. Docs: after 8 blocks in a row the turn ends anyway.
- Context over 10,000 characters is moved to a file and Claude only gets a 2,000 character
  preview (docs). Keep every injected text short.
- Docs advise writing context as facts ("This repo uses pnpm"), not as orders, or Claude
  may treat it as a prompt injection.

### Hook input

- Every event: `session_id`, `transcript_path`, `cwd`, `hook_event_name`. Tool events add
  `permission_mode`, `tool_name`, `tool_input`, `tool_use_id`.
- **`cwd` follows Claude's `cd`; the `CLAUDE_PROJECT_DIR` environment variable does not.**
  After `cd src/billing`, hook input had `cwd` = `<project>/src/billing` while
  `CLAUDE_PROJECT_DIR` stayed `<project>` (probe). The record is anchored to
  `CLAUDE_PROJECT_DIR`, with the git top level of `cwd` as the fallback.
- `tool_input.file_path` for Write and Edit is always absolute. On macOS a project under
  `/tmp` arrives as `/private/tmp/...`, so compare real paths.
- **PostToolUseFailure** for a failed Bash command: no separate exit code or stderr field.
  One string, `error`: first line `Exit code N`, then stdout and stderr mixed, cut in the
  middle when long. Also `is_interrupt` and `duration_ms`. Probe:
  `"error":"Exit code 1\nls: nonexistent-dir-xyz: No such file or directory"`.
- A failed Bash command fires PostToolUseFailure only, not PostToolUse (probe).
- A call that is denied, by a hook or by permissions, fires neither (probe). So
  "This command requires approval" is never mistaken for a failed command.
- **PostToolUse** `tool_response` for Bash:
  `{"stdout","stderr","interrupted","isImage","noOutputExpected"}` (probe).
- **Stop** input: `stop_hook_active`, `last_assistant_message`, `background_tasks`, `session_crons`.
- **UserPromptSubmit** input: `prompt`. Pasted text can arrive wrapped in
  `<pasted_content id="...">` lines (docs).

### When things reach Claude

- **PreToolUse `additionalContext` arrives with the tool result, after the tool ran**
  (docs and probe). The reviewer was right. A reminder there is too late; anything Claude
  must see before acting has to be a deny.
- SessionStart context is there before the first prompt. UserPromptSubmit context arrives
  with the prompt.
- **`CLAUDE.md` is read before SessionStart hooks finish.** A line the SessionStart hook
  appended was not visible in that session (probe).
- **`CLAUDE.md` is not re-read during a session.** A line appended on the first prompt was
  still not visible on the second prompt of the same process. It was visible after
  `--resume`, which starts a new process (probe). Docs: it is also re-read after compaction.
- So an edit to `CLAUDE.md` only counts from the next session. Anything that must hold in
  the current session has to go through hook context or a deny.

### `.claude/rules/*.md` with `paths:`

- Loads when Claude uses Read, Write or Edit on a matching file, and for Bash commands
  that count as a read of one file, such as `cat` (docs). Not for other Bash commands.
- **Write to a new file does trigger it, but only after the write.** In the probe the rule
  loaded 81 ms after the Write finished. So a path rule cannot stop the first edit; the
  PreToolUse hook has to.
- The glob `src/billing/**` was reported back as `src/billing`.

### Permissions

- `claude -p` with no flags starts in Manual mode (`permissionMode: "default"`). There,
  Write, Edit, `touch` and `node -e` were all denied (probe).
- `--permission-mode acceptEdits`: Write, Edit (also of `CLAUDE.md`) and `touch` ran;
  `node -e` was still denied. With `--allowedTools "Bash"` added, `node -e` ran too
  (probe). The slow tests use `--permission-mode acceptEdits --allowedTools "Bash"`.
- **A PreToolUse `allow` runs a Bash command even with no flags** (probe). The plugin's
  recorder ran in Manual mode this way.
- **`.claude/` is a protected folder.** Claude's own Write to `.claude/rules/x.md` was
  refused in Manual mode and in acceptEdits ("which is a sensitive file"). Docs: allow
  rules don't lift this. Hooks, and a program started through Bash, can write there: the
  probe recorder wrote `.claude/memory/probe.md`. So the record and the rules files can
  only be written by hooks and by the recorder, never by Claude's Write or Edit.
- PreToolUse hooks fire before the permission check, also for calls that are then denied.

### Plugin format

- `hooks/hooks.json` needs the top-level `"hooks"` key; without it the file fails to load (docs; the probe used it).
- In a shell-form command, `${CLAUDE_PLUGIN_ROOT}` must be in double quotes (docs; the probe used it).
- Files in the plugin's `bin/` are on the PATH of Claude's Bash tool, after the user's own
  PATH. The probe ran its recorder by bare name. Hooks should still give the full path.
- Don't keep state in `${CLAUDE_PLUGIN_ROOT}`: it changes when the plugin updates (docs).
- `system/init` lists the plugin under `plugins` with `source: "<name>@inline"`, next to
  three built-in ones. `plugin_errors` is absent when there are none. In the stream,
  SessionStart hook events come before `system/init`.

### Found later, in real sessions

- **An Edit whose `old_string` does not match the file is rejected before any hook runs**
  (seen in a slow test: `tool_use_error`, no PreToolUse). A rule cannot stop what never
  reaches the hooks, and does not need to.
- **A pipe hides the exit code.** Claude often runs `npm test 2>&1 | tail -30`. When the
  tests fail, that arrives as a PostToolUse success, not as PostToolUseFailure. The plugin
  reads such a failure from the output.
- **A session that has been told a rule does not try to break it.** With the rule in the
  prompt's context, Claude declined the edit by itself; the deny only fired when the
  attempt was asked for outright. The deny is the second line of defence, not the first.

### Found on a real project

- **`AGENTS.md` and `CLAUDE.md`** (docs, `memory` page). With an `AGENTS.md` and no
  `CLAUDE.md`, Claude Code reads the `AGENTS.md`. With both, it reads only the `CLAUDE.md`,
  unless that imports the `AGENTS.md` with `@AGENTS.md`. So a plugin that creates a
  `CLAUDE.md` in an `AGENTS.md`-only project silently switches the project's own
  instructions off, unless the new file imports them.
- **`@path` imports** are expanded up to four hops deep, relative to the importing file,
  and not inside code spans or code blocks (docs). The public project I tried has a
  one-line `CLAUDE.md`, `@AGENTS.md`.
- Real instruction files wrap their bullets at 80 columns. A bullet is several lines.

### Found during the review round

- **Claude chains and pipes.** In real sessions a test run looks like
  `ls tests; python3 -m unittest discover -v -s tests 2>&1 | tail -30`, and sometimes two
  attempts share one line, separated by `echo ---`. A hook that reads only the first
  command of a line, or only the exit code, sees none of it.
- **Some tools exit 0 after doing nothing.** `python3 -m unittest discover` on Python 3.9
  prints "Ran 0 tests ... OK" and exits 0.
- **An interactive session starts with the folder-trust question,** and its default
  answer is "No, exit". A script cannot answer it for the person, so interactive runs are
  driven by hand (`docs/interactive-run.md`).
- **The `>` in `2>&1` is not a write.** Obvious, but my first matcher took any `>` in a
  command for output redirected into a file.

### `claude plugin eval`

Not used for the main tests. Each run is one session in an empty workspace, and no
project `CLAUDE.md` or `.claude/` is loaded even if a setup script writes one (docs). Our
scenarios need two sessions and the project's own `CLAUDE.md`. Worth knowing in case the
final round uses it: Bash runs in a sandbox that can only write inside the workspace, so
the recorder writes only inside the project, and per-session temp state is written by
hooks only.

## What this changed in the design

1. `CLAUDE.md` and the rules files are a record for the next session and for people.
   Within a session, the hooks carry everything: SessionStart context states what is
   active, ended and stale; PreToolUse denies.
2. Claude never writes the record with Write or Edit. It runs the recorder, which the
   PreToolUse hook allows.
3. The record a hook writes on its own must already be complete enough to score (who,
   when, quote, scope guess), in case Claude never completes it.
4. One deliberate difference from the brief I was given for the scrubber: a `.env` value
   longer than 8 characters is removed everywhere, except when its name is ordinary and
   the value is one of a short fixed list of everyday words (`production`, `development`,
   `localhost` and the like) or a path inside the project (`UPLOAD_DIR=storage/uploads`).
   Removing those would damage ordinary rules and break their globs. A value under a
   secret-looking name is always removed. In `.env` files the list of secret-looking
   names is wider than the brief's (it adds `PW`, `AUTH`, `CRED`, `SALT`, `CERT`, `SIGN`,
   `WEBHOOK`, `ACCESS`).

Changes made while building, each because a test or a real session showed the need:

5. **`applies_to` can be `task:<name>`** (tests, migrations, commits, pushes, deploys), next
   to globs and `all`. A task rule is written to no generated file, because both
   `CLAUDE.md` and a rules file would show it outside its task. The hooks bring it up when
   the prompt or the command is about that task.
6. **Two more record fields, `origin` and `origin_line`,** for a rule whose line stands in
   one of the project's own files instead of the generated section.
7. **"Breaks" and "moment" instead of deny-once-then-always for everything.** A call that
   goes against a rule (a banned path, a banned command, the command a lesson is about) is
   denied every time: as a reminder first, as a block from the second time. A call that is
   only in a rule's territory (editing in a folder with a convention, starting the task a
   rule is about) is denied once per session, and not at all if the session was already
   told the rule. Otherwise a convention would block every edit in its folder.
8. **A record left provisional is made active at the next session start,** in the user's
   own words, instead of only being shown.
9. **Only plain bans are enforced from text nobody reviewed.** A line the plugin read by
   pattern alone (an imported `CLAUDE.md` line, a provisional record) only stops a tool call
   when it plainly bans changing a named path ("Never edit X", "leave X alone") or running
   a quoted command ("Never run `git push --force`"). "Don't forget to update docs/api.md"
   is not a ban. Anything else can be made enforceable with the recorder.
10. **Importing is narrower than "every line".** Only lines that name a tracked path, a
    quoted command or a scope are taken into the record; general advice has nothing to
    check and stays where it is. Imported lines are never copied into the generated section.
11. **Lines are corrected where they stand, and not deleted on a guess.** A newer rule
    takes the place of the first line it outdates; other lines that name the outdated way
    are corrected in place (`npm run build` becomes `pnpm run build`). A line about code
    that git says was renamed gets the new path. A line about code that is simply missing
    stays and is reported as stale at every session start, and counts again when the code
    is back (a branch switch). A line is only removed when a rule recorded on purpose
    replaces it and lives elsewhere. The same line twice under one heading is kept once.
12. **"Use X, not Y" replaces lines that say to use Y without being told to,** for a rule
    from the recorder and for a lesson alike.
13. **`depends_on` only holds paths git tracks,** so a build folder that comes and goes
    cannot make a rule stale.
14. **The decision patterns from the brief were replaced.** Scored on sentences they were
    not written from, they wrote down 9 of 36 lasting rules and flagged 15 of 36 ordinary
    requests. The hook now checks, in order: is the sentence about the thing in front of
    us, does it say it lasts, is it a request for work, is it phrased as a policy. The
    lists and the scores are in `tests/phrasing/`.
15. **A second net next to the strict one.** Patterns cannot read "money is stored as
    integer cents" as a rule. So every statement that is not a question, not about the
    current task and not a plain request is shown to Claude with the prompt, with the
    command that would keep it. The hook writes nothing for these. This part does depend
    on Claude's judgement; the hook only makes sure the question is put every time.
16. **The Stop hook asks one more thing.** When a command failed and a different command
    that shares a word with it worked later in the turn, Claude is asked once whether that
    is a lesson, with the command ready. The brief's design only covered the same command
    started another way.
17. **A lesson replaces the line that names the command it failed on,** whatever the
    lesson's wording, not only when it reads "use X, not Y".
18. **A condition in words that mentions a merge is checked against the branches that
    exist now,** so "until the redesign is merged" ends even when it was said before the
    branch was created.
19. **The project's instructions are wherever Claude Code loads them from,** not only
    `CLAUDE.md`: the files it imports with `@`, and `AGENTS.md` when there is no
    `CLAUDE.md`. A `CLAUDE.md` the plugin creates next to an `AGENTS.md` imports it.
20. **A bullet wrapped over several lines is one instruction,** read whole and replaced
    whole.
21. **An imported line applies to the whole project** (that is where its file applies),
    unless it plainly bans changing a path. A word that is also a folder name only scopes
    a rule where the sentence treats it as a place.
22. **A prohibition stops every change in its folder only when it bans changing that
    folder.** "Never add a dependency to src/mcp", recorded for `src/mcp/**`, is shown
    once before the first change there instead. The recorder says which it is.

Changes made in the review round (each with a test that failed first):

23. **Failures are read from the output as well as from the exit code,** by a fixed list
    of signs, for every command that is an attempt at a task and not a look around.
24. **Commands are grouped by the task they are for** (test, build, lint, run, install,
    migrate). Attempts at one task that end in a clean success are noted as a provisional
    lesson, which Claude keeps or drops once at the end of the turn. The earlier rule
    (same thing started another way: kept without asking) stays.
25. **The command a line is "about" is its last part that is an attempt at a task,** not
    its first word. Two attempts in one line are told apart by what the output shows after
    the last failure.
26. **`unconfirmed`, a new status.** A provisional record that nobody completed becomes a
    rule by itself only when its words leave no doubt. Otherwise it is kept, shown once,
    never written out or enforced, and dropped after two sessions.
27. **One-off remarks are rejected before anything is written or shown:** "never mind",
    "always the same error", "just ... this time", an instruction for one request ("just
    tell me, don't change anything"), a symptom ("it always crashes").
28. **A bare "don't ..." is written down by the hook only when a place, an end or a reason
    anchors it;** otherwise Claude is shown it.
29. **The hook guesses the why** from the sentence, and writes "not stated by the user"
    when there is none.
30. **A folder named with its parent is scoped to the folder only.**
31. **`said_by` carries the name git has,** and `date` the time in UTC to the minute. The
    generated line ends with both, in square brackets.
32. **What a rule outdates is read from the user's own words as well as from the rule,**
    and from "do not use X", "stop using X", "X is deprecated", so a reworded rule still
    replaces the line it contradicts.
33. **The check "all, but the quote names a path" does not apply to lessons:** a file in
    the failed command is not where the lesson applies.
34. **Two extensions:** `precedent why <path>`, and a count of sessions in which a rule did not
    come up, with a pointer in the summary after 20.
35. **A lesson that only changes how a command is started** ("use `uv run pytest`, not
    `pytest`") concerns a written line only where a command starts with the old way, and
    corrects that line where it stands. Found on the public Python repo, whose own file
    names `pytest` in five lines that are right as they are.
36. **A lesson is about the command, not the file it was run on:** shared trailing paths
    and options are left out, `uv run`, `poetry run`, `bundle exec` and the like count as
    ways of starting a command, and several failed ways with one fix make one lesson.
37. **A lesson the project's own files already state is not written out again.** It stays
    in the record and in force.
38. **The files stay short on a long project.** At most twelve rules for the whole project
    are written into `CLAUDE.md` and told at session start: those that block, then those
    broken before, then those that come up most, then the newest. The rest are one line
    with their number. They are enforced all the same: a rule with a trigger stops the
    action where it applies, and a rule without one comes back with a message that is
    about what it is about (closest fit first, eight at most). How often a rule came up
    is counted in `.claude/memory/.usage.json`, not in the rule's own file, so that a
    rule file changes only when the rule does. Rules for a folder share one rules file
    per folder.
39. **`.claude/memory/INDEX.md` is the whole record on one page:** rules in force first
    (status, rule, why, who and when, their words, where, until when, how enforced), then
    what ended, went stale or was replaced, each with its reason. It is rewritten at the
    end of every hook and every `precedent` command in which a rule file was written or
    removed, through the same scrubbing write as everything else.
40. **A lesson about how a task runs keeps what made the difference, and belongs to the
    task.** Output piping, flags and settings that only change what is printed or left
    behind (`-v`, `PYTHONDONTWRITEBYTECODE=1`) are left out. When the working command is a
    failed one with things added, the why names them: "Needs `PYTHONPATH=src` and `-s
    tests`: without them, ... fails here with ...". Its scope is the task (`task:tests`),
    so it is not written into CLAUDE.md or told at every session start; it comes back
    with a message about that task, and before the first other command for that task. The
    ways known to fail are stopped every time; the recommended command never is (also
    when it is a failed one with more behind it). Whether a setting changed the result
    cannot be known without running the command again, which a hook must not do, so the
    settings left out are a fixed list of ones that never do. A lesson of the kind "use
    `pnpm test`, not `npm test`" (the same thing started another way) stays a rule for
    the whole project: it says which runner the project uses.
41. **The plugin is called Precedent.** Its command is `precedent` (on Claude's PATH from
    the plugin's `bin/`), its messages are tagged `[precedent]`, the generated section of
    CLAUDE.md stands between `<!-- precedent:start -->` and `<!-- precedent:end -->`, the
    rules files are `.claude/rules/precedent-*.md`, and the test settings are
    `PRECEDENT_E2E_MODEL` and `PRECEDENT_RETIRE_AFTER`. Earlier notes and work-log
    entries use the old names (`nsit`, never-say-it-twice).
42. **Commands for a person:** `/precedent:remember <text>`, `/precedent:rules`,
    `/precedent:why <path>`, `/precedent:end <id> [reason]`, `/precedent:forget <id>`.
    Verified in a real session: the UserPromptSubmit hook fires for a typed plugin command
    and receives it as typed. So the hook carries the command out itself, in code, with
    the person's words exactly as typed (no shell quoting, no model in between), and hands
    Claude the result to show. The skill of the same name (`disable-model-invocation`, so
    only a person starts it) says that, and how to do it by hand if no hook ran. The same
    commands exist on the command line: `precedent remember "..."`, `precedent rules`.
43. **The first session in a project tells the person** (hook `systemMessage`, three
    lines) which instruction files were read, how many lines are now tracked, that the
    files were not changed, and names `/precedent:rules`. "First" means no rule file
    existed when the session started, so a project with nothing to track is told again
    until its first rule is kept.
44. **`precedent check` holds what is staged, or any diff, against the rules, outside
    Claude.** A rule that bans changing a folder is broken by any change there; a rule
    recognised by text, by an added line with that text; a rule recognised by a command,
    by that command added to a script, a Makefile, a package.json script or a CI
    workflow. It prints the rule, its why and who said it, and exits 1. It writes
    nothing: no counter, no status. A rule whose end condition is met is not held against
    anyone. `precedent install-git-hook` makes it a pre-commit hook, only on request (the
    plugin never approves that command for Claude by itself), and never over an existing
    hook: then it prints the line to add. A teammate without Claude needs Node and a copy
    of the plugin folder to run either.
45. **Team memory through git.** A rule file changes only when the rule does: what this
    checkout counts (how often a rule came up, how many sessions it has not, the commit
    the last session started at) is in `.claude/memory/.usage.json`, and a `.gitignore`
    in that folder keeps it out of git. So a team can commit `.claude/memory/` and never
    conflict on a counter. Rules that arrive with a pull are announced once, at the next
    session start, in one line to the person and to Claude ("Since your last session
    here, git brought in 2 new rules from Sam Lee (...)"): commits between the commit the
    last session started at and the current one, by another author than `git config
    user.name`, that add, change or remove a rule file. INDEX.md is rebuilt at every
    session start, so it is right after a pull too. The commit id is kept as 16
    characters: the scrubber takes a full 40-character id for a secret and removes it.
46. **Extension: lines Claude wrote that were changed back.** PostToolUse now also runs
    for Edit, Write, MultiEdit and NotebookEdit (verified in a real session) and notes
    the lines the edit added: as 12-character hashes, never as text, in this checkout's
    `.usage.json`. Stop brings the note in line with the files as Claude left them, so
    what Claude undid itself, a formatter or a checkout it ran, does not count. At the
    next session start a file in which half or more of those lines are gone is reported
    once, to Claude and to the person, with what git knows: the commit that took them out
    and its author (a teammate is named), or that the change is not committed, or that
    the lines never reached a commit. Claude is told to carry on and ask once, at the end
    of its reply, whether a rule is behind it. Not reported: another branch than the one
    the lines were written on (the note is kept), a renamed file whose lines stand (git's
    rename is followed), files the plugin rewrites itself, anything under `.claude/`.
    For a Write, "added" means not in the committed version of the file, because the
    hook runs after the file was overwritten.
47. **Extension: a new rule that contradicts an active one** is said when it is saved
    (`precedent record`, `precedent remember`, `/precedent:remember`, the provisional
    record a hook writes, a rule promoted at session start, a rule that arrives through
    git), with the older rule and who said it, and Claude asks which one wins. The new
    rule is not held back, because in a session nobody answers it would be lost: both
    stay in force, and the newer one carries `contradicts: [id]`, shown in its file, in
    INDEX.md and in one line at session start until it is settled. Three ways to settle:
    `--supersedes <old>` (the new one wins), `precedent forget <new>` (the old one wins),
    `--both-stand` (remembered as `stands_with`, so the pair is not raised again). Only
    what code can check exactly counts: a command one rule tells to run matches the
    pattern by which the other stops commands; one tells to add or change things in a
    folder the other freezes; one bans by name what the other tells to use; or the two
    say the opposite in nearly the same words (three shared words, three quarters of
    the shorter rule). Rules for different folders or tasks never contradict. Checked
    for false alarms on the 100-rule fixture, the wording corpus and the public Python
    repo's record: none. A CLAUDE.md line that a new rule outdates is still replaced
    where it stands; that is not a contradiction.
48. **A lesson is enforced by what failed, not by how its rule is worded.** The command a
    lesson recommends is the first one it quotes that its own pattern for the failing
    ways does not match, so "do not run `a`; run `b`" works as well as "run `b`". The
    failing ways are checked first. A lesson whose pattern is only the task's own generic
    one knows no failing way and is a reminder, never a ban. Scoping a rule again without
    a folder keeps the pattern it was recognised by. Command patterns end at a space, the
    end of the line, or where the shell starts something else (`cmd; next`, `cmd|tail`).
49. **What a hook hands to Claude is cut off at 10,000 characters** (hooks reference). A
    long answer to a typed command, such as `/precedent:rules` on a hundred rules, ends
    at the last whole entry that fits and says where the rest is.
50. **Notes about lines Claude wrote are settled at the end of every turn for the whole
    branch**, not only for the session that wrote them: a formatter or a checkout Claude
    runs in a later session is then never taken for someone else's change. What someone
    changed between sessions was already reported when the session started.
51. **A secret said in words is removed by the word before it.** "The staging password,
    it is Hunter-Blue-88 by the way" has no shape to go by. After `password`, `passwd`,
    `passphrase`, `pin`, `token`, `api key`, `key`, `secret`, `credential(s)` or `auth`,
    the value that follows "is", "was", "it is", "it's", "=" or ":" is removed, and so
    is the value in "X as the password". Only the value goes. After "is", "was" and ":"
    it must look like a value (a digit, a symbol, mixed case, or quotes), so "the token
    is expired" and "the API key rotation runs on Fridays" stay as written. In `.env`,
    a name with PIN as a word of its own counts as a secret (PWD, AUTH, CRED and CERT
    already did), and under such a name every value is removed, however short; one of
    fewer than four characters only where it stands alone, so a PIN of "12" does not take
    the month out of dates. An id is a file name: `record.write` makes a new one from the
    scrubbed rule when scrubbing would change the id, or when it names a secret's kind
    followed by something with a digit ("door-pin-4821").
52. **The recorder works out what a rule refers to** when `--depends-on` is not given: the
    paths named in `--rule`, `--source` and `--applies-to` that exist in the project and
    are tracked, and the commands the rule quotes, as the prompt hook does for a rule
    said in passing. For a new record, and for one completed with `--id` whose
    `depends_on` is still empty. Without it a rule Claude recorded directly could never
    go stale. Not for a lesson: a file in the command that failed is not what the lesson
    depends on. What a rule refers to is not where it applies: the scope stays as given.
53. **A squash merge ends a "until branch X is merged" rule.** A branch whose tip is not
    part of the current branch also counts as merged when every file it changed has, on
    the current branch, the content it has at the branch tip (a squash), or when `git
    cherry` finds a commit with the same patch here for each of its commits
    (cherry-picked, or rebased and merged). A branch that is only partly applied stays
    not merged. For a branch that was deleted, a commit whose subject names it and says
    "squash" or "merge", or ends in a pull request number, counts too, next to merge
    commits and the reflog. Without git, or with a missing ref, the answer is "not merged".
54. **A move that is not committed is found in the working tree.** When git's history has
    no rename for a missing path, the new place is looked for among the files that are new
    or changed (`git status`): a staged rename says it outright; otherwise a file with
    the same content as the old file's last committed version; failing that, the only new
    or changed file of the same name. For a folder, the first of its files that is found
    this way gives the new folder. A file of that name that was always there is not a new
    place, and two candidates are none. It is reported as "moved to X", like a rename.
55. **Compaction.** Recorded from a real session: after `/compact`, SessionStart fires
    with `source: "compact"`, in the same session id (with `--continue` a `resume` start
    comes first). The hook then tells the rules for the whole project again and resets
    what the session "was shown", so a folder rule is shown again before the next edit
    there. It does not treat it as a new session: provisional records, the counters and
    the failed-command window stay as they are, and the record waiting to be completed at
    the end of the running turn is still asked about at Stop (it used to be dropped).
56. **Blind rounds** (`tests/phrasing/blind-*.txt`, scored offline by
    `tests/phrasing/blind.js`): prompts written by a fresh subagent that was given only
    the six jobs and a project layout. What round 1 changed, by kind and not by sentence:
    - **An end in words** is read from "once X ... we can drop it", "while X is running",
      "for this sprint", "for the next two weeks" (a date), "lifts after the 15th" (a
      date), and from the sentence after the rule when that sentence says when it ends.
      "Once" and "after" count only next to a word that says the rule is then over, so
      "run lint after the build" has no end.
    - **About now, not a rule:** "don't touch that line, just ...", "from now on down to
      line 80 ..., finish it", "I can never remember ...".
    - **Rules said in more ways:** a label with an adjective ("House rule:"), "we dont use
      X anymore", "one thing for the future: ...", a rule for a stretch of time.
    - **The reason without "because":** the clause after a comma, a spaced hyphen or a
      colon that states something next to a clause that instructs; "X belongs to the
      platform team"; or the next sentence when it says what went wrong ("we lost a week
      of work that way"). A clause that only says when ("while the audit is running") is
      not a reason.
    - **Secrets:** "as the passphrase ... I used X", and, in any sentence that speaks of
      a password, token, key and the like, a word that looks made up (letters and digits
      with two digits and three parts, or mixed case with a digit, or a part mixing
      letters and digits). Not paths, files, versions, dates, all-capitals names or
      well-known names with a number.
57. **What blind round 2 changed**, again by kind: a secret that is typed or entered
    ("typed 8842 for the terminal pin"), codes (recovery, backup, one-time, door), an
    all-capitals code that keeps switching between letters and digits, and a made-up word
    with a symbol in it; an end with a version number ("until 4.2 has shipped" is a tag)
    or a date in words ("through 15 January 2027"); "from now on in this PR" is about the
    PR; "we dont <verb> ... anymore"; "as a general rule"; "X need sign-off / review";
    a bare "stop doing X" becomes a rule when the next sentence says what went wrong; the
    reason is also taken from a following "Rationale: ..." or from a following sentence
    that tells of something that happened; a label before a colon ("Decision for the
    record:") is not a clause of the rule. A rule may stand before a question in the same
    prompt: only the sentence that is a question is skipped, not the whole prompt.
58. **Names are not secrets, and ids must come through the scrubber untouched.** The
    first version of the wider net (note 56) took "two digits and three parts" for made
    up, which also fits `auth-rewrite-2026` and the plugin's own ids: a rule about tokens
    with a number in it got `id: [removed]`. Now the net looks at how letters and digits
    mix: a symbol inside the word, a part that switches between letters and digits at
    least twice, an unbroken word that switches three times, or all capitals of eight or
    more that switch three times. A three-part phrase with a digit counts only right
    after the secret word ("the admin password Quartz-Finch-73"). `record.write` asks the
    scrubber whether it would touch an id and only then makes a new one, so an id that is
    fine never changes; an id given by hand is refused only when it names a kind of
    secret followed by what looks like its value.
59. **A line of the project's own is rewritten to a new path only for a committed move.**
    For a move that is not committed the rule says "moved to X" and the line stays; when
    the move is undone, the rule counts again and the file was never touched.
60. **The parts of a URL value are secrets on their own.** From every value in the
    project's `.env` files and in the process's environment: the password in
    a URL of the form scheme, `://`, `user:pass`, `@host` (and the user when it is longer than three characters and
    not an everyday account name such as admin or app), the key of a DSN
    (`https://<key>@host`), the value of a query parameter of a URL named like a secret,
    each also in its percent-decoded form, and the second half of a bare `user:pass`
    pair. The pair rule applies to `.env` files, and in the environment only under a name
    that says so (AUTH, CRED, LOGIN, BASIC): on this machine it otherwise took a
    timestamp and a list of text-encoding flags for credentials.
61. **A secret anywhere in a sentence that is about one.** A sentence is about a secret
    when it speaks of a password, passphrase, pin, token, key, secret, credentials, creds,
    pw, pwd, dsn, a code (recovery, access, ...), of logging or signing in, of a "pass"
    as a noun, of a webhook or of a connection string. In such a sentence every word that
    looks like a value goes, wherever it stands. A value is six characters or more and
    has a symbol inside it or mixes letters and digits; it is not all lower case (an
    identifier, a branch, a slug) and not all capitals (HMAC-SHA256, PR-4521) unless
    letters and digits switch as in a generated token; joined words need two words before
    their number (Orchid-Lamp-404, not Release-2026); in a CamelCase word the digits must
    not belong to a name (Velvet77Moon, not loginV2Handler, Http2Server, Node18). A word
    that the project's own rule text in `.claude/` already uses is a name. "creds are
    admin / X" and "login is root:X" are pairs: the second half goes whatever it looks
    like, the first stays when it is an everyday account name. In `NAME=value` the name
    stays and the value is what is looked at.
62. **A webhook URL is a secret as a whole.** Slack (`hooks.slack.com/services/...`),
    Discord (`.../api/webhooks/...`) and Teams (`*.webhook.office.com/...`) webhook URLs
    are removed wherever they stand. Any other URL with a part of twenty or more mixed
    letters and digits in its path or query is removed as a whole when the sentence is
    about a secret (a signed link, a hook of some other service). What ends the sentence
    after the URL stays.
63. **The last check, and remembering what was removed.** `safeWrite()` looks once more,
    right before writing, at the text as it will be written and at the file's name: for
    every known secret (`.env` values and their URL parts) and for everything removed
    earlier. A file is never named after a secret. "Earlier" has two parts. In the same
    process the scrubber keeps the removed values in memory and takes them out of every
    later text. For later processes it keeps a 16-character hash of each (and of its
    lower-case form, because ids are lower case) under `removed` in the checkout's
    `.usage.json`; any later word, part of a URL or run of parts of a joined word whose
    hash is in that list is removed. Why it is needed: a value is often removed because
    of the sentence it stands in ("log in with X"), and Claude, which read the prompt, may
    complete the record in other words ("keep X out of scripts"). Only values with a digit
    or a symbol are remembered, never an ordinary word, so an over-scrubbed "true" in
    `auth=true` does not take "true" out of every later sentence. The hashes are of
    short, sometimes guessable values and are not salted per project: they are a net
    against repetition, not a way to store secrets, and the file stays out of git.
64. **Blind rounds on secrets** (`tests/phrasing/blind-secrets-*.txt`, scored by
    `tests/phrasing/blind-secrets.js`). What the first set changed, by kind: secret words
    in other languages count as context ("das Passwort lautet ...", "la contraseña es
    ...", "le mot de passe est ...", "a senha é ...", "hasło to ..."), as whole words
    only; "logged into" and "signed into" count like "logged in"; and a word that looks
    like a value is removed after "typed", "entered" or "pasted", whatever the sentence
    is about. In the files "(at)" stands for the "@" of a URL with credentials.
65. **What the second secret-only set changed**, by kind. A secret inside a URL goes
    whatever the sentence is about: the value of a query parameter named like a secret
    (`sig`, `token`, `key`, ...), a hook URL with a made-up part, a path part of sixteen
    characters or more that mixes cases and digits like a generated token. A secret in a
    pasted command or header goes: `curl -u user:pass`, `--password value`,
    `--token=value`, `X-Api-Key: value`; a reference to a variable (`$DB_PASSWORD`) is
    not a value, here or after `NAME=`. A code written in three or more groups of
    capitals and digits goes (a recovery code, a licence key). "The PIN there is X" is
    read like "the PIN is X". "Code" in Italian, Spanish, Portuguese and Polish counts as
    context. And three kinds of names are left alone that the wider net had taken for
    values: a class name with one digit at the end (`RateLimiter2`), a short commit hash,
    and what follows `$`. A UUID is still removed, as before: many API keys are UUIDs.
66. **What the third secret-only set changed**, by kind. A sentence is also about a
    secret when it says that something gets someone in or unlocks, or names an
    authentication header. What was typed, entered, keyed in, punched in or dialled goes
    wherever it stands in that sentence; the word right after the verb goes even when it
    is written all in lower case or in capitals (and after a few such verbs in other
    languages). The password flag of everyday tools goes: `redis-cli -a`, `sshpass -p`,
    `mysql -p...`, `docker login -p`. In a link, a made-up value goes under any
    parameter name, in the query or the fragment.
67. **A secret by its shape alone.** Four sets by four writers each scored 4 to 6 kept
    of 20 when first met: every fresh writer brought sentences with no word in them that
    says "secret", and adding wordings does not end. So some shapes now go wherever they
    stand (`secretsByShape`): a generated token (ten or more characters, upper case,
    lower case and digits taking turns five times or more), a password with a symbol
    inside it plus upper case, lower case and a digit, a run of eighteen or more hex
    characters, a code in groups of mixed case, a generated part in the path of a link.
    Names do not have these shapes (`Int32Array`, `Argon2idHasher`, `X509v3Cert`,
    `a+b`, a commit of up to 16 characters). The context words stay for the weak shapes.
    Links without credentials are left alone by the word scan; "pin" is a verb in "pin
    grpcio to 1.68.1"; a branch named `fix/login-...` before `host:port` is not a pair.
68. **What is not caught, and was told to the person**: a passphrase written all in
    lower case (`word-word-41-word`). By shape it is a branch or a host name, and their
    rule for the scrubber says to keep all-lowercase identifiers. The one way to catch
    it would be to remove such a word unless the project's files or branches contain
    its parts. That is not built: it would be a new mechanism, and theirs to decide.
69. **Everyday words are not triggers** (found in review after note 67, before the closing
    run). "Typed", "entered", "key in", "dial" and "unlocked" are ordinary in programming:
    "a typed Uint8Array", "the primary key in users_v2", "values entered by the user".
    They count only where a person did it ("I typed", "you punch in", or the verb at the
    start of the sentence or clause), and "unlocks" only with what it unlocks with. In a
    sentence about a secret, three kinds of names are no longer taken for values: a class
    name that ends in a word code uses (`Lock2Manager`, `Stripe2Verifier`; not "Login",
    "Admin" or "Test", which end passwords), the name of an algorithm after "use ... for"
    (`RS256`, `Ed25519`), and a key pattern with placeholders (`sess:{userId}:{deviceId}`).
    A password of two words and a number (`Velvet77Moon`) still goes.
70. **A passphrase in lower case goes unless the project knows it** (the person decided
    this after note 68: "Build it"). A word written all in lower case, two words or more
    and a number joined by "-" or "_" (`marble-comet-58`), has the shape of a branch or a
    host name, so shape cannot decide. It goes unless it is known: every word in it is an
    everyday tech word (a fixed list in `scrub.js`: prod, build, agent, west, alpine,
    release, the small words slugs are joined with), a word of the project's rule text,
    or a word of its file, folder, branch and tag names; or the word itself stands in the
    record, is a file, folder, branch or tag, or stands in one of the project's files on
    a line that does not name a secret (`POSTGRES_PASSWORD: marble-comet-58` teaches
    nothing; neither does a file named like a secret). The project is asked only when the
    cheap checks do not settle it: names through `git ls-files -co --exclude-standard`
    (or a walk), then file contents in sorted order within a budget (2,000 files, 256 KB
    a file, 8 MB in all); over the budget counts as unknown. Nothing of it is written
    anywhere, and the lookup never throws.
    What had to change with it:
    - one verdict on every path: `safeWrite`, `scrubberFor`, `record.safeId` and
      `wouldBeRemoved` all pass the same knowledge (`projectWords`, which now carries the
      project's folder and takes every lowercase phrase already in the record as known);
    - ids: an id is made of the words of its rule, so those words are known when the id
      is judged, and so are other forms of them in an id given by hand ("rotation" for
      "rotate"); inside its own file a record's id is known, and so is any word that is
      the name of a record file. An id given by hand that holds a passphrase is not taken;
    - remembering: of a removed phrase only the whole is remembered, never its parts
      ("kettle-2027"), and never a date ("2026-12"); and a phrase that is known by now
      (the branch exists, the script was added) is no longer removed because it once was.
    Left alone on purpose: words joined by dots (host names, file names, settings).
    The cost: a name with a number that the project does not have yet, made of words
    that are not everyday tech words, is removed ("always run [removed] first").
71. **A pattern that lost a part matches nothing.** Found while checking note 70 through
    the hooks: a name removed from a `command_regex` leaves "[removed]", which a regular
    expression reads as "one of the letters r, e, m, o, v, d", so `npm run d` was stopped
    by a rule about another command. Every place that turns a stored pattern into a
    regular expression (`match.js`, `check.js`, `lessons.js`, the prompt hook) now treats
    a pattern with the mark in it as matching nothing. The rule stops enforcing, which is
    the stated cost of an unknown name; it never misfires. With a name the project has,
    the pattern keeps the name and the command is stopped (both are tests).
72. **A word joined by underscores, in a sentence about a secret** (a leak found on
    `60d7d93`: "the SFTP login is deploy@files.acme.test with Granite_Moss_3"). The rule
    that a word with one digit at its very end is a class name (`RateLimiter2`) also
    covered words joined by "_" or "-". It now holds for one unbroken word only. A word
    joined by underscores with capitals and a digit is then a value in such a sentence,
    unless that exact word is a file or a folder of the project or stands in one of its
    files on a line that does not name a secret (`knownHere`, the same lookup as note
    70): `User_Service_2` defined in a source file stays. A word all in capitals goes by
    the same rule (the first version left those alone, which was not what was asked):
    the name of a variable stays when the project has it, where the code reads it, where
    a config refers to it, or on the left of "=" in an env file (only names are read
    there), or when it is written as a reference (`$NAME`, `${NAME}`, `NAME=`).
73. **A name said with its kind** (an attempt to lower the cost of note 70). A lowercase
    phrase stays when the text says what kind of thing it is: the kind right before or
    after it, a command that takes a name before it, or the `test_` way of naming. It is
    then a name everywhere in that text, the rule's pattern included, and the recorder
    tells the scrubber what the rule's own text names. Not kinds: key, pass, account,
    user, network; nothing joined by "is". Measured on a fresh set: ordinary sentences
    damaged 7 of 10 (10 of 10 without it), secrets kept 2 of 20 either way, both made
    only of everyday tech words. So it helps, and it does not solve it. Not in a
    sentence that speaks of a secret or of something a person typed: there the first
    version kept "the login is admin with test_falcon_22_drift".
