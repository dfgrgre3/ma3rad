import type { Migration } from './support';
import { addColumn, tableExists } from './support';

/**
 * Complaint recovery for restaurant feedback: category, lifecycle status,
 * linked customer, one compensation per complaint and a follow-up rating.
 * addColumn is idempotent, so re-running is safe.
 */
export const MIGRATION_352_RESTAURANT_COMPLAINT_RECOVERY: Migration = {
  id: '352_restaurant_complaint_recovery',
  description: 'Restaurant complaint recovery (category, status, compensation, follow-up rating)',
  up: (db) => {
    if (!tableExists(db, 'restaurant_feedback')) return;
    addColumn(db, 'restaurant_feedback', 'category', 'TEXT');
    addColumn(db, 'restaurant_feedback', 'status', "TEXT NOT NULL DEFAULT 'OPEN'");
    addColumn(db, 'restaurant_feedback', 'customer_id', 'TEXT');
    addColumn(db, 'restaurant_feedback', 'compensation_type', 'TEXT');
    addColumn(db, 'restaurant_feedback', 'compensation_value', 'REAL');
    addColumn(db, 'restaurant_feedback', 'compensation_note', 'TEXT');
    addColumn(db, 'restaurant_feedback', 'resolved_at', 'TEXT');
    addColumn(db, 'restaurant_feedback', 'resolved_by', 'TEXT');
    addColumn(db, 'restaurant_feedback', 'follow_up_rating', 'INTEGER');
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_rest_feedback_complaint ON restaurant_feedback(is_complaint, status, created_at);
      CREATE INDEX IF NOT EXISTS idx_rest_feedback_customer ON restaurant_feedback(customer_id);
    `);
  },
};
