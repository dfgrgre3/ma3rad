import type { Migration } from './support';
import { addColumn, tableExists } from './support';

/**
 * 488: Interplant stock posting.
 * Records which warehouses moved the goods and whether stock/ledger were
 * posted on each side, so a transfer can be traced (and reversed) from stock.
 */
export const MIGRATION_488_INTERPLANT_STOCK: Migration = {
  id: '488_interplant_stock',
  description: 'Add warehouse and stock-posting flags to interplant transfers.',
  up: (db) => {
    if (!tableExists(db, 'manufacturing_interplant_transfers')) return;
    for (const [column, definition] of [
      ['from_warehouse_id', 'TEXT'],
      ['to_warehouse_id', 'TEXT'],
      ['stock_posted', 'INTEGER NOT NULL DEFAULT 0'],
      ['stock_received', 'INTEGER NOT NULL DEFAULT 0'],
      ['stock_issue_tx_id', 'TEXT'],
    ] as const) {
      addColumn(db, 'manufacturing_interplant_transfers', column, definition);
    }
  },
};
