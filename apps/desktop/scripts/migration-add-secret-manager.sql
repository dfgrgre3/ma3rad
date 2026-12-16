-- Migration: Add Secret Manager Tables
-- Run: sqlite3 your_database.db < scripts/migration-add-secret-manager.sql
-- Or from Node: require('sqlite3').verbose().Database('your_database.db').exec(sql)

-- ============================================
-- integration_secrets table
-- ============================================
CREATE TABLE IF NOT EXISTS integration_secrets (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  value TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_by TEXT NOT NULL
);

-- ============================================
-- integration_secrets_archive table
-- ============================================
CREATE TABLE IF NOT EXISTS integration_secrets_archive (
  id TEXT PRIMARY KEY,
  secret_id TEXT NOT NULL,
  secret_type TEXT NOT NULL,
  value TEXT NOT NULL,
  rotated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  rotated_by TEXT NOT NULL,
  FOREIGN KEY (secret_id) REFERENCES integration_secrets(id) ON DELETE CASCADE
);

-- ============================================
-- secret_audit_log table
-- ============================================
CREATE TABLE IF NOT EXISTS secret_audit_log (
  id TEXT PRIMARY KEY,
  secret_id TEXT NOT NULL,
  secret_type TEXT NOT NULL,
  action TEXT NOT NULL,
  user_id TEXT NOT NULL,
  user_name TEXT NOT NULL,
  timestamp TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ip_address TEXT,
  details TEXT,
  FOREIGN KEY (secret_id) REFERENCES integration_secrets(id) ON DELETE CASCADE
);

-- ============================================
-- Indexes
-- ============================================
CREATE INDEX IF NOT EXISTS idx_integration_secrets_type ON integration_secrets(type);
CREATE INDEX IF NOT EXISTS idx_integration_secrets_updated ON integration_secrets(updated_at);
CREATE INDEX IF NOT EXISTS idx_secrets_archive_secret ON integration_secrets_archive(secret_id);
CREATE INDEX IF NOT EXISTS idx_secrets_archive_rotated ON integration_secrets_archive(rotated_at);
CREATE INDEX IF NOT EXISTS idx_secret_audit_secret ON secret_audit_log(secret_id);
CREATE INDEX IF NOT EXISTS idx_secret_audit_user ON secret_audit_log(user_id);
CREATE INDEX IF NOT EXISTS idx_secret_audit_timestamp ON secret_audit_log(timestamp);
CREATE INDEX IF NOT EXISTS idx_secret_audit_action ON secret_audit_log(action);

-- ============================================
-- Verification query
-- ============================================
SELECT 
  'Secret manager tables created:' as status,
  COUNT(*) as count
FROM sqlite_master 
WHERE type='table' 
  AND name IN (
    'integration_secrets',
    'integration_secrets_archive',
    'secret_audit_log'
  );
