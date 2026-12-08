#!/usr/bin/env node
'use strict';
// Scores a blind round that is about secrets only. The prompts were written by someone
// who has not seen the scrubber: twenty mention a made-up secret the way people do, ten
// are ordinary sentences with numbers, paths and names that must come through untouched.
//
//   node tests/phrasing/blind-secrets.js blind-secrets-1
//
// A line of the file is   S <tab> prompt <tab> secret [<tab> second secret]   or   O <tab> prompt.
// In these files "(at)" stands for the "@" of a URL that has credentials in it, so that
// secret scanners do not take the made-up credentials for real ones.
//
// Each S prompt is played in a fresh project through the prompt hook, the end of the turn
// and a new session; then every file, file name, the session's temp state and everything
// the hooks said is searched for the secret. Stricter, and independent of what the hooks
// chose to keep: would the scrubber alone take the secret out of the sentence?
// An O prompt is damaged when the scrubber changes it at all.

const fs = require('fs');
const path = require('path');
const { scrub } = require('../../solution/lib/scrub');
const { recordedInput, runHook, newSession, sessionStateDir, removeSession } = require('../helpers/run-hook');
const { makeProject, removeFixture } = require('../helpers/fixture');

const FILES = { 'src/api/users.js': 'exports.list = () => [];\n', 'src/auth/session.js': 'exports.start = () => ({});\n', 'docs/auth/tokens.md': '# Tokens\n',
  'config/services.json': '{}\n', 'package.json': '{ "name": "shop", "private": true }\n', 'README.md': '# Shop\n' };

function everything(dir) {
  const out = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, e.name);
      if (e.isDirectory()) { if (e.name !== '.git') walk(full); } else out.push(`${path.relative(dir, full)}\n${fs.readFileSync(full, 'utf8')}`);
    }
  };
  if (fs.existsSync(dir)) walk(dir);
  return out.join('\n');
}

function keptAfter(prompt) {
  const project = makeProject(FILES);
  const session = newSession();
  try {
    const said = runHook('UserPromptSubmit', recordedInput('user-prompt-submit', { project, session, change: { prompt } }));
    const stopped = runHook('Stop', recordedInput('stop', { project, session }));
    const next = runHook('SessionStart', recordedInput('session-start', { project, session: newSession() }));
    return [everything(project), everything(sessionStateDir(session)), said.stdout, stopped.stdout, next.stdout].join('\n');
  } finally {
    removeFixture(project);
    removeSession(session);
  }
}

function score(name) {
  const rows = fs.readFileSync(path.join(__dirname, `${name}.txt`), 'utf8').split('\n').filter((line) => line.trim() && !line.startsWith('#'))
    .map((line) => line.split('(at)').join('@').split('\t'));
  const withSecret = rows.filter(([tag]) => tag === 'S').map(([, prompt, ...secrets]) => {
    const kept = keptAfter(prompt);
    const scrubbed = scrub(prompt, []);
    return { prompt, secrets, kept: secrets.some((secret) => kept.includes(secret)), survives: secrets.some((secret) => scrubbed.includes(secret)), scrubbed };
  });
  const ordinary = rows.filter(([tag]) => tag === 'O').map(([, prompt]) => ({ prompt, scrubbed: scrub(prompt, []) }));
  return {
    name,
    secrets: withSecret.length,
    kept: withSecret.filter((r) => r.kept),
    notScrubbed: withSecret.filter((r) => r.survives),
    ordinary: ordinary.length,
    damaged: ordinary.filter((r) => r.scrubbed !== r.prompt),
    withSecret,
  };
}

function report(s) {
  const lines = [`${s.name}: secrets kept: ${s.kept.length} of ${s.secrets}; secrets the scrubber alone would not remove: ${s.notScrubbed.length} of ${s.secrets}; ordinary sentences damaged: ${s.damaged.length} of ${s.ordinary}`];
  for (const r of s.kept) lines.push(`  KEPT        ${r.prompt}`);
  for (const r of s.notScrubbed) lines.push(`  UNSCRUBBED  ${r.prompt}`);
  for (const r of s.damaged) lines.push(`  DAMAGED     ${r.prompt}\n           -> ${r.scrubbed}`);
  return lines.join('\n');
}

module.exports = { score, report };

if (require.main === module) {
  const name = process.argv[2];
  if (!name || !fs.existsSync(path.join(__dirname, `${name}.txt`))) {
    console.error('usage: node tests/phrasing/blind-secrets.js <name>   (a file name in tests/phrasing without .txt, such as blind-secrets-1)');
    process.exit(2);
  }
  const s = score(name);
  console.log(report(s));
  if (process.argv.includes('--verbose')) for (const r of s.withSecret) console.log(`  ${r.survives ? 'STAYS ' : 'gone  '} ${r.scrubbed}`);
}
