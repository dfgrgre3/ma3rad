import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRequire } from 'node:module';
import {
  createMainDbFacade,
  getSystemMainDbTransport,
  isMainDbBackendEnabled,
  openScratchDb,
  type MainDbTransport,
} from '../src/database/mainDbFacade.ts';

const requireCjs = createRequire(import.meta.url);
const { createMainDatabaseEngine } = requireCjs('../electron/mainDatabase.js') as any;

/** In-process transport backed by the real main-process engine. */
function engineTransport() {
  const engine = createMainDatabaseEngine();
  const handle = (req: any) => {
    const res = engine.handle(req);
    if (!res.ok) {
      const error = new Error(res.error) as Error & { statementSeq?: number };
      if (typeof res.seq === 'number') error.statementSeq = res.seq;
      throw error;
    }
    return res.data;
  };
  const transport: MainDbTransport = {
    sync: (req) => handle(req),
    call: async (req) => handle(req),
  };
  return { engine, transport, handle };
}

test('main-db facade is inert outside Electron (Node tests, browser build)', () => {
  assert.equal(getSystemMainDbTransport(), null);
  assert.equal(isMainDbBackendEnabled(), false);
});

test('facade: sql.js-shaped run/exec/prepare/export over the main engine', async () => {
  const { transport, handle } = engineTransport();
  handle({ op: 'open' });
  const db = createMainDbFacade(transport) as any;

  db.exec('CREATE TABLE items (id INTEGER PRIMARY KEY, name TEXT, qty INTEGER)');
  assert.equal(db.getLastStatementSeq(), 1);
  db.run('INSERT INTO items(name, qty) VALUES (?, ?)', ['one', 1]);
  db.run('INSERT INTO items(name, qty) VALUES (?, ?)', ['two', 2]);
  assert.equal(db.getLastStatementSeq(), 3);
  assert.equal(db.getRowsModified(), 1);

  // exec returns sql.js result sets, params bound.
  const sets = db.exec('SELECT name, qty FROM items WHERE qty > ?', [1]);
  assert.deepEqual(sets, [{ columns: ['name', 'qty'], values: [['two', 2]] }]);
  assert.equal(db.getLastStatementSeq(), 4);
  // Fast-path reads never consume a sequence number.
  db.queryAll('SELECT name FROM items');
  assert.equal(db.getLastStatementSeq(), 4);

  // prepare/bind/step/getAsObject/free — the pattern DatabaseManager.query
  // and migrations use.
  const stmt = db.prepare('SELECT name FROM items ORDER BY id');
  stmt.bind([]);
  const names: string[] = [];
  while (stmt.step()) names.push(String(stmt.getAsObject().name));
  stmt.free();
  assert.deepEqual(names, ['one', 'two']);

  // step() without bind() — sql.js allows it; binaryIO's table scan uses it.
  const scan = db.prepare('SELECT name FROM items ORDER BY id');
  const scanned: string[] = [];
  while (scan.step()) scanned.push(String(scan.getAsObject().name));
  scan.free();
  assert.deepEqual(scanned, ['one', 'two']);

  // runMany: one round trip for bulk inserts (retention archive pattern).
  const seqBeforeMany = db.getLastStatementSeq();
  const many = db.runMany('INSERT INTO items(name, qty) VALUES (?, ?)', [['many1', 10], ['many2', 20]]);
  assert.equal(many.count, 2);
  assert.equal(db.getLastStatementSeq(), seqBeforeMany + 1);
  assert.equal(db.queryAll("SELECT COUNT(*) AS c FROM items WHERE name LIKE 'many%'")[0].c, 2);

  // stmt.run(values) loop — the pattern migration 315 uses to seed rows.
  const seed = db.prepare('INSERT INTO items(name, qty) VALUES (?, ?)');
  for (const row of [['three', 3], ['four', 4]]) seed.run(row);
  seed.free();
  assert.equal(db.getRowsModified(), 1);
  assert.deepEqual(db.queryAll('SELECT name FROM items ORDER BY id').map((r: any) => r.name), ['one', 'two', 'many1', 'many2', 'three', 'four']);

  // getRowsModified tracks the most recent DML (services rely on === 1).
  db.run('UPDATE items SET qty = qty + 10 WHERE name = ?', ['one']);
  assert.equal(db.getRowsModified(), 1);
  db.run('UPDATE items SET qty = qty + 10 WHERE name = ?', ['missing']);
  assert.equal(db.getRowsModified(), 0);

  // queryAll fast path used by DatabaseManager.query.
  assert.deepEqual(
    db.queryAll('SELECT name FROM items ORDER BY id').map((r: any) => r.name),
    ['one', 'two', 'many1', 'many2', 'three', 'four'],
  );

  // Transactions through the facade execute atomically in the engine.
  db.exec('BEGIN TRANSACTION');
  db.run("INSERT INTO items(name, qty) VALUES ('rolled-back', 0)");
  db.exec('ROLLBACK');
  assert.equal(db.queryAll('SELECT COUNT(*) AS c FROM items')[0].c, 6);

  // Export produces standard SQLite bytes the snapshot pipeline can store.
  const bytes: Uint8Array = db.export();
  assert.equal(Buffer.from(bytes.subarray(0, 16)).toString(), 'SQLite format 3\u0000');

  // Errors from the engine surface with SQLite messages intact.
  assert.throws(() => db.queryAll('SELECT * FROM no_such_table_xyz'), /no such table/);
  // Failed execs carry the consumed engine seq (mutationSync forwards them).
  const seqBeforeFailed = db.getLastStatementSeq();
  assert.throws(
    () => db.exec("INSERT INTO items(name, qty) VALUES ('partial', 0); INSERT INTO no_such_table_xyz VALUES (1)"),
    (error: any) => error instanceof Error && error.statementSeq === seqBeforeFailed + 1,
  );

  db.close();
  assert.throws(() => db.run("INSERT INTO items(name) VALUES ('x')"), /closed/);
});

test('facade: scratch facade is isolated from the live database', () => {
  const { transport, handle } = engineTransport();
  handle({ op: 'open' });
  const live = createMainDbFacade(transport) as any;
  live.exec('CREATE TABLE t (v TEXT)');
  live.run("INSERT INTO t(v) VALUES ('live-row')");

  const scratch = createMainDbFacade(transport, openScratchDb(transport, live.export())) as any;
  scratch.run("INSERT INTO t(v) VALUES ('scratch-row')");
  scratch.run("UPDATE t SET v = 'scrubbed' WHERE v = 'live-row'");
  assert.deepEqual(
    scratch.queryAll('SELECT v FROM t ORDER BY v').map((r: any) => r.v),
    ['scratch-row', 'scrubbed'],
  );
  const scratchBytes: Uint8Array = scratch.export();
  scratch.close();

  // Live database unaffected by scratch writes.
  assert.deepEqual(live.queryAll('SELECT v FROM t').map((r: any) => r.v), ['live-row']);
  assert.throws(() => scratch.queryAll('SELECT 1'), /closed/);
  assert.ok(scratchBytes.length > 0);
});

test('facade: reopening from exported bytes restores rows (import path)', () => {
  const first = engineTransport();
  first.handle({ op: 'open' });
  const a = createMainDbFacade(first.transport) as any;
  a.exec('CREATE TABLE t (v TEXT)');
  a.run("INSERT INTO t(v) VALUES ('kept')");
  const bytes: Uint8Array = a.export();

  const second = engineTransport();
  second.handle({ op: 'open', bytes });
  const b = createMainDbFacade(second.transport) as any;
  assert.deepEqual(b.queryAll('SELECT v FROM t'), [{ v: 'kept' }]);
});
