import React, { useMemo, useState } from 'react';
import {
  Activity, ChevronDown, ChevronUp, Factory, Gauge, Wrench,
} from 'lucide-react';
import { Modal } from '../../../../components/ui/Modal';
import { usePermission } from '../../../../hooks/domains/auth/usePermission';
import { statusBadge } from './OverviewTab';
import type { TabProps } from './OverviewTab';

interface MachineStatus {
  key: 'RUNNING' | 'DOWN' | 'MAINTENANCE' | 'SCHEDULED' | 'READY' | 'INACTIVE';
  label: string;
  className: string;
  dot: string;
}

const MACHINE_STATUS: Record<MachineStatus['key'], MachineStatus> = {
  RUNNING: { key: 'RUNNING', label: 'يعمل', className: 'bg-success-soft text-success', dot: 'bg-success' },
  DOWN: { key: 'DOWN', label: 'متوقف', className: 'bg-danger-soft text-danger', dot: 'bg-danger' },
  MAINTENANCE: { key: 'MAINTENANCE', label: 'صيانة', className: 'bg-warning-soft text-warning', dot: 'bg-warning' },
  SCHEDULED: { key: 'SCHEDULED', label: 'مجدول', className: 'bg-accent-soft text-primary', dot: 'bg-primary' },
  READY: { key: 'READY', label: 'جاهز', className: 'bg-surface-sunken text-ink-secondary', dot: 'bg-muted' },
  INACTIVE: { key: 'INACTIVE', label: 'معطل', className: 'bg-danger-soft text-danger', dot: 'bg-danger' },
};

const todayStr = () => new Date().toISOString().slice(0, 10);

/**
 * Page 34 — متابعة خطوط الإنتاج: operational map of line → machine → status →
 * active work order, with per-machine downtime, maintenance requests and OEE.
 */
export const LinesMonitorTab: React.FC<TabProps> = ({ service, data, reload, canManage, toast }) => {
  const can = usePermission();
  const canRecordDowntime = canManage || can('manufacturing.maintenance.manage');
  const canRequestMaint = canManage || can('manufacturing.maintenance.manage');
  const [expanded, setExpanded] = useState<string | null>(null);
  const [modal, setModal] = useState<null | { kind: 'downtime' | 'maintenance'; workCenter: any }>(null);
  const [minutes, setMinutes] = useState('30');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  const today = todayStr();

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
      const lineId = wc.productionLineId || wc.production_line_id || null;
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

  const submitModal = async () => {
    if (!modal || busy) return;
    setBusy(true);
    try {
      if (modal.kind === 'downtime') {
        await service.recordDowntime({
          workCenterId: modal.workCenter.id,
          minutes: Number(minutes) || 0,
          reason: reason || undefined,
        });
        toast.success('تم تسجيل التوقف.');
      } else {
        await service.createMaintenance({
          workCenterId: modal.workCenter.id,
          equipmentName: modal.workCenter.name,
          maintenanceType: 'CORRECTIVE',
          notes: reason || `طلب صيانة من متابعة الخطوط — ${modal.workCenter.name}`,
        });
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
    const oee = oeeByCenter.get(wc.id);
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

      {lines.groups.map(({ line, centers }) => (
        <div key={line.id} className="rounded-2xl border border-line bg-surface-sunken/50 p-3">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-sm font-black text-ink">
              {line.name}
              {line.code && <span className="mr-2 font-mono text-[11px] text-muted">{line.code}</span>}
            </h3>
            <span className="text-[11px] text-muted">{centers.length} ماكينة{line.branchName ? ` · ${line.branchName}` : ''}</span>
          </div>
          {centers.length === 0 ? (
            <p className="rounded-lg border border-dashed border-line p-3 text-center text-xs text-muted">لا توجد ماكينات مرتبطة بهذا الخط.</p>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {centers.map(renderMachine)}
            </div>
          )}
        </div>
      ))}

      {lines.unassigned.length > 0 && (
        <div className="rounded-2xl border border-line bg-surface-sunken/50 p-3">
          <h3 className="mb-2 text-sm font-black text-ink">ماكينات بدون خط إنتاج</h3>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {lines.unassigned.map(renderMachine)}
          </div>
        </div>
      )}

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
