import type { Migration } from './support';
import { addColumn, tableExists } from './support';

/**
 * 480: Engineering change impact snapshots, departmental sign-offs and
 * controlled rollback. Approval of an ECN is gated on a complete, stored
 * impact analysis (products, BOMs, routing, instructions, quality specs,
 * machines/tooling, materials/suppliers, open orders, inventory/WIP).
 */
export const MIGRATION_480_ECN_IMPACT_APPROVALS: Migration = {
  id: '480_ecn_impact_approvals',
  description: 'Add ECN impact snapshots, department approvals and controlled rollback fields.',
  up: (db) => {
    if (!tableExists(db, 'manufacturing_engineering_changes')) return;
    db.exec(`
      CREATE TABLE IF NOT EXISTS manufacturing_ecn_impacts (
        id TEXT PRIMARY KEY,
        ecn_id TEXT NOT NULL,
        ecn_version INTEGER NOT NULL DEFAULT 1,
        computed_at TEXT NOT NULL,
        computed_by TEXT,
        impact_hash TEXT,
        payload_json TEXT NOT NULL,
        FOREIGN KEY (ecn_id) REFERENCES manufacturing_engineering_changes(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_ecn_impacts_ecn ON manufacturing_ecn_impacts(ecn_id, computed_at DESC);

      CREATE TABLE IF NOT EXISTS manufacturing_ecn_approvals (
        id TEXT PRIMARY KEY,
        ecn_id TEXT NOT NULL,
        department TEXT NOT NULL CHECK(department IN ('TECHNICAL','PRODUCTION','QUALITY','PURCHASING')),
        decision TEXT NOT NULL CHECK(decision IN ('APPROVED','REJECTED')),
        note TEXT,
        signed_by TEXT,
        signed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(ecn_id, department),
        FOREIGN KEY (ecn_id) REFERENCES manufacturing_engineering_changes(id) ON DELETE CASCADE
      );
    `);
    for (const [column, definition] of [
      ['effectivity_batch_ref', 'TEXT'],
      ['rollback_at', 'TEXT'],
      ['rollback_by', 'TEXT'],
      ['rollback_note', 'TEXT'],
    ] as const) {
      addColumn(db, 'manufacturing_engineering_changes', column, definition);
    }
  },
};
