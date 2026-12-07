'use strict';
// What the plugin needs to remember during one session only: which record is waiting to be
// completed, which rules were already shown, recent failed commands. It lives in the temp
// folder, never in the project, and is written through safeWrite like everything else.

const fs = require('fs');
const path = require('path');
const { sessionDir } = require('./project');
const { safeWrite } = require('./safe-write');

const fileFor = (sessionId) => path.join(sessionDir(sessionId), 'state.json');

function load(sessionId) {
  const fresh = { pending: [], shown: [], failures: [] };
  try { return { ...fresh, ...JSON.parse(fs.readFileSync(fileFor(sessionId), 'utf8')) }; } catch { return fresh; }
}

function save(sessionId, state, root) {
  safeWrite(fileFor(sessionId), JSON.stringify(state, null, 2) + '\n', root);
}

module.exports = { load, save, fileFor };
