import React, { useMemo, useState } from 'react';
import { AlertTriangle, CalendarClock, Plus, Search, Wrench } from 'lucide-react';
import { DataTable } from '../../../../components/ui/DataTable';
import { Modal } from '../../../../components/ui/Modal';
import { usePermission } from '../../../../hooks/domains/auth/usePermission';
import type { TabProps } from './OverviewTab';
import type { DowntimeReasonCode, DowntimeRecord, DowntimeType } from '../../../../services/domains/manufacturing/ManufacturingService/types';

interface DowntimeForm {
  workCenterId: string;
  productionOrderId: string;
  minutes: string;
  reason: string;
  downtimeType: DowntimeType;
  reasonCodeId: string;
  startedAt: string;
  endedAt: string;
}

const EMPTY_FORM: DowntimeForm = { workCenterId: '', productionOrderId: '', minutes: '', reason: '', downtimeType: 'OTHER', reasonCodeId: '', startedAt: '', endedAt: '' };

const DOWNTIME_TYPE_OPTIONS: Array<{ value: DowntimeType; label: string }> = [
  { value: 'BREAKDOWN', label: 'عطل' },
  { value: 'PLANNED_MAINTENANCE', label: 'صيانة مجدولة' },
  { value: 'CHANGEOVER', label: 'تغيير/تجهيز' },
  { value: 'QUALITY', label: 'وقف جودة' },
  { value: 'OPERATOR', label: 'عامل/انتظار' },
  { value: 'OTHER', label: 'أخرى' },
];

const DOWNTIME_TYPE_LABEL: Record<string, string> = Object.fromEntries(DOWNTIME_TYPE_OPTIONS.map((o) => [o.value, o.label]));

const fmtMinutes = (minutes: number) => {
  const m = Math.round(minutes);
  if (m < 60) return `${m} د`;
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return rem ? `${h}س ${rem}د` : `${h}س`;
};

export const DowntimeTab: React.FC<TabProps> = ({ service, data, reload, canManage, toast }) => {
  const can = usePermission();
  const canRecord = canManage || can('manufacturing.maintenance.manage');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [wcFilter, setWcFilter] = useState('');
  const [search, setSearch] = useState('');
  const [form, setForm] = useState<DowntimeForm | null>(null);
  const [busy, setBusy] = useState(false);
  const reasonCodes = useMemo(() => {
    try { return service.getDowntimeReasonCodes(); }
    catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : 'تعذر تحميل أكواد أسباب التوقف.');
      return [] as DowntimeReasonCode[];
    }
  }, [service, data.downtime, toast]);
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

  const rows = useMemo(() => {
    const list = data.downtime.filter((row) => {
      if (wcFilter && row.workCenterId !== wcFilter) return false;
      const day = String(row.createdAt || '').slice(0, 10);
      if (from && day < from) return false;
      if (to && day > to) return false;
      if (search) {
        const hay = `${row.workCenterName || ''} ${row.orderNumber || ''} ${row.reason || ''}`;
        if (!hay.includes(search)) return false;
      }
      return true;
    });
    return [...list].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  }, [data.downtime, from, to, wcFilter, search]);

  const stats = useMemo(() => {
    const totalMinutes = rows.reduce((sum, row) => sum + (Number(row.minutes) || 0), 0);
    const centers = new Set(rows.map((row) => row.workCenterId).filter(Boolean));
    const byReason = new Map<string, number>();
    for (const row of rows) {
      const key = row.reason?.trim() || 'بدون سبب';
      byReason.set(key, (byReason.get(key) || 0) + (Number(row.minutes) || 0));
    }
    const topReasons = [...byReason.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
    const maxReason = topReasons[0]?.[1] || 1;
    return { totalMinutes, count: rows.length, centers: centers.size, topReasons, maxReason };
  }, [rows]);

  const openForm = () => setForm({ ...EMPTY_FORM });

  const submit = async () => {
    if (!form || busy) return;
    const minutes = Number(form.minutes);
    if (!Number.isFinite(minutes) || minutes <= 0) {
      toast.error('أدخل مدة توقف صحيحة أكبر من صفر.');
      return;
    }
    setBusy(true);
    try {
      await service.recordDowntime({
        workCenterId: form.workCenterId || undefined,
        productionOrderId: form.productionOrderId || undefined,
        minutes,
        reason: form.reason || undefined,
        downtimeType: form.downtimeType || 'OTHER',
        reasonCodeId: form.reasonCodeId || undefined,
        startedAt: form.startedAt ? new Date(form.startedAt).toISOString() : undefined,
        endedAt: form.endedAt ? new Date(form.endedAt).toISOString() : undefined,
      });
      toast.success('تم تسجيل التوقف.');
      setForm(null);
      reload();
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : 'تعذر تسجيل التوقف.');
    } finally {
      setBusy(false);
    }
  };

  const requestMaintenance = async (row: DowntimeRecord) => {
    try {
      await service.createMaintenance({
        workCenterId: row.workCenterId || undefined,
        equipmentName: row.workCenterName || 'معدات الإنتاج',
        maintenanceType: 'CORRECTIVE',
        notes: `طلب صيانة بسبب توقف ${fmtMinutes(Number(row.minutes) || 0)} — ${row.reason || 'بدون سبب'}${row.orderNumber ? ` — ${row.orderNumber}` : ''}`,
      });
      toast.success('تم إرسال طلب الصيانة.');
      reload();
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : 'تعذر إرسال طلب الصيانة.');
    }
  };

  const activeOrders = data.orders.filter((order) => ['RELEASED', 'IN_PROGRESS'].includes(order.status));

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          { label: 'إجمالي دقائق التوقف', value: fmtMinutes(stats.totalMinutes), icon: <AlertTriangle className="h-4 w-4 text-danger" /> },
          { label: 'أحداث التوقف', value: stats.count.toLocaleString(), icon: <CalendarClock className="h-4 w-4 text-warning" /> },
          { label: 'مراكز عمل متأثرة', value: stats.centers.toLocaleString(), icon: <Wrench className="h-4 w-4 text-primary" /> },
          { label: 'أعلى سبب توقف', value: stats.topReasons[0]?.[0] || '—', icon: <Search className="h-4 w-4 text-muted" /> },
        ].map((kpi) => (
          <div key={kpi.label} className="rounded-xl border border-line bg-surface p-4">
            <div className="flex items-center gap-2">
              {kpi.icon}
              <p className="text-xs font-bold text-muted">{kpi.label}</p>
            </div>
            <p className="mt-1 truncate text-lg font-black text-ink">{kpi.value}</p>
          </div>
        ))}
      </div>

      {stats.topReasons.length > 0 && (
        <div className="rounded-xl border border-line bg-surface p-4">
          <h3 className="mb-3 text-sm font-black text-ink">التوقف حسب السبب</h3>
          <div className="space-y-2">
            {stats.topReasons.map(([reason, minutes]) => (
              <div key={reason} className="flex items-center gap-3">
                <span className="w-40 truncate text-xs text-ink-secondary" title={reason}>{reason}</span>
                <div className="h-3 flex-1 overflow-hidden rounded-full bg-surface-sunken">
                  <div className="h-full rounded-full bg-danger" style={{ width: `${(minutes / stats.maxReason) * 100}%` }} />
                </div>
                <span className="w-16 text-end text-xs font-bold text-ink">{fmtMinutes(minutes)}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="rounded-xl border border-line bg-surface p-3">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <h3 className="text-sm font-black text-ink">سجل التوقفات</h3>
          <div className="relative mr-auto">
            <Search className="absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="بحث بسبب أو أمر…"
              className="w-52 rounded-lg border border-line py-1.5 pl-3 pr-8 text-xs"
            />
          </div>
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="rounded-lg border border-line px-2 py-1.5 text-xs" title="من تاريخ" />
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="rounded-lg border border-line px-2 py-1.5 text-xs" title="إلى تاريخ" />
          <select value={wcFilter} onChange={(e) => setWcFilter(e.target.value)} className="rounded-lg border border-line px-2 py-1.5 text-xs">
            <option value="">كل مراكز العمل</option>
            {data.workCenters.map((wc) => <option key={wc.id} value={wc.id}>{wc.name}</option>)}
          </select>
          {canRecord && (
            <button className="flex items-center gap-1 rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-white" onClick={openForm}>
              <Plus className="h-3.5 w-3.5" /> تسجيل توقف
            </button>
          )}
        </div>
        <DataTable
          ariaLabel="سجل التوقفات"
          rows={rows}
          rowKey={(row) => row.id}
          dense
          columns={[
            { key: 'date', header: 'التاريخ', render: (row) => <span className="font-mono text-xs">{String(row.createdAt || '').slice(0, 16).replace('T', ' ')}</span> },
            { key: 'wc', header: 'مركز العمل', render: (row) => row.workCenterName || '—' },
            { key: 'order', header: 'أمر الإنتاج', render: (row) => row.orderNumber ? <span className="font-mono text-xs">{row.orderNumber}</span> : '—' },
            { key: 'minutes', header: 'المدة', render: (row) => <span className="font-bold text-danger">{fmtMinutes(Number(row.minutes) || 0)}</span> },
            { key: 'window', header: 'الفترة', render: (row) => row.startedAt ? `${String(row.startedAt).slice(11, 16)} ← ${row.endedAt ? String(row.endedAt).slice(11, 16) : '—'}` : '—' },
            { key: 'reason', header: 'السبب', render: (row) => <span className="text-xs">{row.reason || '—'}</span> },
            {
              key: 'type', header: 'النوع',
              render: (row) => {
                const label = DOWNTIME_TYPE_LABEL[row.downtimeType] || 'أخرى';
                const tone = row.downtimeType === 'BREAKDOWN' ? 'bg-danger-soft text-danger'
                  : row.downtimeType === 'PLANNED_MAINTENANCE' ? 'bg-accent-soft text-primary'
                  : 'bg-surface-sunken text-ink-secondary';
                return <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${tone}`}>{label}</span>;
              },
            },
            {
              key: 'action', header: 'إجراء',
              render: (row) => canRecord && row.workCenterId ? (
                <button className="flex items-center gap-1 rounded bg-accent-soft px-2 py-0.5 text-[11px] font-bold text-primary" onClick={() => requestMaintenance(row)}>
                  <Wrench className="h-3 w-3" /> طلب صيانة
                </button>
              ) : '—',
            },
          ]}
          emptyTitle="لا توجد توقفات مسجلة في الفترة المحددة."
        />
      </div>

      <Modal open={!!form} onClose={() => setForm(null)} title="تسجيل توقف إنتاج">
        {form && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="mb-1 block text-xs font-bold text-ink-secondary">مركز العمل</span>
                <select value={form.workCenterId} onChange={(e) => setForm({ ...form, workCenterId: e.target.value })} className="w-full rounded-lg border border-line px-2 py-1.5 text-sm">
                  <option value="">— بدون —</option>
                  {data.workCenters.map((wc) => <option key={wc.id} value={wc.id}>{wc.name}</option>)}
                </select>
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-bold text-ink-secondary">أمر الإنتاج (اختياري)</span>
                <select value={form.productionOrderId} onChange={(e) => setForm({ ...form, productionOrderId: e.target.value })} className="w-full rounded-lg border border-line px-2 py-1.5 text-sm">
                  <option value="">— بدون —</option>
                  {activeOrders.map((order) => <option key={order.id} value={order.id}>{order.orderNumber} — {order.productName}</option>)}
                </select>
              </label>
            </div>
            <label className="block">
              <span className="mb-1 block text-xs font-bold text-ink-secondary">مدة التوقف (دقيقة)</span>
              <input type="number" min="1" step="any" value={form.minutes} onChange={(e) => setForm({ ...form, minutes: e.target.value })} className="w-full rounded-lg border border-line px-3 py-2 text-sm" />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="mb-1 block text-xs font-bold text-ink-secondary">بدأ في (اختياري)</span>
                <input type="datetime-local" value={form.startedAt} onChange={(e) => setForm({ ...form, startedAt: e.target.value })} className="w-full rounded-lg border border-line px-2 py-1.5 text-sm" />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-bold text-ink-secondary">انتهى في (اختياري)</span>
                <input type="datetime-local" value={form.endedAt} onChange={(e) => setForm({ ...form, endedAt: e.target.value })} className="w-full rounded-lg border border-line px-2 py-1.5 text-sm" />
              </label>
            </div>
            {reasonOptions.length > 0 && (
              <label className="block">
                <span className="mb-1 block text-xs font-bold text-ink-secondary">كود سبب التوقف (هرمي، اختياري)</span>
                <select
                  value={form.reasonCodeId}
                  onChange={(e) => {
                    const picked = reasonCodes.find((code) => code.id === e.target.value);
                    setForm({
                      ...form,
                      reasonCodeId: e.target.value,
                      downtimeType: picked?.downtimeType || form.downtimeType,
                      reason: form.reason || picked?.name || '',
                    });
                  }}
                  className="w-full rounded-lg border border-line px-2 py-1.5 text-sm"
                >
                  <option value="">— بدون —</option>
                  {reasonOptions.map(({ code, depth }) => (
                    <option key={code.id} value={code.id}>{`${'— '.repeat(depth)}${code.code} · ${code.name}`}</option>
                  ))}
                </select>
              </label>
            )}
            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="mb-1 block text-xs font-bold text-ink-secondary">نوع التوقف</span>
                <select value={form.downtimeType} onChange={(e) => setForm({ ...form, downtimeType: e.target.value })} className="w-full rounded-lg border border-line px-2 py-1.5 text-sm">
                  {DOWNTIME_TYPE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-bold text-ink-secondary">السبب</span>
                <input value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} placeholder="عطل ماكينة، صيانة، تغيير صنف…" className="w-full rounded-lg border border-line px-3 py-2 text-sm" />
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button className="rounded-lg border border-line px-4 py-2 text-xs font-bold text-ink-secondary" onClick={() => setForm(null)}>إلغاء</button>
              <button className="rounded-lg bg-primary px-4 py-2 text-xs font-bold text-white disabled:opacity-50" disabled={busy} onClick={submit}>
                تسجيل التوقف
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
