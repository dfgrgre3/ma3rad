import React from 'react';
import { DOCUMENT_LINK_TYPE_LABEL } from '../../../documents/documents/documentsShared_part01';
import { salesTpl } from '../../../../config/salesActivityCopy';
import type { OrderDetailContext } from '../useOrderDetail';

interface Props {
  ctx: OrderDetailContext;
}

export const AttachmentsTab: React.FC<Props> = ({ ctx }) => {
  const { canLinkDocs, linkDocument, linkPick, linkableDocs, linkedDocs, navigate, ord, setLinkPick, unlinkDocument } = ctx;
  return (
    <>
{(
    <div className="space-y-3">
      {canLinkDocs && (
        <div className="flex items-center gap-2">
          <select
            value={linkPick}
            onChange={(e) => setLinkPick(e.target.value)}
            className="flex-1 px-3 py-2 bg-surface-muted rounded-xl border border-line text-xs"
          >
            <option value="">{ord.linkDocPlaceholder}</option>
            {linkableDocs.map((d) => (
              <option key={d.id} value={d.id}>{d.documentNumber} — {d.title}</option>
            ))}
          </select>
          <button
            onClick={linkDocument}
            disabled={!linkPick}
            className="px-4 py-2 bg-primary hover:bg-primary text-white rounded-xl text-xs font-bold disabled:opacity-50"
          >
            {ord.linkDocButton}
          </button>
        </div>
      )}
      {linkedDocs.length === 0 ? (
        <div className="py-10 text-center text-muted text-xs">
          {salesTpl(ord.attachmentsEmptyTemplate, { kind: ord.pageTitleDocGeneric })}{' '}
          <button className="text-primary font-bold underline" onClick={() => navigate('/documents')}>المستندات</button>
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
              <button
                onClick={() => unlinkDocument(d.id)}
                className="px-3 py-1.5 rounded-lg bg-danger-soft text-danger border border-danger-border text-[11px] font-bold shrink-0"
              >
                {ord.unlinkDocButton}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  )}
    </>
  );
};
