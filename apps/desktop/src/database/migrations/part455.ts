import type { Migration } from './support';
import { addColumn, tableExists } from './support';

/** 455: feedback/complaint completion — priority & severity, SLA due dates, escalation, root cause, source channel. */
export const MIGRATION_455_RESTAURANT_FEEDBACK_COMPLETION: Migration = {
  id: '455_restaurant_feedback_completion',
  description: 'Add priority/severity, SLA due, escalation, root cause and source channel to restaurant feedback',
  up: (db) => {
    if (!tableExists(db, 'restaurant_feedback')) return;
    addColumn(db, 'restaurant_feedback', 'priority', "TEXT NOT NULL DEFAULT 'MEDIUM'");
    addColumn(db, 'restaurant_feedback', 'severity', "TEXT NOT NULL DEFAULT 'MEDIUM'");
    addColumn(db, 'restaurant_feedback', 'sla_due_at', 'TEXT');
    addColumn(db, 'restaurant_feedback', 'escalated_at', 'TEXT');
    addColumn(db, 'restaurant_feedback', 'root_cause', 'TEXT');
    addColumn(db, 'restaurant_feedback', 'source_channel', "TEXT NOT NULL DEFAULT 'POS'");
    db.exec(`CREATE INDEX IF NOT EXISTS idx_rest_feedback_sla ON restaurant_feedback(is_complaint, status, sla_due_at);`);
  },
};
