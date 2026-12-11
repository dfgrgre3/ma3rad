import React, { useMemo, useState } from 'react';
import { BarChart3, Save, Trash2 } from 'lucide-react';
import { Bar, CartesianGrid, ComposedChart, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { DataTable } from '../../../components/ui/DataTable';
import type { ManufacturingService, OeeAnalyticsResult, OeeWorkCenterRow, OeeBreakdownRow } from '../../../services/domains/manufacturing/ManufacturingService';
import { createRoutedManufacturingService, type RoutedManufacturingService } from '../../../services/domains/manufacturing/manufacturingLanOps';
import { addLocalDays, localDateString } from '../../../utils/shared/date';

interface ToastApi { success: (message: string) => void; error: (message: string) => void }

interface OeeThresholds { targetPercent: number; warnPercent: number }
const DEFAULT_THRESHOLDS: OeeThresholds = { targetPercent: 65, warnPercent: 40 };
const makeTone = (t: OeeThresholds) => (value: number | null | undefined) =>
  value == null ? 'text-muted' : value >= t.targetPercent ? 'text-success' : value >= t.warnPercent ? 'text-warning' : 'text-danger';

const LOSS_LABEL: Record<string, string> = {
  BREAKDOWN: 'الأعطال',
  SETUP_ADJUSTMENT: 'التجهيز والضبط',
  MINOR_STOPS: 'توقفات صغيرة',
  REDUCED_SPEED: 'انخفاض السرعة',
  STARTUP_REJECTS: 'فاقد بدء التشغيل',
  PRODUCTION_REJECTS: 'مرفوضات الإنتاج',
};

const fmtMin = (m: number | null | undefined) => {
  if (m == null) return '—';
  const r = Math.round(m);
  return r < 60 ? `${r} د` : `${Math.floor(r / 60)}س ${r % 60}د`;
};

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
  const [settings, setSettings] = useState<OeeThresholds>(DEFAULT_THRESHOLDS);
  React.useEffect(() => {
    try { setSettings(service.getOeeSettings()); } catch { /* keep defaults */ }
  }, [service]);
  const pctTone = makeTone(settings);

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
    <>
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
      {avg != null && (
        <div className={`mb-2 rounded-lg px-3 py-1.5 text-xs font-bold ${avg >= settings.targetPercent ? 'bg-success-soft text-success' : avg >= settings.warnPercent ? 'bg-warning-soft text-warning' : 'bg-danger-soft text-danger'}`}>
          {avg >= settings.targetPercent ? 'المتوسط حقق مستهدف OEE' : avg >= settings.warnPercent ? 'المتوسط أقل من المستهدف' : 'تنبيه: المتوسط دون حد التحذير'} ({settings.targetPercent}% مستهدف / {settings.warnPercent}% تحذير)
        </div>
      )}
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
    <OeeDepthSection service={service} toast={toast} siteId={siteId} from={from} to={to} settings={settings} onSettings={setSettings} />
    </>
  );
};

const OeeDepthSection: React.FC<{
  service: RoutedManufacturingService; toast: ToastApi; siteId?: string; from: string; to: string;
  settings: OeeThresholds; onSettings: (s: OeeThresholds) => void;
}> = ({ service, toast, siteId, from, to, settings, onSettings }) => {
  const [granularity, setGranularity] = useState<'DAY' | 'WEEK'>('DAY');
  const [losses, setLosses] = useState<any>(null);
  const [reliability, setReliability] = useState<any[]>([]);
  const [trend, setTrend] = useState<any[]>([]);
  const [cycles, setCycles] = useState<any[]>([]);
  const [centers, setCenters] = useState<any[]>([]);
  const [products, setProducts] = useState<Array<{ id: string; name: string }>>([]);
  const [draft, setDraft] = useState({ workCenterId: '', productId: '', minutes: '' });
  const [target, setTarget] = useState({ t: String(settings.targetPercent), w: String(settings.warnPercent) });
  const [busy, setBusy] = useState(false);
  const tone = makeTone(settings);

  const load = () => {
    try {
      const opts = { from, to, siteId: siteId || undefined };
      setLosses(service.getOeeLosses(opts));
      setReliability(service.getOeeReliability(opts));
      setTrend(service.getOeeTrend({ ...opts, granularity }));
      setCycles(service.getIdealCycleTimes());
    } catch (error: any) {
      toast.error(error?.message || 'تعذر تحميل تحليلات OEE المتقدمة.');
    }
  };

  React.useEffect(() => {
    try {
      setCenters(service.getWorkCenters(undefined, siteId || undefined));
      const seen = new Map<string, string>();
      for (const b of service.getBoms()) if (b.productId) seen.set(b.productId, b.productName || b.name);
      setProducts([...seen.entries()].map(([id, name]) => ({ id, name })));
    } catch { /* lists stay empty */ }
  }, [service, siteId]);
  React.useEffect(() => { setTarget({ t: String(settings.targetPercent), w: String(settings.warnPercent) }); }, [settings]);

  const saveCycle = async () => {
    const minutes = Number(draft.minutes);
    if (!draft.workCenterId || !draft.productId || !(minutes > 0)) { toast.error('اختر مركز العمل والمنتج وأدخل زمن دورة صحيحاً.'); return; }
    setBusy(true);
    try {
      await service.setIdealCycleTime({ workCenterId: draft.workCenterId, productId: draft.productId, idealCycleMinutes: minutes });
      toast.success('تم حفظ زمن الدورة المثالية.');
      setDraft({ ...draft, minutes: '' });
      setCycles(service.getIdealCycleTimes());
    } catch (error: any) { toast.error(error?.message || 'تعذر الحفظ.'); } finally { setBusy(false); }
  };
  const removeCycle = async (id: string) => {
    try { await service.deleteIdealCycleTime(id); setCycles(service.getIdealCycleTimes()); }
    catch (error: any) { toast.error(error?.message || 'تعذر الحذف.'); }
  };
  const saveTarget = async () => {
    setBusy(true);
    try {
      const saved = await service.saveOeeSettings({ targetPercent: Number(target.t), warnPercent: Number(target.w) });
      onSettings(saved);
      toast.success('تم حفظ مستهدف OEE.');
    } catch (error: any) { toast.error(error?.message || 'تعذر الحفظ.'); } finally { setBusy(false); }
  };

  const pareto = (losses?.rows || []).map((r: any) => ({ ...r, name: LOSS_LABEL[r.loss] || r.loss }));

  return (
    <div className="mt-3 space-y-3 rounded-xl border border-line bg-surface p-3" dir="rtl">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-black text-ink">تحليل الفاقد والاعتمادية والاتجاه</h3>
        <select value={granularity} onChange={(e) => setGranularity(e.target.value as 'DAY' | 'WEEK')} className="mr-auto rounded-lg border border-line px-2 py-1.5 text-xs">
          <option value="DAY">يومي</option>
          <option value="WEEK">أسبوعي</option>
        </select>
        <button className="rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-white" onClick={load}>تحديث التحليل</button>
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <div>
          <h4 className="mb-1 text-xs font-black text-ink-secondary">باريتو الفواقد الستة الكبرى (دقائق)</h4>
          {pareto.length && losses.totalMinutes > 0 ? (
            <div style={{ height: 240 }} dir="ltr">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={pareto}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                  <YAxis yAxisId="l" tick={{ fontSize: 10 }} />
                  <YAxis yAxisId="r" orientation="right" domain={[0, 100]} unit="%" tick={{ fontSize: 10 }} />
                  <Tooltip />
                  <Legend />
                  <Bar yAxisId="l" dataKey="minutes" name="دقائق" fill="#dc2626" />
                  <Line yAxisId="r" type="monotone" dataKey="cumulativePercent" name="تراكمي %" stroke="#2563eb" />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          ) : <p className="text-xs text-muted">لا توجد فواقد مسجلة؛ اضغط «تحديث التحليل».</p>}
        </div>
        <div>
          <h4 className="mb-1 text-xs font-black text-ink-secondary">اتجاه OEE</h4>
          {trend.length ? (
            <div style={{ height: 240 }} dir="ltr">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={trend}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="label" tick={{ fontSize: 9 }} />
                  <YAxis domain={[0, 100]} unit="%" tick={{ fontSize: 10 }} />
                  <Tooltip />
                  <Legend />
                  <ReferenceLine y={settings.targetPercent} stroke="#16a34a" strokeDasharray="4 4" label={{ value: 'المستهدف', fontSize: 10 }} />
                  <ReferenceLine y={settings.warnPercent} stroke="#d97706" strokeDasharray="4 4" />
                  <Line type="monotone" dataKey="oeePercent" name="OEE" stroke="#2563eb" strokeWidth={2} connectNulls />
                  <Line type="monotone" dataKey="availabilityPercent" name="التوافر" stroke="#16a34a" dot={false} connectNulls />
                  <Line type="monotone" dataKey="performancePercent" name="الأداء" stroke="#d97706" dot={false} connectNulls />
                  <Line type="monotone" dataKey="qualityPercent" name="الجودة" stroke="#9333ea" dot={false} connectNulls />
                </LineChart>
              </ResponsiveContainer>
            </div>
          ) : <p className="text-xs text-muted">اضغط «تحديث التحليل» لعرض الاتجاه.</p>}
        </div>
      </div>

      <div>
        <h4 className="mb-1 text-xs font-black text-ink-secondary">MTBF / MTTR لكل ماكينة</h4>
        <DataTable
          ariaLabel="MTBF MTTR"
          rows={reliability}
          rowKey={(r: any) => r.workCenterId}
          dense
          columns={[
            { key: 'n', header: 'الماكينة', render: (r: any) => r.name },
            { key: 'f', header: 'الأعطال', render: (r: any) => r.failures },
            { key: 'd', header: 'زمن العطل', render: (r: any) => fmtMin(r.breakdownMinutes) },
            { key: 'mtbf', header: 'MTBF', render: (r: any) => fmtMin(r.mtbfMinutes) },
            { key: 'mttr', header: 'MTTR', render: (r: any) => fmtMin(r.mttrMinutes) },
          ]}
          emptyTitle="اضغط «تحديث التحليل»."
        />
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <div>
          <h4 className="mb-1 text-xs font-black text-ink-secondary">زمن الدورة المثالية (منتج × مركز عمل)</h4>
          <div className="mb-2 flex flex-wrap gap-2 text-xs">
            <select value={draft.workCenterId} onChange={(e) => setDraft({ ...draft, workCenterId: e.target.value })} className="rounded-lg border border-line px-2 py-1.5">
              <option value="">مركز العمل</option>
              {centers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <select value={draft.productId} onChange={(e) => setDraft({ ...draft, productId: e.target.value })} className="rounded-lg border border-line px-2 py-1.5">
              <option value="">المنتج</option>
              {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <input type="number" min="0" step="any" placeholder="د/وحدة" value={draft.minutes} onChange={(e) => setDraft({ ...draft, minutes: e.target.value })} className="w-24 rounded-lg border border-line px-2 py-1.5" />
            <button disabled={busy} onClick={saveCycle} className="flex items-center gap-1 rounded-lg bg-primary px-3 py-1.5 font-bold text-white disabled:opacity-50"><Save className="h-3.5 w-3.5" /> حفظ</button>
          </div>
          <DataTable
            ariaLabel="الدورة المثالية"
            rows={cycles}
            rowKey={(r: any) => r.id}
            dense
            columns={[
              { key: 'w', header: 'مركز العمل', render: (r: any) => r.workCenterName || r.workCenterId },
              { key: 'p', header: 'المنتج', render: (r: any) => r.productName || r.productId },
              { key: 'c', header: 'د/وحدة', render: (r: any) => r.idealCycleMinutes },
              { key: 'x', header: '', render: (r: any) => <button title="حذف" onClick={() => removeCycle(r.id)}><Trash2 className="h-3.5 w-3.5 text-danger" /></button> },
            ]}
            emptyTitle="لا توجد قيم؛ يُستخدم المشتق من الدقائق المخططة."
          />
        </div>
        <div>
          <h4 className="mb-1 text-xs font-black text-ink-secondary">مستهدف OEE وحدود التنبيه</h4>
          <div className="flex flex-wrap items-end gap-2 text-xs">
            <label>المستهدف %<input type="number" min="1" max="100" value={target.t} onChange={(e) => setTarget({ ...target, t: e.target.value })} className="mr-1 w-20 rounded-lg border border-line px-2 py-1.5" /></label>
            <label>حد التحذير %<input type="number" min="1" max="100" value={target.w} onChange={(e) => setTarget({ ...target, w: e.target.value })} className="mr-1 w-20 rounded-lg border border-line px-2 py-1.5" /></label>
            <button disabled={busy} onClick={saveTarget} className="rounded-lg bg-primary px-3 py-1.5 font-bold text-white disabled:opacity-50">حفظ</button>
          </div>
          <p className={`mt-2 text-[11px] ${tone(settings.targetPercent)}`}>أخضر ≥ المستهدف، أصفر ≥ حد التحذير، أحمر أقل منه (الافتراضي 65/40).</p>
        </div>
      </div>
    </div>
  );
};
