import React from 'react';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Download, FileText } from 'lucide-react';
import { Card } from '../../../../components/ui/Card';
import { Button } from '../../../../components/ui/Button';
import { ItemGate } from '../itemGate';
import type { RestaurantDashboardContext } from '../useRestaurantDashboard';
import { PIE_COLORS, fmt, ChartType, CHART_TYPE_LABEL, ChartTooltipStyle } from '../dashboardHelpers';

interface Props {
  ctx: RestaurantDashboardContext;
}

export const DashboardSalesAnalysisSection: React.FC<Props> = ({ ctx }) => {
  const { branchId, canExport, chartType, compare, dailyChart, handleExport, hourChart, navigate, overview, periodStats, pieData, previousDaily, rangeLabel, reports, setChartType, setCompare, switchBranch } = ctx;
  return (
    <>{overview ? (
      <div className="space-y-4">
        <ItemGate id="sales.daily"><Card>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-extrabold">تحليل المبيعات</h3>
              <p className="text-[10px] text-muted">صافي المبيعات اليومية — {rangeLabel}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex rounded-lg border p-0.5" role="group" aria-label="نوع الرسم">
                {(Object.keys(CHART_TYPE_LABEL) as ChartType[]).map((t) => (
                  <button
                    key={t} type="button" onClick={() => setChartType(t)}
                    className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${chartType === t ? 'bg-[var(--win-accent)] text-white' : 'text-muted hover:bg-surface'}`}
                  >{CHART_TYPE_LABEL[t]}</button>
                ))}
              </div>
              <label className="flex items-center gap-1 text-[11px] font-bold">
                <input type="checkbox" checked={compare} onChange={(e) => setCompare(e.target.checked)} disabled={previousDaily.length === 0} />
                مقارنة بالفترة السابقة
              </label>
              <Button size="sm" variant="ghost" onClick={() => navigate('/restaurant/reports')}>عرض التفاصيل</Button>
              {canExport && (
                <>
                  <Button size="sm" variant="secondary" onClick={() => handleExport('excel')}><Download className="ml-1 h-3.5 w-3.5" />Excel</Button>
                  <Button size="sm" variant="secondary" onClick={() => handleExport('pdf')}><FileText className="ml-1 h-3.5 w-3.5" />PDF</Button>
                </>
              )}
            </div>
          </div>
          <ItemGate id="sales.summary"><div className="mb-3 grid grid-cols-2 gap-2 md:grid-cols-4">
            {([
              ['إجمالي المبيعات', fmt(overview.grossSales), '', '/restaurant/reports'],
              ['إجمالي الخصومات', periodStats ? fmt(periodStats.discountsTotal) : '—', '', '/restaurant/profit-leaks'],
              ['إجمالي المرتجعات', fmt(overview.returnedAmount), overview.returnedAmount > 0 ? 'text-warning' : '', '/restaurant/reports'],
              ['صافي المبيعات', fmt(overview.netSales), 'text-success', '/restaurant/reports'],
            ] as const).map(([label, value, tone, path]) => (
              <button key={label} type="button" onClick={() => navigate(path)} className="rounded-xl border p-2.5 text-right transition hover:border-[var(--win-accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--win-accent)]">
                <div className="text-[10px] font-semibold text-muted">{label}</div>
                <div className={`text-base font-extrabold ${tone}`}>{value}</div>
              </button>
            ))}
          </div></ItemGate>
          {dailyChart.length === 0 ? (
            <p className="py-10 text-center text-xs text-muted">لا توجد مبيعات في هذه الفترة</p>
          ) : (
            <div className="h-56" dir="ltr">
              <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 800, height: 224 }}>
                {chartType === 'bar' ? (
                  <BarChart data={dailyChart} margin={{ top: 5, right: 8, left: -12, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--cerami-chart-grid)" />
                    <XAxis dataKey="date" stroke="var(--cerami-muted)" fontSize={10} tickLine={false} minTickGap={16} />
                    <YAxis stroke="var(--cerami-muted)" fontSize={9} tickLine={false} width={52} />
                    <Tooltip contentStyle={ChartTooltipStyle} formatter={(v: any, name: any) => [fmt(Number(v)), name === 'previous' ? 'الفترة السابقة' : 'المبيعات']} />
                    {compare && <Bar isAnimationActive={false} dataKey="previous" fill="#94a3b8" radius={[2, 2, 0, 0]} name="previous" />}
                    <Bar isAnimationActive={false} dataKey="sales" fill="var(--win-accent)" radius={[2, 2, 0, 0]} name="sales" />
                  </BarChart>
                ) : chartType === 'line' ? (
                  <LineChart data={dailyChart} margin={{ top: 5, right: 8, left: -12, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--cerami-chart-grid)" />
                    <XAxis dataKey="date" stroke="var(--cerami-muted)" fontSize={10} tickLine={false} minTickGap={16} />
                    <YAxis stroke="var(--cerami-muted)" fontSize={9} tickLine={false} width={52} />
                    <Tooltip contentStyle={ChartTooltipStyle} formatter={(v: any, name: any) => [fmt(Number(v)), name === 'previous' ? 'الفترة السابقة' : 'المبيعات']} />
                    {compare && <Line isAnimationActive={false} type="monotone" dataKey="previous" stroke="#94a3b8" strokeDasharray="4 3" strokeWidth={2} dot={false} name="previous" />}
                    <Line isAnimationActive={false} type="monotone" dataKey="sales" stroke="var(--win-accent)" strokeWidth={2} dot={false} name="sales" />
                  </LineChart>
                ) : (
                  <AreaChart data={dailyChart} margin={{ top: 5, right: 8, left: -12, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--cerami-chart-grid)" />
                    <XAxis dataKey="date" stroke="var(--cerami-muted)" fontSize={10} tickLine={false} minTickGap={16} />
                    <YAxis stroke="var(--cerami-muted)" fontSize={9} tickLine={false} width={52} />
                    <Tooltip contentStyle={ChartTooltipStyle} formatter={(v: any, name: any) => [fmt(Number(v)), name === 'previous' ? 'الفترة السابقة' : 'المبيعات']} />
                    {compare && <Area isAnimationActive={false} type="monotone" dataKey="previous" stroke="#94a3b8" strokeDasharray="4 3" strokeWidth={2} fillOpacity={0} fill="#94a3b8" name="previous" />}
                    <Area isAnimationActive={false} type="monotone" dataKey="sales" stroke="var(--win-accent)" strokeWidth={2} fillOpacity={0.12} fill="var(--win-accent)" name="sales" />
                  </AreaChart>
                )}
              </ResponsiveContainer>
            </div>
          )}
          {compare && <p className="mt-1 text-[10px] text-muted">المقارنة تضع كل يوم بجانب اليوم المقابل له من الفترة السابقة بنفس الطول.</p>}
        </Card></ItemGate>
        <div className="grid gap-4 lg:grid-cols-2">
            <ItemGate id="sales.branch"><Card>
              <h3 className="mb-1 text-sm font-extrabold">المبيعات حسب الفرع</h3>
              <p className="mb-2 text-[10px] text-muted">{rangeLabel}</p>
              {overview.byBranch.length === 0 ? <p className="py-8 text-center text-xs text-muted">لا توجد بيانات</p> : (
                <div className="h-48" dir="ltr">
                  <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 400, height: 192 }}>
                    <BarChart data={overview.byBranch.map((b) => ({ name: b.branchName, total: b.total }))} margin={{ top: 5, right: 8, left: -16, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--cerami-chart-grid)" />
                      <XAxis dataKey="name" stroke="var(--cerami-muted)" fontSize={9} tickLine={false} />
                      <YAxis stroke="var(--cerami-muted)" fontSize={9} tickLine={false} width={48} />
                      <Tooltip contentStyle={ChartTooltipStyle} formatter={(v: any) => [fmt(Number(v)), 'المبيعات']} />
                      <Bar isAnimationActive={false} dataKey="total" fill="var(--win-accent)" radius={[2, 2, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
              {overview.byBranch.length > 1 && (
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <span className="text-[10px] font-bold text-muted">الانتقال إلى فرع:</span>
                  {overview.byBranch.map((b) => (
                    <button
                      key={b.branchId} type="button" disabled={b.branchId === branchId} onClick={() => switchBranch(b.branchId)}
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold transition ${b.branchId === branchId ? 'bg-[var(--win-accent)] text-white' : 'border hover:border-[var(--win-accent)]'}`}
                    >
                      {b.branchName} ({fmt(b.total)})
                    </button>
                  ))}
                </div>
              )}
            </Card></ItemGate>

            <ItemGate id="sales.mode"><Card>
              <h3 className="mb-1 text-sm font-extrabold">المبيعات حسب نوع الطلب</h3>
              <p className="mb-2 text-[10px] text-muted">توزيع صافي المبيعات</p>
              {pieData(overview.byServiceMode).length === 0 ? <p className="py-8 text-center text-xs text-muted">لا توجد بيانات</p> : (
                <div className="h-48" dir="ltr">
                  <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 400, height: 192 }}>
                    <PieChart>
                      <Pie isAnimationActive={false} data={pieData(overview.byServiceMode)} dataKey="value" nameKey="name" innerRadius={45} outerRadius={75} paddingAngle={2}>
                        {pieData(overview.byServiceMode).map((_, i) => <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />)}
                      </Pie>
                      <Tooltip contentStyle={ChartTooltipStyle} formatter={(v: any) => fmt(Number(v))} />
                      <Legend wrapperStyle={{ fontSize: 10 }} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Card></ItemGate>

            <ItemGate id="sales.payment"><Card>
              <h3 className="mb-1 text-sm font-extrabold">المبيعات حسب وسيلة الدفع</h3>
              <p className="mb-2 text-[10px] text-muted">الفواتير المفوترة في الفترة</p>
              {pieData(overview.byPaymentMethod).length === 0 ? <p className="py-8 text-center text-xs text-muted">لا توجد بيانات</p> : (
                <div className="h-48" dir="ltr">
                  <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 400, height: 192 }}>
                    <PieChart>
                      <Pie isAnimationActive={false} data={pieData(overview.byPaymentMethod)} dataKey="value" nameKey="name" innerRadius={45} outerRadius={75} paddingAngle={2}>
                        {pieData(overview.byPaymentMethod).map((_, i) => <Cell key={i} fill={PIE_COLORS[(i + 3) % PIE_COLORS.length]} />)}
                      </Pie>
                      <Tooltip contentStyle={ChartTooltipStyle} formatter={(v: any) => fmt(Number(v))} />
                      <Legend wrapperStyle={{ fontSize: 10 }} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Card></ItemGate>

            <ItemGate id="sales.top"><Card>
              <h3 className="mb-1 text-sm font-extrabold">أفضل 10 منتجات</h3>
              <p className="mb-2 text-[10px] text-muted">حسب الإيراد — {rangeLabel}</p>
              {overview.topItems.length === 0 ? <p className="py-8 text-center text-xs text-muted">لا توجد بيانات</p> : (
                <div className="h-48" dir="ltr">
                  <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 400, height: 192 }}>
                    <BarChart data={overview.topItems.map((t) => ({ name: t.productName.length > 18 ? `${t.productName.slice(0, 18)}…` : t.productName, revenue: t.revenue }))} layout="vertical" margin={{ top: 0, right: 8, left: 8, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--cerami-chart-grid)" />
                      <XAxis type="number" stroke="var(--cerami-muted)" fontSize={9} tickLine={false} />
                      <YAxis type="category" dataKey="name" stroke="var(--cerami-muted)" fontSize={9} tickLine={false} width={90} />
                      <Tooltip contentStyle={ChartTooltipStyle} formatter={(v: any) => fmt(Number(v))} />
                      <Bar isAnimationActive={false} dataKey="revenue" fill="#10b981" radius={[0, 2, 2, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Card></ItemGate>

            <ItemGate id="sales.hour" wide><Card className="lg:col-span-2">
              <h3 className="mb-1 text-sm font-extrabold">المبيعات حسب الساعة</h3>
              <p className="mb-2 text-[10px] text-muted">توزيع الطلبات على مدار اليوم — {rangeLabel}</p>
              <div className="h-44" dir="ltr">
                <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 800, height: 176 }}>
                  <BarChart data={hourChart} margin={{ top: 5, right: 8, left: -16, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--cerami-chart-grid)" />
                    <XAxis dataKey="hour" stroke="var(--cerami-muted)" fontSize={8} tickLine={false} interval={2} />
                    <YAxis stroke="var(--cerami-muted)" fontSize={9} tickLine={false} width={48} />
                    <Tooltip contentStyle={ChartTooltipStyle} formatter={(v: any, name: any) => [fmt(Number(v)), name === 'total' ? 'المبيعات' : 'الطلبات']} />
                    <Bar isAnimationActive={false} dataKey="total" fill="var(--win-accent)" radius={[2, 2, 0, 0]} name="total" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card></ItemGate>
        </div>
      </div>
    ) : null}</>
  );
};
