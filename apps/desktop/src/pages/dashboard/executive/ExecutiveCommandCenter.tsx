import React, { useEffect, useRef } from 'react';
import {
  Activity, AlertTriangle, ArrowDownRight, ArrowLeftRight, ArrowUpRight, Banknote, Boxes,
  Building2, ChevronLeft, CircleDollarSign, Factory, Gauge, Landmark, Loader2, Package, ReceiptText,
  RefreshCw, ShoppingBag, ShoppingCart, Target, Timer, TrendingDown, TrendingUp, Users, Wallet,
} from 'lucide-react';
import {
  Area, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { useDashboardRefresh } from '../../../contexts/DashboardRefreshContext';
import { useExecutiveCommandCenter } from '../../../hooks/domains/dashboard/useExecutiveCommandCenter';
import { commandFormatters } from '../../../services/domains/dashboard/ExecutiveCommandService';
import { PageHeader } from '../../../components/ui/PageHeader';
import { COMMAND_RANGES, type CommandRange, type DrilldownKey } from '../../../types/dashboard/executiveCommand';
import { CommandKpiCard } from './CommandKpiCard';
import { DrilldownModal } from './DrilldownModal';
import { useActivityElements } from '../../../hooks/domains/config/useActivityUi';
import { useBusinessProfileMeta } from '../../../hooks/domains/config/useBusinessTerm';

const changePercent = (current: number, previous: number): number | null => {
  if (!Number.isFinite(previous) || previous === 0) return null;
  return Number((((current - previous) / Math.abs(previous)) * 100).toFixed(1));
};

const shortMoney = (value: number): string => {
  if (Math.abs(value) >= 1_000_000) return `${(value / 1_000_000).toLocaleString('ar-EG', { maximumFractionDigits: 2 })} م`;
  if (Math.abs(value) >= 1_000) return `${(value / 1_000).toLocaleString('ar-EG', { maximumFractionDigits: 1 })} ألف`;
  return value.toLocaleString('ar-EG', { maximumFractionDigits: 0 });
};

interface PanelProps {
  title: string;
  subtitle?: string;
  actionLabel?: string;
  onAction?: () => void;
  className?: string;
  children: React.ReactNode;
}

const Panel: React.FC<PanelProps> = ({ title, subtitle, actionLabel, onAction, className = '', children }) => {
  const ui = useActivityElements('/dashboard/executive');
  return (
  <section className={`min-w-0 rounded-[2px] border border-[#d9d9d9] bg-surface dark:border-[#3d3d3d] dark:bg-[#2b2b2b] ${className}`}>
    <header className="flex items-center justify-between gap-2 border-b border-[#d9d9d9] px-3 py-2.5 dark:border-[#3d3d3d]">
      <div className="min-w-0">
        <h3 className="truncate text-[12px] font-extrabold text-[#1b1b1b] dark:text-[#f0f0f0]">{title}</h3>
        {subtitle && <p className="truncate text-[10px] text-[#767676] dark:text-[#a6a6a6]">{subtitle}</p>}
      </div>
      {onAction && (
        <button
          type="button"
          onClick={onAction}
          className="inline-flex shrink-0 items-center gap-1 text-[10px] font-bold text-[#0067b8] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0078d4] dark:text-[#8ec8f5]"
        >
          {actionLabel ?? ui['exec-view-details']?.label ?? 'عرض التفاصيل'}
          <ChevronLeft className="h-3 w-3" aria-hidden="true" />
        </button>
      )}
    </header>
    <div className="min-w-0 p-3">{children}</div>
  </section>
  );
};

const EmptyLine: React.FC<{ text: string }> = ({ text }) => (
  <p className="py-8 text-center text-[11px] font-semibold text-[#767676] dark:text-[#a6a6a6]">{text}</p>
);

export const ExecutiveCommandCenter: React.FC = () => {
  const refreshToken = useDashboardRefresh()?.refreshToken;
  const initialRefreshRef = useRef(true);
  const refreshRef = useRef<() => Promise<void>>(async () => {});
  const {
    range, setRange, data, loading, error, lastUpdated, refresh,
    drilldownKey, drilldown, drilldownLoading, drilldownError, openDrilldown, closeDrilldown,
  } = useExecutiveCommandCenter();

  refreshRef.current = refresh;
  const ui = useActivityElements('/dashboard/executive');
  const profileMeta = useBusinessProfileMeta();
  const isCustom = profileMeta.businessType === 'custom';
  const activityName = profileMeta.label;
  const t = (id: string, fallback: string, customText?: (name: string) => string) =>
    isCustom && customText ? customText(activityName) : ui[id]?.label ?? fallback;
  const tp = (id: string, fallback: string, vars: Record<string, string>) =>
    Object.entries(vars).reduce((text, [key, value]) => text.replaceAll(`{${key}}`, value), t(id, fallback));
  const shown = (id: string) => ui[id]?.visible !== false;

  useEffect(() => {
    if (refreshToken === undefined) return;
    if (initialRefreshRef.current) {
      initialRefreshRef.current = false;
      return;
    }
    void refreshRef.current();
  }, [refreshToken]);

  const open = (key: DrilldownKey) => () => { void openDrilldown(key); };


  if (loading && !data) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 py-20 text-center" role="status">
        <Loader2 className="h-8 w-8 animate-spin text-[#0078d4]" />
        <p className="text-xs font-bold text-[#4d4d4d] dark:text-[#c8c8c8]">{t('loading','جارٍ تجميع مؤشرات القيادة التنفيذية…',(name)=>`جارٍ تجميع مؤشرات قيادة ${name}…`)}</p>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="rounded-xl border border-danger-border bg-danger-soft p-6 text-center dark:bg-danger/30" role="alert">
        <AlertTriangle className="mx-auto mb-2 h-6 w-6 text-danger" />
        <p className="text-xs font-bold text-danger ">{error || t('exec-error','تعذر تحميل لوحة القيادة.',(name)=>`تعذر تحميل لوحة قيادة ${name}.`)}</p>
        <button type="button" onClick={() => void refresh()} className="mt-3 rounded bg-danger px-3 py-1.5 text-xs font-bold text-white hover:bg-danger">
          {t('exec-retry','إعادة المحاولة')}
        </button>
      </div>
    );
  }

  const { comparison, cashFlow, liquidity, inventory, sales, profit, expenses, collections, receivables } = data;
  const salesChange = changePercent(comparison.current.sales, comparison.previous.sales);
  const profitChange = changePercent(comparison.current.profit, comparison.previous.profit);
  const expenseChange = changePercent(comparison.current.expenses, comparison.previous.expenses);
  const collectionChange = changePercent(comparison.current.collections, comparison.previous.collections);
  const slowMovingValue = data.slowMoving.reduce((sum, row) => sum + row.stockValue, 0);
  const maxBranchSales = Math.max(...data.branches.map((row) => row.sales), 1);
  const maxEmployeeSales = Math.max(...data.employees.map((row) => row.sales), 1);
  const latestUpdate = lastUpdated ?? new Date(data.generatedAt);

  return (
    <div className="min-w-0 space-y-3 sm:space-y-4">
      {/* Header */}
      <PageHeader
        icon={<Activity className="h-5 w-5" />}
        title={t('title','مركز القيادة التنفيذي',(name)=>`مركز قيادة ${name}`)}
        description={`${data.period.label} · ${data.period.from} ← ${data.period.to} · ${t('exec-updated','آخر تحديث')} ${latestUpdate.toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })}`}
        actions={<>
          {COMMAND_RANGES.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setRange(item.id as CommandRange)}
              aria-pressed={range === item.id}
              className={`min-h-8 flex-1 rounded-[2px] border px-2.5 py-1.5 text-[10px] font-bold transition-colors sm:flex-none ${
                range === item.id
                  ? 'border-[#0078d4] bg-[#0078d4] text-white'
                  : 'border-[#d9d9d9] bg-surface text-[#4d4d4d] hover:bg-[#f0f6fc] dark:border-[#4a4a4a] dark:bg-[#2b2b2b] dark:text-[#c8c8c8] dark:hover:bg-[#30363b]'
              }`}
            >
              {item.label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => void refresh()}
            disabled={loading}
            className="inline-flex min-h-8 items-center gap-1.5 rounded-[2px] border border-[#d9d9d9] bg-surface px-2.5 py-1.5 text-[10px] font-bold text-[#4d4d4d] hover:bg-[#f0f6fc] disabled:opacity-50 dark:border-[#4a4a4a] dark:bg-[#2b2b2b] dark:text-[#c8c8c8] dark:hover:bg-[#30363b]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            {t('exec-refresh','تحديث')}
          </button>
        </>}
      />

      {error && (
        <div role="alert" className="flex items-center justify-between gap-3 rounded-[2px] border border-danger-border bg-danger-soft px-3 py-2 text-[11px] font-semibold text-danger dark:bg-danger/40 ">
          <span className="flex min-w-0 items-center gap-1.5"><AlertTriangle className="h-3.5 w-3.5 shrink-0" />{error}</span>
          <button type="button" className="shrink-0 underline" onClick={() => void refresh()}>{t('exec-retry','إعادة المحاولة')}</button>
        </div>
      )}

      {/* Alerts strip */}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {shown('overdue-alert') && (
<button type="button" onClick={open('overdueInvoices')} className="flex items-center justify-between gap-2 rounded-[2px] border border-danger-border bg-danger-soft px-3 py-2 text-right transition hover:border-danger dark:bg-danger/30">
          <span className="flex items-center gap-2 text-[11px] font-bold text-danger ">
            <AlertTriangle className="h-4 w-4" />
            {receivables.overdueCount > 0 ? tp('exec-alert-overdue-count','{count} فاتورة متأخرة',{count:commandFormatters.count(receivables.overdueCount)}) : t('exec-alert-overdue-none','لا توجد فواتير متأخرة')}
          </span>
          <span className="tabular-nums text-[11px] font-black text-danger ">{shortMoney(receivables.overdueTotal)}</span>
        </button>
)}
        <button type="button" onClick={open('lowStock')} className="flex items-center justify-between gap-2 rounded-[2px] border border-warning-border bg-warning-soft px-3 py-2 text-right transition hover:border-warning dark:bg-warning/30">
          <span className="flex items-center gap-2 text-[11px] font-bold text-warning ">
            <Package className="h-4 w-4" />
            {inventory.lowStockCount > 0 ? tp('exec-alert-stock-count','{count} صنف عند حد الطلب',{count:commandFormatters.count(inventory.lowStockCount)}) : t('exec-alert-stock-safe','المخزون بمستوى آمن')}
          </span>
          <span className="tabular-nums text-[11px] font-black text-warning ">{commandFormatters.count(inventory.outOfStockCount)} {t('exec-out','نفد')}</span>
        </button>
        {shown('slow-alert') && (
<button type="button" onClick={open('slowMoving')} className="flex items-center justify-between gap-2 rounded-[2px] border border-line bg-surface-muted px-3 py-2 text-right transition hover:border-line-strong dark:bg-primary/50">
          <span className="flex items-center gap-2 text-[11px] font-bold text-ink ">
            <TrendingDown className="h-4 w-4" />
            {data.slowMoving.length > 0 ? tp('exec-alert-slow-count','{count} صنف راكد',{count:commandFormatters.count(data.slowMoving.length)}) : t('exec-alert-slow-none','لا توجد أصناف راكدة')}
          </span>
          <span className="tabular-nums text-[11px] font-black text-ink ">{shortMoney(slowMovingValue)}</span>
        </button>
)}
      </div>

      {/* Financial KPIs */}
      <section aria-labelledby="command-financial-heading">
        <div className="mb-2 flex items-center justify-between gap-2">
          <h2 id="command-financial-heading" className="text-[12px] font-extrabold text-[#1b1b1b] dark:text-[#f0f0f0]">{t('financial-heading','المؤشرات المالية')}</h2>
          <span className="text-[10px] font-semibold text-[#767676] dark:text-[#a6a6a6]">{t('exec-financial-subtitle','كل رقم قابل للضغط لعرض السجلات المكوّنة له',(name)=>`كل رقم قابل للضغط لعرض سجلات ${name} المكوّنة له`)}</span>
        </div>
        <div className="grid min-w-0 grid-cols-1 gap-2 min-[420px]:grid-cols-2 sm:grid-cols-3 xl:grid-cols-6">
          <CommandKpiCard
            label={t('kpi-sales-today','مبيعات اليوم')}
            value={commandFormatters.money(sales.today)}
            hint={tp('exec-kpi-sales-today-hint','{count} فاتورة اليوم',{count:commandFormatters.count(sales.todayInvoiceCount)})}
            icon={ShoppingCart}
            tone="info"
            onClick={open('salesToday')}
          />
          <CommandKpiCard
            label={t('kpi-sales-period','مبيعات الفترة')}
            value={commandFormatters.money(sales.net)}
            hint={tp('exec-kpi-sales-period-hint','{count} فاتورة · صافي بعد المرتجعات',{count:commandFormatters.count(sales.invoiceCount)})}
            icon={TrendingUp}
            tone="default"
            change={salesChange}
            onClick={open('salesMonth')}
          />
          <CommandKpiCard
            label={t('kpi-profit','صافي الربح الفعلي')}
            value={commandFormatters.money(profit.net)}
            hint={tp(profit.source === 'ledger' ? 'exec-kpi-profit-hint-ledger' : 'exec-kpi-profit-hint-est', profit.source === 'ledger' ? 'هامش {pct}% · من القيود المرحلة' : 'هامش {pct}% · تقديري',{pct:profit.margin.toLocaleString('ar-EG', { maximumFractionDigits: 1 })})}
            icon={CircleDollarSign}
            tone={profit.net < 0 ? 'negative' : 'positive'}
            change={profitChange}
            onClick={open('profit')}
          />
          <CommandKpiCard
            label={t('kpi-expenses','إجمالي المصروفات')}
            value={commandFormatters.money(expenses.total)}
            hint={tp('exec-kpi-expenses-hint','{count} حركة · اليوم {amount}',{count:commandFormatters.count(expenses.count),amount:shortMoney(expenses.today)})}
            icon={ReceiptText}
            tone="warning"
            change={expenseChange}
            onClick={open('expenses')}
          />
          <CommandKpiCard
            label={t('kpi-collections','إجمالي التحصيلات')}
            value={commandFormatters.money(collections.total)}
            hint={tp('exec-kpi-collections-hint','{count} حركة تحصيل',{count:commandFormatters.count(collections.count)})}
            icon={Banknote}
            tone="positive"
            change={collectionChange}
            onClick={open('collections')}
          />
          {shown('kpi-receivables') && (
<CommandKpiCard
            label={t('kpi-receivables','المديونيات المستحقة')}
            value={commandFormatters.money(receivables.total)}
            hint={tp('exec-kpi-receivables-hint','{count} فاتورة متأخرة · {amount}',{count:commandFormatters.count(receivables.overdueCount),amount:shortMoney(receivables.overdueTotal)})}
            icon={Wallet}
            tone={receivables.overdueCount > 0 ? 'warning' : 'default'}
            onClick={open('receivables')}
          />
)}
        </div>
      </section>

      {/* Comparison */}
      <Panel
        title={t('exec-compare-title','مقارنة بالفترة السابقة',(name)=>`مقارنة ${name} بالفترة السابقة`)}
        subtitle={`${data.period.label} مقابل ${data.period.previousLabel}`}
        actionLabel={t('exec-compare-action','تفاصيل المقارنة',(name)=>`تفاصيل مقارنة ${name}`)}
        onAction={open('comparison')}
      >
        <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
          {[
            { label: t('exec-cmp-sales','المبيعات'), current: comparison.current.sales, previous: comparison.previous.sales, change: salesChange },
            { label: t('exec-cmp-profit','صافي الربح'), current: comparison.current.profit, previous: comparison.previous.profit, change: profitChange },
            { label: t('exec-cmp-expenses','المصروفات'), current: comparison.current.expenses, previous: comparison.previous.expenses, change: expenseChange },
            { label: t('exec-cmp-collections','التحصيلات'), current: comparison.current.collections, previous: comparison.previous.collections, change: collectionChange },
          ].map((item) => (
            <button
              key={item.label}
              type="button"
              onClick={open('comparison')}
              className="min-w-0 rounded-[2px] border border-[#e5e5e5] bg-[#fafafa] p-2.5 text-right transition hover:border-[#0078d4] dark:border-[#3d3d3d] dark:bg-[#303030]"
            >
              <div className="flex items-center justify-between gap-1">
                <span className="truncate text-[10px] font-semibold text-[#4d4d4d] dark:text-[#c8c8c8]">{item.label}</span>
                {item.change !== null && (
                  <span className={`flex items-center gap-0.5 text-[10px] font-black ${item.change >= 0 ? 'text-[#107c10] dark:text-[#7bd67b]' : 'text-[#c42b1c] dark:text-[#ff9a91]'}`}>
                    {item.change >= 0 ? <ArrowUpRight className="h-3 w-3" /> : <ArrowDownRight className="h-3 w-3" />}
                    {Math.abs(item.change).toLocaleString('ar-EG', { maximumFractionDigits: 1 })}%
                  </span>
                )}
              </div>
              <div className="mt-1 truncate text-[13px] font-black tabular-nums text-[#1b1b1b] dark:text-[#f0f0f0]">{commandFormatters.money(item.current)}</div>
              <div className="mt-0.5 truncate text-[9px] text-[#767676] dark:text-[#a6a6a6]">{t('exec-previous','السابق:')} {commandFormatters.money(item.previous)}</div>
            </button>
          ))}
        </div>
      </Panel>

      {/* Liquidity & inventory KPIs */}
      <section aria-labelledby="command-operations-heading">
        <div className="mb-2 flex items-center justify-between gap-2">
          <h2 id="command-operations-heading" className="text-[12px] font-extrabold text-[#1b1b1b] dark:text-[#f0f0f0]">{t('ops-heading','السيولة والمخزون والتشغيل')}</h2>
          <span className="text-[10px] font-semibold text-[#767676] dark:text-[#a6a6a6]">{t('exec-ops-subtitle','أرصدة لحظية وقيم مخزون حالية',(name)=>`أرصدة لحظية وقيم مخزون ${name} الحالية`)}</span>
        </div>
        <div className="grid min-w-0 grid-cols-1 gap-2 min-[420px]:grid-cols-2 sm:grid-cols-3 xl:grid-cols-6">
          <CommandKpiCard
            label={t('exec-kpi-cash','أرصدة الخزائن والبنوك',(name)=>`أرصدة خزائن ${name} وبنوكه`)}
            value={commandFormatters.money(liquidity.total)}
            hint={tp('exec-kpi-cash-hint','نقدية {cash} · بنوك {bank}',{cash:shortMoney(liquidity.cashTotal),bank:shortMoney(liquidity.bankTotal)})}
            icon={Landmark}
            tone="info"
            onClick={open('cashBalance')}
          />
          <CommandKpiCard
            label={t('kpi-inventory','قيمة المخزون الحالية')}
            value={commandFormatters.money(inventory.costValue)}
            hint={tp('exec-kpi-inventory-hint','{count} صنف · {qty} وحدة',{count:commandFormatters.count(inventory.productCount),qty:commandFormatters.numberAr(inventory.totalQuantity)})}
            icon={Boxes}
            tone="default"
            onClick={open('inventoryValue')}
          />
          <CommandKpiCard
            label={t('exec-kpi-netcash','صافي التدفق النقدي',(name)=>`صافي التدفق النقدي — ${name}`)}
            value={commandFormatters.money(cashFlow.net)}
            hint={`داخل ${shortMoney(cashFlow.inflow)} · خارج ${shortMoney(cashFlow.outflow)}`}
            icon={ArrowLeftRight}
            tone={cashFlow.net < 0 ? 'negative' : 'positive'}
            onClick={open('cashFlow')}
          />
          <CommandKpiCard
            label={t('kpi-purchases','المشتريات')}
            value={commandFormatters.money(sales.purchases)}
            hint={tp('exec-kpi-purchases-hint','{count} فاتورة توريد',{count:commandFormatters.count(sales.purchaseCount)})}
            icon={ShoppingBag}
            tone="warning"
            onClick={open('purchases')}
          />
          <CommandKpiCard
            label={t('kpi-low-stock','نواقص المخزون')}
            value={`${commandFormatters.count(inventory.lowStockCount)} صنف`}
            hint={tp('exec-kpi-lowstock-hint','{count} صنف نفد من المخزن',{count:commandFormatters.count(inventory.outOfStockCount)})}
            icon={AlertTriangle}
            tone={inventory.lowStockCount > 0 ? 'negative' : 'positive'}
            onClick={open('lowStock')}
          />
          <CommandKpiCard
            label={t('kpi-slow','الأصناف الراكدة')}
            value={`${commandFormatters.count(data.slowMoving.length)} صنف`}
            hint={tp('exec-kpi-slow-hint','قيمة {amount} بدون بيع ٦٠ يومًا',{amount:shortMoney(slowMovingValue)})}
            icon={TrendingDown}
            tone={data.slowMoving.length > 0 ? 'warning' : 'positive'}
            onClick={open('slowMoving')}
          />
        </div>
      </section>

      {/* Manufacturing KPIs — only when the module is enabled and visible to the actor */}
      {data.manufacturing && shown('manufacturing-section') && (
        <section aria-labelledby="command-manufacturing-heading">
          <div className="mb-2 flex items-center justify-between gap-2">
            <h2 id="command-manufacturing-heading" className="text-[12px] font-extrabold text-[#1b1b1b] dark:text-[#f0f0f0]">{t('mfg-heading','التصنيع')}</h2>
            <span className="text-[10px] font-semibold text-[#767676] dark:text-[#a6a6a6]">{t('exec-mfg-subtitle','أوامر الإنتاج والنواقص')}</span>
          </div>
          <div className="grid min-w-0 grid-cols-1 gap-2 min-[420px]:grid-cols-2 sm:grid-cols-3 xl:grid-cols-5">
            <CommandKpiCard
              label={t('exec-mfg-active','أوامر إنتاج نشطة')}
              value={commandFormatters.count(data.manufacturing.activeOrders)}
              hint={tp('exec-mfg-active-hint','{count} قيد التنفيذ',{count:commandFormatters.count(data.manufacturing.inProgressOrders)})}
              icon={Factory}
              tone="info"
              onClick={open('manufacturing')}
            />
            <CommandKpiCard
              label={t('exec-mfg-done','أُنجزت في الفترة')}
              value={commandFormatters.count(data.manufacturing.completedInPeriod)}
              hint={tp('exec-mfg-done-hint','{count} وحدة',{count:commandFormatters.numberAr(data.manufacturing.completedQuantity)})}
              icon={Package}
              tone="positive"
              onClick={open('manufacturing')}
            />
            <CommandKpiCard
              label={t('exec-mfg-wip','قيمة WIP (مواد)')}
              value={shortMoney(data.manufacturing.wipMaterialCost)}
              hint={tp('exec-mfg-wip-hint','{count} أمر قيد التجهيز',{count:commandFormatters.count(data.manufacturing.wipOrders)})}
              icon={Boxes}
              tone="default"
              onClick={open('manufacturing')}
            />
            <CommandKpiCard
              label={t('exec-mfg-shortages','نواقص مواد الإنتاج')}
              value={commandFormatters.count(data.manufacturing.materialShortages)}
              hint={t('exec-mfg-shortages-hint','عناصر مطلوبة غير متوفرة في المخزون')}
              icon={AlertTriangle}
              tone={data.manufacturing.materialShortages > 0 ? 'negative' : 'positive'}
              onClick={open('manufacturing')}
            />
            <CommandKpiCard
              label={t('exec-mfg-bom','مكوّنات BOM حرجة')}
              value={commandFormatters.count(data.manufacturing.bomStockAlerts)}
              hint={t('exec-mfg-bom-hint','مكوّنات نشطة تحت حد الطلب')}
              icon={AlertTriangle}
              tone={data.manufacturing.bomStockAlerts > 0 ? 'warning' : 'positive'}
              onClick={open('manufacturing')}
            />
            <CommandKpiCard
              label={t('exec-mfg-target','الإنتاج: مستهدف / فعلي')}
              value={data.manufacturing.targetQty ? `${commandFormatters.numberAr(data.manufacturing.producedQty ?? 0)} / ${commandFormatters.numberAr(data.manufacturing.targetQty)}` : '—'}
              hint={data.manufacturing.targetQty
                ? tp('exec-mfg-target-hint-ok','تحقيق {pct}% — سليم {qty}',{pct:String(Math.round(((data.manufacturing.producedQty ?? 0) / (data.manufacturing.targetQty || 1)) * 100)),qty:commandFormatters.numberAr(data.manufacturing.goodQty ?? 0)})
                : t('exec-mfg-target-hint-empty','لا توجد سجلات ورديات في الفترة')}
              icon={Target}
              tone={data.manufacturing.targetQty && (data.manufacturing.producedQty ?? 0) >= (data.manufacturing.targetQty || 1) ? 'positive' : 'info'}
              onClick={open('manufacturing')}
            />
            <CommandKpiCard
              label={t('exec-mfg-scrap','نسبة الهالك')}
              value={data.manufacturing.scrapRate !== undefined ? `${data.manufacturing.scrapRate}%` : '—'}
              hint={tp('exec-mfg-scrap-hint','هالك {scrap} من {produced} منتج',{scrap:commandFormatters.numberAr(data.manufacturing.scrapQty ?? 0),produced:commandFormatters.numberAr(data.manufacturing.producedQty ?? 0)})}
              icon={Gauge}
              tone={(data.manufacturing.scrapRate ?? 0) > 5 ? 'negative' : (data.manufacturing.scrapRate ?? 0) > 0 ? 'warning' : 'positive'}
              onClick={open('manufacturing')}
            />
            <CommandKpiCard
              label={t('exec-mfg-downtime','توقف الماكينات')}
              value={data.manufacturing.downtimeMinutes !== undefined ? `${commandFormatters.numberAr(data.manufacturing.downtimeMinutes ?? 0)} د` : '—'}
              hint={t('exec-mfg-downtime-hint','دقائق التوقف المسجلة في الفترة')}
              icon={Timer}
              tone={(data.manufacturing.downtimeMinutes ?? 0) > 240 ? 'negative' : (data.manufacturing.downtimeMinutes ?? 0) > 0 ? 'warning' : 'positive'}
              onClick={open('manufacturing')}
            />
            <CommandKpiCard
              label={t('exec-mfg-ontime','الالتزام بالمواعيد')}
              value={data.manufacturing.onTimeRate !== undefined && data.manufacturing.onTimeRate !== null ? `${data.manufacturing.onTimeRate}%` : '—'}
              hint={t('exec-mfg-ontime-hint','أوامر مكتملة في موعدها من المكتملة في الفترة')}
              icon={Package}
              tone={(data.manufacturing.onTimeRate ?? 100) >= 90 ? 'positive' : (data.manufacturing.onTimeRate ?? 100) >= 70 ? 'warning' : 'negative'}
              onClick={open('manufacturing')}
            />
          </div>
        </section>
      )}

      {/* Trend & cash position */}
      <div className="grid min-w-0 grid-cols-1 gap-3 lg:grid-cols-3">
        <Panel
          className="lg:col-span-2"
          title={t('trend-title','اتجاه المبيعات والأرباح')}
          subtitle={t('exec-trend-subtitle','المبيعات الحالية مقابل الفترة السابقة، مع الربح اليومي من القيود المرحلة')}
          actionLabel={t('trend-action','فواتير الفترة')}
          onAction={open('salesMonth')}
        >
          {data.trend.length === 0 ? <EmptyLine text={t('exec-trend-empty','لا توجد حركة مبيعات في هذه الفترة')} /> : (
            <div className="h-56 w-full min-w-0" dir="ltr">
              <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 800, height: 224 }}>
                <ComposedChart data={data.trend} margin={{ top: 8, right: 8, left: -10, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--cerami-chart-grid)" />
                  <XAxis dataKey="label" stroke="var(--cerami-muted)" fontSize={10} tickLine={false} minTickGap={12} />
                  <YAxis stroke="var(--cerami-muted)" fontSize={9} tickLine={false} width={52} tickFormatter={(value: number) => shortMoney(value)} />
                  <Tooltip
                    contentStyle={{ backgroundColor: 'var(--cerami-tooltip-surface)', borderColor: 'var(--cerami-tooltip-border)', color: 'var(--cerami-text)', borderRadius: '6px', fontSize: '11px' }}
                    formatter={(value: unknown, name: string) => [commandFormatters.money(Number(value)), name]}
                  />
                  <Legend wrapperStyle={{ fontSize: '10px' }} />
                  <Area isAnimationActive={false} type="monotone" dataKey="sales" name={t('exec-chart-sales','المبيعات')} stroke="var(--win-accent)" strokeWidth={2} fill="var(--win-accent)" fillOpacity={0.12} />
                  <Line isAnimationActive={false} type="monotone" dataKey="previousSales" name={t('exec-chart-prev','الفترة السابقة')} stroke="#a6a6a6" strokeWidth={1.5} strokeDasharray="4 3" dot={false} />
                  <Line isAnimationActive={false} type="monotone" dataKey="profit" name={t('exec-chart-profit','صافي الربح')} stroke="#107c10" strokeWidth={1.5} dot={false} />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          )}
        </Panel>

        <Panel title={t('exec-liquidity-title','السيولة الحالية')} subtitle={t('exec-liquidity-subtitle','أرصدة الخزائن والحسابات البنكية')} actionLabel={t('exec-liquidity-action','كل الأرصدة')} onAction={open('cashBalance')}>
          <div className="space-y-2">
            <div className="rounded-[2px] border border-[#c7e0f4] bg-[#f0f6fc] p-2.5 dark:border-[#0f3550] dark:bg-[#0f3550]/40">
              <div className="flex items-center justify-between text-[10px] font-semibold text-[#005a9e] dark:text-[#8ec8f5]">
                <span>{t('exec-liquidity-total','إجمالي السيولة')}</span>
                <span className="flex items-center gap-1"><Landmark className="h-3 w-3" />{tp('exec-liquidity-accounts','{count} حساب',{count:String(liquidity.cashAccounts.length)})}</span>
              </div>
              <div className="mt-1 text-base font-black tabular-nums text-[#005a9e] dark:text-[#8ec8f5]">{commandFormatters.money(liquidity.total)}</div>
            </div>
            {liquidity.cashAccounts.length === 0 ? <EmptyLine text={t('exec-liquidity-empty','لا توجد خزائن أو حسابات بنكية متاحة')} /> : liquidity.cashAccounts.slice(0, 4).map((account) => (
              <button key={account.id} type="button" onClick={open('cashBalance')} className="flex w-full items-center justify-between gap-2 border-b border-[#f0f0f0] py-1.5 text-right last:border-0 dark:border-[#3d3d3d]">
                <span className="min-w-0">
                  <span className="block truncate text-[11px] font-bold text-[#1b1b1b] dark:text-[#f0f0f0]">{account.name}</span>
                  <span className="block truncate text-[9px] text-[#767676] dark:text-[#a6a6a6]">{account.type === 'cash' ? t('exec-type-cash','خزينة') : t('exec-type-bank','بنك')} · {account.branchName}</span>
                </span>
                <span className={`shrink-0 tabular-nums text-[11px] font-black ${account.balance < 0 ? 'text-[#c42b1c] dark:text-[#ff9a91]' : 'text-[#107c10] dark:text-[#7bd67b]'}`}>
                  {commandFormatters.money(account.balance)}
                </span>
              </button>
            ))}
          </div>
        </Panel>
      </div>

      {/* Branches & employees */}
      <div className="grid min-w-0 grid-cols-1 gap-3 lg:grid-cols-2">
        <Panel title={t('branches-title','أفضل الفروع أداءً')} subtitle={t('exec-branches-subtitle','المبيعات والربح الإجمالي لكل فرع')} actionLabel={t('exec-branches-action','كل الفروع')} onAction={open('branches')}>
          {data.branches.length === 0 ? <EmptyLine text={t('exec-branches-empty','لا توجد فروع متاحة')} /> : (
            <div className="space-y-2">
              {data.branches.slice(0, 5).map((branch) => (
                <button key={branch.branchId} type="button" onClick={open('branches')} className="w-full text-right">
                  <div className="mb-1 flex items-center justify-between gap-2 text-[11px]">
                    <span className="flex min-w-0 items-center gap-1.5 font-bold text-[#1b1b1b] dark:text-[#f0f0f0]"><Building2 className="h-3 w-3 text-[#0078d4]" /><span className="truncate">{branch.name}</span></span>
                    <span className="shrink-0 tabular-nums font-black text-[#0067b8] dark:text-[#8ec8f5]">{commandFormatters.money(branch.sales)}</span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-[#f0f0f0] dark:bg-[#3d3d3d]">
                    <div className="h-full rounded-full bg-[#0078d4]" style={{ width: `${Math.max(2, (branch.sales / maxBranchSales) * 100)}%` }} />
                  </div>
                  <div className="mt-0.5 flex justify-between text-[9px] text-[#767676] dark:text-[#a6a6a6]">
                    <span>{tp('exec-invoices-hint','{count} فاتورة',{count:commandFormatters.count(branch.invoices)})}</span>
                    <span>{t('exec-profit-word','ربح')} {shortMoney(branch.grossProfit)}</span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </Panel>

        {shown('employees-panel') && (
<Panel title={t('employees-title','المبيعات حسب الموظف')} subtitle={t('employees-subtitle','أداء مندوبي وموظفي البيع')} actionLabel={t('exec-employees-action','كل الموظفين')} onAction={open('employees')}>
          {data.employees.length === 0 ? <EmptyLine text={t('empty-employees','لا توجد مبيعات مسجلة على موظفين')} /> : (
            <div className="space-y-2">
              {data.employees.slice(0, 5).map((employee) => (
                <button key={employee.key} type="button" onClick={open('employees')} className="w-full text-right">
                  <div className="mb-1 flex items-center justify-between gap-2 text-[11px]">
                    <span className="flex min-w-0 items-center gap-1.5 font-bold text-[#1b1b1b] dark:text-[#f0f0f0]"><Users className="h-3 w-3 text-[#107c10]" /><span className="truncate">{employee.name}</span></span>
                    <span className="shrink-0 tabular-nums font-black text-[#107c10] dark:text-[#7bd67b]">{commandFormatters.money(employee.sales)}</span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-[#f0f0f0] dark:bg-[#3d3d3d]">
                    <div className="h-full rounded-full bg-[#107c10]" style={{ width: `${Math.max(2, (employee.sales / maxEmployeeSales) * 100)}%` }} />
                  </div>
                  <div className="mt-0.5 flex justify-between text-[9px] text-[#767676] dark:text-[#a6a6a6]">
                    <span>{tp('exec-invoices-hint','{count} فاتورة',{count:commandFormatters.count(employee.invoices)})}</span>
                    <span>{t('exec-profit-word','ربح')} {shortMoney(employee.grossProfit)}</span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </Panel>
)}
      </div>

      {/* Products */}
      <div className="grid min-w-0 grid-cols-1 gap-3 lg:grid-cols-2">
        <Panel title={t('top-products-title','الأصناف الأكثر مبيعًا')} subtitle={t('exec-top-products-subtitle','أعلى الأصناف إيرادًا خلال الفترة')} actionLabel={t('top-products-action','كل الأصناف')} onAction={open('topProducts')}>
          {data.topProducts.length === 0 ? <EmptyLine text={t('empty-top-products','لا توجد مبيعات أصناف في الفترة')} /> : (
            <div className="space-y-1.5">
              {data.topProducts.slice(0, 5).map((product, index) => (
                <button key={product.productId} type="button" onClick={open('topProducts')} className="flex w-full items-center gap-2 border-b border-[#f0f0f0] py-1.5 text-right last:border-0 dark:border-[#3d3d3d]">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#eef6fd] text-[9px] font-black text-[#0067b8] dark:bg-[#0f3550] dark:text-[#8ec8f5]">{index + 1}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[11px] font-bold text-[#1b1b1b] dark:text-[#f0f0f0]">{product.name}</span>
                    <span className="block text-[9px] text-[#767676] dark:text-[#a6a6a6]">{commandFormatters.numberAr(product.quantity)} · {t('exec-profit-word','ربح')} {shortMoney(product.profit)}</span>
                  </span>
                  <span className="shrink-0 tabular-nums text-[11px] font-black text-[#0067b8] dark:text-[#8ec8f5]">{commandFormatters.money(product.revenue)}</span>
                </button>
              ))}
            </div>
          )}
        </Panel>

        {shown('slow-panel') && (
<Panel title={t('exec-slow-title','الأصناف الراكدة')} subtitle={t('exec-slow-subtitle','أصناف لديها رصيد ولم تُبع خلال ٦٠ يومًا')} actionLabel={t('exec-slow-action','كل الأصناف الراكدة')} onAction={open('slowMoving')}>
          {data.slowMoving.length === 0 ? <EmptyLine text={t('exec-slow-empty','لا توجد أصناف راكدة')} /> : (
            <div className="space-y-1.5">
              {data.slowMoving.slice(0, 5).map((product) => (
                <button key={product.productId} type="button" onClick={open('slowMoving')} className="flex w-full items-center gap-2 border-b border-[#f0f0f0] py-1.5 text-right last:border-0 dark:border-[#3d3d3d]">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[2px] bg-warning-soft text-warning dark:bg-warning/40 "><Package className="h-3.5 w-3.5" /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[11px] font-bold text-[#1b1b1b] dark:text-[#f0f0f0]">{product.name}</span>
                    <span className="block text-[9px] text-[#767676] dark:text-[#a6a6a6]">
                      {tp('exec-slow-stock','رصيد {qty}',{qty:commandFormatters.numberAr(product.stockQty)})} · {product.lastSaleDate ? tp('exec-slow-last','آخر بيع {date}',{date:product.lastSaleDate}) : t('exec-slow-never','لم يُبع مطلقًا')}
                    </span>
                  </span>
                  <span className="shrink-0 tabular-nums text-[11px] font-black text-warning ">{commandFormatters.money(product.stockValue)}</span>
                </button>
              ))}
            </div>
          )}
        </Panel>
)}
      </div>

      {/* Cash flow & alerts */}
      <div className="grid min-w-0 grid-cols-1 gap-3 lg:grid-cols-3">
        <Panel className="lg:col-span-2" title={t('exec-cashflow-title','مؤشرات التدفق النقدي')} subtitle={t('exec-cashflow-subtitle','التحصيلات مقابل المصروفات والمدفوعات')} actionLabel={t('exec-cashflow-action','تفاصيل التدفق')} onAction={open('cashFlow')}>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <button type="button" onClick={open('cashInflow')} className="rounded-[2px] border border-success-border bg-success-soft p-2.5 text-right dark:bg-success/30">
              <div className="flex items-center gap-1.5 text-[10px] font-bold text-success "><TrendingUp className="h-3.5 w-3.5" />{t('exec-inflow','التدفق الداخل')}</div>
              <div className="mt-1 truncate text-sm font-black tabular-nums text-success ">{commandFormatters.money(cashFlow.inflow)}</div>
            </button>
            <button type="button" onClick={open('cashOutflow')} className="rounded-[2px] border border-danger-border bg-danger-soft p-2.5 text-right dark:bg-danger/30">
              <div className="flex items-center gap-1.5 text-[10px] font-bold text-danger "><TrendingDown className="h-3.5 w-3.5" />{t('exec-outflow','التدفق الخارج')}</div>
              <div className="mt-1 truncate text-sm font-black tabular-nums text-danger ">{commandFormatters.money(cashFlow.outflow)}</div>
            </button>
            <button type="button" onClick={open('cashFlow')} className={`rounded-[2px] border p-2.5 text-right ${cashFlow.net >= 0 ? 'border-success-border bg-success-soft dark:border-success dark:bg-success/30' : 'border-danger-border bg-danger-soft dark:border-danger dark:bg-danger/30'}`}>
              <div className="flex items-center gap-1.5 text-[10px] font-bold text-[#4d4d4d] dark:text-[#c8c8c8]"><Activity className="h-3.5 w-3.5" />{t('exec-net','الصافي')}</div>
              <div className={`mt-1 truncate text-sm font-black tabular-nums ${cashFlow.net >= 0 ? 'text-success dark:text-success' : 'text-danger dark:text-danger'}`}>{commandFormatters.money(cashFlow.net)}</div>
            </button>
          </div>
          <div className="mt-3 grid grid-cols-1 gap-1.5 sm:grid-cols-3">
            <div className="flex items-center justify-between rounded-[2px] bg-[#fafafa] px-2.5 py-1.5 text-[10px] dark:bg-[#303030]">
              <span className="text-[#4d4d4d] dark:text-[#c8c8c8]">{t('exec-expenses-label','المصروفات')}</span>
              <span className="font-bold tabular-nums text-[#9d5d00] dark:text-[#f0bb63]">{shortMoney(cashFlow.expenses)}</span>
            </div>
            <div className="flex items-center justify-between rounded-[2px] bg-[#fafafa] px-2.5 py-1.5 text-[10px] dark:bg-[#303030]">
              <span className="text-[#4d4d4d] dark:text-[#c8c8c8]">{t('exec-purchases-paid-label','مدفوعات التوريد')}</span>
              <span className="font-bold tabular-nums text-[#9d5d00] dark:text-[#f0bb63]">{shortMoney(cashFlow.purchasesPaid)}</span>
            </div>
            <div className="flex items-center justify-between rounded-[2px] bg-[#fafafa] px-2.5 py-1.5 text-[10px] dark:bg-[#303030]">
              <span className="text-[#4d4d4d] dark:text-[#c8c8c8]">{t('exec-supplier-payments','سداد موردين سابق')}</span>
              <span className="font-bold tabular-nums text-[#9d5d00] dark:text-[#f0bb63]">{shortMoney(cashFlow.supplierPayments)}</span>
            </div>
          </div>
        </Panel>

        <Panel title={t('alerts-title','تنبيهات تحتاج متابعة')} subtitle={t('exec-alerts-subtitle','فواتير متأخرة ونواقص مخزون')} actionLabel={t('exec-alerts-action','كل التنبيهات')} onAction={open('overdueInvoices')}>
          <div className="space-y-2">
            <div>
              <div className="mb-1 flex items-center justify-between text-[10px] font-bold text-danger ">
                <span>{t('exec-overdue-label','فواتير متأخرة')}</span>
                <span>{commandFormatters.count(receivables.overdueCount)}</span>
              </div>
              {data.alerts.overdueInvoices.length === 0 ? (
                <p className="text-[10px] text-[#767676] dark:text-[#a6a6a6]">{t('exec-overdue-empty','لا توجد فواتير متأخرة.')}</p>
              ) : data.alerts.overdueInvoices.slice(0, 3).map((invoice) => (
                <button key={invoice.id} type="button" onClick={open('overdueInvoices')} className="flex w-full items-center justify-between gap-2 border-b border-[#f0f0f0] py-1 text-right last:border-0 dark:border-[#3d3d3d]">
                  <span className="min-w-0">
                    <span className="block truncate text-[10px] font-bold text-[#1b1b1b] dark:text-[#f0f0f0]">{invoice.invoiceNumber} · {invoice.customer}</span>
                    <span className="block text-[9px] text-danger ">{tp('exec-overdue-days','متأخرة {days} يوم',{days:commandFormatters.count(invoice.daysOverdue)})}</span>
                  </span>
                  <span className="shrink-0 tabular-nums text-[10px] font-black text-danger ">{shortMoney(invoice.remaining)}</span>
                </button>
              ))}
            </div>
            <div className="border-t border-[#d9d9d9] pt-2 dark:border-[#3d3d3d]">
              <div className="mb-1 flex items-center justify-between text-[10px] font-bold text-warning ">
                <span>{t('exec-lowstock-label','نواقص المخزون')}</span>
                <span>{commandFormatters.count(inventory.lowStockCount)}</span>
              </div>
              {data.alerts.lowStock.length === 0 ? (
                <p className="text-[10px] text-[#767676] dark:text-[#a6a6a6]">{t('exec-lowstock-empty','المخزون بمستوى آمن.')}</p>
              ) : data.alerts.lowStock.slice(0, 3).map((item) => (
                <button key={`${item.productId}-${item.warehouse}`} type="button" onClick={open('lowStock')} className="flex w-full items-center justify-between gap-2 border-b border-[#f0f0f0] py-1 text-right last:border-0 dark:border-[#3d3d3d]">
                  <span className="min-w-0">
                    <span className="block truncate text-[10px] font-bold text-[#1b1b1b] dark:text-[#f0f0f0]">{item.name}</span>
                    <span className="block truncate text-[9px] text-[#767676] dark:text-[#a6a6a6]">{item.warehouse}</span>
                  </span>
                  <span className={`shrink-0 tabular-nums text-[10px] font-black ${item.quantity <= 0 ? 'text-danger dark:text-danger' : 'text-warning dark:text-warning'}`}>
                    {item.quantity <= 0 ? t('exec-out','نفد') : `${commandFormatters.numberAr(item.quantity)} / ${commandFormatters.numberAr(item.minLevel)}`}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </Panel>
      </div>

      <DrilldownModal
        open={drilldownKey !== null}
        result={drilldown}
        loading={drilldownLoading}
        error={drilldownError}
        onClose={closeDrilldown}
        onRetry={() => { if (drilldownKey) void openDrilldown(drilldownKey); }}
      />
    </div>
  );
};

export default ExecutiveCommandCenter;
