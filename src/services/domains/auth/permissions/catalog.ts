// Permission catalog — public facade.
// The catalog data lives in ./catalog/* modules grouped by responsibility;
// every name that was exported from this file before the split is re-exported
// here unchanged so existing imports keep working.

export { PERMISSIONS } from './catalog/permissions';
export { BASE_PERMISSIONS } from './catalog/basePermissions';
export { EMPLOYEE_PERMISSION_ALIASES } from './catalog/aliases';
import {
  ROLE_DEFAULTS as BASE_ROLE_DEFAULTS,
  ROLE_NAMES as BASE_ROLE_NAMES,
} from './catalog/roleDefaults';
import { RESTAURANT_ROLE_DEFAULTS, RESTAURANT_ROLE_NAMES } from './catalog/restaurantRoles';

export {
  ALL,
  MANAGER_RESTRICTED,
  EXPORT_PERMISSION_SOURCES,
  RECEIVABLE_PERMISSION_BACKFILL,
  PERMISSION_BACKFILL_SOURCES,
} from './catalog/roleDefaults';

// الأدوار المدمجة + أدوار المطاعم/المنشآت متعددة الفروع (Permission Engine).
export const ROLE_DEFAULTS: Record<string, string[]> = { ...BASE_ROLE_DEFAULTS, ...RESTAURANT_ROLE_DEFAULTS };
export const ROLE_NAMES: Record<string, string> = { ...BASE_ROLE_NAMES, ...RESTAURANT_ROLE_NAMES };
