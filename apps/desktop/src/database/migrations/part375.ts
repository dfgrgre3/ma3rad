import type { Migration } from './support';

/** Migration 375: per-invoice tax breakdown of restaurant bills (VAT + ordered extra taxes) for receipts and reprints. */
export const MIGRATION_375_RESTAURANT_INVOICE_TAXES: Migration = {
  id: '375_restaurant_invoice_taxes',
  description: 'Create restaurant_invoice_taxes',
  up: (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS restaurant_invoice_taxes (
        id TEXT PRIMARY KEY,
        invoice_id TEXT NOT NULL,
        sort_order INTEGER NOT NULL DEFAULT 0,
        tax_code TEXT NOT NULL,
        name TEXT NOT NULL,
        pct REAL NOT NULL DEFAULT 0,
        base_minor INTEGER NOT NULL DEFAULT 0,
        amount_minor INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX IF NOT EXISTS idx_restaurant_invoice_taxes_invoice ON restaurant_invoice_taxes(invoice_id);
    `);
  },
};
