'use strict';
// The project's own instruction files hold rules too. Their lines are taken into the
// record (said by: CLAUDE.md), so that the plugin can tell when one goes stale, enforce one
// that keeps getting broken, and replace one in place when a newer rule contradicts it.
// The lines themselves stay where they are; nothing is copied into the generated section.

const fs = require('fs');
const path = require('path');
const record = require('./record');
const { today, isTracked } = require('./project');
const { scrubberFor } = require('./scrub');
const { ownFiles, ownItems } = require('./own-files');
const { git, isoDate } = require('./project');
const { guessFields, pathsIn, commandsIn } = require('./detect');
const supersede = require('./supersede');

// The day each line of a file was last committed, from one `git blame`: line text -> date.
function lineDates(root, file) {
  const dates = new Map();
  const blame = git(root, ['blame', '--line-porcelain', '--', file]);
  if (!blame) return dates;
  let time = null;
  for (const line of blame.split('\n')) {
    const at = line.match(/^author-time (\d+)$/);
    if (at) time = Number(at[1]) * 1000;
    else if (line.startsWith('\t') && time) dates.set(line.slice(1), isoDate(new Date(time)));
  }
  return dates;
}

// At most this many lines are taken from one file in one go.
const MOST_LINES = 150;

// Brings the record in line with the files: new lines come in, and a line that is no
// longer there ends its record. Returns { added, removed, replaced }.
function importLines(root) {
  const clean = scrubberFor(root);
  let all = record.readAll(root);
  const added = [];
  const removed = [];
  const replaced = [];
  const present = new Set();

  for (const file of ownFiles(root)) {
    let text;
    try { text = fs.readFileSync(path.join(root, file), 'utf8'); } catch { continue; }
    const { items, paths } = ownItems(text);
    let dates = null;
    let taken = 0;
    for (const { line, text: said } of items) {
      const originLine = clean(line);
      present.add(`${file}\n${originLine}`);
      if (all.some((r) => r.origin === file && r.origin_line === originLine)) continue;
      const quote = clean(said).slice(0, 240);
      const guess = guessFields(quote, root);
      const commands = commandsIn(quote);
      // Only a line the record can do something with is taken in: one that names code that
      // can move, a command that can be checked, or a scope. General advice stays where it is.
      const explicit = pathsIn(quote, root, { bare: false });
      const checkable = paths.length || commands.length || explicit.length || (guess.trigger.command_regex && !guess.applies_to.some((a) => a.startsWith('task:')));
      if (!checkable || taken >= MOST_LINES) continue;
      taken++;
      dates = dates || lineDates(root, file);
      const firstLine = line.split('\n')[0];
      // Only paths the line writes out; a word that happens to be a folder name is not one.
      const named = pathsIn(quote, root, { bare: false }).map((p) => p.replace(/\/\*\*$/, '')).filter((p) => isTracked(root, p));
      // A line in a file that is always loaded applies to the whole project, unless it
      // plainly puts a path off limits.
      const banned = guess.kind === 'prohibition' && guess.trigger.path_glob;
      const aboutTask = guess.applies_to.some((a) => a.startsWith('task:'));
      const rec = record.write(root, {
        ...record.blank(),
        id: record.makeId(quote, all.map((r) => r.id)),
        rule: quote,
        why: guess.why || `It is written in the project's own ${file}, which gives no reason`,
        kind: guess.kind,
        status: 'active',
        said_by: 'CLAUDE.md',
        date: dates.get(firstLine) || today(),
        source: quote,
        origin: file,
        origin_line: originLine,
        applies_to: paths.length ? paths : banned ? guess.applies_to : ['all'],
        // A pattern that only stands for a task ("tests") is dropped with the task scope:
        // kept on a rule for the whole project it would read as "never run a test".
        trigger: banned || (guess.trigger.command_regex && !aboutTask) ? guess.trigger : {},
        ends_when: guess.ends_when.filter((p) => !p.startsWith('prose:')),
        depends_on: [...named, ...commands],
      });
      all.push(rec);
      added.push(rec);
      // A line that a rule already in the record has made outdated is replaced straight away.
      const newer = all.find((r) => r.status === 'active' && !r.origin && supersede.outdatedBy(r, [rec]).length);
      if (newer) {
        supersede.replace(root, newer, [rec]);
        all = record.readAll(root);
        replaced.push(all.find((r) => r.id === rec.id));
      }
    }
  }

  for (const rec of all) {
    if (!rec.origin || rec.status !== 'active' || present.has(`${rec.origin}\n${rec.origin_line}`)) continue;
    removed.push(record.write(root, { ...rec, status: 'ended', ended_reason: `its line was removed from ${rec.origin} (noticed ${today()})` }));
  }
  return { added: added.filter((r) => !replaced.some((x) => x.id === r.id)), removed, replaced };
}

module.exports = { importLines };
