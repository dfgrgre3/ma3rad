import React, { useCallback, useEffect, useRef, useState } from 'react';
import { DataTable } from '../../../components/ui/DataTable';
import { PageHeader } from '../../../components/ui/PageHeader';
import { useDashboardRefresh } from '../../../contexts/DashboardRefreshContext';
import { useDashboardEmbed } from '../../../contexts/DashboardEmbedContext';
import {
  ShoppingBag, TrendingDown, Package, CalendarDays,
  Loader2, AlertCircle, RefreshCw, BarChart3, Handshake,
  Scale, Star, PackageCheck, DollarSign,
} from 'lucide-react';
import { AuthService } from '../../../services/domains/auth/AuthService';
import { PermissionService } from '../../../services/domains/auth/PermissionService';
import { loadInventoryKpi, loadPurchaseKpi, type PurchaseKpi } from '../../../services/domains/reports/InventoryReportService';
import type { InventoryKpi } from '../../../services/domains/inventory/InventoryValuationService';
import { localDateString } from '../../../utils/shared/date';
import { useNavigate } from 'react-router-dom';
import { getProductUnitLabel } from '../../../utils/products/productUnits';
import { StatCard as UiStatCard } from '../../../components/ui/Card';
import { useActivityElements } from '../../../hooks/domains/config/useActivityUi';


const statTone = (cls: string): 'default' | 'success' | 'danger' | 'warning' =>
  /rose|red|danger/.test(cls) ? 'danger' : /amber|orange/.test(cls) ? 'warning' : /emerald|green|success/.test(cls) ? 'success' : 'default';

function StatCard({ label, value, sub, icon: Icon, color, bg }: {
  label: string; value: string; sub?: string;
  icon: React.ElementType; color: string; bg: string;
}) {
  return (
    <UiStatCard
      label={label}
      value={value}
      hint={sub}
      icon={Icon ? <Icon className="h-5 w-5" /> : undefined}
      tone={statTone(color || bg || '')}
    />
  );
}
const fmt = (n: number) => new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 0 }).format(n || 0);
const fmtM = (n: number) => n >= 1_000_000 ? (n / 1_000_000).toFixed(2) + 'م' : n >= 1000 ? (n / 1000).toFixed(1) + 'ك' : fmt(n);
const today = () => localDateString();
const monthStart = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`; };

type Tab = 'purchases' | 'suppliers' | 'inventory' | 'returns';

function HBar({ rows, color }: { rows: { label: string; value: number; sub?: string }[]; color: string }) {
  const max = Math.max(...rows.map(r => r.value), 1);
  const barColors: Record<string, string> = {
    orange: 'bg-warning', sky: 'bg-primary', violet: 'bg-primary',
    emerald: 'bg-success', amber: 'bg-warning',
  };
  const bc = barColors[color] || 'bg-primary';
  return (
    <div className="space-y-2.5">
      {rows.map((r, i) => {
        const pct = Math.round((r.value / max) * 100);
        return (
          <div key={i} className="flex items-center gap-3">
            <span className="text-xs text-ink-secondary w-28 shrink-0 font-medium truncate text-left">{r.label}</span>
            <div className="flex-1 bg-surface-sunken rounded-full h-5 overflow-hidden">
              <div className={`h-full rounded-full ${bc} transition-all duration-700 flex items-center justify-end pr-2`}
                style={{ width: `${Math.max(pct, 3)}%` }}>
                {pct > 12 && <span className="text-white text-xs font-black">{fmtM(r.value)}</span>}
              </div>
            </div>
            <div className="text-left w-20 shrink-0">
              <p className="text-xs font-black text-ink">{fmtM(r.value)} ج</p>
              {r.sub && <p className="text-xs text-muted">{r.sub}</p>}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export const PurchaseInventoryReportPage: React.FC = () => {
  const refreshToken = useDashboardRefresh()?.refreshToken;
  const embedded = useDashboardEmbed();
  const initialRef = useRef(true);
  const navigate = useNavigate();
  const ui = useActivityElements('/reports/purchase-inventory');
  const t = (id: string, fallback: string) => ui[id]?.label ?? fallback;
  const shown = (id: string) => ui[id]?.visible !== false;
  const user = AuthService.getCurrentUser();
  // الصفحة تعرض تبويبين مستقلين: مشتريات/موردون/مرتجعات تتطلب صلاحية مشتريات،
  // وقيمة المخزون تتطلب صلاحية تقييم المخزون. الدخول مشروط بوجود تبويب واحد
  // على الأقل — خدمات البيانات تفرض صلاحياتها داخليًا أيضًا.
  const canViewPurchases = PermissionService.canAny(user, [
    'ui.reports.purchases.view',
    'ui.purchases.invoices.view',
  ]);
  const canViewInventory = PermissionService.can(user, 'ui.reports.inventory.view')
    || PermissionService.can(user, 'ui.inventory.valuation.view');
  const canViewAnyTab = canViewPurchases || canViewInventory;

  const [tab, setTab] = useState<Tab>(
    canViewPurchases ? 'purchases' : canViewInventory ? 'inventory' : 'purchases'
  );
  const [from, setFrom] = useState(monthStart());
  const [to, setTo] = useState(today());
  const [purchaseKpi, setPurchaseKpi] = useState<PurchaseKpi | null>(null);
  const [inventoryKpi, setInventoryKpi] = useState<InventoryKpi | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadSeq = useRef(0);
  const load = useCallback(() => {
    if (tab === 'inventory' ? !canViewInventory : !canViewPurchases) {
      setLoading(false);
      return;
    }
    const seq = ++loadSeq.current;
    setLoading(true);
    void (async () => {
      try {
        if (tab !== 'inventory') setPurchaseKpi(await loadPurchaseKpi(from, to));
        if (tab === 'inventory') setInventoryKpi(await loadInventoryKpi());
        if (seq === loadSeq.current) setError(null);
      } catch (e: any) {
        if (seq === loadSeq.current) setError(e?.message || 'تعذر تحميل التقرير.');
      } finally {
        if (seq === loadSeq.current) setLoading(false);
      }
    })();
  }, [canViewInventory, canViewPurchases, from, tab, to]);

  useEffect(() => {
    if (canViewAnyTab && (tab === 'inventory' ? canViewInventory : canViewPurchases)) load();
  }, [canViewAnyTab, canViewInventory, canViewPurchases, load, tab]);

  useEffect(() => {
    if (refreshToken === undefined) return;
    if (initialRef.current) { initialRef.current = false; return; }
    if (canViewAnyTab && (tab === 'inventory' ? canViewInventory : canViewPurchases)) load();
  }, [refreshToken, canViewAnyTab, canViewInventory, canViewPurchases, load, tab]);

  const TABS: { id: Tab; label: string; icon: React.ElementType; visible: boolean }[] = [
    { id: 'purchases', label: t('tab-purchases', 'المشتريات'), icon: ShoppingBag, visible: canViewPurchases },
    { id: 'suppliers', label: t('tab-suppliers', 'الموردون'), icon: Handshake, visible: canViewPurchases },
    { id: 'inventory', label: t('tab-inventory', 'قيمة المخزون'), icon: Package, visible: canViewInventory },
    { id: 'returns', label: t('tab-returns', 'المرتجعات'), icon: TrendingDown, visible: canViewPurchases && shown('tab-returns') },
  ];

  return (
    <div className="h-full flex flex-col bg-surface-muted text-ink overflow-hidden">
      {/* Header */}
      {embedded ? (
        <div className="flex flex-wrap items-center justify-end gap-2 px-4 pt-3 flex-shrink-0">
          <button onClick={() => navigate('/purchases')} className="text-xs font-bold text-white bg-warning hover:bg-warning transition px-3 py-1.5 rounded-lg flex items-center gap-1.5">
            <ShoppingBag className="w-3.5 h-3.5" /> {t('open-purchases', 'المشتريات')}
          </button>
          <button onClick={load} className="p-1.5 hover:bg-surface-sunken rounded-lg transition">
            <RefreshCw className={`w-4 h-4 text-muted ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      ) : (
      <div className="bg-surface border-b border-line px-6 pt-4 flex-shrink-0">
        <PageHeader
          icon={<ShoppingBag className="w-5 h-5" />}
          title={t('title', 'تقارير المشتريات والمخزون')}
          description={t('description', 'تحليل المشتريات والموردين وقيمة المخزون')}
          actions={<>
            <button onClick={() => navigate('/purchases')} className="text-xs font-bold text-white bg-warning hover:bg-warning transition px-3 py-2 rounded-lg flex items-center gap-1.5">
              <ShoppingBag className="w-3.5 h-3.5" /> {t('open-purchases', 'المشتريات')}
            </button>
            <button onClick={load} className="p-2 hover:bg-surface-sunken rounded-lg transition">
              <RefreshCw className={`w-4 h-4 text-muted ${loading ? 'animate-spin' : ''}`} />
            </button>
          </>}
        />
      </div>
      )}

      {/* Date filters - hidden for inventory tab */}
      {tab !== 'inventory' && (
        <div className="bg-surface border-b border-line px-6 py-3 flex flex-wrap items-center gap-3 flex-shrink-0">
          {[
            { label: 'هذا الشهر', from: monthStart(), to: today() },
            { label: 'هذه السنة', from: `${new Date().getFullYear()}-01-01`, to: today() },
          ].map(p => (
            <button key={p.label}
              onClick={() => { setFrom(p.from); setTo(p.to); }}
              className={`text-xs font-bold px-3 py-1.5 rounded-lg border transition ${from === p.from && to === p.to ? 'bg-warning text-white border-warning' : 'bg-surface text-ink-secondary border-line hover:border-warning'}`}
            >
              {p.label}
            </button>
          ))}
          <div className="flex items-center gap-2">
            <CalendarDays className="w-4 h-4 text-muted" />
            <input type="date" value={from} onChange={e => setFrom(e.target.value)}
              className="text-xs border border-line rounded-lg px-2 py-1.5 bg-surface font-medium focus:outline-none focus:border-warning" />
            <span className="text-xs text-muted">إلى</span>
            <input type="date" value={to} onChange={e => setTo(e.target.value)}
              className="text-xs border border-line rounded-lg px-2 py-1.5 bg-surface font-medium focus:outline-none focus:border-warning" />
          </div>
        </div>
      )}

      {/* Tabs */}
      <div className="bg-surface border-b border-line px-6 py-2 flex gap-1 flex-shrink-0">
        {TABS.filter((item) => item.visible).map(t => {
          const Icon = t.icon;
          const isActive = tab === t.id;
          return (
            <button key={t.id} onClick={() => setTab(t.id)}
              className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold transition whitespace-nowrap ${isActive ? 'bg-warning-soft text-warning border border-warning-border' : 'text-muted hover:bg-surface-muted border border-transparent'}`}>
              <Icon className="w-3.5 h-3.5" /> {t.label}
            </button>
          );
        })}
      </div>

      {error && (
        <div className="mx-6 mt-3 px-4 py-3 bg-danger-soft border border-danger-border rounded-xl text-danger text-xs font-semibold flex items-center gap-2">
          <AlertCircle className="w-4 h-4" /> {error}
        </div>
      )}

      <div className="flex-1 overflow-y-auto p-6">
        {!canViewAnyTab || !TABS.some((item) => item.visible) ? (
          <div role="alert" className="py-16 text-center text-sm font-semibold text-ink-secondary">
            لا توجد لديك صلاحية لعرض أقسام هذا التقرير.
          </div>
        ) : loading ? (
          <div className="flex items-center justify-center py-16">
            <Loader2 className="w-8 h-8 animate-spin text-warning" />
          </div>
        ) : tab === 'inventory' && inventoryKpi ? (
          <div className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <StatCard label={t('inv-total', 'إجمالي قيمة المخزون')} value={fmtM(inventoryKpi.totalValue) + ' ج'} sub={t('inv-total-sub', 'بالتكلفة المتوسطة')} icon={Scale} color="text-primary" bg="bg-accent-soft" />
              <StatCard label={t('inv-skus', 'إجمالي الأصناف')} value={fmt(inventoryKpi.totalSkus)} sub={t('inv-skus-sub', 'صنف مخزون')} icon={Package} color="text-primary" bg="bg-accent-soft" />
              <StatCard label={t('inv-low', 'أصناف منخفضة')} value={fmt(inventoryKpi.lowStockCount)} sub={t('inv-low-sub', 'تحتاج إعادة طلب')} icon={AlertCircle} color="text-warning" bg="bg-warning-soft" />
              <StatCard label={t('inv-zero', 'أصناف نفدت')} value={fmt(inventoryKpi.zeroStockCount)} sub={t('inv-zero-sub', 'صفر مخزون')} icon={TrendingDown} color="text-danger" bg="bg-danger-soft" />
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="bg-surface rounded-2xl border border-line p-5">
                <h3 className="text-sm font-black text-ink mb-4 flex items-center gap-2"><Star className="w-4 h-4 text-primary" /> {t('inv-top', 'أعلى أصناف بالقيمة')}</h3>
                <HBar rows={inventoryKpi.topValueItems.map(r => ({ label: r.name, value: r.value, sub: `${fmt(r.qty)} ${getProductUnitLabel(r)}` }))} color="violet" />
              </div>
              <div className="bg-surface rounded-2xl border border-line p-5">
                <h3 className="text-sm font-black text-ink mb-4 flex items-center gap-2"><BarChart3 className="w-4 h-4 text-primary" /> {t('inv-by-category', 'قيمة المخزون حسب الفئة')}</h3>
                <HBar rows={inventoryKpi.categoryBreakdown.map(r => ({ label: r.category, value: r.value, sub: `${r.items} ${t('unit-item', 'صنف')}` }))} color="sky" />
              </div>
            </div>
          </div>
        ) : purchaseKpi ? (
          <div className="space-y-5">
            {(tab === 'purchases' || tab === 'returns') && (
              <>
                <p className="rounded-xl border border-accent-border bg-accent-soft px-4 py-3 text-xs font-semibold text-primary">
                  صافي المشتريات محسوب من إجمالي الفواتير مطروحًا منه المرتجعات حسب تاريخ حركة المرتجع. هذه قيمة مالية ولا تعني كمية البضاعة المستلمة فعليًا أو المرحلة إلى المخزن.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <StatCard label={t('pur-net', 'صافي المشتريات بعد المرتجعات')} value={fmtM(purchaseKpi.totalPurchases) + ' ج'} sub={`فواتير: ${fmtM(purchaseKpi.grossPurchases)} ج · ${fmt(purchaseKpi.totalInvoices)} ${t('unit-invoice', 'فاتورة')}`} icon={ShoppingBag} color="text-warning" bg="bg-warning-soft" />
                  <StatCard label={t('pur-paid', 'المدفوع بعد المبالغ المستردة')} value={fmtM(purchaseKpi.totalPaid) + ' ج'} sub="دفعات الموردين مطروحًا منها المبالغ المستردة" icon={PackageCheck} color="text-success" bg="bg-success-soft" />
                  <StatCard label={t('pur-due', 'المستحق للموردين')} value={fmtM(purchaseKpi.totalDue) + ' ج'} sub="بعد أرصدة المرتجعات" icon={DollarSign} color="text-danger" bg="bg-danger-soft" />
                  <StatCard label={t('pur-returns', 'مرتجعات الشراء')} value={fmtM(purchaseKpi.returnsTotal) + ' ج'} sub={`${fmt(purchaseKpi.returnsCount)} مرتجع`} icon={TrendingDown} color="text-warning" bg="bg-warning-soft" />
                </div>
              </>
            )}
            {tab === 'purchases' && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="bg-surface rounded-2xl border border-line p-5">
                  <h3 className="text-sm font-black text-ink mb-4 flex items-center gap-2"><Handshake className="w-4 h-4 text-warning" /> {t('top-suppliers', 'أكبر الموردين مشترياتاً')}</h3>
                  <HBar rows={purchaseKpi.topSuppliers.map(r => ({ label: r.name, value: r.total, sub: `${r.count} ${t('unit-invoice', 'فاتورة')}` }))} color="orange" />
                </div>
                <div className="bg-surface rounded-2xl border border-line p-5">
                  <h3 className="text-sm font-black text-ink mb-4 flex items-center gap-2"><Package className="w-4 h-4 text-warning" /> {t('pur-by-category', 'المشتريات حسب الفئة')}</h3>
                  <HBar rows={purchaseKpi.topCategories.map(r => ({ label: r.category, value: r.total, sub: `${fmtM(r.qty)} ${getProductUnitLabel(r)}` }))} color="amber" />
                </div>
              </div>
            )}
            {tab === 'suppliers' && (
              <div className="bg-surface rounded-2xl border border-line p-5">
                <h3 className="text-sm font-black text-ink mb-4 flex items-center gap-2"><Handshake className="w-4 h-4 text-warning" /> {t('suppliers-rank', 'تصنيف الموردين حسب حجم التعامل')}</h3>
                <div className="overflow-x-auto">
                  <DataTable
                    ariaLabel="أعلى الموردين بالمشتريات"
                    rows={purchaseKpi.topSuppliers.map((s: any, i: number) => ({ ...s, __i: i }))}
                    rowKey={(s: any) => String(s.__i)}
                    dense
                    tableClassName="text-xs"
                    rowClassName={() => 'transition hover:bg-surface-muted'}
                    columns={[
                      { key: 'rank', header: '#', render: (s: any) => <span className="font-bold text-muted">{s.__i + 1}</span> },
                      { key: 'name', header: t('col-supplier', 'المورد'), render: (s: any) => <span className="font-bold text-ink">{s.name}</span> },
                      { key: 'total', header: 'إجمالي المشتريات', render: (s: any) => <span className="font-black text-warning">{fmtM(s.total)} ج</span> },
                      { key: 'count', header: t('col-count', 'عدد الفواتير'), render: (s: any) => <span className="text-muted">{s.count}</span> },
                    ]}
                  />
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="flex items-center justify-center py-16">
            <p className="text-muted text-sm">{t('empty', 'لا توجد بيانات في هذه الفترة')}</p>
          </div>
        )}
      </div>
    </div>
  );
};
