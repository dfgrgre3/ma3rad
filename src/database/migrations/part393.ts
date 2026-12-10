import type { Migration } from './support';
import { tableExists } from './support';

/**
 * Migration 393: reservation deposits.
 * 2109 «عربون حجوزات» (liability) holds deposits until they are refunded or forfeited;
 * 4195 «عربون حجوزات مصادَر» (revenue) receives forfeited deposits.
 */
export const MIGRATION_393_RESERVATION_DEPOSITS: Migration = {
  id: '393_reservation_deposits',
  description: 'Chart of accounts: reservation deposit liability (2109) and forfeited deposit revenue (4195)',
  up: (db) => {
    if (!tableExists(db, 'chart_of_accounts')) return;
    db.run(
      `INSERT OR IGNORE INTO chart_of_accounts (id, code, name, type, parent_code, balance, is_active)
       VALUES ('acc_2109', '2109', 'عربون حجوزات', 'LIABILITY', NULL, 0, 1)`
    );
    db.run(
      `INSERT OR IGNORE INTO chart_of_accounts (id, code, name, type, parent_code, balance, is_active)
       VALUES ('acc_4195', '4195', 'عربون حجوزات مصادَر', 'REVENUE', NULL, 0, 1)`
    );
  },
};
