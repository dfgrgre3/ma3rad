import { NAV_GROUPS, NAV_STORAGE_KEYS, type NavGroupDef } from '../../../config/navigation';
import { getModulePathOwner } from '../../../config/moduleRegistry';
import { ModuleRegistryService } from './ModuleRegistryService';
import { SettingsService } from './SettingsService';
import { PermissionService } from '../auth/PermissionService';
import { AuthService } from '../auth/AuthService';
import type { User } from '../../../types';
import { resolveBusinessTerm, type BusinessTermKey } from '../../../config/businessTerminology';
import { TerminologyService } from './TerminologyService';
import { AppConfigService } from './AppConfigService';
import { CentralLicenseService } from '../licensing/CentralLicenseService';
import { CentralFeaturePermissionService } from '../licensing/CentralFeaturePermissionService';
import { ROUTE_PERMISSIONS } from '../../../config/routePermissions';
import {
  isRestaurantPathVisible,
  readRestaurantWorkspaceFilter,
  type RestaurantWorkspaceFilter,
} from '../../../config/restaurantOperatingModels';
import { getActivityGroupMerge, getActivityGroupOrder, isActivityPathHidden } from '../../../config/activityPageVisibility';
import { getActivityNavLabel } from '../../../config/activityNavLabels';
import { getActivityPathCopy } from '../../../config/activityPathCopy';
import { FileText, Folder } from 'lucide-react';
import { CustomizationService } from './CustomizationService';
import { CUSTOM_PAGE_GROUP_LABEL } from '../../../config/customizationCatalog';

export interface NavOverrides {
  hidden: string[];
  hiddenGroups: string[];
  labels: Record<string, string>;
  groupsOrder: string[];
  itemsOrder: Record<string, string[]>;
  groupAssignments: Record<string, string>;
  customGroups?: Array<{ id: string; label: string }>;
}

const LEGACY_GROUP_IDS: Record<string, string> = {
  products: 'inventory',
  partners: 'crm',
  approvals: 'documents',
};

const LEGACY_PATHS: Record<string, string> = {
  '/sales/reservations': '/sales/orders-deposits',
};

const LEGACY_DEFAULT_GROUP_ORDER = [
  'dashboard', 'daily', 'sales', 'inventory', 'products', 'crm', 'purchasing',
  'partners', 'finance', 'operations', 'reports', 'approvals', 'documents', 'system',
];

function parseJson<T>(raw: string | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function parseGroupAssignments(
  raw: string | undefined,
  customGroups: Array<{ id: string }> = [],
): Record<string, string> {
  const parsed = parseJson<unknown>(raw, {});
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
  const knownGroups = new Set([
    ...NAV_GROUPS.map((group) => group.id),
    ...customGroups.map((group) => group.id),
  ]);
  const knownPaths = new Set(NAV_GROUPS.flatMap((group) => group.items.map((item) => item.to)));

  return Object.entries(parsed).reduce<Record<string, string>>((assignments, [savedPath, savedGroupId]) => {
    const path = LEGACY_PATHS[savedPath] ?? savedPath;
    const groupId = typeof savedGroupId === 'string' ? LEGACY_GROUP_IDS[savedGroupId] ?? savedGroupId : '';
    if (knownPaths.has(path) && knownGroups.has(groupId)) {
      assignments[path] = groupId;
    }
    return assignments;
  }, {});
}

function normalizeGroupsOrder(saved: string[]): string[] {
  if (
    saved.length === LEGACY_DEFAULT_GROUP_ORDER.length
    && saved.every((groupId, index) => groupId === LEGACY_DEFAULT_GROUP_ORDER[index])
  ) return [];
  const order = [...new Set(saved.map((groupId) => LEGACY_GROUP_IDS[groupId] ?? groupId))];
  if (order.length > 0 && !order.includes('hr')) {
    const operationsIndex = order.indexOf('operations');
    order.splice(operationsIndex >= 0 ? operationsIndex + 1 : order.length, 0, 'hr');
  }
  return order;
}

function normalizeItemsOrder(saved: Record<string, string[]>): Record<string, string[]> {
  const orders = Object.entries(saved).reduce<Record<string, string[]>>((result, [savedGroupId, paths]) => {
    const groupId = LEGACY_GROUP_IDS[savedGroupId] ?? savedGroupId;
    if (!Array.isArray(paths)) return result;
    const normalizedPaths = paths.map((path) => LEGACY_PATHS[path] ?? path);
    result[groupId] = [...new Set([...(result[groupId] ?? []), ...normalizedPaths])];
    return result;
  }, {});
  const hrOrder = orders.hr ?? [];
  if (hrOrder.length === 0) {
    const hrPaths = new Set(NAV_GROUPS.find((group) => group.id === 'hr')?.items.map((item) => item.to) ?? []);
    const migratedHrOrder = (orders.operations ?? []).filter((path) => hrPaths.has(path));
    if (migratedHrOrder.length > 0) orders.hr = migratedHrOrder;
  }
  return orders;
}

function normalizeLabels(saved: Record<string, string>): Record<string, string> {
  const labels = { ...saved };
  for (const [legacyGroupId, groupId] of Object.entries(LEGACY_GROUP_IDS)) {
    const legacyLabel = labels[`group:${legacyGroupId}`];
    if (legacyLabel !== undefined && labels[`group:${groupId}`] === undefined) {
      labels[`group:${groupId}`] = legacyLabel;
    }
  }
  for (const [legacyPath, path] of Object.entries(LEGACY_PATHS)) {
    if (labels[legacyPath] !== undefined && labels[path] === undefined) labels[path] = labels[legacyPath];
  }
  return labels;
}

function appendLegacyGroupAliases(
  merged: NavGroupDef[],
  labels: Record<string, string>,
): NavGroupDef[] {
  const aliases: NavGroupDef[] = [];
  for (const [legacyGroupId, canonicalGroupId] of Object.entries(LEGACY_GROUP_IDS)) {
    const legacyLabel = labels[`group:${legacyGroupId}`];
    if (legacyLabel === undefined) continue;

    const canonicalGroup = merged.find((group) => group.id === canonicalGroupId);
    if (!canonicalGroup) continue;

    const itemPaths = new Set<string>();
    for (const item of canonicalGroup.items) {
      if (legacyGroupId === 'products' && item.to === '/products') itemPaths.add(item.to);
      else if (legacyGroupId === 'partners' && item.to === '/partners') itemPaths.add(item.to);
      else if (legacyGroupId === 'approvals' && item.to === '/approvals') itemPaths.add(item.to);
      else if (legacyGroupId === 'products' && item.to.startsWith('/products/')) itemPaths.add(item.to);
      else if (legacyGroupId === 'partners' && item.to.startsWith('/partners/')) itemPaths.add(item.to);
      else if (legacyGroupId === 'approvals' && item.to.startsWith('/approvals/')) itemPaths.add(item.to);
    }

    const legacyItems = canonicalGroup.items.filter((item) => itemPaths.has(item.to));
    if (legacyItems.length === 0) continue;

    aliases.push({
      ...canonicalGroup,
      id: legacyGroupId,
      label: legacyLabel,
      items: legacyItems.map((item) => ({
        ...item,
        label: labels[item.to] ?? item.label,
      })),
    });
  }

  return [...merged, ...aliases];
}

/** Administrator-defined pages appended to the static menu at runtime. */
function customPageGroup(): NavGroupDef | null {
  const pages = CustomizationService.listPages(false);
  if (pages.length === 0) return null;
  const items = pages
    .map((page) => ({
      label: CustomizationService.getOverride('page', page.path) || page.label,
      to: page.path,
      icon: FileText,
    }))
    .sort((a, b) => a.label.localeCompare(b.label, 'ar'));
  return {
    id: 'custom',
    label: CUSTOM_PAGE_GROUP_LABEL,
    icon: FileText,
    color: 'text-primary',
    items,
  };
}

export class NavigationService {
  private static readonly pathTerms: Partial<Record<string, BusinessTermKey>> = {
    '/customers': 'entities.customers.plural',
    '/products': 'entities.products.plural',
    '/suppliers': 'entities.suppliers.plural',
    '/inventory': 'modules.inventory',
    '/sales': 'documents.salesInvoices',
    '/projects': 'entities.projects.plural',
    '/reports': 'modules.reports',
    '/operations': 'modules.operations',
    '/purchase-orders': 'modules.purchasing',
    '/purchasing': 'modules.purchasing',
    '/orders': 'documents.orders',
    '/quotations': 'documents.quotations',
    '/purchases/orders': 'documents.purchaseOrders',
    '/purchases': 'documents.purchaseInvoices',
    '/crm': 'modules.crm',
    '/finance': 'modules.finance',
    '/hr': 'modules.hr',
  };

  // Cache for navigation groups to avoid expensive recomputation on every render
  private static navigationGroupsCache = new Map<string, NavGroupDef[]>();
  private static cacheTimestamp = 0;
  private static readonly CACHE_TTL = 5000; // 5 seconds

  private static readonly routePermissions: Array<{ path: string; all?: string[]; any?: string[] }> = [
    ...ROUTE_PERMISSIONS,
  ];

  private static readonly permissionRoutes: Array<{ path: string; all?: string[]; any?: string[] }> = [
    ...NavigationService.routePermissions,
    ...NAV_GROUPS.flatMap((group) =>
      group.items.flatMap((item) => {
        const itemPermissions = [...(item.perms ?? []), ...(item.perm ? [item.perm] : [])];
        const itemAny = item.anyPerms ?? [];
        const groupPermissions = [...(group.perms ?? []), ...(group.perm ? [group.perm] : [])];
        const all = itemPermissions.length || itemAny.length ? itemPermissions : groupPermissions;
        const any = itemAny.length ? itemAny : group.anyPerms ?? [];
        return all.length || any.length
          ? [{ path: item.to, all, any }]
          : [];
      })
    ),
  ];

  public static getRequiredPermission(pathname: string): string | null {
    const groups = NavigationService.getRequiredPermissionGroups(pathname);
    // بعض المسارات تُحمى بأيٍّ من عدة صلاحيات (`any`) بلا صلاحية إلزامية
    // (`all`)، لذا نُعيد أول بديل متاح بدل إرجاع null يوهم بأن المسار غير محمي.
    return groups?.all[0] ?? groups?.any[0] ?? null;
  }

  public static getRequiredPermissions(pathname: string): string[] | null {
    return NavigationService.getRequiredPermissionGroups(pathname)?.all ?? null;
  }

  // permissionRoutes is static, so the longest-prefix match per pathname never
  // changes. Caching it avoids an O(routes) scan for every nav item on each render.
  private static readonly permissionMatchCache = new Map<string, (typeof NavigationService.permissionRoutes)[number] | null>();

  public static getRequiredPermissionGroups(pathname: string): { all: string[]; any: string[] } | null {
    let match: (typeof NavigationService.permissionRoutes)[number] | undefined | null =
      NavigationService.permissionMatchCache.get(pathname);
    if (match === undefined) {
      match = NavigationService.findPermissionRoute(pathname);
      NavigationService.permissionMatchCache.set(pathname, match);
    }

    return match
      ? { all: [...(match.all ?? [])], any: [...(match.any ?? [])] }
      : null;
  }

  private static findPermissionRoute(pathname: string): (typeof NavigationService.permissionRoutes)[number] | null {
    let match: (typeof NavigationService.permissionRoutes)[number] | undefined;
    for (const route of NavigationService.permissionRoutes) {
      if (
        (pathname === route.path || pathname.startsWith(`${route.path}/`))
        && route.path.length > (match?.path.length ?? -1)
      ) {
        match = route;
      }
    }

    return match ?? null;
  }

  public static getOverrides(): NavOverrides {
    const manualHiddenRaw = SettingsService.getValue(NAV_STORAGE_KEYS.hidden);
    const legacyHidden = parseJson<string[]>(SettingsService.getValue('nav.hidden'), []);
    const enabledModules = ModuleRegistryService.getEnabledModuleIds();
    const savedHidden = manualHiddenRaw !== undefined
      ? parseJson<string[]>(manualHiddenRaw, [])
      : legacyHidden.filter((path) => {
          const owner = getModulePathOwner(path);
          return !owner || enabledModules.includes(owner);
        });
    const hiddenGroups = parseJson<string[]>(SettingsService.getValue(NAV_STORAGE_KEYS.hiddenGroups), []);
    const hidden = [...new Set(savedHidden.map((path) => LEGACY_PATHS[path] ?? path))];
    const savedLabels = parseJson<Record<string, string>>(SettingsService.getValue(NAV_STORAGE_KEYS.labels), {});
    const savedGroupsOrder = parseJson<string[]>(SettingsService.getValue(NAV_STORAGE_KEYS.groupsOrder), []);
    const savedItemsOrder = parseJson<Record<string, string[]>>(SettingsService.getValue(NAV_STORAGE_KEYS.itemsOrder), {});
    const savedCustomGroups = parseJson<Array<{ id: string; label: string }>>(SettingsService.getValue(NAV_STORAGE_KEYS.customGroups), []);
    return {
      hidden,
      hiddenGroups: [...new Set(hiddenGroups)],
      labels: normalizeLabels(savedLabels),
      groupsOrder: normalizeGroupsOrder(savedGroupsOrder),
      itemsOrder: normalizeItemsOrder(savedItemsOrder),
      groupAssignments: parseGroupAssignments(SettingsService.getValue(NAV_STORAGE_KEYS.groupAssignments), savedCustomGroups),
      customGroups: savedCustomGroups,
    };
  }

  /** Full merged structure (before permission filtering). */
  public static getGroups(): NavGroupDef[] {
    return NavigationService.merge(NavigationService.getOverrides());
  }

  public static getAccessibleGroups(
    user: User | null,
    workspaceFilter?: RestaurantWorkspaceFilter
  ): NavGroupDef[] {
    const now = Date.now();
    const userId = user?.id ?? 'anonymous';
    const cacheKey = workspaceFilter ? `${userId}:restaurant-workspace:${workspaceFilter}` : userId;

    // Check cache first
    if (now - this.cacheTimestamp < this.CACHE_TTL) {
      const cached = this.navigationGroupsCache.get(cacheKey);
      if (cached) {
        return cached;
      }
    }

    const centralCfg = CentralLicenseService.getCachedConfig();
    const enabledModules = new Set(ModuleRegistryService.getEnabledModuleIds());
    // Single source of truth for per-page visibility (hidden menus + feature flags).
    const isCentralHidden = (path: string) => !CentralFeaturePermissionService.isPageVisible(path);
    const centralAllowed: string[] | null = Array.isArray(centralCfg?.config?.allowedModules)
      ? (centralCfg!.config.allowedModules as string[])
      : null;
    const isModuleAllowed = (path: string) => {
      const localOwner = getModulePathOwner(path);
      if (localOwner && !enabledModules.has(localOwner)) return false;
      if (!centralAllowed) return true;
      const owner = getModulePathOwner(path);
      if (!owner) return true;
      return centralAllowed.includes(owner);
    };


    // The restaurant operating model only hides irrelevant screens from the
    // menu; direct routes stay reachable through their normal permissions.
    const restaurantModel = SettingsService.getValue('restaurant.operating_model') || 'FULL_SERVICE';
    const restaurantLayer = workspaceFilter ?? readRestaurantWorkspaceFilter();
    const isVisibleInRestaurantModel = (path: string) =>
      !path.startsWith('/restaurant') || isRestaurantPathVisible(restaurantModel, path, restaurantLayer);

    const groups = NavigationService.getGroups()
      .map((group) => ({
        ...group,
        items: group.items.filter((item) => {
          if (isCentralHidden(item.to)) return false;
          if (!isVisibleInRestaurantModel(item.to)) return false;
          if (!isModuleAllowed(item.to)) return false;
          const required = NavigationService.getRequiredPermissionGroups(item.to);
          return !required
            || required.all.every((permission) => PermissionService.can(user, permission))
              && (!required.any.length || required.any.some((permission) => PermissionService.can(user, permission)));
        }),
      }))
      .filter((group) => group.items.length > 0);

    // Cache the result
    this.navigationGroupsCache.set(cacheKey, groups);
    this.cacheTimestamp = now;

    // Clean old cache entries
    if (this.navigationGroupsCache.size > 100) {
      const keysToDelete = Array.from(this.navigationGroupsCache.keys()).slice(0, 50);
      keysToDelete.forEach(key => this.navigationGroupsCache.delete(key));
    }

    return groups;
  }

  public static getNavigationGroups(user: User | null): NavGroupDef[] {
    return NavigationService.getAccessibleGroups(user);
  }

  public static getAccessibleRestaurantPaths(user: User | null): string[] {
    return [...new Set(
      NavigationService.getAccessibleGroups(user, 'ALL')
        .flatMap((group) => group.items.map((item) => item.to))
        .filter((path) => path.startsWith('/restaurant'))
    )];
  }

  /** Clear the navigation groups cache (call when settings/config change) */
  public static clearNavigationCache(): void {
    this.navigationGroupsCache.clear();
    this.cacheTimestamp = 0;
  }

  public static getFirstAccessiblePath(user: User | null): string | null {
    return NavigationService.getAccessibleGroups(user)[0]?.items[0]?.to ?? null;
  }

  public static merge(
    source: NavOverrides,
    options: { includeHidden?: boolean } = {}
  ): NavGroupDef[] {
    const { hidden, hiddenGroups, labels, groupsOrder, itemsOrder } = source;
    const hiddenGroupSet = new Set(hiddenGroups ?? []);
    const groupAssignments = source.groupAssignments ?? {};
    const hiddenSet = new Set(hidden);
    const businessType = ModuleRegistryService.getBusinessType();
    const termOverrides = TerminologyService.getOverrides();
    const term = (key: BusinessTermKey) => resolveBusinessTerm(key, {
      businessType,
      language: 'ar',
      overrides: termOverrides,
    });
    const itemLabel = (item: NavGroupDef['items'][number]) =>
      labels[item.to]
      || AppConfigService.getPage(item.to).label
      || getActivityNavLabel(item.to, businessType)
      || getActivityPathCopy(item.to, businessType)?.title
      || (NavigationService.pathTerms[item.to]
        ? term(NavigationService.pathTerms[item.to]!)
        : item.label);

    const activityGroupMerge = getActivityGroupMerge(businessType);
    const assignedItems = NAV_GROUPS.flatMap((defaultGroup) =>
      defaultGroup.items.map((item) => ({
        item,
        groupId: groupAssignments[item.to] ?? activityGroupMerge[defaultGroup.id] ?? defaultGroup.id,
      }))
    );

    const merged = NAV_GROUPS.map((group) => {
      const order = itemsOrder[group.id] || [];
      const rank = new Map(order.map((path, index) => [path, index]));
      const items = assignedItems
        .filter(({ item, groupId }) =>
          groupId === group.id
          && (options.includeHidden || (!hiddenSet.has(item.to) && !isActivityPathHidden(item.to, businessType)))
        )
        .map(({ item }) => item)
        .map((item) => {
          const page = AppConfigService.getPage(item.to);
          return {
            ...item,
            label: itemLabel(item),
            __enabled: page.enabled,
            __order: page.order,
          };
        })
        .filter((item) => item.__enabled)
        .sort((a, b) => {
          const ra = a.__order ?? (rank.has(a.to) ? rank.get(a.to)! : 9999);
          const rb = b.__order ?? (rank.has(b.to) ? rank.get(b.to)! : 9999);
          return ra - rb;
        })
        .map(({ __enabled, __order, ...item }) => item);
      return {
        ...group,
        label: labels[`group:${group.id}`] || group.label,
        items,
      };
    });

    const effectiveGroupsOrder = groupsOrder.length > 0 ? groupsOrder : getActivityGroupOrder(businessType);
    if (effectiveGroupsOrder.length > 0) {
      const groupRank = new Map(effectiveGroupsOrder.map((id, index) => [id, index]));
      merged.sort((a, b) => {
        const ra = groupRank.has(a.id) ? groupRank.get(a.id)! : 9999;
        const rb = groupRank.has(b.id) ? groupRank.get(b.id)! : 9999;
        return ra - rb;
      });
    }

    const customGroupsDefs = (source.customGroups ?? []).map((g) => {
      const order = itemsOrder[g.id] || [];
      const rank = new Map(order.map((path, index) => [path, index]));
      const items = assignedItems
        .filter(({ item, groupId }) =>
          groupId === g.id && !isActivityPathHidden(item.to, businessType)
        )
        .map(({ item }) => item)
        .map((item) => {
          const page = AppConfigService.getPage(item.to);
          return {
            ...item,
            label: itemLabel(item),
            __enabled: page.enabled,
            __order: page.order,
          };
        })
        .filter((item) => item.__enabled)
        .sort((a, b) => {
          const ra = a.__order ?? (rank.has(a.to) ? rank.get(a.to)! : 9999);
          const rb = b.__order ?? (rank.has(b.to) ? rank.get(b.to)! : 9999);
          return ra - rb;
        })
        .map(({ __enabled, __order, ...item }) => item);
      return { id: g.id, label: labels[`group:${g.id}`] || g.label, icon: Folder, color: 'text-muted', items };
    });
    const allMerged: NavGroupDef[] = [...merged, ...customGroupsDefs];
    const customPages = customPageGroup();
    if (customPages && !hiddenGroupSet.has(customPages.id)) allMerged.push(customPages);
    const visibleMerged = allMerged.filter((group) => !hiddenGroupSet.has(group.id) || options.includeHidden);
    return appendLegacyGroupAliases(visibleMerged, labels);
  }

  public static saveOverrides(next: NavOverrides, actor?: User | null): void {
    PermissionService.require(actor ?? null, 'admin.navigation');
    SettingsService.update(
      {
        [NAV_STORAGE_KEYS.hidden]: JSON.stringify(Array.from(new Set(next.hidden))),
       [NAV_STORAGE_KEYS.hiddenGroups]: JSON.stringify(Array.from(new Set(next.hiddenGroups ?? []))),
        [NAV_STORAGE_KEYS.labels]: JSON.stringify(next.labels),
        [NAV_STORAGE_KEYS.groupsOrder]: JSON.stringify(next.groupsOrder),
        [NAV_STORAGE_KEYS.itemsOrder]: JSON.stringify(next.itemsOrder),
        [NAV_STORAGE_KEYS.groupAssignments]: JSON.stringify(next.groupAssignments),
        [NAV_STORAGE_KEYS.customGroups]: JSON.stringify(next.customGroups ?? []),
      },
      actor
    );
  }

  public static reset(): void {
    const actor = AuthService.requireAuth();
    NavigationService.saveOverrides({
      hidden: [],
      hiddenGroups: [],
      labels: {},
      groupsOrder: [],
      itemsOrder: {},
      groupAssignments: {},
    }, actor);
  }

  public static getFlatItems(): { groupId: string; label: string; to: string; perm?: string; perms?: string[] }[] {
    return NavigationService.getGroups().flatMap((group) =>
      group.items.map((item) => ({
        groupId: group.id,
        label: item.label,
        to: item.to,
        perm: item.perm,
        perms: item.perms,
        anyPerms: item.anyPerms,
      }))
    );
  }
}
