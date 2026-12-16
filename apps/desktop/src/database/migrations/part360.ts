import type { Migration } from './support';
import { tableExists } from './support';

/**
 * Permission Engine — شروط السياق (حالة السجل / وقت العمل / القسم).
 * كل صف يصف متى تكون الصلاحية «مسموحة»؛ خرقه يؤدي إلى الرفض أو طلب موافقة،
 * ويمكن تجاوزه بصلاحية override صريحة (تفويض محدد).
 */
export const MIGRATION_360_PERMISSION_CONDITIONS: Migration = {
  id: '360_permission_conditions',
  description: 'Contextual permission conditions: record status, working hours / shift window, department',
  up: (db) => {
    if (tableExists(db, 'permission_conditions')) return;
    db.run(`
      CREATE TABLE IF NOT EXISTS permission_conditions (
        id TEXT PRIMARY KEY,
        permission_code TEXT NOT NULL,
        scope_type TEXT NOT NULL CHECK(scope_type IN ('ROLE','USER')),
        scope_id TEXT NOT NULL,
        allowed_statuses TEXT,
        blocked_statuses TEXT,
        days_of_week TEXT,
        time_from TEXT,
        time_to TEXT,
        department_ids TEXT,
        on_violation TEXT NOT NULL DEFAULT 'DENY' CHECK(on_violation IN ('DENY','REQUIRE_APPROVAL')),
        override_permission TEXT,
        note TEXT,
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);
    db.run('CREATE INDEX IF NOT EXISTS idx_permission_conditions_code ON permission_conditions(permission_code, scope_type, scope_id)');
  },
};
