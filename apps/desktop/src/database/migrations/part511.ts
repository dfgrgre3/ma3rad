import { tableExists } from './support';
import type { Migration } from './support';

/**
 * Migration 511: fine-grained manufacturing action permissions + segregation
 * of duties rules.
 *
 * Each sensitive function (release, material issue, receipt, QC-hold release,
 * scrap approval, closing, reopen, asset management, OT configuration) gets its
 * own permission code instead of relying on the broad `manufacturing.manage`.
 * Existing roles that already held the coarse source keep working: the new code
 * is granted once to every role holding a listed source.
 */
const PERMISSIONS = [
  ['manufacturing.orders.update', 'تعديل أمر إنتاج'],
  ['manufacturing.orders.release', 'إطلاق أمر إنتاج'],
  ['manufacturing.materials.issue', 'صرف خامات الإنتاج'],
  ['manufacturing.receipts.receive', 'استلام الإنتاج التام'],
  ['manufacturing.quality.release', 'تحرير حجز الجودة'],
  ['manufacturing.scrap.approve', 'اعتماد الهالك وإعادة التشغيل'],
  ['manufacturing.orders.close', 'إغلاق أمر إنتاج'],
  ['manufacturing.assets.manage', 'إدارة الماكينات والأصول الصناعية'],
  ['manufacturing.ot.configure', 'إعداد الاتصالات الصناعية OT'],
] as const;

const GRANTS: Array<{ permission: string; sources: string[] }> = [
  { permission: 'manufacturing.orders.update', sources: ['manufacturing.orders.create', 'manufacturing.manage'] },
  { permission: 'manufacturing.orders.release', sources: ['manufacturing.orders.execute', 'manufacturing.manage'] },
  { permission: 'manufacturing.materials.issue', sources: ['manufacturing.orders.execute', 'manufacturing.manage'] },
  { permission: 'manufacturing.receipts.receive', sources: ['manufacturing.orders.execute', 'manufacturing.manage'] },
  { permission: 'manufacturing.quality.release', sources: ['manufacturing.quality.manage', 'manufacturing.manage'] },
  { permission: 'manufacturing.scrap.approve', sources: ['manufacturing.disposition.manage', 'manufacturing.manage'] },
  { permission: 'manufacturing.orders.close', sources: ['manufacturing.orders.execute', 'manufacturing.manage'] },
  { permission: 'manufacturing.assets.manage', sources: ['manufacturing.manage', 'manufacturing.maintenance.manage'] },
  { permission: 'manufacturing.ot.configure', sources: ['manufacturing.manage'] },
];

const SOD_RULES: Array<[string, string, string, string, string, string, string, string | null, string | null, string]> = [
  ['MFG_ORDER_CREATE_APPROVE', 'منشئ أمر الإنتاج لا يعتمده',
    'من أنشأ أمر الإنتاج لا يجوز أن يكون هو من يعتمده؛ يجب أن يعتمده مستخدم آخر.',
    'PRODUCTION_ORDER', 'DUTY_PAIR', 'CREATE', 'APPROVE', null, null, 'BLOCK'],
  ['MFG_SCRAP_RECORD_APPROVE', 'مسجّل الهالك لا يعتمده',
    'من سجّل الهالك أو طلب إعادة التشغيل لا يعتمد الصرف/الإعادة لنفس السجل.',
    'SCRAP', 'DUTY_PAIR', 'RECORD', 'APPROVE', null, null, 'BLOCK'],
  ['MFG_ORDER_CLOSE_REOPEN', 'مُغلق الأمر لا يعيد فتحه',
    'من أغلق أمر الإنتاج لا يجوز أن يكون هو من يعيد فتحه.',
    'PRODUCTION_ORDER', 'DUTY_PAIR', 'CLOSE', 'REOPEN', null, null, 'OVERRIDE'],
];

export const MIGRATION_511_MANUFACTURING_FUNCTION_PERMISSIONS: Migration = {
  id: '511_manufacturing_function_permissions',
  description: 'Seed function-level manufacturing permissions, role backfill and SoD rules',
  up: (db) => {
    if (tableExists(db, 'permissions')) {
      for (const [code, name] of PERMISSIONS) {
        db.run(
          'INSERT OR IGNORE INTO permissions (id, code, name, module, description) VALUES (?, ?, ?, ?, ?)',
          [`perm_${code}`, code, name, 'MANUFACTURING', ''],
        );
      }
    }
    if (tableExists(db, 'role_permissions')) {
      for (const { permission, sources } of GRANTS) {
        const placeholders = sources.map(() => '?').join(', ');
        db.run(
          `INSERT OR IGNORE INTO role_permissions (role_code, permission_code)
           SELECT DISTINCT role_code, ? FROM role_permissions WHERE permission_code IN (${placeholders})`,
          [permission, ...sources],
        );
      }
    }
    if (tableExists(db, 'sod_rules')) {
      const seed = db.prepare(
        `INSERT OR IGNORE INTO sod_rules
           (code, name, description, record_type, kind, duty_a, duty_b, permission, min_amount, mode)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const rule of SOD_RULES) seed.run(rule as unknown as never[]);
      seed.free();
    }
  },
};
