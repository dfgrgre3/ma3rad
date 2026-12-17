import { tableExists } from './support';
import type { Migration } from './support';

/**
 * Migration 515: closing/reopening keeps the SoD rule but allows a documented
 * override. The two-person reopen approval remains the primary path; the direct
 * reopen must carry a written reason that is logged for review.
 */
export const MIGRATION_515_MFG_REOPEN_SOD_OVERRIDE: Migration = {
  id: '515_mfg_reopen_sod_override',
  description: 'Allow documented override for manufacturing close/reopen SoD rule',
  up: (db) => {
    if (!tableExists(db, 'sod_rules')) return;
    db.run(
      `UPDATE sod_rules SET mode = 'OVERRIDE', updated_at = CURRENT_TIMESTAMP
       WHERE code = 'MFG_ORDER_CLOSE_REOPEN' AND mode = 'BLOCK'`,
    );
  },
};
