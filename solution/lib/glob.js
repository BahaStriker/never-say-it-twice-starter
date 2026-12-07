'use strict';
// Path globs, as used in applies_to and in a rule's trigger. Supports **, *, ? and {a,b}.
// A folder given without wildcards covers everything under it, and "dir/**" covers dir itself.

function toRegExp(glob) {
  let g = String(glob).trim().replace(/^\.\//, '').replace(/\/+$/, '');
  if (!/[*?{]/.test(g)) g += '/**';
  let out = '';
  for (let i = 0; i < g.length; i++) {
    const ch = g[i];
    if (ch === '*' && g[i + 1] === '*') {
      if (g[i + 2] === '/') { out += '(?:.*/)?'; i += 2; } else { out += '.*'; i += 1; }
    } else if (ch === '*') out += '[^/]*';
    else if (ch === '?') out += '[^/]';
    else if (ch === '{') {
      const end = g.indexOf('}', i);
      if (end === -1) { out += '\\{'; continue; }
      out += '(?:' + g.slice(i + 1, end).split(',').map((s) => s.replace(/[.+^$()|[\]\\]/g, '\\$&')).join('|') + ')';
      i = end;
    } else out += ch.replace(/[.+^$()|[\]\\]/, '\\$&');
  }
  // "src/billing/**" also means src/billing itself.
  out = out.replace(/\/\.\*$/, '(?:/.*)?');
  return new RegExp('^' + out + '$');
}

// True when the project-relative path matches any of the globs (an array or "a,b").
function matches(globs, relPath) {
  const list = Array.isArray(globs) ? globs : splitGlobs(globs);
  return list.some((glob) => toRegExp(glob).test(relPath));
}

// "a,b" into ["a","b"], leaving commas inside {braces} alone.
function splitGlobs(text) {
  const out = [];
  let depth = 0;
  let item = '';
  for (const ch of String(text || '')) {
    if (ch === '{') depth++;
    if (ch === '}') depth--;
    if (ch === ',' && depth === 0) { out.push(item); item = ''; } else item += ch;
  }
  out.push(item);
  return out.map((s) => s.trim()).filter(Boolean);
}

module.exports = { toRegExp, matches, splitGlobs };
