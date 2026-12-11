import React from 'react';
import { StaffSection } from '../RestaurantDashboardWidgets';
import type { RestaurantDashboardContext } from '../useRestaurantDashboard';

interface Props {
  ctx: RestaurantDashboardContext;
}

export const DashboardStaffSection: React.FC<Props> = ({ ctx }) => {
  const { feedback, navigate, staffSales, staffSalesError, workforce, workforceError } = ctx;
  return (
    <>{(
      <StaffSection
        workforce={workforce}
        workforceError={workforceError}
        sales={staffSales}
        salesError={staffSalesError}
        feedback={feedback}
        onGo={navigate}
      />
    )}</>
  );
};
