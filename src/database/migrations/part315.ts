import type { Database } from 'sql.js';
import type { Migration } from './support';

/**
 * Migration 315: Segregation of Duties engine (spec 5.2 / BR-024).
 *
 * - sod_rules: configurable rules. kind:
 *     DUTY_PAIR      one person must not perform duty_a AND duty_b on the same record
 *     PERMISSION_OWN a holder of `permission` must not perform duty_b on a record they requested (duty_a)
 *     SELF_ACTION    nobody may perform the action on their own account (self role/permission grant)
 *   mode: OFF (inactive) | BLOCK (refuse) | OVERRIDE (allowed only with a written
 *   reason; the exception is logged for audit review).
 *   min_amount: rule applies only when the record's magnitude (money, or a
 *   severity rank) is >= it; NULL means always.
 * - sod_duty_log: who performed which duty on which record.
 * - sod_events: every blocked attempt and every override, reviewable by an auditor.
 *
 * Only SELF_ROLE_GRANT ships enabled (pure privilege-escalation fix); every
 * other rule ships OFF so existing single-owner workflows keep working until
 * the business turns the controls on.
 */
export const MIGRATION_315_SEGREGATION_OF_DUTIES: Migration = {
  id: '315_segregation_of_duties',
  description: 'Add segregation-of-duties rules, duty log and exception events',
  up: (db: Database) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS sod_rules (
        code TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT,
        record_type TEXT NOT NULL,
        kind TEXT NOT NULL CHECK(kind IN ('DUTY_PAIR','PERMISSION_OWN','SELF_ACTION')),
        duty_a TEXT NOT NULL,
        duty_b TEXT,
        permission TEXT,
        min_amount REAL CHECK(min_amount IS NULL OR min_amount >= 0),
        mode TEXT NOT NULL DEFAULT 'OFF' CHECK(mode IN ('OFF','BLOCK','OVERRIDE')),
        is_system INTEGER NOT NULL DEFAULT 1,
        updated_by TEXT,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS sod_duty_log (
        id TEXT PRIMARY KEY,
        record_type TEXT NOT NULL,
        record_id TEXT NOT NULL,
        duty TEXT NOT NULL,
        user_id TEXT NOT NULL,
        user_name TEXT,
        magnitude REAL,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_sod_duty_log_record ON sod_duty_log(record_type, record_id);

      CREATE TABLE IF NOT EXISTS sod_events (
        id TEXT PRIMARY KEY,
        rule_code TEXT NOT NULL,
        record_type TEXT NOT NULL,
        record_id TEXT NOT NULL,
        duty TEXT NOT NULL,
        actor_id TEXT NOT NULL,
        actor_name TEXT,
        magnitude REAL,
        outcome TEXT NOT NULL CHECK(outcome IN ('BLOCKED','OVERRIDDEN')),
        reason TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        reviewed_by TEXT,
        reviewed_at TEXT,
        review_note TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_sod_events_created ON sod_events(created_at);
      CREATE INDEX IF NOT EXISTS idx_sod_events_rule ON sod_events(rule_code, outcome);
    `);

    const seed = db.prepare(
      `INSERT OR IGNORE INTO sod_rules
         (code, name, description, record_type, kind, duty_a, duty_b, permission, min_amount, mode)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    const rules: Array<Array<string | number | null>> = [
      ['PR_CREATE_APPROVE', 'منشئ طلب الشراء لا يعتمده',
        'من أنشأ طلب الشراء لا يكون هو المعتمد له (ضع حدًا ماليًا لتقييده بما يفوق قيمة معينة).',
        'PURCHASE_REQUEST', 'DUTY_PAIR', 'CREATE', 'APPROVE', null, null, 'OFF'],
      ['PAYMENT_INVOICE_RECORDER', 'مسجّل فاتورة المورد لا يعتمد دفعتها',
        'من سجّل فاتورة المورد لا يعتمد صرف الدفعة المرتبطة بها.',
        'SUPPLIER_PAYMENT', 'DUTY_PAIR', 'RECORD_INVOICE', 'APPROVE_PAYMENT', null, null, 'OFF'],
      ['QUALITY_HOLD_RELEASE', 'من حجز الدفعة لا يفك حجزها عالي الخطورة',
        'فك حجز جودة مرتبط بحالة عدم مطابقة عالية/حرجة يتطلب شخصًا مختلفًا عمّن أنشأ الحجز (الخطورة: 1 منخفضة … 4 حرجة).',
        'QUALITY_HOLD', 'DUTY_PAIR', 'PLACE_HOLD', 'RELEASE_HOLD', null, 3, 'OFF'],
      ['SECURITY_ADMIN_OWN_FINANCIAL', 'مدير الصلاحيات لا يعتمد معاملاته المالية',
        'من يملك صلاحية إدارة صلاحيات المستخدمين لا يعتمد طلبًا ماليًا قدّمه بنفسه.',
        'APPROVAL', 'PERMISSION_OWN', 'REQUEST', 'APPROVE_FINANCIAL', 'users.permissions', null, 'OFF'],
      ['SELF_ROLE_GRANT', 'لا منح صلاحيات ذاتيًا',
        'لا يمكن لمستخدم تغيير دوره أو صلاحياته الخاصة؛ يجب أن يتم ذلك بواسطة مستخدم آخر.',
        'USER', 'SELF_ACTION', 'SELF_GRANT', null, null, null, 'BLOCK'],
    ];
    for (const r of rules) seed.run(r);
    seed.free();
  },
};
