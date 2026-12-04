-- Migration: Add Payment Transactions Table
-- Run: sqlite3 your_database.db < scripts/migration-add-payment-transactions.sql
-- Or from Node: require('sqlite3').verbose().Database('your_database.db').exec(sql)

-- ============================================
-- restaurant_payment_transactions table
-- ============================================
CREATE TABLE IF NOT EXISTS restaurant_payment_transactions (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL,
  order_number TEXT NOT NULL,
  gateway_id TEXT NOT NULL,
  gateway_name TEXT NOT NULL,
  gateway_reference TEXT NOT NULL,
  amount INTEGER NOT NULL,
  currency TEXT NOT NULL DEFAULT 'EGP',
  status TEXT NOT NULL DEFAULT 'PENDING',
  payment_url TEXT,
  transaction_id TEXT,
  gateway_response TEXT,
  error TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  verified_at TEXT,
  FOREIGN KEY (order_id) REFERENCES restaurant_orders(id) ON DELETE CASCADE
);

-- ============================================
-- Indexes
-- ============================================
CREATE INDEX IF NOT EXISTS idx_payment_transactions_order ON restaurant_payment_transactions(order_id);
CREATE INDEX IF NOT EXISTS idx_payment_transactions_gateway ON restaurant_payment_transactions(gateway_id);
CREATE INDEX IF NOT EXISTS idx_payment_transactions_status ON restaurant_payment_transactions(status);
CREATE INDEX IF NOT EXISTS idx_payment_transactions_created ON restaurant_payment_transactions(created_at);
CREATE INDEX IF NOT EXISTS idx_payment_transactions_reference ON restaurant_payment_transactions(gateway_reference);

-- ============================================
-- Verification query
-- ============================================
SELECT 
  'Payment transactions table created:' as status,
  COUNT(*) as count
FROM sqlite_master 
WHERE type='table' 
  AND name='restaurant_payment_transactions';
