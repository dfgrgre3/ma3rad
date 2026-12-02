import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Package, AlertTriangle, Clock, ShieldAlert, TrendingDown, DollarSign } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Card, StatCard } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { useToast } from '../../../components/ui/Toast';
import { usePermission } from '../../../hooks/domains/auth/usePermission';
import { InventoryService } from '../../../services/domains/inventory/InventoryService';
import { ExpiryService } from '../../../services/domains/inventory/ExpiryService';
import { InventoryValuationService } from '../../../services/domains/inventory/InventoryValuationService';
import { useBusinessTerm } from '../../../hooks/domains/config/useBusinessTerm';
import { LoadingState } from '../../../components/ui/StateViews';
import { DatabaseManager } from '../../../database/repositories/databaseManager';

const currency = new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 });

export const InventoryDashboardPage: React.FC = () => {
  const navigate = useNavigate();
  const toast = useToast();
  const can = usePermission();
  const inventoryLabel = useBusinessTerm('modules.inventory');
  const [loading, setLoading] = useState(true);
  const [warehouseBreakdown, setWarehouseBreakdown] = useState<Array<{ id: string; name: string; available: number; reserved: number; itemCount: number }>>([]);
  const [stats, setStats] = useState({
    totalValue: 0,
    availableStock: 0,
    reservedStock: 0,
    underInspection: 0,
    lowStockItems: 0,
    expiringSoonItems: 0,
    expiredItems: 0,
    damagedItems: 0,
    totalSkus: 0,
    zeroStockItems: 0,
    movementsToday: 0,
  });

  const inventoryService = useMemo(() => new InventoryService(), []);
  const expiryService = useMemo(() => new ExpiryService(), []);
  const valuationService = useMemo(() => new InventoryValuationService(), []);

  const loadStats = async () => {
    setLoading(true);
    // كل قسم يُحمَّل بشكل مستقل — فشل صلاحية في قسم لا يُسقط بقية المؤشرات.
    const problems: string[] = [];
    const next = { ...stats };

    try {
      const kpi = await valuationService.getKpi();
      next.totalValue = kpi.totalValue || 0;
      next.lowStockItems = kpi.lowStockCount || 0;
      next.totalSkus = kpi.totalSkus || 0;
      next.zeroStockItems = kpi.zeroStockCount || 0;
    } catch (e: any) {
      problems.push(`التقييم: ${e?.message || 'غير متاح'}`);
    }

    try {
      const rows = DatabaseManager.getInstance().query<{ c: number }>(
        "SELECT COUNT(*) AS c FROM inventory_transactions WHERE date(created_at) = date('now', 'localtime')"
      );
      next.movementsToday = Number(rows[0]?.c || 0);
    } catch {
      // حركات اليوم مؤشر مساعد — غيابه لا يمنع بقية اللوحة.
    }

    try {
      const warehouses = await inventoryService.getAllWarehousesAsync();
      let availableStock = 0;
      let reservedStock = 0;
      const breakdown: Array<{ id: string; name: string; available: number; reserved: number; itemCount: number }> = [];
      for (const warehouse of warehouses) {
        try {
          const stock = await inventoryService.getWarehouseStockAsync(warehouse.id);
          let whAvail = 0;
          let whRes = 0;
          for (const item of stock) {
            const avail = item.quantityM2 - (item.reservedM2 || 0);
            const res = item.reservedM2 || 0;
            availableStock += avail;
            reservedStock += res;
            whAvail += avail;
            whRes += res;
          }
          breakdown.push({
            id: warehouse.id,
            name: warehouse.name,
            available: whAvail,
            reserved: whRes,
            itemCount: stock.length,
          });
        } catch {
          // مستودع واحد بلا صلاحية لا يمنع عرض باقي المستودعات.
        }
      }
      next.availableStock = availableStock;
      next.reservedStock = reservedStock;
      setWarehouseBreakdown(breakdown);
    } catch (e: any) {
      problems.push(`الأرصدة: ${e?.message || 'غير متاح'}`);
    }

    try {
      const specialStocks = inventoryService.getSpecialStocks({});
      next.underInspection = specialStocks.filter(s => s.category === 'QUARANTINE_INSPECTION').length;
      next.damagedItems = specialStocks.filter(s => s.category === 'DAMAGED' || s.category === 'BROKEN').length;
    } catch (e: any) {
      problems.push(`المخزون الخاص: ${e?.message || 'غير متاح'}`);
    }

    try {
      const expiryStats = expiryService.getDashboardStats();
      next.expiringSoonItems = expiryStats.expiringCount || 0;
      next.expiredItems = expiryStats.expiredCount || 0;
    } catch (e: any) {
      problems.push(`الصلاحية: ${e?.message || 'غير متاح'}`);
    }

    setStats(next);
    if (problems.length) {
      toast.error('بعض مؤشرات المخزون غير متاحة', problems.join(' — '));
    }
    setLoading(false);
  };

  useEffect(() => {
    loadStats();
  }, []);

  return (
    <div className="erp-page">
      <PageHeader
        title={`لوحة ${inventoryLabel}`}
        description="نظرة شاملة على حالة المخزون والمؤشرات الرئيسية"
        icon={<Package className="w-6 h-6" />}
        actions={
          <Button variant="secondary" size="sm" onClick={loadStats} leadingIcon={<TrendingDown className="w-4 h-4" />}>
            تحديث
          </Button>
        }
      />

      {loading ? (
        <LoadingState />
      ) : (
        <>
          {/* Summary KPIs */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <StatCard
              label="إجمالي الأصناف"
              value={stats.totalSkus}
              tone="default"
              icon={<Package className="w-5 h-5" />}
            />
            <StatCard
              label="الأصناف النافدة"
              value={stats.zeroStockItems}
              tone={stats.zeroStockItems > 0 ? 'danger' : 'success'}
              icon={<AlertTriangle className="w-5 h-5" />}
            />
            <StatCard
              label="حركات المخزون اليوم"
              value={stats.movementsToday}
              tone="default"
              icon={<Clock className="w-5 h-5" />}
            />
          </div>

          {/* Main Stats */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            <StatCard
              label="إجمالي قيمة المخزون"
              value={currency.format(stats.totalValue)}
              tone="default"
              icon={<DollarSign className="w-5 h-5" />}
            />
            <StatCard
              label="المخزون المتاح"
              value={stats.availableStock.toFixed(2)}
              tone="success"
              icon={<Package className="w-5 h-5" />}
            />
            <StatCard
              label="المحجوز للإنتاج"
              value={stats.reservedStock.toFixed(2)}
              tone="warning"
              icon={<Clock className="w-5 h-5" />}
            />
            <StatCard
              label="تحت الفحص"
              value={stats.underInspection}
              tone="warning"
              icon={<ShieldAlert className="w-5 h-5" />}
            />
          </div>

          {/* Alerts & Warnings */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            <StatCard
              label="أصناف منخفضة الرصيد"
              value={stats.lowStockItems}
              tone={stats.lowStockItems > 0 ? 'danger' : 'success'}
              icon={<AlertTriangle className="w-5 h-5" />}
              hint={stats.lowStockItems > 0 ? 'تحتاج إعادة طلب' : 'جميع الأصناف متوفرة'}
            />
            <StatCard
              label="خامات قاربت على الانتهاء"
              value={stats.expiringSoonItems}
              tone={stats.expiringSoonItems > 0 ? 'warning' : 'success'}
              icon={<Clock className="w-5 h-5" />}
              hint={stats.expiringSoonItems > 0 ? 'تحتاج متابعة' : 'لا توجد تشغيلات قريبة من الانتهاء'}
            />
            <StatCard
              label="خامات منتهية الصلاحية"
              value={stats.expiredItems}
              tone={stats.expiredItems > 0 ? 'danger' : 'success'}
              icon={<AlertTriangle className="w-5 h-5" />}
              hint={stats.expiredItems > 0 ? 'محظورة للبيع' : 'لا توجد تشغيلات منتهية'}
            />
            <StatCard
              label="بضاعة تالفة"
              value={stats.damagedItems}
              tone={stats.damagedItems > 0 ? 'danger' : 'success'}
              icon={<ShieldAlert className="w-5 h-5" />}
              hint={stats.damagedItems > 0 ? 'تحتاج معالجة' : 'لا توجد بضاعة تالفة'}
            />
          </div>

          {/* Quick Actions — تُعرض فقط الإجراءات التي يملك المستخدم صلاحية وجهتها */}
          <Card title="إجراءات سريعة" padding="md">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              {([
                { label: 'تحويل مخزني', path: '/inventory/transfers', perms: ['inventory.transfer', 'inventory.view'] },
                { label: 'استلام بضاعة', path: '/inventory/receiving', perms: ['inventory.receiving', 'inventory.view'] },
                { label: 'إذن صرف جديد', path: '/inventory/material-issues', perms: ['inventory.issue', 'inventory.view'] },
                { label: 'جرد جديد', path: '/inventory/counts', perms: ['inventory.count', 'inventory.view'] },
                { label: 'تسوية مخزون', path: '/inventory/adjustments', perms: ['inventory.adjust', 'inventory.view'] },
                { label: 'التشغيلات والصلاحية', path: '/inventory/lots', perms: ['inventory.view'] },
                { label: 'إعادة الطلب', path: '/inventory/reorder-planning', perms: ['inventory.reorder.view', 'inventory.view'] },
                { label: 'إدارة المخازن', path: '/warehouses', perms: ['warehouses.manage', 'inventory.view'] },
              ] as const)
                .filter((action) => action.perms.some((perm) => can(perm)))
                .map((action) => (
                  <Button key={action.path} variant="secondary" size="sm" onClick={() => navigate(action.path)}>
                    {action.label}
                  </Button>
                ))}
            </div>
          </Card>

          {/* Detailed Breakdown */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card title="توزيع المخزون" padding="md">
              <div className="space-y-3">
                <div className="flex justify-between items-center">
                  <span className="text-sm text-muted">المتاح للصرف</span>
                  <span className="font-bold text-success">{stats.availableStock.toFixed(2)}</span>
                </div>
                <div className="w-full bg-surface-muted rounded-full h-2">
                  <div
                    className="bg-success h-2 rounded-full"
                    style={{ width: `${(stats.availableStock + stats.reservedStock) > 0 ? (stats.availableStock / (stats.availableStock + stats.reservedStock)) * 100 : 0}%` }}
                  />
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-sm text-muted">محجوز للإنتاج</span>
                  <span className="font-bold text-warning">{stats.reservedStock.toFixed(2)}</span>
                </div>
                <div className="w-full bg-surface-muted rounded-full h-2">
                  <div
                    className="bg-warning h-2 rounded-full"
                    style={{ width: `${(stats.availableStock + stats.reservedStock) > 0 ? (stats.reservedStock / (stats.availableStock + stats.reservedStock)) * 100 : 0}%` }}
                  />
                </div>
              </div>
            </Card>

            <Card title="تنبيهات تتطلب إجراء" padding="md">
              <div className="space-y-3">
                {stats.lowStockItems > 0 && (
                  <button
                    type="button"
                    onClick={() => navigate('/inventory/reorder-planning')}
                    className="w-full text-right flex items-center justify-between gap-3 p-3 bg-danger-soft rounded-lg hover:opacity-90 transition-opacity cursor-pointer"
                  >
                    <div className="flex items-center gap-3">
                      <AlertTriangle className="w-5 h-5 text-danger shrink-0" />
                      <div>
                        <div className="font-bold text-danger">{stats.lowStockItems} صنف منخفض الرصيد</div>
                        <div className="text-xs text-muted">يحتاج إنشاء طلبات شراء</div>
                      </div>
                    </div>
                    <span className="text-xs font-semibold text-danger">عرض ←</span>
                  </button>
                )}
                {stats.expiringSoonItems > 0 && (
                  <button
                    type="button"
                    onClick={() => navigate('/inventory/lots')}
                    className="w-full text-right flex items-center justify-between gap-3 p-3 bg-warning-soft rounded-lg hover:opacity-90 transition-opacity cursor-pointer"
                  >
                    <div className="flex items-center gap-3">
                      <Clock className="w-5 h-5 text-warning shrink-0" />
                      <div>
                        <div className="font-bold text-warning">{stats.expiringSoonItems} تشغيلة قاربت على الانتهاء</div>
                        <div className="text-xs text-muted">تحتاج بيع أو استخدام سريع</div>
                      </div>
                    </div>
                    <span className="text-xs font-semibold text-warning">عرض ←</span>
                  </button>
                )}
                {stats.expiredItems > 0 && (
                  <button
                    type="button"
                    onClick={() => navigate('/inventory/lots')}
                    className="w-full text-right flex items-center justify-between gap-3 p-3 bg-danger-soft rounded-lg hover:opacity-90 transition-opacity cursor-pointer"
                  >
                    <div className="flex items-center gap-3">
                      <AlertTriangle className="w-5 h-5 text-danger shrink-0" />
                      <div>
                        <div className="font-bold text-danger">{stats.expiredItems} تشغيلة منتهية الصلاحية</div>
                        <div className="text-xs text-muted">محظورة للبيع - تحتاج إعدام أو إرجاع</div>
                      </div>
                    </div>
                    <span className="text-xs font-semibold text-danger">عرض ←</span>
                  </button>
                )}
                {stats.damagedItems > 0 && (
                  <button
                    type="button"
                    onClick={() => navigate('/inventory/damage-quarantine')}
                    className="w-full text-right flex items-center justify-between gap-3 p-3 bg-danger-soft rounded-lg hover:opacity-90 transition-opacity cursor-pointer"
                  >
                    <div className="flex items-center gap-3">
                      <ShieldAlert className="w-5 h-5 text-danger shrink-0" />
                      <div>
                        <div className="font-bold text-danger">{stats.damagedItems} صنف تالف</div>
                        <div className="text-xs text-muted">تحتاج معالجة أو إعدام</div>
                      </div>
                    </div>
                    <span className="text-xs font-semibold text-danger">عرض ←</span>
                  </button>
                )}
                {stats.lowStockItems === 0 && stats.expiringSoonItems === 0 && stats.expiredItems === 0 && stats.damagedItems === 0 && (
                  <div className="flex items-center gap-3 p-3 bg-success-soft rounded-lg">
                    <Package className="w-5 h-5 text-success" />
                    <div>
                      <div className="font-bold text-success">لا توجد تنبيهات</div>
                      <div className="text-xs text-muted">جميع مؤشرات المخزون في حالة جيدة</div>
                    </div>
                  </div>
                )}
              </div>
            </Card>
          </div>

          {warehouseBreakdown.length > 0 && (
            <Card title="توزيع الأرصدة حسب المستودع" padding="md">
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {warehouseBreakdown.map((wh) => {
                  const total = wh.available + wh.reserved;
                  const availPct = total > 0 ? Math.round((wh.available / total) * 100) : 0;
                  return (
                    <div key={wh.id} className="p-3 rounded-xl border border-line bg-surface-muted/40 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-sm">{wh.name}</span>
                        <span className="text-xs text-muted">{wh.itemCount} صنف</span>
                      </div>
                      <div className="flex justify-between text-xs">
                        <span className="text-success font-semibold">متاح: {wh.available.toFixed(2)}</span>
                        <span className="text-warning font-semibold">محجوز: {wh.reserved.toFixed(2)}</span>
                      </div>
                      <div className="w-full bg-surface-muted rounded-full h-1.5">
                        <div className="bg-success h-1.5 rounded-full" style={{ width: `${availPct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </Card>
          )}
        </>
      )}
    </div>
  );
};

export default InventoryDashboardPage;
