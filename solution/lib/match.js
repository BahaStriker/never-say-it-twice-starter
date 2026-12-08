'use strict';
// Does a tool call touch a rule? The rule's trigger says how to recognise it:
// which tools, which paths, which commands, which content.
//
// For Bash, paths are found by reading the command's words. That is best effort: a path
// built by a script or a variable is not seen.

const path = require('path');
const glob = require('./glob');
const lessons = require('./lessons');
const { TASKS } = require('./detect');
const { relative } = require('./project');
const { bansChanging } = require('./detect');

// A shell command that changes files, as far as its words show.
const CHANGES_FILES = /(^|[;&|]\s*|\bxargs\s+|\bsudo\s+)(rm|mv|cp|touch|mkdir|rmdir|chmod|chown|truncate|tee|dd|ln|patch|install)\b|\|\s*tee\b|\bsed\s+(-[a-zA-Z]*i|--in-place)|\bperl\s+-[a-zA-Z]*i|\bgit\s+(mv|rm|checkout|restore|apply|stash|clean|reset)\b/;

// The files a command redirects its output into: `> file`, `>> file`. Not `2>&1` and not
// `/dev/null`: `ls dir 2>&1 | head` writes nothing.
function redirectTargets(command) {
  return [...String(command).matchAll(/(?:^|[^&>])>>?\s*(?!&)([^\s;&|<>]+)/g)].map((m) => m[1].replace(/^['"]|['"]$/g, ''))
    .filter((target) => target !== '/dev/null');
}

const FILE_TOOLS = { Edit: 'Edit', MultiEdit: 'Edit', NotebookEdit: 'Edit', Write: 'Write' };

// The project-relative paths a Bash command names.
function pathsInCommand(command, cwd, root) {
  const words = String(command).split(/[\s;&|<>()]+/).map((w) => w.replace(/^['"]+|['"]+$/g, '')).filter(Boolean);
  // After `cd some/dir`, later words are relative to that folder.
  const bases = [cwd];
  words.forEach((word, i) => { if (word === 'cd' && words[i + 1]) bases.push(path.resolve(cwd, words[i + 1])); });
  const found = new Set();
  for (const word of words) {
    if (word.startsWith('-') || word.length > 300) continue;
    for (const base of bases) {
      const rel = relative(root, path.resolve(base, word));
      if (rel) found.add(rel);
    }
  }
  return [...found];
}

// Is any change in the rule's folder against it? Only when the rule bans changing that
// folder ("never edit src/billing"). A prohibition about something else that happens to
// live there ("never add a dependency to src/mcp") is brought up before the first edit
// instead, and Claude decides whether the edit goes against it.
const breaksByBeingThere = (rec) => rec.kind === 'prohibition' && bansChanging(rec);

// A pattern that lost a part to the scrubber matches nothing. ("[removed]" left in a
// regular expression would be read as "one of the letters r, e, m, o, v, d" and stop
// commands the rule never meant.) The rule then no longer enforces; it never misfires.
const lostAPart = (regex) => /\[removed\\?\]/.test(String(regex));
function test(regex, text) {
  if (lostAPart(regex)) return false;
  try { return new RegExp(regex).test(text); } catch { return false; }
}

// How a tool call touches a rule:
//   'breaks'  the call itself goes against the rule (a prohibited path or command);
//   'moment'  the call is in the rule's territory, which is the moment to bring it up;
//   null      the rule has nothing to do with this call.
function touches(rec, input, root) {
  const trigger = rec.trigger || {};
  const scopeGlobs = rec.applies_to.filter((s) => s !== 'all' && !s.startsWith('task:'));
  const globs = trigger.path_glob ? glob.splitGlobs(trigger.path_glob) : scopeGlobs;
  const tools = trigger.tools && trigger.tools.length ? trigger.tools : ['Edit', 'Write', 'Bash'];
  const toolInput = input.tool_input || {};
  const cwd = input.cwd || root;

  const fileTool = FILE_TOOLS[input.tool_name];
  if (fileTool) {
    if (!tools.includes(fileTool) && !(fileTool === 'Edit' && tools.includes('Write')) && !(fileTool === 'Write' && tools.includes('Edit'))) return null;
    const rel = relative(root, toolInput.file_path || toolInput.notebook_path || '');
    if (!rel) return null;
    if (globs.length && !glob.matches(globs, rel)) return null;
    const content = [toolInput.content, toolInput.new_string, toolInput.new_source,
      ...(Array.isArray(toolInput.edits) ? toolInput.edits.map((e) => e.new_string) : [])].filter(Boolean).join('\n');
    if (trigger.content_regex) return test(trigger.content_regex, content) ? 'breaks' : null;
    if (!globs.length) return null; // a rule recognised by commands only
    return breaksByBeingThere(rec) ? 'breaks' : 'moment';
  }

  if (input.tool_name === 'Bash') {
    if (!tools.includes('Bash')) return null;
    const command = String(toolInput.command || '');
    if (trigger.command_regex) {
      const task = rec.applies_to.find((s) => s.startsWith('task:'));
      // A lesson from a failed command about how a task runs here ("run the tests with X"):
      // its pattern names the ways that are known to fail. Those are against it; X itself
      // never is; and any other command for that task is the moment to bring it up.
      // (When its pattern is only the task's own, it knows no failing ways: a reminder then.)
      const taskPattern = task && TASKS[task.slice(5)] ? TASKS[task.slice(5)].command : null;
      if (task && rec.kind === 'lesson' && rec.said_by === 'observed-failure') {
        if (trigger.command_regex !== taskPattern && test(trigger.command_regex, command)) return 'breaks';
        if (lessons.follows(rec, command)) return null;
        return lessons.taskOf(command) === task.slice(5) || (taskPattern && test(taskPattern, command)) ? 'moment' : null;
      }
      if (!test(trigger.command_regex, command)) return null;
      // A pattern that stands for a task ("when running tests, ...") only says when the
      // rule comes up; running the task is never against it. Any other pattern names the
      // command not to run.
      return task ? 'moment' : 'breaks';
    }
    if (trigger.content_regex || !globs.length) return null;
    // Either a command that changes files and names a path of the rule, or output sent
    // into a file of the rule. Reading there is not touching it.
    const written = redirectTargets(command).map((target) => relative(root, path.resolve(cwd, target))).filter(Boolean);
    const changes = CHANGES_FILES.test(command) && pathsInCommand(command, cwd, root).some((rel) => glob.matches(globs, rel));
    if (!changes && !written.some((rel) => glob.matches(globs, rel))) return null;
    return breaksByBeingThere(rec) ? 'breaks' : 'moment';
  }
  return null;
}

module.exports = { touches, pathsInCommand, breaksByBeingThere, CHANGES_FILES, lostAPart };
