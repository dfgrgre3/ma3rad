import { ALL, ROLE_DEFAULTS, MANAGER_RESTRICTED } from './roleDefaults';

/**
 * أدوار المطاعم والمنشآت متعددة الفروع (Permission Engine).
 * تُشتق من أدوار مدمجة قائمة + حزم صلاحيات المطعم، وتُصفّى على الكتالوج
 * الفعلي فلا يُمنح كود غير موجود. نطاق الفرع/القسم/المبلغ/الوقت لا يُحدَّد
 * هنا بل من users.branch_scope وpermission_amount_limits وpermission_conditions.
 */
const known = new Set(ALL);
const only = (codes: string[]): string[] => [...new Set(codes)].filter((c) => known.has(c));
const withoutRestricted = (codes: string[]): string[] => codes.filter((c) => !MANAGER_RESTRICTED.has(c));
const restaurant = (...suffixes: string[]): string[] => suffixes.map((s) => `restaurant.${s}`);
const SELF = ['hr.selfservice.view', 'hr.selfservice.request', 'notifications.view', 'dashboard.view'];

const restaurantAll = ALL.filter((c) => c.startsWith('restaurant.'));
const restaurantNoDelete = restaurantAll.filter((c) => !c.endsWith('.delete') && !c.endsWith('.override'));

export const RESTAURANT_ROLE_NAMES: Record<string, string> = {
  OWNER: 'مالك النشاط',
  GENERAL_MANAGER: 'المدير العام',
  BRANCH_MANAGER: 'مدير الفرع',
  OPERATIONS_MANAGER: 'مدير التشغيل',
  ACCOUNTS_MANAGER: 'مدير الحسابات',
  STOREKEEPER: 'أمين المخزن',
  WAITER: 'الكابتن / النادل',
  CHEF: 'الشيف',
  KITCHEN_MANAGER: 'مدير المطبخ',
  DELIVERY_COORDINATOR: 'مسؤول التوصيل',
  CUSTOMER_SERVICE: 'موظف خدمة العملاء',
};

export const RESTAURANT_ROLE_DEFAULTS: Record<string, string[]> = {
  // تحكم كامل في النشاط (دون صلاحيات منصة SUPER_ADMIN).
  OWNER: ALL.filter((c) => c !== 'admin.data.delete'),
  GENERAL_MANAGER: only([...ROLE_DEFAULTS.MANAGER, 'restaurant.invoices.override', 'branches.access_all', 'restaurant.comparison.view']),
  // مدير الفرع: كل ما للمدير العام عدا الإدارة العليا؛ يُقيَّد بفرعه عبر branch_scope=ASSIGNED.
  BRANCH_MANAGER: only([
    ...withoutRestricted(ROLE_DEFAULTS.MANAGER),
    'restaurant.invoices.override',
  ].filter((c) => c !== 'branches.access_all')),
  OPERATIONS_MANAGER: only([
    ...SELF, ...restaurantNoDelete,
    'inventory.view', 'warehouses.view', 'deliveries.view', 'drivers.view', 'employees.view',
    'reports.view', 'reports.export', 'approvals.view', 'approvals.create', 'documents.view', 'customers.view',
  ]),
  ACCOUNTS_MANAGER: only([...ROLE_DEFAULTS.FINANCE_MANAGER, 'restaurant.invoices.view', 'restaurant.invoices.approve', 'restaurant.invoices.export', 'restaurant.invoices.print', 'restaurant.discounts.approve', 'restaurant.reports.view', 'restaurant.leaks.view', 'restaurant.purchasing.view', 'restaurant.staff.view']),
  STOREKEEPER: only([...ROLE_DEFAULTS.WAREHOUSE, 'restaurant.waste.view', 'restaurant.waste.create', 'restaurant.purchasing.view']),
  WAITER: only([
    ...SELF,
    ...restaurant('view', 'orders.view', 'orders.create', 'orders.update', 'tables.view', 'menu.view',
      'reservations.view', 'invoices.view', 'invoices.cancel_request', 'kitchen.view', 'tasks.view', 'tasks.submit'),
    'customers.view', 'approvals.create',
  ]),
  CHEF: only([
    ...SELF,
    ...restaurant('view', 'kitchen.view', 'kitchen.manage', 'recipes.view', 'menu.view', 'orders.view',
      'waste.view', 'waste.create', 'tasks.view', 'tasks.submit'),
    'inventory.view', 'approvals.create',
  ]),
  KITCHEN_MANAGER: only([
    ...SELF,
    ...restaurant('view', 'kitchen.view', 'kitchen.manage', 'recipes.view', 'recipes.manage', 'menu.view', 'menu.update',
      'orders.view', 'orders.update', 'orders.cancel', 'waste.view', 'waste.create', 'waste.manage', 'waste.approve',
      'tasks.view', 'tasks.submit', 'tasks.manage'),
    'inventory.view', 'warehouses.view', 'reports.view', 'approvals.view', 'approvals.create',
  ]),
  DELIVERY_COORDINATOR: only([
    ...ROLE_DEFAULTS.DISPATCHER,
    ...restaurant('view', 'orders.view', 'delivery.view', 'delivery.manage', 'delivery.zones.manage', 'delivery.assign', 'delivery.settle'),
  ]),
  CUSTOMER_SERVICE: only([
    ...SELF,
    'customers.view', 'customers.create', 'customers.update', 'crm.view', 'crm.create', 'crm.update',
    ...restaurant('view', 'orders.view', 'reservations.view', 'reservations.manage', 'invoices.view', 'delivery.view'),
    'approvals.create',
  ]),
};
