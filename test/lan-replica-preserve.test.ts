import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { REPLICA_LOCAL_PRESERVED_TABLES, REPLICA_LOCAL_SETTING_PREFIXES } from '../src/database/repositories/databaseManager/binaryIO.ts';
import { assertReplicaWriteAllowed, getDatabaseManagerState } from '../src/database/repositories/databaseManager/constants.ts';

test('preserved-local tables are never replica-protected (they must stay writable)', () => {
  const state = getDatabaseManagerState();
  const prev = state.replicaGuard;
  state.replicaGuard = true;
  try {
    for (const t of REPLICA_LOCAL_PRESERVED_TABLES) {
      assert.doesNotThrow(() => assertReplicaWriteAllowed(`INSERT INTO ${t} (id) VALUES (1)`), t);
    }
    assert.ok(REPLICA_LOCAL_SETTING_PREFIXES.length > 0);
  } finally { state.replicaGuard = prev; }
});

import { importDatabaseBytes } from '../src/database/repositories/databaseManager/binaryIO.ts';

const CORE = `
  CREATE TABLE users (id TEXT PRIMARY KEY);
  CREATE TABLE products (id TEXT PRIMARY KEY);
  CREATE TABLE sales_invoices (id TEXT PRIMARY KEY);
  CREATE TABLE system_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE held_orders (id TEXT PRIMARY KEY, note TEXT);
  CREATE TABLE audit_logs (id TEXT PRIMARY KEY, action TEXT);
`;

async function fakeHost() {
  const SQL = await (globalThis as any).initSqlJs();
  const db = new SQL.Database();
  db.run(CORE);
  return { SQL, db, queryCache: new Map(), queryCacheSizeBytes: 0, mutationSeq: 0, scheduleDebouncedSave() {} } as any;
}

test('snapshot import keeps device-local rows and replaces everything else', async () => {
  const host = await fakeHost();
  host.db.run("INSERT INTO products VALUES ('stale-local-product')");
  host.db.run("INSERT INTO held_orders VALUES ('h1','mid-sale')");
  host.db.run("INSERT INTO audit_logs VALUES ('a1','login')");
  host.db.run("INSERT INTO system_settings VALUES ('device.printer','EPSON'),('company.name','Local Name')");

  const hostDb = new host.SQL.Database();
  hostDb.run(CORE);
  hostDb.run("INSERT INTO products VALUES ('p-host')");
  hostDb.run("INSERT INTO audit_logs VALUES ('a1','host-version'),('a2','host-only')");
  hostDb.run("INSERT INTO system_settings VALUES ('company.name','Host Name'),('device.printer','HOST-PRINTER')");
  const bytes = hostDb.export();

  importDatabaseBytes(host, bytes, { preserveLocal: true });
  const q = (sql: string) => host.db.exec(sql)[0]?.values ?? [];

  assert.deepEqual(q('SELECT id FROM products'), [['p-host']], 'non-local data comes from the Host only');
  assert.deepEqual(q('SELECT id, note FROM held_orders'), [['h1', 'mid-sale']], 'in-progress POS state survives');
  assert.deepEqual(q('SELECT action FROM audit_logs ORDER BY id'), [['host-version'], ['host-only']], 'Host wins id conflicts; Host rows kept');
  assert.deepEqual(q("SELECT value FROM system_settings WHERE key='device.printer'"), [['EPSON']], 'device.* setting is local');
  assert.deepEqual(q("SELECT value FROM system_settings WHERE key='company.name'"), [['Host Name']], 'global setting comes from Host');
});

test('snapshot import without preserveLocal still replaces everything', async () => {
  const host = await fakeHost();
  host.db.run("INSERT INTO held_orders VALUES ('h1','mid-sale')");
  const hostDb = new host.SQL.Database();
  hostDb.run(CORE);
  importDatabaseBytes(host, hostDb.export());
  assert.deepEqual(host.db.exec('SELECT id FROM held_orders')[0]?.values ?? [], []);
});
