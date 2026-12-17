import { addColumn, tableExists } from './support';
import type { Migration } from './support';

/**
 * Migration 512: asset-level scope for user permission overrides.
 *
 * A grant/deny row can now be limited to one machine/asset in addition to the
 * existing company/site/project dimensions. Empty asset_id keeps the previous
 * behaviour (unrestricted by asset).
 */
export const MIGRATION_512_USER_PERMISSION_ASSET_SCOPE: Migration = {
  id: '512_user_permission_asset_scope',
  description: 'Add user_permissions.asset_id for asset-level grants and denies',
  up: (db) => {
    if (!tableExists(db, 'user_permissions')) return;
    addColumn(db, 'user_permissions', 'asset_id', "TEXT NOT NULL DEFAULT ''");
    db.exec('CREATE INDEX IF NOT EXISTS idx_user_permissions_asset ON user_permissions(user_id, permission_code, asset_id);');
  },
};
