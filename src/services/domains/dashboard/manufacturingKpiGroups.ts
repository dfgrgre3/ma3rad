import { AuthService } from '../auth/AuthService';
import { PermissionService } from '../auth/PermissionService';
import { AccountingService, type DashboardMetrics } from '../finance/AccountingService';
import { DebtService } from '../finance/DebtService';
import { InventoryService } from '../inventory/InventoryService';
import { InventoryValuationService, type InventoryKpi } from '../inventory/InventoryValuationService';
import { InventoryIntelligenceService } from '../inventory/InventoryIntelligenceService';
import { ExpiryService } from '../inventory/ExpiryService';
import { OrderService } from '../sales/OrderService';
import { PurchaseOrderService } from '../purchases/PurchaseOrderService';
import { ApprovalService } from '../approvals/ApprovalService';
import { EmployeeService } from '../hr/EmployeeService';
import { AttendanceService } from '../hr/AttendanceService';
import { ManufacturingService } from '../manufacturing/ManufacturingService';
import type {
  DowntimeRecord, MaintenanceRecord, ProductionOrder, QualityCheck, WipOrder, WorkCenter,
} from '../manufacturing/ManufacturingService';
import type { ActivityKpiGroup } from './ActivityDashboardService';
import { CeramicMath } from '../../../utils/products/ceramicMath';
import { localDateString } from '../../../utils/shared/date';

/**
 * Grouped KPI cards for the manufacturing activity dashboard.
 *
 * Builds the five indicator groups requested for the factory dashboard:
 * production, inventory, sales & purchasing, quality & maintenance, employees.
 * Every source loads independently through safe()/safeAsync() so a missing
 * permission or failed query degrades that card to «—» instead of breaking
 * the whole panel. Groups the actor cannot view at all are omitted entirely.
 */

interface KpiContext {
  warnings: string[];
}

export interface ManufacturingKpiSource {
  metrics: DashboardMetrics | null;
  orders: ProductionOrder[];
  analytics: ReturnType<ManufacturingService['getManufacturingAnalytics']> | null;
  qualityChecks: QualityCheck[];
  maintenance: MaintenanceRecord[];
  workCenters: WorkCenter[];
  wip: { orders: WipOrder[]; totalMaterialCost: number; totalQuantity: number } | null;
  ctx: KpiContext;
}

const num = (n: unknown): number => Number(n) || 0;
const int = (n: unknown): string => n == null ? DASH : num(n).toLocaleString('ar-EG');
const money = (n: unknown): string => n == null ? DASH : CeramicMath.formatCurrency(num(n));
const pct = (n: number | null | undefined): string => n == null ? DASH : `${num(n).toFixed(1)}%`;
const DASH = '—';

function reason(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.length > 160 ? `${message.slice(0, 157)}…` : message;
}

function safe<T>(ctx: KpiContext, source: string, fn: () => T, fallback: T): T {
  try {
    return fn();
  } catch (error) {
    ctx.warnings.push(`${source}: ${reason(error)}`);
    return fallback;
  }
}

function safeAsync<T>(ctx: KpiContext, source: string, promise: Promise<T>, fallback: T): Promise<T> {
  return promise.catch((error) => {
    ctx.warnings.push(`${source}: ${reason(error)}`);
    return fallback;
  });
}

/** Group visibility follows the actor's permissions; fail-open only without a session. */
function canSeeAny(permissions: string[]): boolean {
  try {
    const actor = AuthService.getCurrentUser();
    if (!actor) return true;
    return PermissionService.canAny(actor, permissions);
  } catch {
    return true;
  }
}

const PRODUCTION_PERMS = ['manufacturing.view', 'manufacturing.orders.view', 'manufacturing.orders.execute', 'manufacturing.wip.view'];
const INVENTORY_PERMS = ['inventory.view', 'ui.inventory.valuation.view', 'ui.reports.inventory.view'];
const SALES_PURCHASING_PERMS = ['sales.view', 'purchases.view'];
const QUALITY_MAINTENANCE_PERMS = ['manufacturing.view', 'manufacturing.orders.view', 'manufacturing.quality.view', 'manufacturing.maintenance.view'];
const EMPLOYEE_PERMS = ['employees.view', 'employees.attendance.view', 'hr.dashboard.view'];

const OPEN_ORDER_STATUSES = new Set(['PLANNED', 'RELEASED', 'IN_PROGRESS']);

export async function buildManufacturingKpiGroups(src: ManufacturingKpiSource): Promise<ActivityKpiGroup[]> {
  const { metrics: m, orders, analytics, qualityChecks, maintenance, workCenters, wip, ctx } = src;
  const today = localDateString();
  const month = today.slice(0, 7);
  const monthStart = `${month}-01`;
  const groups: ActivityKpiGroup[] = [];

  /* ─── المجموعة الأولى: مؤشرات الإنتاج ─────────────────────────────── */
  if (canSeeAny(PRODUCTION_PERMS)) {
    const activeOrders = orders.filter((o) => o.status !== 'CANCELLED');
    const openOrders = activeOrders.filter((o) => OPEN_ORDER_STATUSES.has(o.status));
    const completedThisMonth = activeOrders.filter(
      (o) => o.status === 'COMPLETED' && (o.completedAt || '').startsWith(month),
    );
    // producedQty is cumulative; for completed orders fall back to the planned
    // quantity when no partial receipt was recorded.
    const producedOf = (o: ProductionOrder) =>
      num(o.producedQty) || (o.status === 'COMPLETED' ? num(o.quantity) : 0);
    const producedThisMonth =
      completedThisMonth.reduce((s, o) => s + producedOf(o), 0) +
      openOrders.reduce((s, o) => s + num(o.producedQty), 0);
    const plannedTotal = activeOrders.reduce((s, o) => s + num(o.quantity), 0);
    const producedTotal = activeOrders.reduce((s, o) => s + producedOf(o), 0);
    const achievement = plannedTotal > 0 ? Math.round((producedTotal / plannedTotal) * 1000) / 10 : null;
    const ordersThisMonth = activeOrders.filter((o) => (o.createdAt || '').startsWith(month)).length;
    const efficiencyValues = (analytics?.workCenterEfficiency ?? [])
      .map((w) => w.efficiencyPercent)
      .filter((v): v is number => v != null);
    const avgEfficiency = efficiencyValues.length
      ? efficiencyValues.reduce((s, v) => s + v, 0) / efficiencyValues.length
      : null;

    groups.push({
      id: 'production',
      title: 'مؤشرات الإنتاج',
      cards: [
        { id: 'total_output', label: 'إجمالي الإنتاج', value: int(producedThisMonth), hint: 'قطعة هذا الشهر', to: '/reports/mfg-production-kpis' },
        { id: 'target_achievement', label: 'تحقيق المستهدف', value: pct(achievement), hint: 'الفعلي ÷ المخطط', to: '/reports/mfg-production-kpis' },
        { id: 'orders_count', label: 'أوامر الإنتاج', value: int(ordersThisMonth), hint: 'أوامر جديدة هذا الشهر', to: '/manufacturing?tab=orders' },
        { id: 'open_orders', label: 'أوامر قيد التنفيذ', value: int(openOrders.length), hint: 'لم تُغلق بعد', to: '/manufacturing?tab=orders' },
        { id: 'wip_value', label: 'قيمة تحت التصنيع', value: wip ? money(wip.totalMaterialCost) : DASH, hint: wip ? `${int(wip.totalQuantity)} وحدة` : undefined, to: '/manufacturing?tab=floor' },
        { id: 'efficiency', label: 'كفاءة مراكز العمل', value: pct(avgEfficiency), to: '/manufacturing?tab=costing' },
      ],
    });
  }

  /* ─── المجموعة الثانية: مؤشرات المخزون ────────────────────────────── */
  if (canSeeAny(INVENTORY_PERMS)) {
    const valuation = await safeAsync<InventoryKpi | null>(
      ctx, 'تقييم المخزون', new InventoryValuationService().getKpi(), null,
    );
    const reorder = safe(ctx, 'تخطيط إعادة الطلب', () => new InventoryService().getReorderPlanning(), null);
    const deadStock = safe(ctx, 'المخزون الراكد', () => new InventoryIntelligenceService().getDeadStock({ days: 90, limit: 200 }), null);
    const expiryStats = safe(ctx, 'ملخص الصلاحية', () => new ExpiryService().getDashboardStats(), null);

    const belowReorder = reorder?.filter(
      (r) => r.stockStatus === 'REORDER_NEEDED' || r.stockStatus === 'CRITICAL',
    ).length;
    const outOfStock = reorder?.filter((r) => r.stockStatus === 'OUT_OF_STOCK').length;
    const deadStockValue = deadStock?.reduce((s, r) => s + num(r.stockValue), 0) ?? null;
    const expiryCount = expiryStats ? expiryStats.expiringCount + expiryStats.expiredCount : null;

    groups.push({
      id: 'inventory',
      title: 'مؤشرات المخزون',
      cards: [
        {
          id: 'stock_value',
          label: 'قيمة المخزون',
          value: money(valuation ? valuation.totalValue : m?.inventoryValuationCost),
          hint: 'التقييم بتكلفة الشراء',
          to: '/inventory/valuation',
        },
        {
          id: 'items_count',
          label: 'عدد الأصناف',
          value: int(valuation?.totalSkus),
          hint: 'أصناف لها رصيد بالمخازن',
          to: '/inventory',
        },
        {
          id: 'below_reorder',
          label: 'أصناف تحت حد الطلب',
          value: int(belowReorder ?? m?.lowStockCount),
          hint: 'بلغت حد إعادة الطلب',
          to: '/inventory/reorder-planning',
        },
        {
          id: 'out_of_stock',
          label: 'أصناف نفدت',
          value: int(outOfStock ?? m?.outOfStockCount ?? valuation?.zeroStockCount),
          hint: 'رصيد صفري أو غير كافٍ',
          tone: (outOfStock ?? m?.outOfStockCount ?? valuation?.zeroStockCount) ? 'warning' : 'default',
          to: '/inventory/reorder-planning',
        },
        {
          id: 'dead_stock',
          label: 'مخزون راكد',
          value: int(deadStock?.length),
          hint: deadStockValue != null ? `بلا حركة 90 يوم · ${money(deadStockValue)}` : 'بلا حركة 90 يوم',
          to: '/inventory',
        },
        {
          id: 'near_expiry',
          label: 'أصناف قاربت صلاحيتها',
          value: int(expiryCount),
          hint: expiryStats && expiryStats.expiredCount > 0 ? `${int(expiryStats.expiredCount)} منتهية الصلاحية` : 'تقترب من الانتهاء',
          tone: expiryStats ? (expiryStats.expiredCount > 0 ? 'negative' : 'warning') : 'default',
          to: '/inventory/expiry',
        },
      ],
    });
  }

  /* ─── المجموعة الثالثة: المبيعات والمشتريات ────────────────────────── */
  if (canSeeAny(SALES_PURCHASING_PERMS)) {
    const salesOrders = safe(ctx, 'طلبات البيع', () => new OrderService().getOrders(), null);
    const purchaseReport = await safeAsync<Awaited<ReturnType<AccountingService['getPurchaseReportAsync']>> | null>(
      ctx, 'مشتريات الشهر', new AccountingService().getPurchaseReportAsync(monthStart, today), null,
    );
    const purchaseOrders = safe(ctx, 'أوامر الشراء', () => new PurchaseOrderService().getAllOrders(), null);
    const pendingApprovals = safe(
      ctx, 'اعتمادات المشتريات', () => new ApprovalService().getRequests('PENDING', '', 'PURCHASE_ORDER'), null,
    );

    const openSalesOrders = (salesOrders ?? []).filter((o) => o.status !== 'COMPLETED' && o.status !== 'CANCELLED');
    const salesOrdersThisMonth = (salesOrders ?? []).filter(
      (o) => (o.date || '').startsWith(month) && o.status !== 'CANCELLED',
    ).length;
    const overdueOrders = openSalesOrders.filter((o) => o.expectedDeliveryDate && o.expectedDeliveryDate < today);
    const openPurchaseOrders = (purchaseOrders ?? []).filter((o) =>
      ['DRAFT', 'SENT', 'CONFIRMED', 'PARTIAL'].includes(o.status),
    );
    const pendingApprovalCount = pendingApprovals?.length;
    const supplierDues = m?.totalPayables ?? safe(ctx, 'مستحقات الموردين', () => new DebtService().getTotals().payable, null);

    groups.push({
      id: 'sales_purchasing',
      title: 'المبيعات والمشتريات',
      cards: [
        { id: 'total_sales', label: 'إجمالي المبيعات', value: money(m?.monthSales), hint: 'هذا الشهر', to: '/sales/analytics' },
        { id: 'sales_orders', label: 'طلبات البيع', value: int(salesOrders ? salesOrdersThisMonth : null), hint: 'طلبات جديدة هذا الشهر', to: '/orders' },
        {
          id: 'overdue_orders',
          label: 'الطلبات المتأخرة',
          value: int(salesOrders ? overdueOrders.length : null),
          hint: 'تجاوزت موعد التسليم',
          tone: overdueOrders.length ? 'negative' : 'default',
          to: '/orders',
        },
        { id: 'total_purchases', label: 'إجمالي المشتريات', value: money(purchaseReport?.totalPurchases), hint: 'هذا الشهر', to: '/purchases' },
        {
          id: 'pending_purchase_orders',
          label: 'أوامر شراء معلقة',
          value: int(pendingApprovalCount ?? (purchaseOrders ? openPurchaseOrders.length : null)),
          hint: openPurchaseOrders.length ? `${int(openPurchaseOrders.length)} أمر شراء مفتوح` : 'تنتظر الاعتماد',
          tone: (pendingApprovalCount ?? openPurchaseOrders.length) ? 'warning' : 'default',
          to: '/approvals',
        },
        { id: 'supplier_dues', label: 'مستحقات الموردين', value: money(supplierDues), to: '/finance/debts' },
      ],
    });
  }

  /* ─── المجموعة الرابعة: الجودة والصيانة ────────────────────────────── */
  if (canSeeAny(QUALITY_MAINTENANCE_PERMS)) {
    const runningCenters = new Set<string>();
    for (const order of orders) {
      for (const op of order.operations ?? []) {
        if (op.status === 'IN_PROGRESS' && op.workCenterId) runningCenters.add(op.workCenterId);
      }
    }
    const activeCenters = workCenters.filter((w) => Number(w.isActive) !== 0);
    const downtimeToday: DowntimeRecord[] = safe(
      ctx, 'توقفات اليوم', () => new ManufacturingService().getDowntimeRecords({ from: today, to: today }), [],
    );
    const stoppedCenters = new Set(
      downtimeToday.map((d) => d.workCenterId).filter((id): id is string => !!id && !runningCenters.has(id)),
    );

    const scrapQty = qualityChecks.reduce(
      (s, q) => s + (q.disposition === 'SCRAP' ? num(q.dispositionQty) : 0), 0,
    );
    const producedTotal = orders
      .filter((o) => o.status !== 'CANCELLED')
      .reduce((s, o) => s + (num(o.producedQty) || (o.status === 'COMPLETED' ? num(o.quantity) : 0)), 0);
    const rejectedQty = num(analytics?.quality.rejectedQty);
    const scrapBase = scrapQty > 0 ? scrapQty : rejectedQty;
    const scrapRate = producedTotal > 0 ? (scrapBase / producedTotal) * 100 : null;
    const openRejections = qualityChecks.filter((q) => q.result === 'FAIL' && q.disposition === 'NONE').length;
    const openMaintenance = maintenance.filter((r) => r.status === 'SCHEDULED' || r.status === 'IN_PROGRESS');
    const overdueMaintenance = openMaintenance.filter(
      (r) => r.status === 'SCHEDULED' && r.scheduledDate && r.scheduledDate < today,
    ).length;

    groups.push({
      id: 'quality_maintenance',
      title: 'الجودة والصيانة',
      cards: [
        { id: 'accepted_rate', label: 'نسبة المنتجات المقبولة', value: pct(analytics?.quality.yieldPercent), hint: 'المقبول ÷ المفحوص', to: '/manufacturing?tab=quality' },
        { id: 'scrap_rate', label: 'نسبة الهالك', value: pct(scrapRate), hint: 'الهالك ÷ إجمالي الإنتاج', to: '/manufacturing?tab=quality' },
        {
          id: 'open_rejections',
          label: 'حالات رفض الجودة',
          value: int(openRejections),
          hint: 'رفض بانتظار قرار',
          tone: openRejections ? 'warning' : 'default',
          to: '/manufacturing?tab=quality',
        },
        {
          id: 'machines_running',
          label: 'المراكز العاملة',
          value: int(runningCenters.size),
          hint: `من ${int(activeCenters.length)} مركز تشغيل`,
          to: '/manufacturing?tab=workCenters',
        },
        {
          id: 'machines_stopped',
          label: 'مراكز متوقفة',
          value: int(stoppedCenters.size),
          hint: 'توقف مسجل اليوم',
          tone: stoppedCenters.size ? 'warning' : 'default',
          to: '/manufacturing?tab=workCenters',
        },
        {
          id: 'open_maintenance',
          label: 'أوامر الصيانة المفتوحة',
          value: int(openMaintenance.length),
          hint: overdueMaintenance ? `${int(overdueMaintenance)} متأخرة عن موعدها` : 'غير منتهية',
          tone: overdueMaintenance ? 'warning' : 'default',
          to: '/manufacturing?tab=maintenance',
        },
      ],
    });
  }

  /* ─── المجموعة الخامسة: مؤشرات الموظفين ────────────────────────────── */
  if (canSeeAny(EMPLOYEE_PERMS)) {
    const employees = safe(ctx, 'الموظفون', () => EmployeeService.getAll(), null);
    const scheduled = safe(ctx, 'قائمة الحضور', () => AttendanceService.getEmployees(), null);
    const attendance = safe(ctx, 'حضور اليوم', () => AttendanceService.getAttendanceByDate(today), null);

    const activeEmployees = employees
      ? employees.filter((e) => e.status === 'ACTIVE' || e.status === 'PROBATION').length
      : scheduled?.length ?? null;
    const presentCount = attendance?.filter((a) => a.status === 'PRESENT').length ?? null;
    const lateCount = attendance?.filter((a) => a.status === 'LATE').length ?? 0;
    const absentRecorded = attendance?.filter((a) => a.status === 'ABSENT').length ?? 0;
    // Employees expected today (non-suspended roster) with no attendance row are
    // treated as absent — only when attendance is actually tracked today.
    const unrecorded = attendance && scheduled ? Math.max(0, scheduled.length - attendance.length) : 0;
    const absentCount = attendance ? absentRecorded + (attendance.length > 0 ? unrecorded : 0) : null;
    const lateMinutes = attendance?.reduce((s, a) => s + (a.status === 'LATE' ? num(a.lateMinutes) : 0), 0) ?? 0;
    const approvedOvertimeMinutes = attendance?.reduce(
      (s, a) => s + (a.overtimeApproved ? num(a.overtimeMinutes) : 0), 0,
    ) ?? 0;
    const overtimeHours = approvedOvertimeMinutes > 0
      ? (approvedOvertimeMinutes / 60).toLocaleString('ar-EG', { maximumFractionDigits: 1 })
      : '0';

    groups.push({
      id: 'employees',
      title: 'مؤشرات الموظفين',
      cards: [
        { id: 'total_employees', label: 'إجمالي الموظفين', value: int(activeEmployees), hint: 'موظفون نشطون', to: '/employees' },
        {
          id: 'present_today',
          label: 'الحضور اليوم',
          value: int(presentCount),
          hint: lateCount ? `${int(lateCount)} متأخر` : 'حاضرون اليوم',
          to: '/employees/attendance',
        },
        {
          id: 'absent_today',
          label: 'الغياب',
          value: int(absentCount),
          hint: unrecorded > 0 ? 'يشمل غير المسجلين' : 'غيابات مسجلة',
          tone: (absentCount ?? 0) > 0 ? 'warning' : 'default',
          to: '/employees/attendance',
        },
        {
          id: 'late_today',
          label: 'التأخير',
          value: int(attendance ? lateCount : null),
          hint: `${int(lateMinutes)} دقيقة تأخير`,
          tone: lateCount ? 'warning' : 'default',
          to: '/employees/attendance',
        },
        {
          id: 'overtime_today',
          label: 'العمل الإضافي',
          value: attendance ? `${overtimeHours} س` : DASH,
          hint: 'ساعات معتمدة اليوم',
          to: '/employees/attendance',
        },
      ],
    });
  }

  return groups;
}
