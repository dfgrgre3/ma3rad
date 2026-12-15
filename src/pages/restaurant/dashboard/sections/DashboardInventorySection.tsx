import React from 'react';
import { isActivityPathHidden } from '../../../../config/activityPageVisibility';
import { InventorySection } from '../RestaurantDashboardWidgets';
import type { RestaurantDashboardContext } from '../useRestaurantDashboard';

interface Props {
  ctx: RestaurantDashboardContext;
}

export const DashboardInventorySection: React.FC<Props> = ({ ctx }) => {
  const { canPurchase, canViewInventory, countVariances, expiryLots, navigate, overview, pendingRequests, stagnant, waste } = ctx;
  return (
    <>{(
      <InventorySection
        lowStock={overview?.lowStock ?? []}
        expiryLots={expiryLots}
        pendingRequests={pendingRequests}
        stagnant={stagnant}
        countVariances={countVariances}
        waste={waste}
        canViewInventory={canViewInventory}
        canPurchase={canPurchase && !isActivityPathHidden('/purchases/requests')}
        onGo={navigate}
      />
    )}</>
  );
};
