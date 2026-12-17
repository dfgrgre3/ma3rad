import type { Migration } from './support';

/**
 * 489: Electronic signatures for regulated manufacturing decisions.
 * Each signed decision stores who signed, when, the meaning of the signature,
 * the entity it applies to, the method (PASSWORD verified against the user's
 * hash, or a legacy CONFIRM) and a hash of the signed content.
 */
export const MIGRATION_489_ESIGNATURES: Migration = {
  id: '489_esignatures',
  description: 'Add electronic signature records for batch release and deviation decisions.',
  up: (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS manufacturing_esignatures (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        user_name TEXT,
        meaning TEXT NOT NULL,
        entity_type TEXT NOT NULL,
        entity_id TEXT NOT NULL,
        method TEXT NOT NULL CHECK(method IN ('PASSWORD','PIN','CONFIRM')),
        content_hash TEXT,
        signed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_manufacturing_esignatures_entity ON manufacturing_esignatures(entity_type, entity_id, signed_at DESC);
      CREATE INDEX IF NOT EXISTS idx_manufacturing_esignatures_user ON manufacturing_esignatures(user_id, signed_at DESC);
    `);
  },
};
