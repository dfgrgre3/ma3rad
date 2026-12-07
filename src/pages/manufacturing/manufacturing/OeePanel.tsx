import React, { useMemo, useState } from 'react';
import { BarChart3 } from 'lucide-react';
import { DataTable } from '../../../components/ui/DataTable';
import type { ManufacturingService, OeeAnalyticsResult, OeeWorkCenterRow, OeeBreakdownRow } from '../../../services/domains/manufacturing/ManufacturingService';
import { createRoutedManufacturingService, type RoutedManufacturingService } from '../../../services/domains/manufacturing/manufacturingLanOps';
import { addLocalDays, localDateString } from '../../../utils/shared/date';

interface ToastApi { success: (message: string) => void; error: (message: string) => void }

const pctTone = (value: number | null | undefined) =>
  value == null ? 'text-muted' : value >= 65 ? 'text-success' : value >= 40 ? 'text-warning' : 'text-danger';

const pct = (value: number | null | undefined) => (value == null ? '—' : `${value}%`);

const DOWNTIME_TYPE_LABEL: Record<string, string> = {
  BREAKDOWN: 'عطل',
  PLANNED_MAINTENANCE: 'صيانة مجدولة',
  CHANGEOVER: 'تغيير',
  QUALITY: 'جودة',
  OPERATOR: 'تشغيل',
  OTHER: 'أخرى',
  UNSPECIFIED: 'غير مصنف',
};

/**
 * Windowed OEE panel: availability × performance × quality per work center
 * over a selectable period (defaults to the last 30 days).
 */
export const OeePanel: React.FC<{ service: RoutedManufacturingService; toast: ToastApi; siteId?: string }> = ({ service, toast, siteId }) => {
  const [to, setTo] = useState(() => localDateString());
  const [from, setFrom] = useState(() => localDateString(addLocalDays(new Date(), -29)));
  const [groupBy, setGroupBy] = useState<'workCenter' | 'shift' | 'line' | 'product'>('workCenter');
  const [result, setResult] = useState<OeeAnalyticsResult | null>(null);
  const [breakdown, setBreakdown] = useState<{ groupBy: string; period: { from: string; to: string }; rows: OeeBreakdownRow[]; note: string } | null>(null);
  const [loading, setLoading] = useState(false);

  const run = () => {
    setLoading(true);
    try {
      if (groupBy === 'workCenter') {
        setResult(service.getOeeAnalytics({ from, to, siteId: siteId || undefined }));
        setBreakdown(null);
      } else {
        setBreakdown(service.getOeeBreakdown({ from, to, groupBy }));
        setResult(null);
      }
    } catch (error: any) {
      toast.error(error?.message || 'تعذر حساب مؤشرات OEE.');
    } finally {
      setLoading(false);
    }
  };

  const rows = useMemo(() => result?.centers || [], [result]);
  const avgOee = rows.filter((row) => row.oeePercent != null);
  const avg = avgOee.length
    ? Math.round((avgOee.reduce((sum, row) => sum + Number(row.oeePercent), 0) / avgOee.length) * 100) / 100
    : null;

  return (
    <div className="rounded-xl border border-line bg-surface p-3">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 text-sm font-black text-ink">
          <BarChart3 className="h-4 w-4 text-primary" /> فعالية المعدات OEE
          {avg != null && <span className={`rounded-full px-2 py-0.5 text-[11px] ${pctTone(avg)}`}>المتوسط {avg}%</span>}
        </h3>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <select
            value={groupBy}
            onChange={(e) => setGroupBy(e.target.value as typeof groupBy)}
            className="rounded-lg border border-line px-2 py-1.5"
            title="تجميع OEE حسب"
          >
            <option value="workCenter">حسب مركز العمل</option>
            <option value="shift">حسب الوردية</option>
            <option value="line">حسب خط الإنتاج</option>
            <option value="product">حسب المنتج</option>
          </select>
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="rounded-lg border border-line px-2 py-1.5" title="من تاريخ" />
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="rounded-lg border border-line px-2 py-1.5" title="إلى تاريخ" />
          <button
            className="rounded-lg bg-primary px-3 py-1.5 font-bold text-white disabled:opacity-50"
            onClick={run}
            disabled={loading || !from || !to}
          >
            {loading ? 'جارٍ الحساب…' : 'تحليل OEE'}
          </button>
        </div>
      </div>
      {result && <p className="mb-2 text-[11px] text-muted">{result.periodNote}</p>}
      {breakdown && (
        <>
          <p className="mb-2 text-[11px] text-muted">
            {breakdown.note} — {breakdown.period.from} ← {breakdown.period.to}
            {breakdown.groupBy === 'product' ? ' (توزيع التوقفات على المنتج نسبي بحصته من إنتاج الفرع)' : ''}
          </p>
          <DataTable
            ariaLabel="فعالية OEE مجمعة"
            rows={breakdown.rows}
            rowKey={(row) => row.key}
            dense
            columns={[
              {
                key: 'group', header: groupBy === 'shift' ? 'الوردية' : groupBy === 'line' ? 'خط الإنتاج' : 'المنتج',
                render: (row: OeeBreakdownRow) => (
                  <div>
                    <div className="font-bold">{row.label}</div>
                    {row.code && <div className="text-[10px] text-muted">{row.code}</div>}
                  </div>
                ),
              },
              { key: 'ppt', header: 'مخطط (د)', render: (row) => row.plannedMinutes.toLocaleString() },
              { key: 'down', header: 'توقف (د)', render: (row) => <span className={row.downtimeMinutes ? 'font-bold text-warning' : ''}>{row.downtimeMinutes.toLocaleString()}</span> },
              { key: 'run', header: 'تشغيل (د)', render: (row) => row.runMinutes.toLocaleString() },
              { key: 'count', header: 'الإنتاج', render: (row) => row.producedQty ? `${row.producedQty.toLocaleString()} (${row.goodQty.toLocaleString()} سليم)` : '—' },
              { key: 'avail', header: 'التوافر', render: (row) => <span className={pctTone(row.availabilityPercent)}>{pct(row.availabilityPercent)}</span> },
              { key: 'perf', header: 'الأداء', render: (row) => <span className={pctTone(row.performancePercent)}>{pct(row.performancePercent)}</span> },
              { key: 'qual', header: 'الجودة', render: (row) => <span className={pctTone(row.qualityPercent)}>{pct(row.qualityPercent)}</span> },
              { key: 'oee', header: 'OEE', render: (row) => <span className={`text-base font-black ${pctTone(row.oeePercent)}`}>{pct(row.oeePercent)}</span> },
            ]}
            emptyTitle="لا توجد بيانات كافية لهذا التجميع في الفترة."
          />
        </>
      )}
      {result && (
      <DataTable
        ariaLabel="فعالية المعدات OEE لكل مركز عمل"
        rows={rows}
        rowKey={(row) => row.workCenterId}
        dense
        columns={[
          {
            key: 'center', header: 'مركز العمل',
            render: (row: OeeWorkCenterRow) => (
              <div>
                <div className="font-bold">{row.name}</div>
                <div className="text-[10px] text-muted">
                  {row.plannedSource === 'SHIFT_SCHEDULE' ? 'جدول الورديات' : row.plannedSource === 'PLANNED_LOAD' ? 'حمل مخطط' : '—'}
                  {row.downtimeByType?.length
                    ? ` · ${row.downtimeByType.slice(0, 2).map((t) => `${DOWNTIME_TYPE_LABEL[t.type] || t.type} ${t.minutes}د`).join(' / ')}`
                    : row.downtimeReasons?.length ? ` · أكبر توقف: ${row.downtimeReasons[0].reason} (${row.downtimeReasons[0].minutes} د)` : ''}
                </div>
              </div>
            ),
          },
          { key: 'ppt', header: 'مخطط (د)', render: (row) => row.plannedMinutes.toLocaleString() },
          { key: 'down', header: 'توقف (د)', render: (row) => <span className={row.downtimeMinutes ? 'font-bold text-warning' : ''}>{row.downtimeMinutes.toLocaleString()}</span> },
          { key: 'run', header: 'تشغيل (د)', render: (row) => row.runMinutes?.toLocaleString() ?? '—' },
          { key: 'count', header: 'الإنتاج', render: (row) => row.totalCount ? `${row.totalCount.toLocaleString()} (${(row.goodCount ?? 0).toLocaleString()} سليم)` : '—' },
          {
            key: 'maint', header: 'الصيانة',
            render: (row: OeeWorkCenterRow) => (row.maintenanceWorkOrders || row.breakdownCount)
              ? <span className="text-xs" title={`${row.breakdownCount ?? 0} بلاغ عطل · ${row.maintenanceWorkOrders ?? 0} أمر عمل`}>
                  {(row.maintenanceWorkOrders ?? 0)} أمر · {(row.maintenanceCost ?? 0).toLocaleString()}
                </span>
              : '—',
          },
          { key: 'avail', header: 'التوافر', render: (row) => <span className={pctTone(row.availabilityPercent)}>{pct(row.availabilityPercent)}</span> },
          {
            key: 'perf', header: 'الأداء',
            render: (row) => (
              <span className={pctTone(row.performancePercent)} title={row.idealCycleMinutes != null ? `دورة مثالية ${row.idealCycleMinutes} د/وحدة` : undefined}>
                {pct(row.performancePercent)}
              </span>
            ),
          },
          { key: 'qual', header: 'الجودة', render: (row) => <span className={pctTone(row.qualityPercent)}>{pct(row.qualityPercent)}</span> },
          {
            key: 'oee', header: 'OEE',
            render: (row) => <span className={`text-base font-black ${pctTone(row.oeePercent)}`}>{pct(row.oeePercent)}</span>,
          },
        ]}
        emptyTitle={result ? 'لا توجد مراكز عمل.' : 'اختر فترة واضغط «تحليل OEE» لعرض المؤشرات.'}
      />
      )}
    </div>
  );
};
