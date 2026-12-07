import { addColumn, tableExists } from './support';
import type { Migration } from './support';

export const MIGRATION_350_RESTAURANT_SPLIT_BILL_ITEM_LINK: Migration = {
  id: '350_restaurant_split_bill_item_link',
  description: 'Keep restaurant order lines and kitchen history linked to split-bill invoices',
  up: (db) => {
    if (!tableExists(db, 'restaurant_order_items')) return;
    addColumn(db, 'restaurant_order_items', 'billed_invoice_id', 'TEXT');
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_rest_order_items_billed_invoice
      ON restaurant_order_items(billed_invoice_id)
      WHERE billed_invoice_id IS NOT NULL
    `);
  },
};
