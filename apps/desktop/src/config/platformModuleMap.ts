/**
 * Canonical mapping between platform catalog module codes (platform_modules.code,
 * plan.includedModules, tenant overrides kind='MODULE') and the tenant app's
 * business-module registry ids (MODULE_REGISTRY in ./moduleRegistry).
 *
 * The two catalogs use different codes, so anything crossing the boundary
 * (license issuance, signed tenant configuration) MUST translate through this
 * map — unknown codes are silently dropped by the tenant app.
 *
 * Keep in sync with apps/central-api/lib/platformModuleMap.js.
 */
export const PLATFORM_MODULE_TO_REGISTRY_IDS: Record<string, string[]> = {
  dashboard: [],
  sales: ['sales'],
  pos: ['sales'],
  inventory: ['inventory'],
  purchases: ['purchasing'],
  customers: ['customers'],
  crm: ['customers'],
  finance: ['finance'],
  cashier: ['finance'],
  reports: ['reports'],
  hr: ['hr'],
  projects: ['projects'],
    manufacturing: ['manufacturing'],
  documents: ['documents'],
  restaurant: ['restaurant'],
  operations: ['operations'],
  approvals: ['approvals'],
  branches: ['branches'],
  warehouses: ['warehouses'],
};

/**
 * Registry ids that have no platform code of their own:
 * the optional restaurant add-ons. They follow `restaurant` and are enabled per
 * tenant, so a plan never grants them directly.
 */
export const UNMAPPED_REGISTRY_IDS: readonly string[] = [
  'restaurant_reservations',
  'restaurant_delivery',
  'restaurant_delivery_dispatch',
  'restaurant_crm',
  'restaurant_loyalty',
  'restaurant_coupons',
  'restaurant_feedback',
];

/** Translate platform module codes to tenant registry module ids. */
export const platformCodesToRegistryIds = (codes: string[]): string[] => {
  const out = new Set<string>();
  for (const code of codes ?? []) {
    for (const id of PLATFORM_MODULE_TO_REGISTRY_IDS[code] ?? []) out.add(id);
  }
  return [...out];
};
