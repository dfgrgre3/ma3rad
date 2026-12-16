-- Migration: Add Stock Policy Tables
-- Run: sqlite3 your_database.db < scripts/migration-add-stock-policy.sql
-- Or from Node: require('sqlite3').verbose().Database('your_database.db').exec(sql)

-- ============================================
-- stock_override_records table
-- ============================================
CREATE TABLE IF NOT EXISTS stock_override_records (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL,
  menu_item_id TEXT NOT NULL,
  menu_item_name TEXT NOT NULL,
  size_id TEXT,
  quantity INTEGER NOT NULL,
  required_stock TEXT NOT NULL,
  available_stock TEXT NOT NULL,
  overridden_by TEXT NOT NULL,
  overridden_by_name TEXT NOT NULL,
  reason TEXT NOT NULL,
  timestamp TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (order_id) REFERENCES restaurant_orders(id) ON DELETE CASCADE
);

-- ============================================
-- Indexes
-- ============================================
CREATE INDEX IF NOT EXISTS idx_stock_override_order ON stock_override_records(order_id);
CREATE INDEX IF NOT EXISTS idx_stock_override_user ON stock_override_records(overridden_by);
CREATE INDEX IF NOT EXISTS idx_stock_override_timestamp ON stock_override_records(timestamp);
CREATE INDEX IF NOT EXISTS idx_stock_override_menu ON stock_override_records(menu_item_id);

-- ============================================
-- Verification query
-- ============================================
SELECT 
  'Stock policy tables created:' as status,
  COUNT(*) as count
FROM sqlite_master 
WHERE type='table' 
  AND name = 'stock_override_records';
