'use strict';

const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { existsSync, rmSync } = require('node:fs');

/** Unique temp SQLite filename: `<tmp>/ceramisys-<name>-<pid>-<rand>.db`. */
function tempDbPath(name = 'test') {
  return path.join(os.tmpdir(), `ceramisys-${name}-${process.pid}-${randomUUID().slice(0, 8)}.db`);
}

/** Best-effort removal of a SQLite file plus its -wal/-shm sidecars. */
function removeDbFiles(filename) {
  for (const suffix of ['', '-wal', '-shm']) {
    const target = `${filename}${suffix}`;
    if (existsSync(target)) {
      try {
        rmSync(target, { force: true });
      } catch {
        // best effort in temp dir
      }
    }
  }
}

/** Serve an Express-style app on an ephemeral loopback port. */
async function startTestServer(app) {
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return {
    server,
    base: `http://127.0.0.1:${port}`,
    async close() {
      // fetch() keep-alive sockets would otherwise stall server.close().
      if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

/** Minimal JSON API client for tests: returns {status, body, text, headers}. */
async function api(base, routePath, { method = 'GET', token, body, headers = {} } = {}) {
  const requestHeaders = { ...headers };
  if (token) requestHeaders.Authorization = `Bearer ${token}`;
  if (body !== undefined) requestHeaders['Content-Type'] = 'application/json';
  const response = await fetch(`${base}${routePath}`, {
    method,
    headers: requestHeaders,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { status: response.status, body: json, text, headers: response.headers };
}

module.exports = {
  tempDbPath,
  removeDbFiles,
  startTestServer,
  api,
  apiRequest: api,
};
