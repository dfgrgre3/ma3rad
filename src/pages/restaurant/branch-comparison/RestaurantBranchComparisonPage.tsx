import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { RestaurantTabStrip } from '../shared/RestaurantTabStrip';
import { BarChart3, TrendingDown, RefreshCw, Clock3, Trash2, Percent } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Card, StatCard } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { DataTable, type DataTableColumn } from '../../../components/ui/DataTable';
import { FormField } from '../../../components/ui/FormField';
import { useToast } from '../../../components/ui/Toast';
import { LoadingState } from '../../../components/ui/StateViews';
import {
  RestaurantBranchComparisonService,
  type BranchComparison, type BranchMetrics, type BranchDrilldown, type BranchPeriodDelta,
} from '../../../services/domains/restaurant/RestaurantBranchComparisonService';

const currency = new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 });

export const RestaurantBranchComparisonPage: React.FC = () => {
  const toast = useToast();
  const service = useMemo(() => new RestaurantBranchComparisonService(), []);
  const [loading, setLoading] = useState(true);
  const [comparison, setComparison] = useState<BranchComparison | null>(null);
  const [period, setPeriod] = useState({ from: '', to: '' });
  const [selected, setSelected] = useState<BranchMetrics | null>(null);
  const [drilldown, setDrilldown] = useState<BranchDrilldown | null>(null);
  const [periodDelta, setPeriodDelta] = useState<BranchPeriodDelta | null>(null);
  const [showDefs, setShowDefs] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    try {
      const result = service.compare(period.from || undefined, period.to || undefined);
      setComparison(result);
      setSelected(result.branches[0] ?? null);
    } catch (e) {
      toast.error('تعذر إنشاء مقارنة الفروع', e instanceof Error ? e.message : undefined);
    } finally {
      setLoading(false);
    }
  }, [service, period.from, period.to, toast]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!selected) { setDrilldown(null); setPeriodDelta(null); return; }
    try { setDrilldown(service.getBranchDrilldown(selected.branchId, period.from || undefined, period.to || undefined)); } catch { setDrilldown(null); }
    if (period.from && period.to) {
      try { setPeriodDelta(service.compareBranchToPreviousPeriod(selected.branchId, period.from, period.to)); } catch { setPeriodDelta(null); }
    } else setPeriodDelta(null);
  }, [selected, service, period.from, period.to]);

  const scoreClass = (score: number) => score >= 60 ? 'text-success' : score >= 45 ? 'text-warning' : 'text-danger';

  const columns: DataTableColumn<BranchMetrics>[] = [
    { key: 'rank', header: '#', render: (_r, i) => i + 1 },
    { key: 'branch', header: 'الفرع', render: (r) => <span className="font-medium">{r.branchName}</span> },
    { key: 'sales', header: 'المبيعات', render: (r) => currency.format(r.sales) },
    { key: 'netrev', header: 'صافي الإيراد', render: (r) => currency.format(r.netRevenue) },
    { key: 'orders', header: 'الطلبات', render: (r) => r.orders },
    { key: 'ticket', header: 'متوسط الفاتورة', render: (r) => currency.format(r.avgTicket) },
    { key: 'profit', header: 'الربح الإجمالي', render: (r) => <span className={r.grossProfit >= 0 ? 'text-success' : 'text-danger'}>{currency.format(r.grossProfit)}</span> },
    { key: 'margin', header: 'هامش الربح', render: (r) => `${currency.format(r.grossMarginPct)}%` },
    { key: 'food', header: 'Food Cost', render: (r) => <span className={r.foodCostPct > 40 ? 'text-danger' : ''}>{currency.format(r.foodCostPct)}% ({currency.format(r.foodCost)})</span> },
    { key: 'disc', header: 'الخصومات', render: (r) => <span>{currency.format(r.discountValue)} ({currency.format(r.discountPct)}%)</span> },
    { key: 'turn', header: 'دوران الطاولات/يوم', render: (r) => r.tableTurnoverPerDay === null ? '—' : `${currency.format(r.tableTurnoverPerDay)} (${r.tableCount} طاولة × ${r.activeDays} يوم)` },
    { key: 'perday', header: 'مبيعات/يوم تشغيل', render: (r) => currency.format(r.salesPerOperatingDay) },
    { key: 'speed', header: 'زمن الخدمة', render: (r) => `${currency.format(r.avgServiceMinutes)} د` },
    { key: 'waste', header: 'الهالك', render: (r) => <span className={r.wastePct > (comparison?.averages.wastePct ?? 0) ? 'text-danger' : ''}>{currency.format(r.wastePct)}%</span> },
    { key: 'labor', header: 'العمالة', render: (r) => r.laborCost == null ? '—' : <span>{currency.format(r.laborCost)}{r.laborPct != null && <span className="text-xs text-muted"> ({currency.format(r.laborPct)}%)</span>}</span> },
    { key: 'net', header: 'صافي الربح', render: (r) => r.netProfit == null ? '—' : <span className={r.netProfit >= 0 ? 'text-success' : 'text-danger'}>{currency.format(r.netProfit)}</span> },
    { key: 'rating', header: 'تقييم العملاء', render: (r) => r.avgRating == null ? '—' : `${currency.format(r.avgRating)} ★ (${r.ratingCount})` },
    { key: 'score', header: 'الدرجة', render: (r) => <span className={`font-bold ${scoreClass(r.performanceScore)}`}>{currency.format(r.performanceScore)}</span> },
  ];

  return (
    <div className="space-y-4">
      <RestaurantTabStrip group="analytics" />
      <PageHeader
        title="مقارنة أداء الفروع"
        description="مقارنة تلقائية للمبيعات والتكاليف والربحية وسرعة الخدمة والهالك بين الفروع، مع تحليل أسباب الاختلاف لكل فرع."
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="عدد الفروع" value={loading ? '—' : String(comparison?.branches.length ?? 0)} tone="default" />
        <StatCard label="متوسط المبيعات" value={loading ? '—' : currency.format(comparison?.averages.sales ?? 0)} tone="default" />
        <StatCard label="أفضل فرع" value={loading ? '—' : comparison?.branches.find((b) => b.branchId === comparison.bestBranchId)?.branchName ?? '—'} tone="success" />
        <StatCard label="أقل فرع" value={loading ? '—' : comparison?.branches.find((b) => b.branchId === comparison.worstBranchId)?.branchName ?? '—'} tone="danger" />
      </div>

      <Card className="p-4">
        <div className="mb-3 flex flex-wrap items-end gap-3">
          <div><FormField label="من تاريخ"><input type="date" className="rounded-lg border bg-surface px-3 py-2 text-sm" value={period.from} onChange={(e) => setPeriod({ ...period, from: e.target.value })} /></FormField></div>
          <div><FormField label="إلى تاريخ"><input type="date" className="rounded-lg border bg-surface px-3 py-2 text-sm" value={period.to} onChange={(e) => setPeriod({ ...period, to: e.target.value })} /></FormField></div>
          <Button variant="primary" leadingIcon={<RefreshCw size={14} />} onClick={load}>تحديث المقارنة</Button>
          {comparison && <div className="mr-auto flex items-center gap-2 text-xs text-muted"><span>آخر تحديث: {new Date(comparison.generatedAt).toLocaleTimeString('ar-EG')}</span>{comparison.periodDays !== null && <span>• الفترة {comparison.periodDays} يوم (موحّدة لكل الفروع)</span>}<Button variant="secondary" onClick={() => setShowDefs(!showDefs)}>تعريف المؤشرات</Button></div>}
        </div>

        {loading ? <LoadingState /> : comparison && comparison.branches.length > 0 ? (
          <>
            {showDefs && <div className="mb-3 rounded-lg border bg-surface-muted/40 p-3 text-sm"><b>تعريف المؤشرات (موحّد لكل الفروع):</b><ul className="mt-1 list-disc space-y-0.5 ps-5">{comparison.definitions.map((d) => <li key={d.key}><b>{d.label}:</b> {d.definition}</li>)}</ul></div>}
            {comparison.topVsBottomExplanation.length > 0 && (
              <div className="mb-3 rounded-lg border border-primary/30 bg-primary/5 p-3 text-sm">
                <b>لماذا تفوّق الأفضل على الأسوأ؟</b>
                <ul className="mt-1 list-disc space-y-0.5 ps-5">{comparison.topVsBottomExplanation.map((e, i) => <li key={i}>{e}</li>)}</ul>
              </div>
            )}
            {comparison.bestPractices.length > 0 && (
              <div className="mb-3 text-sm"><b>أفضل الممارسات وأضعف النتائج لكل مؤشر:</b>
                <div className="mt-1 flex flex-wrap gap-2">{comparison.bestPractices.map((bp) => <span key={bp.kpi} title={bp.explanation} className="rounded-full border bg-surface px-2.5 py-1 text-xs">{bp.label}: الأفضل {bp.bestBranchName} ({currency.format(bp.bestValue)}) • الأضعف {bp.worstBranchName} ({currency.format(bp.worstValue)})</span>)}</div>
              </div>
            )}
            <DataTable
              ariaLabel="مقارنة أداء الفروع"
              columns={columns}
              rows={comparison.branches}
              rowKey={(r) => r.branchId}
              onRowClick={(r) => setSelected(r)}
              rowClassName={(r) => selected?.branchId === r.branchId ? 'bg-primary/5' : ''}
              emptyTitle="لا توجد فروع"
              emptyDescription="لا توجد بيانات فروع في الفترة المحددة."
            />

            {selected && (
              <div className="mt-4 rounded-lg border bg-surface-muted/40 p-4">
                <div className="mb-3 flex items-center gap-2 font-bold">
                  <BarChart3 size={17} /> أسباب الاختلاف — {selected.branchName}
                </div>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="rounded border bg-surface p-3"><div className="flex items-center gap-1 text-xs text-muted"><Percent size={12} /> هامش الربح</div><div className="text-lg font-bold">{currency.format(selected.grossMarginPct)}%</div></div>
                  <div className="rounded border bg-surface p-3"><div className="flex items-center gap-1 text-xs text-muted"><Clock3 size={12} /> زمن الخدمة</div><div className="text-lg font-bold">{currency.format(selected.avgServiceMinutes)} د</div></div>
                  <div className="rounded border bg-surface p-3"><div className="flex items-center gap-1 text-xs text-muted"><Trash2 size={12} /> نسبة الهالك</div><div className="text-lg font-bold">{currency.format(selected.wastePct)}%</div></div>
                  <div className="rounded border bg-surface p-3"><div className="flex items-center gap-1 text-xs text-muted"><TrendingDown size={12} /> الإلغاءات</div><div className="text-lg font-bold">{currency.format(selected.cancellationRate)}%</div></div>
                </div>
                <ul className="mt-3 list-disc space-y-1 pr-5 text-sm">
                  {selected.causes.map((cause, i) => <li key={i}>{cause}</li>)}
                </ul>
                {periodDelta && (
                  <div className="mt-3 text-sm"><b>نفس الفرع عبر الفترات</b> ({periodDelta.previous ? `${periodDelta.previous.from} ← ${periodDelta.previous.to}` : 'لا فترة سابقة'} ← {periodDelta.current.from} ← {periodDelta.current.to}):
                    <ul className="mt-1 list-disc space-y-0.5 pr-5">{periodDelta.explanations.map((e, i) => <li key={i}>{e}</li>)}</ul></div>
                )}
                {drilldown && (
                  <div className="mt-3 grid gap-3 text-sm md:grid-cols-2">
                    <div><b>أبطأ الطلبات (سبب زمن الخدمة):</b><ul className="mt-1 list-disc ps-5">{drilldown.slowOrders.slice(0, 5).map((o) => <li key={o.orderId}><a className="text-primary underline" href="/restaurant/orders-analysis">{o.orderNumber}</a> — {currency.format(o.avgPrepMinutes)} د</li>)}{!drilldown.slowOrders.length && <li className="text-muted">لا طلبات بطيئة</li>}</ul></div>
                    <div><b>الطلبات الملغاة:</b><ul className="mt-1 list-disc ps-5">{drilldown.cancelledOrders.slice(0, 5).map((o) => <li key={o.orderId}><a className="text-primary underline" href="/restaurant/orders-analysis">{o.orderNumber}</a> — {o.createdAt?.slice(0, 10)}</li>)}{!drilldown.cancelledOrders.length && <li className="text-muted">لا إلغاءات</li>}</ul></div>
                    <div><b>أكبر الخصومات:</b><ul className="mt-1 list-disc ps-5">{drilldown.topDiscountOrders.slice(0, 5).map((o) => <li key={o.orderId}><a className="text-primary underline" href="/restaurant/orders-analysis">{o.orderNumber}</a> — {currency.format(o.discount)}</li>)}{!drilldown.topDiscountOrders.length && <li className="text-muted">لا خصومات</li>}</ul></div>
                    <div><b>أكبر الهالك:</b><ul className="mt-1 list-disc ps-5">{drilldown.wasteRecords.slice(0, 5).map((w) => <li key={w.id}>{w.date} — {w.reason ?? 'هالك'}: {currency.format(w.value)} ({currency.format(w.quantity)})</li>)}{!drilldown.wasteRecords.length && <li className="text-muted">لا هالك معتمد</li>}</ul></div>
                    <div><b>أدنى التقييمات:</b><ul className="mt-1 list-disc ps-5">{drilldown.lowRatings.slice(0, 5).map((r) => <li key={r.id}>{r.rating}★ — {r.createdAt?.slice(0, 10)}</li>)}{!drilldown.lowRatings.length && <li className="text-muted">لا تقييمات منخفضة</li>}</ul></div>
                  </div>
                )}
              </div>
            )}
          </>
        ) : <LoadingState />}
      </Card>
    </div>
  );
};
