import React from 'react';
import { CalendarClock, PackageSearch, TrendingUp } from 'lucide-react';
import { Card } from '../../../../components/ui/Card';
import { Button } from '../../../../components/ui/Button';
import { fmt } from '../dashboardHelpers';
import type { RestaurantDashboardContext } from '../useRestaurantDashboard';

interface Props {
  ctx: RestaurantDashboardContext;
}

const WEEKDAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

/** Historical forecasts surfaced on the dashboard: tomorrow's demand + stock run-out risk. */
export const DashboardForecastSection: React.FC<Props> = ({ ctx }) => {
  const { demandForecast, executive, navigate, stockForecast } = ctx;
  const forecast = executive?.forecast ?? null;
  const atRisk = (stockForecast ?? []).filter((r) => r.daysLeft != null && r.daysLeft <= 5);
  const critical = atRisk.filter((r) => (r.daysLeft ?? 99) <= 2);
  const peak = demandForecast?.hours.reduce<typeof demandForecast.hours[number] | null>(
    (best, h) => (!best || h.expectedOrders > best.expectedOrders ? h : best), null,
  ) ?? null;

  if (!forecast && atRisk.length === 0 && !peak) return null;

  return (
    <Card className="p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 text-sm font-extrabold"><TrendingUp className="h-4 w-4" />توقع المبيعات والطلب والمخزون</h3>
        <Button size="sm" variant="ghost" onClick={() => navigate('/restaurant/intelligence')}>الذكاء المالي الكامل</Button>
      </div>
      <div className="grid gap-2 md:grid-cols-3">
        <button
          type="button" onClick={() => navigate('/restaurant/intelligence')}
          className="rounded-xl border p-3 text-right transition hover:border-[var(--win-accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--win-accent)]"
        >
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-muted"><CalendarClock className="h-4 w-4" />متوقع {forecast ? WEEKDAYS[forecast.weekday] : 'غداً'}</div>
          {forecast ? (
            <>
              <div className="mt-1 text-base font-extrabold">{fmt(forecast.expectedSales)} <span className="text-[10px] font-semibold text-muted">مبيعات متوقعة · {fmt(forecast.expectedOrders)} طلب</span></div>
              <div className="mt-0.5 text-[10px] text-muted">
                متوسط نفس اليوم من آخر 8 أسابيع ({forecast.samples} يوماً فعلياً)
                {forecast.peakHour != null ? ` · ذروة حول ${String(forecast.peakHour).padStart(2, '0')}:00` : ''}
                {peak ? ` · عمالة مقترحة للذروة ${peak.staffNeeded}${peak.gap != null ? ` (المجدول ${peak.scheduled}، الفجوة ${peak.gap > 0 ? '+' : ''}${peak.gap})` : ''}` : ''}
              </div>
            </>
          ) : (
            <div className="mt-1 text-[11px] text-muted">لا تاريخ كافٍ ليوم غدٍ بعد (يلزم يومان على الأقل من نفس اليوم في آخر 8 أسابيع).</div>
          )}
          <div className="mt-1 text-[10px] font-bold text-[var(--win-accent)]">تفاصيل الضغط والعمالة</div>
        </button>

        <button
          type="button" onClick={() => navigate('/restaurant/prep-plan')}
          className="rounded-xl border p-3 text-right transition hover:border-[var(--win-accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--win-accent)]"
        >
          <div className="text-[11px] font-semibold text-muted">خطة التحضير</div>
          <div className="mt-1 text-[11px] leading-5 text-muted">
            حوّل توقع الطلب إلى كميات تحضير فعلية لكل صنف قبل بدء الخدمة، وراجع الفروق في نهاية اليوم.
          </div>
          <div className="mt-1 text-[10px] font-bold text-[var(--win-accent)]">فتح خطة التحضير</div>
        </button>

        <button
          type="button" onClick={() => navigate('/restaurant/purchasing')}
          className="rounded-xl border p-3 text-right transition hover:border-[var(--win-accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--win-accent)]"
        >
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-muted"><PackageSearch className="h-4 w-4" />خامات معرضة للنفاد</div>
          {stockForecast ? (
            <>
              <div className={`mt-1 text-base font-extrabold ${critical.length > 0 ? 'text-danger' : atRisk.length > 0 ? 'text-warning' : 'text-success'}`}>
                {atRisk.length} <span className="text-[10px] font-semibold text-muted">صنف خلال 5 أيام{critical.length > 0 ? ` · ${critical.length} حرج (≤ يومين)` : ''}</span>
              </div>
              <div className="mt-0.5 text-[10px] text-muted">
                {atRisk.slice(0, 3).map((r) => `${r.name} (${r.daysLeft} يوم)`).join('، ') || 'لا مخاطر نفاد قريبة حسب استهلاك آخر 14 يوماً.'}
              </div>
            </>
          ) : (
            <div className="mt-1 text-[11px] text-muted">توقع النفاد يتطلب صلاحية تقارير المطعم وبيانات مبيعات حديثة.</div>
          )}
          <div className="mt-1 text-[10px] font-bold text-[var(--win-accent)]">المشتريات والطلبات</div>
        </button>
      </div>
    </Card>
  );
};
