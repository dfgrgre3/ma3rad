import type { Database } from 'sql.js';
import type { Migration } from './support';
import { tableExists } from './support';

/**
 * 417 — سجلات العينة الأولى (First Article Inspection) وقياساتها.
 *
 * تُسجل أول عينة منتجة من أمر إنتاج مع خصائصها ومواصفاتها وقيم القياس
 * والتفاوتات، ثم يجري اعتمادها (PASSED / FAILED / CONDITIONAL) أو إلغاؤها.
 */
export const MIGRATION_417_MANUFACTURING_FIRST_ARTICLE: Migration = {
  id: '417_manufacturing_first_article',
  description: 'First article inspection records and measurements',
  up: (db: Database) => {
    // أوامر الإنتاج شرط للإنشاء (الجداول المرجعية الأخرى أُنشئت قبلها).
    if (!tableExists(db, 'production_orders')) return;

    db.exec(`
      CREATE TABLE IF NOT EXISTS manufacturing_first_articles (
        id TEXT PRIMARY KEY,
        inspection_number TEXT UNIQUE NOT NULL,
        status TEXT NOT NULL DEFAULT 'PENDING'
          CHECK(status IN ('PENDING', 'PASSED', 'FAILED', 'CONDITIONAL', 'CANCELLED')),
        production_order_id TEXT NOT NULL,
        operation_id TEXT,
        product_id TEXT NOT NULL,
        sample_size INTEGER NOT NULL DEFAULT 1,
        inspected_by TEXT,
        inspected_at TEXT,
        decision_note TEXT,
        request_note TEXT,
        site_id TEXT,
        branch_id TEXT NOT NULL,
        company_id TEXT,
        version INTEGER NOT NULL DEFAULT 1,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (production_order_id) REFERENCES production_orders(id) ON DELETE CASCADE,
        FOREIGN KEY (product_id) REFERENCES products(id),
        FOREIGN KEY (inspected_by) REFERENCES users(id) ON DELETE SET NULL,
        FOREIGN KEY (branch_id) REFERENCES branches(id)
      );
      CREATE INDEX IF NOT EXISTS idx_manufacturing_first_articles_status
        ON manufacturing_first_articles(status);
      CREATE INDEX IF NOT EXISTS idx_manufacturing_first_articles_order
        ON manufacturing_first_articles(production_order_id);

      CREATE TABLE IF NOT EXISTS manufacturing_first_article_measurements (
        id TEXT PRIMARY KEY,
        inspection_id TEXT NOT NULL,
        characteristic TEXT NOT NULL,
        specification TEXT,
        nominal REAL,
        tolerance_plus REAL,
        tolerance_minus REAL,
        measured REAL,
        result TEXT NOT NULL DEFAULT 'PENDING' CHECK(result IN ('PENDING', 'PASS', 'FAIL')),
        note TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (inspection_id) REFERENCES manufacturing_first_articles(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_manufacturing_fai_measurements_inspection
        ON manufacturing_first_article_measurements(inspection_id);
    `);
  },
};
