import type { Migration } from './support';
import { addColumn, tableExists } from './support';

/**
 * Release 5 — أبعاد النطاق والاعتمادات متعددة المستويات:
 *  - approval_requests: أعمدة company_id/site_id/project_id لربط كل طلب
 *    بسياقه التنظيمي (يُملأ تلقائيًا من المرجع أو الفرع).
 *  - approval_policies: توسيع scope_type لتشمل COMPANY/SITE/PROJECT +
 *    عمود scope_id يحدد قيمة البُعد (NULL = كامل البُعد). الجدول صغير
 *    (إعدادات) لذا يُعاد بناؤه لتوسيع قيد CHECK.
 *  - approval_chain_templates/steps: سلاسل اعتماد مرتبة حسب نطاق
 *    (GLOBAL/COMPANY/BRANCH) وشريحة قيمة (min/max amount) — الخطوات إما
 *    بدور (approver_role) أو بموظف محدد (approver_employee_id).
 */
export const MIGRATION_PART_185: Migration = {
  id: '284_approval_scope_dimensions',
  description: 'Approval request scope columns, extended policy scopes, and amount-banded approval chain templates.',
  up: (db) => {
    if (tableExists(db, 'approval_requests')) {
      addColumn(db, 'approval_requests', 'company_id', 'TEXT');
      addColumn(db, 'approval_requests', 'site_id', 'TEXT');
      addColumn(db, 'approval_requests', 'project_id', 'TEXT');
      db.run('CREATE INDEX IF NOT EXISTS idx_approvals_company ON approval_requests(company_id, status)');
      db.run('CREATE INDEX IF NOT EXISTS idx_approvals_project ON approval_requests(project_id, status)');
    }

    if (tableExists(db, 'approval_policies')) {
      // إعادة بناء الجدول لتوسيع CHECK على scope_type وإضافة scope_id.
      db.exec(`
        CREATE TABLE approval_policies_new (
          operation_code TEXT PRIMARY KEY,
          mode TEXT NOT NULL DEFAULT 'APPROVAL' CHECK(mode IN ('DIRECT', 'APPROVAL', 'DISABLED')),
          executor_roles TEXT NOT NULL DEFAULT '[]',
          approver_roles TEXT NOT NULL DEFAULT '[]',
          min_approvals INTEGER NOT NULL DEFAULT 1 CHECK(min_approvals >= 1),
          allow_self_approval INTEGER NOT NULL DEFAULT 0 CHECK(allow_self_approval IN (0, 1)),
          max_value REAL,
          expires_after_hours INTEGER,
          approval_mode TEXT NOT NULL DEFAULT 'SINGLE' CHECK(approval_mode IN ('SINGLE', 'MULTI')),
          scope_type TEXT NOT NULL DEFAULT 'BRANCH' CHECK(scope_type IN ('BRANCH', 'WAREHOUSE', 'COMPANY', 'SITE', 'PROJECT', 'GLOBAL')),
          scope_id TEXT,
          updated_by TEXT,
          updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
        );
        INSERT INTO approval_policies_new (
          operation_code, mode, executor_roles, approver_roles, min_approvals,
          allow_self_approval, max_value, expires_after_hours, approval_mode,
          scope_type, updated_by, updated_at
        )
        SELECT operation_code, mode, executor_roles, approver_roles, min_approvals,
          allow_self_approval, max_value, expires_after_hours, approval_mode,
          scope_type, updated_by, updated_at
        FROM approval_policies;
        DROP TABLE approval_policies;
        ALTER TABLE approval_policies_new RENAME TO approval_policies;
      `);
    }

    db.exec(`
      CREATE TABLE IF NOT EXISTS approval_chain_templates (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        scope_type TEXT NOT NULL DEFAULT 'GLOBAL' CHECK(scope_type IN ('GLOBAL', 'COMPANY', 'SITE', 'BRANCH')),
        scope_id TEXT,
        min_amount REAL,
        max_amount REAL,
        is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0, 1)),
        created_by TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
      );
      CREATE INDEX IF NOT EXISTS idx_approval_chain_templates_scope
        ON approval_chain_templates(scope_type, scope_id, is_active);

      CREATE TABLE IF NOT EXISTS approval_chain_steps (
        id TEXT PRIMARY KEY,
        template_id TEXT NOT NULL,
        step_order INTEGER NOT NULL,
        approver_kind TEXT NOT NULL DEFAULT 'ROLE' CHECK(approver_kind IN ('ROLE', 'EMPLOYEE')),
        approver_role TEXT,
        approver_employee_id TEXT,
        label TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(template_id, step_order),
        FOREIGN KEY (template_id) REFERENCES approval_chain_templates(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_approval_chain_steps_template
        ON approval_chain_steps(template_id, step_order);
    `);
  },
};
