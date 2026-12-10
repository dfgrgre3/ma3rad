import type { Migration } from './support';
import { addColumn, tableExists } from './support';

/**
 * Migration 392: restaurant finance.
 * - Chart of accounts: utilities, maintenance, marketing, delivery, cleaning, platform commissions
 *   and a cash over/short account (5292) used when a cashier shift closes with a difference.
 * - expense_categories: account_code (GL mapping), is_restaurant, requires_receipt, default_cost_allocation.
 * - expenses: account_code, cost_center_id, approval_id so each expense carries its GL account and cost centre.
 * - cash_movements: counter_kind (BANK / SAFE / OTHER) so bank deposits & withdrawals are posted to the bank account.
 * All idempotent.
 */
const ACCOUNTS: Array<[string, string, string]> = [
  ['acc_5209', '5209', 'كهرباء'],
  ['acc_5210', '5210', 'مياه'],
  ['acc_5211', '5211', 'غاز وطاقة'],
  ['acc_5212', '5212', 'صيانة وإصلاحات'],
  ['acc_5213', '5213', 'تسويق وإعلان'],
  ['acc_5214', '5214', 'توصيل ونقل'],
  ['acc_5215', '5215', 'مواد تنظيف'],
  ['acc_5216', '5216', 'عمولات منصات التوصيل'],
  ['acc_5292', '5292', 'عجز وزيادة الصندوق'],
];

// [id, name, description, account, requiresReceipt]
const CATEGORIES: Array<[string, string, string, string, number]> = [
  ['rexp_rent', 'إيجار', 'إيجار المطعم والمخازن', '5203', 1],
  ['rexp_electricity', 'كهرباء', 'فواتير الكهرباء', '5209', 1],
  ['rexp_water', 'مياه', 'فواتير المياه', '5210', 1],
  ['rexp_gas', 'غاز', 'غاز الطهي والطاقة', '5211', 1],
  ['rexp_wages', 'أجور', 'أجور وعمالة (غير مدرجة في كشف الرواتب)', '5202', 0],
  ['rexp_maintenance', 'صيانة', 'صيانة المعدات والمبنى', '5212', 1],
  ['rexp_marketing', 'تسويق', 'إعلانات وتسويق', '5213', 1],
  ['rexp_delivery', 'توصيل', 'تكاليف التوصيل', '5214', 0],
  ['rexp_cleaning', 'مواد تنظيف', 'مواد ومستلزمات النظافة', '5215', 1],
  ['rexp_platform_fees', 'عمولات المنصات', 'عمولات تطبيقات التوصيل', '5216', 0],
  ['rexp_other', 'مصروفات تشغيلية أخرى', 'مصروفات تشغيلية متنوعة', '5201', 0],
];

export const MIGRATION_392_RESTAURANT_FINANCE: Migration = {
  id: '392_restaurant_finance',
  description: 'Restaurant expense categories mapped to GL accounts, cost centre on expenses, cash over/short account',
  up: (db) => {
    if (tableExists(db, 'chart_of_accounts')) {
      for (const [id, code, name] of ACCOUNTS) {
        db.run(
          'INSERT OR IGNORE INTO chart_of_accounts (id, code, name, type, parent_code, balance, is_active) VALUES (?,?,?,?,NULL,0,1)',
          [id, code, name, 'EXPENSE']
        );
      }
    }
    addColumn(db, 'expense_categories', 'account_code', 'TEXT');
    addColumn(db, 'expense_categories', 'is_restaurant', 'INTEGER NOT NULL DEFAULT 0');
    addColumn(db, 'expense_categories', 'requires_receipt', 'INTEGER NOT NULL DEFAULT 0');
    addColumn(db, 'expenses', 'account_code', 'TEXT');
    addColumn(db, 'expenses', 'cost_center_id', 'TEXT');
    addColumn(db, 'expenses', 'approval_id', 'TEXT');
    addColumn(db, 'cash_movements', 'counter_kind', 'TEXT');
    if (tableExists(db, 'expense_categories')) {
      for (const [id, name, description, account, receipt] of CATEGORIES) {
        db.run(
          'INSERT OR IGNORE INTO expense_categories (id, name, description, account_code, is_restaurant, requires_receipt) VALUES (?,?,?,?,1,?)',
          [id, name, description, account, receipt]
        );
        // The name may already exist (e.g. a user-created "إيجار"): adopt it instead of duplicating.
        db.run(
          'UPDATE expense_categories SET account_code = COALESCE(account_code, ?), is_restaurant = 1 WHERE name = ?',
          [account, name]
        );
      }
    }
  },
};
