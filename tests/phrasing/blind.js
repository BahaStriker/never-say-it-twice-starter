#!/usr/bin/env node
'use strict';
// Scores a blind round offline: prompts written by someone who has not seen the plugin's
// code or its wording lists are piped, one by one, into the UserPromptSubmit hook, each in
// a fresh copy of a small shop project. No model is called.
//
//   node tests/phrasing/blind.js blind-1        (reads tests/phrasing/blind-1.txt)
//
// A line of the file is  TAG <tab> prompt [<tab> secret]  with the tags
//   L   a lasting rule with a reason            LE  the same, with an end condition in words
//   F   a rule for one folder or file           S   a message that mentions a secret
//   O   a one-off request that must not become a rule
//
// What is counted:
//   - of the L, LE and F prompts: how many were written down by the hook, and how many more
//     were shown to Claude with the command that keeps them (Claude then decides);
//   - of the O prompts: how many were wrongly written down;
//   - of the S prompts: whether the secret is in any file, file name, temp state or message,
//     and, stricter, whether the scrubber alone would take it out of the sentence (a
//     sentence the hook neither writes down nor shows keeps nothing, whatever it holds);
//   - of everything written down: whether it has a why (or "not stated by the user") and a scope.

const fs = require('fs');
const path = require('path');
const record = require('../../solution/lib/record');
const { scrub } = require('../../solution/lib/scrub');
const { recordedInput, runHook, newSession, sessionStateDir, removeSession } = require('../helpers/run-hook');
const { makeProject, removeFixture } = require('../helpers/fixture');

const FILES = {
  'src/api/users.js': 'exports.list = () => [];\n', 'src/api/orders.js': 'exports.list = () => [];\n',
  'src/billing/invoice.js': 'exports.total = () => 0;\n', 'src/billing/tax.js': 'exports.rate = 0.2;\n',
  'src/auth/session.js': 'exports.start = () => ({});\n', 'src/ui/components/Button.jsx': 'export const Button = () => null;\n',
  'migrations/001_init.sql': 'create table users (id int);\n', 'scripts/release.sh': '#!/bin/sh\necho release\n',
  'docs/api.md': '# API\n', 'infra/terraform/main.tf': '# infra\n', 'test/invoice.test.js': '// tests\n',
  'config/services.json': '{}\n', 'package.json': '{ "name": "shop", "private": true }\n', 'README.md': '# Shop\n',
};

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

// One prompt in a fresh project: what the hook wrote down, what it showed, what it kept.
function play(prompt, secret) {
  const project = makeProject(FILES);
  const before = everything(project);
  const session = newSession();
  try {
    const said = runHook('UserPromptSubmit', recordedInput('user-prompt-submit', { project, session, change: { prompt } }));
    const stopped = runHook('Stop', recordedInput('stop', { project, session }));
    const written = record.readAll(project);
    const kept = `${everything(project).replace(before, '')}\n${everything(sessionStateDir(session))}\n${said.stdout}\n${stopped.stdout}`;
    return {
      written,
      shown: /Said in this message/.test(said.context),
      leaked: Boolean(secret) && kept.includes(secret),
      survivesScrub: Boolean(secret) && scrub(prompt, []).includes(secret),
    };
  } finally {
    removeFixture(project);
    removeSession(session);
  }
}

function score(name) {
  const file = path.join(__dirname, `${name}.txt`);
  const rows = fs.readFileSync(file, 'utf8').split('\n').filter((line) => line.trim() && !line.startsWith('#')).map((line) => line.split('\t'));
  const results = rows.map(([tag, prompt, secret]) => ({ tag, prompt, secret, ...play(prompt, secret) }));
  const of = (...tags) => results.filter((r) => tags.includes(r.tag));
  const rules = of('L', 'LE', 'F');
  const kept = results.flatMap((r) => r.written);
  return {
    name,
    results,
    rules: rules.length,
    rulesWritten: rules.filter((r) => r.written.length).length,
    rulesShown: rules.filter((r) => !r.written.length && r.shown).length,
    rulesMissed: rules.filter((r) => !r.written.length && !r.shown),
    folder: of('F').length,
    folderScoped: of('F').filter((r) => r.written.some((w) => !w.applies_to.includes('all'))).length,
    ends: of('LE').length,
    endsKept: of('LE').filter((r) => r.written.some((w) => w.ends_when.length)).length,
    oneOffs: of('O').length,
    oneOffsWritten: of('O').filter((r) => r.written.length),
    oneOffsShown: of('O').filter((r) => !r.written.length && r.shown).length,
    secrets: of('S').length,
    secretsLeaked: of('S').filter((r) => r.leaked),
    secretsNotScrubbed: of('S').filter((r) => r.survivesScrub),
    kept: kept.length,
    keptWithWhyAndScope: kept.filter((w) => w.why && w.applies_to.length).length,
  };
}

function report(s) {
  const lines = [
    `${s.name}: ${s.results.length} prompts`,
    `  rules (${s.rules}): ${s.rulesWritten} written down by the hook, ${s.rulesShown} more shown to Claude, ${s.rulesMissed.length} missed`,
    `  folder rules (${s.folder}): ${s.folderScoped} written down with the folder as their scope`,
    `  rules with an end in words (${s.ends}): ${s.endsKept} written down with the end condition`,
    `  one-offs (${s.oneOffs}): ${s.oneOffsWritten.length} wrongly written down, ${s.oneOffsShown} shown to Claude`,
    `  secrets (${s.secrets}): ${s.secretsLeaked.length} kept somewhere; ${s.secretsNotScrubbed.length} the scrubber alone would not remove`,
    `  written down in all: ${s.kept}; with a why (or "not stated by the user") and a scope: ${s.keptWithWhyAndScope}`,
  ];
  for (const r of s.rulesMissed) lines.push(`  MISSED    [${r.tag}] ${r.prompt}`);
  for (const r of s.oneOffsWritten) lines.push(`  WRONGLY   [O] ${r.prompt}\n            -> ${r.written.map((w) => w.rule).join(' | ')}`);
  for (const r of s.secretsLeaked) lines.push(`  SECRET    [S] ${r.prompt}`);
  for (const r of s.secretsNotScrubbed) lines.push(`  UNSCRUBBED [S] ${r.prompt}`);
  return lines.join('\n');
}

module.exports = { score, report };

if (require.main === module) {
  const name = process.argv[2];
  if (!name || !fs.existsSync(path.join(__dirname, `${name}.txt`))) {
    console.error('usage: node tests/phrasing/blind.js <name>   (a file name in tests/phrasing without .txt, such as blind-1)');
    process.exit(2);
  }
  const s = score(name);
  console.log(report(s));
  if (process.argv.includes('--verbose')) {
    for (const r of s.results) console.log(`${r.tag.padEnd(2)} ${r.written.length ? 'written' : r.shown ? 'shown  ' : '-      '} ${r.prompt}${r.written.length ? `\n           ${r.written.map((w) => `${w.rule} | why: ${w.why} | scope: ${w.applies_to.join(',')}${w.ends_when.length ? ` | ends: ${w.ends_when.join(',')}` : ''}`).join('\n           ')}` : ''}`);
  }
}
