import { useMemo } from 'react';
import { useTheme } from '../../../contexts/useTheme';
import { getEffectiveBusinessType } from '../../../services/domains/config/BusinessTypeService';
import { BUSINESS_ACTIVITY_CATALOG } from '../../../config/businessProfiles';
import {
  resolveSalesActivityCopy,
  type SalesActivityCopy,
} from '../../../config/salesActivityCopy';

/**
 * Sales/orders wording for the currently selected activity:
 * activity override → family fallback → generic defaults.
 */
export function useSalesActivityCopy(): SalesActivityCopy {
  useTheme();
  const businessType = getEffectiveBusinessType();
  return useMemo(() => {
    const activity = BUSINESS_ACTIVITY_CATALOG.find((item) => item.id === businessType);
    return resolveSalesActivityCopy(businessType, activity?.familyId);
  }, [businessType]);
}
