import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import net from 'node:net';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { ProductService } from '../src/services/domains/products/ProductService.ts';
import { ManufacturingService } from '../src/services/domains/manufacturing/ManufacturingService.ts';
import { createRoutedManufacturingService, MANUFACTURING_LAN_OPS } from '../src/services/domains/manufacturing/manufacturingLanOps.ts';
import { ModuleRegistryService } from '../src/services/domains/config/ModuleRegistryService.ts';
import { registerSalesLanOperations } from '../src/services/domains/lan/lanOperations.ts';
import { listLanOperations } from '../src/services/domains/lan/LanHostBridge.ts';
import { assertReplicaWriteAllowed, getDatabaseManagerState } from '../src/database/repositories/databaseManager/constants.ts';
import type { User } from '../src/types/auth/identity.ts';

const admin: User = {
  id: 'usr_mfg_gw_admin',
  username: 'mfg-gw-admin',
  fullName: 'Manufacturing Gateway Admin',
  role: 'ADMIN',
  isActive: true,
  createdAt: '',
  updatedAt: '',
};

async function boot(): Promise<DatabaseManager> {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  PermissionService.seed();
  db.run(
    `INSERT OR REPLACE INTO users (id, username, password_hash, full_name, role, is_active)
     VALUES ('usr_mfg_gw_admin', 'mfg-gw-admin', 'test', 'Manufacturing Gateway Admin', 'ADMIN', 1)`
  );
  AuthService.setCurrentUser(admin);
  PermissionService.invalidate(admin);
  if (!ModuleRegistryService.isModuleEnabled('manufacturing')) {
    ModuleRegistryService.activate('manufacturing', admin);
    AuthService.setCurrentUser(admin);
    PermissionService.invalidate(admin);
  }
  return db;
}

const GATEWAY_SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'machine-gateway.mjs');
const STRONG_TOKEN = 'test-gateway-token-0123456789';

function runGatewayExpectExit(args: string[], env: Record<string, string | undefined>): Promise<{ code: number | null; output: string }> {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [GATEWAY_SCRIPT, ...args], {
      env: { ...process.env, ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    child.stdout.on('data', (d) => { output += d; });
    child.stderr.on('data', (d) => { output += d; });
    child.on('close', (code) => resolve({ code, output }));
  });
}

async function startGateway(extraArgs: string[] = [], existingDataFile?: string): Promise<{ baseUrl: string; stop: () => Promise<void> }> {
  const dataFile = existingDataFile ?? path.join(mkdtempSync(path.join(tmpdir(), 'mfg-gw-')), 'events.jsonl');
  const child = spawn(process.execPath, [GATEWAY_SCRIPT, '--port', '0', '--data', dataFile, ...extraArgs], {
    env: { ...process.env, MACHINE_GATEWAY_TOKEN: STRONG_TOKEN },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const baseUrl = await new Promise<string>((resolve, reject) => {
    let buf = '';
    child.stdout.on('data', (d) => {
      buf += d;
      const match = /listening on https?:\/\/[^:\s]+:(\d+)/.exec(buf);
      if (match) resolve(`http://127.0.0.1:${match[1]}`);
    });
    child.stderr.on('data', () => undefined);
    child.on('exit', (code) => reject(new Error(`gateway exited early (${code}): ${buf}`)));
    setTimeout(() => reject(new Error('gateway start timed out')), 10000);
  });
  return {
    baseUrl,
    stop: () => new Promise<void>((resolve) => {
      child.once('close', () => resolve());
      child.kill('SIGTERM');
    }),
  };
}

test('machine gateway refuses to start without a strong token', async () => {
  const noToken = await runGatewayExpectExit(['--port', '0'], { MACHINE_GATEWAY_TOKEN: undefined, MACHINE_GATEWAY_TOKEN_FILE: undefined });
  assert.equal(noToken.code, 1);
  assert.match(noToken.output, /MACHINE_GATEWAY_TOKEN is required/);

  const legacy = await runGatewayExpectExit(['--port', '0'], { MACHINE_GATEWAY_TOKEN: 'ceramisys-gateway', MACHINE_GATEWAY_TOKEN_FILE: undefined });
  assert.equal(legacy.code, 1);
  assert.match(legacy.output, /legacy default token/);

  const weak = await runGatewayExpectExit(['--port', '0'], { MACHINE_GATEWAY_TOKEN: 'short', MACHINE_GATEWAY_TOKEN_FILE: undefined });
  assert.equal(weak.code, 1);
  assert.match(weak.output, /at least 16 characters/);
});

test('machine gateway rate-limits repeated authentication failures', async () => {
  const gateway = await startGateway();
  try {
    const statuses: number[] = [];
    for (let i = 0; i < 11; i += 1) {
      const res = await httpRequest(gateway.baseUrl, '/telemetry/pending?after=0');
      statuses.push(res.status);
    }
    assert.deepEqual(statuses.slice(0, 10), Array(10).fill(401));
    assert.equal(statuses[10], 429);
  } finally {
    await gateway.stop();
  }
});

/** Raw HTTP helper — integration.setup replaces global fetch with a WASM loader. */
function httpRequest(baseUrl: string, pathname: string, options: { method?: string; headers?: Record<string, string>; body?: string } = {}): Promise<{ status: number; json: any }> {
  return new Promise((resolve, reject) => {
    const url = new URL(pathname, baseUrl);
    const req = http.request(url, { method: options.method ?? 'GET', headers: options.headers }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (c) => chunks.push(c as Buffer));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve({ status: res.statusCode ?? 0, json: text ? JSON.parse(text) : null });
      });
    });
    req.on('error', reject);
    if (options.body) req.write(options.body);
    req.end();
  });
}

test('machine gateway enforces bearer auth and source allowlist', async () => {
  const gw = await startGateway();
  try {
    const denied = await httpRequest(gw.baseUrl, '/telemetry/pending');
    assert.equal(denied.status, 401);

    const wrong = await httpRequest(gw.baseUrl, '/telemetry/pending', { headers: { authorization: 'Bearer wrong-token-value-0000' } });
    assert.equal(wrong.status, 401);

    const push = await httpRequest(gw.baseUrl, '/telemetry', {
      method: 'POST',
      headers: { authorization: `Bearer ${STRONG_TOKEN}`, 'content-type': 'application/json' },
      body: JSON.stringify({ controllerRef: 'PRESS-01', eventType: 'STATUS', status: 'RUNNING' }),
    });
    assert.equal(push.status, 200);

    const pending = await httpRequest(gw.baseUrl, '/telemetry/pending?after=0', { headers: { authorization: `Bearer ${STRONG_TOKEN}` } });
    assert.equal(pending.status, 200);
    assert.equal(pending.json.events.length, 1);
  } finally {
    await gw.stop();
  }

  const restricted = await startGateway(['--allow', '10.0.0.0/8']);
  try {
    const res = await httpRequest(restricted.baseUrl, '/health', { headers: { authorization: `Bearer ${STRONG_TOKEN}` } });
    assert.equal(res.status, 403);
  } finally {
    await restricted.stop();
  }
});

test('machine gateway never reissues an acknowledged sequence after restart', async () => {
  const dataFile = path.join(mkdtempSync(path.join(tmpdir(), 'mfg-gw-seq-')), 'events.jsonl');
  const headers = { authorization: `Bearer ${STRONG_TOKEN}`, 'content-type': 'application/json' };
  let gw = await startGateway([], dataFile);
  try {
    const first = await httpRequest(gw.baseUrl, '/telemetry', {
      method: 'POST', headers,
      body: JSON.stringify({ source: 'plc-a', eventType: 'PRODUCTION', producedDelta: 5 }),
    });
    assert.equal(first.status, 200);
    assert.deepEqual(first.json.seqs, [1]);

    const ack = await httpRequest(gw.baseUrl, '/telemetry/ack', {
      method: 'POST', headers, body: JSON.stringify({ after: 1 }),
    });
    assert.equal(ack.status, 200);
    assert.equal(ack.json.acked, 1);
  } finally {
    await gw.stop();
  }

  gw = await startGateway([], dataFile);
  try {
    const second = await httpRequest(gw.baseUrl, '/telemetry', {
      method: 'POST', headers,
      body: JSON.stringify({ source: 'plc-a', eventType: 'PRODUCTION', producedDelta: 3 }),
    });
    assert.equal(second.status, 200);
    assert.ok(second.json.seqs[0] > 1, 'the sequence continues after the acknowledged cursor');

    const pending = await httpRequest(gw.baseUrl, '/telemetry/pending?after=1', { headers });
    assert.ok(pending.json.events.some((event: any) => event.seq === second.json.seqs[0]), 'the new event is visible to the consumer');
  } finally {
    await gw.stop();
  }
});

test('machine gateway rejects an acknowledgement beyond the highest issued sequence', async () => {
  const gw = await startGateway();
  try {
    const headers = { authorization: `Bearer ${STRONG_TOKEN}`, 'content-type': 'application/json' };
    const ack = await httpRequest(gw.baseUrl, '/telemetry/ack', {
      method: 'POST', headers, body: JSON.stringify({ after: 1 }),
    });
    assert.equal(ack.status, 400);
    assert.match(String(ack.json.error), /highest issued sequence/);
  } finally {
    await gw.stop();
  }
});

test('machine gateway keeps externalId dedupe after acknowledgement and restart', async () => {
  const dataFile = path.join(mkdtempSync(path.join(tmpdir(), 'mfg-gw-dedup-')), 'events.jsonl');
  const headers = { authorization: `Bearer ${STRONG_TOKEN}`, 'content-type': 'application/json' };
  const event = { source: 'plc-a', externalId: 'evt-42', eventType: 'PRODUCTION', producedDelta: 5 };

  let gw = await startGateway([], dataFile);
  try {
    const first = await httpRequest(gw.baseUrl, '/telemetry', { method: 'POST', headers, body: JSON.stringify(event) });
    assert.equal(first.status, 200);
    assert.equal(first.json.accepted, 1);
    const ack = await httpRequest(gw.baseUrl, '/telemetry/ack', {
      method: 'POST', headers, body: JSON.stringify({ after: first.json.seqs[0] }),
    });
    assert.equal(ack.status, 200);
  } finally {
    await gw.stop();
  }

  gw = await startGateway([], dataFile);
  try {
    const retry = await httpRequest(gw.baseUrl, '/telemetry', { method: 'POST', headers, body: JSON.stringify(event) });
    assert.equal(retry.status, 200);
    assert.equal(retry.json.accepted, 0);
    assert.equal(retry.json.duplicates.length, 1);
    const pending = await httpRequest(gw.baseUrl, '/telemetry/pending?after=0', { headers });
    assert.equal(pending.json.events.length, 0, 'the duplicate is not stored again');
  } finally {
    await gw.stop();
  }
});

test('machine gateway resumes sequencing from a compacted store with a legacy ack file', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'mfg-gw-compact-'));
  const dataFile = path.join(dir, 'events.jsonl');
  writeFileSync(dataFile, '');
  writeFileSync(`${dataFile}.ack`, '7');

  const gw = await startGateway([], dataFile);
  try {
    const headers = { authorization: `Bearer ${STRONG_TOKEN}`, 'content-type': 'application/json' };
    const push = await httpRequest(gw.baseUrl, '/telemetry', {
      method: 'POST', headers,
      body: JSON.stringify({ source: 'plc-a', eventType: 'PRODUCTION', producedDelta: 1 }),
    });
    assert.equal(push.status, 200);
    assert.ok(push.json.seqs[0] > 7, 'a compacted store must not restart the sequence at 1');
    const pending = await httpRequest(gw.baseUrl, '/telemetry/pending?after=7', { headers });
    assert.equal(pending.json.events.length, 1);
  } finally {
    await gw.stop();
  }
});

test('machine gateway recovers dedupe when a crash left acknowledged events uncompacted', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'mfg-gw-crash-'));
  const dataFile = path.join(dir, 'events.jsonl');
  const event = {
    seq: 3, receivedAt: new Date().toISOString(), clientId: 'gateway',
    source: 'plc-a', externalId: 'evt-crash', eventType: 'PRODUCTION',
  };
  writeFileSync(dataFile, `${JSON.stringify(event)}\n`);
  writeFileSync(`${dataFile}.ack`, JSON.stringify({ ackCursor: 3, highWaterSeq: 3 }));

  const gw = await startGateway([], dataFile);
  try {
    const headers = { authorization: `Bearer ${STRONG_TOKEN}`, 'content-type': 'application/json' };
    const retry = await httpRequest(gw.baseUrl, '/telemetry', {
      method: 'POST', headers,
      body: JSON.stringify({ source: 'plc-a', externalId: 'evt-crash', eventType: 'PRODUCTION' }),
    });
    assert.equal(retry.status, 200);
    assert.equal(retry.json.accepted, 0);
    assert.equal(retry.json.duplicates.length, 1);
  } finally {
    await gw.stop();
  }
});

test('gateway configuration rejects insecure LAN http and weak/legacy tokens', async () => {
  const db = await boot();
  const service = new ManufacturingService();
  try {
    await assert.rejects(
      service.saveMachineGatewayConfig({ enabled: true, url: 'http://192.168.1.50:8800', token: STRONG_TOKEN }),
      /https:\/\//,
    );
    await assert.rejects(
      service.saveMachineGatewayConfig({ enabled: true, url: 'https://192.168.1.50:8800', token: 'short' }),
      /16 حرفاً/,
    );
    await assert.rejects(
      service.saveMachineGatewayConfig({ enabled: true, url: 'https://192.168.1.50:8800', token: 'ceramisys-gateway' }),
      /الافتراضي القديم/,
    );
    // Rejected saves must not partially apply.
    const cfg = service.getMachineGatewayConfig();
    assert.equal(cfg.enabled, false);

    const saved = await service.saveMachineGatewayConfig({ enabled: true, url: 'https://192.168.1.50:8800', token: STRONG_TOKEN, pollSeconds: 5 });
    assert.equal(saved.enabled, true);
    assert.equal(saved.url, 'https://192.168.1.50:8800');
    assert.equal(saved.hasToken, true);

    // A legacy stored token is also rejected when polling (no network call).
    db.run("INSERT OR REPLACE INTO system_settings (key, value) VALUES ('machine_gateway.token', 'ceramisys-gateway')");
    const poll = await service.pollMachineGateway();
    assert.equal(poll.polled, true);
    assert.equal(poll.ingested, 0);
    assert.match(poll.error ?? '', /الافتراضي القديم/);
  } finally {
    db.run("DELETE FROM system_settings WHERE key LIKE 'machine_gateway.%'");
  }
});

test('freezeStandardCost is a routed LAN op served by the Host and works through the routed service', async () => {
  await boot();
  assert.ok((MANUFACTURING_LAN_OPS as readonly string[]).includes('freezeStandardCost'));
  registerSalesLanOperations();
  assert.ok(listLanOperations().includes('manufacturing.freezeStandardCost'));

  const service = new ManufacturingService();
  const routed = createRoutedManufacturingService();
  let seq = 0;
  const createProduct = (name: string) => new ProductService().createProduct({
    sku: `MFG-GW-SKU-${++seq}-${Date.now()}`,
    barcode: `MFG-GW-BAR-${seq}-${Date.now()}`,
    name,
    categoryId: 'cat_floor',
    brandId: 'br_cleo',
  } as any).id;

  const product = createProduct('Gateway costed good');
  const component = createProduct('Gateway component');
  DatabaseManager.getInstance().run('UPDATE products SET cost_price = 1000 WHERE id = ?', [component]);
  const bom = await service.createBom({
    productId: product,
    name: 'Gateway costed BOM',
    items: [{ componentProductId: component, quantity: 2 }],
  });
  service.activateBom(bom.id);

  const snap = await routed.freezeStandardCost(product);
  assert.equal(snap.version, 1);
  assert.ok(snap.totalCost > 0);
  const history = routed.listStandardCosts();
  assert.ok(history.some((row) => row.id === snap.id));
});

test('machine gateway Modbus TCP connector polls holding registers into the event store', async () => {
  const registers = new Map<number, number>([[100, 725], [101, 1], [102, 3]]);
  const plc = net.createServer((socket) => {
    socket.on('data', (chunk) => {
      const transactionId = chunk.readUInt16BE(0);
      const unitId = chunk.readUInt8(6);
      const fn = chunk.readUInt8(7);
      assert.equal(fn, 3, 'the connector reads holding registers');
      const start = chunk.readUInt16BE(8);
      const count = chunk.readUInt16BE(10);
      const data = Buffer.alloc(count * 2);
      for (let i = 0; i < count; i += 1) data.writeUInt16BE(registers.get(start + i) ?? 0, i * 2);
      const pdu = Buffer.concat([Buffer.from([3, count * 2]), data]);
      const mbap = Buffer.alloc(7);
      mbap.writeUInt16BE(transactionId, 0);
      mbap.writeUInt16BE(0, 2);
      mbap.writeUInt16BE(pdu.length + 1, 4);
      mbap.writeUInt8(unitId, 6);
      socket.write(Buffer.concat([mbap, pdu]));
    });
    socket.on('error', () => undefined);
  });
  await new Promise<void>((resolve) => plc.listen(0, '127.0.0.1', resolve));
  const plcPort = (plc.address() as any).port;
  const configFile = path.join(mkdtempSync(path.join(tmpdir(), 'mfg-gw-conn-')), 'connectors.json');
  writeFileSync(configFile, JSON.stringify({
    connectors: [{
      type: 'modbus-tcp', host: '127.0.0.1', port: plcPort, unitId: 1, intervalMs: 200, timeoutMs: 2000,
      machines: [{
        controllerRef: 'PRESS-01',
        registers: { producedQty: 100, status: 101, scrapQty: 102 },
        statusMap: { '0': 'STOPPED', '1': 'RUNNING', '2': 'BREAKDOWN' },
      }],
    }],
  }));

  const gw = await startGateway(['--connector-config', configFile]);
  try {
    let event: any;
    const deadline = Date.now() + 8000;
    while (Date.now() < deadline && !event) {
      const res = await httpRequest(gw.baseUrl, '/telemetry/pending?after=0', { headers: { authorization: `Bearer ${STRONG_TOKEN}` } });
      event = res.json.events.find((e: any) => e.controllerRef === 'PRESS-01');
      if (!event) await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.ok(event, 'the connector pushed an event through the gateway');
    assert.equal(event.producedQty, 725);
    assert.equal(event.scrapQty, 3);
    assert.equal(event.status, 'RUNNING');
    assert.equal(event.eventType, 'PRODUCTION');
    assert.match(String(event.source), /modbus/);

    // Unchanged register values are not appended again (change detection).
    const before = (await httpRequest(gw.baseUrl, '/telemetry/pending?after=0', { headers: { authorization: `Bearer ${STRONG_TOKEN}` } })).json.events.length;
    await new Promise((resolve) => setTimeout(resolve, 500));
    const after = (await httpRequest(gw.baseUrl, '/telemetry/pending?after=0', { headers: { authorization: `Bearer ${STRONG_TOKEN}` } })).json.events.length;
    assert.equal(after, before);
  } finally {
    await gw.stop();
    await new Promise<void>((resolve) => plc.close(() => resolve()));
  }
});

test('machine gateway refuses an unknown connector type', async () => {
  const configFile = path.join(mkdtempSync(path.join(tmpdir(), 'mfg-gw-conn-bad-')), 'connectors.json');
  writeFileSync(configFile, JSON.stringify({ connectors: [{ type: 'opc-ua-unknown', host: '127.0.0.1' }] }));
  const result = await runGatewayExpectExit(['--port', '0', '--connector-config', configFile], { MACHINE_GATEWAY_TOKEN: STRONG_TOKEN });
  assert.equal(result.code, 1);
  assert.match(result.output, /نوع الموصل/);
});

test('replica blocks direct writes to standard-cost tables', () => {
  const state = getDatabaseManagerState();
  const previous = state.replicaGuard;
  state.replicaGuard = true;
  try {
    assert.throws(() => assertReplicaWriteAllowed('INSERT INTO manufacturing_standard_costs (id) VALUES (1)'));
    assert.throws(() => assertReplicaWriteAllowed('UPDATE manufacturing_standard_cost_lines SET cost = 1'));
    assert.doesNotThrow(() => assertReplicaWriteAllowed('SELECT * FROM manufacturing_standard_costs'));
  } finally {
    state.replicaGuard = previous;
  }
});
