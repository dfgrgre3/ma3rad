import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import {
  TxStatementCollector,
  encodeJournalParam,
  decodeJournalParam,
  parseJournalRecord,
  serializeJournalRecord,
  replayJournalRecords,
  readSnapshotSeq,
} from '../src/database/repositories/databaseManager/journal.ts';

function feed(collector: TxStatementCollector, sql: string, kind: 'run' | 'exec' = 'run', params: unknown[] = []) {
  (collector as any).onStatement({ kind, sql, params, seq: 0 });
}

test('collector keeps only statements that survive savepoint rollbacks and skips pragmas/vacuum', () => {
  const collector = new TxStatementCollector();
  const host = { persistenceSuppressed: false } as any;
  collector.begin(host);
  feed(collector, `INSERT INTO a VALUES (1)`);
  feed(collector, `SAVEPOINT s1`, 'exec');
  feed(collector, `INSERT INTO a VALUES (2)`);
  feed(collector, `ROLLBACK TO SAVEPOINT s1`, 'exec');
  feed(collector, `INSERT INTO a VALUES (3)`);
  feed(collector, `RELEASE s1`, 'exec');
  feed(collector, `PRAGMA foreign_keys = ON`, 'exec');
  feed(collector, `VACUUM`);
  feed(collector, `INSERT INTO a VALUES (4)`);
  const taken = collector.take();
  assert.deepEqual(taken.map((s) => s.sql), [
    `INSERT INTO a VALUES (1)`,
    `INSERT INTO a VALUES (3)`,
    `INSERT INTO a VALUES (4)`,
  ]);
  // After take() the collector is inactive again.
  feed(collector, `INSERT INTO a VALUES (5)`);
  assert.equal(collector.take().length, 0);
});

test('collector full rollback empties and discard clears', () => {
  const collector = new TxStatementCollector();
  collector.begin({ persistenceSuppressed: false } as any);
  feed(collector, `INSERT INTO a VALUES (1)`);
  feed(collector, `ROLLBACK`, 'exec');
  assert.equal(collector.take().length, 0);
  collector.begin({ persistenceSuppressed: false } as any);
  feed(collector, `INSERT INTO a VALUES (1)`);
  collector.discard();
  assert.equal(collector.take().length, 0);
});

test('journal param encoding round-trips binary values', () => {
  const bytes = new Uint8Array([0, 255, 10, 128]);
  const encoded = encodeJournalParam(bytes) as any;
  assert.equal(typeof encoded.$b64, 'string');
  const decoded = decodeJournalParam(encoded);
  assert.ok(decoded instanceof Uint8Array);
  assert.deepEqual([...(decoded as Uint8Array)], [0, 255, 10, 128]);

  const record = { v: 1 as const, seq: 7, statements: [{ kind: 'run' as const, sql: 'INSERT INTO t VALUES (?)', params: [bytes, 'x', 3, null] }] };
  const parsed = parseJournalRecord(serializeJournalRecord(record));
  assert.equal(parsed?.seq, 7);
  assert.deepEqual([...(parsed!.statements[0].params[0] as Uint8Array)], [0, 255, 10, 128]);
  assert.deepEqual(parsed!.statements[0].params.slice(1), ['x', 3, null]);
  assert.equal(parseJournalRecord('not json'), null);
});

function fakeElectronDb(overrides: Record<string, unknown> = {}) {
  const state = {
    persistedSnapshot: null as Uint8Array | null,
    saveCalls: 0,
    syncSaveCalls: 0,
    journalTexts: [] as string[],
    journalTruncations: [] as number[],
    journalClears: 0,
  };
  (globalThis as any).window.ceramisys = {
    db: {
      load: async () => state.persistedSnapshot,
      save: async (bytes: Uint8Array) => {
        state.saveCalls++;
        state.persistedSnapshot = bytes;
        return { ok: true };
      },
      saveSync: (_bytes: Uint8Array) => {
        state.syncSaveCalls++;
        return { ok: true };
      },
      journalAppendSync: (text: string) => {
        state.journalTexts.push(text);
        return { ok: true, bytes: text.length };
      },
      journalLoad: async () => ({ ok: true, records: [...state.journalTexts] }),
      journalTruncate: async (watermark: number) => {
        state.journalTruncations.push(watermark);
        state.journalTexts = state.journalTexts.filter((t) => {
          try { return (JSON.parse(t)?.seq || 0) > watermark; } catch { return true; }
        });
        return { ok: true, remainingBytes: state.journalTexts.join('').length };
      },
      journalClear: async () => {
        state.journalClears++;
        state.journalTexts = [];
        return { ok: true };
      },
      ...overrides,
    },
  };
  return state;
}

test('financial write journals its statements instead of a full synchronous export; replay restores them', async () => {
  const state = fakeElectronDb();
  const manager = DatabaseManager.getInstance();
  await manager.initialize();
  await manager.flush();
  assert.ok(readSnapshotSeq(manager) > 0, 'checkpoint snapshot carries the journal stamp');

  const snapshotBefore = manager.exportDatabaseBytes();
  const journalBefore = state.journalTexts.length;
  const syncBefore = state.syncSaveCalls;

  manager.executeFinancialTransaction((tx) => {
    tx.run(`INSERT OR REPLACE INTO system_settings (key, value) VALUES ('journal_sentinel', 'written')`);
  });
  assert.equal(state.journalTexts.length, journalBefore + 1, 'one journal record appended');
  assert.equal(state.syncSaveCalls, syncBefore, 'no full synchronous snapshot export');
  const record = parseJournalRecord(state.journalTexts[state.journalTexts.length - 1])!;
  assert.ok(record.statements.some((s) => s.sql.includes('journal_sentinel')));

  // Read-only financial transaction: nothing appended, nothing exported.
  manager.executeFinancialTransaction((tx) => {
    tx.query(`SELECT value FROM system_settings WHERE key = 'journal_sentinel'`);
  });
  assert.equal(state.journalTexts.length, journalBefore + 1);
  assert.equal(state.syncSaveCalls, syncBefore);

  // Simulated crash+restart: rewind to the pre-tx snapshot, replay the journal.
  manager.importDatabaseBytes(snapshotBefore);
  assert.equal(manager.query(`SELECT value FROM system_settings WHERE key = 'journal_sentinel'`).length, 0);
  const replayed = replayJournalRecords(manager, [record]);
  assert.equal(replayed, 1);
  assert.equal(
    manager.query<{ value: string }>(`SELECT value FROM system_settings WHERE key = 'journal_sentinel'`)[0]?.value,
    'written',
  );
});

test('without a journal channel the financial path falls back to the synchronous snapshot', async () => {
  const state = fakeElectronDb({ journalAppendSync: undefined, journalLoad: undefined, journalTruncate: undefined, journalClear: undefined });
  const manager = DatabaseManager.getInstance();
  await manager.initialize();
  await manager.flush();
  const syncBefore = state.syncSaveCalls;
  manager.executeFinancialTransaction((tx) => {
    tx.run(`INSERT OR REPLACE INTO system_settings (key, value) VALUES ('journal_fallback_sentinel', 'written')`);
  });
  assert.equal(state.syncSaveCalls, syncBefore + 1, 'legacy synchronous snapshot is used when journal is unavailable');
});
