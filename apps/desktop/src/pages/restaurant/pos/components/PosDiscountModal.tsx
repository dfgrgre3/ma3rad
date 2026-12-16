import React, { useEffect, useState } from 'react';
import { Modal } from '../../../../components/ui/Modal';
import { Button } from '../../../../components/ui/Button';
import { fmt } from '../posShared';

type Kind = 'PERCENT' | 'FIXED' | 'COUPON' | 'PRESET';

const KIND_LABELS: Record<string, string> = { CATEGORY: 'فئة', MEAL: 'وجبة', EMPLOYEE: 'موظف', VIP: 'VIP', PAYMENT: 'طريقة دفع' };

interface Props {
  open: boolean;
  subtotal: number;
  initialPct: number;
  initialFixed: number;
  initialReason: string;
  couponCode: string;
  couponAppliedAmt: number;
  couponBusy: boolean;
  limitPct: number | null;
  allowStacking: boolean;
  presets: Array<{ preset: { id: string; name: string; kind: string; pct: number }; result: { amount: number | null; base?: number; reason?: string } }>;
  onApplyManual: (d: { type: 'PERCENT' | 'FIXED'; value: number; reason: string }) => void;
  onApplyCoupon: (code: string) => void;
  onRemove: () => void;
  onClose: () => void;
}

const REASONS = ['ضيافة', 'شكوى عميل', 'خطأ في الخدمة', 'عميل دائم', 'موافقة الإدارة'];

export const PosDiscountModal: React.FC<Props> = (p) => {
  const [kind, setKind] = useState<Kind>('PERCENT');
  const [value, setValue] = useState('');
  const [reason, setReason] = useState('');
  const [code, setCode] = useState('');

  useEffect(() => {
    if (!p.open) return;
    if (p.couponCode) { setKind('COUPON'); setCode(p.couponCode); setValue(''); }
    else if (p.initialFixed > 0) { setKind('FIXED'); setValue(String(p.initialFixed)); }
    else { setKind('PERCENT'); setValue(p.initialPct > 0 ? String(p.initialPct) : ''); }
    setReason(p.initialReason);
  }, [p.open]); // eslint-disable-line react-hooks/exhaustive-deps

  const num = Number(value) || 0;
  const amount = kind === 'FIXED' ? num : p.subtotal * (num / 100);
  const overLimit = p.limitPct !== null && p.subtotal > 0 && (amount / p.subtotal) * 100 > p.limitPct + 0.001;
  const tab = (k: Kind, label: string) => (
    <button
      type="button" onClick={() => setKind(k)}
      className={`flex-1 rounded-xl border py-2 text-xs font-bold ${kind === k ? 'border-primary bg-primary/10 text-primary' : 'border-line text-ink-secondary'}`}
    >{label}</button>
  );

  return (
    <Modal open={p.open} onClose={p.onClose} title="خصم على الطلب" size="sm">
      <div className="mb-3 flex gap-2">{tab('PERCENT', 'نسبة %')}{tab('FIXED', 'مبلغ ثابت')}{tab('PRESET', 'جاهزة')}{tab('COUPON', 'كوبون')}</div>
      <div className="mb-2 text-[11px] text-[var(--cerami-muted)]">قيمة الأصناف: {fmt(p.subtotal)}</div>

      {kind === 'PRESET' ? (
        <div className="max-h-64 space-y-1.5 overflow-y-auto">
          {p.presets.length === 0 && <p className="py-4 text-center text-xs text-[var(--cerami-muted)]">لا توجد خصومات جاهزة — أضفها من إعدادات المطعم</p>}
          {p.presets.map(({ preset, result }) => {
            const ok = result.amount !== null;
            return (
              <button
                key={preset.id} type="button" disabled={!ok}
                onClick={() => p.onApplyManual({ type: 'FIXED', value: result.amount as number, reason: `${KIND_LABELS[preset.kind] ?? preset.kind}: ${preset.name} (${preset.pct}%)` })}
                className={`flex w-full items-center justify-between rounded-xl border p-2 text-start text-xs ${ok ? 'border-line hover:border-primary' : 'cursor-not-allowed border-line opacity-50'}`}
              >
                <span>
                  <span className="font-bold">{preset.name}</span>
                  <span className="ms-1 rounded-full bg-primary/10 px-1.5 text-[10px] text-primary">{KIND_LABELS[preset.kind] ?? preset.kind}</span>
                  <span className="block text-[10px] text-[var(--cerami-muted)]">
                    {ok ? `${preset.pct}% من ${fmt(result.base ?? 0)}` : result.reason}
                  </span>
                </span>
                {ok && <span className="font-black text-success">-{fmt(result.amount as number)}</span>}
              </button>
            );
          })}
        </div>
      ) : kind === 'COUPON' ? (
        <div className="space-y-2">
          <input
            className="w-full rounded-lg border border-line px-2 py-2 text-sm font-bold uppercase" placeholder="كود الكوبون"
            value={code} onChange={(e) => setCode(e.target.value)}
          />
          {p.couponCode && p.couponAppliedAmt > 0 && <p className="text-[11px] font-bold text-success">مُطبَّق: {p.couponCode} — خصم {fmt(p.couponAppliedAmt)}</p>}
          {!p.allowStacking && <p className="text-[11px] text-warning">تطبيق الكوبون يلغي أي خصم يدوي (الجمع غير مسموح).</p>}
          <Button disabled={p.couponBusy || !code.trim()} onClick={() => p.onApplyCoupon(code)}>تطبيق الكوبون</Button>
        </div>
      ) : (
        <div className="space-y-2">
          <input
            type="number" min={0} step="0.5" autoFocus
            className="w-full rounded-lg border border-line px-2 py-2 text-sm font-bold"
            placeholder={kind === 'PERCENT' ? 'النسبة %' : 'المبلغ'}
            value={value} onChange={(e) => setValue(e.target.value)}
          />
          {num > 0 && <p className="text-[11px] font-bold text-success">قيمة الخصم: {fmt(Math.min(amount, p.subtotal))}</p>}
          {p.limitPct !== null && <p className={`text-[11px] ${overLimit ? 'font-bold text-danger' : 'text-[var(--cerami-muted)]'}`}>الحد الأقصى لدورك: {p.limitPct}%</p>}
          <div className="flex flex-wrap gap-1">
            {REASONS.map((r) => (
              <button key={r} type="button" onClick={() => setReason(r)}
                className={`rounded-full border px-2 py-0.5 text-[10px] ${reason === r ? 'border-primary text-primary' : 'border-line text-ink-secondary'}`}>{r}</button>
            ))}
          </div>
          <input
            className="w-full rounded-lg border border-line px-2 py-2 text-xs" placeholder="سبب الخصم (إلزامي)"
            value={reason} onChange={(e) => setReason(e.target.value)}
          />
          {!p.allowStacking && p.couponCode && <p className="text-[11px] text-warning">سيُلغى الكوبون المطبَّق.</p>}
          <Button disabled={!(num > 0) || !reason.trim() || overLimit} onClick={() => p.onApplyManual({ type: kind as 'PERCENT' | 'FIXED', value: num, reason })}>تطبيق الخصم</Button>
        </div>
      )}
      <div className="mt-3 flex justify-between">
        <Button variant="secondary" onClick={p.onRemove}>إزالة الخصم</Button>
        <Button variant="secondary" onClick={p.onClose}>إغلاق</Button>
      </div>
    </Modal>
  );
};
