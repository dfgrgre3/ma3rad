import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { RestaurantTabStrip } from '../shared/RestaurantTabStrip';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Card, StatCard } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { FormField } from '../../../components/ui/FormField';
import { useToast } from '../../../components/ui/Toast';
import { LoadingState } from '../../../components/ui/StateViews';
import { RestaurantMenuService } from '../../../services/domains/restaurant/RestaurantMenuService';
import { RestaurantItem360Service, type Item360Report } from '../../../services/domains/restaurant/RestaurantItem360Service';

const nf = new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 });

export const RestaurantItem360Page: React.FC = () => {
  const toast = useToast();
  const service = useMemo(() => new RestaurantItem360Service(), []);
  const [items, setItems] = useState<{ productId: string; name: string }[]>([]);
  const [productId, setProductId] = useState('');
  const [period, setPeriod] = useState({ from: '', to: '' });
  const [report, setReport] = useState<Item360Report | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    try {
      const list = new RestaurantMenuService().getMenuItems({ includeHidden: true });
      setItems(list.map((m: any) => ({ productId: m.productId, name: m.productName ?? m.name })));
    } catch (e) {
      toast.error('تعذر تحميل الأصناف', e instanceof Error ? e.message : undefined);
    }
  }, [toast]);

  const load = useCallback(() => {
    if (!productId) return;
    setLoading(true);
    try {
      setReport(service.getReport(productId, period.from || undefined, period.to || undefined));
    } catch (e) {
      toast.error('تعذر تحميل بطاقة الصنف', e instanceof Error ? e.message : undefined);
    } finally {
      setLoading(false);
    }
  }, [productId, period, service, toast]);

  useEffect(() => { load(); }, [load]);

  const maxQty = Math.max(1, ...(report?.daily.map((d) => d.quantity) ?? [1]));

  return (
    <div className="space-y-4">
      <RestaurantTabStrip group="analytics" />
      <PageHeader title="بطاقة الصنف 360" description="مبيعات الصنف وتكلفته النظرية وهامشه ومكوّناته في مكان واحد، من البيانات الموجودة دون جداول جديدة." />
      <Card className="p-4">
        <div className="flex flex-wrap items-end gap-3">
          <FormField label="الصنف">
            <select className="rounded-lg border bg-surface px-3 py-2 text-sm" value={productId} onChange={(e) => setProductId(e.target.value)}>
              <option value="">اختر صنفاً…</option>
              {items.map((i) => <option key={i.productId} value={i.productId}>{i.name}</option>)}
            </select>
          </FormField>
          <FormField label="من تاريخ"><input type="date" className="rounded-lg border bg-surface px-3 py-2 text-sm" value={period.from} onChange={(e) => setPeriod({ ...period, from: e.target.value })} /></FormField>
          <FormField label="إلى تاريخ"><input type="date" className="rounded-lg border bg-surface px-3 py-2 text-sm" value={period.to} onChange={(e) => setPeriod({ ...period, to: e.target.value })} /></FormField>
          <Button variant="primary" leadingIcon={<RefreshCw size={14} />} onClick={load}>تحديث</Button>
        </div>
      </Card>

      {loading ? <LoadingState /> : report && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <StatCard label="الكمية المباعة" value={nf.format(report.sales.quantity)} tone="default" />
            <StatCard label="الإيراد" value={nf.format(report.sales.revenue)} tone="success" />
            <StatCard label="تكلفة الوحدة" value={report.cost.unitCost == null ? 'لا توجد وصفة' : nf.format(report.cost.unitCost)} tone="default" />
            <StatCard label="الهامش" value={report.cost.margin == null ? '—' : nf.format(report.cost.margin)} tone={report.cost.margin != null && report.cost.margin < 0 ? 'danger' : 'success'} />
            <StatCard label="نسبة الهامش" value={report.cost.marginPct == null ? '—' : `${nf.format(report.cost.marginPct)}%`} tone="warning" />
          </div>
          <Card className="p-4">
            <h3 className="mb-2 font-semibold">تعريف الصنف وتصنيفه</h3>
            <p className="text-sm">{report.productName} {report.definition.sku ? `(${report.definition.sku})` : ''} • التصنيف: {report.definition.categoryName ?? report.definition.itemClass ?? '—'} • الوحدة: {report.definition.unit ?? '—'} • الحالة: {report.definition.isActive ? 'نشط' : 'غير نشط'}</p>
            <p className="text-sm text-muted">سعر القائمة الحالي: {report.definition.menuPrice == null ? '—' : nf.format(report.definition.menuPrice)} • القنوات: {report.definition.channels ?? 'الكل'} • محطة التحضير: {report.definition.prepStation ?? '—'} • زمن التحضير المخطط: {report.definition.plannedPrepMinutes == null ? '—' : `${report.definition.plannedPrepMinutes} د`}</p>
            {report.definition.allergens.length > 0 && <p className="text-sm text-warning">مسببات حساسية: {report.definition.allergens.join('، ')}</p>}
            {report.definition.unavailableReason && <p className="text-sm font-bold text-danger">غير متاح حاليًا (86): {report.definition.unavailableReason}</p>}
            <p className="text-sm">المخزون: {nf.format(report.stock.onHand)} (متاح {nf.format(report.stock.available)}، محجوز {nf.format(report.stock.reserved)}) في {report.stock.warehouses} مخزن</p>
            <p className="text-sm">الهالك المعتمد: {nf.format(report.waste.quantity)} ({report.waste.wastePct == null ? '—' : `${nf.format(report.waste.wastePct)}%`}) بقيمة {nf.format(report.waste.value)}</p>
            <p className="text-sm">التحضير الفعلي: {report.prep.actualAvgMinutes == null ? '—' : `${nf.format(report.prep.actualAvgMinutes)} د (متوسط)`}{report.prep.stationPerformance.length ? ` • المحطات: ${report.prep.stationPerformance.map((s) => `${s.station}: ${nf.format(s.avgMinutes)} د ×${s.orders}`).join(' · ')}` : ''}</p>
            <p className="text-sm">تقييم العملاء: {report.feedback.avgRating == null ? 'لا تقييمات' : `${nf.format(report.feedback.avgRating)}/5 (${report.feedback.count})`} • شكاوى مرتبطة: {report.feedback.complaints}</p>
            <p className="text-sm text-muted">أيام بلا بيع في الفترة: {report.availability.zeroSaleDays} من {report.availability.periodDays} يوم</p>
            {report.nutrition && <p className="text-sm text-muted">غذائيًا لكل حصة ({report.nutrition.servingSize ?? '—'}): {report.nutrition.calories ?? '—'} سعرة • بروتين {report.nutrition.proteinG ?? '—'} • كربوهيدرات {report.nutrition.carbsG ?? '—'} • دهون {report.nutrition.fatG ?? '—'} • سكر {report.nutrition.sugarG ?? '—'} • صوديوم {report.nutrition.sodiumMg ?? '—'} • ألياف {report.nutrition.fiberG ?? '—'}</p>}
            {report.previousPeriod && <p className="text-sm">مقارنة بالفترة السابقة: الكمية {nf.format(report.previousPeriod.quantity)} ({report.previousPeriod.qtyChangePct == null ? '—' : `${nf.format(report.previousPeriod.qtyChangePct)}%`}) • الإيراد {nf.format(report.previousPeriod.revenue)} ({report.previousPeriod.revenueChangePct == null ? '—' : `${nf.format(report.previousPeriod.revenueChangePct)}%`})</p>}
            {report.suggestions.length > 0 && <div className="mt-2 rounded bg-warning-soft p-2"><h4 className="text-sm font-semibold text-warning">اقتراحات التحسين</h4><ul className="list-disc ps-5 text-sm">{report.suggestions.map((s, i) => <li key={i}>{s}</li>)}</ul></div>}
          </Card>
          <Card className="p-4">
            <h3 className="mb-2 font-semibold">المبيعات اليومية</h3>
            {report.daily.length === 0 ? <div className="text-sm text-muted">لا مبيعات في الفترة.</div> : (
              <div className="space-y-1">
                {report.daily.map((d) => (
                  <div key={d.day} className="flex items-center gap-2 text-xs">
                    <span className="w-24 shrink-0">{d.day}</span>
                    <div className="h-3 flex-1 rounded bg-surface-muted"><div className="h-3 rounded bg-primary" style={{ width: `${(d.quantity / maxQty) * 100}%` }} /></div>
                    <span className="w-28 text-left">{nf.format(d.quantity)} · {nf.format(d.revenue)}</span>
                  </div>
                ))}
              </div>
            )}
            {report.sales.voidedQuantity > 0 && <p className="mt-2 text-xs text-warning">كميات ملغاة (VOID): {nf.format(report.sales.voidedQuantity)}</p>}
          </Card>
          <Card className="p-4">
            <h3 className="mb-2 font-semibold">مكوّنات الوصفة</h3>
            {report.ingredients.length === 0 ? <div className="text-sm text-muted">لا توجد وصفة نشطة لهذا الصنف.</div> : (
              <table className="w-full text-sm">
                <thead><tr className="text-right text-xs text-muted"><th className="p-1.5">المكوّن</th><th>الكمية</th><th>الوحدة</th><th>هالك %</th><th>تكلفة السطر</th></tr></thead>
                <tbody>
                  {report.ingredients.map((r) => (
                    <tr key={r.id} className="border-t"><td className="p-1.5 font-semibold">{r.productName}</td><td>{nf.format(r.quantity)}</td><td>{r.unit ?? '—'}</td><td>{nf.format(r.wastePercent)}</td><td>{nf.format(r.lineCost)}</td></tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>
          <div className="grid gap-3 lg:grid-cols-2">
            <Card className="p-4">
              <h3 className="mb-2 font-semibold">المبيعات حسب الفرع والقناة والساعة</h3>
              {report.byBranch.length === 0 ? <p className="text-sm text-muted">لا مبيعات.</p> : report.byBranch.map((b) => (
                <p key={b.branchName} className="text-sm">• {b.branchName}: {nf.format(b.quantity)} قطعة • {nf.format(b.revenue)} • {b.orders} طلب</p>
              ))}
              {report.byChannel.map((c) => <p key={c.channel} className="text-sm text-muted">قناة {c.channel}: {nf.format(c.quantity)} • {nf.format(c.revenue)}</p>)}
              {report.byHour.length > 0 && <p className="mt-2 text-xs text-muted">حسب الساعة: {report.byHour.map((h) => `${String(h.hour).padStart(2, '0')}:00 ×${nf.format(h.quantity)}`).join(' · ')}</p>}
            </Card>
            <Card className="p-4">
              <h3 className="mb-2 font-semibold">تاريخ الأسعار وتغييرات الوصفة</h3>
              {report.priceHistory.length === 0 ? <p className="text-sm text-muted">لا تغييرات أسعار مسجلة.</p> : report.priceHistory.map((p, i) => (
                <p key={i} className="text-sm">{p.at ?? '—'} • {p.field}: {p.oldValue == null ? '—' : nf.format(p.oldValue)} ← {p.newValue == null ? '—' : nf.format(p.newValue)}{p.reason ? ` (${p.reason})` : ''}</p>
              ))}
              {report.recipeHistory.length === 0 ? <p className="text-sm text-muted mt-2">لا إصدارات وصفة.</p> : report.recipeHistory.map((r) => (
                <p key={r.bomId} className="text-sm">وصفة {r.name ?? ''} v{r.version ?? '—'} • {r.status ?? '—'} • أُنشئت {r.createdAt ?? '—'}{r.updatedAt && r.updatedAt !== r.createdAt ? ` • حُدّثت ${r.updatedAt}` : ''}</p>
              ))}
            </Card>
          </div>
        </>
      )}
    </div>
  );
};
