import React from 'react';
import { QuickActionsBar } from '../RestaurantDashboardWidgets';
import type { RestaurantDashboardContext } from '../useRestaurantDashboard';

interface Props {
  ctx: RestaurantDashboardContext;
}

export const DashboardQuickActionsSection: React.FC<Props> = ({ ctx }) => {
  const { navigate, quickActions } = ctx;
  return (
    <>{<QuickActionsBar actions={quickActions} onGo={navigate} />}</>
  );
};
