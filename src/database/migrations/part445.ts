import type { Migration } from './support';

export const MIGRATION_445_RESTAURANT_CHAINHQ_CONTROL: Migration = {
  id: '445_restaurant_chainhq_control',
  description: 'Chain HQ staged publishing waves, policy versions/rollback, local-edit permissions and change approvals',
  up: (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS restaurant_chain_policy_versions (
        id TEXT PRIMARY KEY, entity_type TEXT NOT NULL, snapshot_json TEXT NOT NULL,
        note TEXT, created_by TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE IF NOT EXISTS restaurant_chain_local_permissions (
        branch_id TEXT NOT NULL, entity_type TEXT NOT NULL,
        can_edit_locally INTEGER NOT NULL DEFAULT 0 CHECK(can_edit_locally IN (0,1)),
        requires_approval INTEGER NOT NULL DEFAULT 1 CHECK(requires_approval IN (0,1)),
        updated_by TEXT, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (branch_id, entity_type)
      );
      CREATE TABLE IF NOT EXISTS restaurant_chain_change_requests (
        id TEXT PRIMARY KEY, branch_id TEXT NOT NULL, entity_type TEXT NOT NULL, entity_ref TEXT,
        title TEXT NOT NULL, detail TEXT, payload_json TEXT NOT NULL DEFAULT '{}',
        status TEXT NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','APPROVED','REJECTED')),
        requested_by TEXT, requested_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        decided_by TEXT, decided_at TEXT, decision_note TEXT
      );
      CREATE TABLE IF NOT EXISTS restaurant_chain_publish_waves (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, branch_ids_json TEXT NOT NULL DEFAULT '[]',
        entity_types_json TEXT NOT NULL DEFAULT '[]',
        status TEXT NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','PUBLISHED','COMPLETED','FAILED')),
        publish_result_json TEXT, created_by TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        published_at TEXT
      );
      CREATE TABLE IF NOT EXISTS restaurant_chain_wave_receipts (
        wave_id TEXT NOT NULL, branch_id TEXT NOT NULL, received_at TEXT,
        verified_by TEXT, note TEXT, PRIMARY KEY (wave_id, branch_id)
      );
      CREATE INDEX IF NOT EXISTS idx_rchain_perm_branch ON restaurant_chain_local_permissions(branch_id);
      CREATE INDEX IF NOT EXISTS idx_rchain_req_status ON restaurant_chain_change_requests(status, branch_id);
      CREATE INDEX IF NOT EXISTS idx_rchain_wave_status ON restaurant_chain_publish_waves(status, created_at);
    `);
  },
};
