import React, { useEffect, useMemo, useState } from 'react';
import { BarChart3, TrendingUp, Clock, AlertTriangle, Users } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Card, StatCard } from '../../../components/ui/Card';
import { DataTable, type DataTableColumn } from '../../../components/ui/DataTable';
import { useToast } from '../../../components/ui/Toast';
import { LoadingState } from '../../../components/ui/StateViews';
import { RestaurantReportsService, type RestaurantBranchSales, type RestaurantSalesByHour, type RestaurantSlowItem, type RestaurantTopItem } from '../../../services/domains/restaurant/RestaurantReportsService';
import { RestaurantEngagementService } from '../../../services/domains/restaurant/RestaurantEngagementService';
import { RestaurantDeliveryService } from '../../../services/domains/restaurant/RestaurantDeliveryService';
import type { RestaurantLoyaltyAccount, RestaurantDriverSettlement } from '../../../services/domains/restaurant/types';
import { RestaurantExportBar } from '../shared/RestaurantExportBar';
import { AutoRefreshToggle } from '../shared/AutoRefreshToggle';
import { useAutoRefresh } from '../shared/useAutoRefresh';

const currency = new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 });
const TABS = [
  { key: 'sales', label: 'المبيعات' },
  { key: 'items', label: 'الأصناف' },
  { key: 'kitchen', label: 'المطبخ' },
  { key: 'branches', label: 'الفروع' },
  { key: 'waiters', label: 'النُدُل' },
  { key: 'waste', label: 'الهالك والإلغاء' },
  { key: 'loyalty', label: 'الولاء والسائقين' },
] as const;
type TabKey = typeof TABS[number]['key'];

export const RestaurantReportsPage: React.FC = () => {
  const toast = useToast();
  const reports = useMemo(() => new RestaurantReportsService(), []);
  const engagement = useMemo(() => new RestaurantEngagementService(), []);
  const delivery = useMemo(() => new RestaurantDeliveryService(), []);
  const [tab, setTab] = useState<TabKey>('sales');
  const [loading, setLoading] = useState(true);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [byHour, setByHour] = useState<RestaurantSalesByHour[]>([]);
  const [topItems, setTopItems] = useState<RestaurantTopItem[]>([]);
  const [prepTimes, setPrepTimes] = useState<RestaurantSlowItem[]>([]);
  const [branches, setBranches] = useState<RestaurantBranchSales[]>([]);
  const [waiters, setWaiters] = useState<Array<{ waiterName: string; orders: number; total: number }>>([]);
  const [waste, setWaste] = useState<{ totalOrders: number; billedOrders: number; cancelledOrders: number; voidItems: number; cancellationRate: number } | null>(null);
  const [loyaltyAccounts, setLoyaltyAccounts] = useState<RestaurantLoyaltyAccount[]>([]);
  const [settlements, setSettlements] = useState<RestaurantDriverSettlement[]>([]);

  const load = (silent?: unknown) => {
    if (silent !== true) setLoading(true);
    try {
      const from = dateFrom || undefined;
      const to = dateTo || undefined;
      setByHour(reports.salesByHour(from, to));
      setTopItems(reports.topItems(from, to, 20));
      setPrepTimes(reports.kitchenPrepTimes(from, to));
      setBranches(reports.salesByBranch(from, to));
      setWaiters(reports.salesByWaiter(from, to));
      setWaste(reports.voidAndCancellation(from, to));
      setLoyaltyAccounts(engagement.getLoyaltyAccounts());
      setSettlements(delivery.getDriverSettlements());
    } catch (e: any) {
      toast.error('تعذر تحميل التقارير', e?.message);
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { load(); }, [dateFrom, dateTo]);
  const { autoRefresh, setAutoRefresh } = useAutoRefresh(() => load(true), 30000, false);

  const maxHour = Math.max(1, ...byHour.map((h) => h.total));

  const itemColumns: DataTableColumn<RestaurantTopItem>[] = [
    { key: 'rank', header: '#', render: (_r, i) => i + 1 },
    { key: 'name', header: 'الصنف', render: (r) => <span className="font-medium">{r.productName}</span> },
    { key: 'qty', header: 'الكمية', render: (r) => r.quantity },
    { key: 'orders', header: 'الطلبات', render: (r) => r.orders },
    { key: 'revenue', header: 'الإيراد', render: (r) => currency.format(r.revenue) },
  ];
  const prepColumns: DataTableColumn<RestaurantSlowItem>[] = [
    { key: 'name', header: 'الصنف', render: (r) => r.productName },
    { key: 'avg', header: 'متوسط التحضير (دقيقة)', render: (r) => <span className={r.avgMinutes > 15 ? 'text-danger font-bold' : ''}>{r.avgMinutes}</span> },
    { key: 'count', header: 'عدد المرات', render: (r) => r.count },
  ];
  const branchColumns: DataTableColumn<RestaurantBranchSales>[] = [
    { key: 'name', header: 'الفرع', render: (r) => <span className="font-medium">{r.branchName}</span> },
    { key: 'orders', header: 'الطلبات', render: (r) => r.orders },
    { key: 'total', header: 'الإجمالي', render: (r) => currency.format(r.total) },
  ];
  const waiterColumns: DataTableColumn<{ waiterName: string; orders: number; total: number }>[] = [
    { key: 'name', header: 'النادل', render: (r) => <span className="font-medium">{r.waiterName}</span> },
    { key: 'orders', header: 'الطلبات', render: (r) => r.orders },
    { key: 'total', header: 'الإجمالي', render: (r) => currency.format(r.total) },
  ];

  const exportConfig = (): { columns: Array<{ key: string; label: string; type?: string }>; rows: Array<Record<string, unknown>>; title: string } => {
    switch (tab) {
      case 'items':
        return { title: 'تقرير الأصناف الأكثر مبيعًا', columns: [{ key: 'name', label: 'الصنف' }, { key: 'qty', label: 'الكمية', type: 'number' }, { key: 'orders', label: 'الطلبات', type: 'number' }, { key: 'revenue', label: 'الإيراد', type: 'number' }],
          rows: topItems.map((r) => ({ name: r.productName, qty: r.quantity, orders: r.orders, revenue: r.revenue })) };
      case 'kitchen':
        return { title: 'تقرير أوقات التحضير', columns: [{ key: 'name', label: 'الصنف' }, { key: 'avg', label: 'متوسط التحضير (دقيقة)', type: 'number' }, { key: 'count', label: 'عدد المرات', type: 'number' }],
          rows: prepTimes.map((r) => ({ name: r.productName, avg: r.avgMinutes, count: r.count })) };
      case 'branches':
        return { title: 'تقرير المبيعات حسب الفرع', columns: [{ key: 'name', label: 'الفرع' }, { key: 'orders', label: 'الطلبات', type: 'number' }, { key: 'total', label: 'الإجمالي', type: 'number' }],
          rows: branches.map((r) => ({ name: r.branchName, orders: r.orders, total: r.total })) };
      case 'waiters':
        return { title: 'تقرير المبيعات حسب النادل', columns: [{ key: 'name', label: 'النادل' }, { key: 'orders', label: 'الطلبات', type: 'number' }, { key: 'total', label: 'الإجمالي', type: 'number' }],
          rows: waiters.map((r) => ({ name: r.waiterName, orders: r.orders, total: r.total })) };
      case 'waste':
        return { title: 'تقرير الهالك والإلغاء', columns: [{ key: 'metric', label: 'البند' }, { key: 'value', label: 'القيمة', type: 'number' }],
          rows: waste ? [
            { metric: 'إجمالي الطلبات', value: waste.totalOrders }, { metric: 'طلبات مفوترة', value: waste.billedOrders },
            { metric: 'طلبات ملغاة', value: waste.cancelledOrders }, { metric: 'بنود ملغاة', value: waste.voidItems },
            { metric: 'نسبة الإلغاء %', value: waste.cancellationRate },
          ] : [] };
      case 'loyalty':
        return { title: 'تقرير الولاء وتسويات السائقين', columns: [{ key: 'kind', label: 'النوع' }, { key: 'name', label: 'الاسم' }, { key: 'detail', label: 'التفاصيل' }, { key: 'value', label: 'القيمة', type: 'number' }],
          rows: [
            ...loyaltyAccounts.map((a) => ({ kind: 'ولاء', name: a.customerName, detail: a.customerPhone ?? '', value: a.pointsBalance })),
            ...settlements.map((st) => ({ kind: 'تسوية سائق', name: st.driverName, detail: `${st.periodFrom} → ${st.periodTo} (${st.status === 'SETTLED' ? 'مسددة' : 'معلقة'})`, value: st.amount })),
          ] };
      default:
        return { title: 'تقرير المبيعات حسب الساعة', columns: [{ key: 'hour', label: 'الساعة', type: 'number' }, { key: 'orders', label: 'الطلبات', type: 'number' }, { key: 'total', label: 'الإجمالي', type: 'number' }],
          rows: byHour.map((r) => ({ hour: r.hour, orders: r.orders, total: r.total })) };
    }
  };
  const exportCfg = exportConfig();

  return (
    <div className="space-y-4 p-6" dir="rtl">
      <PageHeader title="تقارير المطعم" description="مبيعات وأصناف ومطبخ وطاولات وسائقين وولاء"
        actions={
          <div className="flex items-center gap-2">
            <input type="date" className="rounded-lg border px-2 py-1.5 text-sm" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} />
            <span className="text-sm text-[var(--cerami-muted)]">إلى</span>
            <input type="date" className="rounded-lg border px-2 py-1.5 text-sm" value={dateTo} onChange={(e) => setDateTo(e.target.value)} />
            <AutoRefreshToggle value={autoRefresh} onChange={setAutoRefresh} />
            <RestaurantExportBar
              title={exportCfg.title} subtitle={`الفترة: ${dateFrom || 'البداية'} → ${dateTo || 'اليوم'}`} fileName={`restaurant-report-${tab}`}
              columns={exportCfg.columns} rows={exportCfg.rows}
            />
          </div>
        } />

      <div className="flex flex-wrap gap-2">
        {TABS.map((t) => (
          <button key={t.key} onClick={() => setTab(t.key)} className={`rounded-full px-4 py-1.5 text-sm border ${tab === t.key ? 'bg-[var(--cerami-primary)] text-white border-transparent' : 'bg-white'}`}>{t.label}</button>
        ))}
      </div>

      {loading ? <LoadingState /> : (
        <>
          {tab === 'sales' && (
            <Card className="p-4">
              <h3 className="mb-4 font-semibold flex items-center gap-2"><BarChart3 size={16} /> المبيعات حسب الساعة</h3>
              {byHour.length === 0 ? <p className="py-6 text-center text-[var(--cerami-muted)]">لا توجد مبيعات في الفترة</p> : (
                <div className="flex items-end gap-1 h-48">
                  {byHour.map((h) => (
                    <div key={h.hour} className="flex-1 flex flex-col items-center gap-1">
                      <div className="w-full rounded-t bg-[var(--cerami-primary)] opacity-80" style={{ height: `${Math.max(4, (h.total / maxHour) * 160)}px` }} title={`${h.hour}:00 — ${currency.format(h.total)} (${h.orders} طلب)`} />
                      <span className="text-[10px] text-[var(--cerami-muted)]">{h.hour}</span>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          )}

          {tab === 'items' && (
            <Card className="p-4">
              <h3 className="mb-3 font-semibold flex items-center gap-2"><TrendingUp size={16} /> أكثر 20 صنفاً مبيعاً</h3>
              <DataTable ariaLabel="الأصناف الأكثر مبيعاً" columns={itemColumns} rows={topItems} rowKey={(r) => r.productName} emptyTitle="لا توجد مبيعات" />
            </Card>
          )}

          {tab === 'kitchen' && (
            <Card className="p-4">
              <h3 className="mb-3 font-semibold flex items-center gap-2"><Clock size={16} /> متوسط زمن التحضير</h3>
              <DataTable ariaLabel="زمن التحضير" columns={prepColumns} rows={prepTimes} rowKey={(r) => r.productName} emptyTitle="لا توجد بيانات" />
            </Card>
          )}

          {tab === 'branches' && (
            <Card className="p-4">
              <h3 className="mb-3 font-semibold">المبيعات حسب الفرع</h3>
              <DataTable ariaLabel="مبيعات الفروع" columns={branchColumns} rows={branches} rowKey={(r) => r.branchId} emptyTitle="لا توجد بيانات" />
            </Card>
          )}

          {tab === 'waiters' && (
            <Card className="p-4">
              <h3 className="mb-3 font-semibold flex items-center gap-2"><Users size={16} /> الأداء حسب النادل</h3>
              <DataTable ariaLabel="أداء النُدُل" columns={waiterColumns} rows={waiters} rowKey={(r) => r.waiterName} emptyTitle="لا توجد بيانات" />
            </Card>
          )}

          {tab === 'waste' && waste && (
            <div className="grid gap-3 md:grid-cols-4">
              <StatCard label="إجمالي الطلبات" value={waste.totalOrders} />
              <StatCard label="المفوترة" value={waste.billedOrders} tone="success" />
              <StatCard label="الملغاة" value={waste.cancelledOrders} tone={waste.cancelledOrders ? 'danger' : 'default'} />
              <StatCard label="بنود ملغاة" value={waste.voidItems} icon={<AlertTriangle size={16} />} tone={waste.voidItems ? 'warning' : 'default'} />
              <Card className="md:col-span-4 p-4 text-center">
                <span className="text-sm text-[var(--cerami-muted)]">نسبة الإلغاء: </span>
                <b className={waste.cancellationRate > 10 ? 'text-danger' : 'text-success'}>{waste.cancellationRate}%</b>
              </Card>
            </div>
          )}

          {tab === 'loyalty' && (
            <div className="grid gap-4 lg:grid-cols-2">
              <Card className="p-4">
                <h3 className="mb-3 font-semibold">الولاء — أعلى الأرصدة</h3>
                <table className="w-full text-sm">
                  <tbody>
                    {loyaltyAccounts.slice(0, 10).map((a) => (
                      <tr key={a.id} className="border-b last:border-0">
                        <td className="py-2 font-medium">{a.customerName}</td>
                        <td className="py-2">{a.customerPhone ?? '—'}</td>
                        <td className="py-2 font-bold text-[var(--cerami-primary)]">{a.pointsBalance} نقطة</td>
                      </tr>
                    ))}
                    {loyaltyAccounts.length === 0 && <tr><td className="py-4 text-center text-[var(--cerami-muted)]">لا توجد حسابات</td></tr>}
                  </tbody>
                </table>
              </Card>
              <Card className="p-4">
                <h3 className="mb-3 font-semibold">تسويات السائقين</h3>
                <table className="w-full text-sm">
                  <tbody>
                    {settlements.slice(0, 10).map((s) => (
                      <tr key={s.id} className="border-b last:border-0">
                        <td className="py-2 font-medium">{s.driverName}</td>
                        <td className="py-2 text-xs">{s.periodFrom} → {s.periodTo}</td>
                        <td className="py-2">{s.orderCount} طلب</td>
                        <td className="py-2 font-bold">{currency.format(s.amount)}</td>
                        <td className="py-2 text-xs">{s.status === 'SETTLED' ? 'مسددة' : 'معلقة'}</td>
                      </tr>
                    ))}
                    {settlements.length === 0 && <tr><td className="py-4 text-center text-[var(--cerami-muted)]">لا توجد تسويات</td></tr>}
                  </tbody>
                </table>
              </Card>
            </div>
          )}
        </>
      )}
    </div>
  );
};
