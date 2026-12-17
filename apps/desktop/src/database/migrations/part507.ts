import type { Migration } from './support';
import { addColumn, tableExists } from './support';

/**
 * 507: Scrap & rework completion.
 *
 * Quality checks already carry rejected quantity and disposition. This adds
 * the shop-floor detail the scrap board needs: direct scrap cost, rework cost,
 * repairability, use-as-is quantity, shift, CAPA link, scrap approval and
 * rework follow-up. Thresholds drive the early-warning alerts per product,
 * operation or line.
 */
export const MIGRATION_507_SCRAP_REWORK: Migration = {
  id: '507_scrap_rework',
  description: 'Add scrap/rework costs, repairability, approval, CAPA link, follow-ups and early-warning thresholds',
  up: (db) => {
    if (tableExists(db, 'manufacturing_quality_checks')) {
      addColumn(db, 'manufacturing_quality_checks', 'scrap_cost', 'REAL');
      addColumn(db, 'manufacturing_quality_checks', 'rework_cost', 'REAL');
      addColumn(db, 'manufacturing_quality_checks', 'repairability', 'TEXT');
      addColumn(db, 'manufacturing_quality_checks', 'use_as_is_qty', 'REAL');
      addColumn(db, 'manufacturing_quality_checks', 'scrap_approved_by', 'TEXT');
      addColumn(db, 'manufacturing_quality_checks', 'scrap_approved_at', 'TEXT');
      addColumn(db, 'manufacturing_quality_checks', 'shift_name', 'TEXT');
      addColumn(db, 'manufacturing_quality_checks', 'capa_id', 'TEXT');
      addColumn(db, 'manufacturing_quality_checks', 'rework_followup_status', 'TEXT');
      addColumn(db, 'manufacturing_quality_checks', 'rework_followup_notes', 'TEXT');
    }

    db.exec(`
      CREATE TABLE IF NOT EXISTS manufacturing_scrap_thresholds (
        id TEXT PRIMARY KEY,
        scope_type TEXT NOT NULL DEFAULT 'PRODUCT',
        scope_id TEXT,
        max_scrap_percent REAL,
        max_cost REAL,
        period_days INTEGER NOT NULL DEFAULT 30,
        is_active INTEGER NOT NULL DEFAULT 1,
        notes TEXT,
        branch_id TEXT,
        created_by TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(scope_type, scope_id)
      );
      CREATE INDEX IF NOT EXISTS idx_scrap_thresholds_scope ON manufacturing_scrap_thresholds(scope_type, scope_id, is_active);

      CREATE TABLE IF NOT EXISTS manufacturing_rework_followups (
        id TEXT PRIMARY KEY,
        quality_check_id TEXT,
        rework_order_id TEXT,
        status TEXT NOT NULL DEFAULT 'PENDING',
        result_qty REAL,
        notes TEXT,
        verified_by TEXT,
        verified_at TEXT,
        created_by TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (quality_check_id) REFERENCES manufacturing_quality_checks(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_rework_followups_check ON manufacturing_rework_followups(quality_check_id, status);
      CREATE INDEX IF NOT EXISTS idx_rework_followups_order ON manufacturing_rework_followups(rework_order_id, status);
    `);
  },
};
