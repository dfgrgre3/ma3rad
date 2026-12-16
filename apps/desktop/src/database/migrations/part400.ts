import type { Migration } from './support';
import { addColumn } from './support';

/** Migration 400: purchase_request_items.suggested_supplier_id — supplier proposed by the restaurant auto-request. */
export const MIGRATION_400_PURCHASE_REQUEST_SUGGESTED_SUPPLIER: Migration = {
  id: '400_purchase_request_suggested_supplier',
  description: 'Add suggested_supplier_id to purchase_request_items',
  up: (db) => {
    addColumn(db, 'purchase_request_items', 'suggested_supplier_id', 'TEXT');
  },
};
