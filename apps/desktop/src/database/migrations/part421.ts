import { addColumn, tableExists } from './support';
import type { Migration } from './support';

/** Migration 421: link restaurant delivery drivers to stable user accounts. */
export const MIGRATION_421_RESTAURANT_DRIVER_USER_LINK: Migration = {
  id: '421_restaurant_driver_user_link',
  description: 'Add a stable user_id link to restaurant drivers and backfill exact name matches',
  up: (db) => {
    if (!tableExists(db, 'restaurant_drivers')) return;
    addColumn(db, 'restaurant_drivers', 'user_id', 'TEXT');
    db.exec(`
      UPDATE restaurant_drivers
      SET user_id = (
        SELECT u.id FROM users u
        WHERE u.full_name = restaurant_drivers.name
          AND u.is_active = 1
          AND (SELECT COUNT(*) FROM users duplicate
               WHERE duplicate.full_name = restaurant_drivers.name
                 AND duplicate.is_active = 1) = 1
        LIMIT 1
      )
      WHERE user_id IS NULL
        AND NOT EXISTS (
          SELECT 1 FROM restaurant_drivers other
          WHERE other.name = restaurant_drivers.name
            AND other.id < restaurant_drivers.id
        );
    `);
    db.exec(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_rest_drivers_user
        ON restaurant_drivers(user_id) WHERE user_id IS NOT NULL;
    `);
  },
};
