import React, { useState } from 'react';
import { AlertTriangle, Lock } from 'lucide-react';
import type { CashShift } from '../../../../types/treasury/cash';
import { Modal } from '../../../../components/ui/Modal';
import { fmt } from '../posShared';

export interface PosNotice {
  id: string;
  level: 'danger' | 'warning' | 'info';
  text: string;
}

/** Shift summary window: opening float, sales, receipts, expenses, cash in/out. */
export const PosShiftModal: React.FC<{ open: boolean; shift: CashShift | null; onClose: () => void }> = ({ open, shift, onClose }) => {
  const rows: Array<[string, string]> = shift ? [
    ['رقم الوردية', shift.shiftNumber],
    ['بداية الوردية', new Date(shift.openedAt).toLocaleString('ar-EG')],
    ['الموظف المسؤول', shift.userName || '—'],
    ['الجهاز / الخزنة', shift.registerName || shift.registerId || '—'],
    ['رصيد الصندوق الافتتاحي', fmt(shift.openingBalance)],
    ['مبيعات نقدية', fmt(shift.totalSalesCash)],
    ['مبيعات بطاقة', fmt(shift.totalSalesCard)],
    ['مبيعات تحويل', fmt(shift.totalSalesTransfer)],
    ['إجمالي المبيعات', fmt(shift.totalSalesCash + shift.totalSalesCard + shift.totalSalesTransfer)],
    ['مقبوضات العملاء', fmt(shift.totalCustomerPayments)],
    ['مصروفات نقدية', fmt(shift.totalExpenses)],
    ['مرتجعات', fmt(shift.totalRefunds)],
    ['إيداع (Cash In)', fmt(shift.cashInTotal ?? 0)],
    ['سحب (Cash Out)', fmt(shift.cashOutTotal ?? 0)],
    ['النقدية المتوقعة بالدرج', fmt(shift.expectedEndingCash)],
    ['الحالة', shift.status === 'OPEN' ? 'مفتوحة' : 'مغلقة'],
  ] : [];
  return (
    <Modal open={open} onClose={onClose} title="حالة الوردية" size="md">
      {!shift ? (
        <p className="py-6 text-center text-sm text-[var(--cerami-muted)]">لا توجد وردية مفتوحة على هذا الجهاز.</p>
      ) : (
        <dl className="divide-y divide-line text-sm">
          {rows.map(([k, v]) => (
            <div key={k} className="flex items-center justify-between py-1.5">
              <dt className="text-ink-secondary">{k}</dt>
              <dd className="font-black text-ink">{v}</dd>
            </div>
          ))}
        </dl>
      )}
    </Modal>
  );
};

const LEVEL_CLASS: Record<PosNotice['level'], string> = {
  danger: 'border-danger bg-danger-soft text-danger',
  warning: 'border-warning bg-warning-soft text-ink',
  info: 'border-line bg-surface-sunken text-ink',
};

export const PosNotificationsModal: React.FC<{ open: boolean; notices: PosNotice[]; onClose: () => void }> = ({ open, notices, onClose }) => (
  <Modal open={open} onClose={onClose} title={`الإشعارات (${notices.length})`} size="md">
    {notices.length === 0 ? (
      <p className="py-6 text-center text-sm text-[var(--cerami-muted)]">لا توجد تنبيهات حالياً.</p>
    ) : (
      <ul className="space-y-1.5">
        {notices.map((n) => (
          <li key={n.id} className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-xs font-bold ${LEVEL_CLASS[n.level]}`}>
            <AlertTriangle size={14} className="mt-0.5 shrink-0" /> {n.text}
          </li>
        ))}
      </ul>
    )}
  </Modal>
);

/** Full-screen lock: POS is unreachable until the cashier re-verifies with PIN. */
export const PosLockScreen: React.FC<{ userName: string; onUnlock: (pin: string) => Promise<boolean> }> = ({ userName, onUnlock }) => {
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (!pin.trim()) { setError('أدخل رمز PIN'); return; }
    setBusy(true); setError('');
    const ok = await onUnlock(pin.trim());
    setBusy(false);
    if (!ok) setError('رمز PIN غير صحيح');
    else setPin('');
  };
  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-primary/80 p-4 backdrop-blur-md" role="dialog" aria-modal="true" aria-label="الشاشة مقفلة">
      <div className="w-full max-w-xs space-y-4 rounded-3xl border border-line bg-surface p-6 text-center shadow-2xl">
        <Lock className="mx-auto text-primary" size={32} />
        <h3 className="text-lg font-black text-ink">الشاشة مقفلة</h3>
        <p className="text-xs text-ink-secondary">{userName || 'المستخدم الحالي'} — أدخل PIN لفتح الشاشة</p>
        <input
          type="password" inputMode="numeric" autoFocus value={pin} placeholder="••••"
          onChange={(e) => setPin(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') void submit(); }}
          className="w-full rounded-xl border border-line bg-surface px-3 py-2 text-center text-2xl tracking-widest text-ink focus:border-primary focus:outline-none"
        />
        {error && <p className="text-xs text-danger">{error}</p>}
        <button type="button" disabled={busy} onClick={() => void submit()} className="w-full rounded-xl bg-primary py-2.5 text-xs font-bold text-white disabled:opacity-50">
          {busy ? '...' : 'فتح'}
        </button>
      </div>
    </div>
  );
};
