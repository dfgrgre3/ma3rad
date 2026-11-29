import React, { useEffect, useMemo, useState } from 'react';
import { useDashboardRefresh } from '../../../contexts/DashboardRefreshContext';
import { useDashboardEmbed } from '../../../contexts/DashboardEmbedContext';
import { Link } from 'react-router-dom';
import { Activity, AlertTriangle, ArrowDownRight, ArrowUpRight, Banknote, CalendarDays, FileSpreadsheet, FileText, Package, ShoppingCart, Target, TrendingDown, TrendingUp, Users } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { ActivityGate } from '../../../components/ui/ActivityGate';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AnalyticsService } from '../../../services/domains/reports/AnalyticsService';
import { BranchAccessService } from '../../../services/domains/auth/BranchAccessService';
import { usePermission } from '../../../hooks/domains/auth/usePermission';
import { useBusinessTerm } from '../../../hooks/domains/config/useBusinessTerm';
import { formatProductQuantity } from '../../../utils/products/productUnits';
import { exportToExcel } from '../../../utils/export/export';
import { useToast } from '../../../components/ui/Toast';

type Summary = { count: number; revenue: number; collected: number; outstanding: number; profit: number };
type ProductRow = { productName: string; quantity: number; revenue: number; productType: 'CERAMIC' | 'GENERAL'; baseUnit: string; customUnit?: string };
type CustomerRow = { name: string; count: number; revenue: number };
type RepRow = { name: string; monthlyTarget: number; proratedTarget: number; sales: number; achievement: number | null };
type OverdueOrder = { id: string; orderNumber: string; customerName: string; expectedDeliveryDate: string; total: number };

const money = (value: number) => new Intl.NumberFormat('ar-EG', { style: 'currency', currency: 'EGP', maximumFractionDigits: 0 }).format(value || 0);
const branchAccess = new BranchAccessService();

export const SalesAnalyticsPage: React.FC = () => {
  const refreshCtx = useDashboardRefresh();
  const embedded = useDashboardEmbed();
  const can = usePermission();
  // الصفحة تُدمج داخل لوحة المعلومات، لذا تفحص صلاحيتها بنفسها لا صلاحية المسار الأب.
  const canView = can('sales.analytics.view') || can('sales.view');
  const canOpenPos = can('sales.pos.view');
  const toast = useToast();
  const newInvoiceLabel = useBusinessTerm('actions.newInvoice');
  const db = DatabaseManager.getInstance();
  const [period, setPeriod] = useState<'today' | '7days' | '30days' | 'all'>('30days');
  const [refresh, setRefresh] = useState(0);
  const range = useMemo(() => {
    const to = new Date();
    const from = new Date(to);
    if (period === 'today') from.setHours(0, 0, 0, 0);
    if (period === '7days') from.setDate(from.getDate() - 6);
    if (period === '30days') from.setDate(from.getDate() - 29);
    const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    return { from: period === 'all' ? '' : iso(from), to: iso(to) };
  }, [period]);
  const [data, setData] = useState<{ summary: Summary; products: ProductRow[]; customers: CustomerRow[]; daily: { day: string; revenue: number; count: number }[]; prevRevenue: number | null; reps: RepRow[]; overdue: OverdueOrder[] }>({
    summary: { count: 0, revenue: 0, collected: 0, outstanding: 0, profit: 0 },
    products: [],
    customers: [],
    daily: [],
    prevRevenue: null,
    reps: [],
    overdue: [],
  });
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const scope = branchAccess.sqlScope(
        'si.branch_id',
        '(SELECT w.branch_id FROM warehouses w WHERE w.id = si.warehouse_id)'
      );
      const where = `WHERE si.invoice_status = 'COMPLETED' ${range.from ? 'AND date(si.date) >= date(?)' : ''} AND date(si.date) <= date(?) AND ${scope.clause}`;
      const params = [...(range.from ? [range.from] : []), range.to, ...scope.params];
      const financials = (await db.queryAsync<{ count: number; collected: number; outstanding: number }>(`
        SELECT COUNT(*) count, COALESCE(SUM(si.paid_amount),0) collected,
          COALESCE(SUM(si.remaining_amount),0) outstanding
        FROM sales_invoices si ${where}
      `, params))[0] || { count: 0, collected: 0, outstanding: 0 };
      const returnSettlements = (await db.queryAsync<{ refunded: number; credited: number }>(`
        SELECT COALESCE(SUM(sr.refunded_amount),0) refunded,
          COALESCE(SUM(sr.remaining_to_balance),0) credited
        FROM sales_returns sr JOIN sales_invoices si ON si.id=sr.original_invoice_id
        WHERE sr.date >= ? AND sr.date <= ? AND si.invoice_status='COMPLETED' AND ${scope.clause}
      `, [range.from || '0001-01-01', range.to, ...scope.params]))[0] || { refunded: 0, credited: 0 };
      const analytics = await new AnalyticsService().getSalesAnalytics(range.from || '0001-01-01', range.to);
      const productIds = analytics.topProducts.map((product) => product.productId);
      const productMeta = productIds.length
        ? await db.queryAsync<{ productId: string; productType: 'CERAMIC' | 'GENERAL'; baseUnit: string; customUnit?: string }>(
            `SELECT id AS productId, product_type AS productType, base_unit AS baseUnit, custom_unit AS customUnit FROM products WHERE id IN (${productIds.map(() => '?').join(',')})`,
            productIds
          )
        : [];
      const metaById = new Map(productMeta.map((product) => [product.productId, product]));
      const summary: Summary = {
        count: financials.count,
        revenue: analytics.totalSales,
        collected: Number(financials.collected) - Number(returnSettlements.refunded),
        outstanding: Number(financials.outstanding) - Number(returnSettlements.credited),
        profit: analytics.totalProfit,
      };
      const products: ProductRow[] = analytics.topProducts.map((product) => ({
        ...product,
        productType: metaById.get(product.productId)?.productType || 'GENERAL',
        baseUnit: metaById.get(product.productId)?.baseUnit || 'UNIT',
        customUnit: metaById.get(product.productId)?.customUnit,
      }));
      const customers: CustomerRow[] = analytics.topCustomers.map((customer) => ({
        name: customer.customerName,
        count: customer.orderCount,
        revenue: customer.totalSpent,
      }));
      const daily = analytics.salesByDay.slice(-7).map((entry) => ({
        day: entry.date,
        revenue: entry.amount,
        count: entry.count,
      }));

      // Comparison with the previous period of equal length.
      let prevRevenue: number | null = null;
      if (range.from) {
        const fromTime = new Date(`${range.from}T00:00:00`).getTime();
        const toTime = new Date(`${range.to}T00:00:00`).getTime();
        const days = Math.max(1, Math.round((toTime - fromTime) / 86400000) + 1);
        const prevTo = new Date(fromTime - 86400000);
        const prevFrom = new Date(prevTo.getTime() - (days - 1) * 86400000);
        const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        const prevParams = [iso(prevFrom), iso(prevTo), ...scope.params];
        const prevRow = (await db.queryAsync<{ revenue: number }>(`
          SELECT COALESCE(SUM(si.total_amount),0) / 100.0 AS revenue
          FROM sales_invoices si ${where}
        `, prevParams))[0];
        prevRevenue = Number(prevRow?.revenue || 0);
      }

      // Sales rep performance vs prorated monthly target.
      const daysInRange = range.from
        ? Math.max(1, Math.round((new Date(`${range.to}T00:00:00`).getTime() - new Date(`${range.from}T00:00:00`).getTime()) / 86400000) + 1)
        : 30;
      const repRows = await db.queryAsync<{ name: string; monthlyTarget: number; sales: number }>(`
        SELECT COALESCE(e.name, e.full_name, '—') AS name,
          e.monthly_target / 100.0 AS monthlyTarget,
          COALESCE(SUM(CASE WHEN si.date BETWEEN ? AND ? THEN si.total_amount ELSE 0 END), 0) / 100.0 AS sales
        FROM employees e
        LEFT JOIN sales_invoices si ON si.invoice_status != 'VOID'
          AND COALESCE(si.sales_rep_id,
               (SELECT o.sales_rep_id FROM orders o WHERE o.id = si.order_id)) = e.id
        WHERE e.is_sales_rep = 1 AND e.is_active = 1
        GROUP BY e.id
        ORDER BY sales DESC
      `, [range.from || '0001-01-01', range.to]);
      const reps: RepRow[] = repRows.map((row) => {
        const proratedTarget = Number(row.monthlyTarget || 0) * daysInRange / 30;
        const sales = Number(row.sales || 0);
        return {
          name: row.name,
          monthlyTarget: Number(row.monthlyTarget || 0),
          proratedTarget: Math.round(proratedTarget * 100) / 100,
          sales,
          achievement: proratedTarget > 0 ? Math.round((sales / proratedTarget) * 100) : null,
        };
      });

      // Orders past their promised delivery date and not yet completed/cancelled.
      const orderScope = branchAccess.sqlScope('o.branch_id');
      const overdueRows = await db.queryAsync<OverdueOrder>(`
        SELECT o.id, o.order_number AS orderNumber, COALESCE(c.name, '—') AS customerName,
          o.expected_delivery_date AS expectedDeliveryDate, o.total_amount / 100.0 AS total
        FROM orders o
        LEFT JOIN customers c ON c.id = o.customer_id
        WHERE o.expected_delivery_date IS NOT NULL AND o.expected_delivery_date < date('now')
          AND o.status NOT IN ('COMPLETED', 'CANCELLED')
          AND ${orderScope.clause}
        ORDER BY o.expected_delivery_date ASC
        LIMIT 8
      `, orderScope.params);

      if (!cancelled) setData({ summary, products, customers, daily, prevRevenue, reps, overdue: overdueRows });
    })().catch((error) => console.error('Sales analytics load failed:', error));
    return () => { cancelled = true; };
  }, [db, range, refreshCtx?.refreshToken, refresh]);
  const avg = data.summary.count ? data.summary.revenue / data.summary.count : 0;
  const maxDaily = Math.max(1, ...data.daily.map(x => Number(x.revenue)));
  const revenueDelta = data.prevRevenue && data.prevRevenue > 0
    ? Math.round(((data.summary.revenue - data.prevRevenue) / data.prevRevenue) * 100)
    : null;

  const doExport = () => {
    try {
      exportToExcel({
        title: 'لوحة مؤشرات المبيعات',
        subtitle: `الفترة المحددة: ${period}`,
        columns: [
          { key: 'name', label: 'الصنف' },
          { key: 'quantity', label: 'الكمية' },
          { key: 'revenue', label: 'الإيراد' },
        ],
        rows: data.products.map((p) => ({ name: p.productName, quantity: p.quantity, revenue: p.revenue })),
        fileName: 'sales-dashboard',
        permission: 'sales.export',
        kpis: [
          { label: 'إجمالي المبيعات', value: money(data.summary.revenue) },
          { label: 'المحصّل', value: money(data.summary.collected) },
          { label: 'المستحق', value: money(data.summary.outstanding) },
          { label: 'الربح', value: money(data.summary.profit) },
        ],
        sheets: [
          {
            name: 'أفضل العملاء',
            columns: [
              { key: 'name', label: 'العميل' },
              { key: 'count', label: 'عدد الفواتير' },
              { key: 'revenue', label: 'الإيراد' },
            ],
            rows: data.customers.map((c) => ({ name: c.name, count: c.count, revenue: c.revenue })),
          },
          {
            name: 'أداء المندوبين',
            columns: [
              { key: 'name', label: 'المندوب' },
              { key: 'sales', label: 'المبيعات' },
              { key: 'target', label: 'المستهدف' },
              { key: 'achievement', label: 'نسبة التحقيق %' },
            ],
            rows: data.reps.map((r) => ({ name: r.name, sales: r.sales, target: r.proratedTarget, achievement: r.achievement ?? '—' })),
          },
          {
            name: 'طلبات متأخرة',
            columns: [
              { key: 'orderNumber', label: 'رقم الطلب' },
              { key: 'customerName', label: 'العميل' },
              { key: 'expectedDeliveryDate', label: 'موعد التسليم' },
              { key: 'total', label: 'الإجمالي' },
            ],
            rows: data.overdue.map((o) => ({ orderNumber: o.orderNumber, customerName: o.customerName, expectedDeliveryDate: o.expectedDeliveryDate, total: o.total })),
          },
        ],
      });
    } catch (error: any) {
      toast.error(error?.message || 'تعذر تصدير البيانات.');
    }
  };

  const quickActions = <>
    <Link to="/quotations" className="rounded-xl border border-line bg-surface px-4 py-2.5 text-sm font-bold text-ink hover:bg-surface-muted flex items-center gap-1.5"><FileText size={15} /> عرض سعر</Link>
    <Link to="/orders" className="rounded-xl border border-line bg-surface px-4 py-2.5 text-sm font-bold text-ink hover:bg-surface-muted flex items-center gap-1.5"><Package size={15} /> طلب بيع</Link>
    <Link to="/reports?tab=sales" className="rounded-xl border border-line bg-surface px-4 py-2.5 text-sm font-bold text-ink hover:bg-surface-muted flex items-center gap-1.5"><Activity size={15} /> التقارير</Link>
    <button onClick={doExport} className="rounded-xl border border-line bg-surface px-4 py-2.5 text-sm font-bold text-ink hover:bg-surface-muted flex items-center gap-1.5"><FileSpreadsheet size={15} /> تصدير</button>
  </>;

  const cards: { label: string; value: string; note: string; icon: React.ElementType; tone: string; delta?: number | null }[] = [
    { label: 'إجمالي المبيعات', value: money(data.summary.revenue), note: `${data.summary.count} فاتورة`, icon: ShoppingCart, tone: 'emerald', delta: revenueDelta },
    { label: 'المبالغ المحصلة', value: money(data.summary.collected), note: `${data.summary.revenue ? Math.round(data.summary.collected / data.summary.revenue * 100) : 0}% من المبيعات`, icon: Banknote, tone: 'sky' },
    { label: 'المبالغ المستحقة', value: money(data.summary.outstanding), note: 'رصيد الفواتير الآجلة', icon: ArrowDownRight, tone: 'amber' },
    { label: 'مجمل الربح', value: money(data.summary.profit), note: `متوسط الفاتورة ${money(avg)}`, icon: ArrowUpRight, tone: 'violet' },
  ];

  const toneClasses: Record<string, string> = {
    emerald: 'bg-success-soft text-success',
    sky: 'bg-accent-soft text-primary',
    amber: 'bg-warning-soft text-warning',
    violet: 'bg-accent-soft text-primary',
  };

  if (!canView) {
    return <div className="p-8 text-center text-muted">ليس لديك صلاحية عرض تحليلات المبيعات.</div>;
  }

  return <main className="erp-page">
    <div className="w-full space-y-6">
      {embedded ? (
        <div className="flex flex-wrap items-center justify-end gap-2">
          {quickActions}
          {canOpenPos && <ActivityGate element="pos-checkout"><Link to="/pos" className="rounded-lg bg-success px-3 py-1.5 text-xs font-extrabold text-white hover:bg-success">{newInvoiceLabel}</Link></ActivityGate>}
          <Link to="/sales" className="rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-bold text-ink hover:bg-surface-muted">الفواتير</Link>
        </div>
      ) : (
        <PageHeader
          eyebrow={<span className="flex items-center gap-2"><Activity size={14}/> مركز أداء المبيعات</span>}
          title="كل حركة البيع في مكان واحد"
          description="تابع الإيرادات والتحصيل والربحية والعملاء والأصناف الأعلى أداءً."
          actions={<>
            {quickActions}
            {canOpenPos && <ActivityGate element="pos-checkout"><Link to="/pos" className="rounded-xl bg-success px-4 py-2.5 text-sm font-extrabold text-white hover:bg-success">{newInvoiceLabel}</Link></ActivityGate>}
            <Link to="/sales" className="rounded-xl border border-line bg-surface px-4 py-2.5 text-sm font-bold text-ink hover:bg-surface-muted">الفواتير</Link>
          </>}
        />
      )}
      <section className="flex flex-wrap items-center justify-between gap-3"><div className="flex items-center gap-2 text-sm font-bold text-ink-secondary"><CalendarDays size={17}/> الفترة الزمنية</div><div className="flex rounded-xl border border-line bg-surface p-1 shadow-sm">{([['today','اليوم'],['7days','7 أيام'],['30days','30 يومًا'],['all','الكل']] as const).map(([key,label])=><button key={key} onClick={()=>setPeriod(key)} className={`rounded-lg px-3 py-2 text-xs font-bold ${period===key?'bg-primary text-white':'text-muted hover:bg-surface-sunken'}`}>{label}</button>)}</div></section>
      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{cards.map(({label,value,note,icon:Icon,tone,delta})=><article key={label} className="rounded-2xl border border-line bg-surface p-5 shadow-sm"><div className="flex items-start justify-between"><div><p className="text-sm font-semibold text-muted">{label}</p><p className="mt-3 text-2xl font-black text-ink">{value}</p>{delta !== undefined && delta !== null && <p className={`mt-1 flex items-center gap-1 text-[11px] font-bold ${delta >= 0 ? 'text-success' : 'text-danger'}`}>{delta >= 0 ? <TrendingUp size={12}/> : <TrendingDown size={12}/>} {delta >= 0 ? '+' : ''}{delta}% عن الفترة السابقة</p>}</div><span className={`rounded-xl p-3 ${toneClasses[tone]}`}><Icon size={21}/></span></div><p className="mt-3 text-xs text-muted">{note}</p></article>)}</section>
      <section className="grid gap-5 xl:grid-cols-5">
        <article className="rounded-2xl border border-line bg-surface p-5 shadow-sm xl:col-span-3"><div className="mb-6 flex items-center justify-between"><div><h2 className="font-extrabold text-ink">حركة المبيعات اليومية</h2><p className="mt-1 text-xs text-muted">آخر الأيام ضمن الفترة المحددة</p></div><span className="rounded-lg bg-surface-sunken p-2 text-muted"><Activity size={18}/></span></div>{data.daily.length?<div className="space-y-4">{data.daily.map(row=><div key={row.day} className="grid grid-cols-[80px_1fr_auto] items-center gap-3"><span className="text-xs font-bold text-muted">{row.day}</span><div className="h-3 overflow-hidden rounded-full bg-surface-sunken"><div className="h-full rounded-full bg-gradient-to-l from-success to-success" style={{width:`${Math.max(3,Number(row.revenue)/maxDaily*100)}%`}}/></div><span className="min-w-24 text-left text-xs font-extrabold text-ink">{money(Number(row.revenue))}</span></div>)}</div>:<Empty text="لا توجد مبيعات في الفترة المحددة"/>}</article>
        <article className="rounded-2xl border border-line bg-surface p-5 shadow-sm xl:col-span-2"><div className="mb-5 flex items-center gap-2"><Package className="text-success" size={19}/><h2 className="font-extrabold text-ink">الأصناف الأعلى مبيعًا</h2></div>{data.products.length?<div className="space-y-3">{data.products.map((p,i)=><div key={p.productName+i} className="flex items-center gap-3 rounded-xl bg-surface-muted p-3"><span className="flex h-8 w-8 items-center justify-center rounded-lg bg-surface text-xs font-black text-success shadow-sm">{i+1}</span><div className="min-w-0 flex-1"><p className="truncate text-sm font-bold text-ink">{p.productName}</p><p className="mt-1 text-xs text-muted">{formatProductQuantity(Number(p.quantity), p)}</p></div><b className="text-xs text-ink">{money(Number(p.revenue))}</b></div>)}</div>:<Empty text="لا توجد بيانات أصناف"/>}</article>
      </section>
      <section className="grid gap-5 lg:grid-cols-2">
        <article className="rounded-2xl border border-line bg-surface p-5 shadow-sm">
          <div className="mb-5 flex items-center gap-2"><Target className="text-primary" size={19}/><h2 className="font-extrabold text-ink">أداء مندوبي المبيعات</h2></div>
          {data.reps.length ? <div className="space-y-3">{data.reps.map((r,i)=><div key={r.name+i} className="rounded-xl bg-surface-muted p-3">
            <div className="flex items-center justify-between text-xs"><span className="font-bold text-ink">{r.name}</span><span className="font-extrabold text-ink">{money(r.sales)}</span></div>
            <div className="mt-2 flex items-center justify-between text-[10px] text-muted"><span>المستهدف {money(r.proratedTarget)}</span>{r.achievement !== null && <span className={`font-bold ${r.achievement >= 100 ? 'text-success' : r.achievement >= 70 ? 'text-warning' : 'text-danger'}`}>{r.achievement}%</span>}</div>
            {r.achievement !== null && <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface-sunken"><div className={`h-full rounded-full ${r.achievement >= 100 ? 'bg-success' : r.achievement >= 70 ? 'bg-warning' : 'bg-danger'}`} style={{width:`${Math.min(100,r.achievement)}%`}}/></div>}
          </div>)}</div> : <Empty text="لا يوجد مندوبو مبيعات مسجلون"/>}
        </article>
        <article className="rounded-2xl border border-line bg-surface p-5 shadow-sm">
          <div className="mb-5 flex items-center gap-2"><AlertTriangle className="text-danger" size={19}/><h2 className="font-extrabold text-ink">طلبات متأخرة عن موعد التسليم</h2></div>
          {data.overdue.length ? <div className="divide-y divide-line-strong">{data.overdue.map((o)=><Link key={o.id} to="/orders" className="flex items-center justify-between gap-3 py-3 hover:bg-surface-muted/60 rounded-lg px-2 -mx-2 transition">
            <div className="min-w-0"><p className="truncate text-sm font-bold text-ink">{o.orderNumber} — {o.customerName}</p><p className="mt-1 text-xs text-danger font-bold">موعد التسليم: {o.expectedDeliveryDate}</p></div>
            <b className="shrink-0 text-sm text-ink">{money(o.total)}</b>
          </Link>)}</div> : <Empty text="لا توجد طلبات متأخرة عن موعد التسليم"/>}
        </article>
      </section>
      <section className="grid gap-5 lg:grid-cols-2"><article className="rounded-2xl border border-line bg-surface p-5 shadow-sm"><div className="mb-5 flex items-center gap-2"><Users className="text-primary" size={19}/><h2 className="font-extrabold text-ink">أفضل العملاء</h2></div>{data.customers.length?<div className="divide-y divide-line-strong">{data.customers.map((c,i)=><div key={c.name+i} className="flex items-center justify-between py-3"><div><p className="text-sm font-bold text-ink">{c.name}</p><p className="mt-1 text-xs text-muted">{c.count} فاتورة</p></div><b className="text-sm text-ink">{money(Number(c.revenue))}</b></div>)}</div>:<Empty text="لا يوجد عملاء في الفترة المحددة"/>}</article><article className="rounded-2xl border border-line bg-surface p-5 shadow-sm"><div className="mb-5 flex items-center gap-2"><FileText className="text-primary" size={19}/><h2 className="font-extrabold text-ink">مؤشرات التحصيل</h2></div><div className="space-y-4"><div className="flex justify-between text-sm"><span className="text-muted">نسبة التحصيل</span><b className="text-ink">{data.summary.revenue?Math.round(data.summary.collected/data.summary.revenue*100):0}%</b></div><div className="h-3 overflow-hidden rounded-full bg-surface-sunken"><div className="h-full rounded-full bg-primary" style={{width:`${Math.min(100,data.summary.revenue?data.summary.collected/data.summary.revenue*100:0)}%`}}/></div><div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2"><div className="rounded-xl bg-success-soft p-4"><p className="text-xs text-success">تم تحصيله</p><b className="mt-2 block text-lg text-success">{money(data.summary.collected)}</b></div><div className="rounded-xl bg-warning-soft p-4"><p className="text-xs text-warning">متبقي للتحصيل</p><b className="mt-2 block text-lg text-warning">{money(data.summary.outstanding)}</b></div></div><p className="text-xs leading-6 text-muted">متوسط قيمة الفاتورة: <b className="text-ink">{money(avg)}</b> · إجمالي الفواتير: <b className="text-ink">{data.summary.count}</b></p></div></article></section>
      <div className="flex justify-center"><button onClick={()=>setRefresh(x=>x+1)} className="rounded-xl border border-line bg-surface px-4 py-2 text-xs font-bold text-ink-secondary shadow-sm hover:bg-surface-muted">تحديث البيانات</button></div>
    </div>
  </main>;
};

const Empty: React.FC<{text:string}> = ({text}) => <div className="rounded-xl border border-dashed border-line py-10 text-center text-sm text-muted">{text}</div>;
