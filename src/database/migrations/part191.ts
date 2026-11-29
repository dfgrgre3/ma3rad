import type { Migration } from './support';
import { addColumn, tableExists } from './support';

/**
 * Migration 291: extend suppliers and customers master data.
 *
 * Suppliers gain the fields a purchasing master needs: contact person,
 * website, bank details (name/account/IBAN), lead time and manual
 * quality/delivery ratings with evaluation notes.
 * Customers gain email, contact person and website (they already have
 * credit limit, payment terms, assigned sales rep and price list).
 */
export const MIGRATION_291_PARTIES_CONTACT_BANK_FIELDS: Migration = {
  id: '291_parties_contact_bank_fields',
  description: 'Add contact/bank/lead-time/rating fields to suppliers and email/contact/website to customers',
  up: (db) => {
    if (tableExists(db, 'suppliers')) {
      addColumn(db, 'suppliers', 'contact_person', 'TEXT');
      addColumn(db, 'suppliers', 'website', 'TEXT');
      addColumn(db, 'suppliers', 'bank_name', 'TEXT');
      addColumn(db, 'suppliers', 'bank_account', 'TEXT');
      addColumn(db, 'suppliers', 'iban', 'TEXT');
      addColumn(db, 'suppliers', 'lead_time_days', 'INTEGER');
      addColumn(db, 'suppliers', 'rating_quality', 'INTEGER');
      addColumn(db, 'suppliers', 'rating_delivery', 'INTEGER');
      addColumn(db, 'suppliers', 'evaluation_notes', 'TEXT');
    }
    if (tableExists(db, 'customers')) {
      addColumn(db, 'customers', 'email', 'TEXT');
      addColumn(db, 'customers', 'contact_person', 'TEXT');
      addColumn(db, 'customers', 'website', 'TEXT');
    }
  },
};
