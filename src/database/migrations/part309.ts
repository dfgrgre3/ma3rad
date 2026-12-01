import type { Migration } from './support';

/**
 * Migration 309: universal document comments (document detail page spec).
 * Any business document (sales order, purchase order, production order, ...)
 * can carry a threaded comment log keyed by document_type + document_id.
 * Rows are append-mostly: edits update body/edited_at, deletes are soft via
 * deleted_at so the audit trail inside the document stays intact.
 */
export const MIGRATION_309_DOCUMENT_COMMENTS: Migration = {
  id: '309_document_comments',
  description: 'Create document_comments table for per-document comment threads',
  up: (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS document_comments (
        id TEXT PRIMARY KEY,
        document_type TEXT NOT NULL,
        document_id TEXT NOT NULL,
        user_id TEXT,
        user_name TEXT,
        body TEXT NOT NULL,
        edited_at TEXT,
        deleted_at TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_doc_comments_doc
        ON document_comments(document_type, document_id, created_at);
      CREATE INDEX IF NOT EXISTS idx_doc_comments_user
        ON document_comments(user_id);
    `);
  },
};
