-- Sync server schema placeholder for Vercel deployment
CREATE TABLE IF NOT EXISTS sync_events (
  id TEXT PRIMARY KEY,
  scope TEXT NOT NULL,
  cursor INTEGER NOT NULL,
  payload TEXT NOT NULL,
  created_at TEXT NOT NULL
);
