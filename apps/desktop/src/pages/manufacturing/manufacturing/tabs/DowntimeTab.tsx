import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle, BarChart3, CalendarClock, Clock, Download, FileText, Gauge,
  ListChecks, Plus, Radio, Search, Wrench, XCircle,
} from 'lucide-react';
import { DataTable } from '../../../../components/ui/DataTable';
import { Modal } from '../../../../components/ui/Modal';
import { usePermission } from '../../../../hooks/domains/auth/usePermission';
import type { TabProps } from './OverviewTab';
import { SourceGate } from '../ManufacturingSource';
import { nextSubmitKey, resetSubmitKey } from '../../../../utils/manufacturing/submitKey';
import type {
  CorrectiveActionStatus, DowntimeAnalytics, DowntimeCorrectiveAction, DowntimeCorrectiveActionInput,
  DowntimeFilter, DowntimeParetoRow, DowntimePartInput, DowntimeReasonCode, DowntimeRecord,
  DowntimeReportRow, DowntimeScheduleImpact, DowntimeType, OeeAnalyticsResult,
} from '../../../../services/domains/manufacturing/ManufacturingService/types';

interface DowntimeForm {
  workCenterId: string;
  productionLineId: string;
  machineId: string;
  productionOrderId: string;
  minutes: string;
  reason: string;
  downtimeType: DowntimeType;
  reasonCodeId: string;
  subReasonCodeId: string;
  startedAt: string;
  endedAt: string;
  detectedAt: string;
  respondedAt: string;
  repairedAt: string;
  planned: boolean;
  plannedSource: 'NONE' | 'MAINTENANCE' | 'SCHEDULE';
  responsibleName: string;
  lostQuantity: string;
  lostQuantityUnit: string;
  shiftName: string;
  shiftDate: string;
  notes: string;
}

const EMPTY_FORM: DowntimeForm = {
  workCenterId: '', productionLineId: '', machineId: '', productionOrderId: '', minutes: '', reason: '',
  downtimeType: 'BREAKDOWN', reasonCodeId: '', subReasonCodeId: '', startedAt: '', endedAt: '',
  detectedAt: '', respondedAt: '', repairedAt: '', planned: false, plannedSource: 'NONE',
  responsibleName: '', lostQuantity: '', lostQuantityUnit: '', shiftName: '', shiftDate: '', notes: '',
};

const DOWNTIME_TYPE_OPTIONS: Array<{ value: DowntimeType; label: string }> = [
  { value: 'BREAKDOWN', label: 'عطل' },
  { value: 'PLANNED_MAINTENANCE', label: 'صيانة مجدولة' },
  { value: 'CHANGEOVER', label: 'تغيير/تجهيز' },
  { value: 'QUALITY', label: 'وقف جودة' },
  { value: 'OPERATOR', label: 'عامل/انتظار' },
  { value: 'OTHER', label: 'أخرى' },
];
const DOWNTIME_TYPE_LABEL: Record<string, string> = Object.fromEntries(DOWNTIME_TYPE_OPTIONS.map((o) => [o.value, o.label]));
const STATUS_LABEL: Record<string, { label: string; cls: string }> = {
  OPEN: { label: 'مفتوح', cls: 'bg-warning-soft text-warning' },
  PENDING_CLASSIFICATION: { label: 'بانتظار التصنيف', cls: 'bg-warning-soft text-warning' },
  CONFIRMED: { label: 'معتمد', cls: 'bg-success-soft text-success' },
  CANCELLED: { label: 'ملغى', cls: 'bg-surface-sunken text-muted' },
};

const fmtMinutes = (minutes: number) => {
  const m = Math.round(minutes);
  if (m < 60) return `${m} د`;
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return rem ? `${h}س ${rem}د` : `${h}س`;
};
const toLocalInput = (iso?: string | null): string => {
  if (!iso) return '';
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  const d = new Date(t);
  return new Date(t - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};
const toIso = (local?: string): string | undefined => (local ? new Date(local).toISOString() : undefined);
const minutesBetween = (start?: string, end?: string): number | null => {
  if (!start || !end) return null;
  const a = Date.parse(start); const b = Date.parse(end);
  return Number.isFinite(a) && Number.isFinite(b) ? Math.max(0, Math.round(((b - a) / 60000) * 100) / 100) : null;
};
const inputCls = 'w-full rounded-lg border border-line px-2 py-1.5 text-xs';

export const DowntimeTab: React.FC<TabProps> = ({ service, data, reload, canManage, toast, loadState }) => {
  const can = usePermission();
  const canRecord = canManage || can('manufacturing.maintenance.manage');
  const recordKeyRef = React.useRef('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [wcFilter, setWcFilter] = useState('');
  const [lineFilter, setLineFilter] = useState('');
  const [machineFilter, setMachineFilter] = useState('');
  const [plannedFilter, setPlannedFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [search, setSearch] = useState('');
  const [form, setForm] = useState<DowntimeForm | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [autoOpen, setAutoOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [oee, setOee] = useState<OeeAnalyticsResult | null>(null);
  const [busy, setBusy] = useState(false);

  const filter: DowntimeFilter = useMemo(() => ({
    from: from || undefined, to: to || undefined,
    workCenterId: wcFilter || undefined, productionLineId: lineFilter || undefined,
    machineId: machineFilter || undefined,
    planned: plannedFilter === '' ? undefined : plannedFilter === '1',
    status: (statusFilter || undefined) as DowntimeFilter['status'],
  }), [from, to, wcFilter, lineFilter, machineFilter, plannedFilter, statusFilter]);

  const reasonCodes = useMemo(() => {
    try { return service.getDowntimeReasonCodes(); }
    catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : 'تعذر تحميل أكواد أسباب التوقف.');
      return [] as DowntimeReasonCode[];
    }
  }, [service, toast]);

  const reasonOptions = useMemo(() => {
    const byParent = new Map<string, DowntimeReasonCode[]>();
    for (const c of reasonCodes) {
      const k = c.parentId || '';
      byParent.set(k, [...(byParent.get(k) || []), c]);
    }
    const out: Array<{ code: DowntimeReasonCode; depth: number }> = [];
    const walk = (parent: string, depth: number) => {
      for (const c of byParent.get(parent) || []) { out.push({ code: c, depth }); walk(c.id, depth + 1); }
    };
    walk('', 0);
    return out;
  }, [reasonCodes]);

  const descendantsOf = (mainId: string): DowntimeReasonCode[] => {
    if (!mainId) return [];
    const out: DowntimeReasonCode[] = [];
    const stack = [mainId];
    while (stack.length) {
      const cur = stack.pop()!;
      for (const c of reasonCodes) {
        if ((c.parentId || '') === cur) { out.push(c); stack.push(c.id); }
      }
    }
    return out;
  };

  const rows = useMemo(() => data.downtime.filter((row) => {
    if (wcFilter && row.workCenterId !== wcFilter) return false;
    if (lineFilter && row.productionLineId !== lineFilter) return false;
    if (machineFilter && row.machineId !== machineFilter) return false;
    if (plannedFilter !== '' && row.planned !== (plannedFilter === '1')) return false;
    if (statusFilter && row.status !== statusFilter) return false;
    const day = String(row.startedAt || row.createdAt || '').slice(0, 10);
    if (from && day < from) return false;
    if (to && day > to) return false;
    if (search) {
      const hay = `${row.workCenterName || ''} ${row.machineName || ''} ${row.productionLineName || ''} ${row.orderNumber || ''} ${row.reason || ''} ${row.reasonCodeName || ''}`;
      if (!hay.includes(search)) return false;
    }
    return true;
  }).sort((a, b) => String(b.startedAt || b.createdAt).localeCompare(String(a.startedAt || a.createdAt))), [data.downtime, wcFilter, lineFilter, machineFilter, plannedFilter, statusFilter, from, to, search]);

  const pareto = useMemo<DowntimeParetoRow[]>(() => {
    try { return service.getDowntimePareto(filter); } catch { return []; }
  }, [service, filter, data.downtime]);
  const analytics = useMemo<DowntimeAnalytics | null>(() => {
    try { return service.getDowntimeAnalytics(filter); } catch { return null; }
  }, [service, filter, data.downtime]);
  const recurring = useMemo(() => {
    try { return service.getRecurringDowntimeReasons(3, filter); } catch { return []; }
  }, [service, filter, data.downtime]);

  const totalMinutes = analytics?.totalMinutes ?? rows.reduce((sum, row) => sum + (Number(row.minutes) || 0), 0);
  const unplannedMinutes = analytics?.unplannedMinutes ?? rows.filter((r) => !r.planned).reduce((sum, r) => sum + (Number(r.minutes) || 0), 0);
  const pending = analytics?.pendingClassification ?? rows.filter((r) => r.status === 'PENDING_CLASSIFICATION').length;
  const maxPareto = Math.max(1, ...pareto.map((p) => p.minutes));

  const openForm = () => {
    const now = toLocalInput(new Date().toISOString());
    setForm({ ...EMPTY_FORM, startedAt: now, shiftDate: new Date().toISOString().slice(0, 10) });
  };

  const setTime = (patch: Partial<DowntimeForm>) => {
    setForm((prev) => {
      if (!prev) return prev;
      const next = { ...prev, ...patch };
      const computed = minutesBetween(next.startedAt, next.endedAt);
      if (computed != null) next.minutes = String(computed);
      return next;
    });
  };

  const submit = async () => {
    if (!form || busy) return;
    const minutes = Number(form.minutes);
    if (!Number.isFinite(minutes) || minutes <= 0) {
      toast.error('أدخل مدة توقف صحيحة أكبر من صفر أو وقت بداية ونهاية.');
      return;
    }
    setBusy(true);
    try {
      const planned = form.planned;
      await service.recordDowntime({
        idempotencyKey: nextSubmitKey(recordKeyRef),
        workCenterId: form.workCenterId || undefined,
        productionLineId: form.productionLineId || undefined,
        machineId: form.machineId || undefined,
        productionOrderId: form.productionOrderId || undefined,
        minutes,
        reason: form.reason || undefined,
        downtimeType: form.downtimeType || 'OTHER',
        reasonCodeId: form.reasonCodeId || undefined,
        subReasonCodeId: form.subReasonCodeId || undefined,
        startedAt: toIso(form.startedAt),
        endedAt: toIso(form.endedAt),
        detectedAt: toIso(form.detectedAt),
        respondedAt: toIso(form.respondedAt),
        repairedAt: toIso(form.repairedAt),
        planned,
        plannedSource: form.plannedSource,
        responsibleName: form.responsibleName || undefined,
        lostQuantity: form.lostQuantity === '' ? undefined : Number(form.lostQuantity),
        lostQuantityUnit: form.lostQuantityUnit || undefined,
        shiftName: form.shiftName || undefined,
        shiftDate: form.shiftDate || undefined,
        notes: form.notes || undefined,
      });
      toast.success('تم تسجيل التوقف.');
      setForm(null);
      resetSubmitKey(recordKeyRef);
      reload();
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : 'تعذر تسجيل التوقف.');
    } finally {
      setBusy(false);
    }
  };

  const requestMaintenance = async (row: DowntimeRecord) => {
    try {
      const created = await service.createMaintenance({
        workCenterId: row.workCenterId || undefined,
        equipmentName: row.machineName || row.workCenterName || 'معدات الإنتاج',
        maintenanceType: 'CORRECTIVE',
        notes: `طلب صيانة بسبب توقف ${fmtMinutes(Number(row.minutes) || 0)} — ${row.reason || 'بدون سبب'}${row.orderNumber ? ` — ${row.orderNumber}` : ''}`,
      });
      if (created?.id) await service.linkDowntimeToMaintenance(row.id, created.id);
      toast.success('تم إرسال طلب الصيانة وربطه بالتوقف.');
      reload();
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : 'تعذر إرسال طلب الصيانة.');
    }
  };

  const recalcOee = () => {
    try {
      setOee(service.getOeeAnalytics({ from: from || undefined, to: to || undefined, workCenterId: wcFilter || undefined }));
      toast.success('تم إعادة حساب OEE من بيانات التوقفات والأوامر.');
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : 'تعذر حساب OEE.');
    }
  };

  const activeOrders = data.orders.filter((order) => ['RELEASED', 'IN_PROGRESS'].includes(order.status));
  const detail = detailId ? (data.downtime.find((d) => d.id === detailId) || null) : null;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        {[
          { label: 'إجمالي دقائق التوقف', value: fmtMinutes(totalMinutes), icon: <AlertTriangle className="h-4 w-4 text-danger" /> },
          { label: 'غير مخطط', value: fmtMinutes(unplannedMinutes), icon: <Clock className="h-4 w-4 text-warning" /> },
          { label: 'أحداث التوقف', value: String(analytics?.events ?? rows.length), icon: <CalendarClock className="h-4 w-4 text-primary" /> },
          { label: 'بانتظار التصنيف', value: String(pending), icon: <ListChecks className="h-4 w-4 text-warning" /> },
          { label: 'MTTR', value: analytics?.mttrMinutes != null ? fmtMinutes(analytics.mttrMinutes) : '—', icon: <Wrench className="h-4 w-4 text-muted" /> },
        ].map((kpi) => (
          <div key={kpi.label} className="rounded-xl border border-line bg-surface p-3">
            <div className="flex items-center gap-2">{kpi.icon}<p className="text-[11px] font-bold text-muted">{kpi.label}</p></div>
            <p className="mt-1 truncate text-lg font-black text-ink">{kpi.value}</p>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <div className="rounded-xl border border-line bg-surface p-4">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="flex items-center gap-1.5 text-sm font-black text-ink"><BarChart3 className="h-4 w-4 text-danger" />تحليل Pareto لأسباب التوقف</h3>
            <span className="text-[11px] text-muted">تراكمي حتى 80% = الأسباب الجوهرية</span>
          </div>
          {pareto.length === 0 ? <p className="text-xs text-muted">لا توجد بيانات في الفترة المحددة.</p> : (
            <div className="space-y-2">
              {pareto.slice(0, 8).map((row) => (
                <div key={row.key || row.label} className="flex items-center gap-2">
                  <span className="w-40 truncate text-xs text-ink-secondary" title={row.label}>{row.code ? `${row.code} · ` : ''}{row.label}</span>
                  <div className="h-3 flex-1 overflow-hidden rounded-full bg-surface-sunken">
                    <div className={`h-full rounded-full ${row.cumulativePercent <= 80 ? 'bg-danger' : 'bg-warning'}`} style={{ width: `${(row.minutes / maxPareto) * 100}%` }} />
                  </div>
                  <span className="w-14 text-end text-xs font-bold">{fmtMinutes(row.minutes)}</span>
                  <span className="w-16 text-end text-[10px] text-muted">{row.percent}% / {row.cumulativePercent}%</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-line bg-surface p-4">
          <h3 className="mb-2 flex items-center gap-1.5 text-sm font-black text-ink"><AlertTriangle className="h-4 w-4 text-warning" />أسباب متكررة (3+ مرات)</h3>
          {recurring.length === 0 ? <p className="text-xs text-muted">لا توجد أسباب متكررة في الفترة المحددة.</p> : (
            <ul className="space-y-1 text-xs">
              {recurring.slice(0, 6).map((r) => (
                <li key={r.key || r.label} className="flex items-center gap-2 rounded bg-warning-soft/40 px-2 py-1">
                  <span className="flex-1 truncate">{r.label}</span>
                  <span className="font-bold">{r.events} مرة</span>
                  <span className="text-muted">{fmtMinutes(r.minutes)}</span>
                </li>
              ))}
            </ul>
          )}
          {analytics && (
            <div className="mt-3 grid grid-cols-2 gap-1 border-t border-line pt-2 text-[11px] text-muted">
              <span>مخطط: <b className="text-ink">{fmtMinutes(analytics.plannedMinutes)}</b></span>
              <span>مرتبط بصيانة: <b className="text-ink">{analytics.maintenanceLinked}</b></span>
              <span>MTTA: <b className="text-ink">{analytics.mttaMinutes != null ? fmtMinutes(analytics.mttaMinutes) : '—'}</b></span>
              <span>فقد إنتاج: <b className="text-ink">{analytics.lostQuantity}</b></span>
            </div>
          )}
        </div>
      </div>

      {oee && (
        <div className="rounded-xl border border-line bg-surface p-4">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="flex items-center gap-1.5 text-sm font-black"><Gauge className="h-4 w-4 text-primary" />OEE بعد إعادة الحساب</h3>
            <button onClick={() => setOee(null)} className="text-[11px] text-muted">إغلاق</button>
          </div>
          {oee.centers.length === 0 ? <p className="text-xs text-muted">لا توجد مراكز عمل في الفترة.</p> : (
            <div className="overflow-x-auto">
              <table className="w-full text-right text-[11px]">
                <thead className="text-muted"><tr><th className="px-2 py-1">مركز العمل</th><th>الإتاحة</th><th>الأداء</th><th>الجودة</th><th>OEE</th><th>توقف</th></tr></thead>
                <tbody>{oee.centers.map((c) => (
                  <tr key={c.workCenterId} className="border-t border-line">
                    <td className="px-2 py-1 font-bold">{c.name}</td>
                    <td>{c.availabilityPercent ?? '—'}%</td><td>{c.performancePercent ?? '—'}%</td>
                    <td>{c.qualityPercent ?? '—'}%</td>
                    <td className="font-black text-primary">{c.oeePercent ?? '—'}%</td>
                    <td>{fmtMinutes(c.downtimeMinutes || 0)}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
        </div>
      )}

      <div className="rounded-xl border border-line bg-surface p-3">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <h3 className="text-sm font-black text-ink">سجل التوقفات</h3>
          <div className="relative mr-auto">
            <Search className="absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="بحث بسبب أو أمر أو ماكينة…" className="w-52 rounded-lg border border-line py-1.5 pl-3 pr-8 text-xs" />
          </div>
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="rounded-lg border border-line px-2 py-1.5 text-xs" title="من تاريخ" />
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="rounded-lg border border-line px-2 py-1.5 text-xs" title="إلى تاريخ" />
          <select value={wcFilter} onChange={(e) => setWcFilter(e.target.value)} className="rounded-lg border border-line px-2 py-1.5 text-xs">
            <option value="">كل مراكز العمل</option>
            {data.workCenters.map((wc) => <option key={wc.id} value={wc.id}>{wc.name}</option>)}
          </select>
          <select value={lineFilter} onChange={(e) => setLineFilter(e.target.value)} className="rounded-lg border border-line px-2 py-1.5 text-xs">
            <option value="">كل الخطوط</option>
            {data.productionLines.map((line: any) => <option key={line.id} value={line.id}>{line.name}</option>)}
          </select>
          <select value={machineFilter} onChange={(e) => setMachineFilter(e.target.value)} className="rounded-lg border border-line px-2 py-1.5 text-xs">
            <option value="">كل الماكينات</option>
            {data.workCenters.map((wc) => <option key={wc.id} value={wc.id}>{wc.name}</option>)}
          </select>
          <select value={plannedFilter} onChange={(e) => setPlannedFilter(e.target.value)} className="rounded-lg border border-line px-2 py-1.5 text-xs">
            <option value="">مخطط وغير مخطط</option><option value="1">مخطط</option><option value="0">غير مخطط</option>
          </select>
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="rounded-lg border border-line px-2 py-1.5 text-xs">
            <option value="">كل الحالات</option>
            {Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </select>
          {canRecord && (
            <>
              <button className="flex items-center gap-1 rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-white" onClick={openForm}><Plus className="h-3.5 w-3.5" /> تسجيل توقف</button>
              <button className="flex items-center gap-1 rounded-lg border border-line px-3 py-1.5 text-xs font-bold" onClick={() => setAutoOpen(true)}><Radio className="h-3.5 w-3.5" /> كشف تلقائي</button>
            </>
          )}
          <button className="flex items-center gap-1 rounded-lg border border-line px-3 py-1.5 text-xs font-bold" onClick={() => setReportOpen(true)}><FileText className="h-3.5 w-3.5" /> تقرير الوردية</button>
          <button className="flex items-center gap-1 rounded-lg border border-line px-3 py-1.5 text-xs font-bold" onClick={recalcOee}><Gauge className="h-3.5 w-3.5" /> إعادة حساب OEE</button>
        </div>

        <SourceGate loadState={loadState} sources={['downtime', 'workCenters', 'productionLines', 'orders']} compact>
        <DataTable
          ariaLabel="سجل التوقفات"
          rows={rows}
          rowKey={(row) => row.id}
          dense
          columns={[
            { key: 'date', header: 'التاريخ', render: (row) => <span className="font-mono text-xs">{String(row.startedAt || row.createdAt || '').slice(0, 16).replace('T', ' ')}</span> },
            { key: 'scope', header: 'الماكينة/الخط/المركز', render: (row) => <span className="text-xs">{[row.machineName, row.productionLineName, row.workCenterName].filter(Boolean).join(' / ') || '—'}</span> },
            { key: 'order', header: 'أمر الإنتاج', render: (row) => row.orderNumber ? <span className="font-mono text-xs">{row.orderNumber}</span> : '—' },
            { key: 'minutes', header: 'المدة', render: (row) => <span className="font-bold text-danger">{fmtMinutes(Number(row.minutes) || 0)}</span> },
            { key: 'window', header: 'الفترة', render: (row) => row.startedAt ? `${String(row.startedAt).slice(11, 16)} ← ${row.endedAt ? String(row.endedAt).slice(11, 16) : 'مفتوح'}` : '—' },
            {
              key: 'planned', header: 'التصنيف',
              render: (row) => row.planned
                ? <span className="rounded-full bg-accent-soft px-2 py-0.5 text-[10px] font-bold text-primary">مخطط{row.plannedSource === 'MAINTENANCE' ? ' · صيانة' : ''}</span>
                : <span className="rounded-full bg-danger-soft px-2 py-0.5 text-[10px] font-bold text-danger">غير مخطط</span>,
            },
            {
              key: 'status', header: 'الحالة',
              render: (row) => <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${(STATUS_LABEL[row.status] || STATUS_LABEL.OPEN).cls}`}>{(STATUS_LABEL[row.status] || STATUS_LABEL.OPEN).label}</span>,
            },
            { key: 'reason', header: 'السبب', render: (row) => <span className="text-xs">{row.reasonCodeName || row.reason || DOWNTIME_TYPE_LABEL[row.downtimeType] || '—'}{row.subReasonCodeName ? ` / ${row.subReasonCodeName}` : ''}</span> },
            {
              key: 'action', header: 'إجراء',
              render: (row) => (
                <div className="flex flex-wrap gap-1">
                  <button className="rounded bg-surface-muted px-2 py-0.5 text-[11px] font-bold" onClick={() => setDetailId(row.id)}>تفاصيل</button>
                  {canRecord && row.workCenterId && (
                    <button className="flex items-center gap-1 rounded bg-accent-soft px-2 py-0.5 text-[11px] font-bold text-primary" onClick={() => requestMaintenance(row)}>
                      <Wrench className="h-3 w-3" /> صيانة
                    </button>
                  )}
                </div>
              ),
            },
          ]}
          emptyTitle="لا توجد توقفات مسجلة في الفترة المحددة."
        />
        </SourceGate>
      </div>

      <Modal open={!!form} onClose={() => setForm(null)} title="تسجيل توقف إنتاج" size="lg" busy={busy}>
        {form && (
          <div className="space-y-3">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label className="block"><span className="mb-1 block text-xs font-bold text-ink-secondary">مركز العمل</span>
                <select value={form.workCenterId} onChange={(e) => setForm({ ...form, workCenterId: e.target.value })} className={inputCls}><option value="">— بدون —</option>{data.workCenters.map((wc) => <option key={wc.id} value={wc.id}>{wc.name}</option>)}</select>
              </label>
              <label className="block"><span className="mb-1 block text-xs font-bold text-ink-secondary">الماكينة</span>
                <select value={form.machineId} onChange={(e) => setForm({ ...form, machineId: e.target.value })} className={inputCls}><option value="">— بدون —</option>{data.workCenters.map((wc) => <option key={wc.id} value={wc.id}>{wc.name}</option>)}</select>
              </label>
              <label className="block"><span className="mb-1 block text-xs font-bold text-ink-secondary">خط الإنتاج</span>
                <select value={form.productionLineId} onChange={(e) => setForm({ ...form, productionLineId: e.target.value })} className={inputCls}><option value="">— بدون —</option>{data.productionLines.map((line: any) => <option key={line.id} value={line.id}>{line.name}</option>)}</select>
              </label>
              <label className="block"><span className="mb-1 block text-xs font-bold text-ink-secondary">أمر الإنتاج المتأثر</span>
                <select value={form.productionOrderId} onChange={(e) => setForm({ ...form, productionOrderId: e.target.value })} className={inputCls}><option value="">— بدون —</option>{activeOrders.map((order) => <option key={order.id} value={order.id}>{order.orderNumber} — {order.productName}</option>)}</select>
              </label>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <label className="block"><span className="mb-1 block text-xs font-bold text-ink-secondary">بداية التوقف</span><input type="datetime-local" value={form.startedAt} onChange={(e) => setTime({ startedAt: e.target.value })} className={inputCls} /></label>
              <label className="block"><span className="mb-1 block text-xs font-bold text-ink-secondary">نهاية التوقف</span><input type="datetime-local" value={form.endedAt} onChange={(e) => setTime({ endedAt: e.target.value })} className={inputCls} /></label>
              <label className="block"><span className="mb-1 block text-xs font-bold text-ink-secondary">المدة (دقيقة)</span><input type="number" min="1" step="any" value={form.minutes} onChange={(e) => setForm({ ...form, minutes: e.target.value })} className={inputCls} /></label>
              <label className="block"><span className="mb-1 block text-xs font-bold text-ink-secondary">وقت الاكتشاف</span><input type="datetime-local" value={form.detectedAt} onChange={(e) => setForm({ ...form, detectedAt: e.target.value })} className={inputCls} /></label>
              <label className="block"><span className="mb-1 block text-xs font-bold text-ink-secondary">وقت الاستجابة</span><input type="datetime-local" value={form.respondedAt} onChange={(e) => setForm({ ...form, respondedAt: e.target.value })} className={inputCls} /></label>
              <label className="block"><span className="mb-1 block text-xs font-bold text-ink-secondary">وقت الإصلاح</span><input type="datetime-local" value={form.repairedAt} onChange={(e) => setForm({ ...form, repairedAt: e.target.value })} className={inputCls} /></label>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label className="block"><span className="mb-1 block text-xs font-bold text-ink-secondary">السبب الرئيسي (كود)</span>
                <select value={form.reasonCodeId} onChange={(e) => {
                  const picked = reasonCodes.find((c) => c.id === e.target.value);
                  setForm({ ...form, reasonCodeId: e.target.value, subReasonCodeId: '', downtimeType: picked?.downtimeType || form.downtimeType, reason: form.reason || picked?.name || '' });
                }} className={inputCls}><option value="">— بدون —</option>{reasonOptions.map(({ code, depth }) => <option key={code.id} value={code.id}>{`${'— '.repeat(depth)}${code.code} · ${code.name}`}</option>)}</select>
              </label>
              <label className="block"><span className="mb-1 block text-xs font-bold text-ink-secondary">السبب الفرعي</span>
                <select value={form.subReasonCodeId} onChange={(e) => setForm({ ...form, subReasonCodeId: e.target.value })} className={inputCls} disabled={!form.reasonCodeId}>
                  <option value="">— بدون —</option>{descendantsOf(form.reasonCodeId).map((code) => <option key={code.id} value={code.id}>{code.code} · {code.name}</option>)}
                </select>
              </label>
              <label className="block"><span className="mb-1 block text-xs font-bold text-ink-secondary">نوع التوقف</span>
                <select value={form.downtimeType} onChange={(e) => setForm({ ...form, downtimeType: e.target.value as DowntimeType })} className={inputCls}>{DOWNTIME_TYPE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
              </label>
              <label className="block"><span className="mb-1 block text-xs font-bold text-ink-secondary">السبب النصي</span><input value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} placeholder="عطل ماكينة، صيانة، تغيير صنف…" className={inputCls} /></label>
              <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={form.planned} onChange={(e) => setForm({ ...form, planned: e.target.checked, plannedSource: e.target.checked ? (form.plannedSource === 'NONE' ? 'SCHEDULE' : form.plannedSource) : 'NONE' })} />توقف مخطط (Planned)</label>
              <label className="block"><span className="mb-1 block text-xs font-bold text-ink-secondary">مصدر التخطيط</span>
                <select value={form.plannedSource} onChange={(e) => setForm({ ...form, plannedSource: e.target.value as DowntimeForm['plannedSource'] })} disabled={!form.planned} className={inputCls}>
                  <option value="NONE">غير مخطط</option><option value="MAINTENANCE">صيانة مخططة</option><option value="SCHEDULE">جدولة إنتاج</option>
                </select>
              </label>
              <label className="block"><span className="mb-1 block text-xs font-bold text-ink-secondary">مسؤول المعالجة</span><input value={form.responsibleName} onChange={(e) => setForm({ ...form, responsibleName: e.target.value })} placeholder="اسم المسؤول" className={inputCls} /></label>
              <label className="block"><span className="mb-1 block text-xs font-bold text-ink-secondary">الكمية المفقودة</span>
                <div className="flex gap-1"><input type="number" min="0" step="any" value={form.lostQuantity} onChange={(e) => setForm({ ...form, lostQuantity: e.target.value })} className={inputCls} /><input value={form.lostQuantityUnit} onChange={(e) => setForm({ ...form, lostQuantityUnit: e.target.value })} placeholder="وحدة" className={`${inputCls} w-24`} /></div>
              </label>
              <label className="block"><span className="mb-1 block text-xs font-bold text-ink-secondary">الوردية</span><input value={form.shiftName} onChange={(e) => setForm({ ...form, shiftName: e.target.value })} placeholder="صباحية / مسائية…" className={inputCls} /></label>
              <label className="block"><span className="mb-1 block text-xs font-bold text-ink-secondary">تاريخ الوردية</span><input type="date" value={form.shiftDate} onChange={(e) => setForm({ ...form, shiftDate: e.target.value })} className={inputCls} /></label>
            </div>
            <label className="block"><span className="mb-1 block text-xs font-bold text-ink-secondary">ملاحظات</span><textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} rows={2} className={inputCls} /></label>
            <div className="flex justify-end gap-2 pt-1">
              <button className="rounded-lg border border-line px-4 py-2 text-xs font-bold text-ink-secondary" onClick={() => setForm(null)}>إلغاء</button>
              <button className="rounded-lg bg-primary px-4 py-2 text-xs font-bold text-white disabled:opacity-50" disabled={busy} onClick={submit}>تسجيل التوقف</button>
            </div>
          </div>
        )}
      </Modal>

      {detail && (
        <DowntimeDetailModal
          record={detail}
          service={service}
          reasonOptions={reasonOptions}
          descendantsOf={descendantsOf}
          canRecord={canRecord}
          toast={toast}
          onClose={() => setDetailId(null)}
          onChanged={reload}
          onMaintenance={requestMaintenance}
        />
      )}

      <AutoDetectModal
        open={autoOpen}
        onClose={() => setAutoOpen(false)}
        service={service}
        workCenters={data.workCenters}
        toast={toast}
        reload={reload}
      />

      <DowntimeReportModal
        open={reportOpen}
        onClose={() => setReportOpen(false)}
        service={service}
        filter={filter}
        toast={toast}
      />
    </div>
  );
};

// ── Detail modal ─────────────────────────────────────────────────────────────

const DowntimeDetailModal: React.FC<{
  record: DowntimeRecord;
  service: TabProps['service'];
  reasonOptions: Array<{ code: DowntimeReasonCode; depth: number }>;
  descendantsOf: (id: string) => DowntimeReasonCode[];
  canRecord: boolean;
  toast: TabProps['toast'];
  onClose: () => void;
  onChanged: () => void;
  onMaintenance: (row: DowntimeRecord) => void;
}> = ({ record, service, reasonOptions, descendantsOf, canRecord, toast, onClose, onChanged, onMaintenance }) => {
  const [busy, setBusy] = useState(false);
  const [mainReason, setMainReason] = useState(record.reasonCodeId || '');
  const [subReason, setSubReason] = useState(record.subReasonCodeId || '');
  const [downtimeType, setDowntimeType] = useState<DowntimeType>(record.downtimeType);
  const [planned, setPlanned] = useState(record.planned);
  const [responsible, setResponsible] = useState(record.responsibleName || '');
  const [lostQty, setLostQty] = useState(record.lostQuantity != null ? String(record.lostQuantity) : '');
  const [parts, setParts] = useState<DowntimePartInput[]>([]);
  const [actions, setActions] = useState<DowntimeCorrectiveAction[]>([]);
  const [newAction, setNewAction] = useState<DowntimeCorrectiveActionInput>({ description: '', ownerName: '', dueDate: '' });
  const [impact, setImpact] = useState<DowntimeScheduleImpact | null>(null);

  const load = () => {
    try {
      setParts(service.getDowntimeParts(record.id).map((p) => ({ productId: p.productId, partName: p.partName, quantity: p.quantity, unit: p.unit, unitCost: p.unitCost, notes: p.notes })));
      setActions(service.getDowntimeCorrectiveActions(record.id));
      setImpact(service.getDowntimeScheduleImpact(record.id));
    } catch { /* detail panels are best-effort */ }
  };
  useEffect(load, [record.id]);

  const run = async (fn: () => Promise<unknown> | unknown, ok: string) => {
    setBusy(true);
    try { await fn(); toast.success(ok); load(); onChanged(); }
    catch (e: unknown) { toast.error(e instanceof Error ? e.message : 'تعذر تنفيذ العملية'); }
    finally { setBusy(false); }
  };

  const classify = () => run(() => service.classifyDowntime(record.id, {
    reasonCodeId: mainReason || undefined, subReasonCodeId: subReason || undefined,
    downtimeType, planned, plannedSource: planned ? (record.maintenanceId ? 'MAINTENANCE' : 'SCHEDULE') : 'NONE',
    responsibleName: responsible || undefined,
    lostQuantity: lostQty === '' ? undefined : Number(lostQty),
  }), 'تم اعتماد تصنيف التوقف.');

  const saveParts = () => run(() => service.replaceDowntimeParts(record.id, parts.filter((p) => p.partName?.trim())), 'تم حفظ القطع المستخدمة.');
  const saveActions = () => run(() => service.replaceDowntimeCorrectiveActions(record.id, [newAction].filter((a) => a.description?.trim())), 'تمت إضافة الإجراء التصحيحي.');
  const updateAction = (id: string, status: CorrectiveActionStatus) => run(() => service.updateDowntimeCorrectiveAction(id, status), 'تم تحديث الإجراء.');
  const cancel = () => {
    const reason = window.prompt('سبب إلغاء سجل التوقف:');
    if (!reason?.trim()) return;
    run(() => service.cancelDowntime(record.id, reason.trim()), 'تم إلغاء سجل التوقف.');
  };

  return (
    <Modal open onClose={onClose} title={`توقف ${fmtMinutes(record.minutes)} — ${record.machineName || record.workCenterName || 'غير محدد'}`} size="xl" busy={busy}
      description={`${record.startedAt ? String(record.startedAt).slice(0, 16).replace('T', ' ') : '—'} ← ${record.endedAt ? String(record.endedAt).slice(11, 16) : 'مفتوح'}`}>
      <div className="space-y-3 text-xs">
        <div className="flex flex-wrap items-center gap-2 rounded border border-line bg-surface-muted/40 px-3 py-2">
          <span className={`rounded-full px-2 py-0.5 font-bold ${(STATUS_LABEL[record.status] || STATUS_LABEL.OPEN).cls}`}>{(STATUS_LABEL[record.status] || STATUS_LABEL.OPEN).label}</span>
          <span className="rounded-full bg-surface px-2 py-0.5 font-bold">{record.source}</span>
          <span>{record.planned ? 'مخطط' : 'غير مخطط'}{record.plannedSource !== 'NONE' ? ` · ${record.plannedSource}` : ''}</span>
          {record.orderNumber && <span>أمر: {record.orderNumber}</span>}
          {record.reasonCodeName && <span>السبب: {record.reasonCodeName}{record.subReasonCodeName ? ` / ${record.subReasonCodeName}` : ''}</span>}
          {record.maintenanceId && <span className="font-bold text-info">مرتبط بصيانة: {record.maintenanceTitle || record.maintenanceId}</span>}
          {canRecord && record.status !== 'CANCELLED' && <button onClick={cancel} className="mr-auto rounded border border-danger px-2 py-0.5 font-bold text-danger">إلغاء التوقف</button>}
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Field label="الاكتشاف" value={record.detectedAt} />
          <Field label="الاستجابة" value={record.respondedAt} />
          <Field label="الإصلاح" value={record.repairedAt} />
          <Field label="مسؤول المعالجة" value={record.responsibleName} />
          <Field label="الكمية المفقودة" value={record.lostQuantity != null ? `${record.lostQuantity} ${record.lostQuantityUnit || ''}` : null} />
          <Field label="تاريخ الوردية" value={record.shiftDate} />
          <Field label="الوردية" value={record.shiftName} />
          <Field label="الماكينة/الخط" value={[record.machineName, record.productionLineName].filter(Boolean).join(' / ')} />
        </div>

        {(record.status === 'PENDING_CLASSIFICATION' || record.status === 'OPEN') && canRecord && (
          <div className="space-y-2 rounded border border-warning/40 bg-warning-soft/20 p-2">
            <h4 className="flex items-center gap-1 font-bold text-warning"><AlertTriangle className="h-3.5 w-3.5" />تصنيف السبب مطلوب قبل اعتماد التقرير النهائي</h4>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <select value={mainReason} onChange={(e) => { setMainReason(e.target.value); setSubReason(''); }} className={inputCls}><option value="">السبب الرئيسي</option>{reasonOptions.map(({ code, depth }) => <option key={code.id} value={code.id}>{`${'— '.repeat(depth)}${code.code} · ${code.name}`}</option>)}</select>
              <select value={subReason} onChange={(e) => setSubReason(e.target.value)} disabled={!mainReason} className={inputCls}><option value="">السبب الفرعي</option>{descendantsOf(mainReason).map((c) => <option key={c.id} value={c.id}>{c.code} · {c.name}</option>)}</select>
              <select value={downtimeType} onChange={(e) => setDowntimeType(e.target.value as DowntimeType)} className={inputCls}>{DOWNTIME_TYPE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
              <input value={responsible} onChange={(e) => setResponsible(e.target.value)} placeholder="مسؤول المعالجة" className={inputCls} />
              <label className="flex items-center gap-2"><input type="checkbox" checked={planned} onChange={(e) => setPlanned(e.target.checked)} />توقف مخطط</label>
              <input type="number" min="0" step="any" value={lostQty} onChange={(e) => setLostQty(e.target.value)} placeholder="الكمية المفقودة" className={inputCls} />
            </div>
            <button onClick={classify} disabled={busy} className="rounded bg-primary px-3 py-1.5 font-bold text-white">اعتماد التصنيف</button>
          </div>
        )}

        {impact && (
          <div className={`rounded border p-2 ${impact.atRisk ? 'border-danger/40 bg-danger-soft/20' : 'border-success/40 bg-success-soft/20'}`}>
            <h4 className="mb-1 flex items-center gap-1 font-bold"><CalendarClock className="h-3.5 w-3.5" />أثر التوقف على موعد أمر الإنتاج</h4>
            <div className="flex flex-wrap gap-3">
              <span>الأمر: <b>{impact.orderNumber}</b></span>
              <span>الاستحقاق: <b>{impact.dueDate || '—'}</b></span>
              <span>الإنجاز المتوقع: <b>{impact.projectedFinishDate}</b></span>
              <span className={impact.atRisk ? 'font-bold text-danger' : 'font-bold text-success'}>{impact.atRisk ? `تأخير ${impact.delayDays} يوم` : 'داخل الموعد'}</span>
              <span className="text-muted">متبقي {fmtMinutes(impact.remainingPlannedMinutes)} + توقف {fmtMinutes(impact.downtimeMinutes)}</span>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          <div className="rounded border border-line p-2">
            <div className="mb-1 flex items-center justify-between"><h4 className="flex items-center gap-1 font-bold"><Wrench className="h-3.5 w-3.5" />القطع المستخدمة</h4>
              {canRecord && <button onClick={() => setParts((p) => [...p, { partName: '', quantity: 1 }])} className="rounded border border-line px-2 py-0.5 text-[10px] font-bold">إضافة</button>}
            </div>
            {parts.length === 0 ? <p className="text-muted">لا توجد قطع مسجلة.</p> : parts.map((p, i) => (
              <div key={i} className="mb-1 flex flex-wrap items-center gap-1">
                <input value={p.partName} onChange={(e) => setParts((rows) => rows.map((r, j) => j === i ? { ...r, partName: e.target.value } : r))} placeholder="اسم القطعة" className={`${inputCls} flex-1`} disabled={!canRecord} />
                <input type="number" min="0" step="any" value={p.quantity} onChange={(e) => setParts((rows) => rows.map((r, j) => j === i ? { ...r, quantity: Number(e.target.value) } : r))} className={`${inputCls} w-16`} disabled={!canRecord} />
                <input value={p.unit || ''} onChange={(e) => setParts((rows) => rows.map((r, j) => j === i ? { ...r, unit: e.target.value } : r))} placeholder="وحدة" className={`${inputCls} w-16`} disabled={!canRecord} />
                <input type="number" min="0" step="any" value={p.unitCost ?? ''} onChange={(e) => setParts((rows) => rows.map((r, j) => j === i ? { ...r, unitCost: e.target.value === '' ? undefined : Number(e.target.value) } : r))} placeholder="تكلفة" className={`${inputCls} w-20`} disabled={!canRecord} />
                {canRecord && <button onClick={() => setParts((rows) => rows.filter((_, j) => j !== i))} className="rounded p-0.5 text-danger"><XCircle className="h-3.5 w-3.5" /></button>}
              </div>
            ))}
            {canRecord && parts.length > 0 && <button onClick={saveParts} disabled={busy} className="mt-1 rounded bg-primary px-2 py-1 text-[10px] font-bold text-white">حفظ القطع</button>}
          </div>

          <div className="rounded border border-line p-2">
            <h4 className="mb-1 flex items-center gap-1 font-bold"><ListChecks className="h-3.5 w-3.5" />الإجراءات التصحيحية</h4>
            {actions.length === 0 ? <p className="text-muted">لا توجد إجراءات.</p> : actions.map((a) => (
              <div key={a.id} className="mb-1 flex flex-wrap items-center gap-1 border-t border-line py-1">
                <span className="flex-1">{a.description}</span>
                <span className="text-muted">{a.ownerName || ''}{a.dueDate ? ` · ${a.dueDate}` : ''}</span>
                {canRecord ? (
                  <select value={a.status} onChange={(e) => updateAction(a.id, e.target.value as CorrectiveActionStatus)} className="rounded border border-line px-1 py-0.5 text-[10px]">
                    {['OPEN', 'IN_PROGRESS', 'DONE', 'VERIFIED', 'CANCELLED'].map((s) => <option key={s} value={s}>{s}</option>)}
                  </select>
                ) : <span className="rounded bg-surface-muted px-1.5 py-0.5 text-[10px] font-bold">{a.status}</span>}
              </div>
            ))}
            {canRecord && (
              <div className="mt-1 flex flex-wrap items-center gap-1">
                <input value={newAction.description} onChange={(e) => setNewAction((a) => ({ ...a, description: e.target.value }))} placeholder="إجراء لمنع التكرار" className={`${inputCls} flex-1`} />
                <input value={newAction.ownerName || ''} onChange={(e) => setNewAction((a) => ({ ...a, ownerName: e.target.value }))} placeholder="المسؤول" className={`${inputCls} w-24`} />
                <input type="date" value={newAction.dueDate || ''} onChange={(e) => setNewAction((a) => ({ ...a, dueDate: e.target.value }))} className={`${inputCls} w-32`} />
                <button onClick={saveActions} disabled={busy} className="rounded bg-primary px-2 py-1 text-[10px] font-bold text-white">إضافة</button>
              </div>
            )}
          </div>
        </div>

        {canRecord && !record.maintenanceId && (
          <button onClick={() => onMaintenance(record)} className="inline-flex items-center gap-1 rounded border border-line px-3 py-1.5 font-bold"><Wrench className="h-3.5 w-3.5" />إنشاء أمر صيانة وربطه</button>
        )}
      </div>
    </Modal>
  );
};

const Field: React.FC<{ label: string; value?: string | null }> = ({ label, value }) => (
  <div className="rounded bg-surface-muted/50 px-2 py-1">
    <span className="block text-[10px] text-muted">{label}</span>
    <span className="font-bold">{value || '—'}</span>
  </div>
);

// ── Auto detection ──────────────────────────────────────────────────────────

const AutoDetectModal: React.FC<{
  open: boolean;
  onClose: () => void;
  service: TabProps['service'];
  workCenters: TabProps['data']['workCenters'];
  toast: TabProps['toast'];
  reload: () => void;
}> = ({ open, onClose, service, workCenters, toast, reload }) => {
  const [settings, setSettings] = useState({ enabled: true, thresholdMinutes: 15, lookbackHours: 24 });
  const [workCenterId, setWorkCenterId] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) return;
    try { setSettings(service.getDowntimeAutoSettings()); } catch { /* defaults */ }
  }, [open, service]);
  const save = async () => {
    setBusy(true);
    try { setSettings(await service.saveDowntimeAutoSettings(settings)); toast.success('تم حفظ إعدادات الكشف.'); }
    catch (e: unknown) { toast.error(e instanceof Error ? e.message : 'تعذر الحفظ'); }
    finally { setBusy(false); }
  };
  const detect = async () => {
    setBusy(true);
    try {
      const created = await service.detectAutomaticDowntime({ workCenterId: workCenterId || undefined });
      toast.success(created.length ? `تم كشف ${created.length} توقف — بانتظار تصنيف السبب من المشغل.` : 'لا توجد توقفات جديدة.');
      reload();
    } catch (e: unknown) { toast.error(e instanceof Error ? e.message : 'تعذر الكشف التلقائي'); }
    finally { setBusy(false); }
  };
  return (
    <Modal open={open} onClose={onClose} title="الكشف التلقائي عن التوقفات" size="md" busy={busy}>
      <div className="space-y-3 text-xs">
        <p className="rounded bg-surface-muted px-2 py-1.5 text-muted">يُكشف التوقف عندما تتوقف إشارة التشغيل من الماكينة (PLC/SCADA/بوابة الماكينات) للمدة المحددة. يُسجّل الحدث كـ«بانتظار التصنيف» ولا يدخل التقرير النهائي قبل أن يصنّف المشغل سببه.</p>
        <label className="flex items-center gap-2"><input type="checkbox" checked={settings.enabled} onChange={(e) => setSettings((s) => ({ ...s, enabled: e.target.checked }))} />تفعيل الكشف التلقائي</label>
        <div className="grid grid-cols-2 gap-2">
          <label><span className="mb-1 block font-bold">حد انقطاع الإشارة (دقيقة)</span><input type="number" min="1" value={settings.thresholdMinutes} onChange={(e) => setSettings((s) => ({ ...s, thresholdMinutes: Number(e.target.value) }))} className={inputCls} /></label>
          <label><span className="mb-1 block font-bold">نافذة البحث (ساعة)</span><input type="number" min="1" value={settings.lookbackHours} onChange={(e) => setSettings((s) => ({ ...s, lookbackHours: Number(e.target.value) }))} className={inputCls} /></label>
        </div>
        <label className="block"><span className="mb-1 block font-bold">مركز عمل محدد (اختياري)</span>
          <select value={workCenterId} onChange={(e) => setWorkCenterId(e.target.value)} className={inputCls}><option value="">كل مراكز العمل</option>{workCenters.map((wc) => <option key={wc.id} value={wc.id}>{wc.name}</option>)}</select>
        </label>
        <div className="flex justify-end gap-2">
          <button onClick={save} disabled={busy} className="rounded border border-line px-3 py-1.5 font-bold">حفظ الإعدادات</button>
          <button onClick={detect} disabled={busy || !settings.enabled} className="rounded bg-primary px-3 py-1.5 font-bold text-white">كشف الآن</button>
        </div>
      </div>
    </Modal>
  );
};

// ── Shift / line / machine report ────────────────────────────────────────────

const DowntimeReportModal: React.FC<{
  open: boolean;
  onClose: () => void;
  service: TabProps['service'];
  filter: DowntimeFilter;
  toast: TabProps['toast'];
}> = ({ open, onClose, service, filter, toast }) => {
  const [rows, setRows] = useState<DowntimeReportRow[]>([]);
  useEffect(() => {
    if (!open) return;
    try { setRows(service.getDowntimeReport(filter)); } catch (e: unknown) { toast.error(e instanceof Error ? e.message : 'تعذر إنشاء التقرير'); }
  }, [open, service, filter, toast]);
  const exportCsv = () => {
    const header = ['التاريخ', 'الوردية', 'الخط', 'الماكينة', 'مركز العمل', 'الأحداث', 'إجمالي الدقائق', 'مخطط', 'غير مخطط', 'بانتظار التصنيف', 'الكمية المفقودة'];
    const lines = rows.map((r) => [r.shiftDate, r.shiftName, r.productionLineName, r.machineName, r.workCenterName, r.events, r.totalMinutes, r.plannedMinutes, r.unplannedMinutes, r.pendingClassification, r.lostQuantity]);
    const csv = '\uFEFF' + [header, ...lines].map((line) => line.map((cell) => `"${String(cell ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = 'downtime-shift-report.csv'; a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <Modal open={open} onClose={onClose} title="تقرير التوقفات لكل وردية وخط وماكينة" size="xl">
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs text-muted">التقرير يجمع التوقفات حسب تاريخ/اسم الوردية، خط الإنتاج، الماكينة، ومركز العمل.</span>
          <button onClick={exportCsv} className="inline-flex items-center gap-1 rounded border border-line px-2 py-1 text-[11px] font-bold"><Download className="h-3.5 w-3.5" />تصدير CSV</button>
        </div>
        {rows.length === 0 ? <p className="py-6 text-center text-xs text-muted">لا توجد توقفات في الفترة المحددة.</p> : (
          <div className="overflow-x-auto rounded border border-line">
            <table className="w-full text-right text-[11px]">
              <thead className="bg-surface-muted text-muted"><tr><th className="px-2 py-1.5">التاريخ</th><th>الوردية</th><th>الخط</th><th>الماكينة</th><th>المركز</th><th>أحداث</th><th>إجمالي</th><th>مخطط</th><th>غير مخطط</th><th>بانتظار التصنيف</th><th>فاقد كمية</th></tr></thead>
              <tbody>{rows.map((r, i) => (
                <tr key={i} className="border-t border-line">
                  <td className="px-2 py-1 font-mono">{r.shiftDate}</td><td>{r.shiftName || '—'}</td>
                  <td>{r.productionLineName || '—'}</td><td>{r.machineName || '—'}</td><td>{r.workCenterName || '—'}</td>
                  <td>{r.events}</td><td className="font-bold">{fmtMinutes(r.totalMinutes)}</td>
                  <td>{fmtMinutes(r.plannedMinutes)}</td><td>{fmtMinutes(r.unplannedMinutes)}</td>
                  <td className={r.pendingClassification ? 'font-bold text-warning' : ''}>{r.pendingClassification}</td>
                  <td>{r.lostQuantity}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </div>
    </Modal>
  );
};
