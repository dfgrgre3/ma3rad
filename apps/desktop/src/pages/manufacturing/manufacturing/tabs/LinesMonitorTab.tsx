import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity, AlertTriangle, ArrowRight, BarChart3, ChevronDown, ChevronUp, Clock, Factory,
  Gauge, TrendingDown, WifiOff, Wrench,
} from 'lucide-react';
import { DataTable } from '../../../../components/ui/DataTable';
import { Modal } from '../../../../components/ui/Modal';
import { usePermission } from '../../../../hooks/domains/auth/usePermission';
import type { FactoryMonitorSnapshot, MachineMonitorCard, OeeBreakdownRow } from '../../../../services/domains/manufacturing/ManufacturingService';
import { addLocalDays, localDateString } from '../../../../utils/shared/date';
import { statusBadge } from './OverviewTab';
import type { TabProps } from './OverviewTab';
import { SourceGate } from '../ManufacturingSource';
import { nextSubmitKey, resetSubmitKey } from '../../../../utils/manufacturing/submitKey';

type MachineStatusKey =
  | 'RUNNING' | 'DOWN' | 'MAINTENANCE' | 'SCHEDULED' | 'READY' | 'INACTIVE'
  | 'IDLE' | 'STOPPED' | 'BREAKDOWN' | 'OFFLINE' | 'UNKNOWN';

interface MachineStatus {
  key: MachineStatusKey;
  label: string;
  className: string;
  dot: string;
}

const MACHINE_STATUS: Record<MachineStatusKey, MachineStatus> = {
  RUNNING: { key: 'RUNNING', label: 'يعمل', className: 'bg-success-soft text-success', dot: 'bg-success' },
  DOWN: { key: 'DOWN', label: 'متوقف', className: 'bg-danger-soft text-danger', dot: 'bg-danger' },
  MAINTENANCE: { key: 'MAINTENANCE', label: 'صيانة', className: 'bg-warning-soft text-warning', dot: 'bg-warning' },
  SCHEDULED: { key: 'SCHEDULED', label: 'مجدول', className: 'bg-accent-soft text-primary', dot: 'bg-primary' },
  READY: { key: 'READY', label: 'جاهز', className: 'bg-surface-sunken text-ink-secondary', dot: 'bg-muted' },
  INACTIVE: { key: 'INACTIVE', label: 'معطل', className: 'bg-danger-soft text-danger', dot: 'bg-danger' },
  IDLE: { key: 'IDLE', label: 'خمول', className: 'bg-surface-sunken text-ink-secondary', dot: 'bg-muted' },
  STOPPED: { key: 'STOPPED', label: 'متوقف', className: 'bg-danger-soft text-danger', dot: 'bg-danger' },
  BREAKDOWN: { key: 'BREAKDOWN', label: 'عطل', className: 'bg-danger-soft text-danger', dot: 'bg-danger' },
  OFFLINE: { key: 'OFFLINE', label: 'انقطاع اتصال', className: 'bg-surface-sunken text-muted', dot: 'bg-muted' },
  UNKNOWN: { key: 'UNKNOWN', label: 'غير معروف', className: 'bg-surface-sunken text-muted', dot: 'bg-muted' },
};

const LIVE_STATUS_MAP: Record<string, MachineStatusKey> = {
  RUNNING: 'RUNNING', IDLE: 'IDLE', STOPPED: 'STOPPED', BREAKDOWN: 'BREAKDOWN',
  MAINTENANCE: 'MAINTENANCE', OFFLINE: 'OFFLINE', UNKNOWN: 'UNKNOWN',
};

const todayStr = () => new Date().toISOString().slice(0, 10);

/**
 * Page 34 — متابعة خطوط الإنتاج: operational map of line → machine → status →
 * active work order, with per-machine downtime, maintenance requests and OEE.
 */
export const LinesMonitorTab: React.FC<TabProps> = ({ service, data, reload, canManage, toast, loadState }) => {
  const can = usePermission();
  const canRecordDowntime = canManage || can('manufacturing.maintenance.manage');
  const canRequestMaint = canManage || can('manufacturing.maintenance.manage');
  const [expanded, setExpanded] = useState<string | null>(null);
  const [modal, setModal] = useState<null | { kind: 'downtime' | 'maintenance'; workCenter: any }>(null);
  const [minutes, setMinutes] = useState('30');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const modalKeyRef = React.useRef('');

  const today = todayStr();

  // ── الحالة الحية للماكينات وOEE حسب الأبعاد ─────────────────────────────
  const [live, setLive] = useState<FactoryMonitorSnapshot | null>(null);
  const [gateway, setGateway] = useState<any>(null);
  const [lineBreakdown, setLineBreakdown] = useState<OeeBreakdownRow[]>([]);
  const [productBreakdown, setProductBreakdown] = useState<OeeBreakdownRow[]>([]);
  const [shiftBreakdown, setShiftBreakdown] = useState<OeeBreakdownRow[]>([]);

  useEffect(() => {
    try { setLive(service.getFactoryMonitorSnapshot()); } catch { setLive(null); }
    try { setGateway(service.getMachineGatewayConfig()); } catch { setGateway(null); }
  }, [service, reload]);

  useEffect(() => {
    const to = localDateString();
    const from = localDateString(addLocalDays(new Date(), -6));
    const safeRows = (groupBy: 'line' | 'product' | 'shift'): OeeBreakdownRow[] => {
      try { return service.getOeeBreakdown({ from, to, groupBy }).rows; } catch { return []; }
    };
    setLineBreakdown(safeRows('line'));
    setProductBreakdown(safeRows('product'));
    setShiftBreakdown(safeRows('shift'));
  }, [service, reload]);

  const liveByCenter = useMemo(() => {
    const map = new Map<string, MachineMonitorCard>();
    for (const line of live?.lines || []) for (const machine of line.machines) map.set(machine.workCenterId, machine);
    for (const machine of live?.unassignedMachines || []) map.set(machine.workCenterId, machine);
    return map;
  }, [live]);

  const energyByCenter = useMemo(
    () => new Map((data.energy?.workCenters || []).map((row) => [row.workCenterId, row])),
    [data.energy],
  );
  const apsByCenter = useMemo(
    () => new Map((data.apsCapacity || []).map((row) => [row.workCenterId, row])),
    [data.apsCapacity],
  );

  // workCenterId → running operation's order
  const runningByCenter = useMemo(() => {
    const map = new Map<string, { order: any; op: any }>();
    for (const order of data.orders || []) {
      if (!['RELEASED', 'IN_PROGRESS'].includes(order.status)) continue;
      for (const op of order.operations || []) {
        if (op.status === 'IN_PROGRESS' && !map.has(op.workCenterId)) {
          map.set(op.workCenterId, { order, op });
        }
      }
    }
    return map;
  }, [data.orders]);

  // workCenterId → next pending operation (scheduled)
  const scheduledByCenter = useMemo(() => {
    const map = new Map<string, { order: any; op: any }>();
    for (const order of data.orders || []) {
      if (!['RELEASED', 'IN_PROGRESS'].includes(order.status)) continue;
      for (const op of order.operations || []) {
        if (op.status === 'PENDING' && !map.has(op.workCenterId)) {
          map.set(op.workCenterId, { order, op });
        }
      }
    }
    return map;
  }, [data.orders]);

  const downtimeByCenter = useMemo(() => {
    const map = new Map<string, { minutes: number; events: number; latest: any }>();
    for (const record of data.downtime || []) {
      if (!record.workCenterId) continue;
      const date = (record.startedAt || record.createdAt || '').slice(0, 10);
      if (date !== today) continue;
      const cur = map.get(record.workCenterId) || { minutes: 0, events: 0, latest: null };
      cur.minutes += Number(record.minutes) || 0;
      cur.events += 1;
      if (!cur.latest || String(record.createdAt) > String(cur.latest.createdAt)) cur.latest = record;
      map.set(record.workCenterId, cur);
    }
    return map;
  }, [data.downtime, today]);

  const maintenanceByCenter = useMemo(() => {
    const map = new Map<string, any[]>();
    for (const rec of data.maintenance || []) {
      if (!rec.workCenterId) continue;
      const active = rec.status === 'IN_PROGRESS'
        || (rec.status === 'SCHEDULED' && (rec.scheduledDate || '').slice(0, 10) === today);
      if (!active) continue;
      const list = map.get(rec.workCenterId) || [];
      list.push(rec);
      map.set(rec.workCenterId, list);
    }
    return map;
  }, [data.maintenance, today]);

  const oeeByCenter = useMemo(() => {
    const map = new Map<string, any>();
    for (const row of data.oee?.centers || []) map.set(row.workCenterId, row);
    return map;
  }, [data.oee]);

  const statusOf = (wc: any): MachineStatus => {
    if (wc.isActive === false || wc.is_active === 0) return MACHINE_STATUS.INACTIVE;
    const liveCard = liveByCenter.get(wc.id);
    if (liveCard && liveCard.status !== 'UNKNOWN') {
      return MACHINE_STATUS[LIVE_STATUS_MAP[liveCard.status] || 'UNKNOWN'];
    }
    if (runningByCenter.has(wc.id)) return MACHINE_STATUS.RUNNING;
    const down = downtimeByCenter.get(wc.id);
    if (down && down.minutes > 0) return MACHINE_STATUS.DOWN;
    if (maintenanceByCenter.has(wc.id)) return MACHINE_STATUS.MAINTENANCE;
    if (scheduledByCenter.has(wc.id)) return MACHINE_STATUS.SCHEDULED;
    return MACHINE_STATUS.READY;
  };

  // Group work centers under their production line; unassigned → "بدون خط".
  const lines = useMemo(() => {
    const byLine = new Map<string, { line: any; centers: any[] }>();
    const unassigned: any[] = [];
    for (const wc of data.workCenters || []) {
      const lineId = wc.productionLineId || null;
      if (!lineId) { unassigned.push(wc); continue; }
      if (!byLine.has(lineId)) {
        const line = (data.productionLines || []).find((l: any) => l.id === lineId) || { id: lineId, name: wc.productionLineName || 'خط إنتاج', code: '' };
        byLine.set(lineId, { line, centers: [] });
      }
      byLine.get(lineId)!.centers.push(wc);
    }
    const groups = [...byLine.values()].sort((a, b) => String(a.line.code || a.line.name).localeCompare(String(b.line.code || b.line.name), 'ar'));
    // Include defined lines that have no work centers yet.
    for (const line of data.productionLines || []) {
      if (!byLine.has(line.id)) groups.push({ line, centers: [] });
    }
    return { groups, unassigned };
  }, [data.workCenters, data.productionLines]);

  // ── ملخص كل خط: OEE، الإنتاج/المستهدف، الهالك، التوقف، الطاقة، الاختناق ──
  const lineSummaries = useMemo(() => {
    const round1 = (value: number) => Math.round(value * 10) / 10;
    const summarize = (id: string, name: string, code: string, centers: any[]) => {
      const oeeRows = centers.map((center) => oeeByCenter.get(center.id)).filter(Boolean);
      const breakdown = lineBreakdown.find((row) => row.key === id);
      const average = (field: string): number | null => {
        const values = oeeRows.map((row: any) => Number(row[field])).filter((value: number) => Number.isFinite(value));
        if (!values.length) {
          const fallback = breakdown ? Number((breakdown as any)[field]) : NaN;
          return Number.isFinite(fallback) ? round1(fallback) : null;
        }
        return round1(values.reduce((sum: number, value: number) => sum + value, 0) / values.length);
      };
      const cards = centers.map((center) => liveByCenter.get(center.id)).filter(Boolean) as MachineMonitorCard[];
      const produced = cards.length ? cards.reduce((sum, card) => sum + (Number(card.producedQty) || 0), 0) : (breakdown?.producedQty ?? 0);
      const target = cards.length ? cards.reduce((sum, card) => sum + (Number(card.targetQty) || 0), 0) : (breakdown?.targetQty ?? 0);
      const scrap = cards.length ? cards.reduce((sum, card) => sum + (Number(card.scrapQty) || 0), 0) : (breakdown?.scrapQty ?? 0);
      const downtime = centers.reduce((sum, center) => sum + (downtimeByCenter.get(center.id)?.minutes || 0), 0);
      const energyCost = centers.reduce((sum, center) => sum + (energyByCenter.get(center.id)?.totalCost || 0), 0);
      const bottleneck = centers.some((center) => apsByCenter.get(center.id)?.isBottleneck || (apsByCenter.get(center.id)?.utilizationPercent ?? 0) > 100);
      const offline = centers.filter((center) => {
        const card = liveByCenter.get(center.id);
        return card?.status === 'OFFLINE' || card?.stale;
      }).length;
      const activeOrders = new Set<string>();
      for (const center of centers) {
        const running = runningByCenter.get(center.id);
        if (running) activeOrders.add(running.order.id);
        const scheduled = scheduledByCenter.get(center.id);
        if (scheduled) activeOrders.add(scheduled.order.id);
      }
      const runMinutes = breakdown?.runMinutes
        ?? oeeRows.reduce((sum: number, row: any) => sum + (Number(row.runMinutes) || 0), 0);
      return {
        id, name, code, centers: centers.length,
        oee: average('oeePercent'), availability: average('availabilityPercent'),
        performance: average('performancePercent'), quality: average('qualityPercent'),
        produced, target, scrap, scrapRate: produced > 0 ? round1((scrap / produced) * 100) : null,
        ratePerHour: runMinutes > 0 ? round1(produced / (runMinutes / 60)) : null,
        downtime, energyCost, bottleneck, offline, activeOrders: activeOrders.size,
      };
    };
    const rows = lines.groups.map(({ line, centers }) => summarize(line.id, line.name, line.code || '', centers));
    if (lines.unassigned.length) rows.push(summarize('__unassigned', 'بدون خط إنتاج', '—', lines.unassigned));
    return rows;
  }, [lines, oeeByCenter, liveByCenter, downtimeByCenter, energyByCenter, apsByCenter, runningByCenter, scheduledByCenter, lineBreakdown]);

  const rankedLines = useMemo(
    () => [...lineSummaries].filter((row) => row.centers > 0).sort((a, b) => (b.oee ?? -1) - (a.oee ?? -1)),
    [lineSummaries],
  );

  // ── Pareto أسباب التوقف/انخفاض الإنتاجية ────────────────────────────────
  const paretoRows = useMemo(() => {
    const map = new Map<string, { minutes: number; events: number }>();
    const add = (key: string, minutes: number, events = 1) => {
      if (!key || !(minutes > 0)) return;
      const current = map.get(key) ?? { minutes: 0, events: 0 };
      current.minutes += minutes;
      current.events += events;
      map.set(key, current);
    };
    if ((data.downtime || []).length > 0) {
      for (const record of data.downtime) add(record.reason || record.downtimeType, Number(record.minutes) || 0);
    } else {
      for (const center of data.oee?.centers || []) {
        for (const reasonRow of center.downtimeReasons || []) add(reasonRow.reason, reasonRow.minutes, reasonRow.events);
      }
    }
    const rows = [...map.entries()]
      .map(([reason, row]) => ({ reason, ...row }))
      .sort((a, b) => b.minutes - a.minutes);
    const total = rows.reduce((sum, row) => sum + row.minutes, 0);
    let cumulativeMinutes = 0;
    return rows.map((row) => {
      cumulativeMinutes += row.minutes;
      return {
        ...row,
        share: total > 0 ? Math.round((row.minutes / total) * 100) : 0,
        cumulative: total > 0 ? Math.round((cumulativeMinutes / total) * 100) : 0,
      };
    });
  }, [data.downtime, data.oee]);

  // ── أثر التوقف على إنتاج الوردية ────────────────────────────────────────
  const shiftImpact = useMemo(
    () => shiftBreakdown.map((row) => ({
      key: row.key,
      label: row.label,
      produced: row.producedQty,
      target: row.targetQty,
      downtime: row.downtimeMinutes,
      planned: row.plannedMinutes,
      impactPercent: row.plannedMinutes > 0 ? Math.round((row.downtimeMinutes / row.plannedMinutes) * 100) : null,
      oee: row.oeePercent,
      scrapRate: row.producedQty > 0 ? Math.round((row.scrapQty / row.producedQty) * 1000) / 10 : null,
    })).sort((a, b) => b.downtime - a.downtime),
    [shiftBreakdown],
  );

  // ── تنبيهات انخفاض الأداء ────────────────────────────────────────────────
  const performanceAlerts = useMemo(() => {
    const rows: Array<{ id: string; severity: 'CRITICAL' | 'WARNING'; title: string; detail: string }> = [];
    for (const center of data.workCenters || []) {
      const card = liveByCenter.get(center.id);
      const oeeRow: any = oeeByCenter.get(center.id);
      const down = downtimeByCenter.get(center.id);
      if (card?.status === 'BREAKDOWN') rows.push({ id: `bd-${center.id}`, severity: 'CRITICAL', title: `${center.name}: عطل`, detail: card.attentionReason || card.downtimeReason || 'الماكينة في حالة عطل.' });
      else if (card?.status === 'OFFLINE' || card?.stale) rows.push({ id: `off-${center.id}`, severity: 'WARNING', title: `${center.name}: انقطاع اتصال`, detail: card?.lastSeenAt ? `آخر إشارة ${card.lastSeenAt.slice(0, 16).replace('T', ' ')}` : 'لا توجد إشارة من البوابة/PLC.' });
      if (oeeRow?.oeePercent != null && Number(oeeRow.oeePercent) < 45) rows.push({ id: `oee-${center.id}`, severity: Number(oeeRow.oeePercent) < 25 ? 'CRITICAL' : 'WARNING', title: `${center.name}: OEE منخفض`, detail: `OEE ${oeeRow.oeePercent}% (توافر ${oeeRow.availabilityPercent ?? '—'}% · أداء ${oeeRow.performancePercent ?? '—'}% · جودة ${oeeRow.qualityPercent ?? '—'}%)` });
      if (oeeRow?.performancePercent != null && Number(oeeRow.performancePercent) < 60) rows.push({ id: `perf-${center.id}`, severity: 'WARNING', title: `${center.name}: أداء منخفض`, detail: `الأداء ${oeeRow.performancePercent}% — سرعة أقل من المخطط.` });
      const scrapRate = oeeRow?.totalCount ? (Number(oeeRow.scrapCount) || 0) / Number(oeeRow.totalCount) * 100 : null;
      if (scrapRate != null && scrapRate > 5) rows.push({ id: `scrap-${center.id}`, severity: scrapRate > 10 ? 'CRITICAL' : 'WARNING', title: `${center.name}: هالك مرتفع`, detail: `نسبة الهالك ${scrapRate.toFixed(1)}%.` });
      if (down && down.minutes > 60) rows.push({ id: `down-${center.id}`, severity: 'WARNING', title: `${center.name}: توقف طويل`, detail: `${down.minutes} دقيقة توقف اليوم (${down.events} حدث).` });
    }
    return rows.sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'CRITICAL' ? -1 : 1)).slice(0, 12);
  }, [data.workCenters, liveByCenter, oeeByCenter, downtimeByCenter]);

  const submitModal = async () => {
    if (!modal || busy) return;
    setBusy(true);
    try {
      if (modal.kind === 'downtime') {
        await service.recordDowntime({
          idempotencyKey: nextSubmitKey(modalKeyRef),
          workCenterId: modal.workCenter.id,
          minutes: Number(minutes) || 0,
          reason: reason || undefined,
        });
        resetSubmitKey(modalKeyRef);
        toast.success('تم تسجيل التوقف.');
      } else {
        await service.createMaintenance({
          idempotencyKey: nextSubmitKey(modalKeyRef),
          workCenterId: modal.workCenter.id,
          equipmentName: modal.workCenter.name,
          maintenanceType: 'CORRECTIVE',
          notes: reason || `طلب صيانة من متابعة الخطوط — ${modal.workCenter.name}`,
        });
        resetSubmitKey(modalKeyRef);
        toast.success('تم إرسال طلب الصيانة.');
      }
      setModal(null);
      setReason('');
      reload();
    } catch (error: any) {
      toast.error(error?.message || 'تعذر تنفيذ الإجراء.');
    } finally {
      setBusy(false);
    }
  };

  const renderMachine = (wc: any) => {
    const status = statusOf(wc);
    const running = runningByCenter.get(wc.id);
    const scheduled = scheduledByCenter.get(wc.id);
    const down = downtimeByCenter.get(wc.id);
    const maint = maintenanceByCenter.get(wc.id) || [];
    const oee: any = oeeByCenter.get(wc.id);
    const card = liveByCenter.get(wc.id);
    const energy = energyByCenter.get(wc.id);
    const aps = apsByCenter.get(wc.id);
    const ratePerHour = oee?.runMinutes > 0
      ? Math.round(((Number(oee.totalCount) || 0) / (Number(oee.runMinutes) / 60)) * 10) / 10
      : null;
    const scrapRate = oee?.totalCount
      ? Math.round(((Number(oee.scrapCount) || 0) / Number(oee.totalCount)) * 1000) / 10
      : null;
    const isOpen = expanded === wc.id;
    return (
      <div key={wc.id} className="rounded-xl border border-line bg-surface">
        <button
          className="flex w-full items-center justify-between gap-2 p-3 text-start"
          onClick={() => setExpanded(isOpen ? null : wc.id)}
        >
          <div className="flex items-center gap-2">
            <span className={`h-2.5 w-2.5 rounded-full ${status.dot}`} />
            <div>
              <p className="text-sm font-black text-ink">{wc.name}</p>
              <p className="font-mono text-[10px] text-muted">{wc.code}</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${status.className}`}>{status.label}</span>
            {oee?.oeePercent != null && (
              <span className="rounded-full bg-surface-sunken px-2 py-0.5 text-[10px] font-bold text-ink-secondary" title="OEE">OEE {oee.oeePercent}%</span>
            )}
            {(aps?.isBottleneck || (aps?.utilizationPercent ?? 0) > 100) && (
              <span className="rounded-full bg-danger-soft px-2 py-0.5 text-[10px] font-bold text-danger" title="مركز اختناق">اختناق</span>
            )}
            {(card?.status === 'OFFLINE' || card?.stale) && (
              <span className="flex items-center gap-0.5 rounded-full bg-surface-sunken px-2 py-0.5 text-[10px] font-bold text-muted" title="انقطاع اتصال"><WifiOff className="h-3 w-3" /> منقطع</span>
            )}
            {isOpen ? <ChevronUp className="h-4 w-4 text-muted" /> : <ChevronDown className="h-4 w-4 text-muted" />}
          </div>
        </button>

        {isOpen && (
          <div className="space-y-2 border-t border-line p-3 text-xs">
            {running && (
              <div className="rounded-lg bg-success-soft p-2">
                <p className="font-black text-success">أمر التشغيل الحالي</p>
                <p className="mt-0.5 text-ink-secondary">
                  <span className="font-mono">{running.order.orderNumber}</span> — {running.order.productName}
                  {' · '}الكمية {running.order.producedQty || 0}/{running.order.quantity}
                </p>
                {statusBadge(running.order.status)}
                <p className="mt-1 text-muted">العملية #{running.op.sequence} — {running.op.workCenterName || wc.name}{running.op.operatorName ? ` · ${running.op.operatorName}` : ''}</p>
              </div>
            )}
            {!running && scheduled && (
              <div className="rounded-lg bg-accent-soft p-2">
                <p className="font-black text-primary">الأمر المجدول تالياً</p>
                <p className="mt-0.5 text-ink-secondary">
                  <span className="font-mono">{scheduled.order.orderNumber}</span> — {scheduled.order.productName}
                </p>
              </div>
            )}
            {!running && !scheduled && <p className="text-muted">لا يوجد أمر تشغيل على هذه الماكينة حالياً.</p>}

            {down && down.minutes > 0 && (
              <p className="rounded-lg bg-danger-soft p-2 text-danger">
                توقف اليوم: {down.minutes} دقيقة ({down.events} حدث){down.latest?.reason ? ` — ${down.latest.reason}` : ''}
              </p>
            )}
            {maint.map((rec: any) => (
              <p key={rec.id} className="rounded-lg bg-warning-soft p-2 text-warning">
                صيانة {rec.maintenanceType === 'PREVENTIVE' ? 'وقائية' : rec.maintenanceType === 'CORRECTIVE' ? 'تصحيحية' : 'تنبؤية'} — {rec.status === 'IN_PROGRESS' ? 'جارية' : `مجدولة ${rec.scheduledDate || ''}`}
              </p>
            ))}

            <div className="grid grid-cols-2 gap-1 rounded-lg bg-surface-sunken p-2 text-[10px] sm:grid-cols-3">
              <div><span className="text-muted">الفعلي/المستهدف: </span><b>{card ? `${card.producedQty}/${card.targetQty ?? '—'}` : '—'}</b></div>
              <div><span className="text-muted">معدل/ساعة: </span><b>{ratePerHour ?? '—'}</b></div>
              <div><span className="text-muted">Cycle Time: </span><b>{oee?.idealCycleMinutes ?? '—'} د</b></div>
              <div><span className="text-muted">الهالك: </span><b className={scrapRate && scrapRate > 5 ? 'text-danger' : ''}>{scrapRate == null ? '—' : `${scrapRate}%`}</b></div>
              <div><span className="text-muted">طاقة: </span><b>{energy ? energy.totalCost.toLocaleString() : '—'}</b></div>
              <div><span className="text-muted">الاتصال: </span><b>{card?.controllerRef || card?.source || (card ? 'غير متصل' : 'بدون بيانات')}</b></div>
              {card?.lastSeenAt && <div className="col-span-2 text-muted sm:col-span-3">آخر إشارة: {card.lastSeenAt.slice(0, 16).replace('T', ' ')}</div>}
            </div>
            {oee && (
              <div className="grid grid-cols-4 gap-1 rounded-lg bg-surface-sunken p-2 text-center">
                <div><p className="text-[10px] text-muted">التوافر</p><p className="font-black">{oee.availabilityPercent ?? '—'}%</p></div>
                <div><p className="text-[10px] text-muted">الأداء</p><p className="font-black">{oee.performancePercent ?? '—'}%</p></div>
                <div><p className="text-[10px] text-muted">الجودة</p><p className="font-black">{oee.qualityPercent ?? '—'}%</p></div>
                <div><p className="text-[10px] text-muted">OEE</p><p className="font-black">{oee.oeePercent ?? '—'}%</p></div>
              </div>
            )}

            {(canRecordDowntime || canRequestMaint) && (
              <div className="flex flex-wrap gap-2 pt-1">
                {canRecordDowntime && (
                  <button
                    className="flex items-center gap-1 rounded-lg bg-warning-soft px-2.5 py-1.5 text-xs font-bold text-warning"
                    onClick={() => { setModal({ kind: 'downtime', workCenter: wc }); setMinutes('30'); setReason(''); }}
                  >
                    <Activity className="h-3.5 w-3.5" /> تسجيل توقف
                  </button>
                )}
                {canRequestMaint && (
                  <button
                    className="flex items-center gap-1 rounded-lg bg-accent-soft px-2.5 py-1.5 text-xs font-bold text-primary"
                    onClick={() => { setModal({ kind: 'maintenance', workCenter: wc }); setReason(''); }}
                  >
                    <Wrench className="h-3.5 w-3.5" /> طلب صيانة
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  const kpis = [
    { label: 'خطوط الإنتاج', value: lines.groups.length, icon: <Factory className="h-4 w-4" /> },
    { label: 'ماكينات تعمل', value: [...runningByCenter.keys()].length, icon: <Activity className="h-4 w-4" /> },
    { label: 'متوقفة اليوم', value: [...downtimeByCenter.values()].filter((d) => d.minutes > 0).length, icon: <Gauge className="h-4 w-4" /> },
    { label: 'في صيانة', value: maintenanceByCenter.size, icon: <Wrench className="h-4 w-4" /> },
  ];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {kpis.map((kpi) => (
          <div key={kpi.label} className="flex items-center gap-3 rounded-xl border border-line bg-surface p-4">
            <span className="text-primary">{kpi.icon}</span>
            <div>
              <p className="text-[11px] font-bold text-muted">{kpi.label}</p>
              <p className="text-xl font-black text-ink">{kpi.value}</p>
            </div>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-surface px-3 py-2 text-[10px] text-muted">
        <span className={`flex items-center gap-1 rounded-full px-2 py-0.5 font-bold ${gateway?.enabled ? 'bg-success-soft text-success' : 'bg-surface-sunken text-muted'}`}>
          {gateway?.enabled ? <Activity className="h-3 w-3" /> : <WifiOff className="h-3 w-3" />}
          بوابة الماكينات: {gateway?.enabled ? 'مفعّلة' : 'غير مفعّلة'}
        </span>
        {gateway?.url && <span dir="ltr">{gateway.url}</span>}
        {live?.generatedAt && <span>آخر لقطة حية: {live.generatedAt.slice(0, 16).replace('T', ' ')}</span>}
        {live && <span>تشغيل {live.totals.running} · خمول {live.totals.idle} · توقف {live.totals.stopped} · أعطال {live.totals.breakdown} · صيانة {live.totals.maintenance} · منقطع {live.totals.offline}</span>}
      </div>

      {lines.groups.map(({ line, centers }) => {
        const summary = lineSummaries.find((row) => row.id === line.id);
        return (
          <div key={line.id} className="rounded-2xl border border-line bg-surface-sunken/50 p-3">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-black text-ink">
                {line.name}
                {line.code && <span className="mr-2 font-mono text-[11px] text-muted">{line.code}</span>}
              </h3>
              <div className="flex flex-wrap items-center gap-1 text-[10px]">
                <span className={`rounded-full px-2 py-0.5 font-bold ${(summary?.oee ?? 0) >= 65 ? 'bg-success-soft text-success' : (summary?.oee ?? 0) >= 40 ? 'bg-warning-soft text-warning' : 'bg-danger-soft text-danger'}`}>OEE {summary?.oee ?? '—'}%</span>
                <span className="rounded-full bg-surface px-2 py-0.5">إنتاج {summary?.produced ?? 0}/{summary?.target || '—'}</span>
                <span className="rounded-full bg-surface px-2 py-0.5">هالك {summary?.scrapRate == null ? '—' : `${summary.scrapRate}%`}</span>
                <span className="rounded-full bg-surface px-2 py-0.5">توقف {summary?.downtime ?? 0} د</span>
                <span className="rounded-full bg-surface px-2 py-0.5">طاقة {summary?.energyCost.toLocaleString() ?? '—'}</span>
                {summary?.bottleneck && <span className="rounded-full bg-danger-soft px-2 py-0.5 font-bold text-danger">اختناق</span>}
                {!!summary?.offline && <span className="rounded-full bg-surface-sunken px-2 py-0.5 text-muted">{summary.offline} منقطع</span>}
                <span className="text-muted">{centers.length} ماكينة{line.branchName ? ` · ${line.branchName}` : ''}</span>
              </div>
            </div>
            {centers.length === 0 ? (
              <p className="rounded-lg border border-dashed border-line p-3 text-center text-xs text-muted">لا توجد ماكينات مرتبطة بهذا الخط.</p>
            ) : (
              <>
                <div className="mb-2 flex flex-wrap items-center gap-1 rounded-lg bg-surface p-2" aria-label={`مخطط خط ${line.name}`}>
                  {centers.map((wc: any, index: number) => {
                    const status = statusOf(wc);
                    return (
                      <React.Fragment key={wc.id}>
                        {index > 0 && <ArrowRight className="h-3 w-3 text-muted" />}
                        <span className={`flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${status.className}`}>
                          <span className={`h-1.5 w-1.5 rounded-full ${status.dot}`} />
                          {wc.name}
                        </span>
                      </React.Fragment>
                    );
                  })}
                </div>
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                  {centers.map(renderMachine)}
                </div>
              </>
            )}
          </div>
        );
      })}

      {lines.unassigned.length > 0 && (
        <div className="rounded-2xl border border-line bg-surface-sunken/50 p-3">
          <h3 className="mb-2 text-sm font-black text-ink">ماكينات بدون خط إنتاج</h3>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {lines.unassigned.map(renderMachine)}
          </div>
        </div>
      )}

      {/* تنبيهات انخفاض الأداء */}
      <div className="rounded-xl border border-line bg-surface p-3">
        <h3 className="mb-2 flex items-center gap-1.5 text-sm font-black text-ink"><AlertTriangle className="h-4 w-4 text-warning" /> تنبيهات انخفاض الأداء ({performanceAlerts.length})</h3>
        {performanceAlerts.length === 0 ? (
          <p className="rounded-lg bg-success-soft p-2 text-[11px] font-bold text-success">لا تنبيهات أداء حالية.</p>
        ) : (
          <div className="space-y-1">
            {performanceAlerts.map((alertRow) => (
              <div key={alertRow.id} className={`flex flex-wrap items-center justify-between gap-1 rounded-lg px-2 py-1 text-[11px] ${alertRow.severity === 'CRITICAL' ? 'bg-danger-soft text-danger' : 'bg-warning-soft text-warning'}`}>
                <span className="font-bold">{alertRow.title}</span>
                <span>{alertRow.detail}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* مقارنة الخطوط: الأفضل والأسوأ */}
      <div className="rounded-xl border border-line bg-surface p-3">
        <h3 className="mb-2 flex items-center gap-1.5 text-sm font-black text-ink"><BarChart3 className="h-4 w-4 text-primary" /> مقارنة الخطوط — الأفضل والأسوأ</h3>
        <SourceGate loadState={loadState} sources={['productionLines', 'oee', 'energy', 'downtime', 'orders', 'workCenters']} compact>
        <DataTable
          ariaLabel="مقارنة أداء خطوط الإنتاج"
          rows={rankedLines}
          rowKey={(row) => row.id}
          dense
          minWidth={1000}
          columns={[
            {
              key: 'rank', header: 'الترتيب',
              render: (row, index) => (
                <span className="flex items-center gap-1 font-bold">
                  {index + 1}
                  {index === 0 && <span className="rounded-full bg-success-soft px-1.5 py-0.5 text-[9px] text-success">الأفضل</span>}
                  {index === rankedLines.length - 1 && rankedLines.length > 1 && <span className="rounded-full bg-danger-soft px-1.5 py-0.5 text-[9px] text-danger">الأسوأ</span>}
                </span>
              ),
            },
            { key: 'name', header: 'الخط', render: (row) => <span className="font-bold text-ink">{row.name}<span className="block font-mono text-[10px] text-muted">{row.code}</span></span> },
            { key: 'centers', header: 'ماكينات', render: (row) => row.centers },
            { key: 'oee', header: 'OEE', render: (row) => <span className={`font-black ${(row.oee ?? 0) >= 65 ? 'text-success' : (row.oee ?? 0) >= 40 ? 'text-warning' : 'text-danger'}`}>{row.oee ?? '—'}%</span> },
            { key: 'a', header: 'توافر', render: (row) => row.availability ?? '—' },
            { key: 'p', header: 'أداء', render: (row) => row.performance ?? '—' },
            { key: 'q', header: 'جودة', render: (row) => row.quality ?? '—' },
            { key: 'output', header: 'فعلي/مستهدف', render: (row) => `${row.produced}/${row.target || '—'}` },
            { key: 'rate', header: 'معدل/ساعة', render: (row) => row.ratePerHour ?? '—' },
            { key: 'scrap', header: 'هالك', render: (row) => row.scrapRate == null ? '—' : <span className={row.scrapRate > 5 ? 'font-bold text-danger' : ''}>{row.scrapRate}%</span> },
            { key: 'down', header: 'توقف (د)', render: (row) => row.downtime },
            { key: 'energy', header: 'طاقة', render: (row) => row.energyCost.toLocaleString() },
            { key: 'orders', header: 'أوامر', render: (row) => row.activeOrders },
            { key: 'flag', header: 'الحالة', render: (row) => row.bottleneck ? <span className="font-bold text-danger">اختناق</span> : row.offline ? <span className="text-muted">منقطع</span> : <span className="text-success">سليم</span> },
          ]}
          emptyTitle="لا توجد خطوط للمقارنة."
        />
        </SourceGate>
      </div>

      {/* Pareto وأثر التوقف على الوردية */}
      <div className="grid gap-3 lg:grid-cols-2">
        <div className="rounded-xl border border-line bg-surface p-3">
          <h3 className="mb-2 flex items-center gap-1.5 text-sm font-black text-ink"><TrendingDown className="h-4 w-4 text-danger" /> Pareto أسباب التوقف وفقد الإنتاجية</h3>
          <SourceGate loadState={loadState} sources={['downtime', 'oee']} compact>
          {paretoRows.length === 0 ? <p className="text-[11px] text-muted">لا توجد أسباب توقف مسجلة.</p> : (
            <div className="space-y-1">
              {paretoRows.slice(0, 10).map((row) => (
                <div key={row.reason} className="text-[11px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-bold text-ink">{row.reason}</span>
                    <span className="shrink-0 text-muted">{Math.round(row.minutes)} د · {row.share}% · تراكمي {row.cumulative}%</span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-surface-sunken">
                    <div className={`h-full rounded-full ${row.cumulative <= 80 ? 'bg-danger' : 'bg-warning'}`} style={{ width: `${row.share}%` }} />
                  </div>
                </div>
              ))}
              <p className="pt-1 text-[10px] text-muted">الأسباب حتى 80% التراكمي هي أولوية التحسين.</p>
            </div>
          )}
          </SourceGate>
        </div>

        <div className="rounded-xl border border-line bg-surface p-3">
          <h3 className="mb-2 flex items-center gap-1.5 text-sm font-black text-ink"><Clock className="h-4 w-4 text-primary" /> أثر التوقف على إنتاج الوردية (7 أيام)</h3>
          <DataTable
            ariaLabel="أثر التوقف على إنتاج الورديات"
            rows={shiftImpact}
            rowKey={(row) => row.key}
            dense
            columns={[
              { key: 'shift', header: 'الوردية', render: (row) => row.label },
              { key: 'out', header: 'منتج/مستهدف', render: (row) => `${row.produced}/${row.target}` },
              { key: 'down', header: 'توقف (د)', render: (row) => row.downtime },
              { key: 'planned', header: 'مخطط (د)', render: (row) => row.planned },
              { key: 'impact', header: 'أثر التوقف', render: (row) => row.impactPercent == null ? '—' : <span className={`font-bold ${row.impactPercent > 20 ? 'text-danger' : row.impactPercent > 10 ? 'text-warning' : 'text-success'}`}>{row.impactPercent}%</span> },
              { key: 'oee', header: 'OEE', render: (row) => row.oee ?? '—' },
              { key: 'scrap', header: 'هالك', render: (row) => row.scrapRate == null ? '—' : `${row.scrapRate}%` },
            ]}
            emptyTitle="لا توجد بيانات ورديات في الفترة."
          />
        </div>
      </div>

      {/* Cycle time لكل منتج */}
      <div className="rounded-xl border border-line bg-surface p-3">
        <h3 className="mb-2 flex items-center gap-1.5 text-sm font-black text-ink"><Gauge className="h-4 w-4 text-primary" /> Cycle Time ومعدلات الجودة لكل منتج (7 أيام)</h3>
        <DataTable
          ariaLabel="زمن الدورة لكل منتج"
          rows={[...productBreakdown].sort((a, b) => (b.idealCycleMinutes ?? 0) - (a.idealCycleMinutes ?? 0))}
          rowKey={(row) => row.key}
          dense
          columns={[
            { key: 'product', header: 'المنتج', render: (row) => <span className="font-bold text-ink">{row.label}</span> },
            { key: 'cycle', header: 'Cycle Time (د)', render: (row) => row.idealCycleMinutes ?? '—' },
            { key: 'run', header: 'دقائق تشغيل', render: (row) => Math.round(row.runMinutes) },
            { key: 'produced', header: 'منتج', render: (row) => row.producedQty },
            { key: 'good', header: 'سليم', render: (row) => row.goodQty },
            { key: 'scrap', header: 'هالك', render: (row) => row.scrapQty },
            { key: 'rate', header: 'معدل/ساعة', render: (row) => row.runMinutes > 0 ? Math.round((row.producedQty / (row.runMinutes / 60)) * 10) / 10 : '—' },
            { key: 'quality', header: 'الجودة', render: (row) => row.qualityPercent ?? '—' },
            { key: 'oee', header: 'OEE', render: (row) => row.oeePercent ?? '—' },
          ]}
          emptyTitle="لا توجد بيانات منتجات في الفترة."
        />
      </div>

      {/* الصيانة الحالية والقادمة */}
      <div className="rounded-xl border border-line bg-surface p-3">
        <h3 className="mb-2 flex items-center gap-1.5 text-sm font-black text-ink"><Wrench className="h-4 w-4 text-primary" /> الصيانة الحالية والقادمة</h3>
        <SourceGate loadState={loadState} sources={['maintenanceAlerts', 'maintenance']} compact>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          <div className="rounded-lg border border-danger-border bg-danger-soft/30 p-2 text-[11px]">
            <div className="font-black text-danger">متأخرة ({data.maintenanceAlerts.overdue.length})</div>
            {data.maintenanceAlerts.overdue.length === 0 ? <p className="text-muted">لا يوجد.</p> : data.maintenanceAlerts.overdue.slice(0, 5).map((row) => <p key={row.id}>{row.equipmentName} · {row.scheduledDate || '—'}</p>)}
          </div>
          <div className="rounded-lg border border-warning-border bg-warning-soft/30 p-2 text-[11px]">
            <div className="font-black text-warning">قادمة خلال 7 أيام ({data.maintenanceAlerts.dueSoon.length})</div>
            {data.maintenanceAlerts.dueSoon.length === 0 ? <p className="text-muted">لا يوجد.</p> : data.maintenanceAlerts.dueSoon.slice(0, 5).map((row) => <p key={row.id}>{row.equipmentName} · {row.scheduledDate || '—'}</p>)}
          </div>
          <div className="rounded-lg border border-line bg-surface-muted p-2 text-[11px]">
            <div className="font-black text-ink">جارية الآن ({data.maintenance.filter((row) => row.status === 'IN_PROGRESS').length})</div>
            {data.maintenance.filter((row) => row.status === 'IN_PROGRESS').length === 0 ? <p className="text-muted">لا يوجد.</p> : data.maintenance.filter((row) => row.status === 'IN_PROGRESS').slice(0, 5).map((row) => <p key={row.id}>{row.equipmentName} · {row.maintenanceType}</p>)}
          </div>
        </div>
        </SourceGate>
      </div>

      <Modal
        open={!!modal}
        onClose={() => !busy && setModal(null)}
        title={modal?.kind === 'downtime' ? `تسجيل توقف — ${modal.workCenter.name}` : `طلب صيانة — ${modal?.workCenter.name || ''}`}
        size="sm"
        busy={busy}
        footer={
          <>
            <button disabled={busy} onClick={() => setModal(null)} className="rounded-lg px-3 py-1.5 text-sm text-ink-secondary">إلغاء</button>
            <button disabled={busy} onClick={submitModal} className="rounded-lg bg-primary px-4 py-1.5 text-sm font-bold text-white">تأكيد</button>
          </>
        }
      >
        <div className="space-y-3">
          {modal?.kind === 'downtime' && (
            <label className="block text-xs font-bold text-ink-secondary">
              مدة التوقف (دقيقة)
              <input type="number" min="0" value={minutes} onChange={(e) => setMinutes(e.target.value)} className="mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm" />
            </label>
          )}
          <label className="block text-xs font-bold text-ink-secondary">
            {modal?.kind === 'maintenance' ? 'وصف العطل / الطلب' : 'سبب التوقف'}
            <input type="text" value={reason} onChange={(e) => setReason(e.target.value)} className="mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm" />
          </label>
        </div>
      </Modal>
    </div>
  );
};
