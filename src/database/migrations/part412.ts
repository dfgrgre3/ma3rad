import type { Database } from 'sql.js';
import type { Migration } from './support';
import { tableExists } from './support';

/**
 * 412 — خطط جدولة الإنتاج (APS) المحفوظة والمعتمدة.
 *
 * يحفظ اللقطة التي كانت تُحسب في الذاكرة فقط عبر costing.getProductionSchedule
 * بحيث يمكن اعتمادها ونشرها ثم مقارنتها بالتنفيذ الفعلي (planned مقابل actual).
 */
export const MIGRATION_412_MANUFACTURING_SCHEDULE_PLANS: Migration = {
  id: '412_manufacturing_schedule_plans',
  description: 'Persisted APS production schedule plans, entries, approval workflow and variance basis',
  up: (db: Database) => {
    // الجداول المرجعية (فروع/مستخدمون/مراكز عمل/عمليات أوامر الإنتاج) شرط للإنشاء.
    if (
      !tableExists(db, 'branches')
      || !tableExists(db, 'users')
      || !tableExists(db, 'work_centers')
      || !tableExists(db, 'production_order_operations')
    ) return;

    db.exec(`
      CREATE TABLE IF NOT EXISTS manufacturing_schedule_plans (
        id TEXT PRIMARY KEY,
        plan_number TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        site_id TEXT,
        branch_id TEXT NOT NULL,
        company_id TEXT,
        horizon_from TEXT NOT NULL,
        horizon_to TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT', 'APPROVED', 'PUBLISHED', 'ARCHIVED')),
        algorithm TEXT NOT NULL DEFAULT 'APS',
        minutes_scale REAL NOT NULL DEFAULT 1,
        total_operations INTEGER NOT NULL DEFAULT 0,
        bottleneck_count INTEGER NOT NULL DEFAULT 0,
        notes TEXT,
        created_by TEXT,
        approved_by TEXT,
        approved_at TEXT,
        published_at TEXT,
        version INTEGER NOT NULL DEFAULT 1,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (branch_id) REFERENCES branches(id),
        FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
      );
      CREATE INDEX IF NOT EXISTS idx_manufacturing_schedule_plans_status
        ON manufacturing_schedule_plans(status, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_manufacturing_schedule_plans_site
        ON manufacturing_schedule_plans(site_id, status);
      CREATE INDEX IF NOT EXISTS idx_manufacturing_schedule_plans_branch
        ON manufacturing_schedule_plans(branch_id, status);

      CREATE TABLE IF NOT EXISTS manufacturing_schedule_entries (
        id TEXT PRIMARY KEY,
        plan_id TEXT NOT NULL,
        order_id TEXT NOT NULL,
        operation_id TEXT NOT NULL,
        work_center_id TEXT NOT NULL,
        sequence INTEGER NOT NULL DEFAULT 0,
        priority TEXT,
        due_date TEXT,
        planned_minutes REAL NOT NULL DEFAULT 0,
        planned_start_minutes REAL NOT NULL DEFAULT 0,
        planned_end_minutes REAL NOT NULL DEFAULT 0,
        capacity_per_day REAL NOT NULL DEFAULT 0,
        utilization_percent REAL,
        is_bottleneck INTEGER NOT NULL DEFAULT 0,
        alternative_center_id TEXT,
        note TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (plan_id) REFERENCES manufacturing_schedule_plans(id) ON DELETE CASCADE,
        FOREIGN KEY (work_center_id) REFERENCES work_centers(id),
        FOREIGN KEY (operation_id) REFERENCES production_order_operations(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_manufacturing_schedule_entries_plan
        ON manufacturing_schedule_entries(plan_id, sequence, planned_start_minutes);
      CREATE INDEX IF NOT EXISTS idx_manufacturing_schedule_entries_order
        ON manufacturing_schedule_entries(order_id);
      CREATE INDEX IF NOT EXISTS idx_manufacturing_schedule_entries_operation
        ON manufacturing_schedule_entries(operation_id);
      CREATE INDEX IF NOT EXISTS idx_manufacturing_schedule_entries_center
        ON manufacturing_schedule_entries(work_center_id, is_bottleneck);
    `);
  },
};
