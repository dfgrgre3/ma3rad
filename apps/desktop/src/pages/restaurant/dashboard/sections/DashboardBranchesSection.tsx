import React from 'react';
import { GitBranch } from 'lucide-react';
import { Card } from '../../../../components/ui/Card';
import { Button } from '../../../../components/ui/Button';
import { fmt } from '../dashboardHelpers';
import type { RestaurantDashboardContext } from '../useRestaurantDashboard';

interface Props {
  ctx: RestaurantDashboardContext;
}

/** Live per-branch ops: from chain totals down to one branch's details. */
export const DashboardBranchesSection: React.FC<Props> = ({ ctx }) => {
  const { branchId, executive, navigate, switchBranch } = ctx;
  const rows = executive?.branches ?? [];
  if (rows.length <= 1) return null;

  return (
    <Card className="p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 text-sm font-extrabold"><GitBranch className="h-4 w-4" />متابعة الفروع لحظياً</h3>
        <div className="flex gap-2">
          <Button size="sm" variant="ghost" onClick={() => navigate('/restaurant/branch-comparison')}>مقارنة الأداء</Button>
          <Button size="sm" variant="ghost" onClick={() => navigate('/restaurant/chain-hq')}>مقر السلسلة</Button>
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b text-muted">
              {['الفرع', 'طلبات مفتوحة', 'قيد التحضير', 'متأخرة', 'طاولات مشغولة', 'مبيعات اليوم', 'طلبات اليوم', ''].map((h) => (
                <th key={h} className="py-1.5 text-right font-semibold">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((b) => {
              const current = b.branchId === branchId;
              return (
                <tr key={b.branchId} className={`border-b last:border-0 ${current ? 'bg-surface-muted font-bold' : ''}`}>
                  <td className="py-2 font-bold">{b.branchName}{current ? ' (الحالي)' : ''}</td>
                  <td className="py-2">{b.openOrders}</td>
                  <td className="py-2">{b.preparingOrders}</td>
                  <td className={`py-2 font-bold ${b.lateOrders > 0 ? 'text-danger' : ''}`}>{b.lateOrders}</td>
                  <td className="py-2">{b.occupiedTables} / {b.totalTables}</td>
                  <td className="py-2 font-bold">{fmt(b.todaySales)}</td>
                  <td className="py-2">{b.todayOrders}</td>
                  <td className="py-2 text-left">
                    {!current && (
                      <button type="button" className="font-bold text-[var(--win-accent)] underline" onClick={() => switchBranch(b.branchId)}>
                        فتح تفاصيل الفرع
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-[10px] text-muted">التشغيل لحظي ولا يتأثر بفترة العرض. الانتقال إلى فرع يبدّل الفرع الحالي لكل اللوحة والتقارير.</p>
    </Card>
  );
};
