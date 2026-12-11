import React from 'react';
import { MenuPerformanceSection } from '../RestaurantDashboardWidgets';
import type { RestaurantDashboardContext } from '../useRestaurantDashboard';

interface Props {
  ctx: RestaurantDashboardContext;
}

export const DashboardMenuPerformanceSection: React.FC<Props> = ({ ctx }) => {
  const { cogs, error, itemImages, menuError, menuReport, navigate } = ctx;
  return (
    <>{(
      <MenuPerformanceSection
        items={menuReport?.items ?? []}
        images={itemImages}
        totalRevenue={cogs.revenue}
        error={menuError}
        onGo={navigate}
      />
    )}</>
  );
};
