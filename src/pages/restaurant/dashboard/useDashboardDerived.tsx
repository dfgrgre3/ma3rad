import React from 'react';
import { useMemo } from 'react';
import { type RestaurantDashboardOverview } from '../../../services/domains/restaurant/RestaurantReportsService';
import { RestaurantOrder } from '../../../services/domains/restaurant/types';
import { RestaurantOperatingModelService } from '../../../services/domains/restaurant/RestaurantOperatingModelService';
import { type MenuEngineeringReport } from '../../../services/domains/restaurant/MenuEngineeringService';

interface Options {
  can: (code: string) => boolean;
  operatingModelService: RestaurantOperatingModelService;
  overview: RestaurantDashboardOverview | null;
  orders: RestaurantOrder[];
  menuReport: MenuEngineeringReport | null;
  previousDaily: Array<{ date: string; sales: number }>;
}

export function useDashboardDerived({ can, operatingModelService, overview, orders, menuReport, previousDaily }: Options) {
  const cmp = overview?.comparison ?? null;
  const topItem = overview?.topItems?.[0] ?? null;
  const operatingModel = useMemo(() => {
    try { return operatingModelService.getSelectedModel(); } catch { return null; }
  }, [operatingModelService]);

  const canFinance = can('restaurant.finance.view');
  const canViewInventory = can('inventory.view') || can('restaurant.inventory.view');

  // Cost of goods sold is only known for items that have a recipe.
  const cogs = useMemo(() => {
    const items = menuReport?.items ?? [];
    const costed = items.filter((i) => i.totalCost != null);
    const total = costed.reduce((sum, i) => sum + (i.totalCost ?? 0), 0);
    const revenue = items.reduce((sum, i) => sum + i.revenue, 0);
    const costedRevenue = costed.reduce((sum, i) => sum + i.revenue, 0);
    return {
      total, revenue,
      coveragePct: revenue > 0 ? (costedRevenue / revenue) * 100 : null,
      hasData: costed.length > 0,
    };
  }, [menuReport]);
  // Profit is withheld until its accounting inputs exist: recorded expenses and a non-empty gross profit.
  const profitIncomplete = overview?.expensesTotal === null ? 'تتطلب صلاحية/بيانات المصروفات'
    : overview && overview.netSales > 0 && overview.grossProfit === 0 ? 'لم تُسجَّل تكلفة المبيعات بعد'
    : null;
  const profitValue = profitIncomplete ? null : overview?.netProfit ?? null;
  const marginPct = overview && profitValue != null && overview.netSales > 0
    ? (profitValue / overview.netSales) * 100
    : null;

  const dailyChart = useMemo(() => (overview?.daily ?? []).map((d, i) => ({
    date: d.date.slice(5), sales: d.sales, orders: d.orders,
    previous: previousDaily[i]?.sales ?? null,
  })), [overview, previousDaily]);
  const hourChart = useMemo(() => {
    const rows = overview?.byHour ?? [];
    const map = new Map(rows.map((h) => [h.hour, h]));
    return Array.from({ length: 24 }, (_, h) => ({
      hour: `${h}:00`, total: map.get(h)?.total ?? 0, orders: map.get(h)?.orders ?? 0,
    }));
  }, [overview]);
  const pieData = (items: Array<{ label: string; total: number }>) =>
    items.filter((i) => i.total > 0).map((i) => ({ name: i.label, value: i.total }));


  return { cmp, topItem, operatingModel, canFinance, canViewInventory, cogs, profitIncomplete, profitValue, marginPct, dailyChart, hourChart, pieData };
}
