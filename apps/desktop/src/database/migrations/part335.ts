import { addColumn, tableExists } from './support';
import type { Migration } from './support';

/**
 * Migration 335: payment terms on purchase orders (e.g. "30 يوم من الاستلام").
 */
export const MIGRATION_335_PURCHASE_ORDER_PAYMENT_TERMS: Migration = {
  id: '335_purchase_order_payment_terms',
  description: 'Add purchase_orders.payment_terms',
  up: (db) => {
    if (tableExists(db, 'purchase_orders')) addColumn(db, 'purchase_orders', 'payment_terms', 'TEXT');
  },
};
