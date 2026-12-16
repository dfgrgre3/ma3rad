import React from 'react';
import { Card } from '../../../../components/ui/Card';
import type { RestaurantDashboardContext } from '../useRestaurantDashboard';

interface Props {
  ctx: RestaurantDashboardContext;
}

export const DashboardInsightsSection: React.FC<Props> = ({ ctx }) => {
  const { insights, navigate } = ctx;
  return (
    <>{insights.length > 0 ? (
      <Card className="p-4">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-extrabold">الذكاء والتحليل</h3>
          <span className="text-[10px] text-muted">استنتاجات مبنية على بيانات الفترة</span>
        </div>
        <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
          {insights.map((insight) => {
            const tone = insight.severity === 'CRITICAL'
              ? 'border-danger-border bg-danger-soft text-danger'
              : insight.severity === 'WARNING'
                ? 'border-warning-border bg-warning-soft text-warning'
                : insight.severity === 'OPPORTUNITY'
                  ? 'border-success-border bg-success-soft text-success'
                  : 'border-border bg-surface-muted';
            return (
              <div key={insight.id} className={`rounded-xl border p-3 ${tone}`}>
                <div className="flex items-start justify-between gap-2">
                  <div className="text-xs font-bold">{insight.title}</div>
                  {insight.metric && <span className="rounded-full bg-white/70 px-2 py-0.5 text-[10px] font-bold">{insight.metric}</span>}
                </div>
                <p className="mt-1 text-[11px] leading-5">{insight.detail}</p>
                {insight.actionPath && (
                  <button className="mt-2 text-[11px] font-bold underline" onClick={() => navigate(insight.actionPath!)}>
                    {insight.actionLabel ?? 'فتح'}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </Card>
    ) : null}</>
  );
};
