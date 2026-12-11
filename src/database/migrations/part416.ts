import type { Database } from 'sql.js';
import type { Migration } from './support';
import { tableExists } from './support';

/**
 * 416 — ملف هندسة التغيير (Engineering Change Notice).
 *
 * يسجّل التغيير المقترح على الصنف/قائمة المواد/مسار التصنيع كمستند مستقل له
 * دورة حياة (مسودة ← مُقدَّم ← معتمد ← منفَّذ) وبنود تغيير مفصّلة (إضافة/إزالة/
 * استبدال/تحديث) لكل مكوّن. لا يغيّر هذا الملف أي BOM أو مسار فعلي: التنفيذ
 * يسجّل فقط معرّفات النسخة الناتجة (resulting_bom_id/resulting_route_id) التي
 * ينشئها المستخدم في وحدة BOM/المسارات، فيبقى أثر التغيير قابلاً للتتبع.
 */
export const MIGRATION_416_MANUFACTURING_ECN: Migration = {
  id: '416_manufacturing_ecn',
  description: 'Engineering change notices (ECN) with change lines and the DRAFT→SUBMITTED→APPROVED→IMPLEMENTED lifecycle',
  up: (db: Database) => {
    // الجداول المرجعية الأساسية (فروع/مستخدمون) شرط لإنشاء العلاقات.
    if (!tableExists(db, 'branches') || !tableExists(db, 'users')) return;

    /** قيد مفتاح خارجي يُضاف فقط إذا كان الجدول المرجعي موجوداً في هذه القاعدة. */
    const ref = (column: string, target: string, onDelete = 'SET NULL'): string =>
      tableExists(db, target)
        ? `,
        FOREIGN KEY (${column}) REFERENCES ${target}(id) ON DELETE ${onDelete}`
        : '';

    db.exec(`
      CREATE TABLE IF NOT EXISTS manufacturing_engineering_changes (
        id TEXT PRIMARY KEY,
        ecn_number TEXT NOT NULL UNIQUE,
        title TEXT NOT NULL,
        reason TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED', 'IMPLEMENTED', 'CANCELLED')),
        product_id TEXT,
        bom_id TEXT,
        route_id TEXT,
        site_id TEXT,
        branch_id TEXT NOT NULL,
        company_id TEXT,
        effective_date TEXT,
        requested_by TEXT,
        approved_by TEXT,
        approved_at TEXT,
        implementation_note TEXT,
        implemented_at TEXT,
        resulting_bom_id TEXT,
        resulting_route_id TEXT,
        version INTEGER NOT NULL DEFAULT 1,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (branch_id) REFERENCES branches(id)${ref('product_id', 'products')}${ref('bom_id', 'bills_of_materials')}${ref('route_id', 'manufacturing_routes')}${ref('site_id', 'sites')}${ref('requested_by', 'users')}${ref('approved_by', 'users')}${ref('resulting_bom_id', 'bills_of_materials')}${ref('resulting_route_id', 'manufacturing_routes')}
      );
      CREATE INDEX IF NOT EXISTS idx_manufacturing_ecn_status
        ON manufacturing_engineering_changes(status, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_manufacturing_ecn_product
        ON manufacturing_engineering_changes(product_id, status);
      CREATE INDEX IF NOT EXISTS idx_manufacturing_ecn_branch
        ON manufacturing_engineering_changes(branch_id, status);

      CREATE TABLE IF NOT EXISTS manufacturing_ecn_lines (
        id TEXT PRIMARY KEY,
        ecn_id TEXT NOT NULL,
        change_type TEXT NOT NULL CHECK(change_type IN ('ADD', 'REMOVE', 'REPLACE', 'UPDATE')),
        bom_item_id TEXT,
        component_product_id TEXT,
        quantity_before REAL,
        quantity_after REAL,
        unit_before TEXT,
        unit_after TEXT,
        note TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (ecn_id) REFERENCES manufacturing_engineering_changes(id) ON DELETE CASCADE${ref('bom_item_id', 'bom_items')}${ref('component_product_id', 'products')}
      );
      CREATE INDEX IF NOT EXISTS idx_manufacturing_ecn_lines_ecn
        ON manufacturing_ecn_lines(ecn_id, change_type);
    `);
  },
};
