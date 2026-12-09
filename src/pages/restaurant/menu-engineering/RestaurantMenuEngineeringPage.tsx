import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { RestaurantTabStrip } from '../shared/RestaurantTabStrip';
import { Sparkles, RefreshCw, TrendingUp, TrendingDown, Tags, CircleDollarSign, CheckCircle2 } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Card, StatCard } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { DataTable, type DataTableColumn } from '../../../components/ui/DataTable';
import { FormField } from '../../../components/ui/FormField';
import { useToast } from '../../../components/ui/Toast';
import { LoadingState } from '../../../components/ui/StateViews';
import { usePermission } from '../../../hooks/domains/auth/usePermission';
import {
  MenuEngineeringService,
  type MenuCategory, type MenuEngineeringReport, type MenuSuggestion,
} from '../../../services/domains/restaurant/MenuEngineeringService';
import { RestaurantMenuService } from '../../../services/domains/restaurant/RestaurantMenuService';
import { createRoutedMenuEngineeringService } from '../../../services/domains/restaurant/restaurantMenuLanOps';

const CATEGORY_LABEL: Record<MenuCategory, string> = {
  STAR: 'نجم', PLOWHORSE: 'حصان عمل', PUZZLE: 'لغز', DOG: 'ضعيف',
  COST_UNKNOWN: 'تكلفة غير معروفة',
};
const CATEGORY_CLASS: Record<MenuCategory, string> = {
  STAR: 'bg-success-soft text-success',
  PLOWHORSE: 'bg-primary/10 text-primary',
  PUZZLE: 'bg-warning-soft text-warning',
  DOG: 'bg-danger-soft text-danger',
  COST_UNKNOWN: 'bg-muted/40 text-muted',
};
const currency = new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 });

export const RestaurantMenuEngineeringPage: React.FC = () => {
  const toast = useToast();
  const canManage = usePermission()('restaurant.menu.manage');
  const service = useMemo(() => createRoutedMenuEngineeringService(), []);
  const [loading, setLoading] = useState(true);
  const [report, setReport] = useState<MenuEngineeringReport | null>(null);
  const [period, setPeriod] = useState({ from: '', to: '' });
  const [applied, setApplied] = useState<Set<string>>(new Set());

  const load = useCallback(() => {
    setLoading(true);
    try {
      setReport(service.analyze(period.from || undefined, period.to || undefined));
      setApplied(new Set());
    } catch (e) {
      toast.error('تعذر تحليل ربحية المنيو', e instanceof Error ? e.message : undefined);
    } finally {
      setLoading(false);
    }
  }, [service, period.from, period.to, toast]);

  useEffect(() => { load(); }, [load]);

  const [exclusionStats, setExclusionStats] = useState<ReturnType<RestaurantMenuService['getExclusionStats']>>([]);
  useEffect(() => {
    try { setExclusionStats(new RestaurantMenuService().getExclusionStats(30)); } catch { setExclusionStats([]); }
  }, []);

  const applyPrice = async (suggestion: MenuSuggestion) => {
    if (suggestion.suggestedPrice == null || !canManage) return;
    try {
      await service.applyPrice(suggestion.menuItemId, suggestion.suggestedPrice);
      setApplied((prev) => new Set(prev).add(suggestion.menuItemId));
      toast.success(`تم تطبيق السعر ${currency.format(suggestion.suggestedPrice)} — موثّق في سجل الرقابة`);
    } catch (e) {
      toast.error('تعذر تطبيق السعر', e instanceof Error ? e.message : undefined);
    }
  };

  const columns: DataTableColumn<NonNullable<MenuEngineeringReport['items'][number]>>[] = [
    { key: 'name', header: 'الصنف', render: (r) => <span className="font-medium">{r.productName}</span> },
    { key: 'qty', header: 'الكمية', render: (r) => r.quantity },
    { key: 'orders', header: 'الطلبات', render: (r) => r.orders },
    { key: 'revenue', header: 'الإيراد', render: (r) => currency.format(r.revenue) },
    { key: 'cost', header: 'التكلفة', render: (r) => r.totalCost == null ? 'غير متاحة' : currency.format(r.totalCost) },
    { key: 'margin', header: 'الهامش', render: (r) => r.margin == null || r.marginPct == null
      ? 'يلزم تعريف وصفة نشطة'
      : <span className={r.margin >= 0 ? 'text-success' : 'text-danger'}>{currency.format(r.margin)} ({currency.format(r.marginPct)}%)</span> },
    { key: 'category', header: 'التصنيف', render: (r) => <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${CATEGORY_CLASS[r.category]}`}>{CATEGORY_LABEL[r.category]}</span> },
  ];

  return (
    <div className="space-y-4">
      <RestaurantTabStrip group="analytics" />
      <PageHeader
        title="محلل ربحية المنيو"
        description="يحلل ربحية الأصناف ذات الوصفات النشطة؛ الأصناف التي لا تتوفر لها تكلفة وصفة تُعلّم بوضوح ولا تُستخدم لتوليد توصيات سعرية."
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <StatCard label="الأصناف المحلّلة" value={loading ? '—' : String(report?.items.length ?? 0)} tone="default" />
        <StatCard label="أصحاب أعلى هامش" value={loading ? '—' : report?.items.filter((i) => i.category === 'STAR').length.toString() ?? '0'} tone="success" />
        <StatCard label="أصناف تحتاج إجراء" value={loading ? '—' : report?.items.filter((i) => i.category === 'DOG' || i.category === 'PLOWHORSE').length.toString() ?? '0'} tone="warning" />
        <StatCard label="بلا تكلفة وصفة" value={loading ? '—' : report?.items.filter((i) => i.category === 'COST_UNKNOWN').length.toString() ?? '0'} tone="danger" />
        <StatCard label="توصيات قابلة للتطبيق" value={loading ? '—' : String(report?.suggestions.filter((s) => s.suggestedPrice != null).length ?? 0)} tone="default" />
      </div>

      <Card className="p-4">
        <div className="mb-3 flex flex-wrap items-end gap-3">
          <div><FormField label="من تاريخ"><input type="date" className="rounded-lg border bg-surface px-3 py-2 text-sm" value={period.from} onChange={(e) => setPeriod({ ...period, from: e.target.value })} /></FormField></div>
          <div><FormField label="إلى تاريخ"><input type="date" className="rounded-lg border bg-surface px-3 py-2 text-sm" value={period.to} onChange={(e) => setPeriod({ ...period, to: e.target.value })} /></FormField></div>
          <Button variant="primary" leadingIcon={<RefreshCw size={14} />} onClick={load}>إعادة التحليل</Button>
        </div>

        {loading ? <LoadingState /> : report && report.items.length > 0 ? (
          <DataTable
            ariaLabel="تحليل ربحية المنيو"
            columns={columns}
            rows={report.items}
            rowKey={(r) => r.menuItemId}
            emptyTitle="لا توجد أصناف"
            emptyDescription="لا توجد مبيعات في الفترة المحددة."
          />
        ) : <LoadingState />}
      </Card>

      {report && report.suggestions.length > 0 && (
        <Card className="p-4">
          <div className="mb-3 flex items-center gap-2 font-bold"><Sparkles size={18} /> الاقتراحات المدروسة</div>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {report.suggestions.map((s, index) => (
              <div key={`${s.menuItemId}-${index}`} className="rounded-lg border bg-surface-muted/30 p-3">
                <div className="mb-1 flex items-center justify-between gap-2">
                  <span className="font-bold">{s.productName}</span>
                  <span className={`rounded px-2 py-0.5 text-xs ${CATEGORY_CLASS[s.category]}`}>{CATEGORY_LABEL[s.category]}</span>
                </div>
                <div className="mb-1 flex items-center gap-1 text-sm font-semibold text-primary">
                  {s.kind === 'RAISE_PRICE' ? <TrendingUp size={14} /> : s.kind === 'LOWER_PRICE' || s.kind === 'PROMOTE' ? <TrendingDown size={14} /> : s.kind === 'BUNDLE' ? <Tags size={14} /> : <CircleDollarSign size={14} />}
                  {s.title}
                </div>
                <p className="text-xs leading-relaxed text-muted">{s.rationale}</p>
                <div className="mt-2 flex items-center justify-between">
                  <span className="text-xs">
                    الحالي: {currency.format(s.currentPrice)}
                    {s.suggestedPrice != null && <> → المقترح: <b className="text-primary">{currency.format(s.suggestedPrice)}</b></>}
                  </span>
                  {s.suggestedPrice != null && canManage && (
                    applied.has(s.menuItemId)
                      ? <span className="flex items-center gap-1 text-xs text-success"><CheckCircle2 size={13} /> طُبّق</span>
                      : <Button size="sm" variant="primary" onClick={() => applyPrice(s)}>تطبيق</Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      <Card className="p-4">
        <h3 className="mb-1 font-semibold">أكثر المكوّنات استبعاداً (آخر 30 يوماً)</h3>
        <p className="mb-3 text-xs text-[var(--cerami-muted)]">مكوّن يُستبعد كثيراً قد يعني أن الوصفة تحتاج مراجعة، أو أن تقديمه كخيار إضافي أنسب.</p>
        {exclusionStats.length === 0 ? <div className="text-sm text-[var(--cerami-muted)]">لا توجد استبعادات مسجلة.</div> : (
          <table className="w-full text-sm">
            <thead><tr className="text-right text-xs text-[var(--cerami-muted)]"><th className="p-1.5">المكوّن</th><th>عدد المرات</th><th>الوحدات</th><th>عدد الأطباق</th><th>أكثر طبق</th></tr></thead>
            <tbody>
              {exclusionStats.slice(0, 15).map((r) => (
                <tr key={r.name} className="border-t"><td className="p-1.5 font-semibold">بدون {r.name}</td><td>{r.times}</td><td>{r.units}</td><td>{r.dishes}</td><td>{r.topDish}</td></tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
};
