import React, { useEffect, useState } from 'react';
import { ApprovalService, type ApprovalRequest } from '../../services/domains/approvals/ApprovalService';

const APPROVAL_STATUS_LABEL: Record<string, string> = {
  PENDING: 'بانتظار القرار',
  APPROVED: 'معتمد',
  REJECTED: 'مرفوض',
  CANCELLED: 'ملغى',
  EXPIRED: 'منتهي',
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
