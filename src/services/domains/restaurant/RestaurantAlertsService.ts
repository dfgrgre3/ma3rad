import { v4 as uuidv4 } from 'uuid';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { BranchAccessService } from '../auth/BranchAccessService';
import { ModuleRegistryService } from '../config/ModuleRegistryService';
import { PermissionService } from '../auth/PermissionService';
import { writeAuditLog } from '../security/auditWriter';
import { RestaurantPrintFailureService } from './RestaurantPrintFailureService';
import { RestaurantSupplierContractService } from './RestaurantSupplierContractService';
import { localDateString } from '../../../utils/shared/date';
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

export type AlertLifecycleStatus = 'OPEN' | 'ACKNOWLEDGED' | 'CLOSED';
export interface AlertState {
  alertKey: string;
  status: AlertLifecycleStatus;
  assigneeId: string | null;
  assigneeName: string | null;
  firstSeenAt: string;
  closedAt: string | null;
  closeNote: string | null;
}
export interface AlertLogEntry {
  id: string; alertKey: string; action: 'FIRST_SEEN' | 'ACKNOWLEDGE' | 'ASSIGN' | 'CLOSE' | 'REOPEN';
  note: string | null; assigneeName: string | null; actorName: string | null; createdAt: string;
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

  private db = DatabaseManager.getInstance();
  private branchAccess = new BranchAccessService();

  private requirePermission(permission: string) {
    ModuleRegistryService.assertModuleEnabled('restaurant');
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, permission);
    return actor;
  }

  private branchKey(actor: Parameters<BranchAccessService['getCurrentBranchId']>[0]): string {
    return this.branchAccess.getCurrentBranchId(actor) ?? '';
  }

  private logAction(alertKey: string, branch: string, action: AlertLogEntry['action'], actorId: string | null, extra: { note?: string | null; assigneeId?: string | null } = {}): void {
    this.db.run(
      `INSERT INTO restaurant_alert_log (id, alert_key, branch_id, action, note, assignee_id, actor_id) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [`ral_${uuidv4().replace(/-/g, '').slice(0, 12)}`, alertKey, branch, action, extra.note?.trim() || null, extra.assigneeId ?? null, actorId]
    );
  }

  /**
   * Records the alerts currently firing: first sighting creates an OPEN state, and an alert that was
   * closed on a previous day but still fires is reopened. Returns the state of every given key.
   */
  public syncStates(alertKeys: string[]): Record<string, AlertState> {
    const actor = this.requirePermission('restaurant.view');
    const branch = this.branchKey(actor);
    const today = localDateString(new Date());
    for (const key of alertKeys) {
      const cur = this.db.query<any>(`SELECT status, closed_at AS closedAt FROM restaurant_alert_states WHERE alert_key = ? AND branch_id = ?`, [key, branch])[0];
      if (!cur) {
        this.db.run(`INSERT INTO restaurant_alert_states (alert_key, branch_id) VALUES (?, ?)`, [key, branch]);
        this.logAction(key, branch, 'FIRST_SEEN', null);
      } else if (cur.status === 'CLOSED' && cur.closedAt && String(cur.closedAt).slice(0, 10) < today) {
        this.db.run(`UPDATE restaurant_alert_states SET status = 'OPEN', closed_at = NULL, closed_by = NULL, close_note = NULL, first_seen_at = CURRENT_TIMESTAMP WHERE alert_key = ? AND branch_id = ?`, [key, branch]);
        this.logAction(key, branch, 'REOPEN', null, { note: 'ما زال الشرط قائمًا بعد الإغلاق' });
      }
    }
    return this.getStates();
  }

  public getStates(): Record<string, AlertState> {
    const actor = this.requirePermission('restaurant.view');
    const rows = this.db.query<any>(
      `SELECT s.alert_key AS alertKey, s.status, s.assignee_id AS assigneeId, u.full_name AS assigneeName,
              s.first_seen_at AS firstSeenAt, s.closed_at AS closedAt, s.close_note AS closeNote
       FROM restaurant_alert_states s LEFT JOIN users u ON u.id = s.assignee_id WHERE s.branch_id = ?`, [this.branchKey(actor)]);
    return Object.fromEntries(rows.map((r) => [r.alertKey, r as AlertState]));
  }

  private requireState(alertKey: string, branch: string): AlertState {
    const s = this.getStates()[alertKey];
    if (!s) throw new Error('التنبيه غير مسجل بعد؛ حدّث الصفحة.');
    return s;
  }

  public acknowledge(alertKey: string): void {
    const actor = this.requirePermission('restaurant.manage');
    const branch = this.branchKey(actor);
    const s = this.requireState(alertKey, branch);
    if (s.status === 'CLOSED') throw new Error('التنبيه مغلق.');
    this.db.run(`UPDATE restaurant_alert_states SET status = 'ACKNOWLEDGED' WHERE alert_key = ? AND branch_id = ?`, [alertKey, branch]);
    this.logAction(alertKey, branch, 'ACKNOWLEDGE', actor.id);
  }

  public assign(alertKey: string, userId: string): void {
    const actor = this.requirePermission('restaurant.manage');
    const branch = this.branchKey(actor);
    const s = this.requireState(alertKey, branch);
    if (s.status === 'CLOSED') throw new Error('التنبيه مغلق.');
    const user = this.db.query<{ id: string }>(`SELECT id FROM users WHERE id = ? AND is_active = 1`, [userId])[0];
    if (!user) throw new Error('المستخدم غير موجود أو غير نشط.');
    this.db.run(`UPDATE restaurant_alert_states SET assignee_id = ?, status = 'ACKNOWLEDGED' WHERE alert_key = ? AND branch_id = ?`, [userId, alertKey, branch]);
    this.logAction(alertKey, branch, 'ASSIGN', actor.id, { assigneeId: userId });
  }

  /** Closing needs a handling note; the alert returns the next day if the condition still holds. */
  public close(alertKey: string, note: string): void {
    const actor = this.requirePermission('restaurant.manage');
    const branch = this.branchKey(actor);
    const s = this.requireState(alertKey, branch);
    if (s.status === 'CLOSED') throw new Error('التنبيه مغلق بالفعل.');
    if (!note?.trim()) throw new Error('اكتب ما تم لمعالجة التنبيه.');
    this.db.run(`UPDATE restaurant_alert_states SET status = 'CLOSED', closed_at = CURRENT_TIMESTAMP, closed_by = ?, close_note = ? WHERE alert_key = ? AND branch_id = ?`, [actor.id, note.trim(), alertKey, branch]);
    this.logAction(alertKey, branch, 'CLOSE', actor.id, { note });
    writeAuditLog({ userId: actor.id, userName: actor.fullName, action: 'إغلاق تنبيه مطعم', module: 'RESTAURANT', recordId: alertKey, newValues: JSON.stringify({ note: note.trim() }), source: 'RESTAURANT' });
  }

  public getLog(alertKey?: string, limit = 100): AlertLogEntry[] {
    const actor = this.requirePermission('restaurant.view');
    const params: unknown[] = [this.branchKey(actor)];
    let extra = '';
    if (alertKey) { extra = ' AND l.alert_key = ?'; params.push(alertKey); }
    return this.db.query<AlertLogEntry>(
      `SELECT l.id, l.alert_key AS alertKey, l.action, l.note, a.full_name AS assigneeName, u.full_name AS actorName, l.created_at AS createdAt
       FROM restaurant_alert_log l LEFT JOIN users u ON u.id = l.actor_id LEFT JOIN users a ON a.id = l.assignee_id
       WHERE l.branch_id = ?${extra} ORDER BY l.created_at DESC, l.rowid DESC LIMIT ${Math.min(Math.max(limit, 1), 500)}`, params);
  }

  public getAssignableUsers(): Array<{ id: string; fullName: string }> {
    this.requirePermission('restaurant.view');
    return this.db.query(`SELECT id, full_name AS fullName FROM users WHERE is_active = 1 ORDER BY full_name`);
  }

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
    const contracts = read('عقود الموردين', () => new RestaurantSupplierContractService().getExpiring(30));
    const reservations = read('الحجوزات', () => this.service.getReservations(localDateString(new Date())));
    const syncFailures = read('المزامنة', () => {
      const actor = this.requirePermission('restaurant.view');
      const branch = this.branchAccess.getCurrentBranchId(actor);
      const row = this.db.query<{ n: number; dead: number; lastError: string | null }>(
        `SELECT COUNT(*) AS n, COALESCE(SUM(delivery_status = 'DEAD_LETTER'), 0) AS dead, MAX(last_error) AS lastError
         FROM sync_outbox WHERE delivery_status IN ('FAILED','DEAD_LETTER') AND branch_id = ?`, [branch])[0];
      return row && row.n > 0 ? row : null;
    });
    const printFailures = read('طباعة المطبخ', () => new RestaurantPrintFailureService().getOpen(24));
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

    if ((printFailures ?? []).length > 0) {
      const stations = [...new Set(printFailures!.map((p) => p.stationName))];
      list.push({
        id: 'print-failures', severity: 'CRITICAL', title: 'تعطل طباعة تذاكر المطبخ',
        detail: `${stations.slice(0, 4).join('، ')} — ${printFailures![0].error ?? 'تعذر الاتصال بالطابعة'}`,
        owner: 'مسؤول النظام / مدير المطبخ', actionLabel: 'فتح إعدادات الطباعة', actionPath: '/restaurant/settings',
      });
    }

    if (syncFailures) {
      list.push({
        id: 'sync-failures', severity: syncFailures.dead > 0 ? 'CRITICAL' : 'WARNING', title: 'فشل في مزامنة البيانات',
        detail: `${syncFailures.n} حدث لم يُرسل${syncFailures.dead > 0 ? ` (${syncFailures.dead} منها متوقف نهائيًا)` : ''}${syncFailures.lastError ? ` — ${String(syncFailures.lastError).slice(0, 80)}` : ''}`,
        owner: 'مسؤول النظام', actionLabel: 'فتح إعدادات المزامنة', actionPath: '/settings/multi-device',
      });
    }

    const lateRes = (reservations ?? []).filter((r) => {
      if ((r.status !== 'PENDING' && r.status !== 'CONFIRMED') || !r.reservationTime) return false;
      const due = new Date(`${r.reservationDate}T${r.reservationTime.slice(0, 5)}:00`).getTime();
      return Number.isFinite(due) && Date.now() - due > 15 * 60_000;
    });
    if (lateRes.length > 0) {
      list.push({
        id: 'late-reservations', severity: 'WARNING', title: 'حجوزات تأخر وصولها',
        detail: lateRes.slice(0, 4).map((r) => `${r.customerName} (${r.reservationTime?.slice(0, 5)})`).join('، '),
        owner: 'مسؤول الحجوزات', actionLabel: 'فتح الحجوزات', actionPath: '/restaurant/reservations',
      });
    }

    if ((contracts ?? []).length > 0) {
      const expired = contracts!.filter((c) => c.daysLeft < 0).length;
      list.push({
        id: 'expiring-supplier-contracts', severity: expired > 0 ? 'CRITICAL' : 'WARNING', title: 'عقود موردين تنتهي قريبًا',
        detail: contracts!.slice(0, 3).map((c) => `${c.supplierName ?? c.id} (${c.daysLeft < 0 ? 'منتهٍ' : `${c.daysLeft} يوم`})`).join('، '),
        owner: 'مسؤول المشتريات', actionLabel: 'فتح عقود الموردين', actionPath: '/restaurant/supplier-contracts',
      });
    }

    const grossSales = overview?.grossSales ?? 0;
    if (stats && grossSales > 0 && stats.discountsTotal / grossSales > 0.1) {
      list.push({
        id: 'discount-overrun', severity: 'WARNING', title: 'تجاوز نسبة الخصومات',
        detail: `الخصومات ${major2(stats.discountsTotal)} تمثل ${major2((stats.discountsTotal / grossSales) * 100)}% من المبيعات (الحد 10%).`,
        owner: 'مدير الفرع', actionLabel: 'مراجعة كاشف التسريب', actionPath: '/restaurant/profit-leaks',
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
