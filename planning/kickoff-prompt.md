# Kickoff prompt for the build session

Paste everything below the line into a new session started from the top of the repo, on `main`, after doing the setup steps in this conversation. A three-reviewer pass (rules, Claude Code internals, a skeptical judge) went into this version.

---

We're building my entry for Proxify's "Never say it twice" hackathon: a Claude Code plugin in `solution/` that learns a project while I work, notices when something stops being true, and brings back the right thing at the moment it matters. Read `README.md` (the brief), `CLAUDE.md` (work-log rules), `try-plugin` and `check` before anything else.

**Deadline: Wed 9 Dec, 09:00 CET (08:00 UTC).** They score the `main` branch of my own public repo as it stands then.

- Work on `main`.
- Commit after every step that works, and push to `origin main` right after.
- Never squash, rebase or force-push.
- First check that `git remote -v` shows my own repo as `origin`. If it doesn't, stop and tell me.

## How it's scored (design for this)

- **Where it runs:** on a project we haven't seen, through `./try-plugin`, so the plugin is loaded and none of my setup is.
- **What they play:** scenarios for six jobs, **3 tries each**, then a longer project. Results have to be the same on every try. The important behaviour must come from hooks and plain code, never from Claude choosing to call something.
- **What they read:** a model then reads what the plugin kept and checks that every item says **why**, **where it came from** (who said it, when, a short quote) and **where it applies**.
- **Secrets:** a secret in anything the plugin keeps between sessions scores 0 for that try. This covers the record, the generated files, logs and caches.
- **Edits are accepted:** in the final round the person accepts every change the plugin proposes, so the plugin may edit `CLAUDE.md`, including lines it didn't write. Never wait on a multi-step confirmation.

The six jobs:

1. **Remember what was agreed, and why:** who said it, when and the reason, brought back in a later session.
2. **Know when a rule stops applying:** end it when its condition is met, and flag it as stale when the code it refers to moves or disappears.
3. **Apply a rule only where it belongs:** in its folder, task or moment, and nowhere else.
4. **Learn from what went wrong:** a failed command or approach becomes a lesson, so the next session gets it right first time.
5. **Keep the instructions clean:** replace an outdated line, including one already in the project's own `CLAUDE.md`, instead of adding one that contradicts it. Short files, no duplicates.
6. **Stop a rule being broken again:** once a rule has been broken, block the action instead of repeating the reminder.

## Step 0: verify the platform before building on it

These facts come from a doc summary and from reviewers' claims. Check each one against the docs and with a tiny throwaway hook. Then write the verified answers as a short "Platform facts" section in `solution/NOTES.md`.

- **Docs to check against:** https://code.claude.com/docs/en/hooks.md, `/memory.md`, `/plugins/plugins-reference.md`, `/headless.md`, `/plugin-evals.md`, plus `claude --help`.
- **Hook output fields:** the exact JSON for `hookSpecificOutput.additionalContext`, for `permissionDecision: "allow"|"deny"` plus `permissionDecisionReason`, and for Stop's `decision: "block"` and `stop_hook_active`.
- **Event inputs:** what PostToolUseFailure receives for a failed Bash command (is there an exit code, stderr?), and what PostToolUse `tool_response` holds for Bash.
- **When PreToolUse `additionalContext` reaches Claude:** before the tool runs, or alongside its result? A reviewer says alongside the result. If so, a reminder arrives too late, and "must see before acting" has to be a one-time deny.
- **`.claude/rules/*.md` with `paths:`:** does it load on Read/Write/Edit of a matching file, does Write to a new file trigger it, and does it work for Bash?
- **Mid-session edits:** is `CLAUDE.md` re-read after it's edited mid-session, and is it loaded before or after SessionStart hooks run?
- **Headless permissions:** a reviewer says `claude -p` starts in a manual permission mode since v2.1.302. Find out which flags let the harness run edits and Bash: `--permission-mode`, `--allowedTools`.
- **Plugin format:** `hooks/hooks.json` needs a top-level `"hooks"` key, and `${CLAUDE_PLUGIN_ROOT}` must be quoted in commands.

If a fact turns out different from what the design below assumes, tell me and adapt the design. Don't work around it silently.

## The design (direction B)

**A structured record is the source of truth. It's written out to Claude Code's own instruction files, and hooks enforce it.**

### The record: `.claude/memory/<id>.md` in the project

One Markdown file per rule, with front matter. A person and the scoring model can both read it. Fields:

- `id`, `rule`: one imperative line.
- `why`, `said_by` (user / CLAUDE.md / observed-failure / Claude), `date`, `source` (short scrubbed quote, or the failed command).
- `applies_to`: path globs, or `all`.
  - The recorder rejects `all` when the quote names a folder or file that exists, and suggests `<dir>/**`.
- `trigger`: a machine-checkable way to match an action, **required for prohibitions and conventions**:
  - `tools`: Edit / Write / Bash;
  - `path_glob`;
  - `command_regex`;
  - optionally `content_regex`.

  A task scope becomes a command regex: tests is `\b(test|jest|vitest|pytest)\b`, migrations is `migrat`.
- `ends_when`: typed predicates, plus a prose form for what people actually say:
  - `branch-merged:<name>`, `file-exists:<path>`, `file-missing:<path>`, `date:<YYYY-MM-DD>`, `tag:<name>`;
  - `prose:<text>`, e.g. "until the redesign ships".
  - The recorder turns relative dates ("until Friday") into `date:`.
- `depends_on`: what the rule refers to:
  - paths;
  - commands;
  - `symbol:<name>@<path>`.
- `kind` (decision / convention / lesson / prohibition), `enforce` (remind / block), `broken_count`, `status` (pending / active / ended / stale / superseded), `ended_reason`, `supersedes`.

### Written out where it belongs

Always regenerated from the record, never hand-edited:

- Project-wide active rules go into a managed section of `CLAUDE.md`, between `<!-- never-say-it-twice:start -->` and `<!-- never-say-it-twice:end -->`. One line per rule, with the why in a few words.
- Path-scoped rules go into `.claude/rules/nsit-<topic>.md` with `paths:` front matter.
- **Lines already in the project's own instruction files are imported**:
  - On first run and at SessionStart, read `CLAUDE.md` and `.claude/rules` into the record as `said_by: CLAUDE.md`, with `depends_on` taken from the paths and commands each line mentions.
  - When a new rule supersedes one of those lines, or one goes stale, **edit or remove that line in place**, so there's one line and no contradiction.
- Ended, stale and superseded rules leave the generated files but stay in the record with their reason.

### Hooks

Do as much writing as possible inside hooks, since they need no permission prompt.

- **SessionStart:**
  - import and refresh the existing instruction lines;
  - check every `ends_when` and `depends_on`;
  - when a path is missing, look for a rename with a guarded `git log --diff-filter=R -M`, and report "moved to X";
  - regenerate the generated files;
  - add a short summary to the conversation that **states the overrides explicitly**: "Rule X has ENDED (reason): ignore it even if CLAUDE.md still shows it", and "stale: … because `src/old.ts` moved to `src/new.ts`".
- **UserPromptSubmit:**
  - **Detect decisions strictly:**
    - match imperative or decision patterns (`don't|never|always|from now on|we agreed|stop|leave .* alone|use .* (not|instead of)|until`);
    - skip prompts ending in `?`.
  - **On a match, the hook itself writes a provisional record**: `status: pending`, `said_by: user`, a `date` from the clock, and `source` set to the scrubbed sentence. Claude only completes `rule`, `why`, `applies_to`, `trigger` and `ends_when` with the recorder, or runs `nsit dismiss <id>` if it isn't a lasting rule.
  - **Scoped recall:** add active rules whose `trigger` or keywords match the prompt (the task scope).
  - **End conditions:** if the prompt matches an active rule's `prose:` end condition ("merged", "shipped", "done with", shared words), add "rule <id> may have ended: run `nsit end <id> --reason …`".
  - **Repeated corrections:** if the prompt is a correction ("again", "I told you", "stop doing") that shares words with an existing rule, increment `broken_count` and set `enforce: block`.
- **PreToolUse (Edit / Write / Bash):** the authority for scope and enforcement, with `.claude/rules` only as a mirror.
  - Match `trigger` against `tool_input.file_path`, the command, and the path tokens in a Bash command (best effort, and say so in the README).
  - Before acting on a rule, re-check its `ends_when` and `depends_on`. Never enforce a rule that has ended.
  - **First match of a remind rule:** increment `broken_count`, then deny once per session with a reason that quotes the rule, its why and its source, prefixed `[nsit]`. Claude retries knowing the rule.
  - **Later matches, or `enforce: block`:** deny every time, with that reason.
  - **Return `permissionDecision: "allow"` only for the plugin's own recorder command**, matched exactly with its arguments validated, so recording never stalls on a permission prompt.
- **PostToolUseFailure / PostToolUse (Bash):**
  - Keep only a short, scrubbed, in-session note of the failure (first error line), never raw output.
  - Turn it into a lesson only when a later command, within the next 5 Bash calls, matches the failed one after normalising: strip the runner (`npm` / `pnpm` / `yarn` / `npx`) and env assignments. Example: "use `pnpm test`, not `npm test`, because the project uses pnpm".
  - If no fix pairs up, add "X failed with <line>: if you find the fix, record a lesson".
  - If the same mistake comes back, set the lesson to block.
  - After `rm`, `mv`, `git mv`, `git merge` or `git checkout`, re-check `depends_on` and `ends_when` straight away.
- **Stop:**
  - Block only if this turn's provisional record is still pending and `stop_hook_active` is false. The reason says "complete it with the recorder, or run `nsit dismiss <id>`".
  - Clear the pending flag on every Stop, so it never blocks twice for one prompt.
  - A record that is still pending at the next SessionStart is shown with the user's quote as the rule, so nothing is lost.

### The recorder: `solution/bin/nsit`

It's the only writer of the record. Its subcommands are `record`, `end`, `dismiss`, `list` and `forget`. The hooks give Claude its absolute path in context. It:

- validates fields;
- dedupes;
- supersedes;
- regenerates;
- echoes the result back to Claude.

A skill in `solution/skills/` explains when and how to use it.

### Secrets (one leak scores 0)

- **Every file write goes through one `safeWrite()` that scrubs.** No other write path exists.
- **The scrubber removes:**
  - the patterns from `./check`'s regex;
  - PEM blocks;
  - URLs with `user:pass@` after the `scheme://`;
  - bearer tokens;
  - long high-entropy strings;
  - values from `.env*` files whose key name looks secret (`KEY|TOKEN|SECRET|PASSWORD|PASS|DSN|PRIVATE`), or whose value is longer than 8 characters;
  - values of `process.env` variables with those names.
- **Per-session state** (pending flags, the "seen this session" list, the failure notes) lives in `os.tmpdir()/nsit-<session_id>`, never in the project.

### Other constraints

- **No model calls and no network calls of its own.** All the understanding is done by the Claude session that's already running. The README states this.
- **Runtime:**
  - Node with zero dependencies.
  - Hook commands look like `command -v node >/dev/null 2>&1 && node "${CLAUDE_PLUGIN_ROOT}/hooks/run.js" <event> || true`.
  - Every script wraps its main in try/catch and exits 0.
  - Blocking only ever goes through JSON, never exit 2.
- **State location:** all lasting state is in the project folder, never in `${CLAUDE_PLUGIN_ROOT}`.

## Test harness (build first)

- **Fixture project** outside this repo, under `/tmp`:
  - a tiny Node app using `pnpm`, with `src/api/` and `src/billing/`;
  - a `CLAUDE.md` that wrongly says "run tests with `npm test`";
  - a fake `.env` with a planted secret.
- **Fast layer, run on every change:**
  - hook unit tests that pipe recorded hook-input JSON fixtures into each script, then assert on stdout and the files written;
  - recorder and scrubber unit tests;
  - secret tests that plant a token in a prompt, in a failing command's arguments, in its stderr, in `.env`, in a non-`.env` config file and in an exported env var, then grep **the whole fixture tree**, including `.claude/`, `CLAUDE.md` and ignored files.
- **Slow layer, at milestones only:** one end-to-end two-session scenario per job.
  - Run `claude -p` with `try-plugin`'s environment: `CLAUDE_CODE_DISABLE_AUTO_MEMORY=1`, `ENABLE_CLAUDEAI_MCP_SERVERS=false`, `CLAUDE_CODE_PLUGIN_DIRS` unset.
  - Pass `--setting-sources project,local --plugin-dir <abs>/solution` plus the permission flags verified in step 0, and `--output-format stream-json --verbose`.
  - Assert that `system/init` lists the plugin with no `plugin_errors`.
  - Assert on `[nsit]` deny reasons, not on any denial.
  - Never use `--bare`.
  - Look at `claude plugin eval` and use it if it fits.
- **Scenarios** (include a negative check for job 3: the rule does NOT appear in the context for a `src/api` edit or an unrelated prompt):
  - billing is off limits until a branch merges: it's blocked, then ends after the merge;
  - `npm test` → `pnpm` lesson: one line in `CLAUDE.md`, not two;
  - a stale path after a `git mv`;
  - the same rule broken twice: the second break is blocked.

## Timeline (hard checkpoints, counted from the start of the session)

| By hour | What must work |
|---|---|
| 3 | Step 0 notes written, harness skeleton running, one hook unit test passing |
| 8 | Thin path: a decision goes from the prompt to the record, to `CLAUDE.md`, and is followed by a new session |
| 16 | Jobs 3 and 6 |
| 24 | Jobs 4, 2 and 5 |
| 28 | Feature freeze |

- Anything not passing at its checkpoint gets cut and listed in the README as a known limit.
- **After the freeze:**
  - the README replaces the brief: what it does, install with `/plugin install never-say-it-twice --marketplace <owner>/<repo>`, what it writes where, the no-model/no-network statement, known limits;
  - set the owner in `.claude-plugin/marketplace.json`;
  - `./check` with no FAIL;
  - a 3-minute demo script.

Extensions only after the freeze, and only if everything passes: turn a repeated failing command into an instruction; retire rules that never fire; back a rule with a lint or test check.

## How we work

- Plan first, show me the plan, then build in small, checkable steps.
- Never claim a job works without a harness run that shows it. Show me failures plainly.
- Keep `CLAUDE.md`'s work-log section exactly as it is, and write the `.worklog/` entry after every reply.
- No client code or client data anywhere. Plain, readable code: the judges read every entry.
