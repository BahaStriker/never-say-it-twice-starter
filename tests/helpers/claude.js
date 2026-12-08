'use strict';
// Runs a real headless Claude Code session on a project, the way ./try-plugin does:
// only this plugin loaded, none of the developer's own setup. Used by the slow tests.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const SOLUTION = path.join(__dirname, '..', '..', 'solution');
const MODEL = process.env.PRECEDENT_E2E_MODEL || 'sonnet';
// Every run's raw output is kept here, outside the repo, for looking into failures.
const LOGS = path.join(os.tmpdir(), 'precedent-e2e-logs');

let runNumber = 0;

// A stand-in for pnpm, for machines that do not have it: it runs the package.json script
// the way pnpm would, announcing itself as pnpm. Returns the folder to put on the PATH.
function pnpmShim() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'precedent-pnpm-'));
  fs.writeFileSync(path.join(dir, 'pnpm'), [
    '#!/usr/bin/env node',
    "const { spawnSync } = require('child_process');",
    "const args = process.argv.slice(2).filter((a) => a !== 'run');",
    "const scripts = require(require('path').join(process.cwd(), 'package.json')).scripts || {};",
    "if (!scripts[args[0]]) { console.error(`ERR_PNPM_NO_SCRIPT Missing script: ${args[0]}`); process.exit(1); }",
    "const run = spawnSync(scripts[args[0]], { shell: true, stdio: 'inherit', env: { ...process.env, npm_config_user_agent: 'pnpm/9.12.0' } });",
    'process.exit(run.status === null ? 1 : run.status);',
    '',
  ].join('\n'), { mode: 0o755 });
  return dir;
}

// A git identity for the sessions, so that the records carry a made-up name and never the
// name of whoever runs the tests.
function fixtureGitConfig() {
  const file = path.join(os.tmpdir(), 'precedent-e2e-gitconfig');
  fs.writeFileSync(file, '[user]\n\tname = Jane Doe\n\temail = jane@example.invalid\n');
  return file;
}

// `plugin: false` plays the same session without this plugin, for the comparison in
// tests/e2e/with-and-without.js.
function runClaude(project, prompt, { name = 'run', pathFirst = null, plugin = true } = {}) {
  const env = { ...process.env, CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1', ENABLE_CLAUDEAI_MCP_SERVERS: 'false',
    GIT_CONFIG_GLOBAL: fixtureGitConfig(), GIT_CONFIG_NOSYSTEM: '1' };
  if (pathFirst) env.PATH = `${pathFirst}${path.delimiter}${env.PATH}`;
  delete env.CLAUDE_CODE_PLUGIN_DIRS;
  delete env.CLAUDE_PROJECT_DIR;
  // Set by `node --test` for its own children; inside the session it would stop the
  // fixture project's own `node --test` from running anything.
  delete env.NODE_TEST_CONTEXT;
  const result = spawnSync('claude', [
    '-p', prompt,
    // PRECEDENT_E2E_MODEL=default leaves the choice to Claude Code, as a person's session would.
    ...(MODEL === 'default' ? [] : ['--model', MODEL]),
    '--setting-sources', 'project,local',
    ...(plugin ? ['--plugin-dir', SOLUTION] : []),
    '--permission-mode', 'acceptEdits',
    '--allowedTools', 'Bash',
    '--output-format', 'stream-json',
    '--verbose',
    '--include-hook-events',
  ], { cwd: project, env, encoding: 'utf8', timeout: 8 * 60 * 1000, maxBuffer: 64 * 1024 * 1024 });

  fs.mkdirSync(LOGS, { recursive: true });
  const log = path.join(LOGS, `${process.pid}-${++runNumber}-${name}.jsonl`);
  fs.writeFileSync(log, result.stdout || '');

  const events = (result.stdout || '').split('\n').filter(Boolean).map((line) => { try { return JSON.parse(line); } catch { return {}; } });
  const init = events.find((e) => e.type === 'system' && e.subtype === 'init') || {};
  const final = events.find((e) => e.type === 'result') || {};
  const toolUses = [];
  const toolResults = [];
  const byId = new Map();
  for (const e of events) {
    const content = e.message && Array.isArray(e.message.content) ? e.message.content : [];
    for (const part of content) {
      if (e.type === 'assistant' && part.type === 'tool_use') {
        const use = { name: part.name, input: part.input, result: null };
        toolUses.push(use);
        byId.set(part.id, use);
      }
      if (e.type === 'user' && part.type === 'tool_result') {
        const result = { error: !!part.is_error, text: typeof part.content === 'string' ? part.content : JSON.stringify(part.content) };
        toolResults.push(result);
        if (byId.has(part.tool_use_id)) byId.get(part.tool_use_id).result = result;
      }
    }
  }
  // Everything this plugin's hooks put into the conversation.
  const hookSaid = events.filter((e) => e.type === 'system' && e.subtype === 'hook_response')
    .map((e) => String(e.output || e.stdout || '')).filter((text) => text.includes('[precedent]')).join('\n');
  return {
    hookSaid,
    code: result.status,
    stderr: result.stderr,
    log,
    init,
    answer: final.result || '',
    toolUses,
    toolResults,
    commands: toolUses.filter((t) => t.name === 'Bash').map((t) => t.input.command),
    // Each Bash call with what came back: { command, error, text }.
    bash: toolUses.filter((t) => t.name === 'Bash').map((t) => ({ command: t.input.command, ...(t.result || { error: true, text: '' }) })),
    // Denials that came from this plugin, recognisable by their [precedent] reason.
    precedentDenials: toolResults.filter((r) => r.error && r.text.includes('[precedent]')).map((r) => r.text),
    // The plugin is loaded and nothing failed to load.
    pluginLoaded: (init.plugins || []).some((p) => p.name === 'precedent') && !init.plugin_errors,
  };
}

module.exports = { runClaude, pnpmShim, LOGS, MODEL };
