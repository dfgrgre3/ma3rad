const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const { tempDbPath, removeDbFiles, startTestServer, api } = require('../src/index');

test('tempDbPath is unique and in the OS temp dir', () => {
  const a = tempDbPath('x');
  const b = tempDbPath('x');
  assert.notEqual(a, b);
  assert.match(a, /ceramisys-x-\d+-[0-9a-f]{8}\.db$/);
});

test('removeDbFiles removes db, wal and shm', () => {
  const p = tempDbPath('cleanup');
  for (const s of ['', '-wal', '-shm']) fs.writeFileSync(p + s, 'x');
  removeDbFiles(p);
  for (const s of ['', '-wal', '-shm']) assert.equal(fs.existsSync(p + s), false);
  removeDbFiles(p); // idempotent on missing files
});

test('startTestServer + api round-trip JSON, token and errors', async (t) => {
  const app = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      if (req.url === '/echo') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ auth: req.headers.authorization || null, body: body ? JSON.parse(body) : null }));
      } else if (req.url === '/text') {
        res.writeHead(418); res.end('teapot');
      } else { res.writeHead(404); res.end('{}'); }
    });
  });
  const handle = await startTestServer(app);
  t.after(() => handle.close());

  const ok = await api(handle.base, '/echo', { method: 'POST', token: 'tok', body: { a: 1 } });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.auth, 'Bearer tok');
  assert.deepEqual(ok.body.body, { a: 1 });

  const txt = await api(handle.base, '/text');
  assert.equal(txt.status, 418);
  assert.equal(txt.body, null);
  assert.equal(txt.text, 'teapot');
});
