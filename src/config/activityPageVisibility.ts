import { getBusinessProfile } from './businessProfiles';
import { getEffectiveBusinessType } from '../services/domains/config/BusinessTypeService';

/**
 * Activity-driven page visibility.
 *
 * Modules already hide whole feature areas; this layer hides individual pages
 * that are irrelevant for the selected activity/family (e.g. no POS
 * for a hospital).
 *
 * Resolution order: activity override → family default → visible.
 * Rules are additive-only: a path must be listed to be hidden.
 */

/** Pages hidden for every activity in a family. */
const FAMILY_HIDDEN_PATHS: Record<string, string[]> = {
  // Retail showrooms: no hotel, workshop bay, school,
  // manufacturing, time-billing or fleets.
  retail: [
    '/hospitality',
    '/workshop',
    '/education',
    '/time-billing',
    '/manufacturing',
    '/construction-estimate',
    '/fleet/dashboard',
    '/vehicles',
    '/drivers',
  ],
  // Distribution/import: B2B — no counter POS, no hotel, workshop,
  // school, manufacturing, or showroom floor (they run warehouses).
  distribution: [
    '/hospitality',
    '/workshop',
    '/education',
    '/time-billing',
    '/manufacturing',
    '/pos',
    '/construction-estimate',
    '/inventory/showroom-stock',
    '/retail',
  ],
  // Manufacturing / factories: factory-operations only — production, plants,
  // warehouses, purchasing, HR, finance, reports, documents and settings.
  // No sales floor, customers/CRM, projects, fleet, deliveries, POS or
  // service-vertical pages.
  manufacturing: [
    '/hospitality',
    '/workshop',
    '/education',
    '/time-billing',
    '/pos',
    '/construction-estimate',
    '/inventory/showroom-stock',
    '/customers/imported-products', '/customers/*/imported-products', '/retail',
    '/promotions',
    '/ceramics',
    '/products/barcodes',
    // Sales & order cycle
    '/sales',
    '/daily/sales',
    '/daily/debts',
    '/quotations',
    '/orders',
    '/returns',
    // Customers / CRM / partners / projects
    '/crm',
    '/customers',
    '/partners',
    '/projects',
    // Fleet & deliveries
    '/fleet/dashboard',
    '/vehicles',
    '/drivers',
    '/deliveries',
    // POS cashier & sales commissions
    '/cashboxes',
    '/employees/commissions',
    // Customer-credit finance pages
    '/finance/receivables',
    '/finance/debts',
    '/finance/other-receivables',
    '/finance/installments',
    '/finance/epayment-settlements',
  ],
  // Construction: sites & contracts — no service-vertical pages.
  construction: [
    '/hospitality',
    '/workshop',
    '/education',
    '/time-billing',
    '/pos',
    '/manufacturing',
    '/inventory/showroom-stock',
    '/customers/imported-products', '/customers/*/imported-products',
    '/promotions',
    '/products/barcodes',
    '/retail',
  ],
  // Transport (workshop): service bay — keeps /workshop, hides the rest.
  transport: [
    '/hospitality',
    '/education',
    '/time-billing',
    '/manufacturing',
    '/construction-estimate',
    '/inventory/showroom-stock',
    '/customers/imported-products', '/customers/*/imported-products',
    '/retail',
  ],
  // Hospitality (hotels): keeps /hospitality. No workshop/school pages.
  hospitality: [
    '/inventory/showroom-stock',
    '/customers/imported-products', '/customers/*/imported-products',
    '/manufacturing',
    '/construction-estimate',
    '/fleet/dashboard',
    '/vehicles',
    '/drivers',
    '/workshop',
    '/education',
    '/retail',
  ],
  // Professional services: offices — keeps /time-billing, hides the rest.
  professional_services: [
    '/manufacturing',
    '/pos',
    '/hospitality',
    '/workshop',
    '/education',
    '/construction-estimate',
    '/fleet/dashboard',
    '/vehicles',
    '/drivers',
    '/promotions',
    '/partners',
    '/deliveries',
    '/inventory/showroom-stock',
    '/customers/imported-products', '/customers/*/imported-products',
    '/retail',
  ],
  // Healthcare: clinics — same office-only surface as professional services.
  healthcare: [
    '/manufacturing',
    '/pos',
    '/hospitality',
    '/workshop',
    '/education',
    '/construction-estimate',
    '/fleet/dashboard',
    '/vehicles',
    '/drivers',
    '/promotions',
    '/partners',
    '/deliveries',
    '/inventory/showroom-stock',
    '/customers/imported-products', '/customers/*/imported-products',
    '/retail',
  ],
  // Education: schools — keeps /education, hides the rest.
  education: [
    '/manufacturing',
    '/pos',
    '/hospitality',
    '/workshop',
    '/time-billing',
    '/construction-estimate',
    '/fleet/dashboard',
    '/vehicles',
    '/drivers',
    '/promotions',
    '/partners',
    '/deliveries',
    '/inventory/showroom-stock',
    '/customers/imported-products', '/customers/*/imported-products',
    '/retail',
  ],
  // Food service (restaurants & cafés): own POS/orders/kitchen/delivery —
  // no hotel, workshop, school, factory, fleet, showroom, retail POS,
  // quotations/orders/returns cycle, projects or customer-credit pages.
  food_service: [
    '/hospitality',
    '/workshop',
    '/education',
    '/time-billing',
    '/manufacturing',
    '/cashboxes',
    '/construction-estimate',
    '/fleet/dashboard',
    '/vehicles',
    '/drivers',
    '/retail',
    '/ceramics',
    '/pos',
    '/inventory/showroom-stock',
    '/customers/imported-products', '/customers/*/imported-products',
    '/promotions',
    '/quotations',
    '/orders',
    '/returns',
    '/projects',
    '/deliveries',
    '/sales/targets',
    '/sales/credit-control',
    '/daily/debts',
    '/finance/receivables',
    '/finance/debts',
    '/finance/other-receivables',
    '/finance/installments',
    '/finance/epayment-settlements',
    '/employees/commissions',
  ],
};

/** Extra pages hidden for a specific activity on top of its family rules. */
const ACTIVITY_HIDDEN_PATHS: Record<string, string[]> = {
  // Ceramics showroom: tiles/porcelain never expire, and imported-customer
  // product tracking belongs to the import/export workflow, not a showroom.
  // Ceramics is a factory/showroom activity. It has NO transport fleet
  // (vehicles/drivers/fleet dashboard) and no promotions or partner registry,
  // but it DOES keep `/deliveries` because sales-order delivery registration
  // is part of its workflow (see test/activity-document-spec.test.ts).
  ceramics: [
    '/inventory/expiry',
    '/customers/imported-products', '/customers/*/imported-products',
    '/retail',
    '/fleet/dashboard',
    '/vehicles',
    '/drivers',
    '/promotions',
    '/partners',
  ],
  // Supermarkets & online stores sell from the warehouse — no display floor.
  food: ['/inventory/showroom-stock'],
  ecommerce: ['/inventory/showroom-stock'],
  // Import/export traders run no delivery fleet of their own.
  import_export: ['/fleet/dashboard', '/vehicles', '/drivers'],
  // Restaurants: HR complaints & labor-relations page is not used.
  restaurant: [
    '/hr/complaints',
    '/hr/overtime',
    '/hr/permissions-missions',
    '/hr/hse',
    '/hr/movements',
    '/hr/onboarding',
    '/hr/shifts',
    // Sales-hub tabs a restaurant does not use.
    '/sales/after-sales',
    '/sales/availability',
    '/sales/cycle',
    '/sales/orders-deposits',
    '/sales/reservations',
    // Inventory-hub tabs a restaurant does not use: transfers & the internal
    // warehouse lifecycle, ledger, counts, valuation, adjustments, ABC
    // analytics, shelf locations/bins, GL reconciliation, serials/IMEI and
    // intercompany supply.
    // Transfers, ledger (stock movements), counts, valuation, adjustments and
    // material issues are visible: restaurants need them for stock control.
    '/inventory/picking',
    '/inventory/packaging',
    '/inventory/bin-putaway',
    '/inventory/analytics',
    '/inventory/locations',
    '/inventory/reconciliation',
    '/inventory/serials',
    '/inventory/intercompany',
    '/inventory/cycle-counting',
    // Product tooling a restaurant does not use.
    '/products/barcodes',
    '/products/units',
    // CRM hub dashboard, activities & campaigns. Leads/pipeline are hidden below
    // because a restaurant does not run a B2B sales pipeline.
    '/crm/hub',
    '/crm/dashboard',
    '/crm/activities',
    '/crm/campaigns',
    // Finance pages a restaurant does not use.
    '/finance/calendar',
    '/finance/fiscal-closing',
    '/finance/cheques',
    '/finance/bank-reconciliation',
    '/finance/treasury',
    '/finance/consistency-audit',
    '/finance/cash-forecast',
    '/finance/intercompany',
    '/finance/product-costing',
    // Factories / plant sites are not part of a restaurant.
    '/factories',
    // Facilities & operating assets management.
    '/facility-management',
    // CMMS equipment-maintenance system.
    '/operations/maintenance',
    // Operations calendar & events.
    '/operations/calendar',
    // Operational quality-management system.
    '/operations/quality',
    // Generic shared pages that do not belong to a restaurant workflow.
    '/customers/ready-deliveries',
    '/crm/leads',
    '/crm/pipeline',
    '/partners',
    '/brands',
    '/pricing',
    '/products/attributes',
    '/purchases/quotations',
    '/purchases/claims',
    '/finance/assets',
    '/finance/consolidation',
    '/finance/budgets-cost-centers',
    '/hr/workforce-planning',
    '/hr/social-insurance',
    '/operations/shifts',
    '/contracts',
    '/reports/category/credit',
  ],
  // Pure logistics/warehousing: no import-document tracking page.
  logistics: ['/customers/imported-products', '/customers/*/imported-products'],
  // Import/export keeps the import-tracking page — it is core to their workflow.
};

/**
 * Paths hidden only on an exact match — unlike ACTIVITY_HIDDEN_PATHS these do
 * not cover child routes. Used for hub landing tabs (e.g. `/inventory`) whose
 * sibling tabs live under the same prefix and must stay visible.
 */
const ACTIVITY_EXACT_HIDDEN_PATHS: Record<string, string[]> = {
  // Restaurants keep the inventory hub dashboard (home page KPIs).
};

/**
 * Back-office and system prefixes every fully-specialized activity keeps:
 * dashboards, reports, approvals, documents, HR, branches/warehouses and the
 * settings/admin/maintenance surface. Module guards still apply on top, so a
 * prefix listed here only stays reachable when its module is enabled.
 */
const SHARED_ACTIVITY_PREFIXES = [
  '/dashboard',
  '/reports',
  '/approvals',
  '/documents',
  '/contracts',
  '/employees',
  '/hr',
  '/branches',
  '/warehouses',
  '/settings',
  '/users',
  '/admin',
  '/notifications',
  '/audit',
  '/security',
  '/backup',
  '/system-health',
  '/data-import',
  '/central-activation',
  '/custom',
];

/** Showroom/retail surface shared by ceramics and showroom activities. */
const RETAIL_ACTIVITY_PREFIXES = [
  '/pos',
  '/sales',
  '/daily',
  '/orders',
  '/quotations',
  '/returns',
  '/retail',
  '/products',
  '/categories',
  '/brands',
  '/pricing',
  '/promotions',
  '/inventory',
  '/customers',
  '/crm',
  '/suppliers',
  '/purchases',
  '/finance',
  '/cashboxes',
  '/partners',
  '/projects',
  '/deliveries',
];

/**
 * Dedicated surface for activities that fully specialize the app: only the
 * listed prefixes stay visible and every other path is hidden. Explicit
 * hidden-path rules above still win inside the allowlist, so family/activity
 * entries keep subtracting pages from the allowed surface.
 */
const ACTIVITY_VISIBLE_PREFIXES: Record<string, string[]> = {
  // سيراميك وبورسلين: showroom retail surface plus the dedicated /ceramics
  // page. No factory floor, hotel, school, fleet, workshop or restaurant POS.
  ceramics: [...SHARED_ACTIVITY_PREFIXES, '/ceramics', ...RETAIL_ACTIVITY_PREFIXES],
  // المعارض ومحلات البيع: same retail surface without the ceramics page.
  showroom: [...SHARED_ACTIVITY_PREFIXES, ...RETAIL_ACTIVITY_PREFIXES],
  // التصنيع والإنتاج: factory-operations only — production, plants, warehouses,
  // purchasing, finance, HR, reports and documents. No sales floor, customers,
  // POS, projects or service-vertical pages.
  manufacturing: [
    ...SHARED_ACTIVITY_PREFIXES,
    '/manufacturing',
    '/inventory',
    '/products',
    '/categories',
    '/brands',
    '/pricing',
    '/suppliers',
    '/purchases',
    '/daily',
    '/finance',
    '/operations',
    '/factories',
    '/facility-management',
    '/logistics',
  ],
  // نشاط آخر مخصص: generic business surface — sales, catalog, stock,
  // customers/CRM, purchasing, finance, projects, time-billing and operations.
  // POS, manufacturing floor, hospitality, workshop, school, fleet and retail
  // pages stay hidden (family + exclusive rules still subtract on top).
  custom: [
    ...SHARED_ACTIVITY_PREFIXES,
    '/sales',
    '/daily',
    '/orders',
    '/quotations',
    '/returns',
    '/products',
    '/categories',
    '/brands',
    '/pricing',
    '/inventory',
    '/customers',
    '/crm',
    '/suppliers',
    '/purchases',
    '/finance',
    '/cashboxes',
    '/projects',
    '/time-billing',
    '/operations',
    '/factories',
    '/facility-management',
    '/logistics',
  ],
  // مطاعم ومقاهي: every /restaurant/* screen plus the shared sales, catalog,
  // stock, customers, finance, operations and reports pages the restaurant
  // profile enables. The generic dashboard, retail POS, manufacturing,
  // fleet, projects, education and hospitality pages stay hidden.
  restaurant: [
    '/restaurant',
    '/sales',
    '/daily',
    '/cashboxes',
    '/products',
    '/categories',
    '/inventory',
    '/customers',
    '/crm',
    '/suppliers',
    '/purchases',
    '/finance',
    '/branches',
    '/warehouses',
    '/operations',
    '/employees',
    '/hr',
    '/reports',
    '/approvals',
    '/documents',
    '/settings',
    '/users',
    '/admin',
    '/notifications',
    '/audit',
    '/security',
    '/backup',
    '/system-health',
    '/data-import',
    '/central-activation',
    '/custom',
  ],
};

/** Landing screen used when the activity hides the generic dashboard. */
const ACTIVITY_HOME_PATHS: Record<string, string> = {
  restaurant: '/restaurant',
};

/**
 * Default sidebar group order per activity (used until an admin saves a custom
 * order). Listed groups come first; the rest keep their declared order.
 */
const ACTIVITY_GROUP_ORDER: Record<string, string[]> = {
  restaurant: [
    'restaurant', 'restaurant-menu', 'restaurant-customers', 'daily', 'sales', 'products-pricing', 'inventory', 'purchasing',
    'crm', 'finance', 'hr', 'reports', 'operations', 'documents', 'system',
  ],
};

/** Sidebar groups folded into another group for an activity (fewer sections). */
const ACTIVITY_GROUP_MERGE: Record<string, Record<string, string>> = {
  restaurant: {
    'warehouse-ops': 'inventory',
    'finance-accounting': 'finance',
    'hr-payroll': 'hr',
    'hr-development': 'hr',
    daily: 'sales',
    crm: 'sales',
    'products-pricing': 'inventory',
    documents: 'reports',
    operations: 'system',
  },
};

export function getActivityGroupMerge(
  businessType: string = getEffectiveBusinessType(),
): Record<string, string> {
  return ACTIVITY_GROUP_MERGE[businessType] ?? {};
}

export function getActivityGroupOrder(
  businessType: string = getEffectiveBusinessType(),
): string[] {
  return ACTIVITY_GROUP_ORDER[businessType] ?? [];
}

export function getActivityHomePath(
  businessType: string = getEffectiveBusinessType(),
): string {
  return ACTIVITY_HOME_PATHS[businessType] ?? '/dashboard';
}

/**
 * Pages that belong to a single activity only — hidden for every other
 * activity regardless of family (e.g. the ceramics showroom page is meaningless
 * for a hotel or an accounting office).
 */
const ACTIVITY_EXCLUSIVE_PATHS: Record<string, string[]> = {
  '/ceramics': ['ceramics'],
  '/restaurant': ['restaurant'],
};

function resolveHiddenPaths(businessType: string): string[] {
  const familyId = getBusinessProfile(businessType)?.familyId;
  const exclusive = Object.entries(ACTIVITY_EXCLUSIVE_PATHS)
    .filter(([, allowed]) => !allowed.includes(businessType))
    .map(([path]) => path);
  return [
    ...exclusive,
    ...(ACTIVITY_HIDDEN_PATHS[businessType] ?? []),
    ...(familyId ? FAMILY_HIDDEN_PATHS[familyId] ?? [] : []),
  ];
}

/** Exact paths hidden for the effective (or given) activity. */
export function getActivityHiddenPaths(
  businessType: string = getEffectiveBusinessType(),
): string[] {
  return [...new Set(resolveHiddenPaths(businessType))];
}

/**
 * True when `pathname` equals a hidden path or sits under it.
 * Hidden entries may contain a `*` segment matching exactly one path segment,
 * so parameterized routes (e.g. per-customer imported-products) can reuse the
 * same rules as their static siblings.
 */
function matchesHiddenPath(hidden: string, pathname: string): boolean {
  if (!hidden.includes('*')) {
    return pathname === hidden || pathname.startsWith(`${hidden}/`);
  }
  const hiddenSegs = hidden.split('/');
  const pathSegs = pathname.split('/');
  if (pathSegs.length !== hiddenSegs.length) return false;
  return hiddenSegs.every((seg, i) => seg === '*' || seg === pathSegs[i]);
}

export function isActivityPathHidden(
  pathname: string,
  businessType: string = getEffectiveBusinessType(),
): boolean {
  if (resolveHiddenPaths(businessType).some((hidden) => matchesHiddenPath(hidden, pathname))) {
    return true;
  }
  if ((ACTIVITY_EXACT_HIDDEN_PATHS[businessType] ?? []).includes(pathname)) {
    return true;
  }
  const visiblePrefixes = ACTIVITY_VISIBLE_PREFIXES[businessType];
  if (!visiblePrefixes) return false;
  return !visiblePrefixes.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

export default getActivityHiddenPaths;
