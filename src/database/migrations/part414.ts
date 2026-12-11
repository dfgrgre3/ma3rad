import type { Database } from 'sql.js';
import type { Migration } from './support';
import { tableExists } from './support';

/**
 * حساب خدمات التشغيل الخارجي (مقاولو الباطن) المستخدم في قيد إغلاق أمر الإنتاج.
 *
 * عند إغلاق أمر إنتاج تُرسمل تكلفة عقود التشغيل الخارجي المستلمة/المغلقة مع
 * العمالة والتكاليف الصناعية غير المباشرة:
 *
 *   مدين 1104  مخزون الإنتاج التام        (بقيمة الخدمة)
 *   دائن 5217  خدمات التشغيل الخارجي (مقاولو الباطن)
 *
 * ملاحظة: الكود 5210 محجوز لحساب «مياه» (part392)، و5211‑5216 مستخدمة أيضًا،
 * لذا اختير أول كود حر في مجموعة 52.
 *
 * التكلفة فعلية فقط ولا تدخل في التكلفة المعيارية للأمر.
 */
export const MIGRATION_414_SUBCONTRACT_COST_ACCOUNT: Migration = {
  id: '414_subcontract_cost_account',
  description: 'Seed the outsourced-subcontracting service expense account (5217) credited when a production order closes',
  up: (db: Database) => {
    if (!tableExists(db, 'chart_of_accounts')) return;
    db.run(
      'INSERT OR IGNORE INTO chart_of_accounts (id, code, name, type, parent_code, balance, is_active) VALUES (?, ?, ?, ?, NULL, 0, 1)',
      ['acc_5217', '5217', 'خدمات التشغيل الخارجي (مقاولو الباطن)', 'EXPENSE'],
    );
  },
};
