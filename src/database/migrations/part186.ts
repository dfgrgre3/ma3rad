import type { Migration } from './support';
import { tableExists } from './support';

/**
 * Release 7 — أبعاد النطاق على مستوى منح صلاحيات المستخدم:
 *  - user_permissions تُعاد بناؤها بأعمدة company_id/site_id/project_id
 *    ('' = البُعد غير مقيّد). PK becomes (user_id, permission_code,
 *    company_id, site_id, project_id) so the same permission can be granted
 *    under several org scopes at once.
 *  - semantics: a scoped GRANT applies only when the evaluated context falls
 *    inside every non-empty dimension; a scoped DENY denies only inside its
 *    scope. Rows with all-empty dims behave exactly like before.
 */
export const MIGRATION_PART_186: Migration = {
  id: '285_permission_org_scope_dimensions',
  description: 'Per-grant company/site/project scope columns on user_permissions with composite PK.',
  up: (db) => {
    if (!tableExists(db, 'user_permissions')) return;
    const cols = db.exec("SELECT name FROM pragma_table_info('user_permissions')")[0]?.values || [];
    const names = new Set(cols.map((row) => String(row[0])));
    if (names.has('company_id')) return; // idempotent

    db.exec(`
      CREATE TABLE user_permissions_scoped (
        user_id TEXT NOT NULL,
        permission_code TEXT NOT NULL,
        effect TEXT NOT NULL DEFAULT 'GRANT',
        company_id TEXT NOT NULL DEFAULT '',
        site_id TEXT NOT NULL DEFAULT '',
        project_id TEXT NOT NULL DEFAULT '',
        PRIMARY KEY (user_id, permission_code, company_id, site_id, project_id),
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );
      INSERT INTO user_permissions_scoped (user_id, permission_code, effect)
        SELECT user_id, permission_code, COALESCE(effect, 'GRANT') FROM user_permissions;
      DROP TABLE user_permissions;
      ALTER TABLE user_permissions_scoped RENAME TO user_permissions;
      CREATE INDEX IF NOT EXISTS idx_user_permissions_scope
        ON user_permissions(user_id, company_id, site_id, project_id);
    `);
  },
};
