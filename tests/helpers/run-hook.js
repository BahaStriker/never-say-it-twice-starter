'use strict';
// Runs one hook the way Claude Code does: the recorded input JSON on stdin of
// `node solution/hooks/run.js <Event>`, and returns what came back.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const REPO = path.join(__dirname, '..', '..');
const RUN_JS = path.join(REPO, 'solution', 'hooks', 'run.js');

// Loads tests/hook-inputs/<name>.json, recorded from a real session, and points it at a project.
function recordedInput(name, { project, session = 'test-session', change = {} }) {
  const text = fs.readFileSync(path.join(__dirname, '..', 'hook-inputs', name + '.json'), 'utf8')
    .split('{{PROJECT}}').join(project)
    .split('{{SESSION}}').join(session)
    .split('{{TMP}}').join(os.tmpdir());
  const input = JSON.parse(text);
  for (const [key, value] of Object.entries(change)) {
    if (value && typeof value === 'object' && !Array.isArray(value)) input[key] = { ...input[key], ...value };
    else input[key] = value;
  }
  return input;
}

// stdin is the input object, or a raw string to test bad input.
function runHook(event, stdin, { cwd, env = {} } = {}) {
  const result = spawnSync('node', [RUN_JS, event], {
    input: typeof stdin === 'string' ? stdin : JSON.stringify(stdin),
    cwd: cwd || (stdin && stdin.cwd) || process.cwd(),
    env: { ...process.env, CLAUDE_PLUGIN_ROOT: path.join(REPO, 'solution'), ...env },
    encoding: 'utf8',
  });
  let json = null;
  try { json = JSON.parse(result.stdout); } catch { /* no JSON came back */ }
  return { code: result.status, stdout: result.stdout, stderr: result.stderr, json };
}

module.exports = { recordedInput, runHook, REPO, RUN_JS };
