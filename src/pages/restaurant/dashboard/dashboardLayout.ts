import type { User } from '../../../types';

/** Widgets that can be shown/hidden/reordered on the restaurant home dashboard. */
export type DashboardWidgetId =
  | 'quickActions' | 'alerts' | 'kpis' | 'modelKpis' | 'liveOps' | 'insights'
  | 'salesAnalysis' | 'menuPerformance' | 'inventory' | 'staff' | 'operations' | 'floor';

export interface DashboardWidgetMeta {
  id: DashboardWidgetId;
  label: string;
  /** Any one of these permissions makes the widget visible to the user. */
  anyOf: string[];
}

export const DASHBOARD_WIDGETS: DashboardWidgetMeta[] = [
  { id: 'quickActions', label: 'اختصارات سريعة', anyOf: ['restaurant.view'] },
  { id: 'alerts', label: 'التنبيهات والإجراءات المطلوبة', anyOf: ['restaurant.view'] },
  { id: 'kpis', label: 'مؤشرات الأداء الرئيسية', anyOf: ['restaurant.reports.view', 'restaurant.view'] },
  { id: 'modelKpis', label: 'مؤشرات نموذج التشغيل', anyOf: ['restaurant.reports.view'] },
  { id: 'liveOps', label: 'حالة التشغيل المباشر', anyOf: ['restaurant.view'] },
  { id: 'insights', label: 'الذكاء والتحليل', anyOf: ['restaurant.reports.view'] },
  { id: 'salesAnalysis', label: 'تحليل المبيعات', anyOf: ['restaurant.reports.view'] },
  { id: 'menuPerformance', label: 'أفضل الأصناف أداءً', anyOf: ['restaurant.reports.view'] },
  { id: 'inventory', label: 'المخزون والتنبيهات', anyOf: ['restaurant.inventory.view', 'restaurant.reports.view'] },
  { id: 'staff', label: 'أداء الموظفين', anyOf: ['restaurant.staff.view', 'restaurant.reports.view'] },
  { id: 'operations', label: 'الطلبات والفواتير والورديات', anyOf: ['restaurant.view'] },
  { id: 'floor', label: 'خريطة الصالة المصغرة', anyOf: ['restaurant.view'] },
];

export interface DashboardLayout {
  id: string;
  name: string;
  order: DashboardWidgetId[];
  hidden: DashboardWidgetId[];
}

export interface DashboardLayoutStore {
  layouts: DashboardLayout[];
  defaultId: string;
}

const ALL_IDS = DASHBOARD_WIDGETS.map((w) => w.id);
export const DEFAULT_LAYOUT_ID = 'default';

export const buildDefaultLayout = (): DashboardLayout => ({
  id: DEFAULT_LAYOUT_ID,
  name: 'التخطيط الافتراضي',
  order: [...ALL_IDS],
  hidden: [],
});

/** Drop unknown widget ids and append widgets added in newer versions. */
export const normalizeLayout = (layout: DashboardLayout): DashboardLayout => {
  const known = new Set<string>(ALL_IDS);
  const order = layout.order.filter((id, i, arr) => known.has(id) && arr.indexOf(id) === i);
  for (const id of ALL_IDS) if (!order.includes(id)) order.push(id);
  return {
    ...layout,
    order,
    hidden: layout.hidden.filter((id, i, arr) => known.has(id) && arr.indexOf(id) === i),
  };
};

const userKey = (user: User | null) => `restaurant.dashboard.layouts.v1.user.${user?.id ?? 'anon'}`;
const roleKey = (user: User | null) => `restaurant.dashboard.layouts.v1.role.${user?.role ?? 'none'}`;

export const parseLayoutStore = (raw: string | null): DashboardLayoutStore | null => {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as DashboardLayoutStore;
    if (!parsed || !Array.isArray(parsed.layouts) || parsed.layouts.length === 0) return null;
    const layouts = parsed.layouts
      .filter((l) => l && typeof l.id === 'string' && Array.isArray(l.order) && Array.isArray(l.hidden))
      .map(normalizeLayout);
    if (layouts.length === 0) return null;
    return {
      layouts,
      defaultId: layouts.some((l) => l.id === parsed.defaultId) ? parsed.defaultId : layouts[0].id,
    };
  } catch {
    return null;
  }
};

const fallbackStore = (): DashboardLayoutStore => ({ layouts: [buildDefaultLayout()], defaultId: DEFAULT_LAYOUT_ID });

/** User layouts win; otherwise the role template, otherwise the built-in layout. */
export const loadLayoutStore = (user: User | null): { store: DashboardLayoutStore; fromRole: boolean } => {
  try {
    const own = parseLayoutStore(localStorage.getItem(userKey(user)));
    if (own) return { store: own, fromRole: false };
    const role = parseLayoutStore(localStorage.getItem(roleKey(user)));
    if (role) return { store: role, fromRole: true };
  } catch { /* storage unavailable */ }
  return { store: fallbackStore(), fromRole: false };
};

export const saveLayoutStore = (user: User | null, store: DashboardLayoutStore): void => {
  try { localStorage.setItem(userKey(user), JSON.stringify(store)); } catch { /* ignore quota errors */ }
};

/** Saves the active store as the template other users with the same role start from. */
export const saveRoleTemplate = (user: User | null, store: DashboardLayoutStore): void => {
  try { localStorage.setItem(roleKey(user), JSON.stringify(store)); } catch { /* ignore */ }
};

export const newLayoutId = () => `layout-${Date.now().toString(36)}`;
