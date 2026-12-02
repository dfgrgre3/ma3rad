import React from 'react';
import { Banknote, CheckSquare, CreditCard, FileText, Landmark, Scale, Smartphone, SplitSquareHorizontal, Square } from 'lucide-react';
import type { RestaurantOrderItem } from '../../../../services/domains/restaurant/types';
import { Modal } from '../../../../components/ui/Modal';
import { Button } from '../../../../components/ui/Button';
import { FormField } from '../../../../components/ui/FormField';
import { KITCHEN_STATUS_LABELS, fmt } from '../posShared';
import type { BillPreview } from './PosCheckoutPanel';
import type { PosPaymentType } from '../useRestaurantPos';
import type { BillTip } from '../../../../services/domains/restaurant/billAdjustments';

interface PosPaymentModalProps {
  open: boolean;
  orderNumber: string;
  orderItems: RestaurantOrderItem[];
  preview: BillPreview | null;
  paymentType: PosPaymentType;
  onPaymentType: (t: PosPaymentType) => void;
  paymentLabels: Record<PosPaymentType, string>;
  cashReceived: string;
  onCashReceived: (v: string) => void;
  splitAmounts: Record<string, number>;
  onSplitAmount: (method: string, v: number) => void;
  splitBillMode: boolean;
  onToggleSplitBillMode: () => void;
  billItemIds: Set<string>;
  onToggleBillItem: (id: string) => void;
  processing: boolean;
  tipsEnabled: boolean;
  tipPresets: number[];
  tip: BillTip | null;
  onTip: (t: BillTip | null) => void;
  onClose: () => void;
  onConfirm: () => void;
}

const METHODS: Array<{ value: PosPaymentType; icon: React.ReactNode }> = [
  { value: 'CASH', icon: <Banknote size={15} /> },
  { value: 'CARD', icon: <CreditCard size={15} /> },
  { value: 'WALLET', icon: <Smartphone size={15} /> },
  { value: 'BANK_TRANSFER', icon: <Landmark size={15} /> },
  { value: 'CHEQUE', icon: <FileText size={15} /> },
  { value: 'CREDIT', icon: <Scale size={15} /> },
  { value: 'MIXED', icon: <SplitSquareHorizontal size={15} /> },
];

const SPLIT_METHODS: Array<{ key: string; label: string }> = [
  { key: 'CASH', label: 'نقدي' },
  { key: 'CARD', label: 'بطاقة' },
  { key: 'BANK_TRANSFER', label: 'تحويل' },
  { key: 'CHEQUE', label: 'شيك' },
  { key: 'WALLET', label: 'محفظة' },
];

export const PosPaymentModal: React.FC<PosPaymentModalProps> = (props) => {
  const p = props;
  const tendered = p.paymentType === 'CASH' && p.cashReceived !== ''
    ? Math.max(0, Number(p.cashReceived) || 0)
    : (p.preview?.total ?? 0);
  const changeDue = Math.max(0, tendered - (p.preview?.total ?? 0));
  const mixedTendered = SPLIT_METHODS.reduce((s, m) => s + (p.splitAmounts[m.key] || 0), 0);
  const mixedRemainder = (p.preview?.total ?? 0) - mixedTendered;

  return (
    <Modal
      open={p.open}
      onClose={p.onClose}
      title={`تحصيل الطلب ${p.orderNumber}`}
      size="lg"
      footer={
        <div className="flex w-full items-center justify-between gap-2">
          <div className="text-sm font-black text-[var(--cerami-primary)]">
            الصافي: {p.preview ? fmt(p.preview.total) : '—'}
          </div>
          <div className="flex gap-2">
            <Button variant="secondary" onClick={p.onClose}>إلغاء</Button>
            <Button variant="primary" loading={p.processing} onClick={p.onConfirm}>
              تأكيد الدفع
            </Button>
          </div>
        </div>
      }
    >
      <div className="space-y-3">
        {/* Split invoice toggle */}
        <button
          type="button"
          onClick={p.onToggleSplitBillMode}
          aria-pressed={p.splitBillMode}
          className={`flex w-full items-center gap-2 rounded-xl border px-3 py-2 text-xs font-bold transition ${p.splitBillMode ? 'border-primary bg-primary/5 text-primary' : 'border-line text-ink-secondary hover:border-primary'}`}
        >
          {p.splitBillMode ? <CheckSquare size={14} /> : <Square size={14} />}
          تقسيم الفاتورة — تحصيل أصناف محددة الآن وباقي الطلب لاحقاً
        </button>

        {p.splitBillMode && (
          <div className="max-h-40 space-y-1 overflow-y-auto rounded-xl border border-line p-2">
            {p.orderItems.filter((i) => i.kitchenStatus !== 'VOID').map((item) => {
              const selected = p.billItemIds.has(item.id);
              const billable = item.kitchenStatus === 'SERVED';
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={!billable}
                  onClick={() => p.onToggleBillItem(item.id)}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg border px-2 py-1.5 text-xs transition ${selected ? 'border-primary bg-primary/5' : 'border-line'} ${!billable ? 'opacity-50' : ''}`}
                >
                  <span className="flex items-center gap-1.5">
                    {selected ? <CheckSquare size={13} className="text-primary" /> : <Square size={13} className="text-[var(--cerami-muted)]" />}
                    <span className="font-bold">{item.productName}</span>
                    <span className="text-[10px] text-[var(--cerami-muted)]">×{item.quantity} — {KITCHEN_STATUS_LABELS[item.kitchenStatus]}</span>
                  </span>
                  <span className="font-black">{fmt(item.lineTotal)}</span>
                </button>
              );
            })}
            <p className="px-1 text-[10px] text-[var(--cerami-muted)]">يمكن فوترة الأصناف «سُلِّم» فقط. الأصناف المختارة تُفوتر الآن وتُحذف من الطلب.</p>
          </div>
        )}

        {/* Tip */}
        {p.tipsEnabled && (
          <div className="space-y-1.5 rounded-xl border border-line p-2">
            <div className="text-[11px] font-bold text-ink-secondary">إكرامية</div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button type="button" onClick={() => p.onTip(null)} aria-pressed={!p.tip}
                className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold ${!p.tip ? 'border-primary bg-primary text-white' : 'border-line'}`}>بدون</button>
              {p.tipPresets.map((pct) => {
                const active = p.tip?.kind === 'PCT' && p.tip.value === pct;
                return (
                  <button key={pct} type="button" onClick={() => p.onTip({ kind: 'PCT', value: pct })} aria-pressed={active}
                    className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold ${active ? 'border-primary bg-primary text-white' : 'border-line'}`}>{pct}%</button>
                );
              })}
              <input type="number" min={0} step="0.01" placeholder="مبلغ مخصص"
                className="w-28 rounded-lg border border-line px-2 py-1 text-xs"
                value={p.tip?.kind === 'AMOUNT' ? p.tip.value || '' : ''}
                onChange={(e) => { const v = Number(e.target.value); p.onTip(v > 0 ? { kind: 'AMOUNT', value: v } : null); }} />
            </div>
          </div>
        )}

        {/* Payment methods */}
        <div className="grid grid-cols-4 gap-1.5" role="group" aria-label="طريقة الدفع">
          {METHODS.map((m) => (
            <button
              key={m.value}
              type="button"
              onClick={() => p.onPaymentType(m.value)}
              aria-pressed={p.paymentType === m.value}
              className={`flex flex-col items-center gap-1 rounded-xl border py-2 text-[11px] font-bold transition ${p.paymentType === m.value ? 'border-primary bg-primary text-white' : 'border-line bg-surface text-ink hover:border-primary'}`}
            >
              {m.icon}
              {p.paymentLabels[m.value]}
            </button>
          ))}
        </div>

        {p.paymentType === 'CASH' && (
          <FormField label="المبلغ المستلم" hint={changeDue > 0 ? `الباقي للعميل: ${fmt(changeDue)}` : undefined}>
            <input
              type="number" min={0} step="0.01"
              className="w-full rounded-lg border border-line px-3 py-2 text-sm font-bold"
              value={p.cashReceived}
              onChange={(e) => p.onCashReceived(e.target.value)}
              placeholder={p.preview ? String(p.preview.total) : ''}
            />
          </FormField>
        )}
        {p.paymentType === 'CASH' && p.cashReceived !== '' && Number(p.cashReceived) < (p.preview?.total ?? 0) && (
          <p className="text-[11px] font-bold text-warning">الجزء الناقص سيُسجَّل كدين على حساب العميل (آجل).</p>
        )}

        {p.paymentType === 'MIXED' && (
          <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-line p-2 sm:grid-cols-3">
            {SPLIT_METHODS.map((m) => (
              <FormField key={m.key} label={m.label}>
                <input
                  type="number" min={0} step="0.01"
                  className="w-full rounded-lg border border-line px-2 py-1.5 text-sm"
                  value={p.splitAmounts[m.key] || ''}
                  onChange={(e) => p.onSplitAmount(m.key, Number(e.target.value) || 0)}
                />
              </FormField>
            ))}
            <div className="col-span-2 space-y-0.5 sm:col-span-3">
              <div className="flex justify-between text-[11px]">
                <span className="text-[var(--cerami-muted)]">مجموع المدفوع: <b>{fmt(mixedTendered)}</b></span>
                {mixedRemainder > 0.004
                  ? <span className="font-bold text-warning">المتبقي {fmt(mixedRemainder)} يُسجَّل آجل على العميل</span>
                  : mixedRemainder < -0.004
                    ? <span className="font-bold text-success">زيادة {fmt(-mixedRemainder)} تُردّ كفكة</span>
                    : <span className="font-bold text-success">✓ مطابق</span>}
              </div>
            </div>
          </div>
        )}

        {p.paymentType === 'CREDIT' && (
          <p className="rounded-lg bg-warning-soft px-3 py-2 text-[11px] font-bold text-warning">
            سيُسجَّل كامل المبلغ كدين على حساب العميل — يتطلب عميلاً محدداً.
          </p>
        )}

        {/* Totals breakdown */}
        {p.preview && (
          <div className="space-y-1 rounded-xl bg-[var(--cerami-surface-2,#f7f7f7)] p-3 text-xs">
            <div className="flex justify-between"><span>إجمالي الأصناف</span><span>{fmt(p.preview.subtotal)}</span></div>
            {p.preview.discountAmt > 0 && <div className="flex justify-between text-success"><span>الخصم</span><span>-{fmt(p.preview.discountAmt)}</span></div>}
            {p.preview.serviceAmt > 0 && <div className="flex justify-between"><span>رسوم الخدمة</span><span>{fmt(p.preview.serviceAmt)}</span></div>}
            {p.preview.taxAmt > 0 && <div className="flex justify-between"><span>الضريبة</span><span>{fmt(p.preview.taxAmt)}</span></div>}
            {p.preview.delivery > 0 && <div className="flex justify-between"><span>رسوم التوصيل</span><span>{fmt(p.preview.delivery)}</span></div>}
            {p.preview.tipAmt > 0 && <div className="flex justify-between"><span>الإكرامية</span><span>{fmt(p.preview.tipAmt)}</span></div>}
            {p.preview.roundingAmt > 0 && <div className="flex justify-between"><span>تقريب</span><span>{fmt(p.preview.roundingAmt)}</span></div>}
            <div className="flex justify-between border-t border-line pt-1 font-black"><span>الإجمالي</span><span>{fmt(p.preview.total)}</span></div>
          </div>
        )}
      </div>
    </Modal>
  );
};
