import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { documentCommentsDomain } from '../../services/domains/lan/routedDomains';
import { AuthService } from '../../services/domains/auth/AuthService';
import { PermissionService } from '../../services/domains/auth/PermissionService';
import type { DocumentComment } from '../../services/domains/documents/DocumentCommentsService';
import { useToast } from '../ui/Toast';

/** Shared comments thread for any document detail page. */
export const DocumentCommentsSection: React.FC<{ documentType: string; documentId: string }> = ({
  documentType, documentId,
}) => {
  const toast = useToast();
  const service = useMemo(() => documentCommentsDomain.create(), []);
  const user = AuthService.getCurrentUser();
  const [comments, setComments] = useState<DocumentComment[]>([]);
  const [draft, setDraft] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingBody, setEditingBody] = useState('');

  const reload = useCallback(() => {
    try { setComments(service.list(documentType, documentId)); } catch { setComments([]); }
  }, [service, documentType, documentId]);

  useEffect(() => { reload(); }, [reload]);

  const submit = async () => {
    if (!draft.trim()) return;
    try {
      await service.add(documentType, documentId, draft);
      setDraft('');
      reload();
      toast.success('تمت إضافة التعليق.');
    } catch (err: any) {
      toast.error(err?.message || 'تعذر إضافة التعليق.');
    }
  };

  const saveEdit = async (id: string) => {
    try {
      await service.edit(id, editingBody);
      setEditingId(null);
      reload();
    } catch (err: any) {
      toast.error(err?.message || 'تعذر تعديل التعليق.');
    }
  };

  const remove = async (id: string) => {
    if (!window.confirm('حذف هذا التعليق؟')) return;
    try {
      await service.remove(id);
      reload();
    } catch (err: any) {
      toast.error(err?.message || 'تعذر حذف التعليق.');
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        <textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          rows={2}
          placeholder="اكتب تعليقاً على هذا المستند..."
          className="flex-1 px-3 py-2 bg-surface-muted rounded-xl border border-line text-xs"
        />
        <button
          onClick={submit}
          disabled={!draft.trim()}
          className="px-4 py-2 bg-primary hover:bg-primary text-white rounded-xl text-xs font-bold self-end disabled:opacity-50"
        >
          إضافة
        </button>
      </div>
      {comments.length === 0 ? (
        <div className="py-8 text-center text-muted text-xs">لا توجد تعليقات بعد.</div>
      ) : (
        <div className="space-y-2">
          {comments.map((c) => {
            const isOwn = c.userId === user?.id;
            const canEdit = isOwn || PermissionService.can(user, 'documents.manage');
            return (
              <div key={c.id} className="bg-surface border border-line rounded-xl px-4 py-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-[11px] font-black text-ink">{c.userName || 'مستخدم'}</div>
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] text-muted font-mono">{c.createdAt}{c.editedAt ? ' (معدّل)' : ''}</span>
                    {canEdit && editingId !== c.id && (
                      <>
                        <button onClick={() => { setEditingId(c.id); setEditingBody(c.body); }} className="text-[10px] text-primary font-bold">تعديل</button>
                        <button onClick={() => remove(c.id)} className="text-[10px] text-danger font-bold">حذف</button>
                      </>
                    )}
                  </div>
                </div>
                {editingId === c.id ? (
                  <div className="mt-2 flex gap-2">
                    <textarea value={editingBody} onChange={(e) => setEditingBody(e.target.value)} rows={2} className="flex-1 px-3 py-2 bg-surface-muted rounded-xl border border-line text-xs" />
                    <button onClick={() => saveEdit(c.id)} className="px-3 py-1.5 bg-primary text-white rounded-lg text-[11px] font-bold self-end">حفظ</button>
                    <button onClick={() => setEditingId(null)} className="px-3 py-1.5 bg-surface-sunken text-ink rounded-lg text-[11px] font-bold self-end">إلغاء</button>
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
  );
};
