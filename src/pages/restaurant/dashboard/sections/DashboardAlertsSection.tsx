import React from 'react';
import { AlertsSection } from '../RestaurantDashboardWidgets';
import type { RestaurantDashboardContext } from '../useRestaurantDashboard';

interface Props {
  ctx: RestaurantDashboardContext;
}

export const DashboardAlertsSection: React.FC<Props> = ({ ctx }) => {
  const { alerts, branchName, checkedAt, navigate } = ctx;
  return (
    <>{(
      <AlertsSection
        alerts={alerts}
        branchName={branchName}
        time={checkedAt.toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })}
        onGo={navigate}
      />
    )}</>
  );
};
