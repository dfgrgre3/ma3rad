import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { MIGRATION_275_RESTAURANT_REMOVAL } from '../src/database/migrations/part176.ts';
import { MIGRATION_469_MANUFACTURING_LAZY_SCHEMAS } from '../src/database/migrations/part469.ts';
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

test('manufacturing lazy schemas migrate idempotently without dropping existing quality data', async () => {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  const raw = db.getDatabase();
  const id = 'migration_469_preserved_certificate';
  raw.run(
    `INSERT INTO quality_certificates (id, cert_number, product_name, parameters, result, issued_date)
     VALUES (?, ?, ?, '[]', 'PASS', '2026-01-01')`,
    [id, `${id}_number`, 'migration preservation test']
  );
  try {
    MIGRATION_469_MANUFACTURING_LAZY_SCHEMAS.up(raw);
    MIGRATION_469_MANUFACTURING_LAZY_SCHEMAS.up(raw);
    assert.equal(db.query<any>('SELECT id FROM quality_certificates WHERE id = ?', [id]).length, 1);
    const certificateColumns = db.query<any>('PRAGMA table_info(quality_certificates)').map((row: any) => row.name);
    assert.ok(certificateColumns.includes('company_id'));
    assert.ok(certificateColumns.includes('site_id'));
    for (const table of [
      'ideal_cycle_times', 'manufacturing_oee_settings', 'downtime_reason_codes',
      'manufacturing_standard_costs', 'manufacturing_standard_cost_lines',
      'mrp_product_policies', 'mrp_runs', 'maintenance_equipment',
      'maintenance_orders_hub', 'quality_inspections_hub', 'quality_capas',
      'quality_lab_instruments',
    ]) {
      assert.equal(db.query<any>(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?`, [table]).length, 1, `${table} should exist`);
    }
  } finally {
    raw.run('DELETE FROM quality_certificates WHERE id = ?', [id]);
  }
});
