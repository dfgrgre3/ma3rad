import React from 'react';
import { Boxes, Clock3, HandCoins, PackageSearch, Percent, Receipt, ReceiptText, RefreshCw, ShoppingCart, Timer, TrendingUp, Users, UtensilsCrossed, Wallet } from 'lucide-react';
import { isActivityPathHidden } from '../../../../config/activityPageVisibility';
import type { RestaurantDashboardContext } from '../useRestaurantDashboard';
import { fmt } from '../dashboardHelpers';
import { KpiCard } from '../components/KpiCard';

interface Props {
  ctx: RestaurantDashboardContext;
}

export const DashboardKpisSection: React.FC<Props> = ({ ctx }) => {
  const { canFinance, cmp, cogs, dineInOrders, grossProfit, kpis, marginPct, mealsSold, navigate, orders, overview, periodStats, profitIncomplete, profitValue, reports, tableTurnover, tables, topItem } = ctx;
  return (
    <>{(
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <KpiCard
            id="kpi.grossSales"
            label="إجمالي المبيعات" icon={<Receipt className="h-4 w-4" />}
            value={fmt(overview?.grossSales)} delta={cmp?.salesDeltaPct}
            onOpen={() => navigate('/restaurant/reports')}
          />
          <KpiCard
            id="kpi.profit"
            label="صافي الربح" icon={<HandCoins className="h-4 w-4" />}
            value={profitValue == null || !canFinance ? '—' : fmt(profitValue)}
            tone={profitValue != null && profitValue < 0 ? 'danger' : 'success'}
            hint={!canFinance ? 'يتطلب صلاحية مالية المطعم' : profitIncomplete ? `غير معروض: ${profitIncomplete}` : 'إجمالي الربح − المصروفات المسجلة'}
            onOpen={() => navigate(isActivityPathHidden('/reports/profit-loss') ? '/restaurant/reports' : '/reports/profit-loss')}
          />
          <KpiCard
            id="kpi.orders"
            label="عدد الطلبات" icon={<ShoppingCart className="h-4 w-4" />}
            value={overview?.ordersCount ?? '—'} delta={cmp?.ordersDeltaPct}
            onOpen={() => navigate('/restaurant/orders')}
          />
          <KpiCard
            id="kpi.avgTicket"
            label="متوسط قيمة الطلب" icon={<ReceiptText className="h-4 w-4" />}
            value={fmt(overview?.avgTicket)}
            hint="صافي المبيعات ÷ الطلبات المؤهلة"
            onOpen={() => navigate('/restaurant/orders-analysis')}
          />
          <KpiCard
            id="kpi.cogs"
            label="تكلفة المواد" icon={<Boxes className="h-4 w-4" />}
            value={canFinance && cogs.hasData ? fmt(cogs.total) : '—'}
            hint={!canFinance ? 'يتطلب صلاحية مالية المطعم'
              : !cogs.hasData ? 'لا توجد وصفات مكلّفة للأصناف المباعة'
              : cogs.coveragePct != null && cogs.coveragePct < 99.5 ? `تغطي ${fmt(cogs.coveragePct)}% من مبيعات الأصناف` : 'حسب وصفات الأصناف المباعة'}
            onOpen={() => navigate('/restaurant/menu-engineering')}
          />
          <KpiCard
            id="kpi.margin"
            label="هامش الربح" icon={<Percent className="h-4 w-4" />}
            value={marginPct == null || !canFinance ? '—' : `${fmt(marginPct)}%`}
            tone={marginPct != null && marginPct < 0 ? 'danger' : 'default'}
            hint="صافي الربح ÷ صافي المبيعات"
            onOpen={() => navigate('/restaurant/reports')}
          />
          <KpiCard
            id="kpi.customers"
            label="عدد العملاء" icon={<Users className="h-4 w-4" />}
            value={periodStats ? periodStats.customersTotal : '—'}
            hint={periodStats ? `جدد: ${periodStats.customersNew} · عائدون: ${periodStats.customersReturning}` : undefined}
            onOpen={() => navigate('/restaurant/customers')}
          />
          <KpiCard
            id="kpi.avgTime"
            label="متوسط وقت الطلب" icon={<Timer className="h-4 w-4" />}
            value={periodStats?.avgOrderMinutes == null ? '—' : `${fmt(periodStats.avgOrderMinutes)} د`}
            hint={periodStats?.ordersWithTiming ? `من تسجيل الطلب حتى الجاهزية (${periodStats.ordersWithTiming} طلب)` : 'لا توجد أحداث مطبخ مسجلة'}
            onOpen={() => navigate('/restaurant/kitchen')}
          />
        </div>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <KpiCard
            id="kpi.netSales"
            label="صافي المبيعات" icon={<TrendingUp className="h-4 w-4" />}
            value={fmt(overview?.netSales)} delta={cmp?.salesDeltaPct}
            hint={overview?.returnedAmount ? `مرتجعات: ${fmt(overview.returnedAmount)}` : undefined}
            onOpen={() => navigate('/restaurant/reports')}
          />
          <KpiCard
            id="kpi.expenses"
            label="المصروفات" icon={<Wallet className="h-4 w-4" />}
            value={overview?.expensesTotal === null || overview === null ? '—' : fmt(overview.expensesTotal)}
            hint={overview?.expensesTotal === null ? 'يتطلب صلاحية عرض المصروفات' : 'مصروفات الفترة'}
            onOpen={() => navigate('/finance/expenses')}
          />
          <KpiCard
            id="kpi.openOrders"
            label="الطلبات المفتوحة" icon={<Clock3 className="h-4 w-4" />}
            value={kpis?.openOrders ?? '—'} tone={(kpis?.openOrders ?? 0) > 0 ? 'warning' : 'default'}
            hint={`${kpis?.occupiedTables ?? 0} من ${kpis?.totalTables ?? 0} طاولة مشغولة`}
            onOpen={() => navigate('/restaurant/orders')}
          />
          <KpiCard
            id="kpi.topItem"
            label="الأكثر مبيعاً" icon={<PackageSearch className="h-4 w-4" />}
            value={topItem ? topItem.productName : '—'}
            hint={topItem ? `${fmt(topItem.revenue)} — ${topItem.quantity} قطعة` : 'لا توجد مبيعات'}
            onOpen={() => navigate('/restaurant/reports')}
          />
        </div>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <KpiCard
            id="kpi.meals"
            label="عدد الوجبات" icon={<UtensilsCrossed className="h-4 w-4" />}
            value={mealsSold == null ? '—' : fmt(mealsSold)}
            hint={mealsSold != null && overview && overview.ordersCount > 0 ? `${fmt(mealsSold / overview.ordersCount)} وجبة لكل طلب` : 'وحدات الأصناف على الطلبات المفوترة'}
            onOpen={() => navigate('/restaurant/reports')}
          />
          <KpiCard
            id="kpi.turnover"
            label="معدل دوران الطاولات" icon={<RefreshCw className="h-4 w-4" />}
            value={tableTurnover == null ? '—' : fmt(tableTurnover)}
            hint={`${dineInOrders} طلب صالة مفوتر ÷ ${tables.length} طاولة نشطة`}
            onOpen={() => navigate('/restaurant/floor')}
          />
          <KpiCard
            id="kpi.grossProfit"
            label="مجمل الربح" icon={<HandCoins className="h-4 w-4" />}
            value={grossProfit == null || !canFinance ? '—' : fmt(grossProfit)}
            hint={!canFinance ? 'يتطلب صلاحية مالية المطعم' : 'صافي المبيعات − تكلفة مخزون الفواتير'}
            tone={grossProfit != null && grossProfit < 0 ? 'danger' : 'success'}
            onOpen={() => navigate('/restaurant/reports')}
          />
        </div>
        <p className="text-[10px] text-muted">
          إجمالي المبيعات قبل المرتجعات وليس الإيراد المحصّل. صافي الربح بعد المصروفات المسجلة فقط، وتكلفة المواد من وصفات الأصناف المباعة.
          {periodStats ? ` الطلبات الملغاة في الفترة: ${periodStats.cancelledOrders}.` : ''}
        </p>
      </div>
    )}</>
  );
};
