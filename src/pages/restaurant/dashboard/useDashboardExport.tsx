import React from 'react';
import { ExportService } from '../../../services/shared/ExportService';
import { exportToExcel, exportToPdf } from '../../../utils/export/export';
import { useToast } from '../../../components/ui/Toast';
import { RestaurantService } from '../../../services/domains/restaurant/RestaurantService';
import { type RestaurantDashboardOverview } from '../../../services/domains/restaurant/RestaurantReportsService';
import { RestaurantOrder } from '../../../services/domains/restaurant/types';
import { RestaurantDashboardLiveService, type RestaurantExecutiveExtras } from '../../../services/domains/restaurant/RestaurantDashboardLiveService';
import { fmt } from './dashboardHelpers';

interface Options {
  toast: ReturnType<typeof useToast>;
  liveService: RestaurantDashboardLiveService;
  branchId: string;
  kpis: ReturnType<RestaurantService['getDashboardKpis']> | null;
  overview: RestaurantDashboardOverview | null;
  orders: RestaurantOrder[];
  range: { from?: string; to?: string };
  rangeLabel: string;
  branchName: string;
  executive?: RestaurantExecutiveExtras | null;
}

export function useDashboardExport({ toast, liveService, branchId, kpis, overview, orders, range, rangeLabel, branchName, executive }: Options) {
  const canExport = ExportService.canExport('restaurant.reports.export');
  const buildExportOptions = () => {
    if (!overview) return null;
    return {
      title: 'نظرة عامة على المطعم',
      subtitle: `الفترة: ${rangeLabel} · الفرع: ${branchName}`,
      fileName: `restaurant-dashboard-${range.from ?? 'all'}_${range.to ?? ''}`,
      permission: 'restaurant.reports.export',
      kpis: [
        { label: 'إجمالي المبيعات', value: fmt(overview.grossSales) },
        { label: 'صافي المبيعات', value: fmt(overview.netSales) },
        { label: 'عدد الطلبات', value: overview.ordersCount },
        { label: 'متوسط الفاتورة', value: fmt(overview.avgTicket) },
        { label: 'المصروفات', value: overview.expensesTotal === null ? '—' : fmt(overview.expensesTotal) },
        { label: 'صافي الربح', value: overview.netProfit === null ? '—' : fmt(overview.netProfit) },
        { label: 'عدد الوجبات', value: executive?.mealsSold ?? '—' },
        { label: 'تكلفة العمالة', value: executive?.laborCost == null ? '—' : fmt(executive.laborCost) },
        { label: 'الهالك المعتمد', value: executive?.waste ? fmt(executive.waste.value) : '—' },
      ],
      columns: [
        { key: 'date', label: 'التاريخ' },
        { key: 'orders', label: 'الطلبات' },
        { key: 'sales', label: 'صافي المبيعات' },
      ],
      rows: overview.daily.map((d) => ({ date: d.date, orders: d.orders, sales: d.sales })),
      sheets: [
        {
          name: 'أكثر الأصناف',
          columns: [
            { key: 'productName', label: 'الصنف' },
            { key: 'quantity', label: 'الكمية' },
            { key: 'orders', label: 'الطلبات' },
            { key: 'revenue', label: 'الإيراد' },
          ],
          rows: overview.topItems.map((t) => ({
            productName: t.productName, quantity: t.quantity, orders: t.orders, revenue: t.revenue,
          })),
        },
      ],
    };
  };
  const handleExport = (format: 'excel' | 'pdf' = 'excel') => {
    const options = buildExportOptions();
    if (!options) return;
    if (format === 'pdf') exportToPdf(options); else exportToExcel(options);
    try { liveService.logAction('DASHBOARD_EXPORT', { format, from: range.from ?? null, to: range.to ?? null, branchId }); } catch { /* audit must not block export */ }
    toast.success('تم تصدير التقرير');
  };


  return { canExport, buildExportOptions, handleExport };
}
