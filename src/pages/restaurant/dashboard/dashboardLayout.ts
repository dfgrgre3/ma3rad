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
  { id: 'staff.workforce', widget: 'staff', label: 'الحضور (موجودون/متأخرون/غائبون)' },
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

/** Drop unknown widget ids and append widgets added in newer versions. */
export const normalizeLayout = (layout: DashboardLayout): DashboardLayout => {
  const known = new Set<string>(ALL_IDS);
  const order = layout.order.filter((id, i, arr) => known.has(id) && arr.indexOf(id) === i);
  for (const id of ALL_IDS) if (!order.includes(id)) order.push(id);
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
