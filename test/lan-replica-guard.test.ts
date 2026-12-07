import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assertReplicaWriteAllowed, getDatabaseManagerState } from '../src/database/repositories/databaseManager/constants.ts';

test('replica guard blocks local writes to Host-owned tables only when enabled', () => {
  const state = getDatabaseManagerState();
  const writes = [
    'INSERT INTO sales_invoices (id) VALUES (1)',
    'insert or ignore into sequence_counters (name, value) values (?, 0)',
    '  UPDATE warehouse_stock SET quantity_m2 = 1',
    'DELETE FROM journal_entries WHERE id = 1',
    'UPDATE "customers" SET name = ?',
    'REPLACE INTO products (id) VALUES (1)',
  ];
  state.replicaGuard = false;
  for (const sql of writes) assert.doesNotThrow(() => assertReplicaWriteAllowed(sql));

  state.replicaGuard = true;
  try {
    for (const sql of writes) assert.throws(() => assertReplicaWriteAllowed(sql), /الجهاز الفرعي/, sql);
    const allowed = [
      'SELECT * FROM sales_invoices',
      'INSERT INTO login_history (id) VALUES (1)',
      'INSERT INTO customers_extra_notes (id) VALUES (1)', // prefix of a protected name, different table
      'UPDATE user_preferences SET v = 1',
    ];
    for (const sql of allowed) assert.doesNotThrow(() => assertReplicaWriteAllowed(sql), sql);
  } finally {
    state.replicaGuard = false;
  }
});
