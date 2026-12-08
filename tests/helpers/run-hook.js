'use strict';
// Runs one hook the way Claude Code does: the recorded input JSON on stdin of
// `node solution/hooks/run.js <Event>`, and returns what came back.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const REPO = path.join(__dirname, '..', '..');
const RUN_JS = path.join(REPO, 'solution', 'hooks', 'run.js');
const PRECEDENT = path.join(REPO, 'solution', 'bin', 'precedent');

// The tests must not pick up the name of whoever runs them from their own git config:
// a record only carries a name when a test sets one in the fixture project.
const NO_GIT_IDENTITY = { GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };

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
    // Claude Code points CLAUDE_PROJECT_DIR at the project for every hook.
    env: { ...process.env, ...NO_GIT_IDENTITY, CLAUDE_PLUGIN_ROOT: path.join(REPO, 'solution'), CLAUDE_PROJECT_DIR: (stdin && stdin.cwd) || '', PRECEDENT_DEBUG: '1', ...env },
    encoding: 'utf8',
  });
  let json = null;
  try { json = JSON.parse(result.stdout); } catch { /* no JSON came back */ }
  const context = json && json.hookSpecificOutput ? json.hookSpecificOutput.additionalContext || '' : '';
  return { code: result.status, stdout: result.stdout, stderr: result.stderr, json, context };
}

// Runs the recorder the way Claude does through Bash: `precedent <args>` inside the project.
function runPrecedent(project, args, { env = {} } = {}) {
  const result = spawnSync('node', [PRECEDENT, ...args], {
    cwd: project,
    env: { ...process.env, ...NO_GIT_IDENTITY, CLAUDE_PROJECT_DIR: project, ...env },
    encoding: 'utf8',
  });
  return { code: result.status, out: result.stdout + result.stderr };
}

// A session id no other test uses. Its temp state is removed when the test file is done.
let counter = 0;
const made = [];
const sessionStateDir = (session) => path.join(os.tmpdir(), 'precedent-' + session);
const removeSession = (session) => fs.rmSync(sessionStateDir(session), { recursive: true, force: true });
const newSession = () => {
  const session = `test-${process.pid}-${Date.now()}-${++counter}`;
  made.push(session);
  return session;
};
process.on('exit', () => made.forEach(removeSession));

module.exports = { recordedInput, runHook, runPrecedent, newSession, sessionStateDir, removeSession, REPO, RUN_JS, PRECEDENT };
