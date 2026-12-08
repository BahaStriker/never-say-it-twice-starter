'use strict';
// Team memory through git. The rule files are meant to be committed, so rules also arrive
// from other people, with a pull. Those are announced once: at the first session start
// after they arrived.

const record = require('./record');
const { git, gitUserName } = require('./project');

// The rules that commits by someone else added, changed or removed between the commit
// the last session started at and the one this session starts at:
// [{ id, author, how: 'new' | 'changed' | 'removed', rec }]
function arrivedSince(root, lastHead, head) {
  if (!lastHead || !head || lastHead === head) return [];
  const log = git(root, ['log', '--no-merges', '--format=%x01%an', '--name-status', `${lastHead}..${head}`, '--', '.claude/memory']);
  if (!log) return []; // nothing, or a commit git no longer knows
  const me = gitUserName(root);
  const found = new Map();
  for (const commit of log.split('\x01').filter(Boolean)) {
    const [author, ...rows] = commit.split('\n');
    if (author.trim() === me) continue;
    for (const row of rows) {
      const m = row.match(/^([ADMR])\d*\t(?:.*\t)?(?:.*\/)?\.claude\/memory\/([a-z0-9][a-z0-9-]*)\.md$/);
      if (!m) continue;
      // The log runs newest first: who touched the rule last is named; added anywhere in the range means new.
      const entry = found.get(m[2]) || { id: m[2], author: author.trim(), added: false };
      if (m[1] === 'A') entry.added = true;
      found.set(m[2], entry);
    }
  }
  return [...found.values()].map((entry) => {
    const rec = record.read(root, entry.id);
    return { id: entry.id, author: entry.author, how: !rec ? 'removed' : entry.added ? 'new' : 'changed', rec };
  });
}

// One line for all of it: "... 2 new rules from Sam Lee ("..."; "...") and 1 changed by Sam Lee ("...", now ended)."
function newsLine(arrived) {
  if (!arrived.length) return '';
  const groups = [];
  const group = (how, describe, word) => {
    const authors = [...new Set(arrived.filter((a) => a.how === how).map((a) => a.author))];
    for (const author of authors) {
      const mine = arrived.filter((a) => a.how === how && a.author === author);
      const shown = mine.slice(0, 3).map(describe).join('; ') + (mine.length > 3 ? `; and ${mine.length - 3} more` : '');
      groups.push(`${mine.length} ${word(mine.length)} ${author} (${shown})`);
    }
  };
  group('new', (a) => `"${a.rec.rule}"`, (n) => `new rule${n === 1 ? '' : 's'} from`);
  group('changed', (a) => `"${a.rec.rule}", now ${a.rec.status === 'superseded' ? 'replaced' : a.rec.status}`, () => 'changed by');
  group('removed', (a) => `\`${a.id}\``, () => 'removed by');
  const list = groups.length > 1 ? `${groups.slice(0, -1).join(', ')} and ${groups[groups.length - 1]}` : groups[0];
  return `Since your last session here, git brought in ${list}.`;
}

module.exports = { arrivedSince, newsLine };
