import type { User } from '../../../types';

/** Widgets that can be shown/hidden/reordered on the restaurant home dashboard. */
export type DashboardWidgetId =
  | 'decisions' | 'quickActions' | 'alerts' | 'kpis' | 'profitability' | 'branches' | 'forecast'
  | 'modelKpis' | 'liveOps' | 'insights'
  | 'salesAnalysis' | 'menuPerformance' | 'inventory' | 'staff' | 'operations' | 'floor';

export interface DashboardWidgetMeta {
  id: DashboardWidgetId;
  label: string;
  /** Any one of these permissions makes the widget visible to the user. */
  anyOf: string[];
}

export const DASHBOARD_WIDGETS: DashboardWidgetMeta[] = [
  { id: 'decisions', label: 'مركز القرارات — ماذا يحدث ولماذا وما الإجراء', anyOf: ['restaurant.view'] },
  { id: 'quickActions', label: 'اختصارات سريعة', anyOf: ['restaurant.view'] },
  { id: 'alerts', label: 'التنبيهات والإجراءات المطلوبة', anyOf: ['restaurant.view'] },
  { id: 'kpis', label: 'مؤشرات الأداء الرئيسية', anyOf: ['restaurant.reports.view', 'restaurant.view'] },
  { id: 'profitability', label: 'الربحية والتكلفة والهدف', anyOf: ['restaurant.reports.view'] },
  { id: 'branches', label: 'متابعة الفروع لحظياً', anyOf: ['restaurant.view'] },
  { id: 'forecast', label: 'توقع المبيعات والطلب والمخزون', anyOf: ['restaurant.reports.view'] },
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

export interface DashboardItemMeta { id: string; widget: DashboardWidgetId; label: string }

/** Individual cards / charts inside a widget that can be hidden on their own. */
export const DASHBOARD_ITEMS: DashboardItemMeta[] = [
  { id: 'kpi.grossSales', widget: 'kpis', label: 'إجمالي المبيعات' },
  { id: 'kpi.profit', widget: 'kpis', label: 'صافي الربح' },
  { id: 'kpi.orders', widget: 'kpis', label: 'عدد الطلبات' },
  { id: 'kpi.avgTicket', widget: 'kpis', label: 'متوسط قيمة الطلب' },
  { id: 'kpi.cogs', widget: 'kpis', label: 'تكلفة المواد' },
  { id: 'kpi.margin', widget: 'kpis', label: 'هامش الربح' },
  { id: 'kpi.customers', widget: 'kpis', label: 'عدد العملاء' },
  { id: 'kpi.avgTime', widget: 'kpis', label: 'متوسط وقت الطلب' },
  { id: 'kpi.netSales', widget: 'kpis', label: 'صافي المبيعات' },
  { id: 'kpi.expenses', widget: 'kpis', label: 'المصروفات' },
  { id: 'kpi.openOrders', widget: 'kpis', label: 'الطلبات المفتوحة' },
  { id: 'kpi.topItem', widget: 'kpis', label: 'الأكثر مبيعاً' },
  { id: 'kpi.meals', widget: 'kpis', label: 'عدد الوجبات المباعة' },
  { id: 'kpi.turnover', widget: 'kpis', label: 'معدل دوران الطاولات' },
  { id: 'kpi.grossProfit', widget: 'kpis', label: 'مجمل الربح' },
  { id: 'prof.foodCost', widget: 'profitability', label: 'تكلفة الطعام Food Cost' },
  { id: 'prof.labor', widget: 'profitability', label: 'تكلفة العمالة Labor Cost' },
  { id: 'prof.contribution', widget: 'profitability', label: 'هامش المساهمة' },
  { id: 'prof.expenseRatio', widget: 'profitability', label: 'نسبة المصروفات' },
  { id: 'prof.target', widget: 'profitability', label: 'هدف مبيعات الفترة' },
  { id: 'sales.summary', widget: 'salesAnalysis', label: 'ملخص المبيعات (البطاقات الأربع)' },
  { id: 'sales.daily', widget: 'salesAnalysis', label: 'مخطط المبيعات اليومية' },
  { id: 'sales.branch', widget: 'salesAnalysis', label: 'المبيعات حسب الفرع' },
  { id: 'sales.mode', widget: 'salesAnalysis', label: 'المبيعات حسب نوع الطلب' },
  { id: 'sales.payment', widget: 'salesAnalysis', label: 'المبيعات حسب وسيلة الدفع' },
  { id: 'sales.top', widget: 'salesAnalysis', label: 'أفضل 10 منتجات' },
  { id: 'sales.hour', widget: 'salesAnalysis', label: 'المبيعات حسب الساعة' },
  { id: 'qa.order', widget: 'quickActions', label: 'طلب جديد' },
  { id: 'qa.reservation', widget: 'quickActions', label: 'حجز جديد' },
  { id: 'qa.expense', widget: 'quickActions', label: 'إضافة مصروف' },
  { id: 'qa.item', widget: 'quickActions', label: 'إضافة صنف' },
  { id: 'qa.receive', widget: 'quickActions', label: 'استلام مخزون' },
  { id: 'qa.purchase', widget: 'quickActions', label: 'طلب شراء' },
  { id: 'qa.customer', widget: 'quickActions', label: 'إضافة عميل' },
  { id: 'qa.employee', widget: 'quickActions', label: 'إضافة موظف' },
  { id: 'qa.report', widget: 'quickActions', label: 'تقرير المبيعات' },
  { id: 'live.new', widget: 'liveOps', label: 'طلبات جديدة' },
  { id: 'live.preparing', widget: 'liveOps', label: 'قيد التحضير' },
  { id: 'live.ready', widget: 'liveOps', label: 'جاهزة' },
  { id: 'live.late', widget: 'liveOps', label: 'متأخرة' },
  { id: 'live.occupied', widget: 'liveOps', label: 'طاولات مشغولة' },
  { id: 'live.available', widget: 'liveOps', label: 'طاولات متاحة' },
  { id: 'live.reservations', widget: 'liveOps', label: 'حجوزات قادمة' },
  { id: 'live.stations', widget: 'liveOps', label: 'المحطات المزدحمة الآن' },
  { id: 'menu.chips', widget: 'menuPerformance', label: 'ملخص تصنيفات المنيو' },
  { id: 'menu.table', widget: 'menuPerformance', label: 'جدول الأصناف' },
  { id: 'inv.pending', widget: 'inventory', label: 'طلبات شراء معلقة' },
  { id: 'inv.counts', widget: 'inventory', label: 'جرد به فروق' },
  { id: 'inv.stagnant', widget: 'inventory', label: 'أصناف راكدة' },
  { id: 'inv.expired', widget: 'inventory', label: 'دفعات منتهية' },
  { id: 'inv.expiring', widget: 'inventory', label: 'قريبة من الانتهاء' },
  { id: 'inv.out', widget: 'inventory', label: 'مواد نفدت' },
  { id: 'inv.low', widget: 'inventory', label: 'وصلت لحد إعادة الطلب' },
  { id: 'inv.table', widget: 'inventory', label: 'جدول الأصناف تحت الحد' },
  { id: 'inv.waste', widget: 'inventory', label: 'الهالك المعتمد' },
  { id: 'staff.workforce', widget: 'staff', label: 'الحضور (موجودون/متأخرون/غائبون)' },
  { id: 'staff.coverage', widget: 'staff', label: 'التغطية التشغيلية' },
  { id: 'staff.labor', widget: 'staff', label: 'تكلفة العمالة' },
  { id: 'staff.feedback', widget: 'staff', label: 'تقييمات العملاء' },
  { id: 'staff.table', widget: 'staff', label: 'جدول مبيعات الموظفين' },
  { id: 'ops.orders', widget: 'operations', label: 'آخر الطلبات' },
  { id: 'ops.shifts', widget: 'operations', label: 'الورديات المفتوحة' },
  { id: 'ops.invoices', widget: 'operations', label: 'آخر عمليات البيع' },
  { id: 'ops.due', widget: 'operations', label: 'فواتير مستحقة' },
];
const ALL_ITEM_IDS = new Set(DASHBOARD_ITEMS.map((i) => i.id));

export interface DashboardLayout {
  id: string;
  name: string;
  order: DashboardWidgetId[];
  hidden: DashboardWidgetId[];
  /** Individually hidden cards/charts (optional: older saved layouts lack it). */
  hiddenItems?: string[];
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

/** New executive widgets are inserted after their anchor instead of buried at the end of saved layouts. */
const INSERT_AFTER: Partial<Record<DashboardWidgetId, DashboardWidgetId>> = {
  decisions: 'alerts',
  profitability: 'kpis',
  branches: 'profitability',
  forecast: 'insights',
};

/** Drop unknown widget ids and append widgets added in newer versions. */
export const normalizeLayout = (layout: DashboardLayout): DashboardLayout => {
  const known = new Set<string>(ALL_IDS);
  const order = layout.order.filter((id, i, arr) => known.has(id) && arr.indexOf(id) === i);
  for (const id of ALL_IDS) {
    if (order.includes(id)) continue;
    const anchor = INSERT_AFTER[id];
    const at = anchor ? order.indexOf(anchor) : -1;
    if (at >= 0) order.splice(at + 1, 0, id);
    else order.push(id);
  }
  return {
    ...layout,
    order,
    hidden: layout.hidden.filter((id, i, arr) => known.has(id) && arr.indexOf(id) === i),
    hiddenItems: (layout.hiddenItems ?? []).filter((id, i, arr) => ALL_ITEM_IDS.has(id) && arr.indexOf(id) === i),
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

export type DashboardRolePresetKey = 'owner' | 'generalManager' | 'branchManager' | 'kitchenManager' | 'cashier';

export interface DashboardRolePreset {
  key: DashboardRolePresetKey;
  label: string;
  order: DashboardWidgetId[];
  hidden: DashboardWidgetId[];
}

const ALL_WIDGETS: DashboardWidgetId[] = [...ALL_IDS];

/** Built-in per-role dashboards. Permission filtering still applies at render time. */
export const DASHBOARD_ROLE_PRESETS: DashboardRolePreset[] = [
  {
    key: 'owner', label: 'مالك النشاط',
    order: ['decisions', 'kpis', 'profitability', 'branches', 'forecast', 'alerts', 'insights', 'salesAnalysis', 'menuPerformance', 'inventory', 'staff', 'liveOps', 'operations', 'floor', 'modelKpis', 'quickActions'],
    hidden: [],
  },
  {
    key: 'generalManager', label: 'المدير العام',
    order: ['decisions', 'branches', 'kpis', 'profitability', 'forecast', 'liveOps', 'alerts', 'staff', 'inventory', 'salesAnalysis', 'insights', 'menuPerformance', 'operations', 'floor', 'modelKpis', 'quickActions'],
    hidden: [],
  },
  {
    key: 'branchManager', label: 'مدير الفرع',
    order: ['kpis', 'decisions', 'profitability', 'liveOps', 'staff', 'inventory', 'alerts', 'forecast', 'salesAnalysis', 'insights', 'menuPerformance', 'operations', 'floor', 'branches', 'modelKpis', 'quickActions'],
    hidden: [],
  },
  {
    key: 'kitchenManager', label: 'مدير المطبخ',
    order: ['liveOps', 'decisions', 'kpis', 'menuPerformance', 'inventory', 'forecast', 'alerts', 'insights', 'profitability', 'staff', 'operations', 'floor', 'quickActions', 'salesAnalysis', 'branches', 'modelKpis'],
    hidden: ['branches', 'modelKpis'],
  },
  {
    key: 'cashier', label: 'الكاشير',
    order: ['quickActions', 'liveOps', 'operations', 'floor', 'alerts', 'decisions', 'kpis', 'insights', 'inventory', 'staff', 'salesAnalysis', 'menuPerformance', 'profitability', 'branches', 'forecast', 'modelKpis'],
    hidden: ['profitability', 'branches', 'forecast', 'menuPerformance', 'inventory', 'staff', 'insights', 'salesAnalysis', 'modelKpis'],
  },
];

/** Map any system role spelling (OWNER / RESTAURANT_OWNER / SAAS_OWNER / CASHIER …) to a preset. */
export const getDashboardRolePreset = (role?: string | null): DashboardRolePreset | null => {
  if (!role) return null;
  const normalized = role.toUpperCase().replace(/^(RESTAURANT_|SAAS_)/, '');
  const key: DashboardRolePresetKey | null =
    normalized === 'OWNER' || normalized === 'ADMIN' || normalized === 'SUPER_ADMIN' ? 'owner'
    : normalized === 'GENERAL_MANAGER' || normalized === 'MANAGER' ? 'generalManager'
    : normalized === 'BRANCH_MANAGER' ? 'branchManager'
    : normalized === 'KITCHEN_MANAGER' || normalized === 'CHEF' ? 'kitchenManager'
    : normalized === 'CASHIER' ? 'cashier'
    : null;
  return key ? DASHBOARD_ROLE_PRESETS.find((p) => p.key === key) ?? null : null;
};

export const buildRolePresetLayout = (preset: DashboardRolePreset): DashboardLayout => ({
  id: `preset-${preset.key}`,
  name: `تخطيط ${preset.label}`,
  order: [...new Set([...preset.order, ...ALL_WIDGETS])],
  hidden: [...preset.hidden],
});

/** User layouts win; otherwise the saved role template, then the built-in role preset, otherwise the default layout. */
export const loadLayoutStore = (user: User | null): { store: DashboardLayoutStore; fromRole: boolean } => {
  try {
    const own = parseLayoutStore(localStorage.getItem(userKey(user)));
    if (own) return { store: own, fromRole: false };
    const role = parseLayoutStore(localStorage.getItem(roleKey(user)));
    if (role) return { store: role, fromRole: true };
  } catch { /* storage unavailable */ }
  const preset = getDashboardRolePreset(user?.role);
  if (preset) {
    const layout = buildRolePresetLayout(preset);
    return { store: { layouts: [layout], defaultId: layout.id }, fromRole: true };
  }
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
