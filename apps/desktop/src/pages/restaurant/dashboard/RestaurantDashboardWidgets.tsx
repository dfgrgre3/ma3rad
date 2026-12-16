import React from 'react';
import {
  BellRing, ChefHat, ChevronDown, ChevronUp, Eye, EyeOff,
  PackageX, Save, Star, Users,
} from 'lucide-react';
import { STAGNANT_DAYS } from '../../../services/domains/restaurant/RestaurantDashboardLiveService';
import type { AlertSeverity, DashboardAlert } from '../../../services/domains/restaurant/RestaurantAlertsService';
import { Card } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import type { MenuCategory, MenuEngineeringItem } from '../../../services/domains/restaurant/MenuEngineeringService';
import type { RestaurantCountVariance, RestaurantFeedbackSummary, RestaurantKitchenStationLoad, RestaurantLiveOps, RestaurantStagnantItem, RestaurantStaffSales, RestaurantWasteSummary } from '../../../services/domains/restaurant/RestaurantDashboardLiveService';
import type { RestaurantStaffMember } from '../../../services/domains/restaurant/RestaurantStaffService';
import type { ExpiryLot } from '../../../services/domains/inventory/ExpiryService';
import type { RestaurantDashboardLowStock } from '../../../services/domains/restaurant/RestaurantReportsService';
import type { RestaurantReservation, RestaurantTable } from '../../../services/domains/restaurant/types';
import { ItemGate } from './itemGate';
import {
  DASHBOARD_WIDGETS, DASHBOARD_ITEMS, DASHBOARD_ROLE_PRESETS, type DashboardLayout, type DashboardLayoutStore, type DashboardWidgetId,
} from './dashboardLayout';

const fmt = (n: number | null | undefined) =>
  (n ?? 0).toLocaleString('ar-EG', { maximumFractionDigits: 2 });

/* ───────────────────────── Quick actions ───────────────────────── */

export interface QuickAction { id: string; label: string; path: string; allowed: boolean }

export const QuickActionsBar: React.FC<{ actions: QuickAction[]; onGo: (path: string) => void }> = ({ actions, onGo }) => {
  const visible = actions.filter((a) => a.allowed);
  if (visible.length === 0) return null;
  return (
    <Card className="flex flex-wrap items-center gap-2 p-3">
      <span className="text-xs font-extrabold">إجراءات سريعة</span>
      {visible.map((a) => (
        <ItemGate key={a.id} id={`qa.${a.id}`}><Button size="sm" variant="secondary" onClick={() => onGo(a.path)}>{a.label}</Button></ItemGate>
      ))}
    </Card>
  );
};

/* ───────────────────────── Alerts ───────────────────────── */

export type { AlertSeverity, DashboardAlert };

const SEVERITY_LABEL: Record<AlertSeverity, string> = { CRITICAL: 'حرج', HIGH: 'مرتفع', MEDIUM: 'متوسط', WARNING: 'تحذير', LOW: 'منخفض', INFO: 'معلومة' };
const SEVERITY_TONE: Record<AlertSeverity, string> = {
  CRITICAL: 'border-danger-border bg-danger-soft text-danger',
  HIGH: 'border-danger-border bg-danger-soft text-danger',
  MEDIUM: 'border-warning-border bg-warning-soft text-warning',
  WARNING: 'border-warning-border bg-warning-soft text-warning',
  LOW: 'border-border bg-surface-muted',
  INFO: 'border-border bg-surface-muted',
};

export const AlertsSection: React.FC<{
  alerts: DashboardAlert[]; branchName: string; time: string; onGo: (path: string) => void;
}> = ({ alerts, branchName, time, onGo }) => (
  <Card className="p-4">
    <div className="mb-3 flex items-center justify-between">
      <h3 className="flex items-center gap-1.5 text-sm font-extrabold"><BellRing className="h-4 w-4" />التنبيهات والإجراءات المطلوبة</h3>
      <span className="flex items-center gap-2 text-[10px] text-muted">
        {alerts.length} تنبيه · آخر فحص {time}
        <button type="button" className="font-bold text-[var(--win-accent)] underline" onClick={() => onGo('/restaurant/alerts')}>مركز التنبيهات</button>
      </span>
    </div>
    {alerts.length === 0 ? (
      <p className="py-4 text-center text-xs text-muted">لا توجد تنبيهات تتطلب تدخلاً الآن</p>
    ) : (
      <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
        {alerts.map((a) => (
          <div key={a.id} className={`rounded-xl border p-3 ${SEVERITY_TONE[a.severity]}`}>
            <div className="flex items-start justify-between gap-2">
              <div className="text-xs font-bold">{a.title}</div>
              <span className="rounded-full bg-white/70 px-2 py-0.5 text-[10px] font-bold">{SEVERITY_LABEL[a.severity]}</span>
            </div>
            <p className="mt-1 text-[11px] leading-5">{a.detail}</p>
            <div className="mt-1 flex flex-wrap gap-x-3 text-[10px] opacity-80">
              <span>الفرع: {branchName || '—'}</span>
              <span>الوقت: {time}</span>
              <span>المسؤول: {a.owner}</span>
            </div>
            <button className="mt-2 text-[11px] font-bold underline" onClick={() => onGo(a.actionPath)}>{a.actionLabel}</button>
          </div>
        ))}
      </div>
    )}
  </Card>
);

/* ───────────────────────── Live operations ───────────────────────── */

const LiveStat: React.FC<{ id: string; label: string; value: React.ReactNode; hint?: string; tone?: 'danger' | 'warning' | 'success'; onClick: () => void }> = ({
  id, label, value, hint, tone, onClick,
}) => (
  <ItemGate id={id}><button
    type="button"
    onClick={onClick}
    className="rounded-xl border bg-surface p-3 text-right transition hover:border-[var(--win-accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--win-accent)]"
  >
    <div className="text-[11px] font-semibold text-muted">{label}</div>
    <div className={`mt-1 text-xl font-extrabold ${tone === 'danger' ? 'text-danger' : tone === 'warning' ? 'text-warning' : tone === 'success' ? 'text-success' : ''}`}>{value}</div>
    {hint && <div className="mt-0.5 text-[10px] text-muted">{hint}</div>}
  </button></ItemGate>
);

export const LiveOpsSection: React.FC<{
  live: RestaurantLiveOps | null;
  tables: RestaurantTable[];
  upcomingReservations: RestaurantReservation[];
  stations?: RestaurantKitchenStationLoad[];
  onGo: (path: string) => void;
}> = ({ live, tables, upcomingReservations, stations = [], onGo }) => {
  const occupied = tables.filter((t) => t.occupied).length;
  const available = tables.filter((t) => !t.occupied && !t.needsCleaning).length;
  return (
    <Card className="p-4">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="flex items-center gap-1.5 text-sm font-extrabold"><ChefHat className="h-4 w-4" />حالة التشغيل المباشر</h3>
        <span className="text-[10px] text-muted">لحظي — لا يتأثر بالفترة المختارة</span>
      </div>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4 xl:grid-cols-7">
        <LiveStat id="live.new" label="طلبات جديدة" value={live?.newOrders ?? '—'} hint="بانتظار بدء التحضير" onClick={() => onGo('/restaurant/kitchen')} />
        <LiveStat id="live.preparing" label="قيد التحضير" value={live?.preparingOrders ?? '—'} hint="في المطبخ" tone={(live?.preparingOrders ?? 0) > 0 ? 'warning' : undefined} onClick={() => onGo('/restaurant/kitchen')} />
        <LiveStat id="live.ready" label="جاهزة" value={live?.readyOrders ?? '—'} hint="بانتظار التقديم/التسليم" tone={(live?.readyOrders ?? 0) > 0 ? 'success' : undefined} onClick={() => onGo('/restaurant/orders')} />
        <LiveStat id="live.late" label="متأخرة" value={live?.lateOrders ?? '—'} hint={`تجاوزت ${live?.lateMinutes ?? 20} دقيقة`} tone={(live?.lateOrders ?? 0) > 0 ? 'danger' : undefined} onClick={() => onGo('/restaurant/kitchen')} />
        <LiveStat id="live.occupied" label="طاولات مشغولة" value={occupied} hint={`من ${tables.length}`} onClick={() => onGo('/restaurant/floor')} />
        <LiveStat id="live.available" label="طاولات متاحة" value={available} hint="جاهزة للاستقبال" tone="success" onClick={() => onGo('/restaurant/floor')} />
        <LiveStat id="live.reservations" label="حجوزات قادمة" value={upcomingReservations.length} hint={upcomingReservations[0] ? `التالي ${upcomingReservations[0].reservationTime ?? '—'} · ${upcomingReservations[0].customerName}` : 'لا حجوزات متبقية اليوم'} onClick={() => onGo('/restaurant/reservations')} />
      </div>
      <ItemGate id="live.stations">
        {stations.length > 0 && (
          <div className="mt-3">
            <div className="mb-1.5 text-[11px] font-extrabold text-muted">المحطات المزدحمة الآن (أصناف قيد التنفيذ)</div>
            <div className="flex flex-wrap gap-2">
              {stations.slice(0, 3).map((s) => (
                <button
                  key={s.stationId} type="button" onClick={() => onGo('/restaurant/kitchen')}
                  className="rounded-full border px-3 py-1 text-[11px] font-bold transition hover:border-[var(--win-accent)]"
                >
                  {s.name}: {s.activeItems} صنف{s.lateItems > 0 ? <span className="text-danger"> ({s.lateItems} متأخر)</span> : null}
                </button>
              ))}
            </div>
          </div>
        )}
      </ItemGate>
    </Card>
  );
};

/* ───────────────────────── Menu performance ───────────────────────── */

const CATEGORY_META: Record<MenuCategory, { label: string; tone: string; hint: string }> = {
  STAR: { label: 'نجم', tone: 'bg-success-soft text-success', hint: 'مبيعات وربحية مرتفعة' },
  PLOWHORSE: { label: 'حصان عمل', tone: 'bg-warning-soft text-warning', hint: 'مبيعات مرتفعة وربحية أقل' },
  PUZZLE: { label: 'لغز', tone: 'bg-surface-muted text-ink-secondary', hint: 'مبيعات منخفضة وربحية مرتفعة' },
  DOG: { label: 'ضعيف الأداء', tone: 'bg-danger-soft text-danger', hint: 'مبيعات وربحية منخفضة' },
  COST_UNKNOWN: { label: 'بدون تكلفة', tone: 'bg-surface-muted text-muted', hint: 'لا توجد وصفة لحساب التكلفة' },
};

export const MenuPerformanceSection: React.FC<{
  items: MenuEngineeringItem[]; images: Record<string, string>; totalRevenue: number; error: string | null; onGo: (path: string) => void;
}> = ({ items, images, totalRevenue, error, onGo }) => {
  const rows = items.slice(0, 8);
  const counts = items.reduce<Record<string, number>>((acc, i) => { acc[i.category] = (acc[i.category] ?? 0) + 1; return acc; }, {});
  return (
    <Card className="p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 text-sm font-extrabold"><Star className="h-4 w-4" />أفضل الأصناف أداءً</h3>
        <Button size="sm" variant="ghost" onClick={() => onGo('/restaurant/menu-engineering')}>محلل ربحية المنيو</Button>
      </div>
      {error ? (
        <p className="py-4 text-center text-xs text-warning">{error}</p>
      ) : rows.length === 0 ? (
        <p className="py-6 text-center text-xs text-muted">لا توجد مبيعات في هذه الفترة</p>
      ) : (
        <>
          <ItemGate id="menu.chips"><div className="mb-3 flex flex-wrap gap-2">
            {(Object.keys(CATEGORY_META) as MenuCategory[]).filter((c) => counts[c]).map((c) => (
              <span key={c} title={CATEGORY_META[c].hint} className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${CATEGORY_META[c].tone}`}>
                {CATEGORY_META[c].label}: {counts[c]}
              </span>
            ))}
          </div></ItemGate>
          <ItemGate id="menu.table"><div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b text-muted">
                  {['الصنف', 'مرات البيع', 'المبيعات', 'التكلفة', 'الربح الإجمالي', 'الهامش', 'المساهمة', 'التصنيف'].map((h) => (
                    <th key={h} className="py-1.5 text-right font-semibold">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((i) => {
                  const meta = CATEGORY_META[i.category];
                  return (
                    <tr key={i.productId} className="border-b last:border-0">
                      <td className="py-2 font-bold">
                        <span className="flex items-center gap-2">
                          {images[i.productId] && (
                            <img src={images[i.productId]} alt="" className="h-8 w-8 rounded object-cover" onError={(e) => { e.currentTarget.style.display = 'none'; }} />
                          )}
                          {i.productName}
                        </span>
                      </td>
                      <td className="py-2">{fmt(i.quantity)}</td>
                      <td className="py-2">{fmt(i.revenue)}</td>
                      <td className="py-2">{i.totalCost == null ? '—' : fmt(i.totalCost)}</td>
                      <td className={`py-2 font-bold ${i.margin != null && i.margin < 0 ? 'text-danger' : ''}`}>{i.margin == null ? '—' : fmt(i.margin)}</td>
                      <td className="py-2">{i.marginPct == null ? '—' : `${fmt(i.marginPct)}%`}</td>
                      <td className="py-2">{totalRevenue > 0 ? `${fmt((i.revenue / totalRevenue) * 100)}%` : '—'}</td>
                      <td className="py-2"><span title={meta.hint} className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${meta.tone}`}>{meta.label}</span></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div></ItemGate>
          <p className="mt-2 text-[10px] text-muted">التصنيف يقارن كل صنف بمتوسط الكمية والهامش، ويعتمد على تكلفة الوصفات المسجلة.</p>
        </>
      )}
    </Card>
  );
};

/* ───────────────────────── Inventory ───────────────────────── */

export const InventorySection: React.FC<{
  lowStock: RestaurantDashboardLowStock[];
  expiryLots: ExpiryLot[] | null;
  pendingRequests: number | null;
  stagnant: RestaurantStagnantItem[] | null;
  countVariances: RestaurantCountVariance[] | null;
  waste?: RestaurantWasteSummary | null;
  canViewInventory: boolean;
  canPurchase: boolean;
  onGo: (path: string) => void;
}> = ({ lowStock, expiryLots, pendingRequests, stagnant, countVariances, waste = null, canViewInventory, canPurchase, onGo }) => {
  const expired = (expiryLots ?? []).filter((l) => l.isExpired);
  const expiring = (expiryLots ?? []).filter((l) => l.isExpiringSoon);
  const out = lowStock.filter((s) => s.available <= 0);
  const low = lowStock.filter((s) => s.available > 0);
  return (
    <Card className="p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 text-sm font-extrabold"><PackageX className="h-4 w-4" />المخزون والتنبيهات</h3>
        <div className="flex gap-2">
          {canViewInventory && <Button size="sm" variant="ghost" onClick={() => onGo('/inventory')}>فتح المخزون</Button>}
          {canPurchase && <Button size="sm" variant="secondary" onClick={() => onGo('/purchases/requests')}>إنشاء طلب شراء</Button>}
        </div>
      </div>
      <div className="mb-3 grid grid-cols-2 gap-2 md:grid-cols-4 xl:grid-cols-8">
        <ItemGate id="inv.pending">{pendingRequests !== null && (
          <button type="button" onClick={() => onGo('/purchases/requests')} className="rounded-xl border p-3 text-right transition hover:border-[var(--win-accent)]">
            <div className="text-[11px] font-semibold text-muted">طلبات شراء معلقة</div>
            <div className="text-xl font-extrabold">{pendingRequests}</div>
          </button>
        )}</ItemGate>
        <ItemGate id="inv.counts">{countVariances && (
          <button type="button" onClick={() => onGo('/inventory/counts')} className="rounded-xl border p-3 text-right transition hover:border-[var(--win-accent)]"
            title={countVariances.slice(0, 3).map((c) => `${c.countNumber}: ${fmt(c.varianceValue)}`).join('، ')}>
            <div className="text-[11px] font-semibold text-muted">جرد به فروق</div>
            <div className={`text-xl font-extrabold ${countVariances.some((c) => c.varianceValue < 0) ? 'text-danger' : ''}`}>{countVariances.length}</div>
          </button>
        )}</ItemGate>
        <ItemGate id="inv.stagnant">{stagnant && (
          <button type="button" onClick={() => onGo('/inventory')} className="rounded-xl border p-3 text-right transition hover:border-[var(--win-accent)]" title={stagnant.slice(0, 3).map((x) => `${x.name} (${x.daysIdle} يوم)`).join('، ')}>
            <div className="text-[11px] font-semibold text-muted">راكدة {STAGNANT_DAYS} يومًا+</div>
            <div className="text-xl font-extrabold">{stagnant.length}</div>
          </button>
        )}</ItemGate>
        <ItemGate id="inv.waste">{waste && (
          <button type="button" onClick={() => onGo('/restaurant/waste')} className="rounded-xl border p-3 text-right transition hover:border-[var(--win-accent)]" title={`${waste.records} سجل هالك معتمد في الفترة`}>
            <div className="text-[11px] font-semibold text-muted">الهالك المعتمد</div>
            <div className="text-xl font-extrabold">{fmt(waste.value)}</div>
            <div className="text-[10px] text-muted">{waste.records} سجل</div>
          </button>
        )}</ItemGate>
        {expiryLots && (
          <>
<ItemGate id="inv.expired">            <button type="button" onClick={() => onGo('/inventory')} className="rounded-xl border border-danger-border bg-danger-soft p-3 text-right text-danger transition hover:border-[var(--win-accent)]" title={expired.slice(0, 3).map((l) => l.productName).join('، ')}>
              <div className="text-[11px] font-semibold">دفعات منتهية الصلاحية</div>
              <div className="text-xl font-extrabold">{expired.length}</div>
            </button></ItemGate>
<ItemGate id="inv.expiring">            <button type="button" onClick={() => onGo('/inventory')} className="rounded-xl border border-warning-border bg-warning-soft p-3 text-right text-warning transition hover:border-[var(--win-accent)]" title={expiring.slice(0, 3).map((l) => `${l.productName} (${l.daysToExpiry} يوم)`).join('، ')}>
              <div className="text-[11px] font-semibold">قريبة من الانتهاء</div>
              <div className="text-xl font-extrabold">{expiring.length}</div>
            </button></ItemGate>
          </>
        )}
<ItemGate id="inv.out">        <button type="button" onClick={() => onGo('/inventory')} className="rounded-xl border border-danger-border bg-danger-soft p-3 text-right text-danger transition hover:border-[var(--win-accent)]">
          <div className="text-[11px] font-semibold">مواد نفدت</div>
          <div className="text-xl font-extrabold">{out.length}</div>
        </button></ItemGate>
<ItemGate id="inv.low">        <button type="button" onClick={() => onGo('/inventory')} className="rounded-xl border border-warning-border bg-warning-soft p-3 text-right text-warning transition hover:border-[var(--win-accent)]">
          <div className="text-[11px] font-semibold">وصلت لحد إعادة الطلب</div>
          <div className="text-xl font-extrabold">{low.length}</div>
        </button></ItemGate>
      </div>
<ItemGate id="inv.table">
      {lowStock.length === 0 ? (
        <p className="py-4 text-center text-xs text-muted">لا توجد أصناف تحت حد الطلب</p>
      ) : (
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b text-muted">
              <th className="py-1.5 text-right font-semibold">الصنف</th>
              <th className="py-1.5 text-right font-semibold">المتاح</th>
              <th className="py-1.5 text-right font-semibold">الحد الأدنى</th>
              <th className="py-1.5 text-right font-semibold">الإجراء</th>
            </tr>
          </thead>
          <tbody>
            {lowStock.map((s) => (
              <tr key={s.productId} className="border-b last:border-0">
                <td className="py-2 font-medium">{s.name}{s.sku ? <span className="mr-1 text-[10px] text-muted">({s.sku})</span> : null}</td>
                <td className={`py-2 font-bold ${s.available <= 0 ? 'text-danger' : 'text-warning'}`}>{fmt(s.available)}</td>
                <td className="py-2 text-muted">{fmt(s.minStock)}</td>
                <td className="py-2">
                  {canPurchase
                    ? <button className="font-bold text-[var(--win-accent)] underline" onClick={() => onGo('/purchases/requests')}>طلب شراء</button>
                    : canViewInventory
                      ? <button className="font-bold text-[var(--win-accent)] underline" onClick={() => onGo('/inventory')}>فتح الصنف</button>
                      : <span className="text-muted">—</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
</ItemGate>
      <p className="mt-2 text-[10px] text-muted">فروق الجرد تخص عمليات الجرد في الفترة المختارة. الراكد = رصيد موجود دون حركة صرف لمدة 30 يومًا أو أكثر.</p>
    </Card>
  );
};

/* ───────────────────────── Staff ───────────────────────── */

export interface WorkforceSummary {
  present: RestaurantStaffMember[];
  late: RestaurantStaffMember[];
  absent: RestaurantStaffMember[];
  /** Scheduled (non-rest) staff today. */
  scheduled: number;
  /** Scheduled staff who actually checked in. */
  scheduledPresent: number;
}

export const summarizeWorkforce = (staff: RestaurantStaffMember[], nowHHmm: string): WorkforceSummary => {
  const scheduled = staff.filter((s) => s.scheduleEntryId && !s.isRest);
  const present = staff.filter((s) => s.checkInAt && !s.checkOutAt);
  const late = staff.filter((s) => String(s.attendanceStatus ?? '').toUpperCase() === 'LATE');
  const absent = scheduled.filter((s) => {
    if (s.checkInAt) return false;
    const status = String(s.attendanceStatus ?? '').toUpperCase();
    if (status === 'ABSENT') return true;
    if (status === 'LEAVE') return false;
    return !!s.scheduleStartTime && s.scheduleStartTime <= nowHHmm;
  });
  const scheduledPresent = scheduled.filter((s) => s.checkInAt).length;
  return { present, late, absent, scheduled: scheduled.length, scheduledPresent };
};

export const StaffSection: React.FC<{
  workforce: WorkforceSummary | null;
  workforceError: string | null;
  sales: RestaurantStaffSales[];
  salesError: string | null;
  feedback: RestaurantFeedbackSummary | null;
  laborCost?: number | null;
  laborPct?: number | null;
  onGo: (path: string) => void;
}> = ({ workforce, workforceError, sales, salesError, feedback, laborCost = null, laborPct = null, onGo }) => {
  const names = (list: RestaurantStaffMember[]) => list.slice(0, 4).map((s) => s.name).join('، ');
  return (
    <Card className="p-4">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="flex items-center gap-1.5 text-sm font-extrabold"><Users className="h-4 w-4" />أداء الموظفين</h3>
        <Button size="sm" variant="ghost" onClick={() => onGo('/restaurant/staff')}>إدارة الطاقم</Button>
      </div>
<ItemGate id="staff.workforce">
      {workforceError ? (
        <p className="mb-3 text-[11px] text-muted">{workforceError}</p>
      ) : workforce && (
        <div className="mb-3 grid grid-cols-3 gap-2">
          {([
            ['موجودون الآن', workforce.present, 'text-success'],
            ['متأخرون عن الحضور', workforce.late, 'text-warning'],
            ['غائبون', workforce.absent, 'text-danger'],
          ] as const).map(([label, list, tone]) => (
            <button key={label} type="button" onClick={() => onGo('/restaurant/staff')} className="rounded-xl border p-3 text-right transition hover:border-[var(--win-accent)]">
              <div className="text-[11px] font-semibold text-muted">{label}</div>
              <div className={`text-xl font-extrabold ${tone}`}>{list.length}</div>
              {list.length > 0 && <div className="mt-0.5 truncate text-[10px] text-muted" title={list.map((s) => s.name).join('، ')}>{names(list)}</div>}
            </button>
          ))}
        </div>
      )}
      {workforce && workforce.scheduled > 0 && (
        <div className="mb-3">
          <ItemGate id="staff.coverage">
            <button type="button" onClick={() => onGo('/restaurant/staff')} className="w-full rounded-xl border p-3 text-right transition hover:border-[var(--win-accent)]">
              <div className="flex items-center justify-between text-[11px] font-semibold text-muted">
                <span>التغطية التشغيلية اليوم</span>
                <span>{fmt(Math.round((workforce.scheduledPresent / workforce.scheduled) * 1000) / 10)}%</span>
              </div>
              <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-surface-muted">
                <div className="h-full rounded-full bg-success" style={{ width: `${Math.min(100, Math.round((workforce.scheduledPresent / workforce.scheduled) * 100))}%` }} />
              </div>
              <div className="mt-1 text-[10px] text-muted">حضر {workforce.scheduledPresent} من {workforce.scheduled} مجدول — الفجوة تعني ضغطاً على الوردية الحالية.</div>
            </button>
          </ItemGate>
        </div>
      )}
      <ItemGate id="staff.labor">
        {laborCost != null && (
          <button type="button" onClick={() => onGo('/restaurant/branch-comparison')} className="mb-3 block w-full rounded-xl border p-3 text-right transition hover:border-[var(--win-accent)]">
            <span className="text-[11px] font-semibold text-muted">تكلفة العمالة في الفترة: </span>
            <span className="text-sm font-extrabold">{fmt(laborCost)}</span>
            {laborPct != null && <span className="text-[11px] text-muted"> ({fmt(laborPct)}% من صافي المبيعات · رواتب معتمدة)</span>}
          </button>
        )}
      </ItemGate>
</ItemGate>
<ItemGate id="staff.feedback">
      {feedback && (
        <p className="mb-3 text-[11px] text-muted">
          تقييمات العملاء في الفترة: {feedback.count === 0 ? 'لا توجد' : `${feedback.count} (المتوسط ${feedback.avgRating == null ? '—' : fmt(feedback.avgRating)} من 5 · شكاوى: ${feedback.complaints})`}
        </p>
      )}
</ItemGate>
<ItemGate id="staff.table">
      {salesError ? (
        <p className="text-[11px] text-muted">{salesError}</p>
      ) : sales.length === 0 ? (
        <p className="py-3 text-center text-xs text-muted">لا توجد مبيعات منسوبة للموظفين في هذه الفترة</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b text-muted">
                {['الموظف', 'الطلبات', 'المبيعات', 'متوسط الطلب', 'متوسط التنفيذ (د)', 'التقييم', 'إلغاءات', 'أصناف ملغاة', 'خصومات'].map((h) => (
                  <th key={h} className="py-1.5 text-right font-semibold">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {sales.map((s) => (
                <tr key={s.userId || s.name} className="border-b last:border-0">
                  <td className="py-2 font-bold">{s.name}</td>
                  <td className="py-2">{s.orders}</td>
                  <td className="py-2">{fmt(s.sales)}</td>
                  <td className="py-2">{s.orders > 0 ? fmt(s.sales / s.orders) : '—'}</td>
                  <td className="py-2">{s.avgOrderMinutes == null ? '—' : fmt(s.avgOrderMinutes)}</td>
                  <td className="py-2">{s.avgRating == null ? '—' : `${fmt(s.avgRating)} ★ (${s.ratingsCount})`}</td>
                  <td className="py-2">{s.cancelledOrders}</td>
                  <td className="py-2">{s.voidItems}</td>
                  <td className="py-2">{fmt(s.discounts)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
</ItemGate>
      <p className="mt-2 text-[10px] text-muted">
        الأرقام خام وتُقرأ مع حجم العمل: الإلغاءات والخصومات تُقارن بعدد الطلبات، وزمن التنفيذ يتأثر بالوردية ونوع الطلب.  التقييم مرتبط بالموظف عبر الطلب المقيَّم فقط.
      </p>
    </Card>
  );
};

/* ───────────────────────── Customize panel ───────────────────────── */

export const CustomizePanel: React.FC<{
  store: DashboardLayoutStore;
  activeId: string;
  allowedIds: Set<DashboardWidgetId>;
  canSaveRoleTemplate: boolean;
  fromRole: boolean;
  onSelect: (id: string) => void;
  onChange: (layout: DashboardLayout) => void;
  onCreate: () => void;
  onDelete: (id: string) => void;
  onSetDefault: (id: string) => void;
  onSaveRole: () => void;
  onClose: () => void;
}> = ({ store, activeId, allowedIds, canSaveRoleTemplate, fromRole, onSelect, onChange, onCreate, onDelete, onSetDefault, onSaveRole, onClose }) => {
  const layout = store.layouts.find((l) => l.id === activeId) ?? store.layouts[0];
  const labels = new Map(DASHBOARD_WIDGETS.map((w) => [w.id, w.label]));
  const move = (id: DashboardWidgetId, dir: -1 | 1) => {
    const order = [...layout.order];
    const i = order.indexOf(id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= order.length) return;
    [order[i], order[j]] = [order[j], order[i]];
    onChange({ ...layout, order });
  };
  const toggle = (id: DashboardWidgetId) => {
    const hidden = layout.hidden.includes(id) ? layout.hidden.filter((h) => h !== id) : [...layout.hidden, id];
    onChange({ ...layout, hidden });
  };
  const toggleItem = (id: string) => {
    const cur = layout.hiddenItems ?? [];
    onChange({ ...layout, hiddenItems: cur.includes(id) ? cur.filter((h) => h !== id) : [...cur, id] });
  };
  const visibleOrder = layout.order.filter((id) => allowedIds.has(id));
  return (
    <Card className="space-y-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-extrabold">تخصيص لوحة التحكم</h3>
        <Button size="sm" variant="ghost" onClick={onClose}>إغلاق</Button>
      </div>
      {fromRole && <p className="text-[11px] text-muted">تستخدم حالياً تخطيط دورك الافتراضي؛ أي تعديل يُحفظ كتخطيط خاص بك.</p>}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[11px] font-bold text-muted">تخطيط جاهز حسب الدور:</span>
        {DASHBOARD_ROLE_PRESETS.map((p) => (
          <Button key={p.key} size="sm" variant="secondary" onClick={() => onChange({ ...layout, name: `تخطيط ${p.label}`, order: [...new Set([...p.order, ...layout.order])], hidden: [...p.hidden] })}>
            {p.label}
          </Button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <select className="rounded-lg border px-2 py-1.5 text-xs" value={layout.id} onChange={(e) => onSelect(e.target.value)} aria-label="اختيار التخطيط">
          {store.layouts.map((l) => <option key={l.id} value={l.id}>{l.name}{store.defaultId === l.id ? ' (افتراضي)' : ''}</option>)}
        </select>
        <input
          className="rounded-lg border px-2 py-1.5 text-xs"
          value={layout.name}
          maxLength={40}
          onChange={(e) => onChange({ ...layout, name: e.target.value })}
          aria-label="اسم التخطيط"
        />
        <Button size="sm" variant="secondary" onClick={onCreate}>تخطيط جديد</Button>
        <Button size="sm" variant="secondary" disabled={store.defaultId === layout.id} onClick={() => onSetDefault(layout.id)}>تعيين كافتراضي</Button>
        <Button size="sm" variant="ghost" disabled={store.layouts.length <= 1} onClick={() => onDelete(layout.id)}>حذف التخطيط</Button>
        {canSaveRoleTemplate && (
          <Button size="sm" variant="secondary" onClick={onSaveRole}><Save className="ml-1 h-3.5 w-3.5" />حفظ كتخطيط افتراضي للدور</Button>
        )}
      </div>
      <ul className="divide-y rounded-xl border">
        {visibleOrder.map((id, idx) => {
          const hidden = layout.hidden.includes(id);
          return (
            <li key={id} className="flex items-center justify-between gap-2 px-3 py-2">
              <span className="min-w-0 flex-1">
                <span className={`text-xs font-bold ${hidden ? 'text-muted line-through' : ''}`}>{labels.get(id)}</span>
                {DASHBOARD_ITEMS.some((it) => it.widget === id) && (
                  <span className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
                    {DASHBOARD_ITEMS.filter((it) => it.widget === id).map((it) => (
                      <label key={it.id} className="flex items-center gap-1 text-[11px]">
                        <input type="checkbox" checked={!(layout.hiddenItems ?? []).includes(it.id)} onChange={() => toggleItem(it.id)} />
                        {it.label}
                      </label>
                    ))}
                  </span>
                )}
              </span>
              <span className="flex items-center gap-1">
                <button type="button" className="rounded p-1 hover:bg-surface disabled:opacity-30" disabled={idx === 0} onClick={() => move(id, -1)} aria-label="تحريك لأعلى"><ChevronUp className="h-4 w-4" /></button>
                <button type="button" className="rounded p-1 hover:bg-surface disabled:opacity-30" disabled={idx === visibleOrder.length - 1} onClick={() => move(id, 1)} aria-label="تحريك لأسفل"><ChevronDown className="h-4 w-4" /></button>
                <button type="button" className="rounded p-1 hover:bg-surface" onClick={() => toggle(id)} aria-label={hidden ? 'إظهار' : 'إخفاء'}>
                  {hidden ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </span>
            </li>
          );
        })}
      </ul>
      <p className="text-[10px] text-muted">التعديلات تُحفظ تلقائياً لحسابك. لا تظهر هنا الأقسام التي لا تملك صلاحية عرضها.</p>
    </Card>
  );
};
