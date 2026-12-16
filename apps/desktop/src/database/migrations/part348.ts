import type { Migration } from './support';

export const MIGRATION_348_RESTAURANT_OPERATIONS_INTELLIGENCE: Migration = {
  id: '348_restaurant_operations_intelligence',
  description: 'Add restaurant tasks, personalized loyalty offers and kitchen transition history',
  up: (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS restaurant_tasks (
        id TEXT PRIMARY KEY,
        task_number TEXT NOT NULL UNIQUE,
        title TEXT NOT NULL,
        description TEXT,
        branch_id TEXT,
        assignee_user_id TEXT NOT NULL,
        assignee_employee_id TEXT,
        due_at TEXT,
        status TEXT NOT NULL DEFAULT 'ASSIGNED'
          CHECK(status IN ('ASSIGNED','SUBMITTED','APPROVED','REJECTED','CANCELLED')),
        created_by TEXT NOT NULL,
        reviewed_by TEXT,
        review_note TEXT,
        submitted_at TEXT,
        reviewed_at TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (branch_id) REFERENCES branches(id),
        FOREIGN KEY (assignee_user_id) REFERENCES users(id),
        FOREIGN KEY (assignee_employee_id) REFERENCES employees(id),
        FOREIGN KEY (created_by) REFERENCES users(id),
        FOREIGN KEY (reviewed_by) REFERENCES users(id)
      );
      CREATE INDEX IF NOT EXISTS idx_restaurant_tasks_assignee_status
        ON restaurant_tasks(assignee_user_id, status, due_at);
      CREATE INDEX IF NOT EXISTS idx_restaurant_tasks_branch_status
        ON restaurant_tasks(branch_id, status, created_at);

      CREATE TABLE IF NOT EXISTS restaurant_task_evidence (
        id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL,
        file_name TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        data_url TEXT NOT NULL,
        uploaded_by TEXT NOT NULL,
        uploaded_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (task_id) REFERENCES restaurant_tasks(id) ON DELETE CASCADE,
        FOREIGN KEY (uploaded_by) REFERENCES users(id)
      );
      CREATE INDEX IF NOT EXISTS idx_restaurant_task_evidence_task
        ON restaurant_task_evidence(task_id, uploaded_at);

      CREATE TABLE IF NOT EXISTS restaurant_loyalty_personalized_offers (
        id TEXT PRIMARY KEY,
        code TEXT NOT NULL UNIQUE,
        customer_id TEXT NOT NULL,
        product_id TEXT NOT NULL,
        discount_pct REAL NOT NULL CHECK(discount_pct > 0 AND discount_pct <= 100),
        expires_at TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'OFFERED'
          CHECK(status IN ('OFFERED','REDEEMED','EXPIRED','CANCELLED')),
        redeemed_order_id TEXT,
        created_by TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (customer_id) REFERENCES customers(id),
        FOREIGN KEY (product_id) REFERENCES products(id),
        FOREIGN KEY (created_by) REFERENCES users(id),
        FOREIGN KEY (redeemed_order_id) REFERENCES restaurant_orders(id)
      );
      CREATE INDEX IF NOT EXISTS idx_rest_loyalty_personal_customer_status
        ON restaurant_loyalty_personalized_offers(customer_id, status, expires_at);

      CREATE TABLE IF NOT EXISTS restaurant_kitchen_events (
        id TEXT PRIMARY KEY,
        order_id TEXT NOT NULL,
        item_id TEXT NOT NULL,
        station_id TEXT,
        from_status TEXT,
        to_status TEXT NOT NULL,
        reason TEXT,
        changed_by TEXT NOT NULL,
        changed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (order_id) REFERENCES restaurant_orders(id),
        FOREIGN KEY (item_id) REFERENCES restaurant_order_items(id),
        FOREIGN KEY (station_id) REFERENCES restaurant_kitchen_stations(id),
        FOREIGN KEY (changed_by) REFERENCES users(id)
      );
      CREATE INDEX IF NOT EXISTS idx_rest_kitchen_events_station_date
        ON restaurant_kitchen_events(station_id, changed_at);
      CREATE INDEX IF NOT EXISTS idx_rest_kitchen_events_item_date
        ON restaurant_kitchen_events(item_id, changed_at);
    `);
  },
};
