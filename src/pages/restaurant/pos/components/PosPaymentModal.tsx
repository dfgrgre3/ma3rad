import React, { useState } from 'react';
import { Banknote, CheckSquare, CreditCard, FileText, Landmark, QrCode, Scale, Smartphone, SplitSquareHorizontal, Square } from 'lucide-react';
import type { RestaurantOrderItem } from '../../../../services/domains/restaurant/types';
import { Modal } from '../../../../components/ui/Modal';
import { Button } from '../../../../components/ui/Button';
import { FormField } from '../../../../components/ui/FormField';
import { KITCHEN_STATUS_LABELS, fmt } from '../posShared';
import type { BillPreview } from './RestaurantCheckoutPanel';
import type { PosPaymentType } from '../useRestaurantPos';
import type { BillTip } from '../../../../services/domains/restaurant/billAdjustments';

interface PosPaymentModalProps {
  open: boolean;
  orderNumber: string;
  orderItems: RestaurantOrderItem[];
  preview: BillPreview | null;
  /** Gift card applied to this bill; `preview.total` is already the amount still due after it. */
  giftCard: { code: string; balance: number } | null;
  giftBusy: boolean;
  giftApplied: number;
  onApplyGiftCard: (code: string) => void;
  onClearGiftCard: () => void;
  paymentType: PosPaymentType;
  onPaymentType: (t: PosPaymentType) => void;
  paymentLabels: Record<PosPaymentType, string>;
  cashReceived: string;
  onCashReceived: (v: string) => void;
  paymentRefs: Record<string, string>;
  onPaymentRef: (method: string, v: string) => void;
  terminalConfirmed: boolean;
  onTerminalConfirmed: (v: boolean) => void;
  splitAmounts: Record<string, number>;
  onSplitAmount: (method: string, v: number) => void;
  splitBillMode: boolean;
  onToggleSplitBillMode: () => void;
  billItemIds: Set<string>;
  onToggleBillItem: (id: string) => void;
  onSelectBillItems?: (ids: string[]) => void;
  processing: boolean;
  tipsEnabled: boolean;
  tipPresets: number[];
  tip: BillTip | null;
  onTip: (t: BillTip | null) => void;
  couponCode: string;
  couponAppliedAmt: number;
  couponBusy: boolean;
  onApplyCoupon: (code: string) => void;
  onClearCoupon: () => void;
  /** Loyalty redemption discount (major units) auto-calculated from the customer's point balance. */
  loyaltyRedeemed: number;
  loyaltyBalance: number;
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
  { value: 'ONLINE', icon: <QrCode size={15} /> },
  { value: 'MIXED', icon: <SplitSquareHorizontal size={15} /> },
];

const SPLIT_METHODS: Array<{ key: string; label: string }> = [
  { key: 'CASH', label: 'نقدي' },
  { key: 'CARD', label: 'بطاقة' },
  { key: 'BANK_TRANSFER', label: 'تحويل' },
  { key: 'CHEQUE', label: 'شيك' },
  { key: 'WALLET', label: 'محفظة' },
  { key: 'ONLINE', label: 'QR إلكتروني' },
];

export const PosPaymentModal: React.FC<PosPaymentModalProps> = (props) => {
  const p = props;
  const [couponInput, setCouponInput] = useState(p.couponCode);
  const [giftInput, setGiftInput] = useState('');
  const [equalSplitCount, setEqualSplitCount] = useState<number>(1);
  const [currencyCode, setCurrencyCode] = useState<'BASE' | 'USD' | 'EUR' | 'SAR'>('BASE');
  const [exchangeRate, setExchangeRate] = useState<number>(1);
  const couponApplied = p.couponAppliedAmt > 0 && p.couponCode !== '';
  const tendered = p.paymentType === 'CASH' && p.cashReceived !== ''
    ? Math.max(0, Number(p.cashReceived) || 0)
    : (p.preview?.total ?? 0);
  const changeDue = Math.max(0, tendered - (p.preview?.total ?? 0));
  const mixedTendered = SPLIT_METHODS.reduce((s, m) => s + (p.splitAmounts[m.key] || 0), 0);
  const ELECTRONIC = ['CARD', 'WALLET', 'BANK_TRANSFER', 'ONLINE'];
  const electronicMethods = p.paymentType === 'MIXED'
    ? ELECTRONIC.filter((m) => (p.splitAmounts[m] || 0) > 0)
    : ELECTRONIC.filter((m) => m === p.paymentType);
  const electronicBlocked = electronicMethods.length > 0
    && (!p.terminalConfirmed || electronicMethods.some((m) => !(p.paymentRefs[m] ?? '').trim()));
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
            <Button
              variant="primary"
              loading={p.processing}
              disabled={electronicBlocked || (p.paymentType === 'MIXED' && mixedRemainder < -0.004)}
              onClick={p.onConfirm}
            >
              تأكيد الدفع
            </Button>
          </div>
        </div>
      }
    >
      <div className="space-y-3">
        {/* Amount due — large, always visible */}
        <div className="rounded-2xl bg-primary px-4 py-3 text-center text-white" aria-live="polite">
          <div className="text-[11px] font-bold opacity-80">المبلغ المطلوب تحصيله</div>
          <div className="text-4xl font-black tabular-nums">{p.preview ? fmt(p.preview.total) : '—'}</div>
          {p.paymentType === 'CASH' && p.cashReceived !== '' && (
            <div className="mt-1 text-sm font-black">
              {tendered >= (p.preview?.total ?? 0) ? `الباقي للعميل: ${fmt(changeDue)}` : `المتبقي: ${fmt((p.preview?.total ?? 0) - tendered)}`}
            </div>
          )}
          {p.paymentType === 'MIXED' && (
            <div className="mt-1 text-sm font-black">
              {mixedRemainder > 0.004 ? `المتبقي: ${fmt(mixedRemainder)}` : mixedRemainder < -0.004 ? `الباقي: ${fmt(-mixedRemainder)}` : '✓ مطابق'}
            </div>
          )}
        </div>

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

        {/* Equal split by guests */}
        {!p.splitBillMode && p.preview && p.preview.total > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-[var(--cerami-surface-alt)] px-3 py-2 text-xs">
            <span className="font-bold text-ink-secondary">تقسيم بالتساوي على عدد الأشخاص:</span>
            <div className="flex items-center gap-1.5">
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setEqualSplitCount(n)}
                  className={`rounded-lg border px-2 py-0.5 text-[11px] font-bold transition ${equalSplitCount === n ? 'border-primary bg-primary text-white' : 'border-line bg-surface hover:border-primary'}`}
                >
                  {n === 1 ? 'كامل' : n}
                </button>
              ))}
              <input
                type="number"
                min={1}
                max={50}
                value={equalSplitCount}
                onChange={(e) => setEqualSplitCount(Math.max(1, Math.min(50, Number(e.target.value) || 1)))}
                className="w-12 rounded-lg border border-line bg-surface px-1.5 py-0.5 text-center text-xs font-bold"
              />
            </div>
            {equalSplitCount > 1 && (
              <div className="w-full text-[11px] font-black text-primary">
                حصة الفرد ({equalSplitCount} أشخاص): {fmt(p.preview.total / equalSplitCount)}
              </div>
            )}
          </div>
        )}

        {p.splitBillMode && (
          <div className="max-h-48 space-y-1.5 overflow-y-auto rounded-xl border border-line p-2">
            {p.onSelectBillItems && (() => {
              const activeItems = p.orderItems.filter((i) => i.kitchenStatus !== 'VOID');
              const seats = Array.from(new Set(activeItems.map((i) => i.seatNo).filter((s): s is number => s != null))).sort((a, b) => a - b);
              if (seats.length === 0) return null;
              return (
                <div className="flex flex-wrap items-center gap-1 border-b border-line pb-1.5">
                  <span className="text-[10px] font-bold text-[var(--cerami-muted)]">تحديد حسب المقعد:</span>
                  {seats.map((seat) => (
                    <button
                      key={seat}
                      type="button"
                      onClick={() => p.onSelectBillItems!(activeItems.filter((i) => i.seatNo === seat && i.kitchenStatus === 'SERVED').map((i) => i.id))}
                      className="rounded-lg border border-line bg-surface-muted px-2 py-0.5 text-[10px] font-bold hover:border-primary hover:text-primary"
                    >
                      مقعد {seat}
                    </button>
                  ))}
                  {activeItems.some((i) => i.seatNo == null) && (
                    <button
                      type="button"
                      onClick={() => p.onSelectBillItems!(activeItems.filter((i) => i.seatNo == null && i.kitchenStatus === 'SERVED').map((i) => i.id))}
                      className="rounded-lg border border-line bg-surface-muted px-2 py-0.5 text-[10px] font-bold hover:border-primary hover:text-primary"
                    >
                      بدون مقعد
                    </button>
                  )}
                </div>
              );
            })()}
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

        {/* Coupon */}
        <div className="space-y-1.5 rounded-xl border border-line p-2">
          <div className="text-[11px] font-bold text-ink-secondary">كوبون خصم</div>
          <div className="flex items-center gap-2">
            <input
              type="text"
              className="w-full rounded-lg border border-line px-3 py-1.5 text-sm font-bold uppercase"
              placeholder="أدخل كود الكوبون"
              value={couponInput}
              disabled={p.splitBillMode || couponApplied}
              onChange={(e) => setCouponInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !p.splitBillMode && !couponApplied) {
                  e.preventDefault();
                  p.onApplyCoupon(couponInput);
                }
              }}
            />
            {couponApplied ? (
              <Button
                variant="secondary"
                onClick={() => { p.onClearCoupon(); setCouponInput(''); }}
              >
                إزالة
              </Button>
            ) : (
              <Button
                variant="primary"
                loading={p.couponBusy}
                disabled={p.splitBillMode || !couponInput.trim()}
                onClick={() => p.onApplyCoupon(couponInput)}
              >
                تطبيق
              </Button>
            )}
          </div>
          {p.splitBillMode && (
            <p className="text-[10px] text-[var(--cerami-muted)]">الكوبون يُطبق على الفاتورة الكاملة فقط — ألغِ تقسيم الفاتورة أولاً.</p>
          )}
          {couponApplied && (
            <p className="text-[11px] font-bold text-success">تم تطبيق {p.couponCode} — خصم {fmt(p.couponAppliedAmt)}</p>
          )}
        </div>

        {/* Gift card */}
        <div className="space-y-1.5 rounded-xl border border-line p-2">
          <div className="flex items-center gap-2">
            <input
              className="flex-1 rounded-lg border border-line px-2 py-1.5 font-mono text-xs uppercase"
              dir="ltr" placeholder="كود بطاقة الهدية GC-XXXX-XXXX"
              value={giftInput} disabled={!!p.giftCard}
              onChange={(e) => setGiftInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !p.giftCard) p.onApplyGiftCard(giftInput); }}
            />
            {p.giftCard ? (
              <Button size="sm" variant="secondary" onClick={() => { p.onClearGiftCard(); setGiftInput(''); }}>إزالة</Button>
            ) : (
              <Button size="sm" variant="secondary" loading={p.giftBusy} disabled={!giftInput.trim()} onClick={() => p.onApplyGiftCard(giftInput)}>تطبيق</Button>
            )}
          </div>
          {p.giftCard && (
            <p className="text-[11px] font-bold text-success">
              بطاقة {p.giftCard.code} — رصيد {fmt(p.giftCard.balance)} — يُخصم {fmt(p.giftApplied)} من الفاتورة
            </p>
          )}
        </div>

        {/* Loyalty redemption */}
        <div className="space-y-1.5 rounded-xl border border-line p-2">
          <div className="flex items-center justify-between">
            <div className="text-[11px] font-bold text-ink-secondary">نقاط الولاء</div>
            <div className="text-[11px] font-bold text-ink-secondary">
              الرصيد: <span className="text-ink">{p.loyaltyBalance > 0 ? `${Math.floor(p.loyaltyBalance)} نقطة` : 'بلا رصيد'}</span>
            </div>
          </div>
          {p.loyaltyRedeemed > 0 ? (
            <p className="text-[11px] font-bold text-success">
              سيُستبدل {Math.max(1, Math.floor(p.loyaltyRedeemed))} نقطة — خصم {fmt(p.loyaltyRedeemed)} على الفاتورة.
            </p>
          ) : (
            <p className="text-[10px] text-[var(--cerami-muted)]">
              {p.loyaltyBalance > 0
                ? 'يُستبدل الرصيد كاملًا عند التأكيد — يُخصم النقاط ويُسجَّل الاستبدال.'
                : 'لا يوجد رصيد كافٍ للاستبدال بالولاء.'}
            </p>
          )}
          {p.splitBillMode && (
            <p className="text-[10px] text-[var(--cerami-muted)]">الاستبدال يحسب على إجمالي الفاتورة الكاملة — ألغِ تقسيم الفاتورة أولاً.</p>
          )}
        </div>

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

        {/* Multi-currency selector */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line p-2 text-xs">
          <span className="font-bold text-ink-secondary">العملة:</span>
          <div className="flex items-center gap-1.5">
            {([
              { code: 'BASE', label: 'العملة الأساسية', defaultRate: 1 },
              { code: 'USD', label: 'USD $', defaultRate: 50 },
              { code: 'SAR', label: 'SAR ر.س', defaultRate: 13.3 },
              { code: 'EUR', label: 'EUR €', defaultRate: 54 },
            ] as const).map((c) => (
              <button
                key={c.code}
                type="button"
                onClick={() => {
                  setCurrencyCode(c.code);
                  setExchangeRate(c.defaultRate);
                }}
                className={`rounded-lg border px-2 py-0.5 text-[11px] font-bold ${currencyCode === c.code ? 'border-primary bg-primary text-white' : 'border-line'}`}
              >
                {c.label}
              </button>
            ))}
            {currencyCode !== 'BASE' && (
              <input
                type="number"
                min={0.01}
                step="0.01"
                value={exchangeRate}
                onChange={(e) => setExchangeRate(Math.max(0.01, Number(e.target.value) || 1))}
                className="w-20 rounded-lg border border-line px-1.5 py-0.5 text-center text-xs font-bold"
                title="سعر الصرف"
              />
            )}
          </div>
          {currencyCode !== 'BASE' && p.preview && (
            <div className="w-full text-[11px] font-black text-primary">
              المطلوب بـ {currencyCode}: {fmt(p.preview.total / exchangeRate)} (سعر الصرف: {exchangeRate})
            </div>
          )}
        </div>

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
        {p.paymentType === 'CASH' && p.preview && p.preview.total > 0 && (
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="مبالغ سريعة">
            <button type="button" onClick={() => p.onCashReceived(String(p.preview!.total))}
              className="rounded-lg border border-primary bg-primary/5 px-3 py-1.5 text-xs font-black text-primary">المبلغ بالضبط</button>
            {Array.from(new Set([50, 100, 200, 500, 1000]
              .filter((d) => d >= p.preview!.total || d >= 100)
              .map((d) => Math.ceil(p.preview!.total / d) * d)
              .concat([50, 100, 200, 500, 1000].filter((d) => d > p.preview!.total))))
              .filter((v) => v > p.preview!.total).sort((a, b) => a - b).slice(0, 5)
              .map((v) => (
                <button key={v} type="button" onClick={() => p.onCashReceived(String(v))}
                  className="rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-black hover:border-primary">{fmt(v)}</button>
              ))}
          </div>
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
                {mixedRemainder > 0.004 && (
                  <button type="button" className="mt-0.5 text-[10px] font-bold text-primary"
                    onClick={() => p.onSplitAmount(m.key, Math.round(((p.splitAmounts[m.key] || 0) + mixedRemainder) * 100) / 100)}>
                    تعبئة المتبقي
                  </button>
                )}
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

        {electronicMethods.length > 0 && (
          <div className="space-y-2 rounded-xl border border-line p-2">
            {electronicMethods.map((m) => (
              <FormField key={m} label={`مرجع المعاملة — ${p.paymentLabels[m as PosPaymentType] ?? m}`}>
                <input
                  type="text"
                  className="w-full rounded-lg border border-line px-3 py-1.5 text-sm font-bold"
                  placeholder="رقم الإيصال / RRN / رقم التحويل"
                  value={p.paymentRefs[m] ?? ''}
                  onChange={(e) => p.onPaymentRef(m, e.target.value)}
                />
              </FormField>
            ))}
            <label className="flex cursor-pointer items-center gap-2 text-xs font-bold">
              <input type="checkbox" checked={p.terminalConfirmed} onChange={(e) => p.onTerminalConfirmed(e.target.checked)} />
              تم تأكيد نجاح العملية على الجهاز/المحفظة
            </label>
            {electronicBlocked && (
              <p className="text-[10px] text-warning">لا يُعتمد الدفع قبل إدخال المرجع وتأكيد نجاح العملية.</p>
            )}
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
            {p.preview.couponAmt > 0 && <div className="flex justify-between text-success"><span>كوبون</span><span>-{fmt(p.preview.couponAmt)}</span></div>}
            {p.preview.loyaltyAmt > 0 && <div className="flex justify-between text-success"><span>استبدال نقاط</span><span>-{fmt(p.preview.loyaltyAmt)}</span></div>}
            {p.preview.serviceAmt > 0 && <div className="flex justify-between"><span>رسوم الخدمة</span><span>{fmt(p.preview.serviceAmt)}</span></div>}
            {(p.preview.taxLines?.length ?? 0) > 0
              ? p.preview.taxLines!.filter((t) => t.amount > 0).map((t) => (
                <div key={t.id} className="flex justify-between"><span>{t.name} ({t.pct}%)</span><span>{fmt(t.amount)}</span></div>
              ))
              : p.preview.taxAmt > 0 && <div className="flex justify-between"><span>الضريبة</span><span>{fmt(p.preview.taxAmt)}</span></div>}
            {p.preview.delivery > 0 && <div className="flex justify-between"><span>رسوم التوصيل</span><span>{fmt(p.preview.delivery)}</span></div>}
            {p.preview.packaging > 0 && <div className="flex justify-between"><span>رسوم التغليف</span><span>{fmt(p.preview.packaging)}</span></div>}
            {p.preview.tipAmt > 0 && <div className="flex justify-between"><span>الإكرامية</span><span>{fmt(p.preview.tipAmt)}</span></div>}
            {p.preview.roundingAmt > 0 && <div className="flex justify-between"><span>تقريب</span><span>{fmt(p.preview.roundingAmt)}</span></div>}
            <div className="flex justify-between border-t border-line pt-1 font-black"><span>الإجمالي</span><span>{fmt(p.preview.total)}</span></div>
          </div>
        )}
      </div>
    </Modal>
  );
};
