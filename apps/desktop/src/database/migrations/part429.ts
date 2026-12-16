import type { Migration } from './support';

const CENTRAL_HR_TYPES = ['hr_employee', 'hr_attendance', 'hr_attendance_period', 'hr_payroll_run'];
const BUSINESS_RECORD_TYPES = [
  'sales_invoice',
  'sales_return',
  'purchase_invoice',
  'purchase_return',
  'customer_payment',
  'supplier_payment',
  'stock_transfer',
  'expense',
];

export const MIGRATION_429_CENTRAL_HR_SYNC_PROJECTIONS: Migration = {
  id: '429_central_hr_sync_projections',
  description: 'Allow centrally authorized HR sync snapshots in remote record projections.',
  up: (db) => {
    const supportedTypes = [...BUSINESS_RECORD_TYPES, ...CENTRAL_HR_TYPES];
    const allowedTypes = supportedTypes.map((entityType) => `'${entityType}'`).join(',');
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
        `SELECT sql FROM sqlite_master WHERE type='table' AND name='${table.name}'`
      )[0]?.values?.[0]?.[0] as string | undefined;
      if (!currentSql || CENTRAL_HR_TYPES.every((entityType) => currentSql.includes(`'${entityType}'`))) {
        continue;
      }

      const temporaryName = `${table.name}__hr_sync`;
      db.exec(`
        CREATE TABLE ${temporaryName} (${table.definition});
        INSERT INTO ${temporaryName} (${table.columns})
        SELECT ${table.columns} FROM ${table.name};
        DROP TABLE ${table.name};
        ALTER TABLE ${temporaryName} RENAME TO ${table.name};
        CREATE INDEX ${table.index} ON ${table.name}(${table.indexColumns});
      `);
    }
  },
};
