import type { Migration } from './support';
import { addColumn } from './support';

/**
 * Migration 290: quotation delivery and payment terms.
 *
 * Sales quotations now carry explicit delivery and payment terms so the
 * printed/shared offer matches the negotiated conditions. Added defensively:
 * fresh databases may already declare them, older ones gain them here.
 */
export const MIGRATION_290_QUOTATION_TERMS: Migration = {
  id: '290_quotation_delivery_payment_terms',
  description: 'Add delivery_terms and payment_terms columns to quotations',
  up: (db) => {
    addColumn(db, 'quotations', 'delivery_terms', 'TEXT');
    addColumn(db, 'quotations', 'payment_terms', 'TEXT');
  },
};
