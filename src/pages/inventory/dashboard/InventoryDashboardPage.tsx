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
import { useProductsActivityCopy } from '../../../hooks/pages/products/useProductsActivityCopy';
import { prodTpl } from '../../../config/productsActivityCopy';

const currency = new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 });

export const InventoryDashboardPage: React.FC = () => {
  const pc = useProductsActivityCopy();
  const tpl = (t: string, vars: Record<string, string | number>) => prodTpl(t, vars);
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
      problems.push(`${pc.invDashSecValuation}: ${e?.message || pc.invDashUnavailable}`);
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
      problems.push(`${pc.invDashSecBalances}: ${e?.message || pc.invDashUnavailable}`);
    }

    try {
      const specialStocks = inventoryService.getSpecialStocks({});
      next.underInspection = specialStocks.filter(s => s.category === 'QUARANTINE_INSPECTION').length;
      next.damagedItems = specialStocks.filter(s => s.category === 'DAMAGED' || s.category === 'BROKEN').length;
    } catch (e: any) {
      problems.push(`${pc.invDashSecSpecial}: ${e?.message || pc.invDashUnavailable}`);
    }

    try {
      const expiryStats = expiryService.getDashboardStats();
      next.expiringSoonItems = expiryStats.expiringCount || 0;
      next.expiredItems = expiryStats.expiredCount || 0;
    } catch (e: any) {
      problems.push(`${pc.invDashSecExpiry}: ${e?.message || pc.invDashUnavailable}`);
    }

    setStats(next);
    if (problems.length) {
      toast.error(pc.invDashProblemTitle, problems.join(' — '));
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
        description={pc.invDashDesc}
        icon={<Package className="w-6 h-6" />}
        actions={
          <Button variant="secondary" size="sm" onClick={loadStats} leadingIcon={<TrendingDown className="w-4 h-4" />}>
            {pc.invDashRefresh}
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
              label={pc.invDashStatSkus}
              value={stats.totalSkus}
              tone="default"
              icon={<Package className="w-5 h-5" />}
            />
            <StatCard
              label={pc.invDashStatZeroStock}
              value={stats.zeroStockItems}
              tone={stats.zeroStockItems > 0 ? 'danger' : 'success'}
              icon={<AlertTriangle className="w-5 h-5" />}
            />
            <StatCard
              label={pc.invDashStatMovements}
              value={stats.movementsToday}
              tone="default"
              icon={<Clock className="w-5 h-5" />}
            />
          </div>

          {/* Main Stats */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            <StatCard
              label={pc.invDashStatValue}
              value={currency.format(stats.totalValue)}
              tone="default"
              icon={<DollarSign className="w-5 h-5" />}
            />
            <StatCard
              label={pc.invDashStatAvailable}
              value={stats.availableStock.toFixed(2)}
              tone="success"
              icon={<Package className="w-5 h-5" />}
            />
            <StatCard
              label={pc.invDashStatReserved}
              value={stats.reservedStock.toFixed(2)}
              tone="warning"
              icon={<Clock className="w-5 h-5" />}
            />
            <StatCard
              label={pc.invDashStatInspection}
              value={stats.underInspection}
              tone="warning"
              icon={<ShieldAlert className="w-5 h-5" />}
            />
          </div>

          {/* Alerts & Warnings */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            <StatCard
              label={pc.invDashStatLowStock}
              value={stats.lowStockItems}
              tone={stats.lowStockItems > 0 ? 'danger' : 'success'}
              icon={<AlertTriangle className="w-5 h-5" />}
              hint={stats.lowStockItems > 0 ? pc.invDashLowNeed : pc.invDashAllAvailable}
            />
            <StatCard
              label={pc.invDashStatExpiring}
              value={stats.expiringSoonItems}
              tone={stats.expiringSoonItems > 0 ? 'warning' : 'success'}
              icon={<Clock className="w-5 h-5" />}
              hint={stats.expiringSoonItems > 0 ? pc.invDashExpiringNeed : pc.invDashNoExpiring}
            />
            <StatCard
              label={pc.invDashStatExpired}
              value={stats.expiredItems}
              tone={stats.expiredItems > 0 ? 'danger' : 'success'}
              icon={<AlertTriangle className="w-5 h-5" />}
              hint={stats.expiredItems > 0 ? pc.invDashExpiredHintWarn : pc.invDashNoExpired}
            />
            <StatCard
              label={pc.invDashStatDamaged}
              value={stats.damagedItems}
              tone={stats.damagedItems > 0 ? 'danger' : 'success'}
              icon={<ShieldAlert className="w-5 h-5" />}
              hint={stats.damagedItems > 0 ? pc.invDashDamagedHint : pc.invDashNoDamaged}
            />
          </div>

          {/* Quick Actions — تُعرض فقط الإجراءات التي يملك المستخدم صلاحية وجهتها */}
          <Card title={pc.invDashQuickActions} padding="md">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              {([
                { label: pc.invDashActTransfer, path: '/inventory/transfers', perms: ['inventory.transfer', 'inventory.view'] },
                { label: pc.invDashActReceiving, path: '/inventory/receiving', perms: ['inventory.receiving', 'inventory.view'] },
                { label: pc.invDashActIssue, path: '/inventory/material-issues', perms: ['inventory.issue', 'inventory.view'] },
                { label: pc.invDashActCount, path: '/inventory/counts', perms: ['inventory.count', 'inventory.view'] },
                { label: pc.invDashActAdjust, path: '/inventory/adjustments', perms: ['inventory.adjust', 'inventory.view'] },
                { label: pc.invDashActLots, path: '/inventory/lots', perms: ['inventory.view'] },
                { label: pc.invDashActReorder, path: '/inventory/reorder-planning', perms: ['inventory.reorder.view', 'inventory.view'] },
                { label: pc.invDashActWarehouses, path: '/warehouses', perms: ['warehouses.manage', 'inventory.view'] },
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
            <Card title={pc.invDashDistTitle} padding="md">
              <div className="space-y-3">
                <div className="flex justify-between items-center">
                  <span className="text-sm text-muted">{pc.invDashAvailForIssue}</span>
                  <span className="font-bold text-success">{stats.availableStock.toFixed(2)}</span>
                </div>
                <div className="w-full bg-surface-muted rounded-full h-2">
                  <div
                    className="bg-success h-2 rounded-full"
                    style={{ width: `${(stats.availableStock + stats.reservedStock) > 0 ? (stats.availableStock / (stats.availableStock + stats.reservedStock)) * 100 : 0}%` }}
                  />
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-sm text-muted">{pc.invDashReservedForProd}</span>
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

            <Card title={pc.invDashAlertsTitle} padding="md">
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
                        <div className="font-bold text-danger">{tpl(pc.invDashLowAlertTemplate, { count: stats.lowStockItems })}</div>
                        <div className="text-xs text-muted">{pc.invDashLowAlertDesc}</div>
                      </div>
                    </div>
                    <span className="text-xs font-semibold text-danger">{pc.invDashViewLink}</span>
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
                        <div className="font-bold text-warning">{tpl(pc.invDashExpiringAlertTemplate, { count: stats.expiringSoonItems })}</div>
                        <div className="text-xs text-muted">{pc.invDashExpiringAlertDesc}</div>
                      </div>
                    </div>
                    <span className="text-xs font-semibold text-warning">{pc.invDashViewLink}</span>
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
                        <div className="font-bold text-danger">{tpl(pc.invDashExpiredAlertTemplate, { count: stats.expiredItems })}</div>
                        <div className="text-xs text-muted">{pc.invDashExpiredAlertDesc}</div>
                      </div>
                    </div>
                    <span className="text-xs font-semibold text-danger">{pc.invDashViewLink}</span>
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
                        <div className="font-bold text-danger">{tpl(pc.invDashDamagedAlertTemplate, { count: stats.damagedItems })}</div>
                        <div className="text-xs text-muted">{pc.invDashDamagedAlertDesc}</div>
                      </div>
                    </div>
                    <span className="text-xs font-semibold text-danger">{pc.invDashViewLink}</span>
                  </button>
                )}
                {stats.lowStockItems === 0 && stats.expiringSoonItems === 0 && stats.expiredItems === 0 && stats.damagedItems === 0 && (
                  <div className="flex items-center gap-3 p-3 bg-success-soft rounded-lg">
                    <Package className="w-5 h-5 text-success" />
                    <div>
                      <div className="font-bold text-success">{pc.invDashNoAlerts}</div>
                      <div className="text-xs text-muted">{pc.invDashAllGood}</div>
                    </div>
                  </div>
                )}
              </div>
            </Card>
          </div>

          {warehouseBreakdown.length > 0 && (
            <Card title={pc.invDashWhDistTitle} padding="md">
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {warehouseBreakdown.map((wh) => {
                  const total = wh.available + wh.reserved;
                  const availPct = total > 0 ? Math.round((wh.available / total) * 100) : 0;
                  return (
                    <div key={wh.id} className="p-3 rounded-xl border border-line bg-surface-muted/40 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-sm">{wh.name}</span>
                        <span className="text-xs text-muted">{tpl(pc.invDashItemsCountTemplate, { count: wh.itemCount })}</span>
                      </div>
                      <div className="flex justify-between text-xs">
                        <span className="text-success font-semibold">{tpl(pc.invDashAvailableLabel, { value: wh.available.toFixed(2) })}</span>
                        <span className="text-warning font-semibold">{tpl(pc.invDashReservedLabel, { value: wh.reserved.toFixed(2) })}</span>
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
