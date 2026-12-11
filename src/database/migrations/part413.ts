import type { Database } from 'sql.js';
import type { Migration } from './support';
import { tableExists } from './support';

/**
 * العمليات المسندة لمورّد (تشغيل خارجي): عقد يخرج فيه منتج/مكوّن إلى مورّد
 * للتشغيل ويعود بكميات مستلمة ومرفوضة. الوحدة لا تُنشئ آثاراً مخزنية ولا
 * قيوداً محاسبية — فاتورة صرف المواد تُربط لاحقاً عبر material_issue_id.
 */
export const MIGRATION_413_MANUFACTURING_SUBCONTRACTS: Migration = {
  id: '413_manufacturing_subcontracts',
  description: 'Add manufacturing subcontracting orders (outsourced operations) and the materials sent with them',
  up: (db: Database) => {
    // جداول أساسية لازمة للمفاتيح الخارجية — لا نُنشئ جداول قائمة.
    if (!tableExists(db, 'products') || !tableExists(db, 'suppliers') || !tableExists(db, 'branches')) return;

    db.exec(`
      CREATE TABLE IF NOT EXISTS manufacturing_subcontracts (
        id TEXT PRIMARY KEY,
        contract_number TEXT UNIQUE NOT NULL,
        production_order_id TEXT,
        operation_id TEXT,
        product_id TEXT NOT NULL,
        supplier_id TEXT NOT NULL,
        site_id TEXT,
        branch_id TEXT NOT NULL,
        company_id TEXT,
        quantity_sent REAL NOT NULL DEFAULT 0,
        quantity_received REAL NOT NULL DEFAULT 0,
        quantity_rejected REAL NOT NULL DEFAULT 0,
        unit_cost INTEGER NOT NULL DEFAULT 0,
        total_cost INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'DRAFT'
          CHECK(status IN ('DRAFT', 'SENT', 'PARTIAL', 'RECEIVED', 'CLOSED', 'CANCELLED')),
        sent_date TEXT,
        expected_return_date TEXT,
        received_date TEXT,
        material_issue_id TEXT,
        notes TEXT,
        created_by TEXT,
        closed_by TEXT,
        closed_at TEXT,
        version INTEGER NOT NULL DEFAULT 1,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (production_order_id) REFERENCES production_orders(id) ON DELETE SET NULL,
        FOREIGN KEY (product_id) REFERENCES products(id),
        FOREIGN KEY (supplier_id) REFERENCES suppliers(id),
        FOREIGN KEY (branch_id) REFERENCES branches(id),
        FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
        FOREIGN KEY (closed_by) REFERENCES users(id) ON DELETE SET NULL
      );
      CREATE INDEX IF NOT EXISTS idx_manufacturing_subcontracts_supplier
        ON manufacturing_subcontracts(supplier_id, status);
      CREATE INDEX IF NOT EXISTS idx_manufacturing_subcontracts_status
        ON manufacturing_subcontracts(status, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_manufacturing_subcontracts_site
        ON manufacturing_subcontracts(site_id);
      CREATE INDEX IF NOT EXISTS idx_manufacturing_subcontracts_order
        ON manufacturing_subcontracts(production_order_id);

      CREATE TABLE IF NOT EXISTS manufacturing_subcontract_materials (
        id TEXT PRIMARY KEY,
        subcontract_id TEXT NOT NULL,
        product_id TEXT NOT NULL,
        quantity_sent REAL NOT NULL DEFAULT 0,
        quantity_returned REAL NOT NULL DEFAULT 0,
        unit TEXT,
        note TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (subcontract_id) REFERENCES manufacturing_subcontracts(id) ON DELETE CASCADE,
        FOREIGN KEY (product_id) REFERENCES products(id)
      );
      CREATE INDEX IF NOT EXISTS idx_manufacturing_subcontract_materials_contract
        ON manufacturing_subcontract_materials(subcontract_id);
    `);
  },
};
