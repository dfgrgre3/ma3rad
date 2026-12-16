import './integration.setup.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRequire } from 'node:module';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';

const requireCjs = createRequire(import.meta.url);
const { createMainDatabaseEngine } = requireCjs('../electron/mainDatabase.js') as any;

/**
 * End-to-end: DatabaseManager boots its full schema (all migrations) on the
 * main-process backend — live database in the engine, sql.js only for
 * scratch copies. The preload bridge is replaced by an in-process transport
 * delegating to the real mainDatabase engine.
 */
test('DatabaseManager initializes on the main-process backend and round-trips import', async () => {
  const engine = createMainDatabaseEngine();
  const envelope = (req: any) => engine.handle(req);
  const win = (globalThis as any).window;
  win.ceramisys = {
    ...(win.ceramisys ?? {}),
    dbMain: {
      call: async (req: any) => (req?.op === 'openFromFile' ? { ok: true, data: { loaded: false } } : envelope(req)),
      sendSync: (req: any) => envelope(req),
    },
  };

  const manager = DatabaseManager.getInstance();
  await manager.initialize();

  assert.equal(manager.getDatabaseBackend(), 'main-process');
  // Renderer sql.js/WASM engine must never load in main-process mode:
  // scratch work (import checks, replica sanitize) runs in the main engine.
  assert.equal((manager as any).SQL, null);
  const admins = manager.query<{ username: string }>("SELECT username FROM users WHERE username = 'admin'");
  assert.equal(admins.length, 1);

  manager.executeTransaction((db) => {
    db.run('INSERT INTO categories (id, name) VALUES (?, ?)', ['cat_main_db_probe', 'Probe Category']);
  });
  const found = manager.query<{ name: string }>('SELECT name FROM categories WHERE id = ?', ['cat_main_db_probe']);
  assert.equal(found[0]?.name, 'Probe Category');

  // Async service reads now take the main-process transport (no sendSync)
  // and must not consume a statement seq (reads are not mutations).
  const { execAsync, runAsync } = await import('../src/database/databaseAsyncService.ts');
  const { getHostStatementSeq } = await import('../src/database/repositories/databaseManager/mutationSync.ts');
  const engineSeq = () => engine._internal.live.getSeq() as number;
  const seqBeforeAsyncRead = engineSeq();
  const asyncRows = await manager.queryAsync<{ name: string }>('SELECT name FROM categories WHERE id = ?', ['cat_main_db_probe']);
  assert.equal(asyncRows[0]?.name, 'Probe Category');
  assert.equal(engineSeq(), seqBeforeAsyncRead, 'queryAsync must not consume a statement seq');

  // Async writes on the main backend execute in the engine without sendSync
  // and keep the shared statement-seq authority in lockstep (LAN deltas and
  // snapshot barriers). Bookkeeping matches the synchronous run path.
  assert.equal(getHostStatementSeq(), engineSeq(), 'sync writes adopt the engine seq');
  await execAsync('CREATE TABLE async_probe (id TEXT PRIMARY KEY, v TEXT)');
  assert.equal(getHostStatementSeq(), engineSeq(), 'execAsync adopts the engine seq');
  await runAsync('INSERT INTO async_probe (id, v) VALUES (?, ?)', ['p1', 'async-value']);
  assert.equal(getHostStatementSeq(), engineSeq(), 'runAsync adopts the engine seq');
  assert.equal(
    manager.query<{ v: string }>('SELECT v FROM async_probe WHERE id = ?', ['p1'])[0]?.v,
    'async-value',
  );
  // Read-only raw async query: same result sets as exec, no seq consumed.
  const seqBeforeRead = engineSeq();
  const rawSets = await manager.execRawAsync('SELECT COUNT(*) AS c FROM async_probe');
  assert.equal(Number(rawSets[0]?.values[0]?.[0]), 1);
  assert.equal(engineSeq(), seqBeforeRead, 'read-only async query must not consume a statement seq');

  // Export -> import keeps the live database in the main process.
  const bytes = manager.exportDatabaseBytes();
  assert.equal(Buffer.from(bytes.subarray(0, 16)).toString(), 'SQLite format 3\u0000');
  manager.importDatabaseBytes(bytes);
  assert.equal(manager.getDatabaseBackend(), 'main-process');
  assert.equal(getHostStatementSeq(), engineSeq(), 'import reset stays aligned with the engine seq');
  const afterImport = manager.query<{ name: string }>('SELECT name FROM categories WHERE id = ?', ['cat_main_db_probe']);
  assert.equal(afterImport[0]?.name, 'Probe Category');
  manager.executeTransaction((db) => {
    db.run('INSERT INTO categories (id, name) VALUES (?, ?)', ['cat_after_import', 'After Import']);
  });
  assert.equal(getHostStatementSeq(), engineSeq(), 'writes after import adopt the engine seq');
  await runAsync('UPDATE categories SET name = ? WHERE id = ?', ['After Import Async', 'cat_after_import']);
  assert.equal(getHostStatementSeq(), engineSeq());
  assert.equal(
    manager.query<{ name: string }>('SELECT name FROM categories WHERE id = ?', ['cat_after_import'])[0]?.name,
    'After Import Async',
  );

  // Scratch paths in the main engine: sanitized LAN replica + inspection.
  const replica = manager.exportReplicaSnapshot();
  const inspection = manager.inspectDatabaseBinary(replica);
  assert.equal(inspection.valid, true);
  assert.ok(inspection.productsCount >= 0);
  const sheets = manager.readImportTablesBinary(replica);
  const usersSheet = sheets.find((s) => s.name === 'users');
  assert.ok(usersSheet, 'replica contains users table');
  const adminRow = usersSheet.rows.find((r) => r.username === 'admin');
  assert.equal(adminRow?.password_hash, '!', 'replica must strip credential hashes');
  assert.ok(adminRow?.pin_code == null, 'replica must strip PINs');

  // Retention prune runs against the main engine without renderer sql.js.
  const retention = await manager.runRetentionPrune();
  assert.equal(retention.skipped, undefined);
});
