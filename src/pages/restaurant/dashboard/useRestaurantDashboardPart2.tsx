import React from 'react';
import { useEffect } from 'react';
import { isActivityPathHidden } from '../../../config/activityPageVisibility';
import { type QuickAction } from './RestaurantDashboardWidgets';
import { safe } from './dashboardHelpers';
import { useDashboardDerived } from './useDashboardDerived';
import { useDashboardExport } from './useDashboardExport';
import type { useRestaurantDashboardBase } from './useRestaurantDashboardBase';

export function useRestaurantDashboardPart2(s: ReturnType<typeof useRestaurantDashboardBase>) {
  const { alerts, branchAccess, branchId, branches, can, canPurchase, executive, kpis, liveService, load, menuReport, operatingModelService, orders, overview, period, previousDaily, range, rangeLabel, reports, service, setBranchId, setLiveOps, setTables, tables, toast } = s;
  useEffect(() => { load(); }, [load]);

  // Keep live operations fresh without re-running the heavy period reports.
  useEffect(() => {
    // Skip hidden tabs and keep the previous reference when nothing changed, so a
    // quiet tick does not re-render the whole dashboard (~450ms in dev).
    const sameJson = <T,>(prev: T, next: T): T => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next);
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      const nextLive = safe(() => liveService.getLiveOps()).value;
      const nextTables = safe(() => service.getTables().filter((t) => t.isActive)).value ?? [];
      setLiveOps((prev) => sameJson(prev, nextLive));
      setTables((prev) => sameJson(prev, nextTables));
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [liveService, service]);

  // Aggregates and alerts refresh every two minutes while the tab is visible.
  useEffect(() => {
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') load(); }, 120_000);
    return () => window.clearInterval(timer);
  }, [load]);

  const switchBranch = (id: string) => {
    if (!id || id === branchId) return;
    try {
      branchAccess.setCurrentBranchId(id);
      setBranchId(id);
      load();
    } catch (e) {
      toast.error('تعذر التبديل بين الفروع', e instanceof Error ? e.message : String(e));
    }
  };

  const branchName = branches.find((b) => b.id === branchId)?.name ?? 'الفرع الحالي';
  const { canExport, buildExportOptions, handleExport } = useDashboardExport({ toast, liveService, branchId, kpis, overview, orders, range, rangeLabel, branchName, executive });
  const { cmp, topItem, operatingModel, canFinance, canViewInventory, cogs, profitIncomplete, profitValue, marginPct, dailyChart, hourChart, pieData, grossProfit, invoiceCogs, foodCostPctInvoice, foodCostPctRecipe, laborCost, laborPct, contributionMargin, contributionPct, expenseRatioPct, waste, wastePct, mealsSold, dineInOrders, tableTurnover } = useDashboardDerived({ can, operatingModelService, overview, orders, menuReport, previousDaily, executive, activeTables: tables.length });
  const quickActions: QuickAction[] = [
    { id: 'order', label: 'طلب جديد', path: '/restaurant/pos', allowed: can('restaurant.orders.create') },
    { id: 'reservation', label: 'حجز جديد', path: '/restaurant/reservations', allowed: can('restaurant.reservations.manage') },
    { id: 'expense', label: 'إضافة مصروف', path: '/finance/expenses', allowed: can('finance.expenses.create') && !isActivityPathHidden('/finance/expenses') },
    { id: 'item', label: 'إضافة صنف', path: '/restaurant/menu', allowed: can('restaurant.menu.create') },
    { id: 'receive', label: 'استلام مخزون', path: '/inventory/receiving', allowed: can('inventory.receiving') && !isActivityPathHidden('/inventory/receiving') },
    { id: 'purchase', label: 'طلب شراء', path: '/purchases/requests', allowed: canPurchase && !isActivityPathHidden('/purchases/requests') },
    { id: 'customer', label: 'إضافة عميل', path: '/customers', allowed: can('customers.create') && !isActivityPathHidden('/customers') },
    { id: 'employee', label: 'إضافة موظف', path: '/employees', allowed: can('employees.create') && !isActivityPathHidden('/employees') },
    { id: 'report', label: 'تقرير المبيعات', path: '/restaurant/reports', allowed: can('restaurant.reports.view') },
  ];

  return {
    branchName,
    buildExportOptions,
    canExport,
    canFinance,
    canViewInventory,
    cmp,
    cogs,
    dailyChart,
    handleExport,
    hourChart,
    marginPct,
    operatingModel,
    pieData,
    profitIncomplete,
    profitValue,
    quickActions,
    switchBranch,
    topItem,
    grossProfit,
    invoiceCogs,
    foodCostPctInvoice,
    foodCostPctRecipe,
    laborCost,
    laborPct,
    contributionMargin,
    contributionPct,
    expenseRatioPct,
    waste,
    wastePct,
    mealsSold,
    dineInOrders,
    tableTurnover,
  };
}
