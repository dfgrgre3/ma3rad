import type { Migration } from './support';
import { addColumn } from './support';

/**
 * Migration 292: BOM effectiveness window, substitutes and approval workflow.
 *
 * Adds:
 *  - valid_from / valid_to on bills_of_materials (recipe version validity window)
 *  - approval_status + submitted/approved audit columns (submit-for-approval flow)
 *  - substitute_product_id on bom_items (alternative material per component)
 *
 * All columns are added defensively so fresh databases that already declare
 * them and older upgraded databases converge on the same schema.
 */
export const MIGRATION_292_BOM_EFFECTIVE_SUBSTITUTES_APPROVAL: Migration = {
  id: '292_bom_effective_substitutes_approval',
  description: 'Add BOM validity dates, substitutes and approval workflow columns',
  up: (db) => {
    addColumn(db, 'bills_of_materials', 'valid_from', 'TEXT');
    addColumn(db, 'bills_of_materials', 'valid_to', 'TEXT');
    addColumn(db, 'bills_of_materials', 'approval_status', "TEXT DEFAULT 'NONE'");
    addColumn(db, 'bills_of_materials', 'submitted_by', 'TEXT');
    addColumn(db, 'bills_of_materials', 'submitted_at', 'TEXT');
    addColumn(db, 'bills_of_materials', 'approved_by', 'TEXT');
    addColumn(db, 'bills_of_materials', 'approved_at', 'TEXT');
    addColumn(db, 'bom_items', 'substitute_product_id', 'TEXT');
  },
};
