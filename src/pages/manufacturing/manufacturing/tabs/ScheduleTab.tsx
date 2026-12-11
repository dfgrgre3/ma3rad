import React, { useEffect, useMemo, useState } from 'react';
import { CalendarClock, FlaskConical, AlertTriangle, Gauge, GanttChartSquare } from 'lucide-react';
import { DataTable } from '../../../../components/ui/DataTable';
import { Modal } from '../../../../components/ui/Modal';
import { localDateString } from '../../../../utils/shared/date';
import { statusBadge } from './OverviewTab';
import type { TabProps } from './OverviewTab';

const PRIORITY_LABEL: Record<string, string> = { LOW: 'منخفضة', MEDIUM: 'متوسطة', HIGH: 'عالية', URGENT: 'عاجلة' };
const PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'] as const;

interface ScheduleEditState {
  orderId: string;
  orderNumber: string;
  priority: string;
  startDate: string;
  dueDate: string;
}

export const ScheduleTab: React.FC<TabProps> = ({ service, data, reload, canManage, toast, siteId }) => {
  const [simOrderId, setSimOrderId] = useState('');
  const [simScale, setSimScale] = useState('1');
  const [simRows, setSimRows] = useState<any[] | null>(null);
  const [apsRows, setApsRows] = useState<any[] | null>(null);
  const [apsReport, setApsReport] = useState<any[] | null>(null);
  const [apsHorizon, setApsHorizon] = useState('30');
  const [ganttHorizon, setGanttHorizon] = useState(30);
  const [edit, setEdit] = useState<ScheduleEditState | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setSimOrderId('');
    setSimRows(null);
    setApsRows(null);
    setApsReport(null);
  }, [siteId]);

  const rows = useMemo(() => data.productionSchedule || [], [data.productionSchedule]);
  const ganttRows = apsRows || rows;
  const ganttStart = localDateString();
  const ganttEnd = useMemo(() => {
    const date = new Date(`${ganttStart}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + ganttHorizon - 1);
    return date.toISOString().slice(0, 10);
  }, [ganttStart, ganttHorizon]);
  const ganttGroups = useMemo(() => {
    const groups = new Map<string, { name: string; rows: any[] }>();
    for (const row of ganttRows) {
      const start = String(row.estimatedStartDate || '');
      const finish = String(row.estimatedFinishDate || start);
      if (!start || !finish || finish < ganttStart || start > ganttEnd) continue;
      const key = row.workCenterId;
      if (!groups.has(key)) groups.set(key, { name: row.workCenterName || row.workCenterCode || '—', rows: [] });
      groups.get(key)!.rows.push(row);
    }
    return [...groups.entries()].map(([id, group]) => ({
      id,
      ...group,
      rows: group.rows.sort((a, b) =>
        String(a.estimatedStartDate).localeCompare(String(b.estimatedStartDate))
        || a.queuePosition - b.queuePosition
      ),
    }));
  }, [ganttRows, ganttStart, ganttEnd]);
  const ganttTicks = useMemo(() => {
    const ticks: Array<{ label: string; position: number }> = [];
    for (let day = 0; day < ganttHorizon; day += 7) {
      const date = new Date(`${ganttStart}T00:00:00Z`);
      date.setUTCDate(date.getUTCDate() + day);
      ticks.push({ label: date.toISOString().slice(5, 10), position: (day / ganttHorizon) * 100 });
    }
    return ticks;
  }, [ganttHorizon, ganttStart]);

  // Group scheduled operations by work center for the timeline board.
  const byCenter = useMemo(() => {
    const map = new Map<string, { name: string; rows: any[] }>();
    for (const row of rows) {
      const key = row.workCenterId;
      if (!map.has(key)) map.set(key, { name: row.workCenterName || row.workCenterCode || '—', rows: [] });
      map.get(key)!.rows.push(row);
    }
    for (const group of map.values()) {
      group.rows.sort((a, b) => String(a.estimatedStartDate).localeCompare(String(b.estimatedStartDate)) || a.queuePosition - b.queuePosition);
    }
    return [...map.entries()].map(([id, group]) => ({ id, ...group }));
  }, [rows]);

  const scheduledOrders = useMemo(() => {
    const seen = new Map<string, string>();
    for (const row of rows) seen.set(row.orderId, row.orderNumber);
    return [...seen.entries()].map(([id, number]) => ({ id, number }));
  }, [rows]);

  const conflicts = useMemo(() => {
    // Operations estimated to finish after the order due date, plus work
    // centers whose planned load exceeds daily capacity.
    const late = rows.filter((row) => row.dueDate && row.estimatedFinishDate > row.dueDate);
    const overloaded = (data.capacityPlan || []).filter((row: any) => (row.loadPercent ?? 0) > 100);
    return { late, overloaded };
  }, [rows, data.capacityPlan]);

  const runSimulation = () => {
    const scale = Number(simScale);
    setSimRows(service.getProductionSchedule({
      excludeOrderIds: simOrderId ? [simOrderId] : [],
      minutesScale: Number.isFinite(scale) && scale > 0 ? scale : 1,
      siteId: siteId || undefined,
    }));
  };

  const runApsSchedule = () => {
    const scale = Number(simScale);
    setApsRows(service.getProductionSchedule({
      aps: true,
      excludeOrderIds: simOrderId ? [simOrderId] : [],
      minutesScale: Number.isFinite(scale) && scale > 0 ? scale : 1,
      siteId: siteId || undefined,
    }));
  };

  const runApsReport = () => {
    setApsReport(service.getApsCapacityReport(Number(apsHorizon) || 30, siteId || undefined));
  };

  const openEdit = (row: any) => {
    const order = (data.orders || []).find((o: any) => o.id === row.orderId);
    if (!order) return;
    setEdit({
      orderId: order.id,
      orderNumber: order.orderNumber,
      priority: order.priority || 'MEDIUM',
      startDate: order.startDate || '',
      dueDate: order.dueDate || '',
    });
  };

  const submitEdit = async () => {
    if (!edit || busy) return;
    setBusy(true);
    try {
      await service.updateProductionOrder(edit.orderId, {
        priority: edit.priority as any,
        startDate: edit.startDate || null,
        dueDate: edit.dueDate || null,
      });
      toast.success('تم تحديث الأمر — أُعيد احتساب الجدولة.');
      setEdit(null);
      reload();
    } catch (error: any) {
      toast.error(error?.message || 'تعذر تعديل الأمر.');
    } finally {
      setBusy(false);
    }
  };

  const plannedOrderIds = useMemo(() => {
    const ids = new Set(rows.filter((r) => r.orderStatus === 'PLANNED').map((r) => r.orderId));
    return ids;
  }, [rows]);

  return (
    <div className="space-y-4">
      {(conflicts.late.length > 0 || conflicts.overloaded.length > 0) && (
        <div className="rounded-xl border border-warning-border bg-warning-soft p-3 text-xs text-warning">
          <span className="font-black">تعارضات الجدولة: </span>
          {conflicts.late.length > 0 && <span className="ml-2">{conflicts.late.length} عملية يُتوقع انتهاؤها بعد استحقاق أمرها</span>}
          {conflicts.overloaded.length > 0 && <span className="ml-2">{conflicts.overloaded.length} مركز عمل فوق طاقته اليومية</span>}
        </div>
      )}

      <div className="rounded-xl border border-line bg-surface p-3">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <GanttChartSquare className="h-4 w-4 text-primary" />
            <h3 className="text-sm font-black text-ink">مخطط Gantt حسب مركز العمل</h3>
            <span className="text-[11px] text-muted">
              {apsRows ? 'يعرض سيناريو APS الحالي مع حجز الصيانة' : 'يعرض التتابع المحسوب وفق السعة اليومية'}
            </span>
          </div>
          <label className="flex items-center gap-1 text-xs text-ink-secondary">
            الأفق
            <select
              value={ganttHorizon}
              onChange={(event) => setGanttHorizon(Number(event.target.value))}
              className="rounded-lg border border-line px-2 py-1.5"
              aria-label="أفق مخطط Gantt"
            >
              {[14, 30, 60].map((days) => <option key={days} value={days}>{days} يومًا</option>)}
            </select>
          </label>
        </div>
        <div className="mb-2 flex justify-between text-[10px] text-muted">
          <span>البداية: {ganttStart}</span>
          <span>النهاية: {ganttEnd}</span>
        </div>
        {ganttGroups.length === 0 ? (
          <p className="rounded-lg border border-dashed border-line p-6 text-center text-xs text-muted">
            لا توجد عمليات مجدولة ضمن هذا الأفق الزمني.
          </p>
        ) : (
          <div className="space-y-3 overflow-x-auto">
            <div className="min-w-[800px]">
              <div className="flex items-end gap-3 border-b border-line pb-1">
                <div className="w-48 shrink-0 text-[10px] font-bold text-muted">مركز العمل / أمر الإنتاج</div>
                <div className="relative h-5 flex-1">
                  {ganttTicks.map((tick) => (
                    <span
                      key={tick.label}
                      className="absolute top-0 text-[10px] text-muted"
                      style={{ right: `${tick.position}%` }}
                    >
                      {tick.label}
                    </span>
                  ))}
                </div>
              </div>
              {ganttGroups.map((group) => (
                <section key={group.id} className="mt-2">
                  <h4 className="mb-1 rounded bg-surface-muted px-2 py-1 text-[11px] font-black text-ink">{group.name}</h4>
                  <div className="space-y-1">
                    {group.rows.map((row) => {
                      const startOffset = Math.max(0, (Date.parse(`${row.estimatedStartDate}T00:00:00Z`) - Date.parse(`${ganttStart}T00:00:00Z`)) / 86400000);
                      const endOffset = Math.min(ganttHorizon, (Date.parse(`${row.estimatedFinishDate}T00:00:00Z`) - Date.parse(`${ganttStart}T00:00:00Z`)) / 86400000 + 1);
                      const left = Math.min(ganttHorizon, startOffset);
                      const width = Math.max(1, endOffset - left);
                      const leftPercent = (left / ganttHorizon) * 100;
                      const widthPercent = Math.min(100 - leftPercent, (width / ganttHorizon) * 100);
                      const active = row.operationStatus === 'IN_PROGRESS';
                      return (
                        <div key={row.operationId} className="flex items-center gap-3">
                          <div className="w-48 shrink-0 truncate text-[10px]" title={`${row.orderNumber} · ${row.productName}`}>
                            <span className="font-mono font-bold text-primary">{row.orderNumber}</span>
                            <span className="mr-1 text-muted">{row.productName}</span>
                          </div>
                          <div
                            className="relative h-7 flex-1 rounded bg-surface-sunken"
                          >
                            <div
                              aria-hidden="true"
                              className="pointer-events-none absolute inset-0 grid"
                              style={{ gridTemplateColumns: `repeat(${ganttHorizon}, minmax(0, 1fr))` }}
                            >
                              {Array.from({ length: ganttHorizon }, (_, day) => (
                                <span key={day} className={day % 7 === 0 ? 'border-r border-line' : ''} />
                              ))}
                            </div>
                            <div
                              className={`absolute inset-y-1 flex min-w-[4px] items-center overflow-hidden rounded px-1 text-[9px] font-bold text-white ${active ? 'bg-primary' : 'bg-primary/70'}`}
                              style={{ right: `${leftPercent}%`, width: `${widthPercent}%` }}
                              title={`${row.orderNumber} · ${row.estimatedStartDate} إلى ${row.estimatedFinishDate} · ${row.plannedMinutes} دقيقة`}
                            >
                              {widthPercent > 8 ? `${row.sequence + 1} · ${row.plannedMinutes} د` : ''}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="rounded-xl border border-line bg-surface p-3">
        <div className="mb-2 flex items-center gap-2">
          <CalendarClock className="h-4 w-4 text-primary" />
          <h3 className="text-sm font-black text-ink">الجدولة حسب مركز العمل</h3>
          <span className="text-[11px] text-muted">تُحسب تلقائياً حسب الاستحقاق والأولوية والتسلسل — عدّل مواعيد الأمر المخطط لإعادة الجدولة</span>
        </div>
        {byCenter.length === 0 ? (
          <p className="p-6 text-center text-sm text-muted">لا توجد عمليات مجدولة — أنشئ أوامر إنتاج مخططة أو صادرة.</p>
        ) : (
          <div className="grid gap-3 lg:grid-cols-2 xl:grid-cols-3">
            {byCenter.map((center) => (
              <div key={center.id} className="rounded-lg border border-line">
                <div className="border-b border-line bg-surface-sunken/50 px-3 py-2">
                  <div className="text-xs font-black text-ink">{center.name}</div>
                  <div className="text-[10px] text-muted">{center.rows.length} عملية مجدولة</div>
                </div>
                <div className="divide-y divide-line">
                  {center.rows.map((row) => {
                    const isLate = row.dueDate && row.estimatedFinishDate > row.dueDate;
                    return (
                      <div key={row.operationId} className="px-3 py-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-[11px] font-bold text-primary">{row.orderNumber}</span>
                          <div className="flex items-center gap-1">
                            {isLate && <AlertTriangle className="h-3 w-3 text-danger" />}
                            {canManage && plannedOrderIds.has(row.orderId) && (
                              <button className="rounded bg-accent-soft px-1.5 py-0.5 text-[10px] font-bold text-primary" onClick={() => openEdit(row)}>تعديل</button>
                            )}
                          </div>
                        </div>
                        <div className="mt-0.5 flex items-center justify-between text-[11px] text-ink-secondary">
                          <span className="truncate">{row.productName} · تسلسل #{row.sequence} · {row.plannedMinutes} د</span>
                          <span className={isLate ? 'font-bold text-danger' : 'text-muted'}>
                            {row.estimatedStartDate} ← {row.estimatedFinishDate}
                          </span>
                        </div>
                        <div className="mt-0.5 flex items-center justify-between text-[10px] text-muted">
                          <span>{PRIORITY_LABEL[row.priority] || row.priority} {row.dueDate ? `· استحقاق ${row.dueDate}` : ''}</span>
                          {statusBadge(row.orderStatus)}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="rounded-xl border border-line bg-surface p-3">
        <div className="mb-2 flex items-center gap-2">
          <FlaskConical className="h-4 w-4 text-primary" />
          <h3 className="text-sm font-black text-ink">محاكاة What-if للجدولة</h3>
        </div>
        <p className="mb-2 text-[11px] text-muted">استبعد أمراً أو غيّر عامل الدقائق لترى أثره على المواعيد — دون أي حفظ.</p>
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <select value={simOrderId} onChange={(e) => setSimOrderId(e.target.value)} className="rounded-lg border border-line px-2 py-1.5 text-xs">
            <option value="">— استبعاد أمر —</option>
            {scheduledOrders.map((order) => <option key={order.id} value={order.id}>{order.number}</option>)}
          </select>
          <label className="flex items-center gap-1 text-xs text-ink-secondary">
            عامل الدقائق
            <input type="number" min="0.1" step="0.1" value={simScale} onChange={(e) => setSimScale(e.target.value)} className="w-20 rounded-lg border border-line px-2 py-1.5" />
          </label>
          <button type="button" onClick={runSimulation} className="rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-white">محاكاة</button>
          {simRows && <button type="button" onClick={() => setSimRows(null)} className="rounded-lg bg-surface-sunken px-3 py-1.5 text-xs">مسح</button>}
        </div>
        {simRows && (
          <DataTable
            ariaLabel="نتائج محاكاة الجدولة"
            rows={simRows}
            rowKey={(row) => row.operationId}
            dense
            columns={[
              { key: 'wc', header: 'مركز العمل', render: (row) => row.workCenterName || row.workCenterCode },
              { key: 'number', header: 'أمر الإنتاج', render: (row) => <span className="font-mono text-xs">{row.orderNumber}</span> },
              { key: 'minutes', header: 'دقائق', render: (row) => row.plannedMinutes },
              { key: 'start', header: 'البدء', render: (row) => `${row.estimatedStartDate} (+${Math.round(row.startOffsetMinutes || 0)})` },
              { key: 'finish', header: 'الانتهاء', render: (row) => `${row.estimatedFinishDate} (+${Math.round(row.finishOffsetMinutes || 0)})` },
            ]}
            emptyTitle="لا توجد عمليات في السيناريو."
          />
        )}
      </div>

      <div className="rounded-xl border border-line bg-surface p-3">
        <div className="mb-2 flex items-center gap-2">
          <Gauge className="h-4 w-4 text-primary" />
          <h3 className="text-sm font-black text-ink">الجدولة المتقدمة APS</h3>
          <span className="text-[11px] text-muted">تحجز نوافذ الصيانة المجدولة من سعة كل مركز وتكشف الاختناقات وتقتراح مراكز بديلة</span>
        </div>
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1 text-xs text-ink-secondary">
            الأفق (يوم)
            <select value={apsHorizon} onChange={(e) => setApsHorizon(e.target.value)} className="rounded-lg border border-line px-2 py-1.5 text-xs">
              {['14', '30', '60', '90'].map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
          </label>
          <button type="button" onClick={runApsReport} className="rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-white">تحليل السعة</button>
          <button type="button" onClick={runApsSchedule} className="rounded-lg bg-accent-soft px-3 py-1.5 text-xs font-bold text-primary">تشغيل الجدولة APS</button>
          {(apsReport || apsRows) && (
            <button type="button" onClick={() => { setApsReport(null); setApsRows(null); }} className="rounded-lg bg-surface-sunken px-3 py-1.5 text-xs">مسح</button>
          )}
        </div>
        {apsReport && (
          <DataTable
            ariaLabel="تقرير سعة APS"
            rows={apsReport}
            rowKey={(row) => row.workCenterId}
            dense
            columns={[
              {
                key: 'wc', header: 'مركز العمل',
                render: (row) => (
                  <span className="flex items-center gap-1">
                    {row.name || row.code}
                    {row.isBottleneck && <AlertTriangle className="h-3 w-3 text-danger" />}
                  </span>
                ),
              },
              { key: 'sched', header: 'مجدول (د)', render: (row) => Math.round(row.scheduledMinutes) },
              { key: 'cap', header: 'متاح (د)', render: (row) => Math.round(row.capacityMinutes) },
              {
                key: 'util', header: 'الاستغلال %',
                render: (row) => row.utilizationPercent === null
                  ? '—'
                  : <span className={row.isBottleneck ? 'font-bold text-danger' : row.utilizationPercent > 85 ? 'font-bold text-warning' : ''}>{row.utilizationPercent}%</span>,
              },
              {
                key: 'maint', header: 'صيانة',
                render: (row) => row.maintenanceBlocks > 0
                  ? <span className="text-[11px]">{row.maintenanceBlocks} نافذة · {Math.round(row.maintenanceMinutesBlocked)} د{row.nextMaintenanceDate ? ` · القادم ${row.nextMaintenanceDate}` : ''}</span>
                  : '—',
              },
            ]}
            emptyTitle="لا توجد مراكز عمل نشطة."
          />
        )}
        {apsRows && (
          <div className="mt-2">
            <p className="mb-1 text-[11px] font-bold text-ink-secondary">نتائج الجدولة APS — مع اقتراح المراكز البديلة:</p>
            <DataTable
              ariaLabel="نتائج جدولة APS"
              rows={apsRows}
              rowKey={(row) => row.operationId}
              dense
              columns={[
                { key: 'wc', header: 'مركز العمل', render: (row) => row.workCenterName || row.workCenterCode },
                { key: 'number', header: 'أمر الإنتاج', render: (row) => <span className="font-mono text-xs">{row.orderNumber}</span> },
                { key: 'minutes', header: 'دقائق', render: (row) => row.plannedMinutes },
                { key: 'start', header: 'البدء', render: (row) => `${row.estimatedStartDate} (+${Math.round(row.startOffsetMinutes || 0)})` },
                { key: 'finish', header: 'الانتهاء', render: (row) => `${row.estimatedFinishDate} (+${Math.round(row.finishOffsetMinutes || 0)})` },
                {
                  key: 'alt', header: 'بدائل مقترحة',
                  render: (row) => (row.apsAlternatives || []).length > 0
                    ? <span className="text-[11px]" title={row.apsAlternatives.map((a: any) => `${a.name || a.code}: ${a.queuedMinutes}د مجدولة${a.sameProductQueuedMinutes ? ` (نفس المنتج ${a.sameProductQueuedMinutes}د)` : ''}`).join('\n')}>{row.apsAlternatives.map((a: any) => a.name || a.code).join('، ')}</span>
                    : '—',
                },
                {
                  key: 'blocked', header: 'حجز صيانة',
                  render: (row) => (row.apsMaintenanceBlockedMinutes || 0) > 0 ? `${row.apsMaintenanceBlockedMinutes} د` : '—',
                },
              ]}
              emptyTitle="لا توجد عمليات في السيناريو."
            />
          </div>
        )}
      </div>

      <div className="rounded-xl border border-line bg-surface p-3">
        <h3 className="mb-2 text-sm font-black text-ink">كل العمليات المجدولة</h3>
        <DataTable
          ariaLabel="جدولة الإنتاج التفصيلية"
          rows={rows}
          rowKey={(row) => row.operationId}
          dense
          columns={[
            { key: 'wc', header: 'مركز العمل', render: (row) => row.workCenterName || row.workCenterCode },
            { key: 'queue', header: '#', render: (row) => row.queuePosition },
            { key: 'number', header: 'أمر الإنتاج', render: (row) => <span className="font-mono text-xs">{row.orderNumber}</span> },
            { key: 'product', header: 'المنتج', render: (row) => row.productName },
            { key: 'seq', header: 'التسلسل', render: (row) => `#${row.sequence}` },
            { key: 'operator', header: 'المشغل', render: (row) => row.operatorName || '—' },
            { key: 'minutes', header: 'دقائق', render: (row) => row.plannedMinutes },
            { key: 'priority', header: 'الأولوية', render: (row) => PRIORITY_LABEL[row.priority] || row.priority },
            { key: 'status', header: 'الحالة', render: (row) => row.operationStatus === 'IN_PROGRESS' ? 'جارٍ' : row.operationStatus === 'PENDING' ? 'منتظر' : row.operationStatus },
            { key: 'start', header: 'البدء المتوقع', render: (row) => `${row.estimatedStartDate} (+${Math.round(row.startOffsetMinutes || 0)} د)` },
            { key: 'finish', header: 'الانتهاء المتوقع', render: (row) => `${row.estimatedFinishDate} (+${Math.round(row.finishOffsetMinutes || 0)} د)` },
            {
              key: 'late', header: 'التأخير',
              render: (row) => row.dueDate && row.estimatedFinishDate > row.dueDate
                ? <span className="font-bold text-danger">متأخر</span>
                : '—',
            },
            { key: 'due', header: 'استحقاق الأمر', render: (row) => row.dueDate || '—' },
          ]}
          emptyTitle="لا توجد عمليات مجدولة."
        />
      </div>

      <Modal
        open={!!edit}
        onClose={() => setEdit(null)}
        title={`تعديل جدولة ${edit?.orderNumber || ''}`}
      >
        {edit && (
          <div className="space-y-3">
            <p className="text-[11px] text-muted">يمكن تعديل الأولوية والمواعيد فقط للأوامر المخططة — تُعاد الجدولة تلقائياً.</p>
            <label className="block">
              <span className="mb-1 block text-xs font-bold text-ink-secondary">الأولوية</span>
              <select value={edit.priority} onChange={(e) => setEdit({ ...edit, priority: e.target.value })} className="w-full rounded-lg border border-line px-3 py-2 text-sm">
                {PRIORITIES.map((p) => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}
              </select>
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="mb-1 block text-xs font-bold text-ink-secondary">تاريخ البدء</span>
                <input type="date" value={edit.startDate} onChange={(e) => setEdit({ ...edit, startDate: e.target.value })} className="w-full rounded-lg border border-line px-3 py-2 text-sm" />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-bold text-ink-secondary">تاريخ الاستحقاق</span>
                <input type="date" value={edit.dueDate} onChange={(e) => setEdit({ ...edit, dueDate: e.target.value })} className="w-full rounded-lg border border-line px-3 py-2 text-sm" />
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button className="rounded-lg border border-line px-4 py-2 text-xs font-bold text-ink-secondary" onClick={() => setEdit(null)}>إلغاء</button>
              <button className="rounded-lg bg-primary px-4 py-2 text-xs font-bold text-white disabled:opacity-50" disabled={busy} onClick={submitEdit}>حفظ وإعادة الجدولة</button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
