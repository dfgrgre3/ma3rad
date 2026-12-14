import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { shouldVacuum } from '../src/database/repositories/databaseManager/retention.ts';
import { centralAuditService } from '../src/services/domains/platform/CentralAuditService.ts';

test('startup skips unchanged database writes and transaction save failures stay visible', async () => {
  let persistedSnapshot: Uint8Array | null = null;
  let attemptedSnapshot: Uint8Array | null = null;
  let failNextSave = false;
  let saveCalls = 0;

  (globalThis as any).window.ceramisys = {
    db: {
      load: async () => persistedSnapshot,
      save: async (bytes: Uint8Array) => {
        saveCalls++;
        attemptedSnapshot = bytes;
        if (failNextSave) {
          failNextSave = false;
          return { ok: false, code: 'ENOSPC', error: 'disk full' };
        }
        persistedSnapshot = bytes;
        return { ok: true };
      },
    },
  };

  const manager = DatabaseManager.getInstance();
  await manager.initialize();
  assert.ok(persistedSnapshot);
  const savesAfterInitialSetup = saveCalls;
  (manager as any).initializedSuccessfully = false;
  await manager.initialize();
  assert.equal(saveCalls, savesAfterInitialSetup, 'a current database should not be exported and rewritten on every launch');

  const existingSnapshot = persistedSnapshot;
  attemptedSnapshot = null;
  failNextSave = true;

  manager.executeTransaction((transaction) => {
    transaction.run(
      `INSERT INTO system_settings (key, value) VALUES ('durability_failure_sentinel', 'committed')`,
    );
  });
  assert.equal(attemptedSnapshot, null, 'committed transactions should not synchronously export the database');
  await assert.rejects(
    manager.flush(),
    (error: any) => error.code === 'DATABASE_PERSIST_FAILED' && /disk full/.test(error.message),
  );

  assert.ok(attemptedSnapshot, 'the committed transaction must be offered to durable storage');
  assert.equal(manager.query(
    `SELECT value FROM system_settings WHERE key='durability_failure_sentinel'`,
  )[0]?.value, 'committed', 'the failed write was attempted after the in-memory COMMIT');
  assert.equal(persistedSnapshot, existingSnapshot, 'a failed write leaves the prior on-disk snapshot unchanged');

  manager.saveToStorage();
  await manager.flush();
  assert.notEqual(persistedSnapshot, existingSnapshot, 'a later successful save persists the committed data');

  const sql = await (globalThis as any).initSqlJs();
  const restoredDatabase = new sql.Database(persistedSnapshot);
  try {
    const restoredValue = restoredDatabase.exec(
      `SELECT value FROM system_settings WHERE key='durability_failure_sentinel'`,
    )[0]?.values[0]?.[0];
    assert.equal(
      restoredValue,
      'committed',
      'the successful snapshot can be reopened and contains the committed write',
    );
  } finally {
    restoredDatabase.close();
  }
});

test('database manager state survives module re-evaluation during HMR', async () => {
  const manager = DatabaseManager.getInstance();
  await manager.initialize();
  DatabaseManager.setNumberFormatter(() => 'HMR-PERSISTED');
  manager.run(
    `INSERT OR REPLACE INTO system_settings (key, value) VALUES ('database_hmr_sentinel', 'preserved')`,
  );

  try {
    const reloadedDatabaseModule = await import('../src/database/repositories/databaseManager.ts?hmr=database-manager-state');
    const reloadedManager = reloadedDatabaseModule.DatabaseManager.getInstance();

    assert.equal(reloadedManager, manager, 'module re-evaluation must reuse the live database manager');
    assert.equal(
      reloadedManager.query<{ ready: number }>('SELECT 1 AS ready')[0]?.ready,
      1,
      'database access remains available after module re-evaluation',
    );
    assert.equal(
      reloadedManager.query<{ value: string }>(
        `SELECT value FROM system_settings WHERE key='database_hmr_sentinel'`,
      )[0]?.value,
      'preserved',
      'database rows remain readable after module re-evaluation',
    );
    assert.equal(
      reloadedManager.executeTransaction((transaction) => transaction.nextNumber('HMR')),
      'HMR-PERSISTED',
      'static manager configuration also survives module re-evaluation',
    );
  } finally {
    DatabaseManager.setNumberFormatter(null);
  }
});

test('flush forces fallback idle timer persistence and status reports it as saving', async () => {
  let persistedSnapshot: Uint8Array | null = null;
  let saveCalls = 0;
  (globalThis as any).window.ceramisys = {
    db: {
      load: async () => persistedSnapshot,
      save: async (bytes: Uint8Array) => {
        saveCalls++;
        persistedSnapshot = bytes;
        return { ok: true };
      },
    },
  };
  const host = globalThis as any;
  const originalRequestIdleCallback = host.requestIdleCallback;
  try {
    delete host.requestIdleCallback;
    const manager = DatabaseManager.getInstance();
    await manager.initialize();
    await manager.flush();
    const beforeTransaction = saveCalls;
    manager.run("INSERT OR REPLACE INTO system_settings (key, value) VALUES ('idle_flush_test', 'saved')");
    manager.scheduleDebouncedSave(0);
    await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal(manager.getPersistenceStatus().status, 'saving');
    await manager.flush();
    assert.equal(saveCalls, beforeTransaction + 1, 'flush should persist immediately instead of waiting for the fallback timer');
    assert.equal(manager.getPersistenceStatus().status, 'saved');
  } finally {
    if (originalRequestIdleCallback === undefined) delete host.requestIdleCallback;
    else host.requestIdleCallback = originalRequestIdleCallback;
  }
});

test('financial transactions persist immediately after COMMIT without flush()', async () => {
  let persistedSnapshot: Uint8Array | null = null;
  let saveCalls = 0;
  (globalThis as any).window.ceramisys = {
    db: {
      load: async () => persistedSnapshot,
      save: async (bytes: Uint8Array) => {
        saveCalls++;
        persistedSnapshot = bytes;
        return { ok: true };
      },
    },
  };

  const manager = DatabaseManager.getInstance();
  await manager.initialize();
  await manager.flush();
  const savesBefore = saveCalls;

  manager.executeFinancialTransaction((transaction) => {
    transaction.run(
      `INSERT INTO system_settings (key, value) VALUES ('immediate_persist_sentinel', 'written')`,
    );
  });

  // The debounced path would wait ~3s + idle; the financial path must offer the
  // snapshot to storage within a few macrotasks, without any flush() call.
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.ok(saveCalls > savesBefore, 'financial transaction must trigger a snapshot save immediately');
  await manager.flush();
  assert.equal(manager.getPersistenceStatus().status, 'saved');
});

test('financial transaction with no writes does not re-export the whole database', async () => {
  let persistedSnapshot: Uint8Array | null = null;
  let syncSaveCalls = 0;
  (globalThis as any).window.ceramisys = {
    db: {
      load: async () => persistedSnapshot,
      save: async (bytes: Uint8Array) => {
        persistedSnapshot = bytes;
        return { ok: true };
      },
      saveSync: (bytes: Uint8Array) => {
        syncSaveCalls++;
        persistedSnapshot = bytes;
        return { ok: true };
      },
    },
  };

  const manager = DatabaseManager.getInstance();
  await manager.initialize();
  await manager.flush();
  const syncBefore = syncSaveCalls;

  // A read-only "financial" transaction must not pay a full O(db-size) export:
  // the disk image is already identical to memory.
  manager.executeFinancialTransaction((transaction) => {
    transaction.query(`SELECT value FROM system_settings WHERE key = 'immediate_persist_sentinel'`);
  });
  assert.equal(syncSaveCalls, syncBefore, 'no-write financial transaction skips the synchronous full export');

  // A writing transaction still persists synchronously, exactly once.
  manager.executeFinancialTransaction((transaction) => {
    transaction.run(`INSERT OR REPLACE INTO system_settings (key, value) VALUES ('sync_guard_sentinel', 'written')`);
  });
  assert.equal(syncSaveCalls, syncBefore + 1, 'writing financial transaction exports and writes synchronously');
  assert.equal(manager.getPersistenceStatus().status, 'saved');
});

test('executeDurableTransaction serializes concurrent outer transactions', async () => {
  const manager = DatabaseManager.getInstance();
  await manager.initialize();

  let releaseFirst: (() => void) | null = null;
  let firstEntered = false;
  let secondStarted = false;

  const first = manager.executeDurableTransaction(async (transaction) => {
    firstEntered = true;
    transaction.run(
      `INSERT OR REPLACE INTO system_settings (key, value) VALUES ('durable_tx_serial_a', 'first')`,
    );
    await new Promise<void>((resolve) => { releaseFirst = resolve; });
    return 'first';
  });

  while (!firstEntered) await new Promise((resolve) => setTimeout(resolve, 5));

  const second = manager.executeDurableTransaction(async (transaction) => {
    secondStarted = true;
    transaction.run(
      `INSERT OR REPLACE INTO system_settings (key, value) VALUES ('durable_tx_serial_b', 'second')`,
    );
    return 'second';
  });

  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(secondStarted, false, 'the second outer transaction must wait behind the first');

  releaseFirst!();
  assert.equal(await first, 'first');
  assert.equal(await second, 'second');
  assert.equal(secondStarted, true);
  assert.equal(manager.query<{ value: string }>(
    `SELECT value FROM system_settings WHERE key = 'durable_tx_serial_a'`,
  )[0]?.value, 'first');
  assert.equal(manager.query<{ value: string }>(
    `SELECT value FROM system_settings WHERE key = 'durable_tx_serial_b'`,
  )[0]?.value, 'second');
});

test('executeDurableTransaction resolves only after the snapshot is durable', async () => {
  let persistedSnapshot: Uint8Array | null = null;
  let failNextSave = false;
  let holdNextSave = false;
  let unblockSave: (() => void) | null = null;
  (globalThis as any).window.ceramisys = {
    db: {
      load: async () => persistedSnapshot,
      save: async (bytes: Uint8Array) => {
        if (failNextSave) {
          failNextSave = false;
          return { ok: false, code: 'EIO', error: 'simulated power loss during write' };
        }
        if (holdNextSave) {
          holdNextSave = false;
          await new Promise<void>((resolve) => { unblockSave = resolve; });
        }
        persistedSnapshot = bytes;
        return { ok: true };
      },
    },
  };

  const manager = DatabaseManager.getInstance();
  await manager.initialize();
  await manager.flush();

  // Successful durable transaction: the returned promise must not resolve while
  // the storage write is still in flight.
  holdNextSave = true;
  let resolved = false;
  const pending = manager.executeDurableTransaction((transaction) => {
    transaction.run(
      `INSERT INTO system_settings (key, value) VALUES ('durable_tx_sentinel', 'persisted')`,
    );
    return 'ok';
  }).then((value) => { resolved = true; return value; });

  // Wait until the storage write is actually in flight and blocked.
  for (let i = 0; i < 100 && !unblockSave; i++) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.ok(unblockSave, 'the durable transaction must reach the storage write');
  assert.equal(resolved, false, 'durable transaction must wait for the storage write');
  unblockSave!();
  unblockSave = null;
  await pending;
  assert.equal(resolved, true);

  // Failed durable transaction: rejects and leaves the sentinel unpersisted.
  const beforeFailure = persistedSnapshot;
  failNextSave = true;
  await assert.rejects(
    manager.executeDurableTransaction((transaction) => {
      transaction.run(
        `INSERT INTO system_settings (key, value) VALUES ('durable_tx_failed', 'lost')`,
      );
    }),
    (error: any) => error.code === 'DATABASE_PERSIST_FAILED' || /simulated power loss/.test(error.message),
  );
  assert.equal(persistedSnapshot, beforeFailure, 'a failed durable write leaves the prior snapshot unchanged');
});

test('retention prune deletes only expired operational rows and VACUUM reclaims the snapshot size', async () => {
  const manager = DatabaseManager.getInstance();
  await manager.initialize();
  // The durable-transaction test above deliberately leaves a persist error
  // behind (simulated power loss), which blocks new transactions. A
  // successful write+flush clears it — retention must not run while the
  // database is in that state, and correctly refuses to in production too.
  manager.run(`INSERT OR REPLACE INTO system_settings (key, value) VALUES ('retention_preamble', 'flush')`);
  await manager.flush();
  const count = (sql: string) => Number(manager.query<{ c: number }>(sql)[0]?.c ?? 0);
  const sizeBefore = manager.exportDatabaseBytes().byteLength;
  const adminId = manager.query<{ id: string }>(`SELECT id FROM users ORDER BY id LIMIT 1`)[0]?.id;
  assert.ok(adminId, 'seeded user exists');

  // Old (prunable) and recent (kept) rows in each pruned table.
  manager.run(`INSERT INTO login_history (id, user_id, username_attempted, succeeded, created_at)
    VALUES ('ret-old-login', ?, 'admin', 1, '2020-01-01 00:00:00')`, [adminId]);
  manager.run(`INSERT INTO login_history (id, user_id, username_attempted, succeeded, created_at)
    VALUES ('ret-new-login', ?, 'admin', 1, datetime('now'))`, [adminId]);
  manager.run(`INSERT INTO user_sessions (id, user_id, started_at, last_seen_at, ended_at, is_active)
    VALUES ('ret-old-session', ?, '2020-01-01 00:00:00', '2020-01-01 01:00:00', '2020-01-01 01:00:00', 0)`, [adminId]);
  manager.run(`INSERT INTO user_sessions (id, user_id, started_at, last_seen_at, is_active)
    VALUES ('ret-live-session', ?, datetime('now'), datetime('now'), 1)`, [adminId]);
  manager.run(`INSERT INTO sync_outbox (event_id, branch_id, entity_type, entity_id, operation_type, payload, delivery_status, acknowledged_at)
    VALUES ('ret-old-event', 'br_main', 'test', 'ret-old-event', 'CREATE', '{}', 'ACKNOWLEDGED', '2020-01-01 00:00:00')`);
  manager.run(`INSERT INTO sync_outbox (event_id, branch_id, entity_type, entity_id, operation_type, payload, delivery_status)
    VALUES ('ret-pending-event', 'br_main', 'test', 'ret-pending-event', 'CREATE', '{}', 'PENDING')`);
  manager.run(`INSERT INTO audit_logs (id, user_id, user_name, action, module, created_at)
    VALUES ('ret-old-audit-1', ?, 'admin', 'old action', 'TEST', '2020-01-01 00:00:00')`, [adminId]);
  manager.run(`INSERT INTO audit_logs (id, user_id, user_name, action, module, created_at)
    VALUES ('ret-old-audit-2', ?, 'admin', 'older action', 'TEST', '2020-06-01 00:00:00')`, [adminId]);
  manager.run(`INSERT INTO audit_logs (id, user_id, user_name, action, module, created_at)
    VALUES ('ret-new-audit', ?, 'admin', 'recent action', 'TEST', datetime('now'))`, [adminId]);
  manager.run(`INSERT INTO platform_audit_logs (id, action, entity_type, created_at)
    VALUES ('ret-old-platform', 'old platform action', 'TEST', '2020-01-01 00:00:00')`);
  manager.run(`INSERT INTO platform_audit_logs (id, action, entity_type, created_at)
    VALUES ('ret-new-platform', 'recent platform action', 'TEST', datetime('now'))`);
  // A bulky old row proves the freed pages are actually reclaimed.
  manager.run(`INSERT INTO login_history (id, username_attempted, failure_reason, created_at)
    WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM c WHERE x < 3000)
    SELECT 'ret-bulk-' || x, 'attempt', replace(hex(zeroblob(400)), '00', 'ab'), '2020-06-01 00:00:00' FROM c`);

  // On a LAN replica retention must not touch anything.
  DatabaseManager.setReplicaGuard(true);
  try {
    const skipped = await manager.runRetentionPrune();
    assert.equal(skipped.skipped, 'lan-replica');
    assert.equal(count(`SELECT COUNT(*) AS c FROM login_history WHERE id = 'ret-old-login'`), 1);
  } finally {
    DatabaseManager.setReplicaGuard(false);
  }

  const first = await manager.runRetentionPrune();
  assert.equal(first.pruned.login_history, 3001, 'old + bulk login history pruned');
  assert.equal(first.pruned.user_sessions, 1, 'only the ended old session pruned');
  assert.equal(first.pruned.sync_outbox, 1, 'only the acknowledged old event pruned');
  assert.equal(count(`SELECT COUNT(*) AS c FROM login_history WHERE id = 'ret-new-login'`), 1, 'recent login kept');
  assert.equal(count(`SELECT COUNT(*) AS c FROM user_sessions WHERE id = 'ret-live-session'`), 1, 'live session kept');
  assert.equal(count(`SELECT COUNT(*) AS c FROM sync_outbox WHERE event_id = 'ret-pending-event'`), 1, 'pending event kept');
  // No archive sink in this environment: audit rows must be kept, not deleted.
  assert.equal(count(`SELECT COUNT(*) AS c FROM audit_logs WHERE id IN ('ret-old-audit-1', 'ret-old-audit-2')`), 2, 'audit rows kept without an archive sink');
  assert.equal(count(`SELECT COUNT(*) AS c FROM platform_audit_logs WHERE id = 'ret-old-platform'`), 1, 'platform audit rows kept without an archive sink');
  assert.deepEqual(first.archived, {}, 'nothing archived without a sink');

  // With an archive sink: old audit rows move to an encrypted archive file,
  // get recorded in the retention ledger, and only then leave the live DB.
  const capturedByKind = new Map<string, Uint8Array>();
  (globalThis as any).window.ceramisys = {
    db: {
      load: async () => null,
      save: async () => ({ ok: true }),
      saveArchive: async (bytes: Uint8Array, kind: string) => {
        capturedByKind.set(kind, bytes);
        return { ok: true, fileName: `${kind}_test.sqlite.enc`, path: 'x', bytes: bytes.length, checksumSha256: 'deadbeef' };
      },
    },
  };
  const second = await manager.runRetentionPrune();
  assert.equal(second.archived.audit_logs, 2, 'old audit rows archived');
  assert.equal(second.archived.platform_audit_logs, 1, 'old platform audit rows archived');
  assert.equal(count(`SELECT COUNT(*) AS c FROM audit_logs WHERE id IN ('ret-old-audit-1', 'ret-old-audit-2')`), 0, 'archived audit rows deleted from live DB');
  assert.equal(count(`SELECT COUNT(*) AS c FROM audit_logs WHERE id = 'ret-new-audit'`), 1, 'recent audit row kept');
  assert.equal(count(`SELECT COUNT(*) AS c FROM platform_audit_logs WHERE id = 'ret-old-platform'`), 0, 'archived platform rows deleted from live DB');
  assert.equal(count(`SELECT COUNT(*) AS c FROM platform_audit_logs WHERE id = 'ret-new-platform'`), 1, 'recent platform row kept');
  const ledger = manager.query<{ recordCount: number; checksumSha256: string }>(
    `SELECT record_count AS recordCount, checksum_sha256 AS checksumSha256 FROM platform_audit_retention_archives WHERE archive_name = 'audit-logs_test.sqlite.enc'`,
  )[0];
  assert.equal(ledger?.recordCount, 2);
  assert.equal(ledger?.checksumSha256, 'deadbeef');
  const sql = await (globalThis as any).initSqlJs();
  const archiveDb = new sql.Database(capturedByKind.get('audit-logs'));
  try {
    assert.equal(archiveDb.exec(`SELECT COUNT(*) FROM audit_logs`)[0]?.values[0]?.[0], 2, 'archive file contains the moved rows');
  } finally {
    archiveDb.close();
  }
  const platformArchiveDb = new sql.Database(capturedByKind.get('platform-audit-logs'));
  try {
    assert.equal(platformArchiveDb.exec(`SELECT COUNT(*) FROM platform_audit_logs`)[0]?.values[0]?.[0], 1, 'platform archive file contains its moved rows');
  } finally {
    platformArchiveDb.close();
  }

  // A further pass vacuums once free pages dominate, shrinking later exports.
  await manager.runRetentionPrune();
  const integrity = manager.query<{ integrity_check: string }>(`PRAGMA integrity_check`)[0]?.integrity_check;
  assert.equal(integrity, 'ok');
  assert.ok(
    manager.exportDatabaseBytes().byteLength <= sizeBefore + 64 * 1024,
    'snapshot after prune + VACUUM is back to (near) its pre-bulk-insert size',
  );

  // VACUUM gating thresholds.
  assert.equal(shouldVacuum(1000, 4096, 100), false, 'too few free pages');
  assert.equal(shouldVacuum(10000, 4096, 1000), false, 'free ratio too low');
  assert.equal(shouldVacuum(10000, 4096, 3000), true, 'warrants vacuum');
  assert.equal(shouldVacuum(100, 4096, 90), false, 'database too small to bother');
});

test('platform audit verifier: archive checkpoint legitimises the boundary, wrong checkpoint detected', async () => {
  const manager = DatabaseManager.getInstance();
  await manager.initialize();
  manager.run(`INSERT OR REPLACE INTO system_settings (key, value) VALUES ('platform_verifier_preamble', 'flush')`);
  await manager.flush();
  const GENESIS = 'GENESIS_ZERO_HASH_00000000000000000000000000000000';
  const insert = (id: string, prevHash: string, recordHash: string, createdAt: string) => manager.run(
    `INSERT INTO platform_audit_logs (id, action, entity_type, prev_hash, record_hash, created_at)
     VALUES (?, 'boundary probe', 'TEST', ?, ?, ?)`, [id, prevHash, recordHash, createdAt],
  );
  insert('paud_b1', GENESIS, 'bh1', '2019-01-01 00:00:00');
  insert('paud_b2', 'bh1', 'bh2', '2019-01-02 00:00:00');
  assert.equal(centralAuditService.verifyIntegrity().isValid, true, 'healthy chain verifies');

  // Simulate retention deleting the prefix (trigger dropped/recreated in one
  // transaction, exactly like retention.ts).
  manager.executeTransaction((db) => {
    db.run(`DROP TRIGGER IF EXISTS trg_platform_audit_prevent_delete`);
    try {
      db.run(`DELETE FROM platform_audit_logs WHERE id = 'paud_b1'`);
    } finally {
      db.run(`CREATE TRIGGER trg_platform_audit_prevent_delete
        BEFORE DELETE ON platform_audit_logs
        BEGIN
          SELECT RAISE(ABORT, 'Audit log entries are immutable and cannot be deleted directly.');
        END`);
    }
  });
  // No checkpoint recorded yet: legacy first-row exemption keeps this valid.
  assert.equal(centralAuditService.verifyIntegrity().isValid, true, 'legacy exemption without checkpoints');

  // A recorded checkpoint that does NOT match the boundary must be detected.
  manager.run(`INSERT INTO platform_audit_retention_archives
    (id, archive_name, record_count, date_from, date_to, chain_checkpoint_hash, status)
    VALUES ('arch_platform_boundary', 'platform-audit-logs_test.sqlite.enc', 1, '2019-01-01', '2019-01-01', 'wrong-checkpoint', 'COMPLETED')`);
  const wrong = centralAuditService.verifyIntegrity();
  assert.equal(wrong.isValid, false);
  assert.equal(wrong.brokenAtId, 'paud_b2');

  // The correct checkpoint legitimises the boundary again.
  manager.run(`UPDATE platform_audit_retention_archives SET chain_checkpoint_hash = 'bh1' WHERE id = 'arch_platform_boundary'`);
  assert.equal(centralAuditService.verifyIntegrity().isValid, true, 'checkpoint legitimises the archive boundary');
});
