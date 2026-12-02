import { addColumn, tableExists } from './support';
import type { Migration } from './support';

/**
 * Migration 332: goods-receipt (GRN) fields required by purchasing.
 *
 * - goods_receipt_notes.supplier_invoice_number / supplier_invoice_attachment:
 *   the supplier's invoice number and a scanned copy (data URL) attached to the receipt.
 * - goods_receipt_note_items.expiry_date: shelf-life date of the received lot.
 * - goods_receipt_note_items.rejection_reason: why damaged/short quantities were refused.
 */
export const MIGRATION_332_GOODS_RECEIPT_EXPIRY_REJECTION: Migration = {
  id: '332_goods_receipt_expiry_rejection',
  description: 'Add supplier invoice, expiry date and rejection reason to goods receipts',
  up: (db) => {
    if (tableExists(db, 'goods_receipt_notes')) {
      addColumn(db, 'goods_receipt_notes', 'supplier_invoice_number', 'TEXT');
      addColumn(db, 'goods_receipt_notes', 'supplier_invoice_attachment', 'TEXT');
    }
    if (tableExists(db, 'goods_receipt_note_items')) {
      addColumn(db, 'goods_receipt_note_items', 'expiry_date', 'TEXT');
      addColumn(db, 'goods_receipt_note_items', 'rejection_reason', 'TEXT');
    }
  },
};
