import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Armchair, UtensilsCrossed, Sparkles, Printer, CalendarCheck, ArrowLeftRight, Clock3, LayoutGrid, Move, Trash2, Save } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Card } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { Modal } from '../../../components/ui/Modal';
import { FormField } from '../../../components/ui/FormField';
import { useToast } from '../../../components/ui/Toast';
import { LoadingState } from '../../../components/ui/StateViews';
import { usePermission } from '../../../hooks/domains/auth/usePermission';
import { RestaurantService } from '../../../services/domains/restaurant/RestaurantService';
import type { RestaurantOrder, RestaurantReservation, RestaurantSection, RestaurantTable } from '../../../services/domains/restaurant/types';
import { formatMoney } from '../../../utils/money';
import { localDateString } from '../../../utils/shared/date';
import { RestaurantExportBar } from '../shared/RestaurantExportBar';
import { AutoRefreshToggle } from '../shared/AutoRefreshToggle';
import { useAutoRefresh } from '../shared/useAutoRefresh';
import { fetchRestaurantRead, routeRestaurant } from '../../../services/domains/restaurant/restaurantLanOps';
import { getLanClientSnapshot, subscribeLanClient } from '../../../services/domains/lan/LanClientService';
import {
  FLOOR_DECOR_DEFAULTS, FLOOR_DECOR_LABEL, loadFloorLayout, saveFloorLayout, loadTableRules, mergeViolation,
  type FloorDecor, type FloorDecorKind, type FloorLayoutDoc,
} from '../../../services/domains/restaurant/restaurantFloorRules';

type Filter = 'ALL' | 'FREE' | 'OCCUPIED' | 'CLEANING' | 'BILL' | 'CLOSED' | 'MANAGER';

const STATUS_LABEL: Record<Filter, string> = {
  ALL: 'الكل', FREE: 'فارغة', OCCUPIED: 'مشغولة', CLEANING: 'للتنظيف', BILL: 'طلبت الحساب', CLOSED: 'مغلقة', MANAGER: 'تحتاج مدير',
};

/** Elapsed time since `iso` in Arabic, e.g. "1 س 05 د". SQLite timestamps are UTC. */
function elapsed(iso: string, now: number): string {
  const ts = Date.parse(iso.includes('T') ? iso : `${iso.replace(' ', 'T')}Z`);
  if (!Number.isFinite(ts)) return '';
  const mins = Math.max(0, Math.floor((now - ts) / 60000));
  const h = Math.floor(mins / 60);
  return h ? `${h} س ${String(mins % 60).padStart(2, '0')} د` : `${mins} د`;
}

export const RestaurantFloorPage: React.FC = () => {
  const navigate = useNavigate();
  const toast = useToast();
  const service = useMemo(() => new RestaurantService(), []);
  const [loading, setLoading] = useState(true);
  const [tables, setTables] = useState<RestaurantTable[]>([]);
  const [sections, setSections] = useState<RestaurantSection[]>([]);
  const [orders, setOrders] = useState<RestaurantOrder[]>([]);
  const [reservations, setReservations] = useState<RestaurantReservation[]>([]);
  const [sectionFilter, setSectionFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<Filter>('ALL');
  const [now, setNow] = useState(() => Date.now());
  const [transferFrom, setTransferFrom] = useState<RestaurantTable | null>(null);
  const [transferTo, setTransferTo] = useState('');

  const can = usePermission();
  const canManageLayout = can('restaurant.manage');
  const [viewMode, setViewMode] = useState<'GRID' | 'MAP'>('GRID');
  const [positions, setPositions] = useState<Record<string, { x: number; y: number }>>({});
  const canvasRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const dragRef = useRef<{
    id: string; pointerId: number; startX: number; startY: number;
    originX: number; originY: number; started: boolean; lastX: number; lastY: number;
  } | null>(null);
  const lastLanSyncAt = useRef<string | null>(null);

  // ── Layout editor (aisles / service zones / walls / labels) ──
  const [editMode, setEditMode] = useState(false);
  const [snap, setSnap] = useState(true);
  const [layout, setLayout] = useState<FloorLayoutDoc>(() => loadFloorLayout());
  const [layoutDirty, setLayoutDirty] = useState(false);
  const [selDecor, setSelDecor] = useState<{ section: string; id: string } | null>(null);
  const tableRules = useMemo(() => loadTableRules(), [tables.length]);
  const decorDrag = useRef<{ section: string; id: string; pointerId: number; sx: number; sy: number; ox: number; oy: number } | null>(null);
  const snapPct = (v: number) => (snap ? Math.round(v / 2.5) * 2.5 : v);

  const updateDecor = (section: string, id: string, patch: Partial<FloorDecor>) => {
    setLayout((l) => ({ ...l, [section]: (l[section] ?? []).map((d) => (d.id === id ? { ...d, ...patch } : d)) }));
    setLayoutDirty(true);
  };
  const addDecor = (section: string, kind: FloorDecorKind) => {
    const id = `fd_${Math.random().toString(36).slice(2, 9)}`;
    setLayout((l) => ({ ...l, [section]: [...(l[section] ?? []), { id, ...FLOOR_DECOR_DEFAULTS[kind] }] }));
    setSelDecor({ section, id });
    setLayoutDirty(true);
  };
  const removeDecor = (section: string, id: string) => {
    setLayout((l) => ({ ...l, [section]: (l[section] ?? []).filter((d) => d.id !== id) }));
    setSelDecor(null);
    setLayoutDirty(true);
  };
  const persistLayout = async () => {
    try { await saveFloorLayout(layout); setLayoutDirty(false); toast.success('تم حفظ تخطيط الصالة'); }
    catch (e: any) { toast.error('تعذر حفظ التخطيط', e?.message); }
  };
  const beginDecorDrag = (e: React.PointerEvent<HTMLDivElement>, section: string, d: FloorDecor) => {
    if (!editMode) return;
    e.stopPropagation();
    setSelDecor({ section, id: d.id });
    decorDrag.current = { section, id: d.id, pointerId: e.pointerId, sx: e.clientX, sy: e.clientY, ox: d.x, oy: d.y };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const moveDecorDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = decorDrag.current;
    if (!d) return;
    const canvas = canvasRefs.current[d.section];
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    updateDecor(d.section, d.id, {
      x: Math.min(100, Math.max(0, snapPct(d.ox + ((e.clientX - d.sx) / rect.width) * 100))),
      y: Math.min(100, Math.max(0, snapPct(d.oy + ((e.clientY - d.sy) / rect.height) * 100))),
    });
  };
  const endDecorDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (decorDrag.current && e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    decorDrag.current = null;
  };

  const MAP_PADDING = 5;
  const defaultPos = (index: number) => ({
    x: 10 + (index % 4) * 22,
    y: 14 + Math.floor(index / 4) * 22,
  });
  const clampPct = (v: number) => Math.min(100 - MAP_PADDING, Math.max(MAP_PADDING, v));

  const beginDrag = (e: React.PointerEvent<HTMLDivElement>, t: RestaurantTable) => {
    const canvas = canvasRefs.current[t.sectionName ?? 'بدون قسم'];
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const elRect = e.currentTarget.getBoundingClientRect();
    const originX = ((elRect.left + elRect.width / 2 - rect.left) / rect.width) * 100;
    const originY = ((elRect.top + elRect.height / 2 - rect.top) / rect.height) * 100;
    dragRef.current = {
      id: t.id, pointerId: e.pointerId, startX: e.clientX, startY: e.clientY,
      originX, originY, started: false, lastX: originX, lastY: originY,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const moveDrag = (e: React.PointerEvent<HTMLDivElement>, t: RestaurantTable) => {
    const d = dragRef.current;
    if (!d || d.id !== t.id || !canManageLayout || !editMode) return;
    const canvas = canvasRefs.current[t.sectionName ?? 'بدون قسم'];
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    if (!d.started && Math.hypot(dx, dy) < 4) return;
    d.started = true;
    const x = clampPct(snapPct(d.originX + (dx / rect.width) * 100));
    const y = clampPct(snapPct(d.originY + (dy / rect.height) * 100));
    d.lastX = x;
    d.lastY = y;
    setPositions((p) => ({ ...p, [t.id]: { x, y } }));
  };

  const endDrag = async (e: React.PointerEvent<HTMLDivElement>, t: RestaurantTable) => {
    const d = dragRef.current;
    if (!d || d.id !== t.id) return;
    dragRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    if (!d.started) { setDetail(t); return; }
    try {
      await routeRestaurant(service, 'updateTablePosition', t.id, d.lastX, d.lastY);
      toast.success(`تم حفظ موقع ${t.label ?? `طاولة ${t.tableNumber}`}`);
      setPositions((p) => ({ ...p, [t.id]: { x: d.lastX, y: d.lastY } }));
    } catch (err: any) {
      toast.error('تعذر حفظ موقع الطاولة', err?.message);
      load();
    }
  };

const RESERVATION_LEAD_MINUTES = 30;

const isReservationSoon = (res: RestaurantReservation | undefined, nowMs: number): boolean => {
  if (!res?.reservationTime) return false;
  const [hh, mm] = res.reservationTime.split(':').map(Number);
  if (!Number.isFinite(hh) || !Number.isFinite(mm)) return false;
  const target = new Date(nowMs);
  target.setHours(hh, mm, 0, 0);
  const diffMin = (target.getTime() - nowMs) / 60000;
  return diffMin >= -15 && diffMin <= RESERVATION_LEAD_MINUTES;
};

  const load = async () => {
    try {
      // On a LAN client the floor state is read from the Host over a
      // lightweight RPC (kilobytes) instead of waiting for the next
      // whole-database snapshot; any failure falls back to the replica.
      const remote = await fetchRestaurantRead<{
        tables: RestaurantTable[];
        sections: RestaurantSection[];
        orders: RestaurantOrder[];
        reservations: RestaurantReservation[];
      }>('restaurantRead.getFloorState', { date: localDateString() });
      if (remote) {
        setTables(remote.tables);
        setSections(remote.sections);
        setOrders(remote.orders);
        setReservations(remote.reservations);
      } else {
        setTables(service.getTables().filter((t) => t.isActive));
        setSections(service.getSections().filter((s) => s.isActive));
        setOrders(service.getOpenOrders());
        setReservations(
          service.getReservations(localDateString()).filter((r) => r.tableId && (r.status === 'PENDING' || r.status === 'CONFIRMED')),
        );
      }
      setNow(Date.now());
    } catch (e: any) {
      toast.error('تعذر تحميل خريطة الصالة', e?.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, [service]);
  // Refresh immediately when a LAN sync lands a fresh replica (the 15 s
  // auto-refresh below remains only as a safety net).
  useEffect(() => subscribeLanClient(() => {
    const snap = getLanClientSnapshot();
    if (snap.state === 'idle' && snap.lastSyncAt && snap.lastSyncAt !== lastLanSyncAt.current) {
      lastLanSyncAt.current = snap.lastSyncAt;
      if (!decorDrag.current && !dragRef.current) void load();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [service]);
  const { autoRefresh, setAutoRefresh } = useAutoRefresh(() => { if (!decorDrag.current && !dragRef.current) void load(); }, 15000, true);

  const orderByTable = useMemo(() => {
    const map = new Map<string, RestaurantOrder>();
    orders.forEach((o) => { if (o.tableId) map.set(o.tableId, o); });
    return map;
  }, [orders]);

  const nextReservationByTable = useMemo(() => {
    const map = new Map<string, RestaurantReservation>();
    [...reservations]
      .sort((a, b) => (a.reservationTime ?? '').localeCompare(b.reservationTime ?? ''))
      .forEach((r) => { if (r.tableId && !map.has(r.tableId)) map.set(r.tableId, r); });
    return map;
  }, [reservations]);

  const visible = tables.filter((t) => {
    if (sectionFilter !== 'ALL' && (t.sectionId ?? 'NONE') !== sectionFilter) return false;
    if (statusFilter === 'FREE') return !t.occupied && !t.needsCleaning && t.tableState === 'NORMAL';
    if (statusFilter === 'CLOSED') return t.tableState === 'CLOSED';
    if (statusFilter === 'MANAGER') return t.tableState === 'MANAGER';
    if (statusFilter === 'OCCUPIED') return t.occupied;
    if (statusFilter === 'CLEANING') return t.needsCleaning;
    if (statusFilter === 'BILL') return t.billRequested;
    return true;
  });

  const grouped = useMemo(() => {
    const map = new Map<string, RestaurantTable[]>();
    for (const t of visible) {
      const key = t.sectionName ?? 'بدون قسم';
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(t);
    }
    return Array.from(map.entries());
  }, [visible]);

  const counts = useMemo(() => ({
    total: tables.length,
    occupied: tables.filter((t) => t.occupied).length,
    cleaning: tables.filter((t) => t.needsCleaning).length,
    bill: tables.filter((t) => t.billRequested).length,
    free: tables.filter((t) => !t.occupied && !t.needsCleaning && t.tableState === 'NORMAL').length,
    manager: tables.filter((t) => t.tableState === 'MANAGER').length,
    openTotal: orders.filter((o) => o.tableId).reduce((s, o) => s + o.total, 0),
  }), [tables, orders]);
  const occupancyPct = counts.total ? Math.round((counts.occupied / counts.total) * 100) : 0;

  const tableColor = (t: RestaurantTable) => {
    if (t.tableState === 'CLOSED') return 'bg-surface-muted border-line text-muted opacity-70';
    if (t.tableState === 'MANAGER') return 'bg-danger-soft border-danger-border text-danger ring-2 ring-danger';
    if (t.billRequested) return 'bg-warning-soft border-warning-border text-warning ring-2 ring-warning';
    if (t.needsCleaning) return 'bg-warning-soft border-warning-border text-warning';
    if (t.occupied) return 'bg-danger-soft border-danger-border text-danger';
    return 'bg-success-soft border-success-border text-success';
  };

  const openPos = (t: RestaurantTable) => navigate(`/restaurant/pos?mode=DINE_IN&table=${t.id}`);

  const markClean = async (t: RestaurantTable) => {
    try { await routeRestaurant(service, 'setTableCleaning', t.id, false); toast.success(`تم تعليم الطاولة ${t.tableNumber} نظيفة`); load(); }
    catch (e: any) { toast.error('تعذر التحديث', e?.message); }
  };

  const [detail, setDetail] = useState<RestaurantTable | null>(null);
  const [mergeFrom, setMergeFrom] = useState<RestaurantTable | null>(null);
  const [mergeWith, setMergeWith] = useState('');
  const [waiterDraft, setWaiterDraft] = useState('');

  const detailOrder = detail ? orderByTable.get(detail.id) : undefined;

  useEffect(() => {
    setWaiterDraft(detail?.waiterName ?? detailOrder?.waiterName ?? '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detail?.id]);

  const waiterOptions = useMemo(() => {
    const names = new Set<string>();
    tables.forEach((t) => { if (t.waiterName) names.add(t.waiterName); });
    orders.forEach((o) => { if (o.waiterName) names.add(o.waiterName); });
    return [...names];
  }, [tables, orders]);

  const canAssignWaiter = can('restaurant.orders.update');

  const saveWaiter = async (t: RestaurantTable) => {
    try {
      await routeRestaurant(service, 'setTableWaiter', t.id, waiterDraft.trim() || null);
      toast.success('تم تحديث النادل المسؤول');
      load();
    } catch (e: any) { toast.error('تعذر تحديث النادل', e?.message); }
  };
  const mergeTargets = tables.filter((t) => t.id !== mergeFrom?.id && orderByTable.has(t.id) && (!mergeFrom || !mergeViolation(mergeFrom.id, t.id, tableRules)));

  const requestBill = async (t: RestaurantTable) => {
    const o = orderByTable.get(t.id);
    if (!o) return;
    try { await routeRestaurant(service, 'requestBill', o.id); toast.success('تم تسجيل طلب الحساب'); load(); setDetail(null); }
    catch (e: any) { toast.error('تعذر طلب الحساب', e?.message); }
  };

  const closeTable = async (t: RestaurantTable) => {
    if (orderByTable.has(t.id)) { toast.error('لا يمكن إغلاق طاولة عليها طلب مفتوح — حصّل الطلب أو ألغِه أولًا.'); return; }
    try { await routeRestaurant(service, 'setTableCleaning', t.id, true); toast.success('تم إغلاق الطاولة وتحويلها للتنظيف'); load(); setDetail(null); }
    catch (e: any) { toast.error('تعذر إغلاق الطاولة', e?.message); }
  };

  const [stateTarget, setStateTarget] = useState<RestaurantTable | null>(null);
  const [newState, setNewState] = useState<'NORMAL' | 'CLOSED' | 'MANAGER'>('NORMAL');
  const [stateReason, setStateReason] = useState('');

  const changeState = async (t: RestaurantTable, st: 'NORMAL' | 'CLOSED' | 'MANAGER', reason?: string) => {
    try { await routeRestaurant(service, 'setTableState', t.id, st, reason); toast.success('تم تغيير حالة الطاولة'); setStateTarget(null); setDetail(null); load(); }
    catch (e: any) { toast.error('تعذر تغيير الحالة', e?.message); }
  };

  const splitTable = async (t: RestaurantTable) => {
    try { const n = await routeRestaurant(service, 'splitTable', t.id); toast.success(`تم تقسيم الطاولة — أُنشئت ${n.label ?? `طاولة ${n.tableNumber}`}`); setDetail(null); load(); }
    catch (e: any) { toast.error('تعذر تقسيم الطاولة', e?.message); }
  };

  const unsplit = async (t: RestaurantTable) => {
    try { await routeRestaurant(service, 'mergeSplitTableBack', t.id); toast.success('تم إلغاء الطاولة المقسومة'); setDetail(null); load(); }
    catch (e: any) { toast.error('تعذر إلغاء التقسيم', e?.message); }
  };

  const doMerge = async () => {
    if (!mergeFrom || !mergeWith) return;
    const source = orderByTable.get(mergeFrom.id);
    const target = orderByTable.get(mergeWith);
    if (!source || !target) return;
    const violation = mergeViolation(mergeFrom.id, mergeWith, tableRules);
    if (violation) { toast.error('لا يمكن دمج الطاولتين', violation); return; }
    try {
      await routeRestaurant(service, 'mergeOrders', target.id, source.id);
      await routeRestaurant(service, 'setTableCleaning', mergeFrom.id, true);
      toast.success('تم دمج الطاولتين');
      setMergeFrom(null); setMergeWith(''); setDetail(null); load();
    } catch (e: any) { toast.error('تعذر دمج الطاولات', e?.message); }
  };

  const freeTargets =tables.filter((t) => !t.occupied && !t.needsCleaning && t.id !== transferFrom?.id && t.branchId === transferFrom?.branchId);

  const doTransfer = async () => {
    if (!transferFrom || !transferTo) return;
    const order = orderByTable.get(transferFrom.id);
    if (!order) { toast.error('لا يوجد طلب مفتوح على هذه الطاولة.'); return; }
    try {
      await routeRestaurant(service, 'assignOrderToTable', order.id, transferTo);
      await routeRestaurant(service, 'setTableCleaning', transferFrom.id, true);
      toast.success('تم نقل الطلب إلى الطاولة الجديدة.');
      setTransferFrom(null);
      setTransferTo('');
      load();
    } catch (e: any) { toast.error('تعذر نقل الطاولة', e?.message); }
  };

  return (
    <div className="space-y-4 p-6" dir="rtl">
      <PageHeader
        title="خريطة الصالة"
        description="حالة الطاولات والأقسام — انقر على طاولة لفتح طلب أو عرضه"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <AutoRefreshToggle value={autoRefresh} onChange={setAutoRefresh} />
            <RestaurantExportBar
              title="حالة الصالة" fileName="restaurant-floor"
              kpis={[{ label: 'الإشغال', value: `${occupancyPct}%` }, { label: 'مشغولة', value: counts.occupied }, { label: 'فارغة', value: counts.free }]}
              columns={[{ key: 'table', label: 'الطاولة' }, { key: 'section', label: 'القسم' }, { key: 'status', label: 'الحالة' },
                { key: 'waiter', label: 'النادل' }, { key: 'since', label: 'مدة الإشغال' }, { key: 'total', label: 'الحساب الحالي', type: 'number' }]}
              rows={visible.map((t) => {
                const o = orderByTable.get(t.id);
                return {
                  table: t.label ?? `طاولة ${t.tableNumber}`, section: t.sectionName ?? 'بدون قسم',
                  status: t.tableState === 'CLOSED' ? STATUS_LABEL.CLOSED : t.tableState === 'MANAGER' ? STATUS_LABEL.MANAGER : t.billRequested ? STATUS_LABEL.BILL : t.needsCleaning ? STATUS_LABEL.CLEANING : t.occupied ? STATUS_LABEL.OCCUPIED : STATUS_LABEL.FREE,
                  waiter: t.waiterName ?? o?.waiterName ?? '', since: o ? elapsed(o.createdAt, now) : '', total: o ? o.total : 0,
                };
              })}
            />
            <Button variant="secondary" leadingIcon={<CalendarCheck size={16} />} onClick={() => navigate('/restaurant/reservations')}>حجز</Button>
            <Button variant="secondary" leadingIcon={<Printer size={16} />} onClick={() => navigate('/restaurant/tables')}>طباعة QR الطاولات</Button>
            <Button variant="primary" leadingIcon={<UtensilsCrossed size={16} />} onClick={() => navigate('/restaurant/pos')}>طلب جديد</Button>
          </div>
        }
      />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Card><div className="text-[11px] text-muted">نسبة الإشغال</div><div className="text-xl font-extrabold">{occupancyPct}%</div></Card>
        <Card><div className="text-[11px] text-muted">مشغولة / الكل</div><div className="text-xl font-extrabold text-danger">{counts.occupied} / {counts.total}</div></Card>
        <Card><div className="text-[11px] text-muted">فارغة</div><div className="text-xl font-extrabold text-success">{counts.free}</div></Card>
        <Card><div className="text-[11px] text-muted">طلبت الحساب / للتنظيف</div><div className="text-xl font-extrabold text-warning">{counts.bill} / {counts.cleaning}</div></Card>
        <Card><div className="text-[11px] text-muted">حسابات مفتوحة</div><div className="text-xl font-extrabold">{formatMoney(counts.openTotal)}</div></Card>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <select className="rounded-lg border px-3 py-1.5 text-sm" value={sectionFilter} onChange={(e) => setSectionFilter(e.target.value)}>
          <option value="ALL">كل الأقسام</option>
          {sections.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          <option value="NONE">بدون قسم</option>
        </select>
        {(Object.keys(STATUS_LABEL) as Filter[]).map((f) => (
          <button
            key={f}
            onClick={() => setStatusFilter(f)}
            className={`rounded-full px-3 py-1 text-xs font-medium border ${statusFilter === f ? 'bg-[var(--cerami-primary)] text-white border-transparent' : 'bg-white'}`}
          >
            {STATUS_LABEL[f]}
          </button>
        ))}
        <div className="ms-auto flex items-center gap-1 rounded-full border bg-white p-0.5">
          <button
            onClick={() => setViewMode('GRID')}
            className={`flex items-center gap-1 rounded-full px-3 py-1 text-xs font-medium ${viewMode === 'GRID' ? 'bg-[var(--cerami-primary)] text-white' : 'text-muted'}`}
          >
            <LayoutGrid size={13} /> شبكة
          </button>
          <button
            onClick={() => setViewMode('MAP')}
            className={`flex items-center gap-1 rounded-full px-3 py-1 text-xs font-medium ${viewMode === 'MAP' ? 'bg-[var(--cerami-primary)] text-white' : 'text-muted'}`}
          >
            <Move size={13} /> خريطة
          </button>
        </div>
      </div>

      {viewMode === 'MAP' && !loading && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-dashed bg-surface-muted/50 px-3 py-2 text-xs text-muted">
          <span className="flex-1">
            {!canManageLayout
              ? 'عرض الخريطة — تعديل المواقع يحتاج صلاحية إدارة المطعم.'
              : editMode
                ? 'وضع التحرير: اسحب الطاولات والعناصر لضبطها (تُحفظ مواقع الطاولات تلقائيًا، أما الممرات والمناطق فاضغط «حفظ التخطيط»).'
                : 'عرض حي — يتحدّث فور تغيّر حالة الطاولات (وكل 15 ثانية كاحتياطي). فعّل «تحرير التخطيط» لتحريك الطاولات وإضافة ممرات ومناطق خدمة.'}
          </span>
          {canManageLayout && (
            <>
              <label className="flex items-center gap-1"><input type="checkbox" checked={snap} onChange={(e) => setSnap(e.target.checked)} /> محاذاة للشبكة</label>
              {layoutDirty && <Button size="sm" variant="primary" leadingIcon={<Save size={13} />} onClick={persistLayout}>حفظ التخطيط</Button>}
              <Button size="sm" variant={editMode ? 'primary' : 'secondary'} onClick={() => { setEditMode((v) => !v); setSelDecor(null); }}>
                {editMode ? 'إنهاء التحرير' : 'تحرير التخطيط'}
              </Button>
            </>
          )}
        </div>
      )}

      {loading ? <LoadingState /> : grouped.length === 0 ? (
        <Card className="p-10 text-center text-[var(--cerami-muted)]">
          <Armchair className="mx-auto mb-3 opacity-40" size={40} />
          لا توجد طاولات — <button className="text-[var(--cerami-primary)] underline" onClick={() => navigate('/restaurant/tables')}>أضف طاولات من صفحة الإدارة</button>
        </Card>
      ) : viewMode === 'MAP' ? (
        grouped.map(([sectionName, items]) => {
          const decors = layout[sectionName] ?? [];
          const sel = selDecor?.section === sectionName ? decors.find((d) => d.id === selDecor.id) : undefined;
          return (
          <Card key={sectionName}>
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <h3 className="flex items-center gap-2 font-semibold"><Armchair size={16} /> {sectionName}</h3>
              {editMode && canManageLayout && (
                <div className="ms-auto flex flex-wrap gap-1">
                  {(Object.keys(FLOOR_DECOR_LABEL) as FloorDecorKind[]).map((k) => (
                    <Button key={k} size="sm" variant="secondary" onClick={() => addDecor(sectionName, k)}>+ {FLOOR_DECOR_LABEL[k]}</Button>
                  ))}
                </div>
              )}
            </div>
            {sel && editMode && (
              <div className="mb-2 flex flex-wrap items-end gap-2 rounded-lg border bg-surface-muted/50 p-2 text-xs">
                <span className="font-semibold">{FLOOR_DECOR_LABEL[sel.kind]}</span>
                <label>الاسم <input className="w-28 rounded border px-1 py-0.5" value={sel.label} onChange={(e) => updateDecor(sectionName, sel.id, { label: e.target.value })} /></label>
                <label>العرض % <input type="number" min={1} max={100} className="w-16 rounded border px-1 py-0.5" value={sel.w} onChange={(e) => updateDecor(sectionName, sel.id, { w: Math.min(100, Math.max(1, Number(e.target.value) || 1)) })} /></label>
                <label>الارتفاع % <input type="number" min={1} max={100} className="w-16 rounded border px-1 py-0.5" value={sel.h} onChange={(e) => updateDecor(sectionName, sel.id, { h: Math.min(100, Math.max(1, Number(e.target.value) || 1)) })} /></label>
                <label>اللون <input type="color" value={sel.color} onChange={(e) => updateDecor(sectionName, sel.id, { color: e.target.value })} /></label>
                <Button size="sm" variant="ghost" className="text-danger" leadingIcon={<Trash2 size={12} />} onClick={() => removeDecor(sectionName, sel.id)}>حذف</Button>
              </div>
            )}
            <div
              ref={(el) => { canvasRefs.current[sectionName] = el; }}
              className="relative w-full overflow-hidden rounded-xl border-2 border-dashed border-line bg-white"
              style={{
                minHeight: 460, touchAction: 'none',
                ...(editMode && snap ? { backgroundImage: 'radial-gradient(circle, #cbd5e1 1px, transparent 1px)', backgroundSize: '5% 5%' } : {}),
              }}
              onPointerDown={() => setSelDecor(null)}
            >
              {decors.map((d) => (
                <div
                  key={d.id}
                  onPointerDown={(e) => beginDecorDrag(e, sectionName, d)}
                  onPointerMove={moveDecorDrag}
                  onPointerUp={endDecorDrag}
                  onPointerCancel={endDecorDrag}
                  style={{
                    left: `${d.x}%`, top: `${d.y}%`, width: `${d.w}%`, height: `${d.h}%`, touchAction: 'none',
                    backgroundColor: d.kind === 'LABEL' ? 'transparent' : `${d.color}${d.kind === 'ZONE' ? '22' : d.kind === 'AISLE' ? '55' : 'ff'}`,
                    borderColor: d.color, color: d.color,
                  }}
                  className={`absolute -translate-x-1/2 -translate-y-1/2 flex items-center justify-center overflow-hidden text-[11px] font-semibold select-none ${
                    d.kind === 'ZONE' ? 'rounded-xl border-2 border-dashed' : d.kind === 'AISLE' ? 'rounded border' : d.kind === 'WALL' ? 'rounded-sm' : ''
                  } ${editMode ? 'cursor-move' : 'pointer-events-none'} ${selDecor?.id === d.id && editMode ? 'ring-2 ring-[var(--cerami-primary)]' : ''}`}
                >
                  {d.label}
                </div>
              ))}
              {items.map((t, i) => {
                const order = orderByTable.get(t.id);
                const pos = positions[t.id]
                  ?? (t.posX != null && t.posY != null ? { x: t.posX, y: t.posY } : defaultPos(i));
                const longStay = order ? (now - Date.parse(order.createdAt.includes('T') ? order.createdAt : `${order.createdAt.replace(' ', 'T')}Z`)) / 60000 > 90 : false;
                return (
                  <div
                    key={t.id}
                    role="button"
                    tabIndex={0}
                    onPointerDown={(e) => { e.stopPropagation(); beginDrag(e, t); }}
                    onPointerMove={(e) => moveDrag(e, t)}
                    onPointerUp={(e) => endDrag(e, t)}
                    onPointerCancel={(e) => endDrag(e, t)}
                    onKeyDown={(e) => { if (e.key === 'Enter') setDetail(t); }}
                    style={{ left: `${pos.x}%`, top: `${pos.y}%`, touchAction: 'none' }}
                    className={`absolute -translate-x-1/2 -translate-y-1/2 select-none border-2 p-2 text-center shadow-sm ${
                      t.shape === 'ROUND' ? 'flex h-24 w-24 flex-col items-center justify-center rounded-full' : t.shape === 'RECTANGLE' ? 'w-32 rounded-lg sm:w-36' : 'w-24 rounded-xl sm:w-28'
                    } ${tableColor(t)} ${canManageLayout && editMode ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'}`}
                  >
                    <div className="truncate text-sm font-bold">{t.label ?? `طاولة ${t.tableNumber}`}</div>
                    <div className="truncate text-[10px] opacity-80">
                      {t.tableState === 'CLOSED' ? 'مغلقة' : t.tableState === 'MANAGER' ? 'تحتاج مدير' : t.billRequested ? 'طلبت الحساب' : t.occupied ? 'مشغولة' : t.needsCleaning ? 'للتنظيف' : `فارغة · ${t.capacity}`}
                    </div>
                    {order && (
                      <div className={`text-[10px] font-extrabold ${longStay ? 'text-danger' : ''}`}>
                        {formatMoney(order.total)} · {elapsed(order.createdAt, now)}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </Card>
          );
        })
      ) : (
        grouped.map(([sectionName, items]) => (
          <Card key={sectionName}>
            <h3 className="mb-3 font-semibold flex items-center gap-2"><Armchair size={16} /> {sectionName}</h3>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
              {items.map((t) => {
                const order = orderByTable.get(t.id);
                const upcoming = !t.occupied ? nextReservationByTable.get(t.id) : undefined;
                return (
                  <div key={t.id} role="button" tabIndex={0} onClick={() => setDetail(t)} onKeyDown={(e) => { if (e.key === 'Enter') setDetail(t); }}
                    className={`cursor-pointer rounded-xl border-2 p-3 text-center ${tableColor(t)}`}>
                    <div className="text-lg font-bold">{t.label ?? `طاولة ${t.tableNumber}`}</div>
                    <div className="text-[11px] opacity-80">
                      {t.tableState === 'CLOSED' ? 'مغلقة' : t.tableState === 'MANAGER' ? '⚠ تحتاج تدخل المدير' : t.occupied ? `مشغولة${t.waiterName ? ` — ${t.waiterName}` : ''}` : t.needsCleaning ? 'للتنظيف' : `فارغة · ${t.capacity} مقاعد`}
                      {t.billRequested && <span className="block font-bold">⚠ طلبت الحساب</span>}
                    </div>
                    {order && (
                      <div className="mt-1 space-y-0.5 text-[11px]">
                        <div className="flex items-center justify-center gap-1"><Clock3 size={11} />{elapsed(order.createdAt, now)}{order.guestCount ? ` · ${order.guestCount} أفراد` : ''}</div>
                        <div className="font-extrabold">{formatMoney(order.total)}</div>
                      </div>
                    )}
                    {upcoming && (
                      <div className={`mt-1 rounded px-1 text-[10px] ${isReservationSoon(upcoming, now) ? 'bg-accent text-white font-bold' : 'bg-white/60 text-foreground'}`}>
                        {isReservationSoon(upcoming, now) ? '⏰ محجوزة قريباً: ' : 'حجز '}
                        {upcoming.reservationTime ?? ''} — {upcoming.customerName}
                      </div>
                    )}
                    <div className="mt-2 flex flex-col gap-1" onClick={(e) => e.stopPropagation()}>
                      {t.tableState === 'CLOSED' ? (
                        <Button size="sm" variant="secondary" onClick={() => changeState(t, 'NORMAL')}>إعادة فتح الطاولة</Button>
                      ) : t.occupied ? (
                        <>
                          <Button size="sm" variant="primary" onClick={() => navigate(`/restaurant/orders?table=${t.id}`)}>عرض الطلب</Button>
                          <Button size="sm" variant="secondary" leadingIcon={<ArrowLeftRight size={12} />} onClick={() => { setTransferFrom(t); setTransferTo(''); }}>نقل</Button>
                        </>
                      ) : (
                        <Button size="sm" variant="primary" onClick={() => openPos(t)}>فتح طاولة</Button>
                      )}
                      {t.needsCleaning && (
                        <Button size="sm" variant="secondary" leadingIcon={<Sparkles size={12} />} onClick={() => markClean(t)}>تم التنظيف</Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </Card>
        ))
      )}

      <Modal open={!!detail} onClose={() => setDetail(null)} title={detail ? (detail.label ?? `طاولة ${detail.tableNumber}`) : ''} size="md"
        footer={detail && (
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => { setStateTarget(detail); setNewState(detail.tableState); setStateReason(detail.stateReason ?? ''); }}>تغيير حالة الطاولة</Button>
            <Button variant="secondary" onClick={() => splitTable(detail)}>تقسيم الطاولة</Button>
            {detail.parentTableId && !detailOrder && <Button variant="ghost" onClick={() => unsplit(detail)}>إلغاء التقسيم</Button>}
            {detail.tableState === 'CLOSED' ? null : detailOrder ? (
              <>
                <Button variant="primary" onClick={() => openPos(detail)}>إضافة منتجات</Button>
                <Button variant="secondary" onClick={() => navigate(`/restaurant/orders?order=${detailOrder.id}`)}>عرض الفاتورة</Button>
                <Button variant="secondary" onClick={() => { setTransferFrom(detail); setTransferTo(''); setDetail(null); }}>نقل الطاولة</Button>
                <Button variant="secondary" onClick={() => { setMergeFrom(detail); setMergeWith(''); setDetail(null); }}>دمج الطاولة</Button>
                <Button variant="secondary" onClick={() => navigate(`/restaurant/pos?mode=DINE_IN&table=${detail.id}`)}>تقسيم الحساب</Button>
                <Button variant="secondary" disabled={detail.billRequested} onClick={() => requestBill(detail)}>طلب الحساب</Button>
                {detail.billRequested && detailOrder && (
                  <Button variant="secondary" onClick={async () => {
                    try { await routeRestaurant(service, 'clearBillRequest', detailOrder.id); toast.success('تم إلغاء طلب الحساب'); load(); setDetail(null); }
                    catch (e: any) { toast.error('تعذر إلغاء طلب الحساب', e?.message); }
                  }}>إلغاء طلب الحساب</Button>
                )}
              </>
            ) : (
              <>
                <Button variant="primary" onClick={() => openPos(detail)}>فتح طلب جديد</Button>
                <Button variant="secondary" onClick={() => closeTable(detail)}>إغلاق الطاولة</Button>
              </>
            )}
          </div>
        )}>
        {detail && (
          <div className="grid grid-cols-2 gap-3 text-sm">
            <div><span className="text-muted">عدد المقاعد: </span>{detail.capacity}</div>
            {detail.tableState !== 'NORMAL' && <div className="col-span-2 rounded bg-danger-soft p-2 text-danger">{detail.tableState === 'CLOSED' ? 'الطاولة مغلقة' : 'تحتاج تدخل المدير'}{detail.stateReason ? ` — ${detail.stateReason}` : ''}</div>}
            <div className="col-span-2 flex items-center gap-2">
              <span className="shrink-0 text-muted">الموظف المسؤول: </span>
              <input
                list="restaurant-waiter-options"
                className="min-w-0 flex-1 rounded-lg border px-2 py-1 text-sm"
                value={waiterDraft}
                onChange={(e) => setWaiterDraft(e.target.value)}
                placeholder="اسم النادل"
                disabled={!canAssignWaiter}
              />
              <datalist id="restaurant-waiter-options">
                {waiterOptions.map((name) => <option key={name} value={name} />)}
              </datalist>
              {canAssignWaiter && waiterDraft.trim() !== (detail.waiterName ?? detailOrder?.waiterName ?? '') && (
                <Button size="sm" onClick={() => saveWaiter(detail)}>حفظ</Button>
              )}
            </div>
            <div><span className="text-muted">عدد الأشخاص: </span>{detailOrder?.guestCount ?? '—'}</div>
            <div><span className="text-muted">الوقت المنقضي: </span>{detailOrder ? elapsed(detailOrder.createdAt, now) : '—'}</div>
            <div><span className="text-muted">الطلب الحالي: </span>{detailOrder?.orderNumber ?? 'لا يوجد'}</div>
            <div><span className="text-muted">إجمالي الفاتورة: </span><b>{detailOrder ? formatMoney(detailOrder.total) : '—'}</b></div>
          </div>
        )}
      </Modal>

      <Modal open={!!stateTarget} onClose={() => setStateTarget(null)} title="تغيير حالة الطاولة" size="sm"
        footer={<><Button variant="secondary" onClick={() => setStateTarget(null)}>إلغاء</Button><Button onClick={() => stateTarget && changeState(stateTarget, newState, stateReason)}>حفظ</Button></>}>
        <div className="space-y-3">
          <FormField label="الحالة">
            <select className="w-full rounded-lg border px-2 py-1.5" value={newState} onChange={(e) => setNewState(e.target.value as 'NORMAL' | 'CLOSED' | 'MANAGER')}>
              <option value="NORMAL">عادية</option><option value="CLOSED">مغلقة</option><option value="MANAGER">تحتاج تدخل المدير</option>
            </select>
          </FormField>
          {newState !== 'NORMAL' && (
            <FormField label="السبب">
              <input className="w-full rounded-lg border px-2 py-1.5" value={stateReason} onChange={(e) => setStateReason(e.target.value)} placeholder="عطل، اعتراض على الحساب…" />
            </FormField>
          )}
        </div>
      </Modal>

      <Modal open={!!mergeFrom} onClose={() => setMergeFrom(null)} title="دمج الطاولة" size="sm"
        footer={<><Button variant="secondary" onClick={() => setMergeFrom(null)}>إلغاء</Button><Button disabled={!mergeWith} onClick={doMerge}>دمج</Button></>}>
        {mergeFrom && (
          <FormField label={`دمج حساب ${mergeFrom.label ?? `طاولة ${mergeFrom.tableNumber}`} داخل`} required
            hint={mergeTargets.length ? 'تُنقل كل الأصناف إلى الطاولة المختارة وتُغلق هذه الطاولة.' : 'لا توجد طاولة أخرى عليها طلب مفتوح.'}>
            <select className="w-full rounded-lg border px-2 py-1.5" value={mergeWith} onChange={(e) => setMergeWith(e.target.value)}>
              <option value="">اختر الطاولة</option>
              {mergeTargets.map((t) => <option key={t.id} value={t.id}>{t.label ?? `طاولة ${t.tableNumber}`}</option>)}
            </select>
          </FormField>
        )}
      </Modal>

      <Modal open={!!transferFrom} onClose={() => setTransferFrom(null)} title="نقل الطلب إلى طاولة أخرى" size="sm"
        footer={<><Button variant="secondary" onClick={() => setTransferFrom(null)}>إلغاء</Button><Button disabled={!transferTo} onClick={doTransfer}>نقل</Button></>}>
        {transferFrom && (
          <FormField label={`من ${transferFrom.label ?? `طاولة ${transferFrom.tableNumber}`} إلى`} required
            hint={freeTargets.length ? undefined : 'لا توجد طاولات فارغة متاحة في نفس الفرع.'}>
            <select className="w-full rounded-lg border px-2 py-1.5" value={transferTo} onChange={(e) => setTransferTo(e.target.value)}>
              <option value="">اختر الطاولة</option>
              {freeTargets.map((t) => <option key={t.id} value={t.id}>{t.label ?? `طاولة ${t.tableNumber}`}{t.sectionName ? ` — ${t.sectionName}` : ''} ({t.capacity})</option>)}
            </select>
          </FormField>
        )}
      </Modal>
    </div>
  );
};
