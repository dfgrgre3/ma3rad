import React, { useEffect, useMemo, useState } from 'react';
import type { RestaurantOrder } from '../../../../services/domains/restaurant/types';
import { MODE_LABELS, fmt } from '../posShared';
import { Modal } from '../../../../components/ui/Modal';
import { Button } from '../../../../components/ui/Button';

interface AuditEntry { id: string; userName: string; action: string; createdAt: string; details: string | null }

interface PosOrderDetailsModalProps {
  open: boolean;
  order: RestaurantOrder | null;
  paidAmount: number;
  getAudit: (orderId: string) => AuditEntry[];
  branches?: Array<{ id: string; name: string }>;
  onTransferBranch?: (branchId: string) => void;
  onClose: () => void;
}

const when = (iso: string) => new Date(iso.includes('T') || iso.includes('Z') ? iso : `${iso.replace(' ', 'T')}Z`)
  .toLocaleString('ar-EG', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' });

const parse = (raw: string | null): Record<string, any> => { try { return raw ? JSON.parse(raw) : {}; } catch { return {}; } };

/** Kitchen send batches = the order's creation plus every later «add items» change set. */
export function sendBatches(log: AuditEntry[]): Array<{ id: string; at: string; by: string; kind: 'FIRST' | 'ADDED'; items: string[] }> {
  return log
    .filter((l) => l.action.includes('إنشاء طلب') || l.action.includes('إضافة أصناف'))
    .map((l) => {
      const d = parse(l.details);
      return {
        id: l.id, at: l.createdAt, by: l.userName,
        kind: l.action.includes('إنشاء') ? 'FIRST' as const : 'ADDED' as const,
        items: (d.itemNames ?? d.items ?? []).filter((x: unknown) => typeof x === 'string'),
      };
    })
    .reverse();
}

export const PosOrderDetailsModal: React.FC<PosOrderDetailsModalProps> = ({ open, order, paidAmount, getAudit, branches = [], onTransferBranch, onClose }) => {
  const [log, setLog] = useState<AuditEntry[]>([]);
  const [targetBranchId, setTargetBranchId] = useState('');
  useEffect(() => { if (open && order) setLog(getAudit(order.id)); }, [open, order?.id, order?.updatedAt]);  // eslint-disable-line react-hooks/exhaustive-deps
  const batches = useMemo(() => sendBatches(log), [log]);
  if (!order) return null;
  return (
    <Modal open={open} onClose={onClose} title={`تفاصيل الطلب ${order.orderNumber}`} size="lg">
      <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs sm:grid-cols-3">
        <div><span className="text-[var(--cerami-muted)]">النوع: </span>{MODE_LABELS[order.serviceMode]}</div>
        <div><span className="text-[var(--cerami-muted)]">الطاولة: </span>{order.tableNumber ?? '—'}</div>
        <div><span className="text-[var(--cerami-muted)]">العميل: </span>{order.customerName || order.guestName || '—'}</div>
        <div><span className="text-[var(--cerami-muted)]">الضيوف: </span>{order.guestCount}</div>
        <div><span className="text-[var(--cerami-muted)]">النادل: </span>{order.waiterName || '—'}</div>
        <div><span className="text-[var(--cerami-muted)]">المصدر: </span>{order.channel === 'QR' ? 'QR' : 'كاشير'}</div>
        <div><span className="text-[var(--cerami-muted)]">الإنشاء: </span>{when(order.createdAt)}</div>
        <div><span className="text-[var(--cerami-muted)]">آخر تحديث: </span>{when(order.updatedAt)}</div>
        <div><span className="text-[var(--cerami-muted)]">الدفع: </span>{paidAmount > 0 ? `جزئي (${fmt(paidAmount)})` : 'غير مدفوع'}</div>
        <div><span className="text-[var(--cerami-muted)]">الإجمالي المتبقي: </span><b>{fmt(order.total)}</b></div>
      </div>

      <h4 className="mb-1 mt-4 text-sm font-black">دفعات الإرسال للمطبخ</h4>
      <p className="mb-2 text-[11px] text-[var(--cerami-muted)]">كل إرسال جديد يحمل الأصناف المضافة فقط؛ ما أُرسل قبلها لا يُعاد.</p>
      <div className="max-h-40 space-y-1 overflow-y-auto">
        {batches.length === 0 && <div className="text-xs text-[var(--cerami-muted)]">لا توجد دفعات مسجلة.</div>}
        {batches.map((b, i) => (
          <div key={b.id} className="rounded-lg border border-line p-1.5 text-xs">
            <div className="font-bold">دفعة {i + 1} {b.kind === 'FIRST' ? '(الطلب الأول)' : '(إضافة)'} — {when(b.at)} — {b.by}</div>
            {b.items.length > 0 && <div className="text-[11px] text-[var(--cerami-muted)]">{b.items.join('، ')}</div>}
          </div>
        ))}
      </div>

      <h4 className="mb-1 mt-4 text-sm font-black">سجل التعديلات</h4>
      <div className="max-h-48 overflow-y-auto rounded-xl border border-line">
        <table className="w-full text-[11px]">
          <thead className="bg-surface-sunken text-right text-[10px] text-[var(--cerami-muted)]"><tr><th className="p-1.5">الوقت</th><th>المستخدم</th><th>الإجراء</th></tr></thead>
          <tbody>
            {log.map((l) => <tr key={l.id} className="border-t border-line"><td className="p-1.5">{when(l.createdAt)}</td><td>{l.userName}</td><td>{l.action}</td></tr>)}
            {log.length === 0 && <tr><td colSpan={3} className="py-3 text-center text-[var(--cerami-muted)]">لا يوجد سجل</td></tr>}
          </tbody>
        </table>
      </div>
      {onTransferBranch && order.status === 'OPEN' && branches.length > 1 && (
        <div className="mt-4 rounded-xl border border-line p-3">
          <div className="mb-1 text-sm font-black">نقل الطلب إلى فرع آخر</div>
          <p className="mb-2 text-[11px] text-[var(--cerami-muted)]">
            متاح للطلبات المفتوحة غير المحصّلة فقط. يُفصل الطلب عن طاولته الحالية ويُتحقق من توفر مكونات الأصناف في مستودع الفرع المستهدف.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <select
              className="rounded-lg border border-line px-2 py-1.5 text-xs"
              value={targetBranchId} onChange={(e) => setTargetBranchId(e.target.value)}
              aria-label="الفرع المستهدف"
            >
              <option value="">اختر الفرع المستهدف</option>
              {branches.filter((b) => b.id !== order.branchId).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
            <Button
              size="sm" variant="secondary" disabled={!targetBranchId}
              onClick={() => {
                if (window.confirm('سيُنقل الطلب فوراً إلى الفرع المستهدف وينفصل عن طاولته الحالية. متابعة؟')) {
                  onTransferBranch(targetBranchId);
                  setTargetBranchId('');
                }
              }}
            >
              نقل الطلب
            </Button>
          </div>
        </div>
      )}

      <div className="mt-3 flex justify-end"><Button variant="secondary" onClick={onClose}>إغلاق</Button></div>
    </Modal>
  );
};
