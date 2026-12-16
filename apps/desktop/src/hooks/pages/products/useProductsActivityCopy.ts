import { useMemo } from 'react';
import { useTheme } from '../../../contexts/useTheme';
import { getEffectiveBusinessType } from '../../../services/domains/config/BusinessTypeService';
import {
  resolveProductsActivityCopy,
  type ProductsActivityCopy,
} from '../../../config/productsActivityCopy';

/**
 * Product catalog/detail wording for the currently selected activity.
 */
export function useProductsActivityCopy(): ProductsActivityCopy {
  useTheme();
  const businessType = getEffectiveBusinessType();
  return useMemo(() => resolveProductsActivityCopy(businessType), [businessType]);
}
