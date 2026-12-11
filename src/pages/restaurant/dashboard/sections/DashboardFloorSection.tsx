import React from 'react';
import { Card } from '../../../../components/ui/Card';
import { Button } from '../../../../components/ui/Button';
import type { RestaurantDashboardContext } from '../useRestaurantDashboard';
import { tableTone } from '../dashboardHelpers';

interface Props {
  ctx: RestaurantDashboardContext;
}

export const DashboardFloorSection: React.FC<Props> = ({ ctx }) => {
  const { navigate, tables } = ctx;
  return (
    <>{(
      <div className="grid gap-4 lg:grid-cols-3">
            <Card>
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-sm font-extrabold">خريطة الصالة المصغرة</h3>
                <Button size="sm" variant="ghost" onClick={() => navigate('/restaurant/floor')}>التفاصيل</Button>
              </div>
              <div className="grid grid-cols-4 gap-2">
                {tables.map((t) => (
                  <button
                    key={t.id}
                    onClick={() => navigate('/restaurant/floor')}
                    title={`طاولة ${t.tableNumber}${t.waiterName ? ` — ${t.waiterName}` : ''}`}
                    className={`flex h-14 flex-col items-center justify-center rounded-xl border text-xs font-extrabold transition hover:scale-105 ${tableTone(t)}`}
                  >
                    <span>{t.tableNumber}</span>
                    {t.billRequested && <span className="text-[9px]">حساب</span>}
                  </button>
                ))}
                {tables.length === 0 && <p className="col-span-4 py-6 text-center text-xs text-muted">لا توجد طاولات — أضفها من إدارة الطاولات</p>}
              </div>
              <div className="mt-3 flex flex-wrap gap-2 text-[10px] font-bold text-muted">
                <span className="flex items-center gap-1"><i className="inline-block h-2.5 w-2.5 rounded-sm bg-success" />مشغولة</span>
                <span className="flex items-center gap-1"><i className="inline-block h-2.5 w-2.5 rounded-sm bg-warning" />طلبت حساب</span>
                <span className="flex items-center gap-1"><i className="inline-block h-2.5 w-2.5 rounded-sm bg-danger" />تنظيف</span>
                <span className="flex items-center gap-1"><i className="inline-block h-2.5 w-2.5 rounded-sm border border-border bg-surface" />فارغة</span>
              </div>
            </Card>
      </div>
    )}</>
  );
};
