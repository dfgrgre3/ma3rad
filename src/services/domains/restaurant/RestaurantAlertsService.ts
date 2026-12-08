import { isActivityPathHidden } from '../../../config/activityPageVisibility';
import { ExpiryService } from '../inventory/ExpiryService';
import { PurchaseRequestService } from '../purchases/PurchaseRequestService';
import { MenuEngineeringService } from './MenuEngineeringService';
import { RestaurantFoodCostService } from './RestaurantFoodCostService';
import { RestaurantDashboardLiveService } from './RestaurantDashboardLiveService';
import { RestaurantRecipeService } from './RestaurantRecipeService';
import { RestaurantReportsService } from './RestaurantReportsService';
import { RestaurantService } from './RestaurantService';
import type { RestaurantReportFilters } from './reportFilters';

export type AlertSeverity = 'CRITICAL' | 'WARNING' | 'INFO';

export interface DashboardAlert {
  id: string;
  severity: AlertSeverity;
  title: string;
  detail: string;
  /** Functional owner of the follow-up, not a named person. */
  owner: string;
  actionLabel: string;
  actionPath: string;
}

export interface AlertScanOptions {
  dateFrom?: string;
  dateTo?: string;
  filters?: RestaurantReportFilters;
  /** Whether the viewer may create purchase requests (changes the stock action). */
  canPurchase?: boolean;
  /** LAN devices as seen by this machine when it is the Host; null/undefined when unavailable. */
  lanDevices?: Array<{ name: string; deviceCode: string; lastSeenAt: string | null; online: boolean }> | null;
}

export interface AlertScan {
  alerts: DashboardAlert[];
  scannedAt: string;
  /** Sources that could not be read for this user (missing permission or module). */
  unavailable: string[];
}

const SEVERITY_RANK: Record<AlertSeverity, number> = { CRITICAL: 0, WARNING: 1, INFO: 2 };
const major2 = (n: number) => (Math.round(n * 100) / 100).toLocaleString('ar-EG');

/**
 * Single source of truth for restaurant alerts. The home dashboard and the
 * alerts center both call it, so the two screens can never disagree.
 * Every source is read independently: a missing permission only removes the
 * alerts that depend on it and is reported in `unavailable`.
 */
export class RestaurantAlertsService {
  private service = new RestaurantService();
  private reports = new RestaurantReportsService();
  private live = new RestaurantDashboardLiveService();
  private menu = new MenuEngineeringService();
  private expiry = new ExpiryService();
  private requests = new PurchaseRequestService();
  private recipes = new RestaurantRecipeService();
  private foodCost = new RestaurantFoodCostService();

  public scan(options: AlertScanOptions = {}): AlertScan {
    const unavailable: string[] = [];
    const read = <T,>(label: string, fn: () => T): T | null => {
      try { return fn(); } catch { unavailable.push(label); return null; }
    };
    const { dateFrom, dateTo, filters } = options;
    const canPurchase = Boolean(options.canPurchase) && !isActivityPathHidden('/purchases/requests');
    const stockAction = canPurchase
      ? { actionLabel: 'إنشاء طلب شراء', actionPath: '/purchases/requests' }
      : { actionLabel: 'فتح المخزون', actionPath: '/inventory' };

    const liveOps = read('التشغيل المباشر', () => this.live.getLiveOps());
    const overview = read('تقارير المطعم', () => this.reports.getDashboard(dateFrom, dateTo, filters));
    const tables = read('الطاولات', () => this.service.getTables().filter((t) => t.isActive));
    const stats = read('إحصاءات الفترة', () => this.live.getPeriodStats(dateFrom, dateTo, filters));
    const menu = read('تحليل المنيو', () => this.menu.analyze(dateFrom, dateTo, filters));
    const lots = read('صلاحية المخزون', () => this.expiry.getLots().filter((l) => l.isExpired || l.isExpiringSoon));
    const pending = read('طلبات الشراء', () => this.requests.getRequests('', 'PENDING').length);
    const counts = read('الجرد', () => this.live.getCountVariances(dateFrom, dateTo));
    const cash = read('الخزينة', () => this.live.getCashVariances(dateFrom, dateTo));
    const foodCost = read('تكلفة الوجبات', () => this.foodCost.getReport(7));
    const failedDeductions = read('خصم مكونات الوصفات', () => this.recipes.getFailedConsumptions());

    const list: DashboardAlert[] = [];

    if ((liveOps?.lateOrders ?? 0) > 0) {
      list.push({
        id: 'late-orders', severity: 'CRITICAL', title: 'طلبات متأخرة في المطبخ',
        detail: `${liveOps!.lateOrders} طلب تجاوز ${liveOps!.lateMinutes} دقيقة دون جاهزية.`,
        owner: 'مدير المطبخ', actionLabel: 'فتح شاشة المطبخ', actionPath: '/restaurant/kitchen',
      });
    }

    const lowStock = overview?.lowStock ?? [];
    const out = lowStock.filter((s) => s.available <= 0);
    if (out.length > 0) {
      list.push({
        id: 'out-of-stock', severity: 'CRITICAL', title: 'مواد نفدت من المخزون',
        detail: out.slice(0, 3).map((s) => s.name).join('، ') + (out.length > 3 ? ` و${out.length - 3} أخرى` : ''),
        owner: 'مسؤول المخزون', ...stockAction,
      });
    }
    if (lowStock.length - out.length > 0) {
      list.push({
        id: 'low-stock', severity: 'WARNING', title: 'أصناف وصلت لحد إعادة الطلب',
        detail: `${lowStock.length - out.length} صنف تحت الحد الأدنى للمخزون.`,
        owner: 'مسؤول المخزون', ...stockAction,
      });
    }

    const expired = (lots ?? []).filter((l) => l.isExpired);
    const soon = (lots ?? []).filter((l) => l.isExpiringSoon);
    if (expired.length > 0) {
      list.push({
        id: 'expired-lots', severity: 'CRITICAL', title: 'دفعات منتهية الصلاحية',
        detail: expired.slice(0, 3).map((l) => l.productName).join('، '),
        owner: 'مسؤول المخزون', actionLabel: 'فتح المخزون', actionPath: '/inventory',
      });
    }
    if (soon.length > 0) {
      list.push({
        id: 'expiring-lots', severity: 'WARNING', title: 'دفعات قريبة من انتهاء الصلاحية',
        detail: soon.slice(0, 3).map((l) => `${l.productName} (${l.daysToExpiry} يوم)`).join('، '),
        owner: 'مسؤول المخزون', actionLabel: 'فتح المخزون', actionPath: '/inventory',
      });
    }

    if ((pending ?? 0) > 0) {
      list.push({
        id: 'pending-purchase-requests', severity: 'INFO', title: 'طلبات شراء تنتظر الاعتماد',
        detail: `${pending} طلب شراء معلق.`, owner: 'مدير المشتريات',
        actionLabel: 'مراجعة الطلبات', actionPath: '/purchases/requests',
      });
    }

    // Billed orders whose ingredient deduction failed: stock is overstated until retried.
    if ((failedDeductions ?? []).length > 0) {
      const orders = [...new Set(failedDeductions!.map((f) => f.orderNumber))];
      list.push({
        id: 'failed-recipe-deductions', severity: 'CRITICAL', title: 'خصم مكونات معلّق (المخزون غير دقيق)',
        detail: `${orders.length} طلب فُوتر دون خصم مكوناته: ${orders.slice(0, 3).join('، ')}${orders.length > 3 ? ` و${orders.length - 3} أخرى` : ''}.`,
        owner: 'مسؤول المخزون', actionLabel: 'إعادة معالجة الخصم', actionPath: '/restaurant/recipes',
      });
    }

    const shortages = (counts ?? []).filter((c) => c.varianceValue < 0);
    if (shortages.length > 0) {
      list.push({
        id: 'count-shortage', severity: 'WARNING', title: 'فروق جرد بالنقص',
        detail: shortages.slice(0, 3).map((c) => `${c.countNumber} (${major2(c.varianceValue)})`).join('، '),
        owner: 'مسؤول المخزون', actionLabel: 'مراجعة الجرد', actionPath: '/inventory/counts',
      });
    }

    if ((cash ?? []).length > 0) {
      const net = cash!.reduce((sum, v) => sum + v.difference, 0);
      list.push({
        id: 'cash-variance', severity: 'WARNING', title: 'فرق في إغلاق الخزينة',
        detail: `${cash!.length} وردية أُغلقت بفرق نقدي (الصافي ${major2(net)}).`,
        owner: 'المحاسب / مدير الفرع', actionLabel: 'مراجعة الورديات', actionPath: '/restaurant/shifts',
      });
    }

    const offline = (options.lanDevices ?? []).filter((d) => !d.online);
    if (offline.length > 0) {
      list.push({
        id: 'offline-devices', severity: 'WARNING', title: 'جهاز غير متصل بالنظام',
        detail: offline.slice(0, 4).map((d) => {
          const seen = d.lastSeenAt
            ? ` (آخر ظهور ${new Date(d.lastSeenAt).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })})`
            : '';
          return `${d.name || d.deviceCode}${seen}`;
        }).join('، '),
        owner: 'مسؤول النظام', actionLabel: 'إدارة الأجهزة', actionPath: '/settings/multi-device',
      });
    }

    const stale = (overview?.openShifts ?? []).filter((s) => {
      const opened = new Date(String(s.openedAt).replace(' ', 'T')).getTime();
      return Number.isFinite(opened) && Date.now() - opened > 16 * 3_600_000;
    });
    if (stale.length > 0) {
      list.push({
        id: 'stale-shifts', severity: 'WARNING', title: 'وردية لم تُغلق',
        detail: `${stale.length} وردية مفتوحة منذ أكثر من 16 ساعة.`,
        owner: 'مدير الفرع', actionLabel: 'مراجعة الورديات', actionPath: '/restaurant/shifts',
      });
    }

    const billTables = (tables ?? []).filter((t) => t.billRequested).length;
    if (billTables > 0) {
      list.push({
        id: 'bill-requests', severity: 'INFO', title: 'طاولات تطلب الحساب',
        detail: `${billTables} طاولة بانتظار الفاتورة.`, owner: 'الكاشير',
        actionLabel: 'فتح الصالة', actionPath: '/restaurant/floor',
      });
    }

    const cancelled = stats?.cancelledOrders ?? 0;
    const completed = stats?.completedOrders ?? 0;
    if (cancelled >= 3 && cancelled / Math.max(1, cancelled + completed) > 0.1) {
      list.push({
        id: 'cancel-rate', severity: 'WARNING', title: 'ارتفاع نسبة الإلغاء',
        detail: `${cancelled} طلب ملغى مقابل ${completed} مكتمل في الفترة.`,
        owner: 'مدير الفرع', actionLabel: 'مراجعة سجل التدقيق', actionPath: '/restaurant/audit',
      });
    }

    if ((overview?.dueInvoices.length ?? 0) > 0 && !isActivityPathHidden('/finance/debts')) {
      list.push({
        id: 'due-invoices', severity: 'INFO', title: 'فواتير مستحقة التحصيل',
        detail: `${overview!.dueInvoices.length} فاتورة غير مسددة بالكامل.`,
        owner: 'المحاسب', actionLabel: 'فتح الذمم', actionPath: '/finance/debts',
      });
    }

    const losing = (menu?.items ?? []).filter((i) => i.margin != null && i.margin < 0);
    if (losing.length > 0) {
      list.push({
        id: 'negative-margin', severity: 'WARNING', title: 'أصناف تباع بخسارة',
        detail: losing.slice(0, 3).map((i) => i.productName).join('، '),
        owner: 'مدير المنيو', actionLabel: 'فتح محلل المنيو', actionPath: '/restaurant/menu-engineering',
      });
    }

    if (foodCost && foodCost.significantChanges.length > 0) {
      const top = foodCost.significantChanges.slice(0, 3);
      list.push({
        id: 'ingredient-cost-rise', severity: 'WARNING', title: 'ارتفاع تكلفة مكونات في الوصفات',
        detail: top.map((c) => `${c.productName} (+${major2(c.changePct)}%)`).join('، ')
          + (foodCost.significantChanges.length > 3 ? ` و${foodCost.significantChanges.length - 3} أخرى` : ''),
        owner: 'مدير المطبخ / المشتريات', actionLabel: 'مراجعة الوصفات', actionPath: '/restaurant/recipes',
      });
    }
    if (foodCost && foodCost.lowMarginRecipes.length > 0) {
      const low = foodCost.lowMarginRecipes;
      list.push({
        id: 'low-recipe-margin', severity: 'WARNING', title: `وجبات هامشها أقل من ${foodCost.settings.minMarginPct}%`,
        detail: low.slice(0, 3).map((r) => `${r.productName} (${major2(r.marginPct)}%)`).join('، ')
          + (low.length > 3 ? ` و${low.length - 3} أخرى` : ''),
        owner: 'مدير المنيو', actionLabel: 'مراجعة الوصفات', actionPath: '/restaurant/recipes',
      });
    }

    list.sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]);
    return { alerts: list, scannedAt: new Date().toISOString(), unavailable };
  }
}
