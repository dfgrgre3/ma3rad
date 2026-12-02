/**
 * Customer-facing display (second screen) for the restaurant POS.
 *
 * Mirrors the sales POS pattern: opens an `about:blank` window (allowed by the
 * Electron window-open handler) and re-renders `#root` on every snapshot push.
 * The cashier screen pushes a snapshot whenever the cart/order/payment state
 * changes; the customer window only renders — it never touches the database.
 */

export type RestaurantDisplayPhase = 'WAITING' | 'CART' | 'SENT' | 'PAID';

export interface RestaurantDisplayLine {
  name: string;
  qty: number;
  modifiers: string;
  notes: string;
  price: number;
  lineTotal: number;
}

export interface RestaurantDisplaySnapshot {
  phase: RestaurantDisplayPhase;
  restaurantName: string;
  tableLabel: string | null;
  serviceModeLabel: string;
  guestCount: number;
  orderNumber: string | null;
  items: RestaurantDisplayLine[];
  subtotal: number;
  discount: number;
  service: number;
  tax: number;
  deliveryFee: number;
  total: number;
  paymentLabel: string | null;
  paid: number;
  change: number;
}

export interface RestaurantCustomerDisplay {
  push: (snapshot: RestaurantDisplaySnapshot) => void;
  close: () => void;
  readonly closed: boolean;
}

const esc = (value: unknown): string =>
  String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[char] || char));

const fmt = (n: number) =>
  (n || 0).toLocaleString('ar-EG', { maximumFractionDigits: 2 });

const SHELL = `<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="utf-8">
<title>شاشة العميل</title>
<style>
  * { box-sizing: border-box; }
  body { font-family: 'Segoe UI', Tahoma, sans-serif; margin: 0; background: #0b1220; color: #f1f5f9; }
  #root { min-height: 100vh; display: flex; flex-direction: column; }
  header { padding: 18px 28px; border-bottom: 1px solid #1e293b; display: flex; align-items: center; justify-content: space-between; gap: 12px; }
  .brand { font-size: 22px; font-weight: 800; color: #38bdf8; }
  .meta { font-size: 14px; color: #94a3b8; text-align: left; }
  .meta b { color: #e2e8f0; }
  .items { flex: 1; overflow-y: auto; padding: 12px 28px; }
  .item { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; padding: 12px 0; border-bottom: 1px solid #1e293b; }
  .item .name { font-size: 20px; font-weight: 700; }
  .item .mods { font-size: 13px; color: #7dd3fc; margin-top: 2px; }
  .item .note { font-size: 12px; color: #fbbf24; margin-top: 2px; }
  .item .right { text-align: left; white-space: nowrap; }
  .item .qty { font-size: 14px; color: #94a3b8; }
  .item .line { font-size: 18px; font-weight: 700; color: #38bdf8; }
  footer { padding: 16px 28px 24px; border-top: 2px solid #38bdf8; }
  .row { display: flex; justify-content: space-between; font-size: 16px; padding: 3px 0; color: #cbd5e1; }
  .row.discount span:last-child { color: #f87171; }
  .row.service span:last-child, .row.tax span:last-child { color: #4ade80; }
  .grand { display: flex; justify-content: space-between; align-items: center; margin-top: 10px; padding-top: 12px; border-top: 1px solid #334155; }
  .grand .label { font-size: 18px; font-weight: 700; }
  .grand .value { font-size: 46px; font-weight: 900; color: #38bdf8; line-height: 1; }
  .status { text-align: center; padding: 14px 28px; font-size: 18px; font-weight: 800; }
  .status.sent { background: #14532d; color: #86efac; }
  .welcome { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 14px; text-align: center; padding: 24px; }
  .welcome .hello { font-size: 44px; font-weight: 900; color: #38bdf8; }
  .welcome .sub { font-size: 18px; color: #94a3b8; }
  .paid-wrap { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; text-align: center; padding: 24px; }
  .paid-wrap .thanks { font-size: 46px; font-weight: 900; color: #4ade80; }
  .paid-wrap .amount { font-size: 56px; font-weight: 900; color: #38bdf8; }
  .paid-wrap .note { font-size: 16px; color: #94a3b8; }
  .change { font-size: 30px; font-weight: 800; color: #fbbf24; }
</style></head><body><div id="root"></div></body></html>`;

const headerHtml = (s: RestaurantDisplaySnapshot): string => `
  <header>
    <div class="brand">${esc(s.restaurantName)}</div>
    <div class="meta">
      ${s.tableLabel ? `<div>الطاولة: <b>${esc(s.tableLabel)}</b></div>` : ''}
      <div>${esc(s.serviceModeLabel)}${s.guestCount ? ` · ${s.guestCount} ضيف` : ''}</div>
      ${s.orderNumber ? `<div>طلب رقم: <b>${esc(s.orderNumber)}</b></div>` : ''}
    </div>
  </header>`;

const itemsHtml = (s: RestaurantDisplaySnapshot): string => `
  <div class="items">
    ${s.items.length === 0
      ? '<div style="text-align:center;color:#64748b;padding:40px 0;font-size:18px;">لا توجد أصناف بعد</div>'
      : s.items.map((l) => `
        <div class="item">
          <div>
            <div class="name">${esc(l.name)}</div>
            ${l.modifiers ? `<div class="mods">+ ${esc(l.modifiers)}</div>` : ''}
            ${l.notes ? `<div class="note">ملاحظة: ${esc(l.notes)}</div>` : ''}
          </div>
          <div class="right">
            <div class="qty">${esc(l.qty)} × ${fmt(l.price)}</div>
            <div class="line">${fmt(l.lineTotal)}</div>
          </div>
        </div>`).join('')}
  </div>`;

const totalsHtml = (s: RestaurantDisplaySnapshot): string => `
  <footer>
    <div class="row"><span>الإجمالي الفرعي</span><span>${fmt(s.subtotal)}</span></div>
    ${s.discount > 0 ? `<div class="row discount"><span>الخصم</span><span>−${fmt(s.discount)}</span></div>` : ''}
    ${s.service > 0 ? `<div class="row service"><span>رسوم الخدمة</span><span>+${fmt(s.service)}</span></div>` : ''}
    ${s.tax > 0 ? `<div class="row tax"><span>الضريبة</span><span>+${fmt(s.tax)}</span></div>` : ''}
    ${s.deliveryFee > 0 ? `<div class="row"><span>رسوم التوصيل</span><span>+${fmt(s.deliveryFee)}</span></div>` : ''}
    <div class="grand"><span class="label">الإجمالي</span><span class="value">${fmt(s.total)}</span></div>
  </footer>`;

const renderSnapshot = (root: HTMLElement, s: RestaurantDisplaySnapshot): void => {
  if (s.phase === 'WAITING') {
    root.innerHTML = `<div class="welcome">
      <div class="hello">أهلاً بك</div>
      <div class="sub">${esc(s.restaurantName)}</div>
      <div class="sub" style="font-size:22px;color:#38bdf8;">بانتظار طلبك…</div>
    </div>`;
    return;
  }
  if (s.phase === 'PAID') {
    root.innerHTML = `<div class="paid-wrap">
      <div class="thanks">شكراً لك</div>
      <div class="note">تم استلام ${s.paid > 0 ? fmt(s.paid) : fmt(s.total)}${s.paymentLabel ? ` — ${esc(s.paymentLabel)}` : ''}</div>
      <div class="amount">${fmt(s.total)}</div>
      ${s.change > 0 ? `<div class="change">الباقي لك: ${fmt(s.change)}</div>` : ''}
      <div class="note">ننتظرك مرة أخرى</div>
    </div>`;
    return;
  }
  root.innerHTML = `${headerHtml(s)}${itemsHtml(s)}${totalsHtml(s)}
    ${s.phase === 'SENT' ? '<div class="status sent">تم إرسال طلبك — قيد التحضير في المطبخ</div>' : ''}`;
};

/** Opens the customer display window. Returns null when popups are blocked. */
export function openRestaurantCustomerDisplay(): RestaurantCustomerDisplay | null {
  const display = window.open('about:blank', 'restaurant-customer-display', 'width=480,height=860');
  if (!display) return null;
  display.document.write(SHELL);
  display.document.close();

  let closed = false;
  const isClosed = () => {
    if (!closed) {
      try { closed = display.closed; } catch { closed = true; }
    }
    return closed;
  };

  return {
    get closed() { return isClosed(); },
    push(snapshot) {
      if (isClosed()) return;
      const root = display.document.getElementById('root');
      if (root) renderSnapshot(root, snapshot);
    },
    close() {
      try { display.close(); } catch { /* already closed */ }
      closed = true;
    },
  };
}
