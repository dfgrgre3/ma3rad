const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const host = require('../electron/lanHostServer');
const client = require('../electron/lanClient');

const PORT = 47941;
const ipc = () => { const h = {}; const on = {}; return { h, on, handle: (c, f) => { h[c] = f; }, onFn: (c, f) => { on[c] = f; }, api: { handle: (c, f) => { h[c] = f; }, on: (c, f) => { on[c] = f; } } }; };

test('client pairs, calls the host, downloads a snapshot and receives change events', async () => {
  const hostIpc = ipc();
  const events = [];
  const fakeWc = {
    isDestroyed: () => false,
    send: (ch, req) => {
      if (ch !== 'lan-host:request') return;
      const data = req.op === 'db.snapshot'
        ? { base64: Buffer.alloc(200000, 7).toString('base64'), seq: 5, size: 200000 }
        : { echo: req.payload, code: req.device.deviceCode };
      setImmediate(() => hostIpc.on['lan-host:response'](null, { id: req.id, ok: true, data }));
    },
  };
  host.register({ ipcMain: hostIpc.api, getWebContents: () => fakeWc, validateIpcSender: () => true, userDataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'h-')) });
  await hostIpc.h['lanHost:configure'](null, { enabled: true, port: PORT });
  await new Promise((r) => setTimeout(r, 100));

  const clientIpc = ipc();
  const clientWc = { isDestroyed: () => false, send: (_c, e) => events.push(e) };
  client.register({ ipcMain: clientIpc.api, getWebContents: () => clientWc, validateIpcSender: () => true, userDataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'c-')) });

  const { code } = await hostIpc.h['lanHost:create-pairing-code']();
  const cfg = await clientIpc.h['lanClient:pair'](null, { hostUrl: `127.0.0.1:${PORT}`, code, name: 'كاشير 2' });
  assert.equal(cfg.paired, true);
  assert.equal(cfg.deviceCode, 'D2');
  assert.equal(cfg.role, 'client');
  assert.equal('secret' in cfg, false, 'secret must never be exposed to the renderer');

  const out = await clientIpc.h['lanClient:call'](null, { op: 'ping', payload: { a: 1 } });
  assert.deepEqual(out, { echo: { a: 1 }, code: 'D2' });

  const snapCall = await clientIpc.h['lanClient:call'](null, { op: 'db.snapshot', payload: {} });
  assert.equal(snapCall.encoding, 'gzip', 'host main process gzips large snapshots before the wire');
  assert.equal(snapCall.size, 200000, 'raw size preserved alongside the compressed payload');
  assert.equal(snapCall.seq, 5);
  assert.ok(snapCall.base64.length < 5000, 'compressed payload is far smaller on the wire');

  const snap = await clientIpc.h['lanClient:snapshot']();
  assert.equal(snap.bytes.length, 200000, 'client main process gunzips transparently');
  assert.equal(snap.bytes[0], 7);
  assert.equal(snap.bytes[199999], 7);
  assert.equal(snap.seq, 5);

  await new Promise((r) => setTimeout(r, 300));
  hostIpc.on['lan-host:broadcast'](null, { type: 'changed', entity: 'sales_invoice' });
  await new Promise((r) => setTimeout(r, 300));
  assert.ok(events.some((e) => e.type === 'connected'));
  assert.ok(events.some((e) => e.type === 'changed' && e.entity === 'sales_invoice'));

  // Pinning: an impostor on the LAN with its own certificate is refused, even
  // though it listens where the Host used to be.
  const https = require('node:https');
  const lanTls = require('../electron/lanTls');
  const impostorId = lanTls.generateIdentity('Impostor');
  const impostor = https.createServer({ key: impostorId.keyPem, cert: impostorId.certPem }, (_q, r) => { r.end('{"ok":true,"data":{"pwned":true}}'); });
  await new Promise((r) => impostor.listen(PORT + 1, '127.0.0.1', r));
  const realUrl = client.publicConfig().hostUrl;
  client._internal.overrideHostUrl(`https://127.0.0.1:${PORT + 1}`);
  await assert.rejects(() => clientIpc.h['lanClient:call'](null, { op: 'ping' }), /بأمان|certificate|self.signed|unable/i);
  client._internal.overrideHostUrl(realUrl);
  impostor.close();
  assert.equal(client.publicConfig().hostFingerprint.length, 64);

  clientIpc.h['lanClient:unpair']();
  await hostIpc.h['lanHost:configure'](null, { enabled: false });
});
