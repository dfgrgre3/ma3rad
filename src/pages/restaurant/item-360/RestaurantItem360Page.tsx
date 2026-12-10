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
        </>
      )}
    </div>
  );
};
