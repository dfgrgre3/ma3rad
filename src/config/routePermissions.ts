/**
 * خريطة صلاحيات المسارات — مصدر واحد يغطي كل صفحة في التطبيق.
 *
 * كل عنصر يحدد صلاحية أو أكثر (`all` يجب توفرها كلها، `any` يكفي واحد منها).
 * تُدمج هذه القائمة مع صلاحيات عناصر القوائم في `NavigationService`، ويُختار
 * أطول مسار مطابق حتى تُحمى الصفحات الفرعية (مثل /products/:id) تلقائياً.
 */
export interface RoutePermissionRule {
  path: string;
  all?: string[];
  any?: string[];
}

export const DATA_IMPORT_ACCESS_PERMISSIONS = [
  'settings.import.view',
  'settings.import.execute',
  'admin.data.import',
  'admin.data',
  'customers.create',
  'suppliers.create',
  'categories.create',
  'brands.create',
  'products.create',
  'employees.manage',
  'warehouses.manage',
];

export const ROUTE_PERMISSIONS: RoutePermissionRule[] = [
  // الرئيسية
  { path: '/dashboard', all: ['dashboard.view'] },
  { path: '/dashboard/tasks' },
  { path: '/dashboard/executive', any: ['dashboard.executive.view', 'dashboard.view'] },
  { path: '/tools', all: ['dashboard.view'] },

  // العمليات اليومية
  { path: '/daily/sales', any: ['sales.view', 'sales.create'] },
  { path: '/daily/purchases', any: ['purchases.view', 'purchases.create'] },
  { path: '/daily/expenses', any: ['cashier.expense', 'finance.expenses.view'] },
  { path: '/daily/debts', any: ['finance.debts.view', 'finance.receivables.view'] },

  // المبيعات ونقطة البيع
  { path: '/pos', any: ['sales.pos.view', 'sales.create'] },
  { path: '/hospitality', any: ['orders.view'] },
  { path: '/workshop', all: ['operations.view'] },
  { path: '/education', all: ['customers.view'] },
  { path: '/ceramics', all: ['sales.view'] },
  { path: '/retail', all: ['sales.view'] },
  { path: '/time-billing', all: ['projects.view'] },
  { path: '/sales', all: ['sales.view'] },
  { path: '/sales/analytics', any: ['sales.analytics.view', 'sales.view'] },
  { path: '/sales/cycle', any: ['sales.cycle.view', 'sales.view'] },
  { path: '/sales/statement', all: ['customers.view', 'sales.view', 'finance.debts.view'] },
  { path: '/sales/orders-deposits', any: ['sales.orders_deposits.view', 'sales.reservations.view', 'sales.view'] },
  { path: '/sales/reservations', any: ['sales.reservations.view', 'sales.view'] },
  { path: '/sales/after-sales', any: ['sales.after_sales.view', 'sales.view'] },
  { path: '/quotations', all: ['quotations.view'] },
  { path: '/construction-estimate', any: ['quotations.view', 'quotations.create', 'projects.view'] },
  { path: '/orders', all: ['orders.view'] },
  { path: '/returns', all: ['returns.view'] },

  // المنتجات والتسعير
  { path: '/products', all: ['products.view'] },
  { path: '/products/catalog', any: ['products.view', 'categories.view', 'brands.view'] },
  { path: '/products/attributes', any: ['products.attributes.view', 'products.view'] },
  { path: '/products/barcodes', any: ['products.barcodes.print', 'products.view'] },
  { path: '/products/units', all: ['products.view'] },
  { path: '/categories', all: ['categories.view'] },
  { path: '/brands', all: ['brands.view'] },
  { path: '/pricing', all: ['pricing.view'] },
  { path: '/promotions', all: ['promotions.view'] },

  // المخزون
  { path: '/inventory', all: ['inventory.view'] },
  { path: '/inventory/hub', any: ['inventory.view', 'inventory.transfer', 'inventory.count', 'inventory.adjust'] },
  { path: '/inventory/ledger', any: ['inventory.ledger.view', 'inventory.view'] },
  { path: '/inventory/counts', all: ['inventory.count'] },
  { path: '/inventory/valuation', any: ['inventory.valuation.view', 'inventory.view'] },
  { path: '/inventory/adjustments', any: ['inventory.view', 'inventory.adjust', 'inventory.adjustment.approve', 'inventory.adjustment.post'] },
  { path: '/inventory/stock-reservations', any: ['inventory.reservations.view', 'inventory.view'] },
  { path: '/inventory/reservations', any: ['inventory.reservations.view', 'inventory.view'] },
  { path: '/inventory/reorder-planning', any: ['inventory.reorder.view', 'inventory.view'] },
  { path: '/inventory/locations', any: ['inventory.locations.view', 'inventory.view'] },
  { path: '/inventory/damage-quarantine', any: ['inventory.damage.view', 'inventory.adjust'] },
  { path: '/inventory/reconciliation', any: ['inventory.reconciliation.view', 'inventory.view'] },
  { path: '/inventory/expiry', any: ['inventory.view', 'inventory.adjust'] },
  { path: '/inventory/serials', any: ['inventory.serials.view', 'inventory.view'] },
  { path: '/inventory/intercompany', any: ['companies.view', 'ui.companies.intercompany.view', 'inventory.transfer'] },

  // الفروع والمخازن
  { path: '/branches', all: ['branches.view'] },
  { path: '/factories', any: ['branches.view', 'ui.branches.factories.view'] },
  { path: '/factories/dashboard', any: ['branches.view', 'ui.branches.factories.view', 'manufacturing.view', 'operations.view'] },
  { path: '/warehouses', all: ['warehouses.view'] },

  // علاقات العملاء
  { path: '/crm/hub', any: ['crm.view', 'crm.dashboard.view', 'customers.view'] },
  { path: '/crm/dashboard', any: ['crm.dashboard.view', 'crm.view'] },
  { path: '/crm/leads', any: ['crm.leads.view', 'crm.view'] },
  { path: '/crm/pipeline', any: ['crm.pipeline.view', 'crm.view'] },
  { path: '/crm/activities', any: ['crm.activities.view', 'crm.view'] },
  { path: '/crm/campaigns', any: ['crm.campaigns.view', 'crm.view'] },
  { path: '/partners', all: ['partners.view'] },
  { path: '/customers', all: ['customers.view'] },
  { path: '/customers/imported-products', all: ['sales.view'] },
  { path: '/customers/ready-deliveries', all: ['sales.view'] },

  // المشتريات
  { path: '/purchases', all: ['purchases.view'] },
  { path: '/purchases/requests', any: ['purchases.requests.view', 'purchases.view'] },
  { path: '/purchases/quotations', any: ['purchases.quotations.view', 'purchases.view'] },
  { path: '/purchases/orders', any: ['purchases.orders.view', 'purchases.view'] },
  { path: '/purchases/receipts', any: ['purchases.receipts.view', 'purchases.view'] },
  { path: '/purchases/incoming', any: ['purchases.incoming.view', 'purchases.view'] },
  { path: '/purchases/returns', all: ['purchases.return'] },
  { path: '/purchases/claims', any: ['purchases.claims.view', 'purchases.view'] },
  { path: '/purchases/statement', any: ['purchases.statement.view', 'finance.debts.view'] },
  { path: '/suppliers', all: ['suppliers.view'] },

  // المالية
  { path: '/cashboxes', all: ['cashier.view'] },
  { path: '/finance', all: ['finance.view'] },
  { path: '/finance/calendar', all: ['finance.view'] },
  { path: '/finance/receivables', any: ['finance.debts.view', 'finance.receivables.view', 'finance.installments.view', 'finance.installments.manage'] },
  { path: '/finance/debts', all: ['finance.debts.view'] },
  { path: '/finance/other-receivables', any: ['finance.view', 'finance.receivables.view'] },
  { path: '/finance/installments', all: ['finance.view'] },
  { path: '/finance/expenses', all: ['cashier.expense'] },
  { path: '/finance/accounts', any: ['finance.accounts.view', 'finance.view'] },
  { path: '/finance/journal', any: ['finance.journal.view', 'finance.view'] },
  { path: '/finance/cheques', any: ['finance.cheques.view', 'finance.view'] },
  { path: '/finance/fiscal-closing', any: ['finance.view', 'finance.close'] },
  { path: '/finance/bank-reconciliation', any: ['finance.bank_reconciliation.view', 'finance.view'] },
  { path: '/finance/consistency-audit', any: ['finance.view'] },
  { path: '/finance/budgets-cost-centers', any: ['finance.budgets.view', 'finance.view'] },
  { path: '/finance/cash-forecast', any: ['finance.cash_forecast.view', 'finance.view'] },
  { path: '/finance/epayment-settlements', any: ['finance.epayments.view', 'finance.view'] },
  { path: '/finance/assets', any: ['finance.assets.view', 'finance.view'] },
  { path: '/finance/consolidation', any: ['ui.finance.consolidation.view', 'finance.view'] },
  { path: '/finance/intercompany', any: ['ui.finance.intercompany_ledger.view', 'finance.view'] },

  // المشاريع والعمليات
  { path: '/projects/execution', all: ['projects.view'] },
  { path: '/projects/sites', all: ['projects.view'] },
  { path: '/projects/boq', all: ['projects.view'] },
  { path: '/projects', all: ['projects.view'] },
  // لوحة الأسطول: طبقة الخدمات تتطلب operations.view، والمحتوى يحتاج صلاحية
  // مجال واحدة على الأقل — مطابق لشرط FleetDashboardPage وقسم لوحة المعلومات.
  { path: '/fleet/dashboard', all: ['operations.view'], any: ['operations.fleet.view', 'deliveries.view', 'vehicles.view', 'drivers.view'] },
  { path: '/facility-management', any: ['operations.view'] },
  { path: '/deliveries', all: ['deliveries.view'] },
  { path: '/drivers', all: ['drivers.view'] },
  { path: '/vehicles', all: ['vehicles.view'] },
  { path: '/employees', all: ['employees.view'] },
  { path: '/employees/attendance', any: ['employees.attendance.view', 'employees.view'] },
  { path: '/employees/payroll', all: ['employees.payroll.view'] },
  { path: '/employees/commissions', any: ['employees.commissions.view', 'employees.payroll.view'] },
  { path: '/employees/leave', all: ['hr.leave.view'] },
  { path: '/hr/permissions-missions', all: ['hr.leave.view'] },
  { path: '/hr/overtime', any: ['employees.attendance.manage', 'employees.view'] },
  { path: '/employees/contracts', all: ['hr.contracts.view'] },
  { path: '/employees/documents', all: ['hr.documents.view'] },
  { path: '/employees/recruitment', all: ['hr.recruitment.view'] },
  { path: '/manufacturing', all: ['manufacturing.view'] },
  { path: '/manufacturing/shop-floor', any: ['manufacturing.view', 'manufacturing.orders.execute'] },
  { path: '/manufacturing/routing', all: ['manufacturing.view'] },
  {
    path: '/operations/shifts',
    any: ['operations.view', 'cashier.view', 'employees.attendance.view', 'manufacturing.view'],
  },
  {
    path: '/operations/calendar',
    any: ['operations.view', 'cashier.view', 'employees.attendance.view', 'manufacturing.view', 'deliveries.view'],
  },
  { path: '/operations/maintenance', any: ['operations.view', 'manufacturing.maintenance.view'] },
  { path: '/operations/quality', any: ['operations.view', 'manufacturing.quality.view'] },
  { path: '/hr/dashboard', any: ['hr.dashboard.view', 'employees.view'] },
  { path: '/hr/shifts', any: ['employees.attendance.manage', 'employees.view'] },
  { path: '/hr/incentives', all: ['employees.payroll.view'] },
  { path: '/hr/hse', any: ['employees.view', 'employees.payroll.view'] },
  { path: '/hr/complaints', any: ['employees.view', 'employees.payroll.view'] },
  { path: '/hr/movements', any: ['employees.view', 'employees.payroll.view'] },
  { path: '/hr/reports', any: ['employees.payroll.view', 'reports.view'] },
  { path: '/hr/notifications', any: ['notifications.view', 'employees.view'] },
  { path: '/approvals/workflows', all: ['approvals.view'] },
  { path: '/contracts/commercial', all: ['contracts.view'] },
  { path: '/settings/company', any: ['settings.view', 'companies.view'] },

  // التقارير
  { path: '/reports', all: ['reports.view'] },
  { path: '/reports/category/finance', all: ['reports.financial.view'] },
  { path: '/reports/category/credit', all: ['reports.financial.view'] },
  { path: '/reports/category/sales', all: ['reports.sales.view'] },
  { path: '/reports/category/inventory', any: ['reports.purchases.view', 'reports.inventory.view'] },
  { path: '/reports/category', all: ['reports.view'] },
  { path: '/reports/tax', all: ['reports.tax.view'] },
  { path: '/reports/profit-loss', all: ['reports.profit_loss.view'] },
  { path: '/reports/statements', all: ['reports.financial.view'] },
  { path: '/reports/sales', all: ['reports.sales.view'] },
  { path: '/reports/pos', all: ['reports.pos.view'] },
  { path: '/reports/purchases', all: ['reports.purchases.view'] },

  // الموافقات والمستندات والأمان
  { path: '/approvals', all: ['approvals.view'] },
  { path: '/documents', any: ['documents.view', 'contracts.view'] },
  { path: '/contracts', all: ['contracts.view'] },
  { path: '/notifications', all: ['notifications.view'] },
  { path: '/audit', all: ['audit.view'] },
  { path: '/security', any: ['security.view', 'sessions.view'] },
  { path: '/central-activation', all: ['admin.license.manage'] },
  { path: '/admin', any: ['admin.view', 'users.view', 'roles.view', 'roles.manage', 'admin.navigation', 'admin.data', 'audit.view', 'settings.view'] },
  { path: '/admin/sync', any: ['admin.view', 'ui.admin.sync_center.view'] },
  { path: '/admin/sync-conflicts', all: ['admin.view'] },
  { path: '/admin/data-deletion', all: ['admin.data.delete'] },

  // الإعدادات والنظام
  { path: '/data-import/types', any: ['settings.dynamic_data.view', 'settings.view'] },
  { path: '/data-import', any: DATA_IMPORT_ACCESS_PERMISSIONS },
  { path: '/settings', any: ['settings.view', 'settings.backup', 'settings.app_config.view', 'settings.config_studio.view'] },
  { path: '/settings/app-configuration', any: ['settings.app_config.view', 'settings.view'] },
  { path: '/settings/configuration-studio', any: ['settings.config_studio.view', 'settings.view'] },
  { path: '/settings/approvals', any: ['approvals.view', 'approvals.settings.manage', 'settings.view', 'settings.backup'] },
  { path: '/settings/license-mode', any: ['settings.license_mode.view', 'settings.license_mode.manage', 'admin.license.manage', 'settings.view'] },
  { path: '/settings/devices', any: ['settings.view', 'settings.printers.manage'] },
  { path: '/users', all: ['users.view'] },
  { path: '/backup', all: ['settings.backup'] },
  { path: '/system-health', all: ['settings.health.view'] },
];
