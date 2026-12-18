import type { Migration } from './support';

/**
 * 516: Allow manufacturing / factory operational replicas in the central sync
 * projections. Both `sync_remote_records` and `sync_remote_entities` carry a
 * SQL CHECK(entity_type IN (...)) allowlist, so the tables must be rebuilt to
 * admit the new types (the same pattern used by migration 429 for HR types).
 */
const BUSINESS_RECORD_TYPES = [
  'sales_invoice',
  'sales_return',
  'purchase_invoice',
  'purchase_return',
  'customer_payment',
  'supplier_payment',
  'stock_transfer',
  'expense',
  'sales_order',
  'sales_quotation',
  'held_order',
  'purchase_order',
  'inventory_transaction',
  'stock_adjustment',
  'hr_employee',
  'hr_attendance',
  'hr_attendance_period',
  'hr_payroll_run',
];

const MANUFACTURING_TYPES = [
  'production_order',
  'manufacturing_batch_record',
  'manufacturing_quality_check',
  'manufacturing_genealogy',
  'hse_incident',
];

export const MIGRATION_516_MANUFACTURING_SYNC_PROJECTIONS: Migration = {
  id: '516_manufacturing_sync_projections',
  description: 'Allow manufacturing operational replicas in central sync projections.',
  up: (db) => {
    const allowedTypes = [...BUSINESS_RECORD_TYPES, ...MANUFACTURING_TYPES]
      .map((entityType) => `'${entityType}'`).join(',');
    const tables = [
      {
        name: 'sync_remote_records',
        definition: `event_id TEXT PRIMARY KEY,
          tenant_id TEXT NOT NULL,
          source_branch_id TEXT NOT NULL,
          entity_type TEXT NOT NULL CHECK(entity_type IN (${allowedTypes})),
          entity_id TEXT NOT NULL,
          entity_version INTEGER NOT NULL,
          payload TEXT NOT NULL,
          received_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP`,
        columns: 'event_id, tenant_id, source_branch_id, entity_type, entity_id, entity_version, payload, received_at',
        index: 'idx_sync_remote_records_scope',
        indexColumns: 'tenant_id, entity_type, source_branch_id, received_at',
      },
      {
        name: 'sync_remote_entities',
        definition: `tenant_id TEXT NOT NULL,
          source_branch_id TEXT NOT NULL,
          entity_type TEXT NOT NULL CHECK(entity_type IN (${allowedTypes})),
          entity_id TEXT NOT NULL,
          entity_version INTEGER NOT NULL,
          latest_event_id TEXT NOT NULL,
          payload TEXT NOT NULL,
          updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (tenant_id, source_branch_id, entity_type, entity_id)`,
        columns: 'tenant_id, source_branch_id, entity_type, entity_id, entity_version, latest_event_id, payload, updated_at',
        index: 'idx_sync_remote_entities_type',
        indexColumns: 'tenant_id, entity_type, source_branch_id, updated_at',
      },
    ];

    for (const table of tables) {
      const currentSql = db.exec(
        `SELECT sql FROM sqlite_master WHERE type='table' AND name='${table.name}'`,
      )[0]?.values?.[0]?.[0] as string | undefined;
      if (!currentSql || MANUFACTURING_TYPES.every((entityType) => currentSql.includes(`'${entityType}'`))) {
        continue;
      }
      const temporaryName = `${table.name}__mfg_sync`;
      db.exec(`
        CREATE TABLE ${temporaryName} (${table.definition});
        INSERT INTO ${temporaryName} (${table.columns})
        SELECT ${table.columns} FROM ${table.name};
        DROP TABLE ${table.name};
        ALTER TABLE ${temporaryName} RENAME TO ${table.name};
        CREATE INDEX ${table.index} ON ${table.name}(${table.indexColumns});
      `);
    }
    // Seed disabled policies so the outbox/inbox gate has a row to update when
    // an administrator enables replication for a given factory entity.
    for (const entityType of MANUFACTURING_TYPES) {
      db.run(`INSERT OR IGNORE INTO sync_entity_policies
        (entity_type, enabled, outbound_enabled, inbound_enabled, data_scope, managed_by_head_office)
        VALUES (?, 0, 0, 0, 'BRANCH', 0)`, [entityType]);
    }
  },
};
