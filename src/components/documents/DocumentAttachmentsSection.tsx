import React, { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { documentsDomain } from '../../services/domains/lan/routedDomains';
import { Paperclip } from 'lucide-react';
import { type DocumentLinkType, type EnterpriseDocument } from '../../types/documents';
import { useToast } from '../ui/Toast';
import { DOCUMENT_LINK_TYPE_LABEL } from '../../pages/documents/documents/documentsShared_part01';

const UploadAttachmentModal = lazy(() => import('./UploadAttachmentModal'));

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
      if (!canLink) {
        setLinkableDocs([]);
        return;
      }
      const all = service.getDocuments({}).documents.filter(
        (d) => d.linkedType !== linkType || d.linkedId !== linkedId
      );
      setLinkableDocs(all);
    } catch {
      setLinkedDocs([]);
      setLinkableDocs([]);
    }
  }, [service, linkType, linkedId, canLink]);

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
      {uploadOpen && (
        <Suspense fallback={null}>
          <UploadAttachmentModal
            open
            onClose={() => setUploadOpen(false)}
            linkType={linkType}
            linkedId={linkedId}
            onDone={reload}
          />
        </Suspense>
      )}
    </div>
  );
};
