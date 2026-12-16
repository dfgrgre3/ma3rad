import { addColumn, tableExists } from './support';
import type { Migration } from './support';

/**
 * Migration 338: expense voucher fields — a sequential expense number and one attached
 * document (data URL) per expense, used by the payment-voucher print.
 */
export const MIGRATION_338_EXPENSE_VOUCHER_FIELDS: Migration = {
  id: '338_expense_voucher_fields',
  description: 'Add expense number and attachment to expenses',
  up: (db) => {
    if (!tableExists(db, 'expenses')) return;
    addColumn(db, 'expenses', 'expense_number', 'TEXT');
    addColumn(db, 'expenses', 'attachment', 'TEXT');
    addColumn(db, 'expenses', 'attachment_name', 'TEXT');
  },
};
