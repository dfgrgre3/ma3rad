import React from 'react';
import { Card } from '../../../../components/ui/Card';
import type { RestaurantDashboardContext } from '../useRestaurantDashboard';

interface Props {
  ctx: RestaurantDashboardContext;
}

export const DashboardModelKpisSection: React.FC<Props> = ({ ctx }) => {
  const { modelKpis, operatingModel } = ctx;
  return (
    <>{modelKpis.length > 0 ? (
      <Card className="flex flex-wrap items-center gap-2 p-3">
        <span className="text-xs font-extrabold">{operatingModel?.name.ar}</span>
        {modelKpis.map((chip) => (
          <span key={chip.id} className="rounded-full bg-surface-muted px-2 py-1 text-[11px]">
            <span className="text-muted">{chip.label}:</span> <b>{chip.value}</b>
          </span>
        ))}
      </Card>
    ) : null}</>
  );
};
