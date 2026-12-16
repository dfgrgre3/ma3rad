'use strict';

// Generic helpers now live in @ceramisys/test-utils; this shim keeps every
// existing `require('./helpers.cjs')` working and adds the sqlite-specific
// opener (sqlite/sqlite3 are central-api's own dependencies).
const { open } = require('sqlite');
const sqlite3 = require('sqlite3').verbose();
const { tempDbPath, removeDbFiles, startTestServer, api } = require('@ceramisys/test-utils');

async function openRawDatabase(filename) {
  return open({ filename, driver: sqlite3.Database });
}

module.exports = {
  tempDbPath,
  removeDbFiles,
  startTestServer,
  api,
  openRawDatabase,
};
