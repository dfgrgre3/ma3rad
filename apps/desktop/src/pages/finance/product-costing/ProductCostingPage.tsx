import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, BarChart3, Coins, Factory, Scale, TrendingDown, TrendingUp } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { ManufacturingService } from '../../../services/domains/manufacturing/ManufacturingService';
import { useActivityElements } from '../../../hooks/domains/config/useActivityUi';
import { TradeProfitabilityView } from './TradeProfitabilityView';
import type { ProductionOrderCost } from '../../../services/domains/manufacturing/ManufacturingService/types';

const fmt = (n: number) => new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 }).format(n || 0) + ' ج';

interface ProductCost {
  productId: string;
  productName: string;
  orders: number;
  totalQty: number;
  materialCost: number;
  laborCost: number;
  overheadCost: number;
  totalCost: number;
  costPerUnit: number;
  standardCost: number;
  variance: number;
  variancePercent: number | null;
}

const STATUS_LABEL: Record<string, string> = {
  PLANNED: 'مخطط', RELEASED: 'صادر', IN_PROGRESS: 'قيد التنفيذ', COMPLETED: 'مكتمل', CANCELLED: 'ملغى',
};

const ProductionCostingView: React.FC = () => {
  const service = useMemo(() => new ManufacturingService(), []);
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [selectedProduct, setSelectedProduct] = useState<string | null>(null);

  const report = useMemo(() => {
    try { return service.getProductionCostReport(); } catch { return null; }
  }, [service]);

  const byProduct = useMemo(() => {
    if (!report) return [] as ProductCost[];
    const map = new Map<string, ProductCost & { _orders: ProductionOrderCost[] }>();
    for (const o of report.orders) {
      const key = o.productId;
      const entry = map.get(key) ?? {
        productId: key, productName: o.productName, orders: 0, totalQty: 0,
        materialCost: 0, laborCost: 0, overheadCost: 0, totalCost: 0,
        costPerUnit: 0, standardCost: 0, variance: 0, variancePercent: null,
        _orders: [],
      } as ProductCost & { _orders: ProductionOrderCost[] };
      entry.orders += 1;
      entry.totalQty += o.quantity || 0;
      entry.materialCost += o.materialCost || 0;
      entry.laborCost += o.laborCost || 0;
      entry.overheadCost += (o.overheadCost || 0);
      entry.totalCost += o.totalCost || 0;
      entry.standardCost += o.standardCost || 0;
      entry._orders.push(o);
      map.set(key, entry);
    }
    return [...map.values()].map((p) => {
      const { _orders, ...rest } = p;
      void _orders;
      return {
        ...rest,
        costPerUnit: rest.totalQty > 0 ? rest.totalCost / rest.totalQty : 0,
        variance: rest.totalCost - rest.standardCost,
        variancePercent: rest.standardCost > 0 ? ((rest.totalCost - rest.standardCost) / rest.standardCost) * 100 : null,
      };
    }).sort((a, b) => b.totalCost - a.totalCost);
  }, [report]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return byProduct;
    return byProduct.filter((p) => p.productName.toLowerCase().includes(q));
  }, [byProduct, search]);

  const detailOrders = useMemo(() => {
    if (!selectedProduct || !report) return [] as ProductionOrderCost[];
    return report.orders.filter((o) => o.productId === selectedProduct);
  }, [selectedProduct, report]);

  const selected = byProduct.find((p) => p.productId === selectedProduct) || null;

  const totals = report ? {
    material: report.totalMaterialCost,
    labor: report.totalLaborCost,
    overhead: report.orders.reduce((s, o) => s + (o.overheadCost || 0), 0),
    total: report.totalCost,
    qty: report.totalQuantity,
    maintenance: report.maintenanceCost,
  } : null;

  return (
    <div className="erp-page space-y-4">
      <PageHeader
        icon={<Coins className="h-5 w-5" />}
        eyebrow="التكاليف الصناعية"
        title="تكاليف الإنتاج"
        description="تكلفة المنتج من مكوناتها: المواد المباشرة، العمالة المباشرة، التكاليف الصناعية غير المباشرة، والاستهلاك الفعلي — مقارنة بالمعيار وتحليل الانحراف. البيانات من أوامر التشغيل الفعلية."
      />

      {totals && (
        <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {[
            { label: 'إجمالي التكلفة', value: fmt(totals.total), icon: Coins, cls: 'text-primary' },
            { label: 'تكلفة المواد', value: fmt(totals.material), icon: Factory, cls: 'text-ink' },
            { label: 'العمالة المباشرة', value: fmt(totals.labor), icon: Scale, cls: 'text-info' },
            { label: 'التكاليف غير المباشرة', value: fmt(totals.overhead), icon: BarChart3, cls: 'text-warning' },
            { label: 'تكلفة الصيانة', value: fmt(totals.maintenance), icon: AlertTriangle, cls: 'text-warning' },
            { label: 'إجمالي الكمية', value: totals.qty.toLocaleString('ar-EG'), icon: TrendingUp, cls: 'text-success' },
          ].map((k) => (
            <div key={k.label} className="rounded-[2px] border border-line bg-surface p-3">
              <div className="flex items-center justify-between text-xs text-muted">
                <span>{k.label}</span><k.icon className={`h-4 w-4 ${k.cls}`} />
              </div>
              <div className={`mt-1 text-lg font-black ${k.cls}`}>{k.value}</div>
            </div>
          ))}
        </section>
      )}

      <section className="flex items-center justify-between gap-2">
        <div className="relative">
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="بحث عن منتج..."
            className="min-h-9 w-64 rounded-[2px] border border-line bg-surface-muted px-3 py-1.5 text-xs focus:border-primary focus:outline-none" />
        </div>
        <button type="button" onClick={() => navigate('/manufacturing/costing')}
          className="inline-flex items-center gap-1 rounded border border-line bg-surface px-3 py-1.5 text-xs font-bold text-ink hover:bg-surface-muted">
          <ArrowLeft className="h-3.5 w-3.5" /> تقرير أوامر التشغيل التفصيلي
        </button>
      </section>

      <section className="overflow-x-auto rounded-[2px] border border-line bg-surface">
        <table className="w-full text-right text-xs">
          <thead className="border-b border-line bg-surface-muted text-[11px] text-ink-secondary">
            <tr>
              <th className="px-3 py-2 font-bold">المنتج</th>
              <th className="px-3 py-2 font-bold">الأوامر</th>
              <th className="px-3 py-2 font-bold">الكمية</th>
              <th className="px-3 py-2 font-bold">المواد</th>
              <th className="px-3 py-2 font-bold">العمالة</th>
              <th className="px-3 py-2 font-bold">غير مباشر</th>
              <th className="px-3 py-2 font-bold">الإجمالي</th>
              <th className="px-3 py-2 font-bold">تكلفة الوحدة</th>
              <th className="px-3 py-2 font-bold">المعياري</th>
              <th className="px-3 py-2 font-bold">الانحراف</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {filtered.length === 0 ? (
              <tr><td colSpan={10} className="px-3 py-8 text-center text-muted">
                {report ? 'لا توجد أوامر إنتاج بتكاليف.' : 'تعذر تحميل تقرير التكاليف — تحقق من صلاحية التصنيع.'}
              </td></tr>
            ) : filtered.map((p) => (
              <tr key={p.productId} onClick={() => setSelectedProduct(p.productId)}
                className={`cursor-pointer hover:bg-surface-muted/40 ${selectedProduct === p.productId ? 'bg-primary/5' : ''}`}>
                <td className="px-3 py-2.5 font-bold text-primary">{p.productName}</td>
                <td className="px-3 py-2.5">{p.orders}</td>
                <td className="px-3 py-2.5">{p.totalQty.toLocaleString('ar-EG')}</td>
                <td className="px-3 py-2.5">{fmt(p.materialCost)}</td>
                <td className="px-3 py-2.5">{fmt(p.laborCost)}</td>
                <td className="px-3 py-2.5">{fmt(p.overheadCost)}</td>
                <td className="px-3 py-2.5 font-bold">{fmt(p.totalCost)}</td>
                <td className="px-3 py-2.5 font-bold text-ink">{fmt(p.costPerUnit)}</td>
                <td className="px-3 py-2.5 text-muted">{p.standardCost > 0 ? fmt(p.standardCost) : '—'}</td>
                <td className="px-3 py-2.5">
                  {p.variancePercent == null ? <span className="text-muted">—</span> : (
                    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      p.variance > 0 ? 'bg-danger-soft text-danger' : 'bg-success-soft text-success'}`}>
                      {p.variance > 0 ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
                      {p.variancePercent > 0 ? '+' : ''}{p.variancePercent.toFixed(1)}%
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {selected && (
        <section className="rounded-[2px] border border-line bg-surface">
          <div className="flex items-center justify-between border-b border-line bg-surface-muted px-3 py-2">
            <h3 className="text-xs font-bold">أوامر التشغيل — {selected.productName}</h3>
            <button type="button" onClick={() => setSelectedProduct(null)} className="text-[11px] text-muted hover:text-ink">إغلاق ✕</button>
          </div>
          <table className="w-full text-right text-xs">
            <thead className="border-b border-line text-[11px] text-ink-secondary">
              <tr>
                <th className="px-3 py-2 font-bold">رقم الأمر</th>
                <th className="px-3 py-2 font-bold">الكمية</th>
                <th className="px-3 py-2 font-bold">الحالة</th>
                <th className="px-3 py-2 font-bold">مواد</th>
                <th className="px-3 py-2 font-bold">عمالة</th>
                <th className="px-3 py-2 font-bold">غير مباشر</th>
                <th className="px-3 py-2 font-bold">الإجمالي</th>
                <th className="px-3 py-2 font-bold">تكلفة الوحدة</th>
                <th className="px-3 py-2 font-bold">المعياري</th>
                <th className="px-3 py-2 font-bold">الانحراف</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {detailOrders.map((o) => (
                <tr key={o.orderId}>
                  <td className="px-3 py-2 font-mono font-bold text-primary">{o.orderNumber}</td>
                  <td className="px-3 py-2">{o.quantity}</td>
                  <td className="px-3 py-2">{STATUS_LABEL[o.status] || o.status}</td>
                  <td className="px-3 py-2">{fmt(o.materialCost)}</td>
                  <td className="px-3 py-2">{fmt(o.laborCost)}</td>
                  <td className="px-3 py-2">{fmt(o.overheadCost || 0)}</td>
                  <td className="px-3 py-2 font-bold">{fmt(o.totalCost)}</td>
                  <td className="px-3 py-2">{fmt(o.costPerUnit)}</td>
                  <td className="px-3 py-2 text-muted">{o.standardCost ? fmt(o.standardCost) : '—'}</td>
                  <td className="px-3 py-2">
                    {o.costVariance == null ? '—' : (
                      <span className={o.costVariance > 0 ? 'font-bold text-danger' : 'font-bold text-success'}>
                        {o.costVariance > 0 ? '+' : ''}{fmt(o.costVariance)}
                        {o.variancePercent != null && ` (${o.variancePercent > 0 ? '+' : ''}${o.variancePercent}%)`}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
};

/**
 * Factories see production cost vs standard; every other activity sees realised
 * product margin from its sales (there is no production line to cost).
 */
export const ProductCostingPage: React.FC = () => {
  const el = useActivityElements('/finance/product-costing');
  if (el['production-costing']?.visible !== false) return <ProductionCostingView />;
  return (
    <TradeProfitabilityView
      title={el['trade-title']?.label ?? 'ربحية الأصناف'}
      description={el['trade-description']?.label ?? 'الربح الفعلي لكل صنف من المبيعات المرحّلة: الإيراد مقابل تكلفة البضاعة المباعة، مع تنبيهات الأصناف المباعة بخسارة أو بهامش ضعيف.'}
      itemLabel={el['item-label']?.label ?? 'الصنف'}
      unitLabel={el['unit-label']?.label ?? 'وحدة'}
    />
  );
};

export default ProductCostingPage;
