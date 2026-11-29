import type { Migration } from './support';
import { tableExists } from './support';

/** Add the `origin` marker to custom_pages for platform-distributed pages. */
export const MIGRATION_PART_188: Migration = {
  id: '287_custom_page_origin',
  description: 'Mark custom pages created locally versus distributed by the platform',
  up: (db) => {
    if (!tableExists(db, 'custom_pages')) return;
    const cols = db.exec("SELECT name FROM pragma_table_info('custom_pages')")[0]?.values || [];
    if (cols.some((row) => String(row[0]) === 'origin')) return;
    db.exec(`ALTER TABLE custom_pages ADD COLUMN origin TEXT NOT NULL DEFAULT 'local'`);
  },
};
