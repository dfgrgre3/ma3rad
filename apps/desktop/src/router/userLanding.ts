import { NavigationService } from '../services/domains/config/NavigationService';
import { PermissionService } from '../services/domains/auth/PermissionService';
import { getEffectiveBusinessType } from '../services/domains/config/BusinessTypeService';
import { getBusinessProfile } from '../config/businessProfiles';
import { getActivityHomePath } from '../config/activityPageVisibility';
import type { User } from '../types';

/**
 * Chooses the screen a user lands on after sign-in.
 *
 * Goal: a new cashier should start selling immediately instead of having to
 * find the POS inside a large ERP menu, while managers keep their dashboard.
 * The persisted location still wins for non-cashier roles so reloads keep
 * the user where they were.
 */
export function resolveUserLandingPath(
  user: User,
  persistedLocation?: string | null
): string {
  const accessiblePaths = NavigationService
    .getAccessibleGroups(user)
    .flatMap((group) => group.items.map((item) => item.to));
  const accessible = (path: string) => accessiblePaths.includes(path);
  const role = String(user.role ?? '').toUpperCase();

  // Factory activity: the HR dashboard is the home screen for HR managers.
  // Custom (non built-in) roles with HR access land there; admins/managers
  // keep the executive dashboard. This takes precedence over the persisted
  // location because it is their designated home, not just a fallback.
  if (isFactoryActivity() && !PRIVILEGED_HOME_ROLES.has(role) && accessible('/hr/dashboard')
    && isUserAllowedPath(user, '/hr/dashboard', accessiblePaths)) {
    return '/hr/dashboard';
  }

  const persisted = normalizeAppLocation(persistedLocation);
  if (persisted && role !== 'CASHIER' && isUserAllowedPath(user, persisted, accessiblePaths)) {
    return persistedLocation!;
  }

  // Food-service activities hide the generic dashboard, so their home screen
  // is the restaurant hub (cashiers/servers start on the restaurant POS).
  const foodService = isFoodServiceActivity();
  const roleCandidates = ROLE_HOME_CANDIDATES[role] ?? DEFAULT_HOME_CANDIDATES;
  const preferred = foodService
    ? [
        ...(role === 'CASHIER' || role === 'SALES' ? ['/restaurant/pos'] : []),
        '/restaurant',
        ...roleCandidates,
      ]
    : roleCandidates;
  for (const path of preferred) {
    if (accessible(path) && isUserAllowedPath(user, path, accessiblePaths)) return path;
  }

  return NavigationService.getFirstAccessiblePath(user) ?? getActivityHomePath(getEffectiveBusinessType());
}

const DEFAULT_HOME_CANDIDATES = ['/dashboard'];

/** Built-in roles that keep their own home screen instead of the HR dashboard. */
const PRIVILEGED_HOME_ROLES = new Set([
  'SUPER_ADMIN', 'ADMIN', 'MANAGER', 'CASHIER', 'SALES', 'WAREHOUSE', 'ACCOUNTANT',
]);

function isFactoryActivity(): boolean {
  try {
    return getBusinessProfile(getEffectiveBusinessType()).familyId === 'manufacturing';
  } catch {
    return false;
  }
}

function isFoodServiceActivity(): boolean {
  try {
    return getBusinessProfile(getEffectiveBusinessType()).familyId === 'food_service';
  } catch {
    return false;
  }
}

const ROLE_HOME_CANDIDATES: Record<string, string[]> = {
  CASHIER: ['/pos', '/dashboard'],
  SALES: ['/pos', '/sales', '/dashboard'],
  WAREHOUSE: ['/inventory/hub', '/inventory', '/dashboard'],
  ACCOUNTANT: ['/finance', '/dashboard'],
  MANAGER: ['/dashboard'],
  ADMIN: ['/dashboard'],
  SUPER_ADMIN: ['/dashboard'],
};

function normalizeAppLocation(location: string | null | undefined): string | null {
  if (typeof location !== 'string') return null;
  const path = location.split(/[?#]/, 1)[0];
  if (!path.startsWith('/') || path.startsWith('//') || path === '/') return null;
  return path;
}

function isUserAllowedPath(user: User, path: string, accessiblePaths: string[]): boolean {
  const owner = accessiblePaths
    .filter((candidate) => candidate !== '/' && (path === candidate || path.startsWith(`${candidate}/`)))
    .sort((a, b) => b.length - a.length)[0];
  if (!owner) return false;
  const required = NavigationService.getRequiredPermissionGroups(path);
  if (!required) return true;
  return required.all.every((permission) => PermissionService.can(user, permission, path))
    && (!required.any.length || required.any.some((permission) => PermissionService.can(user, permission, path)));
}
