import { useRestaurantDashboardBase } from './useRestaurantDashboardBase';
import { useRestaurantDashboardPart2 } from './useRestaurantDashboardPart2';

export function useRestaurantDashboard() {
  const p0 = useRestaurantDashboardBase();
  const p1 = useRestaurantDashboardPart2({ ...p0 });

  return {
    ...p0,
    ...p1,
  };
}

export type RestaurantDashboardContext = ReturnType<typeof useRestaurantDashboard>;
