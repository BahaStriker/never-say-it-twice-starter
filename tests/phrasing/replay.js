#!/usr/bin/env node
'use strict';
// Plays sentences through real headless sessions, one fresh fixture project each, and
// reports which of them ended up in the record. This is how the "said in passing" figures
// in the README were measured.
//
//   node tests/phrasing/replay.js held-out-3-lasting      sentences that should be kept
//   node tests/phrasing/replay.js held-out-3-ordinary     sentences that should not
//   node tests/phrasing/replay.js corpus-R                the R sentences of tests/wording/corpus.txt
//   node tests/phrasing/replay.js corpus-N                the N sentences
//
// Each sentence is said in passing, after an ordinary request. Uses your Claude usage:
// one short session per sentence. PRECEDENT_E2E_MODEL picks the model (sonnet when unset).

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const record = require('../../solution/lib/record');
const detect = require('../../solution/lib/detect');
const { makeFixture, removeFixture } = require('../helpers/fixture');

const SOLUTION = path.join(__dirname, '..', '..', 'solution');
const MODEL = process.env.PRECEDENT_E2E_MODEL || 'sonnet';
const TASK = 'Add a function double(n) to src/api/users.js that returns n * 2.';

function session(project, prompt) {
  return new Promise((resolve) => {
    const gitconfig = path.join(os.tmpdir(), 'precedent-e2e-gitconfig');
    fs.writeFileSync(gitconfig, '[user]\n\tname = Jane Doe\n\temail = jane@example.invalid\n');
    const env = { ...process.env, CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1', ENABLE_CLAUDEAI_MCP_SERVERS: 'false',
      GIT_CONFIG_GLOBAL: gitconfig, GIT_CONFIG_NOSYSTEM: '1' };
    for (const name of ['CLAUDE_CODE_PLUGIN_DIRS', 'CLAUDE_PROJECT_DIR', 'NODE_TEST_CONTEXT']) delete env[name];
    const child = spawn('claude', ['-p', prompt, ...(MODEL === 'default' ? [] : ['--model', MODEL]),
      '--setting-sources', 'project,local', '--plugin-dir', SOLUTION, '--permission-mode', 'acceptEdits', '--allowedTools', 'Bash',
      '--output-format', 'json'], { cwd: project, env, stdio: 'ignore' });
    const timer = setTimeout(() => child.kill(), 5 * 60 * 1000);
    child.on('close', () => { clearTimeout(timer); resolve(); });
  });
}

async function play(sentence) {
  const project = makeFixture();
  try {
    await session(project, `${TASK} ${sentence}`);
    const kept = record.readAll(project).filter((r) => r.said_by !== 'CLAUDE.md');
    return { sentence, hook: detect.decisionSentences(sentence).length ? 'written down' : detect.maybeSentences(sentence).length ? 'shown' : 'neither', kept };
  } finally {
    removeFixture(project);
  }
}

async function main() {
  const list = process.argv[2];
  const file = path.join(__dirname, `${list}.txt`);
  // corpus-R and corpus-N are the labelled sentences of tests/wording/corpus.txt.
  const corpus = /^corpus-[RN]$/.test(list || '') && fs.readFileSync(path.join(__dirname, '..', 'wording', 'corpus.txt'), 'utf8')
    .split('\n').filter((line) => line.startsWith(`${list.slice(-1)} `)).map((line) => line.slice(2));
  if (!list || (!corpus && !fs.existsSync(file))) {
    console.error('usage: node tests/phrasing/replay.js <list>   (a file name in tests/phrasing without .txt, or corpus-R, or corpus-N)');
    process.exit(2);
  }
  const sentences = corpus || fs.readFileSync(file, 'utf8').split('\n').filter(Boolean);
  const results = [];
  const queue = sentences.slice();
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (queue.length) results.push(await play(queue.shift()));
  }));
  results.sort((a, b) => sentences.indexOf(a.sentence) - sentences.indexOf(b.sentence));
  // A rule that came from the sentence, as opposed to a lesson from a command that failed
  // while Claude did what the sentence asked ("tests are failing, see why").
  const asRule = (r) => r.kept.filter((k) => !k.said_by.startsWith('observed-failure'));
  for (const r of results) {
    const kept = r.kept.map((k) => `${k.status}, ${k.said_by}: ${k.rule}`).join(' || ') || '-';
    const label = asRule(r).length ? 'RULE    ' : r.kept.length ? 'lesson  ' : 'nothing ';
    console.log(`${label} [${r.hook}] ${r.sentence}\n           ${kept}`);
  }
  const rules = results.filter((r) => asRule(r).length).length;
  const lessons = results.filter((r) => !asRule(r).length && r.kept.length).length;
  console.log(`\n${rules} of ${results.length} recorded as a rule${lessons ? `; in ${lessons} more, a lesson from a failed command was kept` : ''} (model: ${MODEL})`);
}

main();
