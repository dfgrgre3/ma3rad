import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { MIGRATION_275_RESTAURANT_REMOVAL } from '../src/database/migrations/part176.ts';
import { hasPendingMigrations } from '../src/database/migrations/index.ts';

test('migration 275 refuses to run over restaurant data and leaves it untouched', async () => {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  const raw = db.getDatabase();
  db.run(`INSERT INTO restaurant_tables (id, branch_id, table_number) VALUES ('t_keep', 'br_main', 9001)`);
  try {
    assert.throws(() => MIGRATION_275_RESTAURANT_REMOVAL.up(raw), /legacy restaurant records exist/);
    assert.equal(db.query<any>(`SELECT id FROM restaurant_tables WHERE id = 't_keep'`).length, 1, 'restaurant row must survive');
    const cols = db.query<any>(`PRAGMA table_info(sales_invoices)`).map((c: any) => c.name);
    assert.ok(cols.includes('restaurant_order_id'), 'invoice link column must survive');
    for (const t of ['restaurant_orders', 'restaurant_order_items', 'restaurant_reservations', 'restaurant_loyalty_accounts', 'restaurant_coupons']) {
      assert.equal(db.query<any>(`SELECT name FROM sqlite_master WHERE type='table' AND name = ?`, [t]).length, 1, `${t} must still exist`);
    }
  } finally {
    db.run(`DELETE FROM restaurant_tables WHERE id = 't_keep'`);
  }
});

test('a fully migrated database reports no pending migrations; a missing ledger row does', async () => {
  const raw = DatabaseManager.getInstance().getDatabase();
  assert.equal(hasPendingMigrations(raw), false);
  raw.run(`DELETE FROM schema_migrations WHERE id = '321_restaurant_system'`);
  try {
    assert.equal(hasPendingMigrations(raw), true);
  } finally {
    raw.run(`INSERT OR REPLACE INTO schema_migrations (id, description) VALUES ('321_restaurant_system', 'restored')`);
  }
});
