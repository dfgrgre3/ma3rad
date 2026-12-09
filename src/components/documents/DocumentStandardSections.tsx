import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { documentCommentsDomain, documentsDomain } from '../../services/domains/lan/routedDomains';
import { Paperclip, ShieldCheck } from 'lucide-react';
import { AuthService } from '../../services/domains/auth/AuthService';
import { PermissionService } from '../../services/domains/auth/PermissionService';
import { DocumentCommentsService, type DocumentComment } from '../../services/domains/documents/DocumentCommentsService';
import { DocumentService } from '../../services/domains/documents/DocumentService';
import { ApprovalService, type ApprovalRequest } from '../../services/domains/approvals/ApprovalService';
import type { DocumentLinkType, EnterpriseDocument } from '../../types/documents';
import { useToast } from '../ui/Toast';
import { DOCUMENT_LINK_TYPE_LABEL } from '../../pages/documents/documents/documentsShared_part01';
import { UploadAttachmentModal } from './UploadAttachmentModal';

const APPROVAL_STATUS_LABEL: Record<string, string> = {
  PENDING: 'بانتظار القرار',
  APPROVED: 'معتمد',
  REJECTED: 'مرفوض',
  CANCELLED: 'ملغى',
  EXPIRED: 'منتهي',
};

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

/** Shared attachments tab: link/unlink existing enterprise documents. */
export const DocumentAttachmentsSection: React.FC<{
  linkType: DocumentLinkType;
  linkedId: string;
  canLink?: boolean;
}> = ({ linkType, linkedId, canLink = true }) => {
  const toast = useToast();
  const service = useMemo(() => documentsDomain.create(), []);
  const [linkedDocs, setLinkedDocs] = useState<EnterpriseDocument[]>([]);
  const [linkableDocs, setLinkableDocs] = useState<EnterpriseDocument[]>([]);
  const [linkPick, setLinkPick] = useState('');
  const [uploadOpen, setUploadOpen] = useState(false);

  const reload = useCallback(() => {
    try {
      setLinkedDocs(service.getDocumentsForLink(linkType, linkedId));
      const all = service.getDocuments({}).documents.filter(
        (d) => d.linkedType !== linkType || d.linkedId !== linkedId
      );
      setLinkableDocs(all.slice(0, 100));
    } catch {
      setLinkedDocs([]);
      setLinkableDocs([]);
    }
  }, [service, linkType, linkedId]);

  useEffect(() => { reload(); }, [reload]);

  const linkDocument = async () => {
    if (!linkPick) return;
    try {
      await service.linkDocument(linkPick, linkType, linkedId);
      setLinkPick('');
      reload();
      toast.success('تم ربط المستند.');
    } catch (err: any) {
      toast.error(err?.message || 'تعذر ربط المستند.');
    }
  };

  const unlinkDocument = async (docId: string) => {
    try {
      await service.unlinkDocument(docId);
      reload();
      toast.success('تم إلغاء ربط المستند.');
    } catch (err: any) {
      toast.error(err?.message || 'تعذر إلغاء الربط.');
    }
  };

  return (
    <div className="space-y-3">
      {canLink && (
        <div className="flex items-center gap-2">
          <select
            value={linkPick}
            onChange={(e) => setLinkPick(e.target.value)}
            className="flex-1 px-3 py-2 bg-surface-muted rounded-xl border border-line text-xs"
          >
            <option value="">— اختر مستنداً موجوداً لربطه —</option>
            {linkableDocs.map((d) => (
              <option key={d.id} value={d.id}>{d.documentNumber} — {d.title}</option>
            ))}
          </select>
          <button
            onClick={linkDocument}
            disabled={!linkPick}
            className="px-4 py-2 bg-primary hover:bg-primary text-white rounded-xl text-xs font-bold disabled:opacity-50"
          >
            ربط
          </button>
        </div>
      )}
      {canLink && (
        <button
          onClick={() => setUploadOpen(true)}
          className="flex items-center gap-1.5 px-3 py-1.5 bg-surface-muted border border-line rounded-xl text-[11px] font-bold text-ink-secondary hover:bg-surface-sunken transition"
        >
          <Paperclip className="w-3.5 h-3.5" /> رفع مرفق جديد
        </button>
      )}
      {linkedDocs.length === 0 ? (
        <div className="py-10 text-center text-muted text-xs">
          لا توجد مرفقات مرتبطة — ارفع ملفاً جديداً بالزر أعلاه أو اربط مستنداً موجوداً.
        </div>
      ) : (
        <div className="space-y-2">
          {linkedDocs.map((d) => (
            <div key={d.id} className="flex items-center justify-between gap-3 bg-surface border border-line rounded-xl px-4 py-3">
              <div className="min-w-0">
                <div className="text-xs font-black text-ink truncate">{d.documentNumber} — {d.title}</div>
                <div className="text-[10px] text-muted mt-0.5">
                  {DOCUMENT_LINK_TYPE_LABEL[d.linkedType || ''] || d.category} • إصدار {d.currentVersion} • {d.status}
                  {d.expiresAt ? ` • ينتهي ${d.expiresAt}` : ''}
                </div>
              </div>
              {canLink && (
                <button
                  onClick={() => unlinkDocument(d.id)}
                  className="px-3 py-1.5 rounded-lg bg-danger-soft text-danger border border-danger-border text-[11px] font-bold shrink-0"
                >
                  إلغاء الربط
                </button>
              )}
            </div>
          ))}
        </div>
      )}
      <UploadAttachmentModal
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        linkType={linkType}
        linkedId={linkedId}
        onDone={reload}
      />
    </div>
  );
};

/** Shared approvals tab: approval requests referencing this record. */
export const DocumentApprovalsSection: React.FC<{ referenceId: string }> = ({ referenceId }) => {
  const [approvals, setApprovals] = useState<ApprovalRequest[] | null>(null);

  useEffect(() => {
    try {
      setApprovals(new ApprovalService().getRequestsForRecord(referenceId));
    } catch {
      setApprovals(null);
    }
  }, [referenceId]);

  if (approvals === null) {
    return <div className="py-10 text-center text-muted text-xs">لا تملك صلاحية عرض طلبات الاعتماد.</div>;
  }
  if (approvals.length === 0) {
    return <div className="py-10 text-center text-muted text-xs">لا توجد طلبات اعتماد مرتبطة بهذا المستند.</div>;
  }
  return (
    <div className="space-y-2">
      {approvals.map((a) => (
        <div key={a.id} className="bg-surface border border-line rounded-xl px-4 py-3">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-xs font-black text-ink">{a.requestNumber} — {a.title}</div>
              <div className="text-[10px] text-muted mt-0.5">
                {a.requestedByName || '—'} • {a.createdAt}
                {a.requestedValue != null && ` • قيمة ${a.requestedValue}`}
              </div>
            </div>
            <span className="text-[11px] font-bold text-primary shrink-0">{APPROVAL_STATUS_LABEL[a.status] || a.status}</span>
          </div>
          {a.decisionNotes && <div className="text-[10px] text-muted mt-1">ملاحظة القرار: {a.decisionNotes}</div>}
        </div>
      ))}
    </div>
  );
};

export const documentTabIcons = { Paperclip, ShieldCheck };
