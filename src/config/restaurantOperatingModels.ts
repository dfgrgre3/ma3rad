import type { RestaurantServiceMode } from '../services/domains/restaurant/types';

/**
 * Restaurant operating models.
 *
 * A restaurant activity is not one product: a quick-service counter, a
 * full-service dining room, a café, a cloud kitchen and a multi-branch chain
 * share the same core engine but need different default screens, modules and
 * KPIs. Each model below composes the existing modules/pages into three
 * workspaces instead of showing every page to everyone:
 *
 *   OPERATIONS   → what a line employee needs to do the job fast.
 *   MANAGEMENT   → what a manager/owner needs to supervise, approve and control.
 *   INTELLIGENCE → what the business needs to learn from its own data.
 *
 * The model only *hides* what is not relevant; nothing is deleted, so an
 * activity can switch model (or combine extra capabilities) at any time.
 */

/** Browser event fired after the selected operating model changes. */
export const RESTAURANT_OPERATING_MODEL_CHANGED_EVENT = 'restaurant:operating-model-changed';

/** Per-device workspace filter: a layer id or ALL. */
export type RestaurantWorkspaceFilter = RestaurantWorkspaceLayer | 'ALL';
export const RESTAURANT_WORKSPACE_LAYER_STORAGE_KEY = 'restaurant.workspace.layer';
export const RESTAURANT_WORKSPACE_LAYER_CHANGED_EVENT = 'restaurant:workspace-layer-changed';

export const readRestaurantWorkspaceFilter = (): RestaurantWorkspaceFilter => {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(RESTAURANT_WORKSPACE_LAYER_STORAGE_KEY) : null;
    return raw === 'OPERATIONS' || raw === 'MANAGEMENT' || raw === 'INTELLIGENCE' ? raw : 'ALL';
  } catch {
    return 'ALL';
  }
};

export const writeRestaurantWorkspaceFilter = (layer: RestaurantWorkspaceFilter): void => {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(RESTAURANT_WORKSPACE_LAYER_STORAGE_KEY, layer);
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
      window.dispatchEvent(new CustomEvent(RESTAURANT_WORKSPACE_LAYER_CHANGED_EVENT, { detail: layer }));
    }
  } catch { /* private mode / storage unavailable */ }
};

export type RestaurantOperatingModelId =
  | 'QSR'
  | 'FULL_SERVICE'
  | 'CAFE'
  | 'HYBRID'
  | 'CLOUD_KITCHEN'
  | 'CHAIN'
  | 'DELIVERY_FIRST'
  | 'RESERVATION_FIRST';

export type RestaurantWorkspaceLayer = 'OPERATIONS' | 'MANAGEMENT' | 'INTELLIGENCE';

export interface RestaurantLayerDefinition {
  id: RestaurantWorkspaceLayer;
  label: string;
  description: string;
}

export const RESTAURANT_LAYERS: RestaurantLayerDefinition[] = [
  {
    id: 'OPERATIONS',
    label: 'التشغيل',
    description: 'شاشات الموظف اليومية: البيع، الصالة، المطبخ، التوصيل، الورديات.',
  },
  {
    id: 'MANAGEMENT',
    label: 'الإدارة والرقابة',
    description: 'المتابعة والاعتماد والتحكم: الطلبات، الهالك، المخزون، المستخدمون، الإعدادات، التدقيق.',
  },
  {
    id: 'INTELLIGENCE',
    label: 'الذكاء والتحليل',
    description: 'التقارير والتحليل: المبيعات، الأصناف، الفروع، الولاء، التقييمات، الهوامش.',
  },
];

/** Human labels for the model KPI ids (used by the dashboard focus strip). */
export const RESTAURANT_KPI_LABELS: Record<string, string> = {
  orders_per_hour: 'طلبات/ساعة',
  avg_prep_time: 'زمن التحضير',
  avg_ticket: 'متوسط الفاتورة',
  cancelled_orders: 'الطلبات الملغاة',
  top_items: 'الأكثر مبيعاً',
  table_turnover: 'دوران الطاولات',
  occupancy_rate: 'نسبة الإشغال',
  waiter_sales: 'مبيعات النُدُل',
  items_per_ticket: 'أصناف/فاتورة',
  peak_hours: 'ساعة الذروة',
  loyalty_redemptions: 'استبدال الولاء',
  restaurant_vs_cafe_sales: 'مطعم مقابل كافيه',
  delivery_time: 'زمن التوصيل',
  delivery_cost: 'تكلفة التوصيل',
  platform_mix: 'مزيج قنوات الطلب',
  driver_settlement: 'تسويات السائقين',
  driver_utilization: 'استغلال السائقين',
  branch_comparison: 'مقارنة الفروع',
  consolidated_sales: 'المبيعات الموحدة',
  branch_margin: 'هامش الفرع',
  waste_rate: 'نسبة الهالك',
  stock_transfers: 'تحويلات المخزون',
  approval_backlog: 'طلبات اعتماد معلقة',
  no_show_rate: 'نسبة عدم الحضور',
  reservation_deposits: 'عرابين الحجوزات',
};

export const RESTAURANT_ROLE_OPERATIONAL_HOMES: Record<string, string> = {
  RESTAURANT_CASHIER: '/restaurant/pos',
  RESTAURANT_WAITER: '/restaurant/floor',
  RESTAURANT_CHEF: '/restaurant/kitchen',
  RESTAURANT_KITCHEN_MANAGER: '/restaurant/kitchen',
  RESTAURANT_DELIVERY_OFFICER: '/restaurant/delivery/dispatch',
  RESTAURANT_DRIVER: '/restaurant/delivery',
  RESTAURANT_CUSTOMER_SERVICE: '/restaurant/orders',
};

export type RestaurantCapability =
  | 'TABLES'
  | 'RESERVATIONS'
  | 'WAITLIST'
  | 'DELIVERY'
  | 'DRIVER_DISPATCH'
  | 'QR_MENU'
  | 'LOYALTY'
  | 'COUPONS'
  | 'SHIFTS'
  | 'KITCHEN_STATIONS'
  | 'RECIPES'
  | 'MULTI_BRANCH'
  | 'WASTE'
  | 'PURCHASING';

export interface RestaurantOperatingModel {
  id: RestaurantOperatingModelId;
  name: { ar: string; en: string };
  description: string;
  /** Module ids (see moduleRegistry) enabled by default for this model. */
  modules: string[];
  /** Service modes enabled in POS/orders for this model. */
  serviceModes: RestaurantServiceMode[];
  /** Optional capabilities on top of the core restaurant module. */
  capabilities: RestaurantCapability[];
  /** Route paths grouped by workspace layer. A path belongs to exactly one layer. */
  layers: Record<RestaurantWorkspaceLayer, string[]>;
  /** Landing screen for each workspace. */
  home: Record<RestaurantWorkspaceLayer, string>;
  /** KPI ids used by the model dashboard. */
  kpis: string[];
  /** Suggested role codes from the restaurant business profile. */
  defaultRoles: string[];
}

const OPERATIONS_CORE = ['/restaurant/pos', '/restaurant/orders', '/restaurant/tasks', '/restaurant/kitchen', '/restaurant/kds'];

const MANAGEMENT_CORE = [
  '/restaurant',
  '/restaurant/chain-hq',
  '/restaurant/menu',
  '/restaurant/modifiers',
  '/restaurant/waste',
  '/restaurant/stock-control',
  '/restaurant/purchasing',
  '/restaurant/audit',
  '/restaurant/settings',
  '/restaurant/settings/stock-policy',
];

const INTELLIGENCE_CORE = ['/restaurant/reports'];

const FLOOR_PATHS = ['/restaurant/floor', '/restaurant/tables'];
const RESERVATION_PATHS = ['/restaurant/reservations'];
const DELIVERY_PATHS = ['/restaurant/delivery', '/restaurant/delivery/dispatch'];
const CRM_PATHS = ['/restaurant/customers', '/restaurant/loyalty', '/restaurant/coupons', '/restaurant/gift-cards', '/restaurant/feedback'];
const SHIFT_PATHS = ['/restaurant/shifts'];
const RECIPE_PATHS = ['/restaurant/recipes'];

const PREPARATION_PATHS = ['/restaurant/prep-plan', '/restaurant/prep-batches'];
const QR_ORDER_PATHS = ['/restaurant/online-orders'];
const MANAGEMENT_DETAIL_PATHS = [
  '/restaurant/alerts',
  '/restaurant/haccp',
  '/restaurant/inventory',
  '/restaurant/maintenance',
  '/restaurant/nutrition',
  '/restaurant/staff',
  '/restaurant/supplier-contracts',
];
const INTELLIGENCE_DETAIL_PATHS = [
  '/restaurant/intelligence',
  '/restaurant/item-360',
  '/restaurant/menu-engineering',
  '/restaurant/orders-analysis',
  '/restaurant/profit-leaks',
  '/restaurant/scheduled-reports',
];

const unique = <T,>(values: T[]): T[] => Array.from(new Set(values));

const model = (input: Omit<RestaurantOperatingModel, 'home'> & Partial<Pick<RestaurantOperatingModel, 'home'>>): RestaurantOperatingModel => ({
  ...input,
  layers: {
    OPERATIONS: unique(input.layers.OPERATIONS),
    MANAGEMENT: unique(input.layers.MANAGEMENT),
    INTELLIGENCE: unique(input.layers.INTELLIGENCE),
  },
  home: {
    OPERATIONS: input.layers.OPERATIONS[0] ?? '/restaurant/pos',
    MANAGEMENT: '/restaurant',
    INTELLIGENCE: '/restaurant/reports',
    ...(input.home ?? {}),
  },
});

export const RESTAURANT_OPERATING_MODELS: RestaurantOperatingModel[] = [
  model({
    id: 'QSR',
    name: { ar: 'مطعم وجبات سريعة', en: 'Quick-service restaurant' },
    description: 'كاونتر وسفري بسرعة عالية: POS، مطبخ، طابور، بدون صالة أو حجوزات.',
    modules: ['restaurant', 'sales', 'inventory', 'customers'],
    serviceModes: ['COUNTER', 'TAKEAWAY'],
    capabilities: ['SHIFTS', 'KITCHEN_STATIONS', 'QR_MENU'],
    layers: {
      OPERATIONS: [...OPERATIONS_CORE, ...SHIFT_PATHS, ...PREPARATION_PATHS, ...QR_ORDER_PATHS],
      MANAGEMENT: [...MANAGEMENT_CORE, ...CRM_PATHS, ...MANAGEMENT_DETAIL_PATHS],
      INTELLIGENCE: [...INTELLIGENCE_CORE, ...INTELLIGENCE_DETAIL_PATHS],
    },
    kpis: ['orders_per_hour', 'avg_prep_time', 'avg_ticket', 'cancelled_orders', 'top_items'],
    defaultRoles: ['RESTAURANT_OWNER', 'RESTAURANT_BRANCH_MANAGER', 'RESTAURANT_CASHIER', 'RESTAURANT_KITCHEN_MANAGER', 'RESTAURANT_CHEF'],
  }),
  model({
    id: 'FULL_SERVICE',
    name: { ar: 'مطعم خدمة كاملة', en: 'Full-service restaurant' },
    description: 'صالة وطاولات ونُدُل وحجوزات ومطبخ متعدد المحطات وفوترة كاملة.',
    modules: ['restaurant', 'restaurant_reservations', 'restaurant_delivery', 'restaurant_crm', 'restaurant_loyalty', 'restaurant_feedback', 'sales', 'inventory', 'customers', 'manufacturing'],
    serviceModes: ['DINE_IN', 'TAKEAWAY', 'DELIVERY'],
    capabilities: ['TABLES', 'RESERVATIONS', 'DELIVERY', 'WAITLIST', 'KITCHEN_STATIONS', 'RECIPES', 'SHIFTS', 'LOYALTY'],
    layers: {
      OPERATIONS: [...OPERATIONS_CORE, ...FLOOR_PATHS, ...RESERVATION_PATHS, ...DELIVERY_PATHS, ...SHIFT_PATHS, ...PREPARATION_PATHS, ...QR_ORDER_PATHS],
      MANAGEMENT: [...MANAGEMENT_CORE, ...RECIPE_PATHS, ...CRM_PATHS, ...MANAGEMENT_DETAIL_PATHS],
      INTELLIGENCE: [...INTELLIGENCE_CORE, ...INTELLIGENCE_DETAIL_PATHS],
    },
    kpis: ['table_turnover', 'occupancy_rate', 'avg_ticket', 'avg_prep_time', 'waiter_sales', 'cancelled_orders'],
    defaultRoles: [
      'RESTAURANT_OWNER', 'RESTAURANT_GENERAL_MANAGER', 'RESTAURANT_BRANCH_MANAGER', 'RESTAURANT_OPERATIONS_MANAGER',
      'RESTAURANT_CASHIER', 'RESTAURANT_WAITER', 'RESTAURANT_KITCHEN_MANAGER', 'RESTAURANT_CHEF', 'RESTAURANT_CUSTOMER_SERVICE',
    ],
  }),
  model({
    id: 'CAFE',
    name: { ar: 'كافيه', en: 'Café' },
    description: 'بيع سريع مع إضافات وأحجام وولاء، مطبخ خفيف وسفري، وبدون صالة معقدة.',
    modules: ['restaurant', 'restaurant_loyalty', 'restaurant_coupons', 'restaurant_feedback', 'sales', 'inventory', 'customers'],
    serviceModes: ['COUNTER', 'TAKEAWAY', 'DINE_IN'],
    capabilities: ['LOYALTY', 'COUPONS', 'KITCHEN_STATIONS', 'SHIFTS', 'QR_MENU'],
    layers: {
      OPERATIONS: [...OPERATIONS_CORE, ...SHIFT_PATHS, ...PREPARATION_PATHS, ...QR_ORDER_PATHS],
      MANAGEMENT: [...MANAGEMENT_CORE, ...CRM_PATHS, ...MANAGEMENT_DETAIL_PATHS],
      INTELLIGENCE: [...INTELLIGENCE_CORE, ...INTELLIGENCE_DETAIL_PATHS],
    },
    kpis: ['avg_ticket', 'items_per_ticket', 'peak_hours', 'loyalty_redemptions', 'top_items'],
    defaultRoles: ['RESTAURANT_OWNER', 'RESTAURANT_BRANCH_MANAGER', 'RESTAURANT_CASHIER', 'RESTAURANT_CHEF', 'RESTAURANT_CUSTOMER_SERVICE'],
  }),
  model({
    id: 'HYBRID',
    name: { ar: 'مطعم وكافيه معاً', en: 'Restaurant + café' },
    description: 'نشاط مزدوج: منيو ومحطات مطعم وكافيه، صالة وحجوزات وبيع سريع.',
    modules: ['restaurant', 'restaurant_reservations', 'restaurant_delivery', 'restaurant_crm', 'restaurant_loyalty', 'restaurant_coupons', 'restaurant_feedback', 'sales', 'inventory', 'customers', 'manufacturing'],
    serviceModes: ['DINE_IN', 'TAKEAWAY', 'COUNTER', 'DELIVERY'],
    capabilities: ['TABLES', 'RESERVATIONS', 'DELIVERY', 'LOYALTY', 'COUPONS', 'KITCHEN_STATIONS', 'RECIPES', 'SHIFTS', 'QR_MENU'],
    layers: {
      OPERATIONS: [...OPERATIONS_CORE, ...FLOOR_PATHS, ...RESERVATION_PATHS, ...DELIVERY_PATHS, ...SHIFT_PATHS, ...PREPARATION_PATHS, ...QR_ORDER_PATHS],
      MANAGEMENT: [...MANAGEMENT_CORE, ...RECIPE_PATHS, ...CRM_PATHS, ...MANAGEMENT_DETAIL_PATHS],
      INTELLIGENCE: [...INTELLIGENCE_CORE, ...INTELLIGENCE_DETAIL_PATHS],
    },
    kpis: ['restaurant_vs_cafe_sales', 'table_turnover', 'avg_ticket', 'top_items', 'peak_hours'],
    defaultRoles: ['RESTAURANT_OWNER', 'RESTAURANT_GENERAL_MANAGER', 'RESTAURANT_BRANCH_MANAGER', 'RESTAURANT_CASHIER', 'RESTAURANT_WAITER', 'RESTAURANT_CHEF', 'RESTAURANT_CUSTOMER_SERVICE'],
  }),
  model({
    id: 'CLOUD_KITCHEN',
    name: { ar: 'مطبخ سحابي', en: 'Cloud kitchen' },
    description: 'بدون صالة: طلبات توصيل ومطبخ مركزي وتوزيع سائقين.',
    modules: ['restaurant', 'restaurant_delivery', 'restaurant_delivery_dispatch', 'restaurant_crm', 'sales', 'inventory', 'customers'],
    serviceModes: ['DELIVERY', 'TAKEAWAY'],
    capabilities: ['DELIVERY', 'DRIVER_DISPATCH', 'KITCHEN_STATIONS', 'WASTE'],
    layers: {
      OPERATIONS: [...OPERATIONS_CORE, ...DELIVERY_PATHS, ...SHIFT_PATHS, ...PREPARATION_PATHS, ...QR_ORDER_PATHS],
      MANAGEMENT: [...MANAGEMENT_CORE, ...CRM_PATHS, ...MANAGEMENT_DETAIL_PATHS],
      INTELLIGENCE: [...INTELLIGENCE_CORE, ...INTELLIGENCE_DETAIL_PATHS],
    },
    kpis: ['avg_prep_time', 'delivery_time', 'cancelled_orders', 'platform_mix', 'driver_settlement'],
    defaultRoles: ['RESTAURANT_OWNER', 'RESTAURANT_OPERATIONS_MANAGER', 'RESTAURANT_KITCHEN_MANAGER', 'RESTAURANT_CHEF', 'RESTAURANT_DELIVERY_OFFICER', 'RESTAURANT_DRIVER'],
  }),
  model({
    id: 'CHAIN',
    name: { ar: 'سلسلة مطاعم متعددة الفروع', en: 'Multi-branch chain' },
    description: 'إدارة مركزية للفروع: مقارنة الأداء، منيو وأسعار موحدة، تحويلات مخزون، اعتمادات.',
    modules: ['restaurant', 'restaurant_reservations', 'restaurant_delivery', 'restaurant_crm', 'restaurant_loyalty', 'restaurant_coupons', 'restaurant_feedback', 'sales', 'inventory', 'customers', 'manufacturing', 'purchasing', 'branches', 'warehouses', 'finance', 'reports', 'approvals'],
    serviceModes: ['DINE_IN', 'TAKEAWAY', 'DELIVERY', 'COUNTER'],
    capabilities: ['MULTI_BRANCH', 'TABLES', 'RESERVATIONS', 'DELIVERY', 'LOYALTY', 'COUPONS', 'KITCHEN_STATIONS', 'RECIPES', 'SHIFTS', 'WASTE', 'PURCHASING'],
    layers: {
      OPERATIONS: [...OPERATIONS_CORE, ...FLOOR_PATHS, ...RESERVATION_PATHS, ...DELIVERY_PATHS, ...SHIFT_PATHS, ...PREPARATION_PATHS, ...QR_ORDER_PATHS],
      MANAGEMENT: [...MANAGEMENT_CORE, ...RECIPE_PATHS, ...CRM_PATHS, ...MANAGEMENT_DETAIL_PATHS],
      INTELLIGENCE: [...INTELLIGENCE_CORE, ...INTELLIGENCE_DETAIL_PATHS, '/restaurant/branch-comparison'],
    },
    kpis: ['branch_comparison', 'consolidated_sales', 'branch_margin', 'waste_rate', 'stock_transfers', 'approval_backlog'],
    defaultRoles: ['SAAS_OWNER', 'RESTAURANT_OWNER', 'RESTAURANT_GENERAL_MANAGER', 'RESTAURANT_BRANCH_MANAGER', 'RESTAURANT_OPERATIONS_MANAGER', 'RESTAURANT_ACCOUNTANT', 'RESTAURANT_WAREHOUSE_MANAGER', 'RESTAURANT_PURCHASING', 'RESTAURANT_AUDITOR'],
  }),
  model({
    id: 'DELIVERY_FIRST',
    name: { ar: 'مطعم يعتمد على التوصيل', en: 'Delivery-first restaurant' },
    description: 'التوصيل هو القلب: مناطق، سائقون، تسويات، وتجربة تغليف.',
    modules: ['restaurant', 'restaurant_delivery', 'restaurant_delivery_dispatch', 'restaurant_crm', 'restaurant_loyalty', 'restaurant_coupons', 'sales', 'inventory', 'customers'],
    serviceModes: ['DELIVERY', 'TAKEAWAY', 'DINE_IN'],
    capabilities: ['DELIVERY', 'DRIVER_DISPATCH', 'LOYALTY', 'COUPONS', 'KITCHEN_STATIONS', 'SHIFTS'],
    layers: {
      OPERATIONS: [...OPERATIONS_CORE, ...DELIVERY_PATHS, ...SHIFT_PATHS, ...PREPARATION_PATHS, ...QR_ORDER_PATHS],
      MANAGEMENT: [...MANAGEMENT_CORE, ...CRM_PATHS, ...MANAGEMENT_DETAIL_PATHS],
      INTELLIGENCE: [...INTELLIGENCE_CORE, ...INTELLIGENCE_DETAIL_PATHS],
    },
    kpis: ['delivery_time', 'delivery_cost', 'cancelled_orders', 'platform_mix', 'avg_ticket', 'driver_utilization'],
    defaultRoles: ['RESTAURANT_OWNER', 'RESTAURANT_BRANCH_MANAGER', 'RESTAURANT_OPERATIONS_MANAGER', 'RESTAURANT_CASHIER', 'RESTAURANT_DELIVERY_OFFICER', 'RESTAURANT_DRIVER', 'RESTAURANT_CHEF'],
  }),
  model({
    id: 'RESERVATION_FIRST',
    name: { ar: 'مطعم يعتمد على الحجوزات والطاولات', en: 'Reservation-first restaurant' },
    description: 'الحجز والطاولة هما محور التشغيل: قائمة انتظار، عرابين، خريطة صالة، دوران طاولات.',
    modules: ['restaurant', 'restaurant_reservations', 'restaurant_crm', 'restaurant_loyalty', 'restaurant_feedback', 'sales', 'inventory', 'customers'],
    serviceModes: ['DINE_IN', 'TAKEAWAY'],
    capabilities: ['TABLES', 'RESERVATIONS', 'WAITLIST', 'LOYALTY', 'KITCHEN_STATIONS', 'SHIFTS'],
    layers: {
      OPERATIONS: [...OPERATIONS_CORE, ...FLOOR_PATHS, ...RESERVATION_PATHS, ...SHIFT_PATHS, ...PREPARATION_PATHS],
      MANAGEMENT: [...MANAGEMENT_CORE, ...CRM_PATHS, ...MANAGEMENT_DETAIL_PATHS],
      INTELLIGENCE: [...INTELLIGENCE_CORE, ...INTELLIGENCE_DETAIL_PATHS],
    },
    kpis: ['occupancy_rate', 'table_turnover', 'no_show_rate', 'avg_ticket', 'reservation_deposits'],
    defaultRoles: ['RESTAURANT_OWNER', 'RESTAURANT_BRANCH_MANAGER', 'RESTAURANT_OPERATIONS_MANAGER', 'RESTAURANT_CASHIER', 'RESTAURANT_WAITER', 'RESTAURANT_CUSTOMER_SERVICE'],
  }),
];

export interface RestaurantBehaviorProfile {
  /** Service mode preselected for a new order. */
  defaultServiceMode: RestaurantServiceMode;
  /** Tables/waiter controls are relevant. */
  showTables: boolean;
  /** Delivery address/zone controls are relevant. */
  showDelivery: boolean;
  /** Reservation screens are relevant. */
  showReservations: boolean;
  /** Counter-style quick flow (no floor/table). */
  quickService: boolean;
}

const MODEL_BY_ID = new Map(RESTAURANT_OPERATING_MODELS.map((entry) => [entry.id, entry]));

export const getRestaurantOperatingModel = (id: string): RestaurantOperatingModel | undefined =>
  MODEL_BY_ID.get(id as RestaurantOperatingModelId);

/** Behavioral flags derived from a model's capabilities (used by POS/floors). */
export const getRestaurantBehavior = (id: string): RestaurantBehaviorProfile => {
  const model = getRestaurantOperatingModel(id) ?? MODEL_BY_ID.get('FULL_SERVICE')!;
  const capabilities = new Set(model.capabilities);
  return {
    defaultServiceMode: model.serviceModes[0] ?? 'COUNTER',
    showTables: capabilities.has('TABLES'),
    showDelivery: capabilities.has('DELIVERY') || model.serviceModes.includes('DELIVERY'),
    showReservations: capabilities.has('RESERVATIONS'),
    quickService: !capabilities.has('TABLES') && model.serviceModes.includes('COUNTER'),
  };
};

export const listRestaurantOperatingModels = (): RestaurantOperatingModel[] => [...RESTAURANT_OPERATING_MODELS];

/** Returns the preferred workspace home, falling back to an accessible path. */
export const getRestaurantWorkspaceHome = (
  modelId: string,
  layer: RestaurantWorkspaceLayer,
  availablePaths: string[],
  preferredPath?: string
): string | null => {
  const entry = getRestaurantOperatingModel(modelId);
  if (!entry) return null;
  if (
    preferredPath
    && availablePaths.includes(preferredPath)
    && resolveRestaurantLayer(modelId, preferredPath) === layer
  ) return preferredPath;
  const preferred = entry.home[layer];
  if (availablePaths.includes(preferred)) return preferred;
  return availablePaths.find((path) => resolveRestaurantLayer(modelId, path) === layer) ?? null;
};

export const getRestaurantWorkspaceHomeForRole = (
  modelId: string,
  role: string,
  layer: RestaurantWorkspaceLayer,
  availablePaths: string[]
): string | null => getRestaurantWorkspaceHome(
  modelId,
  layer,
  availablePaths,
  layer === 'OPERATIONS' ? RESTAURANT_ROLE_OPERATIONAL_HOMES[role] : undefined
);

/** All restaurant paths a model exposes, regardless of layer. */
export const getRestaurantModelPaths = (id: string): string[] => {
  const entry = getRestaurantOperatingModel(id);
  if (!entry) return [];
  return unique(Object.values(entry.layers).flat());
};

/** Which workspace owns a path for the selected model. */
export const resolveRestaurantLayer = (modelId: string, pathname: string): RestaurantWorkspaceLayer | null => {
  const entry = getRestaurantOperatingModel(modelId);
  if (!entry) return null;
  const normalized = pathname.split('?')[0].replace(/\/+$/, '') || '/';
  for (const layer of RESTAURANT_LAYERS) {
    if (entry.layers[layer.id].includes(normalized)) return layer.id;
  }
  // Nested pages inherit their parent path's layer (e.g. /settings/stock-policy).
  // `/restaurant` is the dashboard root, not a parent of every restaurant page:
  // only a real sub-page (e.g. /restaurant/settings/stock-policy) inherits.
  const parent = RESTAURANT_LAYERS
    .flatMap((layer) => entry.layers[layer.id].map((path) => ({ layerId: layer.id, path })))
    .filter(({ path }) => path !== '/restaurant' && normalized.startsWith(`${path}/`))
    .sort((a, b) => b.path.length - a.path.length)[0];
  return parent?.layerId ?? null;
};

/** True when the path is relevant to the model (used to hide, never delete, navigation). */
export const isRestaurantPathInModel = (modelId: string, pathname: string): boolean =>
  resolveRestaurantLayer(modelId, pathname) !== null;

/** Model relevance + optional workspace-layer filter (ALL keeps every model path). */
export const isRestaurantPathVisible = (
  modelId: string,
  pathname: string,
  filter: RestaurantWorkspaceFilter = 'ALL'
): boolean => {
  const layer = resolveRestaurantLayer(modelId, pathname);
  if (!layer) return false;
  return filter === 'ALL' || layer === filter;
};
