import type { Migration } from './support';
import { addColumn } from './support';

/**
 * Migration 307: user directory fields (page 87).
 * email for contact, must_change_password so admins can force a credential
 * reset at next login (cleared automatically on password change).
 */
export const MIGRATION_307_USER_DIRECTORY: Migration = {
  id: '307_user_directory',
  description: 'Add email and must_change_password columns to users',
  up: (db) => {
    addColumn(db, 'users', 'email', 'TEXT');
    addColumn(db, 'users', 'must_change_password', 'INTEGER NOT NULL DEFAULT 0');
  },
};
