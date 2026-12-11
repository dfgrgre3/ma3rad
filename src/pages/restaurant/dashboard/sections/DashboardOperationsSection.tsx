import React from 'react';
import { Card } from '../../../../components/ui/Card';
import { Button } from '../../../../components/ui/Button';
import { DataTable } from '../../../../components/ui/DataTable';
import { type RestaurantDashboardInvoice } from '../../../../services/domains/restaurant/RestaurantReportsService';
import type { RestaurantOrder } from '../../../../services/domains/restaurant/types';
import { isActivityPathHidden } from '../../../../config/activityPageVisibility';
import { ItemGate } from '../itemGate';
import { invoiceColumns, orderColumns } from '../dashboardColumns';
import type { RestaurantDashboardContext } from '../useRestaurantDashboard';
import { fmt, fmtDate } from '../dashboardHelpers';

interface Props {
  ctx: RestaurantDashboardContext;
}

export const DashboardOperationsSection: React.FC<Props> = ({ ctx }) => {
  const { navigate, orders, overview, reports } = ctx;
  return (
    <>{overview ? (
      <div className="grid gap-4 lg:grid-cols-3">
            <ItemGate id="ops.orders" wide><Card className="lg:col-span-2">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-sm font-extrabold">آخر الطلبات</h3>
                <Button size="sm" variant="ghost" onClick={() => navigate('/restaurant/orders')}>عرض جميع الطلبات</Button>
              </div>
              <DataTable<RestaurantOrder>
                ariaLabel="آخر الطلبات"
                rows={orders}
                rowKey={(o) => o.id}
                emptyTitle="لا توجد طلبات"
                columns={orderColumns}
              />
            </Card></ItemGate>

            <ItemGate id="ops.shifts"><Card>
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-sm font-extrabold">الورديات المفتوحة</h3>
                <Button size="sm" variant="ghost" onClick={() => navigate('/restaurant/shifts')}>الكاشير</Button>
              </div>
              {overview.openShifts.length === 0 ? (
                <p className="py-6 text-center text-xs text-muted">لا توجد ورديات مفتوحة</p>
              ) : (
                <table className="w-full text-xs">
                  <tbody>
                    {overview.openShifts.map((s) => (
                      <tr key={s.id} className="border-b last:border-0">
                        <td className="py-2 font-bold">{s.registerName}</td>
                        <td className="py-2 text-muted">{s.userName}</td>
                        <td className="py-2 text-muted">{fmtDate(s.openedAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Card></ItemGate>

            <ItemGate id="ops.invoices" wide><Card className="lg:col-span-2">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-sm font-extrabold">آخر عمليات البيع</h3>
                <Button size="sm" variant="ghost" onClick={() => navigate('/restaurant/reports')}>التقارير</Button>
              </div>
              <DataTable<RestaurantDashboardInvoice>
                ariaLabel="آخر عمليات البيع"
                rows={overview.latestInvoices}
                rowKey={(r) => r.id}
                emptyTitle="لا توجد فواتير"
                columns={invoiceColumns}
              />
            </Card></ItemGate>

            <ItemGate id="ops.due"><Card>
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-sm font-extrabold">فواتير مستحقة</h3>
                {!isActivityPathHidden('/finance/debts') && (
                  <Button size="sm" variant="ghost" onClick={() => navigate('/finance/debts')}>الذمم</Button>
                )}
              </div>
              {overview.dueInvoices.length === 0 ? (
                <p className="py-6 text-center text-xs text-muted">لا توجد فواتير مستحقة</p>
              ) : (
                <table className="w-full text-xs">
                  <tbody>
                    {overview.dueInvoices.map((r) => (
                      <tr key={r.id} className="border-b last:border-0">
                        <td className="py-2 font-mono font-bold">{r.invoiceNumber}</td>
                        <td className="py-2">{r.customerName}</td>
                        <td className="py-2 font-bold text-warning">{fmt(r.remaining)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Card></ItemGate>
      </div>
    ) : null}</>
  );
};
