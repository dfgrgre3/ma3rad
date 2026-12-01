import React, { useEffect, useMemo, useState } from 'react';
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

const currency = new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 });

export const InventoryDashboardPage: React.FC = () => {
  const toast = useToast();
  const can = usePermission();
  const inventoryLabel = useBusinessTerm('modules.inventory');
  const [loading, setLoading] = useState(true);
  const [stats, setStats] = useState({
    totalValue: 0,
    availableStock: 0,
    reservedStock: 0,
    underInspection: 0,
    lowStockItems: 0,
    expiringSoonItems: 0,
    expiredItems: 0,
    damagedItems: 0,
  });

  const inventoryService = useMemo(() => new InventoryService(), []);
  const expiryService = useMemo(() => new ExpiryService(), []);
  const valuationService = useMemo(() => new InventoryValuationService(), []);

  const loadStats = async () => {
    setLoading(true);
    try {
      // Total inventory value
      const kpi = await valuationService.getKpi();
      const totalValue = kpi.totalValue || 0;
      const lowStockItems = kpi.lowStockCount || 0;

      // Available stock (total - reserved)
      const warehouses = await inventoryService.getAllWarehousesAsync();
      let availableStock = 0;
      let reservedStock = 0;
      for (const warehouse of warehouses) {
        const stock = await inventoryService.getWarehouseStockAsync(warehouse.id);
        for (const item of stock) {
          availableStock += item.quantityM2 - (item.reservedM2 || 0);
          reservedStock += item.reservedM2 || 0;
        }
      }

      // Under inspection and damaged items from special stocks
      const specialStocks = inventoryService.getSpecialStocks({});
      const underInspection = specialStocks.filter(s => s.category === 'QUARANTINE_INSPECTION').length;
      const damagedItems = specialStocks.filter(s => s.category === 'DAMAGED' || s.category === 'BROKEN').length;

      // Expiring soon items
      const expiryStats = expiryService.getDashboardStats();
      const expiringSoonItems = expiryStats.expiringCount || 0;
      const expiredItems = expiryStats.expiredCount || 0;

      setStats({
        totalValue,
        availableStock,
        reservedStock,
        underInspection,
        lowStockItems,
        expiringSoonItems,
        expiredItems,
        damagedItems,
      });
    } catch (e: any) {
      toast.error('خطأ', e?.message || 'حدث خطأ في تحميل الإحصائيات');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadStats();
  }, []);

  return (
    <div className="space-y-6">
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
        <div className="flex justify-center py-16">
          <div className="w-8 h-8 border-2 border-line border-primary rounded-full animate-spin" />
        </div>
      ) : (
        <>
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

          {/* Quick Actions */}
          <Card title="إجراءات سريعة" padding="md">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <Button variant="secondary" size="sm" onClick={() => window.location.href = '/inventory/material-issues'}>
                إذن صرف جديد
              </Button>
              <Button variant="secondary" size="sm" onClick={() => window.location.href = '/inventory/lots'}>
                إدارة التشغيلات
              </Button>
              <Button variant="secondary" size="sm" onClick={() => window.location.href = '/inventory/counts'}>
                جرد جديد
              </Button>
              <Button variant="secondary" size="sm" onClick={() => window.location.href = '/inventory/reorder-planning'}>
                إعادة الطلب
              </Button>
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
                    style={{ width: `${(stats.availableStock / (stats.availableStock + stats.reservedStock)) * 100}%` }}
                  />
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-sm text-muted">محجوز للإنتاج</span>
                  <span className="font-bold text-warning">{stats.reservedStock.toFixed(2)}</span>
                </div>
                <div className="w-full bg-surface-muted rounded-full h-2">
                  <div
                    className="bg-warning h-2 rounded-full"
                    style={{ width: `${(stats.reservedStock / (stats.availableStock + stats.reservedStock)) * 100}%` }}
                  />
                </div>
              </div>
            </Card>

            <Card title="تنبيهات تتطلب إجراء" padding="md">
              <div className="space-y-3">
                {stats.lowStockItems > 0 && (
                  <div className="flex items-center gap-3 p-3 bg-danger-soft rounded-lg">
                    <AlertTriangle className="w-5 h-5 text-danger" />
                    <div>
                      <div className="font-bold text-danger">{stats.lowStockItems} صنف منخفض الرصيد</div>
                      <div className="text-xs text-muted">يحتاج إنشاء طلبات شراء</div>
                    </div>
                  </div>
                )}
                {stats.expiringSoonItems > 0 && (
                  <div className="flex items-center gap-3 p-3 bg-warning-soft rounded-lg">
                    <Clock className="w-5 h-5 text-warning" />
                    <div>
                      <div className="font-bold text-warning">{stats.expiringSoonItems} تشغيلة قاربت على الانتهاء</div>
                      <div className="text-xs text-muted">تحتاج بيع أو استخدام سريع</div>
                    </div>
                  </div>
                )}
                {stats.expiredItems > 0 && (
                  <div className="flex items-center gap-3 p-3 bg-danger-soft rounded-lg">
                    <AlertTriangle className="w-5 h-5 text-danger" />
                    <div>
                      <div className="font-bold text-danger">{stats.expiredItems} تشغيلة منتهية الصلاحية</div>
                      <div className="text-xs text-muted">محظورة للبيع - تحتاج إعدام أو إرجاع</div>
                    </div>
                  </div>
                )}
                {stats.damagedItems > 0 && (
                  <div className="flex items-center gap-3 p-3 bg-danger-soft rounded-lg">
                    <ShieldAlert className="w-5 h-5 text-danger" />
                    <div>
                      <div className="font-bold text-danger">{stats.damagedItems} صنف تالف</div>
                      <div className="text-xs text-muted">تحتاج معالجة أو إعدام</div>
                    </div>
                  </div>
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
        </>
      )}
    </div>
  );
};

export default InventoryDashboardPage;
