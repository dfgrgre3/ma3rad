import React, { useEffect, useMemo, useState } from 'react';
import { BarChart3, Download, Flame, Layers, PackageX, RefreshCw, TrendingDown } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { DataTable } from '../../../components/ui/DataTable';
import { warehouseOpsService } from '../../../services/domains/inventory/WarehouseOpsService';
import { AuthService } from '../../../services/domains/auth/AuthService';
import { PermissionService } from '../../../services/domains/auth/PermissionService';
import { exportToExcel } from '../../../utils/export/export';

type AbcClass = 'A' | 'B' | 'C';
type VelocityClass = 'FAST' | 'SLOW' | 'DEAD';

interface ProductAnalyticsRow {
  id: string;
  name: string;
  sku: string;
  category: string;
  quantity: number;
  unitCost: number;
  totalValue: number;
  cumulativePct: number;
  abcClass: AbcClass;
  movementsCount: number;
  daysSinceLastMove: number | null;
  velocityClass: VelocityClass;
}

const ABC_LABELS: Record<AbcClass, { label: string; badge: string }> = {
  A: { label: 'فئة A (عالية القيمة)', badge: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400' },
  B: { label: 'فئة B (متوسطة)', badge: 'bg-amber-500/15 text-amber-600 dark:text-amber-400' },
  C: { label: 'فئة C (منخفضة)', badge: 'bg-slate-500/15 text-slate-600 dark:text-slate-400' },
};

const VELOCITY_LABELS: Record<VelocityClass, { label: string; badge: string }> = {
  FAST: { label: 'سريع الحركة', badge: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400' },
  SLOW: { label: 'بطيء الحركة', badge: 'bg-amber-500/15 text-amber-600 dark:text-amber-400' },
  DEAD: { label: 'راكد', badge: 'bg-rose-500/15 text-rose-600 dark:text-rose-400' },
};

export const InventoryAnalyticsPage: React.FC = () => {
  const [rows, setRows] = useState<ProductAnalyticsRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [deadDaysThreshold, setDeadDaysThreshold] = useState<number>(90);
  const [abcFilter, setAbcFilter] = useState<'ALL' | AbcClass>('ALL');
  const [velocityFilter, setVelocityFilter] = useState<'ALL' | VelocityClass>('ALL');
  // تكاليف الأرصدة بيانات مالية — تُقنَّع دون صلاحية عرض التكلفة.
  const canSeeCost = useMemo(
    () => PermissionService.can(AuthService.getCurrentUser(), 'finance.cost.view'),
    []
  );

  const loadAnalytics = async () => {
    setLoading(true);
    try {
      const { products, balances, movements } = warehouseOpsService.getInventoryAnalytics();

      const qtyByProduct = new Map<string, number>();
      for (const b of balances || []) {
        const pid = String(b.productId || '');
        if (!pid) continue;
        qtyByProduct.set(pid, (qtyByProduct.get(pid) || 0) + Number(b.quantityM2 ?? 0));
      }

      const now = Date.now();
      const moveStats = new Map<string, { count: number; lastTs: number }>();
      for (const entry of movements || []) {
        const pid = String(entry.productId || '');
        if (!pid) continue;
        const ts = new Date(entry.createdAt || 0).getTime();
        const prev = moveStats.get(pid) || { count: 0, lastTs: 0 };
        moveStats.set(pid, {
          count: prev.count + 1,
          lastTs: Number.isFinite(ts) && ts > prev.lastTs ? ts : prev.lastTs,
        });
      }

      const rawItems = (products || []).map((p: any) => {
        const id = String(p.id);
        const qty = qtyByProduct.get(id) ?? Number(p.stock ?? p.quantity ?? 0);
        const unitCost = canSeeCost ? Number(p.cost_price ?? 0) / 100 : 0;
        const totalValue = Math.max(0, qty * unitCost);
        const stats = moveStats.get(id);
        const daysSinceLastMove = stats?.lastTs ? Math.floor((now - stats.lastTs) / (1000 * 60 * 60 * 24)) : null;

        let velocityClass: VelocityClass = 'SLOW';
        if (qty <= 0) {
          velocityClass = stats && stats.count >= 5 ? 'FAST' : 'SLOW';
        } else if (daysSinceLastMove === null || daysSinceLastMove >= deadDaysThreshold) {
          velocityClass = 'DEAD';
        } else if ((stats?.count || 0) >= 8 && daysSinceLastMove <= 30) {
          velocityClass = 'FAST';
        }

        return {
          id,
          name: String(p.name || 'صنف غير مسمى'),
          sku: String(p.sku || p.code || '-'),
          category: String(p.category_name || p.categoryName || '-'),
          quantity: qty,
          unitCost,
          totalValue,
          movementsCount: stats?.count || 0,
          daysSinceLastMove,
          velocityClass,
        };
      });

      rawItems.sort((a: any, b: any) => b.totalValue - a.totalValue);
      const grandTotal = rawItems.reduce((s: number, r: any) => s + r.totalValue, 0);

      let running = 0;
      const computed: ProductAnalyticsRow[] = rawItems.map((item: any) => {
        running += item.totalValue;
        const cumulativePct = grandTotal > 0 ? (running / grandTotal) * 100 : 100;
        let abcClass: AbcClass = 'C';
        if (cumulativePct <= 80) abcClass = 'A';
        else if (cumulativePct <= 95) abcClass = 'B';
        return { ...item, cumulativePct, abcClass };
      });

      setRows(computed);
    } catch (err) {
      console.error('Failed to load ABC analytics:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAnalytics();
  }, [deadDaysThreshold]);

  const filtered = useMemo(() => {
    return rows.filter((r) => {
      if (abcFilter !== 'ALL' && r.abcClass !== abcFilter) return false;
      if (velocityFilter !== 'ALL' && r.velocityClass !== velocityFilter) return false;
      return true;
    });
  }, [rows, abcFilter, velocityFilter]);

  const summary = useMemo(() => {
    const classA = rows.filter((r) => r.abcClass === 'A').length;
    const fast = rows.filter((r) => r.velocityClass === 'FAST').length;
    const dead = rows.filter((r) => r.velocityClass === 'DEAD');
    const deadValue = dead.reduce((s, r) => s + r.totalValue, 0);
    return { classA, fast, deadCount: dead.length, deadValue };
  }, [rows]);

  const fmt = (n: number) => new Intl.NumberFormat('ar-EG').format(Math.round(n));

  const handleExport = () => {
    exportToExcel({
      title: 'تحليل ABC وحركة المخزون',
      fileName: 'inventory-abc-analytics',
      permission: 'ui.inventory.valuation.export',
      columns: [
        { key: 'sku', label: 'الكود' },
        { key: 'name', label: 'الصنف' },
        { key: 'quantity', label: 'الرصيد' },
        ...(canSeeCost ? [
          { key: 'totalValue', label: 'القيمة الإجمالية' },
          { key: 'abcClass', label: 'تصنيف ABC' },
        ] : []),
        { key: 'velocity', label: 'حالة الحركة' },
        { key: 'movementsCount', label: 'عدد الحركات' },
      ],
      rows: filtered.map((r) => ({
        sku: r.sku,
        name: r.name,
        quantity: r.quantity,
        ...(canSeeCost ? { totalValue: Math.round(r.totalValue), abcClass: r.abcClass } : {}),
        velocity: VELOCITY_LABELS[r.velocityClass].label,
        movementsCount: r.movementsCount,
      })),
    });
  };

  return (
    <div className="space-y-6 p-6">
      <PageHeader
        title="تحليل ABC وحركة المخزون"
        description="تصنيف الأصناف حسب الأهمية النسبية (Pareto 80/15/5) واكتشاف المخزون الراكد وبطيء الحركة."
        icon={<BarChart3 className="h-5 w-5" />}
        actions={
          <div className="flex items-center gap-2">
            <button
              onClick={() => void loadAnalytics()}
              className="inline-flex items-center gap-2 rounded-xl border border-border bg-surface px-3 py-2 text-xs font-bold hover:bg-muted/50"
            >
              <RefreshCw className="h-4 w-4" />
              تحديث
            </button>
            <button
              onClick={handleExport}
              className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2 text-xs font-bold text-primary-foreground hover:opacity-90"
            >
              <Download className="h-4 w-4" />
              تصدير Excel
            </button>
          </div>
        }
      />

      <div className={`grid grid-cols-1 gap-4 ${canSeeCost ? 'sm:grid-cols-2 lg:grid-cols-4' : 'sm:grid-cols-3'}`}>
        {canSeeCost && (
          <div className="rounded-2xl border border-border bg-card p-4">
            <div className="flex items-center justify-between text-xs text-muted">
              <span>أصناف الفئة A (80% من القيمة)</span>
              <Layers className="h-4 w-4 text-emerald-500" />
            </div>
            <div className="mt-2 text-2xl font-black">{fmt(summary.classA)}</div>
          </div>
        )}
        <div className="rounded-2xl border border-border bg-card p-4">
          <div className="flex items-center justify-between text-xs text-muted">
            <span>أصناف سريعة الحركة</span>
            <Flame className="h-4 w-4 text-amber-500" />
          </div>
          <div className="mt-2 text-2xl font-black">{fmt(summary.fast)}</div>
        </div>
        <div className="rounded-2xl border border-border bg-card p-4">
          <div className="flex items-center justify-between text-xs text-muted">
            <span>أصناف راكدة ({deadDaysThreshold}+ يوم)</span>
            <PackageX className="h-4 w-4 text-rose-500" />
          </div>
          <div className="mt-2 text-2xl font-black text-rose-600">{fmt(summary.deadCount)}</div>
        </div>
        {canSeeCost && (
          <div className="rounded-2xl border border-border bg-card p-4">
            <div className="flex items-center justify-between text-xs text-muted">
              <span>قيمة المخزون الراكد</span>
              <TrendingDown className="h-4 w-4 text-rose-500" />
            </div>
            <div className="mt-2 text-2xl font-black text-rose-600">{fmt(summary.deadValue)} ج</div>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-card p-4">
        {canSeeCost && (
          <select
            value={abcFilter}
            onChange={(e) => setAbcFilter(e.target.value as any)}
            className="rounded-xl border border-border bg-surface px-3 py-2 text-xs font-bold"
          >
            <option value="ALL">كل فئات ABC</option>
            <option value="A">فئة A</option>
            <option value="B">فئة B</option>
            <option value="C">فئة C</option>
          </select>
        )}

        <select
          value={velocityFilter}
          onChange={(e) => setVelocityFilter(e.target.value as any)}
          className="rounded-xl border border-border bg-surface px-3 py-2 text-xs font-bold"
        >
          <option value="ALL">كل حالات الحركة</option>
          <option value="FAST">سريع الحركة</option>
          <option value="SLOW">بطيء الحركة</option>
          <option value="DEAD">راكد</option>
        </select>

        <div className="flex items-center gap-2 text-xs font-bold">
          <span className="text-muted">حد الركود (بالأيام):</span>
          <select
            value={deadDaysThreshold}
            onChange={(e) => setDeadDaysThreshold(Number(e.target.value))}
            className="rounded-xl border border-border bg-surface px-3 py-2 text-xs font-bold"
          >
            <option value={30}>30 يوم</option>
            <option value={60}>60 يوم</option>
            <option value={90}>90 يوم</option>
            <option value={180}>180 يوم</option>
          </select>
        </div>
      </div>

      <DataTable<ProductAnalyticsRow>
        rows={filtered}
        ariaLabel="تحليل ABC وحركة المخزون"
        rowKey={(r) => r.id}
        loading={loading}
        columns={[
          { key: 'sku', header: 'الكود', render: (r) => r.sku },
          { key: 'name', header: 'الصنف', render: (r) => r.name },
          { key: 'quantity', header: 'الرصيد', render: (r) => fmt(r.quantity) },
          ...(canSeeCost ? [{ key: 'totalValue', header: 'القيمة', render: (r: ProductAnalyticsRow) => `${fmt(r.totalValue)} ج` }] : []),
          ...(canSeeCost ? [{
            key: 'abcClass',
            header: 'تصنيف ABC',
            render: (r: ProductAnalyticsRow) => (
              <span className={`inline-flex rounded-lg px-2 py-1 text-xs font-bold ${ABC_LABELS[r.abcClass].badge}`}>
                {ABC_LABELS[r.abcClass].label}
              </span>
            ),
          }] : []),
          {
            key: 'velocityClass',
            header: 'حالة الحركة',
            render: (r) => (
              <span className={`inline-flex rounded-lg px-2 py-1 text-xs font-bold ${VELOCITY_LABELS[r.velocityClass].badge}`}>
                {VELOCITY_LABELS[r.velocityClass].label}
              </span>
            ),
          },
          {
            key: 'daysSinceLastMove',
            header: 'آخر حركة',
            render: (r) => (r.daysSinceLastMove === null ? 'لا توجد حركة' : `منذ ${r.daysSinceLastMove} يوم`),
          },
        ]}
      />
    </div>
  );
};

export default InventoryAnalyticsPage;
