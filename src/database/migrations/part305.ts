import type { Migration } from './support';
import { addColumn } from './support';

/**
 * Migration 305: notification centre — snooze support and task assignment.
 * Page 84 requires "تأجيل التذكير" and "إسناد مهمة" on every alert.
 */
export const MIGRATION_305_NOTIFICATION_ACTIONS: Migration = {
  id: '305_notification_actions',
  description: 'Add snoozed_until and assigned_to columns to notifications',
  up: (db) => {
    addColumn(db, 'notifications', 'snoozed_until', 'TEXT');
    addColumn(db, 'notifications', 'assigned_to', 'TEXT');
    addColumn(db, 'notifications', 'assigned_to_name', 'TEXT');
    addColumn(db, 'notifications', 'resolved_at', 'TEXT');
    db.exec(`CREATE INDEX IF NOT EXISTS idx_notifications_snooze ON notifications(snoozed_until)`);
  },
};
