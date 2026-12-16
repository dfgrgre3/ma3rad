import { v4 as uuidv4 } from 'uuid';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { PermissionService } from '../auth/PermissionService';

export interface DocumentComment {
  id: string;
  documentType: string;
  documentId: string;
  userId: string | null;
  userName: string | null;
  body: string;
  editedAt: string | null;
  createdAt: string;
}

interface CommentRow {
  id: string;
  document_type: string;
  document_id: string;
  user_id: string | null;
  user_name: string | null;
  body: string;
  edited_at: string | null;
  created_at: string;
}

const mapComment = (row: CommentRow): DocumentComment => ({
  id: row.id,
  documentType: row.document_type,
  documentId: row.document_id,
  userId: row.user_id,
  userName: row.user_name,
  body: row.body,
  editedAt: row.edited_at,
  createdAt: row.created_at,
});

/**
 * Universal per-document comment thread (document detail page spec).
 * Comments are scoped by (document_type, document_id); viewing requires the
 * caller to already reach the document page — service-level we still require
 * a generic documents.view grant so comments can't be enumerated anonymously.
 */
export class DocumentCommentsService {
  private readonly db = DatabaseManager.getInstance();

  public list(documentType: string, documentId: string): DocumentComment[] {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'documents.view');
    return this.db
      .query<CommentRow>(
        `SELECT * FROM document_comments
         WHERE document_type = ? AND document_id = ? AND deleted_at IS NULL
         ORDER BY created_at ASC`,
        [documentType, documentId]
      )
      .map(mapComment);
  }

  public add(documentType: string, documentId: string, body: string): DocumentComment {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'documents.view');
    const text = body.trim();
    if (!text) throw new Error('نص التعليق مطلوب.');
    if (text.length > 4000) throw new Error('التعليق طويل جداً (الحد 4000 حرف).');

    const id = `dcm_${uuidv4().substring(0, 12)}`;
    this.db.executeTransaction((tx) => {
      tx.run(
        `INSERT INTO document_comments (id, document_type, document_id, user_id, user_name, body)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [id, documentType, documentId, actor.id, actor.fullName || actor.username || null, text]
      );
      tx.run(
        `INSERT INTO audit_logs (id, user_id, user_name, action, module, record_id, new_values)
         VALUES (?, ?, ?, 'DOCUMENT_COMMENT_ADD', 'documents', ?, ?)`,
        [
          `aud_${uuidv4().substring(0, 12)}`,
          actor.id,
          actor.fullName || actor.username || null,
          `${documentType}:${documentId}`,
          JSON.stringify({ commentId: id, body: text.substring(0, 500) }),
        ]
      );
    });
    const row = this.db.query<CommentRow>(`SELECT * FROM document_comments WHERE id = ?`, [id])[0];
    return mapComment(row);
  }

  /** Only the author or a user with documents.manage may edit a comment. */
  public edit(commentId: string, body: string): DocumentComment {
    const actor = AuthService.requireAuth();
    const text = body.trim();
    if (!text) throw new Error('نص التعليق مطلوب.');
    const existing = this.db.query<CommentRow>(
      `SELECT * FROM document_comments WHERE id = ? AND deleted_at IS NULL`, [commentId]
    )[0];
    if (!existing) throw new Error('التعليق غير موجود.');
    const canManage = PermissionService.can(actor, 'documents.manage') || PermissionService.can(actor, 'documents.types.manage');
    if (existing.user_id !== actor.id && !canManage) {
      throw new Error('يمكنك تعديل تعليقاتك فقط.');
    }
    this.db.run(
      `UPDATE document_comments SET body = ?, edited_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [text, commentId]
    );
    this.db.run(
      `INSERT INTO audit_logs (id, user_id, user_name, action, module, record_id, new_values)
       VALUES (?, ?, ?, 'DOCUMENT_COMMENT_EDIT', 'documents', ?, ?)`,
      [
        `aud_${uuidv4().substring(0, 12)}`,
        actor.id,
        actor.fullName || actor.username || null,
        `${existing.document_type}:${existing.document_id}`,
        JSON.stringify({ commentId, body: text.substring(0, 500) }),
      ]
    );
    const row = this.db.query<CommentRow>(`SELECT * FROM document_comments WHERE id = ?`, [commentId])[0];
    return mapComment(row);
  }

  /** Soft delete — keeps the audit trail; only author or documents.manage. */
  public remove(commentId: string): void {
    const actor = AuthService.requireAuth();
    const existing = this.db.query<CommentRow>(
      `SELECT * FROM document_comments WHERE id = ? AND deleted_at IS NULL`, [commentId]
    )[0];
    if (!existing) throw new Error('التعليق غير موجود.');
    const canManage = PermissionService.can(actor, 'documents.manage') || PermissionService.can(actor, 'documents.types.manage');
    if (existing.user_id !== actor.id && !canManage) {
      throw new Error('يمكنك حذف تعليقاتك فقط.');
    }
    this.db.executeTransaction((tx) => {
      tx.run(`UPDATE document_comments SET deleted_at = CURRENT_TIMESTAMP WHERE id = ?`, [commentId]);
      tx.run(
        `INSERT INTO audit_logs (id, user_id, user_name, action, module, record_id, new_values)
         VALUES (?, ?, ?, 'DOCUMENT_COMMENT_DELETE', 'documents', ?, ?)`,
        [
          `aud_${uuidv4().substring(0, 12)}`,
          actor.id,
          actor.fullName || actor.username || null,
          `${existing.document_type}:${existing.document_id}`,
          JSON.stringify({ commentId }),
        ]
      );
    });
  }
}
