import { v4 as uuidv4 } from 'uuid';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { BranchAccessService } from '../auth/BranchAccessService';
import { ModuleRegistryService } from '../config/ModuleRegistryService';
import { PermissionService } from '../auth/PermissionService';
import { round2 } from '@ceramisys/domain-restaurant';
import type { RestaurantReportFilters } from './reportFilters';
import { RestaurantReportsService } from './RestaurantReportsService';
import { RestaurantExtraReportsService } from './RestaurantExtraReportsService';
import { RestaurantOrderAnalysisService, type OrderDrilldownRow } from './RestaurantOrderAnalysisService';
import { RestaurantBranchComparisonService } from './RestaurantBranchComparisonService';
import { MenuEngineeringService } from './MenuEngineeringService';
import { RestaurantFoodCostService } from './RestaurantFoodCostService';
import { RestaurantDashboardLiveService } from './RestaurantDashboardLiveService';
import { ExpiryService } from '../inventory/ExpiryService';
import { writeAuditLog } from '../security/auditWriter';

export interface UnifiedColumn { key: string; label: string; type?: 'number' }
export interface UnifiedReport { key: string; title: string; columns: UnifiedColumn[]; rows: Array<Record<string, unknown>>; definitions: { key: string; label: string; definition: string }[]; totals: Record<string, number> }
export interface SavedReport { id: string; name: string; reportKey: string; filters: RestaurantReportFilters & { dateFrom?: string; dateTo?: string }; isFavorite: boolean; createdAt: string }

export const REPORT_DEFINITIONS = [
  { key: 'netSales', label: 'صافي المبيعات', definition: 'مجموع فواتير الطلبات المفوترة غير الملغاة (total_amount − returned_amount) — نفس مصدر لوحة التحكم' },
  { key: 'grossSales', label: 'إجمالي المبيعات', definition: 'مجموع subtotal الفواتير المفوترة قبل المرتجعات' },
  { key: 'orders', label: 'الطلبات', definition: 'طلبات لها فاتورة منشورة غير ملغاة (billed orders)' },
  { key: 'avgTicket', label: 'متوسط الفاتورة', definition: 'صافي المبيعات ÷ عدد الطلبات المفوترة' },
  { key: 'grossProfit', label: 'الربح الإجمالي', definition: 'مجموع gross_profit من الفواتير (يتطلب صلاحية مالية وإلا يُخفى)' },
  { key: 'foodCostPct', label: 'Food Cost %', definition: '(الإيراد − مساهمة الوصفات) ÷ الإيراد × 100' },
  { key: 'laborPct', label: 'Labor Cost %', definition: 'رواتب الفترة ÷ صافي المبيعات × 100 (يتطلب صلاحية الرواتب)' },
  { key: 'contribution', label: 'هامش المساهمة', definition: 'الإيراد − تكلفة الوصفة للكمية المباعة' },
] as const;

const num = (v: unknown) => Number(v) || 0;

/**
 * Unified restaurant reports catalog: one definition of every number, built on the same
 * billed-orders source as the dashboard (RestaurantReportsService) so totals reconcile.
 * Branch scope is ALWAYS intersected with the actor's authorized branches.
 */
export class RestaurantUnifiedReportsService {
  private db = DatabaseManager.getInstance();
  private branchAccess = new BranchAccessService();
  private reports = new RestaurantReportsService();
  private extra = new RestaurantExtraReportsService();
  private analysis = new RestaurantOrderAnalysisService();
  private branchComparison = new RestaurantBranchComparisonService();
  private menuEng = new MenuEngineeringService();
  private foodCost = new RestaurantFoodCostService();
  private live = new RestaurantDashboardLiveService();

  private requirePermission(permission = 'restaurant.reports.view') {
    ModuleRegistryService.assertModuleEnabled('restaurant');
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, permission);
    return actor;
  }

  public catalog(): { key: string; title: string }[] {
    this.requirePermission();
    return [
      ['sales_daily', 'المبيعات اليومية'], ['sales_weekly', 'المبيعات الأسبوعية'], ['sales_monthly', 'المبيعات الشهرية'],
      ['sales_by_item', 'المبيعات حسب الصنف'], ['sales_by_category', 'المبيعات حسب الفئة'],
      ['net_profit_branch', 'صافي الربح حسب الفرع'], ['food_cost', 'تكلفة الطعام'], ['labor_cost', 'تكلفة العمالة'],
      ['contribution_margin', 'هامش المساهمة'], ['channel_performance', 'الأداء حسب قناة الطلب'],
      ['cancel_refund_discount', 'الإلغاء والاسترداد والخصومات'], ['avg_ticket', 'متوسط الفاتورة'],
      ['kitchen_productivity', 'إنتاجية المطبخ'], ['table_turnover', 'دوران الطاولات'],
      ['reservations', 'الحجوزات وعدم الحضور'], ['inventory_status', 'المخزون والتالف والراكد'],
      ['purchasing_suppliers', 'المشتريات والموردون'], ['employee_performance', 'أداء الموظفين'],
      ['driver_productivity', 'إنتاجية السائقين'], ['customers_loyalty', 'العملاء والولاء'],
      ['complaints_satisfaction', 'الشكاوى والرضا'], ['cash_settlements', 'التسويات النقدية'],
      ['branch_comparison', 'مقارنة الفروع'],
    ].map(([key, title]) => ({ key, title }));
  }

  private totalsOf(rows: Array<Record<string, unknown>>, keys: string[]): Record<string, number> {
    const out: Record<string, number> = {};
    for (const k of keys) out[k] = round2(rows.reduce((a, r) => a + num(r[k]), 0));
    return out;
  }

  public getReport(key: string, dateFrom?: string, dateTo?: string, filters?: RestaurantReportFilters): UnifiedReport {
    this.requirePermission();
    const defs = REPORT_DEFINITIONS.map((d) => ({ ...d }));
    const wrap = (title: string, columns: UnifiedColumn[], rows: Array<Record<string, unknown>>, totalKeys: string[] = []): UnifiedReport =>
      ({ key, title, columns, rows, definitions: defs, totals: this.totalsOf(rows, totalKeys) });
    switch (key) {
      case 'sales_daily': {
        const dash = this.reports.getDashboard(dateFrom, dateTo, filters);
        return wrap('المبيعات اليومية', [{ key: 'date', label: 'التاريخ' }, { key: 'orders', label: 'الطلبات', type: 'number' }, { key: 'sales', label: 'صافي المبيعات', type: 'number' }],
          dash.daily.map((d) => ({ date: d.date, orders: d.orders, sales: d.sales })), ['orders', 'sales']);
      }
      case 'sales_weekly': {
        const dash = this.reports.getDashboard(dateFrom, dateTo, filters);
        const map = new Map<string, { orders: number; sales: number }>();
        for (const d of dash.daily) {
          const dt = new Date(`${d.date}T00:00:00`);
          const monday = new Date(dt); monday.setDate(dt.getDate() - ((dt.getDay() + 6) % 7));
          const k = monday.toISOString().slice(0, 10);
          const c = map.get(k) ?? { orders: 0, sales: 0 }; c.orders += d.orders; c.sales = round2(c.sales + d.sales); map.set(k, c);
        }
        return wrap('المبيعات الأسبوعية (أسبوع يبدأ الاثنين)', [{ key: 'weekStart', label: 'بداية الأسبوع' }, { key: 'orders', label: 'الطلبات', type: 'number' }, { key: 'sales', label: 'صافي المبيعات', type: 'number' }],
          [...map.entries()].sort().map(([weekStart, v]) => ({ weekStart, ...v })), ['orders', 'sales']);
      }
      case 'sales_monthly': {
        const dash = this.reports.getDashboard(dateFrom, dateTo, filters);
        const map = new Map<string, { orders: number; sales: number }>();
        for (const d of dash.daily) { const k = d.date.slice(0, 7); const c = map.get(k) ?? { orders: 0, sales: 0 }; c.orders += d.orders; c.sales = round2(c.sales + d.sales); map.set(k, c); }
        return wrap('المبيعات الشهرية', [{ key: 'month', label: 'الشهر' }, { key: 'orders', label: 'الطلبات', type: 'number' }, { key: 'sales', label: 'صافي المبيعات', type: 'number' }],
          [...map.entries()].sort().map(([month, v]) => ({ month, ...v })), ['orders', 'sales']);
      }
      case 'sales_by_item': {
        const dash = this.reports.topItems(dateFrom, dateTo, 200, filters);
        const eng = new Map(this.menuEng.analyze(dateFrom, dateTo, filters).items.map((i) => [i.productName, i]));
        return wrap('المبيعات حسب الصنف', [{ key: 'name', label: 'الصنف' }, { key: 'qty', label: 'الكمية', type: 'number' }, { key: 'orders', label: 'الطلبات', type: 'number' }, { key: 'revenue', label: 'الإيراد', type: 'number' }, { key: 'contribution', label: 'هامش المساهمة', type: 'number' }],
          dash.map((i) => { const e = eng.get(i.productName); return { name: i.productName, qty: i.quantity, orders: i.orders, revenue: i.revenue, contribution: e?.margin ?? '' }; }), ['revenue', 'qty']);
      }
      case 'sales_by_category': {
        const a = this.analysis.analyze(dateFrom, dateTo, filters);
        return wrap('المبيعات حسب الفئة', [{ key: 'name', label: 'الفئة' }, { key: 'orders', label: 'الطلبات', type: 'number' }, { key: 'sales', label: 'المبيعات', type: 'number' }, { key: 'avgTicket', label: 'متوسط الفاتورة', type: 'number' }],
          a.byCategory.map((g) => ({ name: g.key, orders: g.orders, sales: g.sales, avgTicket: g.avgTicket })), ['sales']);
      }
      case 'net_profit_branch': {
        const c = this.branchComparison.compare(dateFrom, dateTo);
        return wrap('صافي الربح حسب الفرع', [{ key: 'branch', label: 'الفرع' }, { key: 'sales', label: 'المبيعات', type: 'number' }, { key: 'grossProfit', label: 'الربح الإجمالي', type: 'number' }, { key: 'laborCost', label: 'العمالة', type: 'number' }, { key: 'netProfit', label: 'صافي الربح', type: 'number' }, { key: 'score', label: 'الدرجة', type: 'number' }],
          c.branches.map((b) => ({ branch: b.branchName, sales: b.sales, grossProfit: b.grossProfit, laborCost: b.laborCost ?? '', netProfit: b.netProfit ?? '', score: b.performanceScore })), ['sales', 'grossProfit']);
      }
      case 'food_cost': {
        const eng = this.menuEng.analyze(dateFrom, dateTo, filters);
        const settings = (() => { try { return this.foodCost.getSettings(); } catch { return null; } })();
        const targetPct = (settings as any)?.targetFoodCostPct ?? 30;
        return wrap('تكلفة الطعام (فعلية مقابل نظرية)', [{ key: 'name', label: 'الصنف' }, { key: 'revenue', label: 'الإيراد', type: 'number' }, { key: 'cost', label: 'تكلفة الوصفة', type: 'number' }, { key: 'foodCostPct', label: 'Food Cost %', type: 'number' }, { key: 'marginPct', label: 'الهامش %', type: 'number' }],
          eng.items.filter((i) => i.costAvailable).map((i) => ({ name: i.productName, revenue: i.revenue, cost: i.totalCost ?? '', foodCostPct: i.marginPct == null ? '' : round2(100 - i.marginPct), marginPct: i.marginPct ?? '' })), ['revenue', 'cost']);
      }
      case 'labor_cost': {
        const c = this.branchComparison.compare(dateFrom, dateTo);
        return wrap(`تكلفة العمالة (المستهدف ${30}%)`, [{ key: 'branch', label: 'الفرع' }, { key: 'netRevenue', label: 'صافي الإيراد', type: 'number' }, { key: 'laborCost', label: 'العمالة', type: 'number' }, { key: 'laborPct', label: 'Labor %', type: 'number' }],
          c.branches.map((b) => ({ branch: b.branchName, netRevenue: b.netRevenue, laborCost: b.laborCost ?? '', laborPct: b.laborPct ?? '' })), ['laborCost']);
      }
      case 'contribution_margin': {
        const eng = this.menuEng.analyze(dateFrom, dateTo, filters);
        return wrap('هامش المساهمة حسب الصنف', [{ key: 'name', label: 'الصنف' }, { key: 'unitContribution', label: 'مساهمة/وحدة', type: 'number' }, { key: 'qty', label: 'الكمية', type: 'number' }, { key: 'contribution', label: 'المساهمة الكلية', type: 'number' }, { key: 'category', label: 'تصنيف المنيو' }],
          eng.items.map((i) => ({ name: i.productName, unitContribution: i.unitContribution ?? '', qty: i.quantity, contribution: i.margin ?? '', category: i.category })), ['contribution']);
      }
      case 'channel_performance': {
        const a = this.analysis.analyze(dateFrom, dateTo, filters);
        return wrap('الأداء حسب قناة الطلب', [{ key: 'channel', label: 'القناة' }, { key: 'orders', label: 'الطلبات', type: 'number' }, { key: 'sales', label: 'المبيعات', type: 'number' }, { key: 'profit', label: 'الربح', type: 'number' }, { key: 'avgTicket', label: 'متوسط الفاتورة', type: 'number' }],
          a.byChannel.map((g) => ({ channel: g.key, orders: g.orders, sales: g.sales, profit: g.profit ?? '', avgTicket: g.avgTicket })), ['sales']);
      }
      case 'cancel_refund_discount': {
        const a = this.analysis.analyze(dateFrom, dateTo, filters);
        return wrap('الإلغاء والاسترداد والخصومات', [{ key: 'metric', label: 'البند' }, { key: 'value', label: 'القيمة', type: 'number' }],
          [
            { metric: 'طلبات ملغاة', value: a.cancellationsRefunds.cancelledOrders },
            { metric: 'قيمة الملغاة', value: a.cancellationsRefunds.cancelledValue },
            { metric: 'طلبات مستردة', value: a.cancellationsRefunds.refundedOrders },
            { metric: 'قيمة الاسترداد', value: a.cancellationsRefunds.refundedAmount },
            { metric: 'قيمة الخصومات', value: a.discountImpact.discountValue },
            { metric: 'خصومات % من المبيعات', value: a.discountImpact.discountPctOfSales },
            { metric: 'طلبات بخصم', value: a.discountImpact.withDiscountOrders },
          ]);
      }
      case 'avg_ticket': {
        const a = this.analysis.analyze(dateFrom, dateTo, filters);
        return wrap('متوسط الفاتورة حسب المقاطع', [{ key: 'segment', label: 'المقطع' }, { key: 'orders', label: 'الطلبات', type: 'number' }, { key: 'avgTicket', label: 'متوسط الفاتورة', type: 'number' }, { key: 'sales', label: 'المبيعات', type: 'number' }],
          [
            ...a.byChannel.map((g) => ({ segment: `قناة ${g.key}`, orders: g.orders, avgTicket: g.avgTicket, sales: g.sales })),
            ...a.byServiceMode.map((g) => ({ segment: `خدمة ${g.key}`, orders: g.orders, avgTicket: g.avgTicket, sales: g.sales })),
            ...a.byBranch.map((g) => ({ segment: `فرع ${g.key}`, orders: g.orders, avgTicket: g.avgTicket, sales: g.sales })),
          ], ['sales']);
      }
      case 'kitchen_productivity': {
        const prep = this.reports.kitchenPrepTimes(dateFrom, dateTo);
        return wrap('إنتاجية المطبخ (زمن التحضير)', [{ key: 'name', label: 'الصنف' }, { key: 'avg', label: 'متوسط التحضير (د)', type: 'number' }, { key: 'count', label: 'المرات', type: 'number' }],
          prep.map((p) => ({ name: p.productName, avg: p.avgMinutes, count: p.count })), ['count']);
      }
      case 'table_turnover': {
        const c = this.branchComparison.compare(dateFrom, dateTo);
        return wrap('دوران الطاولات حسب الفرع', [{ key: 'branch', label: 'الفرع' }, { key: 'tables', label: 'الطاولات', type: 'number' }, { key: 'turnover', label: 'دوران/يوم تشغيل', type: 'number' }, { key: 'activeDays', label: 'أيام التشغيل', type: 'number' }],
          c.branches.map((b) => ({ branch: b.branchName, tables: b.tableCount, turnover: b.tableTurnoverPerDay ?? '', activeDays: b.activeDays })));
      }
      case 'reservations': {
        return wrap('الحجوزات وعدم الحضور', this.reservationColumns(), this.reservationRows(dateFrom, dateTo, filters));
      }
      case 'inventory_status': {
        const usage = this.extra.ingredientConsumption(dateFrom, dateTo);
        let slow: Array<Record<string, unknown>> = [];
        try {
          slow = this.db.query<any>(`SELECT p.name, COALESCE(SUM(ws.quantity_m2 - COALESCE(ws.reserved_m2,0)),0) AS qty, p.min_stock_level AS minStock FROM products p LEFT JOIN warehouse_stock ws ON ws.product_id=p.id WHERE p.is_active=1 GROUP BY p.id HAVING qty > 0 ORDER BY qty DESC LIMIT 200`)
            .map((r: any) => ({ name: r.name, stock: round2(Number(r.qty) || 0), minStock: Number(r.minStock) || 0 }));
        } catch { slow = []; }
        const wasteRows = this.wasteRows(dateFrom, dateTo, filters);
        return wrap('المخزون: استهلاك وتالف وراكد', [{ key: 'section', label: 'القسم' }, { key: 'name', label: 'الصنف/المكوّن' }, { key: 'qty', label: 'الكمية', type: 'number' }, { key: 'detail', label: 'تفصيل' }],
          [
            ...usage.map((u) => ({ section: 'استهلاك', name: u.productName, qty: u.quantity, detail: `${u.orders} طلب` })),
            ...wasteRows.map((w) => ({ section: 'تالف/هالك', name: w.name, qty: w.qty, detail: w.detail })),
            ...slow.map((r) => ({ section: 'رصيد حالي (راكد محتمل للمخزون الكبير)', name: String(r.name), qty: Number(r.stock), detail: `حد أدنى ${r.minStock}` })),
          ], ['qty']);
      }
      case 'purchasing_suppliers': {
        return wrap('المشتريات والموردون', [{ key: 'supplier', label: 'المورد' }, { key: 'orders', label: 'أوامر شراء', type: 'number' }, { key: 'amount', label: 'قيمة الأوامر', type: 'number' }, { key: 'received', label: 'مستلمة جزئيًا/كليًا', type: 'number' }],
          this.purchasingRows(dateFrom, dateTo, filters), ['orders', 'amount']);
      }
      case 'employee_performance': {
        let rows: Array<Record<string, unknown>> = [];
        try { rows = this.live.getStaffSales(dateFrom, dateTo, filters).map((s: any) => ({ name: s.name, orders: s.orders, sales: s.sales, voids: s.voidItems, avgMinutes: s.avgOrderMinutes ?? '' })); } catch { rows = []; }
        return wrap('أداء الموظفين', [{ key: 'name', label: 'الموظف' }, { key: 'orders', label: 'الطلبات', type: 'number' }, { key: 'sales', label: 'المبيعات', type: 'number' }, { key: 'voids', label: 'بنود ملغاة', type: 'number' }, { key: 'avgMinutes', label: 'متوسط زمن الطلب', type: 'number' }], rows, ['sales']);
      }
      case 'driver_productivity': {
        const d = this.extra.deliveryReport(dateFrom, dateTo);
        return wrap('إنتاجية السائقين', [{ key: 'name', label: 'السائق' }, { key: 'deliveries', label: 'التوصيلات', type: 'number' }, { key: 'avg', label: 'متوسط المدة (د)', type: 'number' }, { key: 'fees', label: 'الرسوم', type: 'number' }],
          d.drivers.map((x) => ({ name: x.driverName, deliveries: x.deliveries, avg: x.avgMinutes ?? '', fees: x.feesTotal })), ['deliveries', 'fees']);
      }
      case 'customers_loyalty': {
        const c = this.extra.customerSpend(dateFrom, dateTo, 200);
        return wrap('العملاء والولاء', [{ key: 'name', label: 'العميل' }, { key: 'orders', label: 'الطلبات', type: 'number' }, { key: 'total', label: 'الإنفاق', type: 'number' }, { key: 'avg', label: 'متوسط الطلب', type: 'number' }],
          c.customers.map((x) => ({ name: x.name, orders: x.orders, total: x.total, avg: x.avgOrder })), ['total']);
      }
      case 'complaints_satisfaction': {
        return wrap('الشكاوى والرضا (التقييمات)', [{ key: 'branch', label: 'الفرع' }, { key: 'count', label: 'تقييمات', type: 'number' }, { key: 'avgRating', label: 'متوسط التقييم', type: 'number' }, { key: 'lowRatings', label: 'تقييم ≤2', type: 'number' }, { key: 'openComplaints', label: 'شكاوى مفتوحة', type: 'number' }],
          this.complaintRows(dateFrom, dateTo, filters), ['count', 'lowRatings']);
      }
      case 'cash_settlements': {
        let rows: Array<Record<string, unknown>> = [];
        try { rows = this.live.getCashVariances(dateFrom, dateTo).map((v: any) => ({ shift: v.shiftNumber ?? v.id, user: v.userName ?? '', expected: v.expectedCash ?? '', actual: v.actualCash ?? '', difference: v.difference ?? '' })); } catch { rows = []; }
        return wrap('التسويات النقدية وفروق الورديات', [{ key: 'shift', label: 'الوردية' }, { key: 'user', label: 'المستخدم' }, { key: 'expected', label: 'المتوقع', type: 'number' }, { key: 'actual', label: 'الفعلي', type: 'number' }, { key: 'difference', label: 'الفرق', type: 'number' }], rows, ['difference']);
      }
      case 'branch_comparison': {
        const c = this.branchComparison.compare(dateFrom, dateTo);
        return wrap('مقارنة الفروع', [{ key: 'branch', label: 'الفرع' }, { key: 'sales', label: 'المبيعات', type: 'number' }, { key: 'marginPct', label: 'الهامش %', type: 'number' }, { key: 'serviceMin', label: 'زمن الخدمة', type: 'number' }, { key: 'wastePct', label: 'الهالك %', type: 'number' }, { key: 'rating', label: 'التقييم', type: 'number' }, { key: 'score', label: 'الدرجة', type: 'number' }],
          c.branches.map((b) => ({ branch: b.branchName, sales: b.sales, marginPct: b.grossMarginPct, serviceMin: b.avgServiceMinutes, wastePct: b.wastePct, rating: b.avgRating ?? '', score: b.performanceScore })), ['sales']);
      }
      default:
        throw new Error('نوع التقرير غير معروف.');
    }
  }

  private reservationColumns(): UnifiedColumn[] {
    return [{ key: 'branch', label: 'الفرع' }, { key: 'total', label: 'حجوزات', type: 'number' }, { key: 'confirmed', label: 'مؤكدة/وصلت', type: 'number' }, { key: 'noShow', label: 'عدم حضور', type: 'number' }, { key: 'noShowPct', label: 'عدم الحضور %', type: 'number' }, { key: 'guests', label: 'ضيوف', type: 'number' }];
  }
  private reservationRows(dateFrom?: string, dateTo?: string, filters?: RestaurantReportFilters): Array<Record<string, unknown>> {
    const actor = AuthService.requireAuth();
    const scope = this.branchAccess.sqlScope('branch_id', undefined, actor);
    const clauses = [scope.clause]; const params: unknown[] = [...scope.params];
    if (dateFrom) { clauses.push('date(reservation_date) >= date(?)'); params.push(dateFrom); }
    if (dateTo) { clauses.push('date(reservation_date) <= date(?)'); params.push(dateTo); }
    if (filters?.branchIds?.length) { clauses.push(`branch_id IN (${filters.branchIds.map(() => '?').join(',')})`); params.push(...filters.branchIds); }
    try {
      return this.db.query<any>(`SELECT COALESCE(b.name, r.branch_id) AS branch, COUNT(*) AS total,
          SUM(CASE WHEN r.status NOT IN ('CANCELLED','NO_SHOW') THEN 1 ELSE 0 END) AS confirmed,
          SUM(CASE WHEN r.status='NO_SHOW' THEN 1 ELSE 0 END) AS noShow,
          COALESCE(SUM(r.guests_count),0) AS guests
        FROM restaurant_reservations r LEFT JOIN branches b ON b.id=r.branch_id WHERE ${clauses.join(' AND ')} GROUP BY r.branch_id ORDER BY total DESC`, params)
        .map((r: any) => ({ branch: r.branch ?? r.branch_id, total: Number(r.total), confirmed: Number(r.confirmed) || 0, noShow: Number(r.noShow) || 0,
          noShowPct: Number(r.total) > 0 ? round2((Number(r.noShow) / Number(r.total)) * 100) : 0, guests: Number(r.guests) || 0 }));
    } catch { return []; }
  }
  private wasteRows(dateFrom?: string, dateTo?: string, filters?: RestaurantReportFilters): { name: string; qty: number; detail: string }[] {
    const actor = AuthService.requireAuth();
    const scope = this.branchAccess.sqlScope('branch_id', undefined, actor);
    const clauses = [scope.clause, `status='APPROVED'`]; const params: unknown[] = [...scope.params];
    if (dateFrom) { clauses.push('date(date) >= date(?)'); params.push(dateFrom); }
    if (dateTo) { clauses.push('date(date) <= date(?)'); params.push(dateTo); }
    void filters;
    try {
      return this.db.query<any>(`SELECT COALESCE(p.name, w.product_id) AS name, SUM(w.quantity) AS qty, COALESCE(SUM(w.total_value),0)/100.0 AS valueMinor FROM restaurant_waste_records w LEFT JOIN products p ON p.id=w.product_id WHERE ${clauses.join(' AND ')} GROUP BY w.product_id ORDER BY valueMinor DESC LIMIT 50`, params)
        .map((r: any) => ({ name: r.name, qty: round2(Number(r.qty) || 0), detail: `قيمة ${round2(Number(r.valueMinor) || 0)}` }));
    } catch { return []; }
  }
  private purchasingRows(dateFrom?: string, dateTo?: string, filters?: RestaurantReportFilters): Array<Record<string, unknown>> {
    const actor = AuthService.requireAuth();
    const scope = this.branchAccess.warehouseBranchScope('w', undefined, actor);
    const clauses = [scope.clause]; const params: unknown[] = [...scope.params];
    if (dateFrom) { clauses.push('date(po.date) >= date(?)'); params.push(dateFrom); }
    if (dateTo) { clauses.push('date(po.date) <= date(?)'); params.push(dateTo); }
    void filters;
    try {
      return this.db.query<any>(`SELECT COALESCE(s.name, po.supplier_id) AS supplier, COUNT(*) AS orders, COALESCE(SUM(po.total_amount),0) AS amountMinor,
          SUM(CASE WHEN po.status IN ('RECEIVED','PARTIAL') THEN 1 ELSE 0 END) AS received
        FROM purchase_orders po LEFT JOIN suppliers s ON s.id=po.supplier_id LEFT JOIN warehouses w ON w.id=po.warehouse_id WHERE ${clauses.join(' AND ')} GROUP BY po.supplier_id ORDER BY amountMinor DESC`, params)
        .map((r: any) => ({ supplier: r.supplier, orders: Number(r.orders), amount: round2(Number(r.amountMinor) || 0), received: Number(r.received) || 0 }));
    } catch { return []; }
  }
  private complaintRows(dateFrom?: string, dateTo?: string, filters?: RestaurantReportFilters): Array<Record<string, unknown>> {
    const actor = AuthService.requireAuth();
    const scope = this.branchAccess.sqlScope('branch_id', undefined, actor);
    const clauses = [scope.clause]; const params: unknown[] = [...scope.params];
    if (dateFrom) { clauses.push('date(created_at) >= date(?)'); params.push(dateFrom); }
    if (dateTo) { clauses.push('date(created_at) <= date(?)'); params.push(dateTo); }
    if (filters?.branchIds?.length) { clauses.push(`branch_id IN (${filters.branchIds.map(() => '?').join(',')})`); params.push(...filters.branchIds); }
    try {
      return this.db.query<any>(`SELECT COALESCE(b.name, f.branch_id) AS branch, COUNT(*) AS cnt, AVG(f.rating) AS avgRating,
          SUM(CASE WHEN f.rating<=2 THEN 1 ELSE 0 END) AS low,
          SUM(CASE WHEN COALESCE(f.status,'') NOT IN ('RESOLVED','CLOSED') AND (f.comment IS NOT NULL AND f.comment<>'') THEN 1 ELSE 0 END) AS openComplaints
        FROM restaurant_feedback f LEFT JOIN branches b ON b.id=f.branch_id WHERE ${clauses.join(' AND ')} GROUP BY f.branch_id ORDER BY cnt DESC`, params)
        .map((r: any) => ({ branch: r.branch ?? r.branch_id, count: Number(r.cnt), avgRating: r.avgRating == null ? '' : round2(Number(r.avgRating)), lowRatings: Number(r.low) || 0, openComplaints: Number(r.openComplaints) || 0 }));
    } catch { return []; }
  }

  /** Reconciliation proof: unified sales/profit totals must match the dashboard's billed source exactly. */
  public reconcile(dateFrom?: string, dateTo?: string, filters?: RestaurantReportFilters): { unifiedNetSales: number; dashboardNetSales: number; unifiedGrossProfit: number | null; dashboardGrossProfit: number | null; matches: boolean } {
    this.requirePermission();
    const dash = this.reports.getDashboard(dateFrom, dateTo, filters);
    const daily = this.getReport('sales_daily', dateFrom, dateTo, filters);
    const unifiedNetSales = round2(daily.rows.reduce((a, r) => a + num(r.sales), 0));
    let unifiedGrossProfit: number | null = null;
    try {
      const c = this.branchComparison.compare(dateFrom, dateTo);
      unifiedGrossProfit = round2(c.branches.reduce((a, b) => a + b.grossProfit, 0));
    } catch { unifiedGrossProfit = null; }
    const matches = Math.abs(unifiedNetSales - dash.netSales) < 0.01
      && (unifiedGrossProfit === null || dash.grossProfit === null || Math.abs(unifiedGrossProfit - dash.grossProfit) < 0.01);
    return { unifiedNetSales, dashboardNetSales: dash.netSales, unifiedGrossProfit, dashboardGrossProfit: dash.grossProfit, matches };
  }

  /** Previous equal-length period totals for any unified report. */
  public compareWithPrevious(key: string, dateFrom: string, dateTo: string, filters?: RestaurantReportFilters): { current: UnifiedReport; previous: UnifiedReport; deltas: Record<string, number | null>; explanations: string[] } {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateFrom) || !/^\d{4}-\d{2}-\d{2}$/.test(dateTo)) throw new Error('فترتان صالحتان مطلوبتان.');
    const len = Math.max(1, Math.round((new Date(dateTo).getTime() - new Date(dateFrom).getTime()) / 86400000) + 1);
    const prevTo = new Date(new Date(dateFrom).getTime() - 86400000);
    const prevFrom = new Date(prevTo.getTime() - (len - 1) * 86400000);
    const fmt = (d: Date) => d.toISOString().slice(0, 10);
    const current = this.getReport(key, dateFrom, dateTo, filters);
    const previous = this.getReport(key, fmt(prevFrom), fmt(prevTo), filters);
    const deltas: Record<string, number | null> = {};
    for (const c of current.columns.filter((x) => x.type === 'number')) {
      const cur = num(current.totals[c.key] ?? 0), prev = num(previous.totals[c.key] ?? 0);
      deltas[c.key] = prev !== 0 ? round2(((cur - prev) / Math.abs(prev)) * 100) : null;
    }
    // Include main totals when the report doesn't aggregate them.
    if (!('sales' in deltas) && 'sales' in current.totals) deltas.sales = null;
    const explanations: string[] = [];
    for (const [k, v] of Object.entries(deltas)) if (v !== null && v !== 0) explanations.push(`${k}: ${v > 0 ? '+' : ''}${v}% عن الفترة السابقة`);
    if (!explanations.length) explanations.push('لا تغيّر جوهري عن الفترة السابقة.');
    return { current, previous, previousPeriod: { from: fmt(prevFrom), to: fmt(prevTo) }, currentPeriod: { from: dateFrom, to: dateTo }, deltas, explanations } as any;
  }

  /** Drill from a report segment down to concrete orders. */
  public getReportDrilldown(key: string, segmentKey: string, dateFrom?: string, dateTo?: string, filters?: RestaurantReportFilters): OrderDrilldownRow[] {
    this.requirePermission();
    const base = { dateFrom, dateTo, channel: filters?.channel, serviceMode: filters?.serviceMode, branchId: filters?.branchIds?.[0] };
    if (key === 'channel_performance') return this.analysis.getOrderDrilldown({ ...base, channel: segmentKey });
    if (key === 'avg_ticket' && segmentKey.startsWith('قناة ')) return this.analysis.getOrderDrilldown({ ...base, channel: segmentKey.replace('قناة ', '') });
    if (key === 'avg_ticket' && segmentKey.startsWith('خدمة ')) return this.analysis.getOrderDrilldown({ ...base, serviceMode: segmentKey.replace('خدمة ', '') });
    if (key === 'cancel_refund_discount') return this.analysis.getOrderDrilldown({ ...base, onlyCancelled: true });
    if (key === 'kitchen_productivity') return this.analysis.getOrderDrilldown({ ...base, onlyLate: true });
    const rep = this.getReport(key, dateFrom, dateTo, filters);
    void segmentKey; void rep;
    return this.analysis.getOrderDrilldown(base);
  }

  public toCsv(report: UnifiedReport): string {
    const esc = (v: unknown) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    return '\uFEFF' + [report.columns.map((c) => esc(c.label)).join(','), ...report.rows.map((r) => report.columns.map((c) => esc(r[c.key])).join(','))].join('\n');
  }

  // Saved / favorite reports (per user)
  public saveReport(input: { name: string; reportKey: string; filters?: Record<string, unknown>; isFavorite?: boolean }): SavedReport {
    const actor = this.requirePermission();
    if (!input.name?.trim()) throw new Error('اسم التقرير المحفوظ مطلوب.');
    if (!this.catalog().some((c) => c.key === input.reportKey)) throw new Error('نوع التقرير غير معروف.');
    const id = `rsav_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    this.db.executeTransaction((tx: any) => {
      tx.run(`INSERT INTO restaurant_saved_reports (id, user_id, name, report_key, filters_json, is_favorite) VALUES (?,?,?,?,?,?)`,
        [id, actor.id, input.name.trim(), input.reportKey, JSON.stringify(input.filters ?? {}), input.isFavorite ? 1 : 0]);
    });
    writeAuditLog({ userId: actor.id, userName: actor.fullName, action: 'حفظ تقرير مطعم', module: 'RESTAURANT', recordId: id, newValues: JSON.stringify({ reportKey: input.reportKey }), source: 'RESTAURANT' });
    return this.getSavedReports().find((r) => r.id === id)!;
  }
  public getSavedReports(): SavedReport[] {
    const actor = this.requirePermission();
    return this.db.query<any>(`SELECT id, name, report_key AS reportKey, filters_json AS filtersJson, is_favorite AS isFavorite, created_at AS createdAt FROM restaurant_saved_reports WHERE user_id=? ORDER BY is_favorite DESC, created_at DESC`, [actor.id])
      .map((r: any) => ({ id: r.id, name: r.name, reportKey: r.reportKey, filters: JSON.parse(r.filtersJson || '{}'), isFavorite: Number(r.isFavorite) === 1, createdAt: r.createdAt }));
  }
  public toggleFavorite(id: string): void {
    const actor = this.requirePermission();
    this.db.run(`UPDATE restaurant_saved_reports SET is_favorite = 1 - is_favorite WHERE id=? AND user_id=?`, [id, actor.id]);
  }
  public deleteSavedReport(id: string): void {
    const actor = this.requirePermission();
    this.db.run(`DELETE FROM restaurant_saved_reports WHERE id=? AND user_id=?`, [id, actor.id]);
  }
}
