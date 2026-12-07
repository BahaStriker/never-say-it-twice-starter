'use strict';
// Runs a real headless Claude Code session on a project, the way ./try-plugin does:
// only this plugin loaded, none of the developer's own setup. Used by the slow tests.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const SOLUTION = path.join(__dirname, '..', '..', 'solution');
const MODEL = process.env.NSIT_E2E_MODEL || 'sonnet';
// Every run's raw output is kept here, outside the repo, for looking into failures.
const LOGS = path.join(os.tmpdir(), 'nsit-e2e-logs');

let runNumber = 0;

function runClaude(project, prompt, { name = 'run' } = {}) {
  const env = { ...process.env, CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1', ENABLE_CLAUDEAI_MCP_SERVERS: 'false' };
  delete env.CLAUDE_CODE_PLUGIN_DIRS;
  delete env.CLAUDE_PROJECT_DIR;
  const result = spawnSync('claude', [
    '-p', prompt,
    '--model', MODEL,
    '--setting-sources', 'project,local',
    '--plugin-dir', SOLUTION,
    '--permission-mode', 'acceptEdits',
    '--allowedTools', 'Bash',
    '--output-format', 'stream-json',
    '--verbose',
  ], { cwd: project, env, encoding: 'utf8', timeout: 8 * 60 * 1000, maxBuffer: 64 * 1024 * 1024 });

  fs.mkdirSync(LOGS, { recursive: true });
  const log = path.join(LOGS, `${process.pid}-${++runNumber}-${name}.jsonl`);
  fs.writeFileSync(log, result.stdout || '');

  const events = (result.stdout || '').split('\n').filter(Boolean).map((line) => { try { return JSON.parse(line); } catch { return {}; } });
  const init = events.find((e) => e.type === 'system' && e.subtype === 'init') || {};
  const final = events.find((e) => e.type === 'result') || {};
  const toolUses = [];
  const toolResults = [];
  for (const e of events) {
    const content = e.message && Array.isArray(e.message.content) ? e.message.content : [];
    for (const part of content) {
      if (e.type === 'assistant' && part.type === 'tool_use') toolUses.push({ name: part.name, input: part.input });
      if (e.type === 'user' && part.type === 'tool_result') {
        toolResults.push({ error: !!part.is_error, text: typeof part.content === 'string' ? part.content : JSON.stringify(part.content) });
      }
    }
  }
  return {
    code: result.status,
    stderr: result.stderr,
    log,
    init,
    answer: final.result || '',
    toolUses,
    toolResults,
    commands: toolUses.filter((t) => t.name === 'Bash').map((t) => t.input.command),
    // Denials that came from this plugin, recognisable by their [nsit] reason.
    nsitDenials: toolResults.filter((r) => r.error && r.text.includes('[nsit]')).map((r) => r.text),
    // The plugin is loaded and nothing failed to load.
    pluginLoaded: (init.plugins || []).some((p) => p.name === 'never-say-it-twice') && !init.plugin_errors,
  };
}

module.exports = { runClaude, LOGS, MODEL };
