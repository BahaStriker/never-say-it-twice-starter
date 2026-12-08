'use strict';
// `precedent check`: holds a set of changes (what is staged, or any diff) against the rules
// in force, outside Claude. A teammate who never uses Claude is told what was agreed the
// same way Claude is: the rule, its why, and who said it. Nothing is written; a rule that
// has ended or lost its code is not held against anyone.
//
// What a diff can break:
//   - a rule that bans changing a folder or file: any change there;
//   - a rule recognised by text (`console.log(`): an added line with that text;
//   - a rule recognised by a command (`git push --force`): that command added to a script,
//     a Makefile, a package.json script or a CI workflow.
// A convention for a folder cannot be broken by a diff; it is pointed out for what is changed.

const record = require('./record');
const conditions = require('./conditions');
const glob = require('./glob');
const lessons = require('./lessons');
const { breaksByBeingThere } = require('./match');
const { git } = require('./project');

// The files a unified diff changes, with the lines it adds:
// [{ file, how: 'changed' | 'added' | 'deleted', added: [{ line, text }] }]
function parseDiff(text) {
  const files = [];
  let current = null;
  let line = 0;
  const name = (raw) => raw.replace(/^"|"$/g, '').replace(/\t.*$/, '').replace(/^[ab]\//, '');
  for (const row of String(text || '').split('\n')) {
    if (row.startsWith('diff --git ')) {
      const m = row.match(/^diff --git "?a\/(.+?)"? "?b\/(.+?)"?$/);
      current = { file: m ? m[2] : '', how: 'changed', added: [] };
      files.push(current);
    } else if (!current) {
      continue;
    } else if (row.startsWith('new file mode')) current.how = 'added';
    else if (row.startsWith('deleted file mode')) current.how = 'deleted';
    else if (row.startsWith('+++ ')) { if (!row.endsWith('/dev/null')) current.file = name(row.slice(4)); }
    else if (row.startsWith('--- ')) { if (!current.file && !row.endsWith('/dev/null')) current.file = name(row.slice(4)); }
    else if (row.startsWith('@@')) line = Number((row.match(/\+(\d+)/) || [0, 1])[1]);
    else if (row.startsWith('+')) current.added.push({ line: line++, text: row.slice(1) });
    else if (row.startsWith(' ')) line++;
  }
  return files.filter((f) => f.file);
}

// Files that hold commands to run.
const COMMAND_FILE = new RegExp([
  '(^|/)(package\\.json|[Mm]akefile|GNUmakefile|Dockerfile[^/]*|Procfile|[Jj]ustfile|Taskfile\\.ya?ml|Rakefile|tox\\.ini|noxfile\\.py)$',
  '\\.(sh|bash|zsh|fish|ps1|bat|cmd|mk)$',
  '(^|/)\\.github/workflows/[^/]+\\.ya?ml$', '(^|/)\\.gitlab-ci\\.ya?ml$', '(^|/)\\.circleci/', '(^|/)(bin|scripts)/[^/.]+$',
].join('|'));

// What an added line of such a file may run: the line itself, and the command inside
// `"name": "..."`, `run: ...`, `- ...`, `RUN ...`.
function commandsOn(text) {
  const line = text.trim();
  const found = [line];
  const add = (m) => { if (m && m[1].trim()) found.push(m[1].trim()); };
  add(line.match(/^"[^"]+"\s*:\s*"((?:[^"\\]|\\.)*)",?$/));
  add(line.match(/^-?\s*(?:run|script|command|cmd|entrypoint)\s*:\s*[|>]?\s*(.+)$/i));
  add(line.match(/^-\s+(.+)$/));
  add(line.match(/^(?:RUN|CMD|ENTRYPOINT)\s+(.+)$/));
  add(line.match(/^[@$]\s*(.+)$/));
  return found.map((c) => c.replace(/\\"/g, '"'));
}

const matches = (regex, text) => { if (/\[removed\\?\]/.test(String(regex))) return false; try { return new RegExp(regex).test(text); } catch { return false; } };
const inForce = (rec, root) => rec.status === 'active' && !rec.ends_when.some((p) => conditions.endReason(p, root)) && !conditions.staleReason(rec, root);

// { broken: [{ rec, by: [text] }], apply: [rec] } for the files of a diff.
function hold(files, root) {
  const broken = [];
  const apply = [];
  const rules = record.readAll(root).filter((rec) => inForce(rec, root));
  for (const rec of rules) {
    const t = rec.trigger || {};
    const globs = t.path_glob ? glob.splitGlobs(t.path_glob) : rec.applies_to.filter((s) => s !== 'all' && !s.startsWith('task:'));
    const here = files.filter((f) => !globs.length || glob.matches(globs, f.file));
    const by = [];
    if (t.content_regex) {
      for (const f of here) for (const a of f.added) if (matches(t.content_regex, a.text)) by.push(`${f.file}:${a.line}: ${a.text.trim().slice(0, 120)}`);
    } else if (t.command_regex) {
      const task = rec.applies_to.find((s) => s.startsWith('task:'));
      const fromFailure = rec.kind === 'lesson' && rec.said_by === 'observed-failure';
      if (task && !fromFailure) continue; // the pattern only says when the rule comes up
      for (const f of files.filter((x) => COMMAND_FILE.test(x.file))) {
        for (const a of f.added) {
          const runs = commandsOn(a.text).filter((c) => !(fromFailure && lessons.follows(rec, c)));
          if (runs.some((c) => matches(t.command_regex, c))) by.push(`${f.file}:${a.line}: ${a.text.trim().slice(0, 120)}`);
        }
      }
    } else if (globs.length && breaksByBeingThere(rec)) {
      for (const f of here) by.push(`${f.file} is ${f.how}`);
    } else if (globs.length && here.length) {
      apply.push(rec);
    }
    if (by.length) broken.push({ rec, by });
  }
  return { broken, apply, checked: rules.length };
}

// The answer as text, and whether a rule is broken.
function report(files, root, what) {
  const { broken, apply, checked } = hold(files, root);
  const about = (rec) => [`${rec.rule} (id: ${rec.id})`, `    why: ${rec.why || 'no reason was given at the time'}`, `    said by: ${record.sourceWords(rec)}`];
  const lines = [];
  if (broken.length) {
    lines.push(`${broken.length} rule${broken.length === 1 ? ' is' : 's are'} broken by ${what}.`, '');
    for (const { rec, by } of broken) {
      lines.push(`✗ ${about(rec)[0]}`, ...about(rec).slice(1), ...by.slice(0, 5).map((b) => `    broken by: ${b}`));
      if (by.length > 5) lines.push(`    and ${by.length - 5} more`);
      lines.push('');
    }
  } else {
    lines.push(`${what} break${what.endsWith('s') ? '' : 's'} none of the ${checked} rule${checked === 1 ? '' : 's'} in force (${files.length} file${files.length === 1 ? '' : 's'} checked)`);
  }
  if (apply.length) {
    lines.push(`${broken.length ? '' : '\n'}Also agreed for what is changed here (not something a diff can break):`);
    for (const rec of apply) lines.push(`- ${about(rec)[0]}`, ...about(rec).slice(1));
  }
  return { ok: !broken.length, text: lines.join('\n').replace(/\n+$/, '') };
}

// What is staged, as a diff; null when this is not a git checkout.
const stagedDiff = (root) => git(root, ['diff', '--cached', '--no-color', '--unified=0', '--find-renames']);

module.exports = { parseDiff, hold, report, stagedDiff };
