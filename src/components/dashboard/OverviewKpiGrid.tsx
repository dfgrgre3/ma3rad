import React from 'react';
import { Link } from 'react-router-dom';
import {
  Activity, AlertTriangle, ArrowDown, ArrowLeftRight, ArrowUp, Banknote, CalendarClock, CreditCard, DollarSign,
  HandCoins, ListChecks, Package, ReceiptText, ShoppingBag, ShoppingCart, TrendingUp, Truck, Wallet,
} from 'lucide-react';
import { CeramicMath } from '../../utils/products/ceramicMath';
import type { DashboardMetrics, MonthlyComparison } from '../../services/domains/finance/AccountingService';
import type { TodayOperationsSummary } from '../../services/domains/dashboard/DashboardMetricsService';
import { useActivityElements } from '../../hooks/domains/config/useActivityUi';

export interface OverviewKpiGridProps {
  metrics: DashboardMetrics;
  monthlyComparison: MonthlyComparison | null;
  profitMarginPercent: string;
  averageTicket: number | null;
  todayOps?: TodayOperationsSummary | null;
}

export interface KpiTileProps {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  icon: React.ComponentType<{ className?: string }>;
  tone?: 'default' | 'positive' | 'negative' | 'warning';
  to?: string;
}

export const TONE_CLASS: Record<NonNullable<KpiTileProps['tone']>, string> = {
  default: 'text-[#1b1b1b] dark:text-[#f0f0f0]',
  positive: 'text-[#107c10] dark:text-[#6cc36c]',
  negative: 'text-[#c42b1c] dark:text-[#f1707b]',
  warning: 'text-[#9d5d00] dark:text-[#e0a54a]',
};

export const KpiTile: React.FC<KpiTileProps> = ({ label, value, hint, icon: Icon, tone = 'default', to }) => {
  const content = (
    <>
      <span className="absolute inset-y-0 right-0 w-1 bg-[#0078d4] opacity-70" aria-hidden="true" />
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-[10px] font-semibold text-[#4d4d4d] dark:text-[#c8c8c8] sm:text-[11px]">{label}</span>
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[2px] text-[#0078d4]">
          <Icon className="h-3.5 w-3.5" aria-hidden="true" />
        </span>
      </div>
      <div className={`truncate text-[clamp(0.82rem,3.7vw,1.05rem)] font-extrabold tabular-nums tracking-tight ${TONE_CLASS[tone]}`}>{value}</div>
      {hint && <div className="truncate text-[9px] text-[#767676] dark:text-[#a6a6a6] sm:text-[10px]">{hint}</div>}
    </>
  );
  const className = `group relative flex min-w-0 flex-col gap-1.5 overflow-hidden rounded-[2px] border border-[#d9d9d9] bg-surface p-2.5 dark:border-[#3d3d3d] dark:bg-[#2b2b2b] sm:p-3 ${
 to ? 'transition-colors hover:border-[#0078d4] hover:bg-[#f8fbfe] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0078d4] dark:hover:bg-[#30363b]' : ''
 }`;

  return to ? (
    <Link to={to} className={className} aria-label={`فتح سجلات ${label}`}>
      {content}
    </Link>
  ) : (
    <article className={className}>{content}</article>
  );
};

export const OverviewKpiGrid: React.FC<OverviewKpiGridProps> = ({ metrics, monthlyComparison, profitMarginPercent, averageTicket, todayOps }) => {
  const ui = useActivityElements('/dashboard');
  const t = (id: string, fallback: string) => ui[id]?.label ?? fallback;
  const shown = (id: string) => ui[id]?.visible !== false;
  const salesGrowth = (metrics.previousMonthSales ?? 0) > 0 && typeof metrics.salesGrowthRate === 'number' && Number.isFinite(metrics.salesGrowthRate)
    ? metrics.salesGrowthRate
    : null;
  const invoiceGrowth = typeof monthlyComparison?.invoiceGrowth === 'number' && Number.isFinite(monthlyComparison.invoiceGrowth)
    ? monthlyComparison.invoiceGrowth
    : null;
  const hasSales = (metrics.salesCount ?? 0) > 0 || (metrics.todaySales ?? 0) > 0 || (metrics.monthSales ?? 0) > 0;
  const formatMoney = (value: number | null) => typeof value === 'number' && Number.isFinite(value) ? CeramicMath.formatCurrency(value) : '—';
  const formatCount = (value: number | null) => typeof value === 'number' && Number.isFinite(value) ? value.toLocaleString('ar-EG') : '—';
  const formatPercent = (value: number) => `${Math.abs(value).toLocaleString('ar-EG', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
  const growthHint = (value: number, label: string) => (
    <span className="flex items-center gap-1">
      {value >= 0 ? <ArrowUp className="h-3 w-3 shrink-0" aria-hidden="true" /> : <ArrowDown className="h-3 w-3 shrink-0" aria-hidden="true" />}
      <span>{formatPercent(value)} {label}</span>
    </span>
  );

  return (
    <div className="space-y-4">
      <section aria-labelledby="dashboard-financial-heading">
        <div className="mb-2 flex items-center justify-between gap-2">
          <h3 id="dashboard-financial-heading" className="text-[12px] font-extrabold text-[#1b1b1b] dark:text-[#f0f0f0]">{t('kpi-financial-title','المؤشرات المالية')}</h3>
          <span className="text-[10px] font-semibold text-[#767676] dark:text-[#a6a6a6]">{t('kpi-financial-subtitle','اليوم والشهر حتى تاريخه')}</span>
        </div>
        <div className="grid min-w-0 grid-cols-1 gap-2 min-[420px]:grid-cols-2 sm:grid-cols-3 sm:gap-3">
          <KpiTile
            label={t('kpi-today-sales','مبيعات اليوم')}
            icon={ShoppingCart}
            value={formatMoney(metrics.todaySales)}
            hint={hasSales ? `${formatCount(metrics.salesCount)} فاتورة اليوم` : 'لا توجد مبيعات مسجلة اليوم'}
            to="/sales"
          />

          <KpiTile
            label={t('kpi-month-sales','مبيعات الشهر')}
            icon={TrendingUp}
            value={formatMoney(metrics.monthSales)}
            hint={salesGrowth !== null
              ? growthHint(salesGrowth, 'مقارنة بنفس الفترة من الشهر السابق')
              : 'لا تتوفر مبيعات للفترة السابقة للمقارنة'}
            to="/sales"
          />

          <KpiTile
            label={t('kpi-net-profit','الأرباح الصافية')}
            icon={DollarSign}
            tone={(metrics.netProfit ?? 0) < 0 ? 'negative' : 'positive'}
            value={formatMoney(metrics.netProfit)}
            hint={hasSales ? `من بداية الشهر · هامش الربح ${profitMarginPercent}%` : 'لا توجد أرباح مسجلة بعد'}
            to="/finance"
          />

          <KpiTile
            label={t('kpi-avg-ticket','متوسط الفاتورة')}
            icon={CreditCard}
            value={formatMoney(averageTicket)}
            hint={hasSales ? 'متوسط قيمة فواتير اليوم' : 'لا توجد فواتير حتى الآن'}
            to="/sales"
          />

          {shown('kpi-receivables') && (
<KpiTile
            label={t('kpi-receivables','ديون العملاء')}
            icon={Wallet}
            tone={(metrics.totalReceivables ?? 0) > 0 ? 'warning' : 'default'}
            value={formatMoney(metrics.totalReceivables)}
            hint={(metrics.totalReceivables ?? 0) > 0 ? 'إجمالي المستحقات القائمة' : metrics.totalReceivables == null ? 'يتطلب صلاحية عرض الذمم' : 'لا توجد ديون مستحقة'}
            to="/finance/debts"
          />
)}

          <KpiTile
            label={t('kpi-month-invoices','فواتير الشهر')}
            icon={Activity}
            value={monthlyComparison ? formatCount(monthlyComparison.currentMonthInvoices) : '—'}
            hint={monthlyComparison
              ? invoiceGrowth !== null
                ? growthHint(invoiceGrowth, `مقارنة بالشهر السابق · ${formatCount(monthlyComparison.previousMonth.invoices)} فاتورة`)
                : `حتى الآن · الشهر السابق ${formatCount(monthlyComparison.previousMonth.invoices)} فاتورة`
              : 'بيانات المقارنة غير متاحة'}
            to="/sales"
          />
        </div>
      </section>

      {todayOps && (
        <section aria-labelledby="dashboard-today-ops-heading">
          <div className="mb-2 flex items-center justify-between gap-2">
            <h3 id="dashboard-today-ops-heading" className="text-[12px] font-extrabold text-[#1b1b1b] dark:text-[#f0f0f0]">{t('kpi-ops-title','عمليات اليوم المالية')}</h3>
            <span className="text-[10px] font-semibold text-[#767676] dark:text-[#a6a6a6]">{t('kpi-ops-subtitle','مشتريات ومصروفات وتحصيلات وديون')}</span>
          </div>
          <div className="grid min-w-0 grid-cols-1 gap-2 min-[420px]:grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 sm:gap-3">
            <KpiTile
              label={t('kpi-purchases','مشتريات اليوم')}
              icon={ShoppingBag}
              tone="warning"
              value={formatMoney(todayOps.purchasesTotal)}
              hint={`${formatCount(todayOps.purchasesCount)} فاتورة توريد`}
              to="/purchases"
            />
            <KpiTile
              label={t('kpi-expenses','إجمالي المصروفات اليوم')}
              icon={ReceiptText}
              tone="warning"
              value={formatMoney(todayOps.expensesTotal)}
              hint={`${formatCount(todayOps.expensesCount)} حركة مصروف`}
              to="/finance/expenses"
            />
            <KpiTile
              label={t('kpi-collections','إجمالي التحصيلات اليوم')}
              icon={Banknote}
              tone="positive"
              value={formatMoney(todayOps.collectionsTotal)}
              hint={`${formatCount(todayOps.collectionsCount)} حركة تحصيل`}
              to="/finance/debts"
            />
            <KpiTile
              label={t('kpi-net-cash','صافي الحركة النقدية')}
              icon={ArrowLeftRight}
              tone={todayOps.netCashFlow < 0 ? 'negative' : 'positive'}
              value={formatMoney(todayOps.netCashFlow)}
              hint={`داخل ${formatMoney(todayOps.cashInflow)} · خارج ${formatMoney(todayOps.cashOutflow)}`}
            />
            {shown('kpi-new-debt') && (
<KpiTile
              label={t('kpi-new-debt','إجمالي الديون الجديدة')}
              icon={HandCoins}
              tone={todayOps.newDebtTotal != null && todayOps.newDebtTotal > 0 ? 'warning' : 'default'}
              value={todayOps.newDebtTotal == null ? '—' : formatMoney(todayOps.newDebtTotal)}
              hint={todayOps.newDebtTotal == null ? 'يتطلب صلاحية متابعة الديون' : `${formatCount(todayOps.newDebtCount)} فاتورة آجلة اليوم`}
              to="/finance/debts"
            />
)}
            {shown('kpi-due-installments') && (
<KpiTile
              label={t('kpi-due-installments','الأقساط المستحقة')}
              icon={CalendarClock}
              tone={todayOps.dueInstallmentsTotal != null && todayOps.dueInstallmentsTotal > 0 ? 'warning' : 'default'}
              value={todayOps.dueInstallmentsTotal == null ? '—' : formatMoney(todayOps.dueInstallmentsTotal)}
              hint={todayOps.dueInstallmentsTotal == null ? 'يتطلب صلاحية متابعة الديون' : `${formatCount(todayOps.dueInstallmentsCount)} قسط مستحق`}
              to="/finance/installments"
            />
)}
            {shown('kpi-supplier-outstanding') && (
<KpiTile
              label={t('kpi-supplier-outstanding','المستحق للموردين')}
              icon={Truck}
              tone={todayOps.supplierOutstandingTotal != null && todayOps.supplierOutstandingTotal > 0 ? 'warning' : 'default'}
              value={todayOps.supplierOutstandingTotal == null ? '—' : formatMoney(todayOps.supplierOutstandingTotal)}
              hint="إجمالي المتبقي على فواتير التوريد"
              to="/purchases"
            />
)}
            <KpiTile
              label={t('kpi-operations-count','عدد العمليات اليوم')}
              icon={ListChecks}
              value={formatCount(todayOps.operationsCount)}
              hint="فواتير بيع وتوريد + مصروفات + تحصيلات"
            />
          </div>
        </section>
      )}

      <section aria-labelledby="dashboard-operations-heading">
        <div className="mb-2 flex items-center justify-between gap-2">
          <h3 id="dashboard-operations-heading" className="text-[12px] font-extrabold text-[#1b1b1b] dark:text-[#f0f0f0]">{t('kpi-inventory-title','المخزون والتشغيل')}</h3>
          <span className="text-[10px] font-semibold text-[#767676] dark:text-[#a6a6a6]">{t('kpi-inventory-subtitle','المخزون الحالي')}</span>
        </div>
        <div className="grid min-w-0 grid-cols-1 gap-2 min-[420px]:grid-cols-2 sm:gap-3">
          <KpiTile
            label={t('kpi-inventory-value','قيمة المخزون بالتكلفة')}
            icon={Package}
            value={metrics.inventoryValuationUnavailable ? 'غير متاح' : metrics.inventoryValuationCost == null ? '—' : formatMoney(metrics.inventoryValuationCost)}
            hint={metrics.inventoryValuationUnavailable 
              ? 'تقييم المخزون غير متاح (خطأ FIFO - راجع المخزون)' 
              : metrics.inventoryValuationCost == null
                ? 'يتطلب صلاحية عرض المخزون'
                : metrics.inventoryValuationCost > 0 
                  ? 'تقييم المخزون الحالي' 
                  : 'لا توجد قيمة مخزون مسجلة'}
            to="/inventory"
          />

          <KpiTile
            label={t('kpi-low-stock','نواقص المخزون')}
            icon={AlertTriangle}
            tone={(metrics.lowStockCount ?? 0) > 0 ? 'negative' : 'positive'}
            value={metrics.lowStockCount == null ? '—' : `${formatCount(metrics.lowStockCount)} صنف`}
            hint={metrics.lowStockCount == null ? 'يتطلب صلاحية عرض المخزون' : metrics.lowStockCount > 0 ? 'أصناف بلغت حد إعادة الطلب' : 'المخزون بمستوى آمن'}
            to="/inventory/reorder-planning"
          />
        </div>
      </section>
    </div>
  );
};