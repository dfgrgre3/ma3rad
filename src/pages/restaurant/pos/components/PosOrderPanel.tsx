import React, { useState } from 'react';
import {
  Armchair, ChevronDown, ChevronUp, Minus, PauseCircle, Pencil, Plus, Send, Trash2, Users, X,
} from 'lucide-react';
import type { RestaurantDeliveryZone, RestaurantOrder, RestaurantOrderItem, RestaurantServiceMode, RestaurantTable } from '../../../../services/domains/restaurant/types';
import type { Customer } from '../../../../types/parties';
import type { PosCartLine } from '../posShared';
import { KITCHEN_STATUS_LABELS, MODE_LABELS, fmt, lineTotal, lineUnitPrice } from '../posShared';

interface PosOrderPanelProps {
  order: RestaurantOrder | null;
  orderItems: RestaurantOrderItem[];
  cartLines: PosCartLine[];
  cartSubtotal: number;
  customers: Customer[];
  customerId: string;
  onCustomerChange: (id: string) => void;
  mode: RestaurantServiceMode;
  enabledModes: Record<RestaurantServiceMode, boolean>;
  onModeChange: (m: RestaurantServiceMode) => void;
  tables: RestaurantTable[];
  tableId: string;
  onPickTable: () => void;
  /** Hide floor/table/waiter controls for quick-service or delivery-first models. */
  showTables?: boolean;
  waiterName: string;
  waiterOptions: string[];
  onWaiterChange: (name: string) => void;
  guestCount: number;
  onGuestCount: (n: number) => void;
  guestName: string;
  onGuestName: (v: string) => void;
  guestPhone: string;
  onGuestPhone: (v: string) => void;
  orderNotes: string;
  onOrderNotes: (v: string) => void;
  onSaveNotes: () => void;
  deliveryZones: RestaurantDeliveryZone[];
  deliveryLocation: string;
  onDeliveryLocation: (v: string) => void;
  deliveryZone: string;
  onDeliveryZone: (v: string) => void;
  deliveryAddress: string;
  onDeliveryAddress: (v: string) => void;
  deliveryPhone: string;
  onDeliveryPhone: (v: string) => void;
  deliveryFee: number;
  onDeliveryFee: (v: number) => void;
  onSaveDetails: () => void;
  // cart line actions
  onUpdateCartLine: (key: string, patch: Partial<PosCartLine>) => void;
  onRemoveCartLine: (key: string) => void;
  onEditCartLine: (line: PosCartLine) => void;
  onClearCart: () => void;
  // order item actions
  onItemQty: (item: RestaurantOrderItem, qty: number) => void;
  onItemStep: (item: RestaurantOrderItem, delta: number) => void;
  onEditOrderItem: (item: RestaurantOrderItem) => void;
  onEditSentNotes: (item: RestaurantOrderItem) => void;
  onRemoveOrderItem: (item: RestaurantOrderItem) => void;
  onVoidOrderItem: (item: RestaurantOrderItem) => void;
  canVoidKitchen: boolean;
  // order actions
  onSendToKitchen: () => void;
  onHold: () => void;
  onCancelOrder: () => void;
  canCancelOrder: boolean;
  pendingServeCount: number;
  processing: boolean;
  onlinePaymentTx?: { status: string; gatewayName: string } | null;
  onVerifyOnlinePayment?: () => void;
}

const btn = 'flex items-center gap-1 rounded-lg border border-line bg-surface px-2 py-1 text-[11px] font-bold text-ink-secondary transition hover:border-primary hover:text-primary disabled:opacity-40';
const iconBtn = 'flex h-7 w-7 items-center justify-center rounded-lg border border-line text-ink-secondary transition hover:border-primary hover:text-primary disabled:opacity-40';

export const PosOrderPanel: React.FC<PosOrderPanelProps> = (props) => {
  const [detailsOpen, setDetailsOpen] = useState(false);
  const p = props;
  const hasItems = p.orderItems.length > 0 || p.cartLines.length > 0;

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-line bg-surface">
      {/* Order meta */}
      <div className="shrink-0 border-b border-line p-2">
        <button
          type="button"
          onClick={() => setDetailsOpen((v) => !v)}
          className="flex w-full items-center justify-between text-xs font-black text-ink"
        >
          <span className="flex items-center gap-1.5">
            {p.order ? `طلب ${p.order.orderNumber}` : 'طلب جديد'}
            {p.order && <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] text-primary">{MODE_LABELS[p.order.serviceMode]}</span>}
            {p.pendingServeCount > 0 && (
              <span className="rounded-full bg-warning-soft px-2 py-0.5 text-[10px] font-bold text-warning">{p.pendingServeCount} قيد التحضير</span>
            )}
            {p.onlinePaymentTx && p.onlinePaymentTx.status === 'SUCCEEDED' && (
              <span className="rounded-full bg-success-soft px-2 py-0.5 text-[10px] font-bold text-success">مدفوع إلكترونياً</span>
            )}
            {p.onlinePaymentTx && !['SUCCEEDED', 'FAILED', 'CANCELLED'].includes(p.onlinePaymentTx.status) && (
              <button type="button" onClick={p.onVerifyOnlinePayment}
                className="rounded-full bg-accent-soft px-2 py-0.5 text-[10px] font-bold text-accent-text">
                دفع إلكتروني ({p.onlinePaymentTx.gatewayName}) — تحقق
              </button>
            )}
            {p.onlinePaymentTx?.status === 'FAILED' && (
              <button type="button" onClick={p.onVerifyOnlinePayment}
                className="rounded-full bg-danger-soft px-2 py-0.5 text-[10px] font-bold text-danger">
                دفع إلكتروني فشل — تحقق
              </button>
            )}
          </span>
          {detailsOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        </button>

        {detailsOpen && (
          <div className="mt-2 space-y-2">
            <div className="grid grid-cols-2 gap-1.5 text-xs">
              <label className="flex items-center gap-1 text-[11px] font-bold text-ink-secondary">
                <Users size={11} /> الضيوف
                <input type="number" min={1} className="w-full rounded-lg border border-line px-2 py-1" value={p.guestCount} onChange={(e) => p.onGuestCount(Math.max(1, Number(e.target.value) || 1))} />
              </label>
              {p.showTables !== false && (
                <label className="flex items-center gap-1 text-[11px] font-bold text-ink-secondary">
                  <Armchair size={11} /> الطاولة
                  <button type="button" onClick={p.onPickTable} className="w-full truncate rounded-lg border border-line px-2 py-1 text-start">
                    {p.tableId ? (p.tables.find((t) => t.id === p.tableId)?.label ?? `طاولة ${p.tables.find((t) => t.id === p.tableId)?.tableNumber ?? ''}`) : 'بدون طاولة'}
                  </button>
                </label>
              )}
              {p.showTables !== false && p.tableId && (
                <label className="flex items-center gap-1 text-[11px] font-bold text-ink-secondary">
                  <Users size={11} /> النادل
                  <input
                    key={p.tableId}
                    list="restaurant-pos-waiter-options"
                    className="w-full rounded-lg border border-line px-2 py-1"
                    defaultValue={p.waiterName}
                    onBlur={(e) => { if (e.target.value.trim() !== p.waiterName.trim()) p.onWaiterChange(e.target.value); }}
                    onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
                    placeholder="اسم النادل"
                  />
                  <datalist id="restaurant-pos-waiter-options">
                    {p.waiterOptions.map((name) => <option key={name} value={name} />)}
                  </datalist>
                </label>
              )}
              {p.mode === 'DELIVERY' && (
                <>
                  <label className="text-[11px] font-bold text-ink-secondary">منطقة التوصيل
                    <select className="mt-0.5 w-full rounded-lg border border-line px-2 py-1" value={p.deliveryZone} onChange={(e) => p.onDeliveryZone(e.target.value)}>
                      <option value="">— اختر —</option>
                      {p.deliveryZone && !p.deliveryZones.some((z) => z.name === p.deliveryZone) && <option value={p.deliveryZone}>{p.deliveryZone}</option>}
                      {p.deliveryZones.map((z) => <option key={z.id} value={z.name}>{z.name}</option>)}
                    </select>
                  </label>
                  <label className="text-[11px] font-bold text-ink-secondary">هاتف التوصيل
                    <input className="mt-0.5 w-full rounded-lg border border-line px-2 py-1" value={p.deliveryPhone} onChange={(e) => p.onDeliveryPhone(e.target.value)} />
                  </label>
                  <label className="col-span-2 text-[11px] font-bold text-ink-secondary">عنوان التسليم
                    <input className="mt-0.5 w-full rounded-lg border border-line px-2 py-1" value={p.deliveryAddress} onChange={(e) => p.onDeliveryAddress(e.target.value)} />
                  </label>
                  {(() => {
                    const zone = p.deliveryZones.find((z) => z.name === p.deliveryZone);
                    if (!zone) return null;
                    const subtotal = (p.order?.subtotal ?? 0) + p.cartSubtotal;
                    const short = zone.minOrder > 0 && subtotal < zone.minOrder;
                    return (
                      <div className={`col-span-2 rounded-lg px-2 py-1 text-[11px] font-bold ${short ? 'bg-danger-soft text-danger' : 'bg-surface-muted text-ink-secondary'}`}>
                        الحد الأدنى {fmt(zone.minOrder)} · المدة المتوقعة {zone.etaMinutes} د
                        {short && ` — ينقص ${fmt(zone.minOrder - subtotal)} للوصول للحد الأدنى`}
                      </div>
                    );
                  })()}
                  <label className="col-span-2 text-[11px] font-bold text-ink-secondary">موقع العميل (إحداثيات أو رابط خرائط)
                    <input dir="ltr" placeholder="30.0444, 31.2357" className="mt-0.5 w-full rounded-lg border border-line px-2 py-1" value={p.deliveryLocation} onChange={(e) => p.onDeliveryLocation(e.target.value)} />
                  </label>
                  <label className="text-[11px] font-bold text-ink-secondary">رسوم التوصيل
                    <input type="number" min={0} step="0.01" className="mt-0.5 w-full rounded-lg border border-line px-2 py-1" value={p.deliveryFee || ''} onChange={(e) => p.onDeliveryFee(Number(e.target.value) || 0)} />
                  </label>
                </>
              )}
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <input className="rounded-lg border border-line px-2 py-1 text-xs" placeholder="اسم الضيف" value={p.guestName} onChange={(e) => p.onGuestName(e.target.value)} />
              <input className="rounded-lg border border-line px-2 py-1 text-xs" placeholder="هاتف الضيف" value={p.guestPhone} onChange={(e) => p.onGuestPhone(e.target.value)} />
            </div>
            <textarea
              className="w-full rounded-lg border border-line px-2 py-1 text-xs"
              rows={2}
              placeholder="ملاحظة عامة للطلب (مطبخ/كاشير)…"
              value={p.orderNotes}
              onChange={(e) => p.onOrderNotes(e.target.value)}
            />
            <div className="flex gap-1.5">
              <button type="button" onClick={p.onSaveNotes} className={btn}>حفظ الملاحظة</button>
              {p.order && <button type="button" onClick={p.onSaveDetails} className={btn}>حفظ البيانات</button>}
            </div>
          </div>
        )}
      </div>

      {/* Items */}
      <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto p-2">
        {!hasItems && (
          <div className="flex h-full min-h-24 flex-col items-center justify-center gap-1 text-xs text-[var(--cerami-muted)]">
            <Send size={20} strokeWidth={1.5} />
            السلة فارغة — اختر أصنافاً من المنيو
          </div>
        )}

        {/* Sent order items */}
        {p.orderItems.map((item) => (
          <div key={item.id} className={`rounded-xl border p-2 text-xs ${item.kitchenStatus === 'VOID' ? 'opacity-50' : 'border-line bg-surface'}`}>
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 font-bold text-ink">
                  <span className="line-clamp-1">{item.productName}</span>
                  <span className={`rounded-full px-1.5 py-0.5 text-[9px] font-black ${item.kitchenStatus === 'SERVED' ? 'bg-success-soft text-success' : item.kitchenStatus === 'VOID' ? 'bg-danger-soft text-danger' : 'bg-warning-soft text-warning'}`}>
                    {KITCHEN_STATUS_LABELS[item.kitchenStatus] ?? item.kitchenStatus}
                  </span>
                </div>
                {item.modifiers.length > 0 && (
                  <div className="mt-0.5 text-[10px] text-[var(--cerami-muted)]">+ {item.modifiers.map((m) => m.name).join('، ')}</div>
                )}
                {item.notes && <div className="mt-0.5 text-[10px] font-bold text-warning">ملاحظة: {item.notes}</div>}
                {item.seatNo != null && <div className="text-[10px] text-[var(--cerami-muted)]">مقعد {item.seatNo}</div>}
                {item.discountMinor > 0 && <div className="text-[10px] font-bold text-success">خصم: -{fmt(item.discountMinor / 100)}</div>}
                {item.stationName && <div className="text-[10px] text-[var(--cerami-muted)]">محطة: {item.stationName}</div>}
              </div>
              <div className="shrink-0 text-end">
                <div className="font-black text-[var(--cerami-primary)]">{fmt(item.lineTotal)}</div>
                <div className="text-[10px] text-[var(--cerami-muted)]">{fmt(item.unitPrice)}/{item.baseUnit}</div>
              </div>
            </div>
            {item.kitchenStatus !== 'VOID' && (
              <div className="mt-1.5 flex items-center justify-between gap-1 border-t border-line/60 pt-1.5">
                <div className="flex items-center gap-1">
                  <button type="button" className={iconBtn} disabled={item.kitchenStatus === 'SERVED'} title="إنقاص الكمية" onClick={() => p.onItemStep(item, -1)}><Minus size={11} /></button>
                  <input
                    type="number" min={0.001} step={1}
                    className="w-12 rounded-md border border-line px-1 py-0.5 text-center text-[11px] font-bold"
                    value={item.quantity}
                    disabled={item.kitchenStatus === 'SERVED'}
                    onChange={(e) => { if (e.target.value !== '') p.onItemQty(item, Number(e.target.value)); }}
                  />
                  <button type="button" className={iconBtn} disabled={item.kitchenStatus === 'SERVED'} title="زيادة الكمية" onClick={() => p.onItemStep(item, 1)}><Plus size={11} /></button>
                </div>
                <div className="flex items-center gap-1">
                  {item.kitchenStatus === 'PREPARING' && (
                    <button type="button" className={btn} onClick={() => p.onEditSentNotes(item)} title="تعديل ملاحظة المطبخ وإرسال تذكرة تعديل"><Pencil size={11} /> ملاحظة</button>
                  )}
                  {item.kitchenStatus === 'NEW' && (
                    <>
                      <button type="button" className={btn} onClick={() => p.onEditOrderItem(item)} title="تعديل الإضافات/السعر/الكمية"><Pencil size={11} /> تعديل</button>
                      <button type="button" className={btn} onClick={() => p.onRemoveOrderItem(item)} title="حذف الصنف"><Trash2 size={11} /> حذف</button>
                    </>
                  )}
                  {p.canVoidKitchen && item.kitchenStatus !== 'SERVED' && (
                    <button type="button" className={`${btn} text-danger`} onClick={() => p.onVoidOrderItem(item)} title="إلغاء الصنف من المطبخ"><X size={11} /> إلغاء</button>
                  )}
                </div>
              </div>
            )}
          </div>
        ))}

        {/* Unsent cart lines */}
        {p.cartLines.map((line) => (
          <div key={line.key} className="rounded-xl border border-dashed border-primary/50 bg-primary/5 p-2 text-xs">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 font-bold text-ink">
                  <span className="line-clamp-1">{line.menuItem.productName}</span>
                  <button
                    type="button"
                    onClick={() => p.onUpdateCartLine(line.key, { hold: !line.hold })}
                    title={line.hold ? 'اضغط لإلغاء التأجيل وإرسال الصنف مع الطلب' : 'اضغط لتأجيل إرسال هذا الصنف (Hold)'}
                    className={`rounded-full px-1.5 py-0.5 text-[9px] font-black transition ${line.hold ? 'bg-warning/20 text-warning' : 'bg-primary/15 text-primary'}`}
                  >
                    {line.hold ? 'مؤجل (Hold)' : 'لم يُرسل'}
                  </button>
                </div>
                {line.modifiers.length > 0 && (
                  <div className="mt-0.5 text-[10px] text-[var(--cerami-muted)]">+ {line.modifiers.map((m) => m.name).join('، ')}</div>
                )}
                {line.notes && <div className="mt-0.5 text-[10px] font-bold text-warning">ملاحظة: {line.notes}</div>}
                {line.seatNo != null && <div className="text-[10px] text-[var(--cerami-muted)]">مقعد {line.seatNo}</div>}
                {line.discount > 0 && <div className="text-[10px] font-bold text-success">خصم: -{fmt(line.discount)}</div>}
              </div>
              <div className="shrink-0 text-end">
                <div className="font-black text-[var(--cerami-primary)]">{fmt(lineTotal(line))}</div>
                <div className="text-[10px] text-[var(--cerami-muted)]">{fmt(lineUnitPrice(line))}/وحدة</div>
              </div>
            </div>
            <div className="mt-1.5 flex items-center justify-between gap-1 border-t border-primary/20 pt-1.5">
              <div className="flex items-center gap-1">
                <button type="button" className={iconBtn} onClick={() => p.onUpdateCartLine(line.key, { quantity: Math.max(0.001, line.quantity - 1) })}><Minus size={11} /></button>
                <input
                  type="number" min={0.001} step={1}
                  className="w-12 rounded-md border border-line px-1 py-0.5 text-center text-[11px] font-bold"
                  value={line.quantity}
                  onChange={(e) => { if (e.target.value !== '') p.onUpdateCartLine(line.key, { quantity: Math.max(0.001, Number(e.target.value)) }); }}
                />
                <button type="button" className={iconBtn} onClick={() => p.onUpdateCartLine(line.key, { quantity: line.quantity + 1 })}><Plus size={11} /></button>
              </div>
              <div className="flex items-center gap-1">
                <button type="button" className={btn} onClick={() => p.onEditCartLine(line)}><Pencil size={11} /> تعديل</button>
                <button type="button" className={`${btn} text-danger`} onClick={() => p.onRemoveCartLine(line.key)}><Trash2 size={11} /> حذف</button>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Footer actions */}
      <div className="shrink-0 space-y-1.5 border-t border-line p-2">
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={p.onSendToKitchen}
            disabled={p.processing || p.cartLines.length === 0}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-primary px-3 py-2 text-xs font-black text-white transition hover:opacity-90 disabled:opacity-40"
          >
            <Send size={14} /> إرسال للمطبخ{p.cartLines.length > 0 ? ` (${p.cartLines.length})` : ''}
          </button>
          <button type="button" onClick={p.onHold} className={btn} title="تعليق الطلب"><PauseCircle size={12} /> تعليق</button>
          {p.cartLines.length > 0 && <button type="button" onClick={p.onClearCart} className={btn} title="مسح السلة"><Trash2 size={12} /> مسح</button>}
          {p.order && p.canCancelOrder && <button type="button" onClick={p.onCancelOrder} className={`${btn} text-danger`} title="حذف/إلغاء الطلب"><X size={12} /> إلغاء الطلب</button>}
        </div>
        {p.cartLines.length > 0 && p.order && (
          <p className="text-center text-[10px] text-[var(--cerami-muted)]">الأسطر المعلّمة «لم يُرسل» ستُضاف للطلب المفتوح عند الإرسال.</p>
        )}
        {p.cartLines.length > 0 && !p.order && (
          <p className="text-center text-[10px] text-[var(--cerami-muted)]">سيتم إنشاء طلب جديد وإرساله للمطبخ.</p>
        )}
      </div>
    </div>
  );
};
