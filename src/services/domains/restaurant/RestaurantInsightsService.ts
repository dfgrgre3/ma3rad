import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { BranchAccessService } from '../auth/BranchAccessService';
import { PermissionService } from '../auth/PermissionService';
import { ModuleRegistryService } from '../config/ModuleRegistryService';
import { RestaurantReportsService, type RestaurantDashboardOverview } from './RestaurantReportsService';
import { RestaurantTaskService } from './RestaurantTaskService';
import { round2 } from '../finance/financials';

export type RestaurantInsightSeverity = 'CRITICAL' | 'WARNING' | 'OPPORTUNITY' | 'INFO';

export interface RestaurantInsight {
  id: string;
  severity: RestaurantInsightSeverity;
  title: string;
  detail: string;
  /** Short metric/value shown next to the title. */
  metric?: string;
  actionPath?: string;
  actionLabel?: string;
}

const SEVERITY_ORDER: Record<RestaurantInsightSeverity, number> = {
  CRITICAL: 0, WARNING: 1, OPPORTUNITY: 2, INFO: 3,
};

const money = (value: number) => value.toLocaleString('ar-EG', { maximumFractionDigits: 2 });

/**
 * Deterministic, explainable insights for the restaurant intelligence layer.
 * Every insight is derived from real reports/KPIs and points to the screen
 * where the manager can act on it. No black-box model: rules stay auditable.
 */
export class RestaurantInsightsService {
  private reports = new RestaurantReportsService();
  private branchAccess = new BranchAccessService();
  private db = DatabaseManager.getInstance();

  public getInsights(options: {
    overview?: RestaurantDashboardOverview | null;
    dateFrom?: string;
    dateTo?: string;
  } = {}): RestaurantInsight[] {
    ModuleRegistryService.assertModuleEnabled('restaurant');
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'restaurant.reports.view');

    const overview = options.overview ?? this.reports.getDashboard(options.dateFrom, options.dateTo);
    if (!overview) return [];
    const insights: RestaurantInsight[] = [];

    // 1) Sales trend vs the previous comparable period.
    const salesDelta = overview.comparison?.salesDeltaPct;
    if (salesDelta != null && salesDelta <= -10) {
      insights.push({
        id: 'sales-down', severity: 'WARNING',
        title: 'المبيعات منخفضة عن الفترة السابقة',
        detail: `انخفضت المبيعات بنسبة ${Math.abs(salesDelta).toFixed(1)}٪. راجع ساعات الذروة، الأصناف الأكثر مبيعاً، وحالة المخزون.`,
        metric: `${salesDelta.toFixed(1)}٪`, actionPath: '/restaurant/reports', actionLabel: 'تحليل المبيعات',
      });
    } else if (salesDelta != null && salesDelta >= 10) {
      insights.push({
        id: 'sales-up', severity: 'OPPORTUNITY',
        title: 'نمو واضح في المبيعات',
        detail: `ارتفعت المبيعات بنسبة ${salesDelta.toFixed(1)}٪ عن الفترة السابقة. تأكد من توفر المخزون والطاقم لاستيعاب النمو.`,
        metric: `+${salesDelta.toFixed(1)}٪`, actionPath: '/restaurant/reports', actionLabel: 'تفاصيل النمو',
      });
    }

    // 2) Peak hour → staffing/stocking opportunity.
    const peak = [...overview.byHour].filter((point) => point.orders > 0).sort((a, b) => b.orders - a.orders)[0];
    if (peak) {
      insights.push({
        id: 'peak-hour', severity: 'OPPORTUNITY',
        title: 'ساعة الذروة',
        detail: `أعلى ضغط عند الساعة ${peak.hour}:00 (${peak.orders} طلب). جهّز الطاقم والمخزون قبلها بنصف ساعة.`,
        metric: `${peak.hour}:00`, actionPath: '/restaurant/reports', actionLabel: 'توزيع الساعات',
      });
    }

    // 3) Service-mode mix → operational focus.
    const modesTotal = overview.byServiceMode.reduce((sum, row) => sum + row.total, 0);
    const topMode = [...overview.byServiceMode].sort((a, b) => b.total - a.total)[0];
    if (topMode && modesTotal > 0) {
      const share = Math.round((topMode.total / modesTotal) * 100);
      insights.push({
        id: 'service-mix', severity: 'INFO',
        title: `أكبر نمط خدمة: ${topMode.label}`,
        detail: `${share}٪ من المبيعات تأتي من ${topMode.label}. وجّه التحسينات التشغيلية لهذا النمط أولاً.`,
        metric: `${share}٪`, actionPath: '/restaurant/reports', actionLabel: 'مزيج الخدمة',
      });
    }

    // 4) Low stock → restock before it becomes lost sales.
    if (overview.lowStock.length > 0) {
      const names = overview.lowStock.slice(0, 3).map((row) => row.name).join('، ');
      insights.push({
        id: 'low-stock', severity: 'WARNING',
        title: 'أصناف تحت حد إعادة الطلب',
        detail: `${overview.lowStock.length} صنف يحتاج تزويداً: ${names}${overview.lowStock.length > 3 ? '…' : ''}.`,
        metric: `${overview.lowStock.length} صنف`, actionPath: '/inventory', actionLabel: 'المخزون',
      });
    }

    // 5) Due invoices → cash collection.
    if (overview.dueInvoices.length > 0) {
      const remaining = overview.dueInvoices.reduce((sum, invoice) => sum + invoice.remaining, 0);
      insights.push({
        id: 'due-invoices', severity: 'WARNING',
        title: 'فواتير غير محصّلة',
        detail: `${overview.dueInvoices.length} فاتورة متبقية بقيمة ${money(remaining)} ج.`,
        metric: money(remaining), actionPath: '/restaurant/orders', actionLabel: 'الطلبات',
      });
    }

    // 6) No open shift → sales cannot be booked safely.
    if (overview.openShifts.length === 0) {
      insights.push({
        id: 'no-open-shift', severity: 'INFO',
        title: 'لا توجد وردية مفتوحة',
        detail: 'افتح وردية قبل بدء التحصيل لضمان ربط المدفوعات بالصندوق الصحيح.',
        actionPath: '/restaurant/shifts', actionLabel: 'الورديات',
      });
    }

    // 7) Cancellations / voids → quality or training signal.
    try {
      const voidStats = this.reports.voidAndCancellation(options.dateFrom, options.dateTo);
      if (voidStats.cancellationRate >= 5) {
        insights.push({
          id: 'cancellation-rate', severity: voidStats.cancellationRate >= 10 ? 'CRITICAL' : 'WARNING',
          title: 'ارتفاع نسبة إلغاء الطلبات',
          detail: `${voidStats.cancelledOrders} طلب ملغى من ${voidStats.totalOrders} (${voidStats.cancellationRate}٪)، مع ${voidStats.voidItems} صنف ملغى. راجع أسباب الإلغاء والتدريب.`,
          metric: `${voidStats.cancellationRate}٪`, actionPath: '/restaurant/orders', actionLabel: 'الطلبات الملغاة',
        });
      }
    } catch { /* report unavailable for this user */ }

    // 8) Slow kitchen items → menu/recipe review.
    try {
      const prep = this.reports.kitchenPrepTimes(options.dateFrom, options.dateTo);
      const slowest = prep[0];
      if (slowest && slowest.avgMinutes >= 20) {
        insights.push({
          id: 'slow-items', severity: 'WARNING',
          title: 'أصناف بطيئة في المطبخ',
          detail: `أبطأ صنف: ${slowest.productName} بمتوسط ${slowest.avgMinutes} دقيقة (${slowest.count} مرة). راجع الوصفة أو المحطة.`,
          metric: `${slowest.avgMinutes} د`, actionPath: '/restaurant/recipes', actionLabel: 'الوصفات',
        });
      }
    } catch { /* report unavailable for this user */ }

    // 9) Revenue concentration → menu risk.
    const topItem = overview.topItems[0];
    if (topItem && overview.grossSales > 0) {
      const share = Math.round((topItem.revenue / overview.grossSales) * 100);
      if (share >= 40) {
        insights.push({
          id: 'top-item-concentration', severity: 'WARNING',
          title: 'اعتماد كبير على صنف واحد',
          detail: `${topItem.productName} يمثل ${share}٪ من المبيعات. نوّع العرض أو جهّز بديلاً عند نقص المكونات.`,
          metric: `${share}٪`, actionPath: '/restaurant/menu', actionLabel: 'المنيو',
        });
      }
    }

    // 10) Waste ratio → cost leak (only when the user can see waste).
    if (PermissionService.can(actor, 'restaurant.waste.view')) {
      try {
        const scope = this.branchAccess.sqlScope('w.branch_id', undefined, actor);
        const clauses = [`w.status = 'APPROVED'`, scope.clause];
        const params: unknown[] = [...scope.params];
        if (options.dateFrom) { clauses.push('date(w.created_at) >= date(?)'); params.push(options.dateFrom); }
        if (options.dateTo) { clauses.push('date(w.created_at) <= date(?)'); params.push(options.dateTo); }
        const wasteMinor = this.db.query<{ totalMinor: number }>(
          `SELECT COALESCE(SUM(w.total_value), 0) AS totalMinor FROM restaurant_waste_records w WHERE ${clauses.join(' AND ')}`,
          params
        )[0]?.totalMinor ?? 0;
        const waste = round2(wasteMinor / 100);
        const ratio = overview.grossSales > 0 ? round2((waste / overview.grossSales) * 100) : 0;
        if (waste > 0 && ratio >= 2) {
          insights.push({
            id: 'waste-ratio', severity: ratio >= 5 ? 'CRITICAL' : 'WARNING',
            title: 'نسبة هالك مرتفعة',
            detail: `الهالك المعتمد ${money(waste)} ج يمثل ${ratio}٪ من المبيعات. راجع أسباب الهالك والمخزون.`,
            metric: `${ratio}٪`, actionPath: '/restaurant/waste', actionLabel: 'الهالك',
          });
        }
      } catch { /* waste query unavailable */ }
    }

    if (PermissionService.can(actor, 'restaurant.tasks.manage')) {
      const tasks = new RestaurantTaskService().getTasks();
      const awaitingReview = tasks.filter((task) => task.status === 'SUBMITTED').length;
      const overdue = tasks.filter((task) =>
        (task.status === 'ASSIGNED' || task.status === 'REJECTED')
        && task.dueAt != null
        && Date.parse(task.dueAt) < Date.now()
      ).length;
      if (awaitingReview > 0) {
        insights.push({
          id: 'task-review-backlog', severity: 'WARNING',
          title: 'مهام تنتظر مراجعة المدير',
          detail: `هناك ${awaitingReview} مهمة أرسلها الموظفون وتنتظر مراجعة الدليل والاعتماد.`,
          metric: `${awaitingReview} مهمة`, actionPath: '/restaurant/tasks', actionLabel: 'مراجعة المهام',
        });
      }
      if (overdue > 0) {
        insights.push({
          id: 'overdue-tasks', severity: overdue >= 5 ? 'CRITICAL' : 'WARNING',
          title: 'مهام مطعم تجاوزت موعدها',
          detail: `هناك ${overdue} مهمة غير مكتملة تجاوزت موعد التسليم. تابع الموظفين أو أعد توزيع المهام.`,
          metric: `${overdue} مهمة`, actionPath: '/restaurant/tasks', actionLabel: 'متابعة المهام',
        });
      }
    }

    if (
      PermissionService.can(actor, 'restaurant.delivery.manage')
      && ModuleRegistryService.isModuleEnabled('restaurant_delivery')
    ) {
      const scope = this.branchAccess.sqlScope('o.branch_id', undefined, actor);
      const readyWithoutDriver = this.db.query<{ count: number }>(
        `SELECT COUNT(*) AS count
         FROM restaurant_delivery_orders d
         JOIN restaurant_orders o ON o.id = d.order_id
         WHERE d.status = 'READY'
           AND (d.driver_name IS NULL OR TRIM(d.driver_name) = '')
           AND ${scope.clause}`,
        scope.params
      )[0]?.count ?? 0;
      if (readyWithoutDriver > 0) {
        insights.push({
          id: 'delivery-assignment-backlog', severity: readyWithoutDriver >= 5 ? 'CRITICAL' : 'WARNING',
          title: 'طلبات توصيل جاهزة بلا سائق',
          detail: `هناك ${readyWithoutDriver} طلب توصيل جاهز لم يُعيّن له سائق بعد.`,
          metric: `${readyWithoutDriver} طلب`, actionPath: '/restaurant/delivery', actionLabel: 'تعيين سائق',
        });
      }
      const overdueDeliveries = this.db.query<{ count: number }>(
        `SELECT COUNT(*) AS count
         FROM restaurant_delivery_orders d
         JOIN restaurant_orders o ON o.id = d.order_id
         WHERE d.status = 'OUT_FOR_DELIVERY'
           AND d.eta_at IS NOT NULL
           AND datetime(d.eta_at) < datetime('now')
           AND ${scope.clause}`,
        scope.params
      )[0]?.count ?? 0;
      if (overdueDeliveries > 0) {
        insights.push({
          id: 'overdue-deliveries', severity: overdueDeliveries >= 5 ? 'CRITICAL' : 'WARNING',
          title: 'طلبات توصيل تجاوزت الوقت المتوقع',
          detail: `هناك ${overdueDeliveries} طلب قيد التوصيل تجاوز موعد الوصول المتوقع.`,
          metric: `${overdueDeliveries} طلب`, actionPath: '/restaurant/delivery', actionLabel: 'متابعة التوصيل',
        });
      }
    }

    if (PermissionService.can(actor, 'approvals.view') || PermissionService.can(actor, 'approvals.approve')) {
      const scope = this.branchAccess.sqlScope('a.branch_id', undefined, actor);
      const pendingApprovals = this.db.query<{ count: number }>(
        `SELECT COUNT(*) AS count FROM approval_requests a
         WHERE a.status = 'PENDING'
           AND a.payload LIKE '%"operationCode":"restaurant.%'
           AND ${scope.clause}`,
        scope.params
      )[0]?.count ?? 0;
      if (pendingApprovals > 0) {
        insights.push({
          id: 'approval-backlog', severity: pendingApprovals >= 5 ? 'CRITICAL' : 'WARNING',
          title: 'اعتمادات تشغيل مطعم معلقة',
          detail: `هناك ${pendingApprovals} عملية مطعم تنتظر اعتمادك قبل تنفيذها.`,
          metric: `${pendingApprovals} طلب`, actionPath: '/approvals', actionLabel: 'فتح الاعتمادات',
        });
      }
    }

    if (PermissionService.can(actor, 'suppliers.view')) {
      try {
        const soon = this.db.query<{ expired: number; expiring: number }>(
          `SELECT SUM(CASE WHEN ends_at < date('now') THEN 1 ELSE 0 END) AS expired,
                  SUM(CASE WHEN ends_at >= date('now') AND ends_at <= date('now', '+30 day') THEN 1 ELSE 0 END) AS expiring
             FROM restaurant_supplier_contracts WHERE status = 'ACTIVE'`
        )[0];
        const expired = Number(soon?.expired) || 0, expiring = Number(soon?.expiring) || 0;
        if (expired + expiring > 0) {
          insights.push({
            id: 'supplier-contracts-expiring', severity: expired > 0 ? 'CRITICAL' : 'WARNING',
            title: 'عقود موردين تحتاج تجديدًا',
            detail: `${expired} عقد منتهٍ و${expiring} ينتهي خلال 30 يومًا — أسعار الشراء المتفق عليها مهددة.`,
            metric: `${expired + expiring} عقد`, actionPath: '/restaurant/supplier-contracts', actionLabel: 'مراجعة العقود',
          });
        }
      } catch { /* table absent on older databases */ }
    }

    return insights.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
  }
}
