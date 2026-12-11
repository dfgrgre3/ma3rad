import { useFacilityManagementBase } from './useFacilityManagementBase';
import { useFacilityManagementPart2 } from './useFacilityManagementPart2';
import { useFacilityManagementPart3 } from './useFacilityManagementPart3';

export function useFacilityManagement() {
  const p0 = useFacilityManagementBase();
  const p1 = useFacilityManagementPart2({ ...p0 });
  const p2 = useFacilityManagementPart3({ ...p0, ...p1 });

  return {
    ...p0,
    ...p1,
    ...p2,
  };
}

export type FacilityContext = ReturnType<typeof useFacilityManagement>;
