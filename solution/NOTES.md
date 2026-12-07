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
  denials. So tests must look for the `[nsit]` reason, not for "a denial".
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
   the value is a single plain word (`production`, `development`, `localhost`). Removing
   those would damage ordinary rules such as "never migrate production". A value under a
   secret-looking name is always removed, plain word or not.
