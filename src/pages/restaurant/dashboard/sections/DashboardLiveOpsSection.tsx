import React from 'react';
import { LiveOpsSection } from '../RestaurantDashboardWidgets';
import type { RestaurantDashboardContext } from '../useRestaurantDashboard';

interface Props {
  ctx: RestaurantDashboardContext;
}

export const DashboardLiveOpsSection: React.FC<Props> = ({ ctx }) => {
  const { executive, liveOps, navigate, tables, upcomingReservations } = ctx;
  return (
    <>{(
      <LiveOpsSection live={liveOps} tables={tables} upcomingReservations={upcomingReservations} stations={executive?.stations ?? []} onGo={navigate} />
    )}</>
  );
};
