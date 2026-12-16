import * as React from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { restaurantSettingsRouted } from '../../../services/domains/restaurant/restaurantSettingsRouted';
import { VoidItemModal, type VoidItemSubmit } from '../shared/VoidItemModal';
import { useLocation, useSearchParams } from 'react-router-dom';
import { ChefHat, Play, CheckCircle2, BellRing, Ban, Volume2, VolumeX, Printer, HandHelping, PauseCircle, Maximize2, Moon, Sun } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Card } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { useToast } from '../../../components/ui/Toast';
import { LoadingState } from '../../../components/ui/StateViews';
import { RestaurantService } from '../../../services/domains/restaurant/RestaurantService';
import { RestaurantKitchenMetricsService, type RestaurantStationMetrics, type RestaurantChefMetrics, type RestaurantSlowestItem } from '../../../services/domains/restaurant/RestaurantKitchenMetricsService';
import { printKitchenTicketsByStation } from '../../../services/domains/restaurant/kitchenTicketPrinter';
import { orderTypeHeaderLines } from '../../../services/domains/restaurant/orderTypePrinting';
import { createRoutedRestaurantPrintFailureService } from '../../../services/domains/restaurant/restaurantOpsLanOps';
import { RestaurantMenuService } from '../../../services/domains/restaurant/RestaurantMenuService';
import {
  restaurantSettingsService,
  RestaurantSettingsService,
} from '../../../services/domains/restaurant/RestaurantSettingsService';
import type { RestaurantKdsHelpAlert } from '../../../services/domains/restaurant/RestaurantSettingsService';
import { subscribeRestaurantKdsUpdates } from '../../../services/domains/restaurant/restaurantEvents';
import { RESTAURANT_COURSE_LABELS, RESTAURANT_COURSES } from '../../../services/domains/restaurant/types';
import type { RestaurantKitchenStatus, RestaurantOrder, RestaurantOrderItem, RestaurantStation } from '../../../services/domains/restaurant/types';
import { SERVICE_MODE_LABELS, ALL_SERVICE_MODES, type OrderReadyStatus } from '../../../services/domains/restaurant/restaurantConstants';
import { OrderReadinessStrip } from './OrderReadinessStrip';
import { routeRestaurant } from '../../../services/domains/restaurant/restaurantLanOps';
import { hasLanSession, isLanClient, remoteQuery, subscribeLanChanged } from '../../../services/domains/lan/LanClientService';
import { SafeOfflineQueuedError } from '../../../services/domains/lan/safeOfflineQueue';
import { SafeOfflinePanel } from '../pos/SafeOfflinePanel';

const MODE_LABEL: Record<string, string> = SERVICE_MODE_LABELS;
const NEXT_ACTION: Record<RestaurantKitchenStatus, { label: string; to: RestaurantKitchenStatus; icon: React.ReactNode } | null> = {
  NEW: { label: 'بدء التحضير', to: 'PREPARING', icon: <Play size={14} /> },
  PREPARING: { label: 'جاهز', to: 'READY', icon: <CheckCircle2 size={14} /> },
  READY: { label: 'تم التسليم', to: 'SERVED', icon: <BellRing size={14} /> },
  SERVED: null,
  VOID: null,
};
const WARN_MINUTES = 10;
const LATE_MINUTES = 20;
/** 30-day station metrics are a slow-moving display: recompute at most every 2 minutes, not on every board refresh. */
const STATION_METRICS_REFRESH_MS = 2 * 60 * 1000;

type ColumnKey = 'NEW' | 'PREPARING' | 'READY' | 'LATE' | 'DONE';
const COLUMNS: Array<{ key: ColumnKey; label: string; tone: string }> = [
  { key: 'NEW', label: 'طلبات جديدة', tone: 'border-accent' },
  { key: 'PREPARING', label: 'قيد التحضير', tone: 'border-warning-border' },
  { key: 'READY', label: 'جاهزة', tone: 'border-success-border' },
  { key: 'LATE', label: 'متأخرة', tone: 'border-danger' },
  { key: 'DONE', label: 'مكتملة', tone: 'border-line' },
];

/** SQLite timestamps are UTC without a zone marker. */
const toMs = (iso: string) => {
  const t = Date.parse(iso.includes('T') ? iso : `${iso.replace(' ', 'T')}Z`);
  return Number.isFinite(t) ? t : Date.now();
};
const minutesSince = (iso: string) => Math.max(0, Math.floor((Date.now() - toMs(iso)) / 60000));
const timeOf = (iso: string) => new Date(toMs(iso)).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' });

interface Group { order: RestaurantOrder; items: RestaurantOrderItem[] }

interface KdsSnapshot {
  orders: RestaurantOrder[];
  stations: RestaurantStation[];
  prepByMenuItem: Record<string, number>;
  allergensByMenuItem?: Record<string, string>;
}

export const RestaurantKitchenPage: React.FC = () => {
  const toast = useToast();
  const [params] = useSearchParams();
  const standalone = useLocation().pathname.endsWith('/kds');
  const restaurant = useMemo(() => new RestaurantService(), []);
  const metricsService = useMemo(() => new RestaurantKitchenMetricsService(), []);
  const menuService = useMemo(() => new RestaurantMenuService(), []);
  const [prepByMenuItem, setPrepByMenuItem] = useState<Record<string, number>>({});
  const [allergensByMenuItem, setAllergensByMenuItem] = useState<Record<string, string>>({});
  const [chefMetrics, setChefMetrics] = useState<RestaurantChefMetrics[]>([]);
  const [slowestItems, setSlowestItems] = useState<RestaurantSlowestItem[]>([]);
  const printFailureService = useMemo(() => createRoutedRestaurantPrintFailureService(), []);
  const [nightMode, setNightMode] = useState<boolean>(() => { try { return localStorage.getItem('restaurant.kds.night.v1') === '1'; } catch { return false; } });
  /** Expected preparation minutes of an order = its slowest item (from the menu), or null when none is configured. */
  const expectedMinutes = (items: Array<{ menuItemId: string | null }>) => {
    const v = items.map((i) => (i.menuItemId ? prepByMenuItem[i.menuItemId] : 0) || 0);
    const m = Math.max(0, ...v);
    return m > 0 ? m : null;
  };
  const [loading, setLoading] = useState(true);
  const [orders, setOrders] = useState<RestaurantOrder[]>([]);
  const [stations, setStations] = useState<RestaurantStation[]>([]);
  const [stationMetrics, setStationMetrics] = useState<RestaurantStationMetrics[]>([]);
  const [metricsError, setMetricsError] = useState<string | null>(null);
  // ?station=<id> pins this screen to one station (barista screen, grill screen…)
  const [stationFilter, setStationFilter] = useState<string>(params.get('station') ?? 'ALL');
  const [soundOn, setSoundOn] = useState(true);
  const soundOnRef = useRef(soundOn);
  useEffect(() => { soundOnRef.current = soundOn; }, [soundOn]);
  const [voidItemId, setVoidItemId] = useState<string | null>(null);
  const [modeFilter, setModeFilter] = useState('ALL');
  const [expoMode, setExpoMode] = useState(false);
  const loadPostponed = (): Set<string> => {
    try {
      const doc = restaurantSettingsService.getJsonDoc<string[]>(RestaurantSettingsService.DOC_KEYS.kdsPostponed);
      if (Array.isArray(doc)) return new Set(doc);
    } catch { /* service unavailable — fall back to localStorage */ }
    try {
      const raw = localStorage.getItem('restaurant_kds_postponed_v1');
      return raw ? new Set(JSON.parse(raw) as string[]) : new Set();
    } catch {
      return new Set();
    }
  };
  const [postponed, setPostponed] = useState<Set<string>>(loadPostponed);
  const lastCount = useRef(0);
  const staticLoadedRef = useRef(false);
  const lastMetricsAtRef = useRef(0);
  const loadSeqRef = useRef(0);
  const loadInFlightRef = useRef(false);
  const queuedLoadRef = useRef<{ silent: boolean; forceStatic: boolean; forceMetrics: boolean } | null>(null);

  /** Grouped snapshot (orders + stations + prep times) in one trip; null when the Host cannot serve it. */
  const fetchKdsSnapshot = async (): Promise<KdsSnapshot | null> => {
    if (!isLanClient() || !hasLanSession()) return null;
    try {
      return await remoteQuery<KdsSnapshot>('restaurant.getKdsSnapshot');
    } catch {
      return null; // fall back to the local replica below
    }
  };

  /** Orders only — the hot path refreshed on every LAN/local change event. */
  const fetchOpenOrders = async (): Promise<RestaurantOrder[]> => {
    if (isLanClient() && hasLanSession()) {
      try {
        return await remoteQuery<RestaurantOrder[]>('restaurant.getOpenOrders');
      } catch { /* fall back to the local replica */ }
    }
    return restaurant.getOpenOrders();
  };

  const loadMetrics = (force = false) => {
    const now = Date.now();
    if (!force && lastMetricsAtRef.current > 0 && now - lastMetricsAtRef.current < STATION_METRICS_REFRESH_MS) return;
    lastMetricsAtRef.current = now;
    try {
      const from = new Date(now - 29 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
      setStationMetrics(metricsService.getStationMetrics(from));
      setMetricsError(null);
      try { setChefMetrics(metricsService.getChefMetrics(from)); } catch { setChefMetrics([]); }
      try { setSlowestItems(metricsService.getSlowestItems(5, from)); } catch { setSlowestItems([]); }
    } catch (error) {
      setMetricsError(error instanceof Error ? error.message : 'تعذر تحميل مؤشرات المحطات.');
    }
  };

  const loadOnce = async (silent = false, opts: { forceStatic?: boolean; forceMetrics?: boolean } = {}) => {
    const seq = ++loadSeqRef.current;
    const stale = () => seq !== loadSeqRef.current;
    if (!silent) setLoading(true);
    try {
      let open: RestaurantOrder[] | null = null;
      // Stations/prep times change rarely: load once at open (or on a
      // restaurant_menu change / manual refresh), not on every board refresh.
      if (opts.forceStatic || !staticLoadedRef.current) {
        const snapshot = await fetchKdsSnapshot();
        if (stale()) return;
        if (snapshot) {
          open = snapshot.orders;
          setStations(snapshot.stations);
          setPrepByMenuItem(snapshot.prepByMenuItem);
          setAllergensByMenuItem(snapshot.allergensByMenuItem ?? {});
        } else {
          setStations(menuService.getStations().filter((s) => s.isActive));
          try {
            const allMenu = menuService.getMenuItems({ includeHidden: true });
            setPrepByMenuItem(Object.fromEntries(allMenu.filter((m) => m.prepMinutes && m.prepMinutes > 0).map((m) => [m.id, m.prepMinutes as number])));
            setAllergensByMenuItem(Object.fromEntries(allMenu.filter((m) => (m.allergens?.trim().length ?? 0) > 0).map((m) => [m.id, m.allergens as string])));
          } catch { /* expected times are optional */ }
        }
        staticLoadedRef.current = true;
      }
      if (!open) {
        // On a LAN client the queue is read from the Host over a lightweight
        // JSON query (kilobytes) instead of waiting for the replica to land;
        // any failure falls back to the local replica read.
        open = await fetchOpenOrders();
        if (stale()) return;
      }
      setOrders(open);
      loadMetrics(Boolean(opts.forceMetrics || !silent));
      try { setPostponed(loadPostponed()); } catch { /* postponed flags are best-effort */ }
      const actionable = open.reduce((s, o) => s + o.items.filter((i) => i.kitchenStatus === 'NEW').length, 0);
      if (soundOnRef.current && actionable > lastCount.current && lastCount.current > 0) {
        try { const ctx = new AudioContext(); const o = ctx.createOscillator(); const g = ctx.createGain(); o.connect(g); g.connect(ctx.destination); o.frequency.value = 880; g.gain.value = 0.15; o.start(); o.stop(ctx.currentTime + 0.25); } catch { /* audio optional */ }
      }
      lastCount.current = actionable;
    } catch (e: any) {
      if (!silent && !stale()) toast.error('تعذر تحميل شاشة المطبخ', e?.message);
    } finally {
      if (!stale()) setLoading(false);
    }
  };

  /** Coalesces overlapping triggers (statement batches + changed events + poll) into one trailing load. */
  const load = async (silent = false, opts: { forceStatic?: boolean; forceMetrics?: boolean } = {}) => {
    if (loadInFlightRef.current) {
      const queued = queuedLoadRef.current ?? { silent, forceStatic: false, forceMetrics: false };
      queued.silent = queued.silent && silent;
      queued.forceStatic = queued.forceStatic || Boolean(opts.forceStatic);
      queued.forceMetrics = queued.forceMetrics || Boolean(opts.forceMetrics);
      queuedLoadRef.current = queued;
      return;
    }
    loadInFlightRef.current = true;
    try {
      await loadOnce(silent, opts);
    } finally {
      loadInFlightRef.current = false;
      const queued = queuedLoadRef.current;
      queuedLoadRef.current = null;
      if (queued) {
        void load(queued.silent, { forceStatic: queued.forceStatic, forceMetrics: queued.forceMetrics });
      }
    }
  };

  useEffect(() => {
    void load();
    // The 15 s interval is only a safety net now: same-device KDS events and
    // LAN change events refresh the board immediately with an orders-only read.
    const id = setInterval(() => { void load(true); }, 15000);
    const unsubLocal = subscribeRestaurantKdsUpdates(() => { void load(true); });
    const unsubLan = subscribeLanChanged((ev) => {
      if (ev.entity === 'restaurant_menu') {
        void load(true, { forceStatic: true });
      } else if (ev.type === 'stmts' || ev.entity === 'restaurant_order' || ev.entity === 'sales_invoice' || ev.type === 'connected') {
        // 'stmts' = a statement batch applied to the replica (host-local writes
        // broadcast only these); the orders read below goes to the Host anyway.
        void load(true, ev.type === 'connected' ? { forceStatic: true, forceMetrics: true } : {});
      }
    });
    return () => {
      clearInterval(id);
      unsubLocal();
      unsubLan();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setReadyStatus = async (order: RestaurantOrder, status: OrderReadyStatus) => {
    try {
      await routeRestaurant(restaurant, 'setOrderReadyStatus', order.id, status);
      toast.success(status === 'READY' ? `الطلب ${order.orderNumber} جاهز للاستلام` : status === 'HANDED_OVER' ? `تم تسليم الطلب ${order.orderNumber}` : 'تمت إعادة الطلب للتحضير');
      void load(true);
    } catch (e: any) {
      if (e instanceof SafeOfflineQueuedError) toast.success(e.message);
      else toast.error(e?.message);
    }
  };

  /** Column of one item. Late = not yet ready and waiting longer than LATE_MINUTES. */
  const columnOf = (order: RestaurantOrder, item: RestaurantOrderItem): ColumnKey | null => {
    if (item.kitchenStatus === 'VOID') return null;
    if (item.kitchenStatus === 'SERVED') return 'DONE';
    if (item.kitchenStatus === 'READY') return 'READY';
    if (minutesSince(order.createdAt) >= LATE_MINUTES) return 'LATE';
    return item.kitchenStatus;
  };

  /** Per column: items grouped by order number so staff see which items belong to the same customer. */
  const board = useMemo(() => {
    const result: Record<ColumnKey, Group[]> = { NEW: [], PREPARING: [], READY: [], LATE: [], DONE: [] };
    for (const order of orders) {
      if (modeFilter !== 'ALL' && order.serviceMode !== modeFilter) continue;
      const byCol = new Map<ColumnKey, RestaurantOrderItem[]>();
      for (const item of order.items) {
        if (stationFilter !== 'ALL' && item.stationId !== stationFilter) continue;
        const col = columnOf(order, item);
        if (!col) continue;
        if (!byCol.has(col)) byCol.set(col, []);
        byCol.get(col)!.push(item);
      }
      byCol.forEach((items, col) => result[col].push({ order, items: [...items].sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0)) }));
    }
    (Object.keys(result) as ColumnKey[]).forEach((k) => result[k].sort((a, b) =>
      Number(postponed.has(a.order.id)) - Number(postponed.has(b.order.id)) ||
      Math.max(0, ...b.items.map((i) => i.priority ?? 0)) - Math.max(0, ...a.items.map((i) => i.priority ?? 0)) || toMs(a.order.createdAt) - toMs(b.order.createdAt)));
    return result;
  }, [orders, stationFilter, modeFilter, postponed]);

  const act = async (itemId: string, to: RestaurantKitchenStatus, success: string) => {
    try { await routeRestaurant(restaurant, 'updateKitchenStatus', itemId, to); toast.success(success); void load(true); }
    catch (e: any) {
      if (e instanceof SafeOfflineQueuedError) toast.success(e.message);
      else {
        toast.error('تعذر تحديث الحالة', e?.message);
        // Ingredient stock-out at preparation start: alert the cashier/floor immediately.
        const msg = e instanceof Error ? e.message : '';
        if (/مخزون|مكونات|FIFO|غير كافٍ|لا يكفي|نقص/i.test(msg)) {
          const ord = orders.find((o) => o.items.some((i) => i.id === itemId));
          if (ord) void help({ order: ord, items: ord.items }, `نفاد مكونات عند بدء التحضير: ${msg}`);
        }
      }
    }
  };

  /** Advance every item of the group one step (start whole order / complete whole order). */
  const advanceGroup = async (g: Group, label: string) => {
    try {
      for (const i of g.items) {
        const next = NEXT_ACTION[i.kitchenStatus];
        if (next) await routeRestaurant(restaurant, 'updateKitchenStatus', i.id, next.to);
      }
      toast.success(`${label} — ${g.order.orderNumber}`);
    } catch (e: any) {
      if (e instanceof SafeOfflineQueuedError) toast.success(`${e.message} — ${g.order.orderNumber}`);
      else toast.error('تعذر تنفيذ العملية', e?.message);
    }
    void load(true);
  };

  const logEvent = async (order: RestaurantOrder, event: 'HELP' | 'POSTPONE' | 'PRINT') => {
    try { await routeRestaurant(restaurant, 'logKitchenEvent', order.id, event, stations.find((s) => s.id === stationFilter)?.name); } catch { /* best effort */ }
  };

  const postpone = (g: Group) => {
    setPostponed((prev) => {
      const n = new Set(prev);
      if (n.has(g.order.id)) n.delete(g.order.id); else n.add(g.order.id);
      const list = [...n];
      restaurantSettingsRouted.saveJsonDoc(
        RestaurantSettingsService.DOC_KEYS.kdsPostponed, list,
        RestaurantSettingsService.DOC_WRITE_PERMISSIONS.staff
      ).then(() => { try { localStorage.removeItem('restaurant_kds_postponed_v1'); } catch { /* ignore */ } })
        .catch(() => { try { localStorage.setItem('restaurant_kds_postponed_v1', JSON.stringify(list)); } catch { /* storage optional */ } });
      return n;
    });
    logEvent(g.order, 'POSTPONE');
  };

  const help = (g: Group, reason?: string) => {
    logEvent(g.order, 'HELP');
    try {
      const stationName = stations.find((s) => s.id === stationFilter)?.name ?? 'المطبخ';
      const payload: RestaurantKdsHelpAlert = { orderId: g.order.id, orderNumber: g.order.orderNumber, station: stationName, at: new Date().toISOString(), reason };
      restaurantSettingsRouted.saveJsonDoc(
        RestaurantSettingsService.DOC_KEYS.kdsHelpAlert, payload,
        RestaurantSettingsService.DOC_WRITE_PERMISSIONS.staff
      ).then(() => { try { localStorage.removeItem('restaurant_kds_help_alert_v1'); } catch { /* ignore */ } })
        .catch(() => { try { localStorage.setItem('restaurant_kds_help_alert_v1', JSON.stringify(payload)); } catch { /* storage optional */ } });
      if (typeof BroadcastChannel !== 'undefined') {
        const ch = new BroadcastChannel('restaurant_kds_alerts');
        ch.postMessage({ type: 'HELP', ...payload });
        ch.close();
      }
    } catch { /* best effort */ }
    toast.success(`تم إرسال طلب مساعدة للطلب ${g.order.orderNumber}`);
  };

  /** Reprint through each station's configured printer (same routing/failure recording as POS). */
  const printTicket = async (g: Group) => {
    logEvent(g.order, 'PRINT');
    try {
      const result = await printKitchenTicketsByStation({
        orderNumber: g.order.orderNumber,
        serviceMode: g.order.serviceMode,
        tableName: g.order.tableLabel ?? (g.order.tableNumber != null ? `طاولة ${g.order.tableNumber}` : null),
        headerLines: orderTypeHeaderLines(g.order),
        items: g.items.map((i) => ({
          productName: i.productName,
          quantity: i.quantity,
          kitchenStationId: i.stationId,
          seatNumber: i.seatNo,
          notes: i.notes,
          modifiers: i.modifiers.map((m) => m.name),
          exclusions: (i.exclusions ?? []).map((x) => x.name),
          priority: i.priority,
          course: i.course ? RESTAURANT_COURSE_LABELS[i.course] : null,
          groupLabel: i.groupLabel,
        })),
        stations,
      });
      for (const f of result.failed) {
        void printFailureService.record(f.stationName, f.error).catch(() => { /* alerting must never block printing */ });
      }
      if (result.failed.length > 0) {
        toast.error('تعذرت طباعة بعض التذاكر', result.failed.map((f) => `${f.stationName}: ${f.error}`).join('؛ '));
        if (result.printed === 0) printTicketWindow(g);
        return;
      }
      if (result.printed > 0) { toast.success(`طُبعت تذكرة ${g.order.orderNumber}`); return; }
      // No direct printer available on this device (web): browser print fallback.
      printTicketWindow(g);
    } catch {
      printTicketWindow(g);
    }
  };

  const printTicketWindow = (g: Group) => {
    const w = window.open('', '_blank', 'width=320,height=600');
    if (!w) { toast.error('تعذر فتح نافذة الطباعة'); return; }
    const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
    w.document.write(`<html dir="rtl"><body style="font-family:sans-serif;font-size:14px"><h3>${esc(g.order.orderNumber)} — ${MODE_LABEL[g.order.serviceMode]}${g.order.tableNumber ? ` — ط${g.order.tableNumber}` : ''}</h3><div>${timeOf(g.order.createdAt)}</div><hr/>${
      g.items.map((i) => `<div><b>${esc(i.productName)} ×${i.quantity}</b>${i.stationName ? ` <small>[${esc(i.stationName)}]</small>` : ''}${i.modifiers.length ? `<br/>+ ${esc(i.modifiers.map((m) => m.name).join('، '))}` : ''}${(i.exclusions ?? []).length ? `<br/><b>بدون: ${esc(i.exclusions.map((x) => x.name).join('، '))}</b>` : ''}${i.notes ? `<br/>ملاحظة: ${esc(i.notes)}` : ''}</div><br/>`).join('')
    }</body></html>`);
    w.document.close(); w.focus(); w.print(); w.close();
  };

  const submitVoid = async (v: VoidItemSubmit) => {
    const id = voidItemId;
    if (!id) return;
    await routeRestaurant(restaurant, 'voidOrderItem', id, v.reason || undefined, { reasonCode: v.reasonCode, approvalId: v.approvalId });
    toast.success('تم إلغاء البند');
    void load(true);
  };

  if (loading) return <LoadingState />;

  const totalActive = COLUMNS.filter((c) => c.key !== 'DONE').reduce((s, c) => s + board[c.key].length, 0);

  return (
    <div className={`${nightMode ? 'dark ' : ''}space-y-4 p-4`} dir="rtl" style={nightMode ? { backgroundColor: 'var(--cerami-canvas)', minHeight: '100%' } : undefined}>
      <PageHeader
        title="شاشة المطبخ"
        description="الطلبات مجمّعة برقم الطلب وموزعة حسب المحطة — بدون أسعار. يتحدث فور وصول طلبات جديدة (وكل 15 ثانية كاحتياطي)"
        actions={
          <div className="flex items-center gap-2">
            {!standalone && (
              <Button variant="ghost" size="sm" title="فتح كشاشة مستقلة" leadingIcon={<Maximize2 size={16} />}
                onClick={() => window.open(`#/restaurant/kds${stationFilter !== 'ALL' ? `?station=${stationFilter}` : ''}`, '_blank')}>
                شاشة مستقلة
              </Button>
            )}
            <Button variant="ghost" size="sm" iconOnly title="ملء الشاشة" leadingIcon={<Maximize2 size={16} />}
              onClick={() => { void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()); }} />
            <Button variant="ghost" size="sm" iconOnly leadingIcon={soundOn ? <Volume2 size={16} /> : <VolumeX size={16} />} onClick={() => setSoundOn((s) => !s)} />
            <Button
              variant="ghost" size="sm" iconOnly title={nightMode ? 'الوضع النهاري' : 'الوضع الليلي'}
              leadingIcon={nightMode ? <Sun size={16} /> : <Moon size={16} />}
              onClick={() => { setNightMode((v) => { const next = !v; try { localStorage.setItem('restaurant.kds.night.v1', next ? '1' : '0'); } catch { /* device-local */ } return next; }); }}
            />
            <Button variant="secondary" size="sm" onClick={() => { void load(false, { forceStatic: true, forceMetrics: true }); }}>تحديث</Button>
          </div>
        }
      />

      <SafeOfflinePanel />

      <div className="flex flex-wrap gap-2">
        <button onClick={() => setStationFilter('ALL')} className={`rounded-full px-3 py-1 text-xs border ${stationFilter === 'ALL' ? 'bg-[var(--cerami-primary)] text-white' : 'bg-white'}`}>كل المحطات</button>
        {stations.map((s) => (
          <button key={s.id} onClick={() => setStationFilter(s.id)} className={`rounded-full px-3 py-1 text-xs border ${stationFilter === s.id ? 'bg-[var(--cerami-primary)] text-white' : 'bg-white'}`}>{s.name}</button>
        ))}
        <span className="mx-2 border-s" />
        {['ALL', ...ALL_SERVICE_MODES].map((m) => (
          <button key={m} onClick={() => setModeFilter(m)} className={`rounded-full px-3 py-1 text-xs border ${modeFilter === m ? 'bg-ink text-white' : 'bg-white'}`}>
            {m === 'ALL' ? 'كل الأنماط' : MODE_LABEL[m]}
          </button>
        ))}
        <span className="mx-2 border-s" />
        <button
          type="button"
          onClick={() => setExpoMode((v) => !v)}
          className={`rounded-full px-3 py-1 text-xs font-bold border transition ${expoMode ? 'border-primary bg-primary text-white' : 'border-line bg-white text-ink'}`}
        >
          {expoMode ? '✓ شاشة التجميع (Expo)' : 'شاشة التجميع (Expo)'}
        </button>
      </div>

      {/* All-Day / Item Summary */}
      {(() => {
        const totals = new Map<string, number>();
        for (const o of orders) {
          if (modeFilter !== 'ALL' && o.serviceMode !== modeFilter) continue;
          for (const item of o.items ?? []) {
            if (item.kitchenStatus !== 'NEW' && item.kitchenStatus !== 'PREPARING') continue;
            if (stationFilter !== 'ALL' && item.stationId !== stationFilter) continue;
            totals.set(item.productName, (totals.get(item.productName) ?? 0) + item.quantity);
          }
        }
        if (totals.size === 0) return null;
        return (
          <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-line bg-white px-3 py-2 text-xs">
            <span className="font-bold text-[var(--cerami-muted)]">ملخص التحضير (All-Day):</span>
            {Array.from(totals.entries())
              .sort((a, b) => b[1] - a[1])
              .map(([name, qty]) => (
                <span key={name} className="rounded-lg bg-[var(--cerami-surface-2)] px-2 py-0.5 font-bold">
                  {name} <span className="text-primary">×{qty}</span>
                </span>
              ))}
          </div>
        );
      })()}

      <Card className="p-3">
        <div className="mb-2 flex items-center justify-between gap-2">
          <h3 className="text-sm font-bold">أداء محطات المطبخ — آخر 30 يومًا</h3>
          <span className="text-[10px] text-muted">وقت التحضير من بدء التحضير إلى الجاهزية؛ الأخطاء محسوبة من أسباب الإلغاء التي تحتوي «خطأ».</span>
        </div>
        {metricsError ? (
          <p className="text-xs text-danger">{metricsError}</p>
        ) : (
          <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
            {stationMetrics
              .filter((metric) => stationFilter === 'ALL' || metric.stationId === stationFilter)
              .map((metric) => (
                <div key={metric.stationId} className="rounded-lg border border-line bg-surface-muted/30 p-2">
                  <div className="mb-1 font-bold">{metric.stationName}</div>
                  <div className="grid grid-cols-2 gap-x-2 gap-y-1 text-[11px]">
                    <span className="text-muted">أصناف</span><span>{metric.totalItems}</span>
                    <span className="text-muted">متوسط التحضير</span><span>{metric.avgPrepMinutes == null ? '—' : `${metric.avgPrepMinutes} د`}</span>
                    <span className="text-muted">متأخرة الآن</span><span className={metric.lateItems ? 'text-danger' : ''}>{metric.lateItems}</span>
                    <span className="text-muted">ملغاة</span><span>{metric.voidItems}</span>
                    <span className="text-muted">أخطاء مسجلة</span><span>{metric.recordedErrorItems} ({metric.recordedErrorRatePct}%)</span>
                  </div>
                </div>
              ))}
            {stationMetrics.length === 0 && <p className="text-xs text-muted">لا توجد محطات نشطة أو بيانات لهذه الفترة.</p>}
          </div>
        )}
      </Card>

      {(chefMetrics.length > 0 || slowestItems.length > 0) && (
        <Card className="p-3">
          <div className="flex flex-wrap gap-x-6 gap-y-2 text-xs">
            {chefMetrics.length > 0 && (
              <div>
                <span className="font-bold">أداء الشيفات (30 يومًا): </span>
                {chefMetrics.slice(0, 5).map((c) => (
                  <span key={c.userId} className="me-2 rounded-full bg-surface-muted px-2 py-0.5 font-bold">
                    {c.userName}: {c.completedItems} صنف{c.avgPrepMinutes != null ? ` · متوسط ${c.avgPrepMinutes} د` : ''}{c.voidItems > 0 ? ` · ملغاة ${c.voidItems}` : ''}
                  </span>
                ))}
              </div>
            )}
            {slowestItems.length > 0 && (
              <div>
                <span className="font-bold">أبطأ الأصناف تحضيرًا: </span>
                {slowestItems.map((i) => (
                  <span key={i.productId} className="me-2 rounded-full bg-warning-soft px-2 py-0.5 font-bold text-warning">
                    {i.productName}: {i.avgPrepMinutes} د ({i.completedItems})
                  </span>
                ))}
              </div>
            )}
          </div>
        </Card>
      )}

      {expoMode ? (
        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {orders
            .filter((o) => modeFilter === 'ALL' || o.serviceMode === modeFilter)
            .map((order) => {
              const activeItems = order.items.filter((i) => i.kitchenStatus !== 'VOID');
              if (activeItems.length === 0) return null;
              const readyCount = activeItems.filter((i) => i.kitchenStatus === 'READY' || i.kitchenStatus === 'SERVED').length;
              const allReady = activeItems.every((i) => i.kitchenStatus === 'READY' || i.kitchenStatus === 'SERVED');
              const mins = minutesSince(order.createdAt);
              const slaTone = mins >= LATE_MINUTES ? 'border-2 border-danger bg-danger/10' : mins >= WARN_MINUTES ? 'border-2 border-warning bg-warning/10' : '';
              return (
                <Card key={`expo-${order.id}`} className={`p-3 ${slaTone}`}>
                  <div className="mb-2 flex items-center justify-between border-b border-line pb-2">
                    <div>
                      <div className="font-bold">{order.orderNumber}</div>
                      <div className="text-[11px] text-[var(--cerami-muted)]">
                        {MODE_LABEL[order.serviceMode]}{order.tableNumber ? ` — ط${order.tableNumber}` : ''} · {mins} د
                      </div>
                    </div>
                    <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${allReady ? 'bg-success/20 text-success' : 'bg-warning/20 text-warning'}`}>
                      جاهز {readyCount}/{activeItems.length}
                    </span>
                  </div>
                  <OrderReadinessStrip order={order} onSet={(st) => void setReadyStatus(order, st)} />
                  <div className="space-y-1.5 text-xs">
                    {activeItems.map((item) => (
                      <div key={item.id} className="flex items-center justify-between gap-2 rounded-lg bg-surface-2 px-2 py-1">
                        <span className="font-semibold">
                          {item.productName} ×{item.quantity}
                          {item.stationName && <span className="ms-1 text-[10px] text-[var(--cerami-muted)]">[{item.stationName}]</span>}
                        </span>
                        <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                          item.kitchenStatus === 'READY' || item.kitchenStatus === 'SERVED'
                            ? 'bg-success/20 text-success'
                            : item.kitchenStatus === 'PREPARING'
                              ? 'bg-warning/20 text-warning'
                              : 'bg-accent-soft text-accent-text'
                        }`}>
                          {item.kitchenStatus === 'NEW' ? 'جديد' : item.kitchenStatus === 'PREPARING' ? 'تحضير' : item.kitchenStatus === 'READY' ? 'جاهز' : 'سُلِّم'}
                        </span>
                      </div>
                    ))}
                  </div>
                  {allReady && activeItems.some((i) => i.kitchenStatus === 'READY') && (
                    <Button
                      variant="primary"
                      size="sm"
                      className="mt-3 w-full"
                      onClick={async () => {
                        for (const i of activeItems.filter((x) => x.kitchenStatus === 'READY')) await routeRestaurant(restaurant, 'updateKitchenStatus', i.id, 'SERVED');
                        toast.success(`تم تسليم الطلب ${order.orderNumber} بالكامل`);
                        void load(true);
                      }}
                    >
                      تسليم الطلب بالكامل (Bump)
                    </Button>
                  )}
                </Card>
              );
            })}
        </div>
      ) : totalActive === 0 && board.DONE.length === 0 ? (
        <Card className="p-12 text-center text-[var(--cerami-muted)]">
          <ChefHat className="mx-auto mb-3 opacity-40" size={48} />
          لا توجد طلبات قيد التحضير — المطبخ واضح
        </Card>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-5">
          {COLUMNS.map((col) => (
            <div key={col.key} className={`rounded-xl border-t-4 bg-[var(--cerami-surface-2)] p-2 ${col.tone}`}>
              <h3 className="mb-2 flex items-center justify-between text-sm font-bold">
                {col.label}
                <span className="rounded-full bg-white px-2 py-0.5 text-xs">{board[col.key].length}</span>
              </h3>
              <div className="space-y-2">
                {board[col.key].map((g) => {
                  const mins = minutesSince(g.order.createdAt);
                  const isPostponed = postponed.has(g.order.id);
                  const advanceable = g.items.filter((i) => NEXT_ACTION[i.kitchenStatus]);
                  const slaTone = col.key !== 'DONE'
                    ? mins >= LATE_MINUTES
                      ? 'border-2 border-danger bg-danger/10'
                      : mins >= WARN_MINUTES
                        ? 'border-2 border-warning bg-warning/10'
                        : ''
                    : '';
                  return (
                    <Card key={`${col.key}-${g.order.id}`} className={`p-2 ${slaTone} ${isPostponed ? 'opacity-60' : ''}`}>
                      <div className="flex items-start justify-between gap-1">
                        <div>
                          <div className="font-bold">{g.order.orderNumber}
                            {g.order.channel === 'QR' && <span className="ms-1 rounded bg-accent-soft px-1 text-[10px] font-bold text-accent-text">QR</span>}
                            {isPostponed && <span className="ms-1 rounded bg-warning-soft px-1 text-[10px] font-bold text-warning">مؤجل</span>}
                          </div>
                          <div className="text-[11px] text-[var(--cerami-muted)]">
                            {MODE_LABEL[g.order.serviceMode]}{g.order.tableNumber ? ` — ط${g.order.tableNumber}` : ''} · وصل {timeOf(g.order.createdAt)}
                          </div>
                          <div className={`text-[11px] ${mins >= LATE_MINUTES ? 'font-bold text-danger' : mins >= 10 ? 'text-warning' : 'text-success'}`}>
                            انتظار {mins} د
                          </div>
                          {(() => {
                            const exp = expectedMinutes(g.items);
                            if (exp == null) return null;
                            const over = col.key !== 'DONE' && col.key !== 'READY' && mins > exp;
                            return <div className={`text-[11px] ${over ? 'font-bold text-danger' : 'text-[var(--cerami-muted)]'}`}>المتوقع {exp} د{over ? ` — تجاوز بـ ${mins - exp} د` : ''}</div>;
                          })()}
                          <OrderReadinessStrip order={g.order} onSet={(st) => void setReadyStatus(g.order, st)} />
                        </div>
                      </div>

                      <div className="mt-2 space-y-1.5">
                        {[...g.items].sort((a, b) =>
                          (a.course ? RESTAURANT_COURSES.indexOf(a.course) : 99) - (b.course ? RESTAURANT_COURSES.indexOf(b.course) : 99)
                          || (b.priority ?? 0) - (a.priority ?? 0)).map((item) => {
                          const next = NEXT_ACTION[item.kitchenStatus];
                          return (
                            <div key={item.id} className="rounded-lg bg-[var(--cerami-surface-2)] p-1.5 text-sm">
                              <div className="flex items-start justify-between gap-1">
                                <div className="font-semibold">{item.priority ? <span className="me-1 rounded bg-danger px-1 text-[10px] font-black text-white">عاجل</span> : null}{item.productName} ×{item.quantity}{item.course ? <span className="ms-1 rounded bg-white px-1 text-[10px] font-bold">{RESTAURANT_COURSE_LABELS[item.course]}</span> : null}{item.groupLabel ? <span className="ms-1 rounded bg-primary/10 px-1 text-[10px] font-bold text-primary">{item.groupLabel}</span> : null}</div>
                                {item.stationName && <span className="rounded bg-white px-1 text-[10px]">{item.stationName}</span>}
                              </div>
                              {item.modifiers.length > 0 && <div className="text-xs text-[var(--cerami-muted)]">+ {item.modifiers.map((m) => m.name).join('، ')}</div>}
                              {(item.exclusions ?? []).length > 0 && <div className="text-xs font-black text-danger">⛔ بدون: {(item.exclusions ?? []).map((x) => x.name).join('، ')}</div>}
                              {item.menuItemId && allergensByMenuItem[item.menuItemId] && (
                                <div className="text-xs font-black text-danger">⚠ حساسية: {allergensByMenuItem[item.menuItemId]}</div>
                              )}
                              {item.notes && <div className="text-xs font-medium text-warning">ملاحظة: {item.notes}</div>}
                              {item.seatNo != null && <div className="text-[11px] text-[var(--cerami-muted)]">مقعد {item.seatNo}</div>}
                              {col.key === 'DONE' && item.kitchenStatus === 'SERVED' && (
                                <div className="mt-1">
                                  <Button size="sm" variant="ghost" leadingIcon={<BellRing size={13} />}
                                    onClick={() => act(item.id, 'READY', 'تم استرجاع الصنف للشاشة')}>
                                    استرجاع (Recall)
                                  </Button>
                                </div>
                              )}
                              {col.key !== 'DONE' && (
                                <div className="mt-1 flex flex-wrap gap-1">
                                  {next && (
                                    <Button size="sm" variant={item.kitchenStatus === 'NEW' ? 'primary' : 'success'} leadingIcon={next.icon}
                                      onClick={() => act(item.id, next.to, `تم: ${next.label}`)}>
                                      {item.kitchenStatus === 'PREPARING' ? 'عنصر جاهز' : next.label}
                                    </Button>
                                  )}
                                  {item.kitchenStatus === 'READY' && (
                                    <Button size="sm" variant="ghost" iconOnly title="إعادة للتحضير" leadingIcon={<BellRing size={13} />}
                                      onClick={() => act(item.id, 'PREPARING', 'أُعيد الصنف للتحضير')} />
                                  )}
                                  <Button size="sm" variant="ghost" iconOnly title="إلغاء العنصر" className="text-danger" leadingIcon={<Ban size={13} />}
                                    onClick={() => setVoidItemId(item.id)} />
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>

                      {col.key !== 'DONE' && (() => {
                        const newCourses = RESTAURANT_COURSES.filter((c) => g.items.some((i) => i.course === c && i.kitchenStatus === 'NEW'));
                        if (newCourses.length === 0) return null;
                        return (
                          <div className="mt-2 flex flex-wrap items-center gap-1">
                            <span className="text-[11px] font-bold text-muted">مراحل قادمة:</span>
                            {newCourses.map((c) => (
                              <Button
                                key={c} size="sm" variant="secondary" leadingIcon={<Play size={12} />}
                                onClick={async () => {
                                  try {
                                    for (const i of g.items.filter((x) => x.course === c && x.kitchenStatus === 'NEW')) {
                                      await routeRestaurant(restaurant, 'updateKitchenStatus', i.id, 'PREPARING');
                                    }
                                    toast.success(`بدأت مرحلة ${RESTAURANT_COURSE_LABELS[c]} — ${g.order.orderNumber}`);
                                  } catch (e: any) {
                                    if (e instanceof SafeOfflineQueuedError) toast.success(e.message);
                                    else toast.error('تعذر بدء المرحلة', e?.message);
                                  }
                                  void load(true);
                                }}
                              >
                                بدء {RESTAURANT_COURSE_LABELS[c]}
                              </Button>
                            ))}
                          </div>
                        );
                      })()}

                      {col.key !== 'DONE' && (
                        <div className="mt-2 flex flex-wrap gap-1 border-t pt-2">
                          {advanceable.length > 1 && (
                            <Button size="sm" variant="secondary" onClick={() => advanceGroup(g, col.key === 'NEW' ? 'بدء تحضير الطلب' : 'تقدّم الطلب')}>
                              {col.key === 'NEW' ? 'بدء الكل' : col.key === 'READY' ? 'تسليم الكل' : 'إكمال الطلب'}
                            </Button>
                          )}
                          <Button size="sm" variant="ghost" iconOnly title={isPostponed ? 'إلغاء التأجيل' : 'تأجيل الطلب'} leadingIcon={<PauseCircle size={14} />} onClick={() => postpone(g)} />
                          <Button size="sm" variant="ghost" iconOnly title="طلب مساعدة" leadingIcon={<HandHelping size={14} />} onClick={() => help(g)} />
                          <Button size="sm" variant="ghost" iconOnly title="طباعة تذكرة المطبخ" leadingIcon={<Printer size={14} />} onClick={() => printTicket(g)} />
                        </div>
                      )}
                    </Card>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
      <VoidItemModal open={!!voidItemId} onClose={() => setVoidItemId(null)} onSubmit={submitVoid} />
    </div>
  );
};
