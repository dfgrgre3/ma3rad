import type { Migration } from './support';
import { tableExists } from './support';

/**
 * Sensitive manufacturing action permissions introduced with the
 * manufacturing hardening work:
 *  - manufacturing.costing.freeze  (freeze a standard cost version)
 *  - manufacturing.orders.reopen   (reopen a closed production order)
 *  - manufacturing.batch.release   (release an electronic batch record)
 *
 * Existing databases already carry the RBAC seeding marker, so the seeder
 * would not grant these to current roles. Grant each one once to every role
 * that already held its coarse-grained source, mirroring part50.
 */
const PERMISSIONS = [
  ['perm_manufacturing.costing.freeze', 'manufacturing.costing.freeze', 'تجميد التكلفة المعيارية', 'MANUFACTURING', ''],
  ['perm_manufacturing.orders.reopen', 'manufacturing.orders.reopen', 'إعادة فتح أمر إنتاج مغلق', 'MANUFACTURING', ''],
  ['perm_manufacturing.batch.release', 'manufacturing.batch.release', 'إفراج سجل التشغيلة (Batch Release)', 'MANUFACTURING', ''],
] as const;

const GRANTS: Array<{ permission: string; sources: string[] }> = [
  { permission: 'manufacturing.costing.freeze', sources: ['manufacturing.manage', 'manufacturing.boms.manage'] },
  { permission: 'manufacturing.orders.reopen', sources: ['manufacturing.manage'] },
  { permission: 'manufacturing.batch.release', sources: ['manufacturing.manage', 'manufacturing.quality.manage'] },
];

export const MIGRATION_475_MANUFACTURING_ACTION_PERMISSIONS: Migration = {
  id: '475_manufacturing_action_permissions',
  description: 'Seed fine-grained manufacturing action permissions and backfill role grants',
  up: (db) => {
    if (!tableExists(db, 'permissions') || !tableExists(db, 'role_permissions')) return;
    for (const [id, code, name, module, description] of PERMISSIONS) {
      db.run(
        'INSERT OR IGNORE INTO permissions (id, code, name, module, description) VALUES (?, ?, ?, ?, ?)',
        [id, code, name, module, description],
      );
    }
    for (const { permission, sources } of GRANTS) {
      const placeholders = sources.map(() => '?').join(', ');
      db.run(
        `INSERT OR IGNORE INTO role_permissions (role_code, permission_code)
         SELECT DISTINCT role_code, ? FROM role_permissions WHERE permission_code IN (${placeholders})`,
        [permission, ...sources],
      );
    }
  },
};
