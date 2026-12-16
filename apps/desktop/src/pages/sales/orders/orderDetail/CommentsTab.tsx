import React from 'react';
import { PermissionService } from '../../../../services/domains/auth/PermissionService';
import type { OrderDetailContext } from '../useOrderDetail';

interface Props {
  ctx: OrderDetailContext;
}

export const CommentsTab: React.FC<Props> = ({ ctx }) => {
  const { commentDraft, comments, editingBody, editingCommentId, ord, removeComment, saveCommentEdit, setCommentDraft, setEditingBody, setEditingCommentId, submitComment, user } = ctx;
  return (
    <>
{(
    <div className="space-y-3">
      <div className="flex gap-2">
        <textarea
          value={commentDraft}
          onChange={(e) => setCommentDraft(e.target.value)}
          rows={2}
          placeholder={ord.commentPlaceholder}
          className="flex-1 px-3 py-2 bg-surface-muted rounded-xl border border-line text-xs"
        />
        <button
          onClick={submitComment}
          disabled={!commentDraft.trim()}
          className="px-4 py-2 bg-primary hover:bg-primary text-white rounded-xl text-xs font-bold self-end disabled:opacity-50"
        >
          {ord.commentAddButton}
        </button>
      </div>
      {comments.length === 0 ? (
        <div className="py-8 text-center text-muted text-xs">{ord.commentsEmpty}</div>
      ) : (
        <div className="space-y-2">
          {comments.map((c) => {
            const isOwn = c.userId === user?.id;
            const canEdit = isOwn || PermissionService.can(user, 'documents.manage');
            return (
              <div key={c.id} className="bg-surface border border-line rounded-xl px-4 py-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-[11px] font-black text-ink">{c.userName || ord.commentUserFallback}</div>
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] text-muted font-mono">{c.createdAt}{c.editedAt ? ` ${ord.commentEditedSuffix}` : ''}</span>
                    {canEdit && editingCommentId !== c.id && (
                      <>
                        <button onClick={() => { setEditingCommentId(c.id); setEditingBody(c.body); }} className="text-[10px] text-primary font-bold">{ord.commentEditButton}</button>
                        <button onClick={() => removeComment(c.id)} className="text-[10px] text-danger font-bold">{ord.commentDeleteButton}</button>
                      </>
                    )}
                  </div>
                </div>
                {editingCommentId === c.id ? (
                  <div className="mt-2 flex gap-2">
                    <textarea value={editingBody} onChange={(e) => setEditingBody(e.target.value)} rows={2} className="flex-1 px-3 py-2 bg-surface-muted rounded-xl border border-line text-xs" />
                    <button onClick={() => saveCommentEdit(c.id)} className="px-3 py-1.5 bg-primary text-white rounded-lg text-[11px] font-bold self-end">{ord.commentSaveButton}</button>
                    <button onClick={() => setEditingCommentId(null)} className="px-3 py-1.5 bg-surface-sunken text-ink rounded-lg text-[11px] font-bold self-end">{ord.commentCancelButton}</button>
                  </div>
                ) : (
                  <div className="text-xs text-ink mt-1 whitespace-pre-wrap">{c.body}</div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  )}
    </>
  );
};
