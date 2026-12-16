import { financialFieldVisibility } from '../auth/sensitiveFields';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { BranchAccessService } from '../auth/BranchAccessService';
import { ModuleRegistryService } from '../config/ModuleRegistryService';
import { PermissionService } from '../auth/PermissionService';
import { localDateString } from '../../../utils/shared/date';
import { RestaurantAuditIntegrityService } from './RestaurantAuditIntegrityService';
import { round2 } from '@ceramisys/domain-restaurant';

export interface BranchMetrics {
  branchId: string;
  branchName: string;
  orders: number;
  sales: number;
  avgTicket: number;
  grossProfit: number;
  grossMarginPct: number;
  totalCost: number;
  avgServiceMinutes: number;
  wasteValue: number;
  wastePct: number;
  discountValue: number;
  cancellationRate: number;
  performanceScore: number;
  /** Average customer rating (1–5) from restaurant feedback in the period; null when none. */
  avgRating: number | null;
  ratingCount: number;
  /** Payroll gross for months overlapping the period; null without payroll.view or without payroll data. */
  laborCost: number | null;
  laborPct: number | null;
  /** grossProfit − laborCost; null when laborCost is unknown. */
  netProfit: number | null;
  /** Net revenue = gross sales − order discounts. */
  netRevenue: number;
  /** Food cost (COGS implied by gross profit) and its % of net revenue. */
  foodCost: number;
  foodCostPct: number;
  discountPct: number;
  /** Days in the period with at least one order (operating-day normalization). */
  activeDays: number;
  salesPerOperatingDay: number;
  profitPerOperatingDay: number;
  tableCount: number;
  /** Dine-in orders per table per operating day; null when the branch has no tables. */
  tableTurnoverPerDay: number | null;
  rank: number;
  causes: string[];
}
export interface KpiDefinition { key: string; label: string; definition: string }
export interface BestPractice { kpi: string; label: string; bestBranchId: string; bestBranchName: string; bestValue: number; worstBranchId: string; worstBranchName: string; worstValue: number; explanation: string }
export interface BranchDrilldown {
  branchId: string; branchName: string;
  slowOrders: { orderId: string; orderNumber: string; avgPrepMinutes: number }[];
  cancelledOrders: { orderId: string; orderNumber: string; createdAt: string }[];
  topDiscountOrders: { orderId: string; orderNumber: string; discount: number }[];
  wasteRecords: { id: string; date: string; quantity: number; value: number; reason: string | null }[];
  lowRatings: { id: string; rating: number; createdAt: string }[];
}
export interface BranchPeriodDelta {
  branchId: string; branchName: string;
  current: { from: string | null; to: string | null; sales: number; grossProfit: number; orders: number; avgTicket: number; wastePct: number; avgServiceMinutes: number };
  previous: { from: string; to: string; sales: number; grossProfit: number; orders: number; avgTicket: number; wastePct: number; avgServiceMinutes: number } | null;
  changesPct: Record<string, number | null>;
  explanations: string[];
}

export interface BranchComparison {
  periodFrom: string | null;
  periodTo: string | null;
  periodDays: number | null;
  branches: BranchMetrics[];
  averages: {
    sales: number; grossMarginPct: number; avgServiceMinutes: number; wastePct: number; cancellationRate: number;
  };
  bestBranchId: string | null;
  worstBranchId: string | null;
  definitions: KpiDefinition[];
  bestPractices: BestPractice[];
  /** Why the best branch beat the worst, quantified per KPI. */
  topVsBottomExplanation: string[];
  generatedAt: string;
}

const KPI_DEFINITIONS: KpiDefinition[] = [
  { key: 'sales', label: 'المبيعات الإجمالية', definition: 'مجموع بنود الطلبات غير الملغاة (quantity × unit price) داخل الفترة' },
  { key: 'netRevenue', label: 'صافي الإيرادات', definition: 'المبيعات الإجمالية − خصومات الفواتير' },
  { key: 'foodCostPct', label: 'Food Cost %', definition: '(صافي الإيرادات − الربح الإجمالي) ÷ صافي الإيرادات × 100' },
  { key: 'laborPct', label: 'Labor Cost %', definition: 'إجمالي رواتب الفترة ÷ صافي الإيرادات × 100 (يتطلب صلاحية الرواتب)' },
  { key: 'avgTicket', label: 'متوسط الفاتورة', definition: 'المبيعات الإجمالية ÷ عدد الطلبات' },
  { key: 'avgServiceMinutes', label: 'زمن التحضير/الخدمة', definition: 'متوسط زمن تجهيز بنود الطلب (إنشاء البند ← جاهز/مُقدَّم)' },
  { key: 'wastePct', label: 'الهالك %', definition: 'قيمة الهالك المعتمد ÷ المبيعات الإجمالية × 100' },
  { key: 'discountPct', label: 'الخصومات %', definition: 'خصومات الفواتير ÷ المبيعات الإجمالية × 100' },
  { key: 'cancellationRate', label: 'الإلغاءات %', definition: 'الطلبات الملغاة ÷ كل الطلبات × 100' },
  { key: 'tableTurnoverPerDay', label: 'دوران الطاولة', definition: 'طلبات الصالة ÷ (عدد الطاولات × أيام التشغيل الفعلية)' },
  { key: 'salesPerOperatingDay', label: 'مبيعات يوم التشغيل', definition: 'المبيعات ÷ الأيام التي بها طلبات فعليًا في الفترة (تطبيع لساعات/أيام عمل الفروع)' },
];

const major = (value: number | null | undefined) => Number(value || 0) / 100;

/**
 * Automatic branch comparison for restaurant chains.
 *
 * Compares sales, costs, profitability, service speed and waste across every
 * accessible branch, then attributes the difference to concrete causes
 * (waste, prep time, discounts, cancellations) with the numbers behind it.
 * Every generated comparison is written to the tamper-evident audit trail.
 */
export class RestaurantBranchComparisonService {
  private db = DatabaseManager.getInstance();
  private branchAccess = new BranchAccessService();
  private audit = new RestaurantAuditIntegrityService();

  private requirePermission(permission: string) {
    ModuleRegistryService.assertModuleEnabled('restaurant');
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, permission);
    return actor;
  }

  public compare(dateFrom?: string, dateTo?: string): BranchComparison {
    const actor = this.requirePermission('restaurant.comparison.view');
    // A comparison must span every branch the actor is authorized to see,
    // not only the currently selected branch.
    const scope = this.branchAccess.sqlScope('o.branch_id', undefined, actor, true);
    const from = dateFrom ? `AND date(o.created_at) >= date('${dateFrom.replace(/'/g, "''")}')` : '';
    const to = dateTo ? `AND date(o.created_at) <= date('${dateTo.replace(/'/g, "''")}')` : '';

    const rows = this.db.query<any>(
      `SELECT o.branch_id AS branchId, COALESCE(b.name, o.branch_id) AS branchName,
              COUNT(*) AS orders,
              COALESCE(SUM(items.gross_minor), 0) AS grossMinor,
              COALESCE(SUM(o.discount_minor), 0) AS discountMinor,
              COALESCE(SUM(si.gross_profit), 0) AS grossProfitMinor,
              COALESCE(SUM(
                CASE WHEN o.status = 'CANCELLED' THEN 1 ELSE 0 END
              ), 0) AS cancelled,
              COALESCE(AVG(
                (SELECT AVG((julianday(i.updated_at) - julianday(i.created_at)) * 24 * 60)
                 FROM restaurant_order_items i WHERE i.order_id = o.id AND i.kitchen_status IN ('READY','SERVED'))
              ), 0) AS avgServiceMinutes
       FROM restaurant_orders o
       LEFT JOIN branches b ON b.id = o.branch_id
       LEFT JOIN sales_invoices si ON si.restaurant_order_id = o.id
       LEFT JOIN (
         SELECT order_id, SUM(quantity * unit_price_minor) AS gross_minor
         FROM restaurant_order_items WHERE kitchen_status != 'VOID' GROUP BY order_id
       ) items ON items.order_id = o.id
       WHERE ${scope.clause} ${from} ${to}
       GROUP BY o.branch_id ORDER BY grossMinor DESC`,
      scope.params
    );

    const wasteByBranch = new Map<string, number>();
    for (const row of this.db.query<any>(
      `SELECT w.branch_id AS branchId, COALESCE(SUM(w.total_value), 0) AS valueMinor
       FROM restaurant_waste_records w
       WHERE w.status = 'APPROVED' AND w.branch_id IS NOT NULL
         ${dateFrom ? `AND w.date >= date('${dateFrom.replace(/'/g, "''")}')` : ''}
         ${dateTo ? `AND w.date <= date('${dateTo.replace(/'/g, "''")}')` : ''}
       GROUP BY w.branch_id`,
      []
    )) {
      wasteByBranch.set(row.branchId, major(row.valueMinor));
    }

    const ratingByBranch = new Map<string, { avg: number; n: number }>();
    for (const row of this.db.query<any>(
      `SELECT branch_id AS branchId, AVG(rating) AS avg, COUNT(rating) AS n
       FROM restaurant_feedback
       WHERE rating IS NOT NULL AND branch_id IS NOT NULL
         ${dateFrom ? `AND date(created_at) >= date('${dateFrom.replace(/'/g, "''")}')` : ''}
         ${dateTo ? `AND date(created_at) <= date('${dateTo.replace(/'/g, "''")}')` : ''}
       GROUP BY branch_id`, []
    )) ratingByBranch.set(row.branchId, { avg: Number(row.avg), n: Number(row.n) });

    // Labor comes from approved payroll (monthly), so only HR-authorized users see it.
    const canSeeLabor = PermissionService.can(actor, 'payroll.view');
    const laborByBranch = new Map<string, number>();
    if (canSeeLabor) {
      const fromMonth = (dateFrom ?? '0000-00-00').slice(0, 7);
      const toMonth = (dateTo ?? localDateString(new Date())).slice(0, 7);
      for (const row of this.db.query<any>(
        `SELECT pr.branch_id AS branchId, COALESCE(SUM(pri.gross_amount), 0) AS grossMinor
         FROM payroll_run_items pri JOIN payroll_runs pr ON pr.id = pri.payroll_run_id
         WHERE pr.status != 'DRAFT' AND pr.period >= ? AND pr.period <= ?
         GROUP BY pr.branch_id`, [fromMonth, toMonth]
      )) laborByBranch.set(row.branchId, major(row.grossMinor));
    }

    const activeDaysByBranch = new Map<string, number>();
    for (const row of this.db.query<any>(
      `SELECT branch_id AS branchId, COUNT(DISTINCT date(created_at)) AS days FROM restaurant_orders WHERE 1=1 ${from.replace(/o\.created_at/g, 'created_at')} ${to.replace(/o\.created_at/g, 'created_at')} GROUP BY branch_id`, []
    )) activeDaysByBranch.set(row.branchId, Number(row.days) || 0);
    const tablesByBranch = new Map<string, number>();
    for (const row of this.db.query<any>(`SELECT branch_id AS branchId, COUNT(*) AS n FROM restaurant_tables WHERE branch_id IS NOT NULL GROUP BY branch_id`, [])) {
      tablesByBranch.set(row.branchId, Number(row.n) || 0);
    }
    const dineInByBranch = new Map<string, number>();
    for (const row of this.db.query<any>(`SELECT branch_id AS branchId, COUNT(*) AS n FROM restaurant_orders WHERE table_id IS NOT NULL ${from.replace(/o\.created_at/g, 'created_at')} ${to.replace(/o\.created_at/g, 'created_at')} GROUP BY branch_id`, [])) {
      dineInByBranch.set(row.branchId, Number(row.n) || 0);
    }

    const branches: BranchMetrics[] = rows.map((row) => {
      const sales = round2(major(row.grossMinor));
      const grossProfit = round2(major(row.grossProfitMinor));
      const grossMarginPct = sales > 0 ? round2((grossProfit / sales) * 100) : 0;
      const wasteValue = round2(wasteByBranch.get(row.branchId) ?? 0);
      const wastePct = sales > 0 ? round2((wasteValue / sales) * 100) : 0;
      const cancellationRate = row.orders > 0 ? round2((row.cancelled / row.orders) * 100) : 0;
      return {
        branchId: row.branchId,
        branchName: row.branchName,
        orders: row.orders,
        sales,
        avgTicket: row.orders > 0 ? round2(sales / row.orders) : 0,
        grossProfit,
        grossMarginPct,
        totalCost: round2(sales - grossProfit),
        avgServiceMinutes: round2(Number(row.avgServiceMinutes) || 0),
        wasteValue,
        wastePct,
        discountValue: round2(major(row.discountMinor)),
        cancellationRate,
        performanceScore: 0,
        avgRating: ratingByBranch.has(row.branchId) ? round2(ratingByBranch.get(row.branchId)!.avg) : null,
        ratingCount: ratingByBranch.get(row.branchId)?.n ?? 0,
        laborCost: laborByBranch.has(row.branchId) ? round2(laborByBranch.get(row.branchId)!) : null,
        laborPct: laborByBranch.has(row.branchId) && sales > 0 ? round2((laborByBranch.get(row.branchId)! / sales) * 100) : null,
        netProfit: laborByBranch.has(row.branchId) ? round2(grossProfit - laborByBranch.get(row.branchId)!) : null,
        netRevenue: round2(sales - major(row.discountMinor)),
        foodCost: round2(sales - grossProfit),
        foodCostPct: sales > 0 ? round2(((sales - grossProfit) / sales) * 100) : 0,
        discountPct: sales > 0 ? round2((major(row.discountMinor) / sales) * 100) : 0,
        activeDays: activeDaysByBranch.get(row.branchId) ?? 0,
        salesPerOperatingDay: (activeDaysByBranch.get(row.branchId) ?? 0) > 0 ? round2(sales / (activeDaysByBranch.get(row.branchId) ?? 1)) : 0,
        profitPerOperatingDay: (activeDaysByBranch.get(row.branchId) ?? 0) > 0 ? round2(grossProfit / (activeDaysByBranch.get(row.branchId) ?? 1)) : 0,
        tableCount: tablesByBranch.get(row.branchId) ?? 0,
        tableTurnoverPerDay: (tablesByBranch.get(row.branchId) ?? 0) > 0 && (activeDaysByBranch.get(row.branchId) ?? 0) > 0
          ? round2((dineInByBranch.get(row.branchId) ?? 0) / ((tablesByBranch.get(row.branchId) ?? 1) * (activeDaysByBranch.get(row.branchId) ?? 1))) : null,
        rank: 0,
        causes: [],
      };
    });

    const avg = (values: number[]) => values.length ? round2(values.reduce((a, b) => a + b, 0) / values.length) : 0;
    const averages = {
      sales: avg(branches.map((b) => b.sales)),
      grossMarginPct: avg(branches.map((b) => b.grossMarginPct)),
      avgServiceMinutes: avg(branches.map((b) => b.avgServiceMinutes)),
      wastePct: avg(branches.map((b) => b.wastePct)),
      cancellationRate: avg(branches.map((b) => b.cancellationRate)),
    };

    // Score: profitability weighted most, then speed, waste and cancellations.
    for (const branch of branches) {
      const marginDelta = branch.grossMarginPct - averages.grossMarginPct;
      const speedDelta = averages.avgServiceMinutes - branch.avgServiceMinutes;
      const wasteDelta = averages.wastePct - branch.wastePct;
      const cancelDelta = averages.cancellationRate - branch.cancellationRate;
      branch.performanceScore = round2(
        50 + marginDelta * 1.5 + speedDelta * 0.8 + wasteDelta * 2 + cancelDelta * 0.5
      );

      const causes: string[] = [];
      if (branch.wastePct > averages.wastePct + 0.5) {
        causes.push(`الهالك ${branch.wastePct}% مقابل متوسط ${averages.wastePct}% — فرق ${round2(branch.wastePct - averages.wastePct)} نقطة`);
      }
      if (branch.avgServiceMinutes > averages.avgServiceMinutes + 1) {
        causes.push(`زمن الخدمة ${branch.avgServiceMinutes} د مقابل متوسط ${averages.avgServiceMinutes} د — تأخر ${round2(branch.avgServiceMinutes - averages.avgServiceMinutes)} د`);
      }
      if (branch.grossMarginPct < averages.grossMarginPct - 1) {
        causes.push(`هامش الربح ${branch.grossMarginPct}% مقابل متوسط ${averages.grossMarginPct}% — أقل بـ ${round2(averages.grossMarginPct - branch.grossMarginPct)} نقطة`);
      }
      if (branch.cancellationRate > averages.cancellationRate + 1) {
        causes.push(`الإلغاء ${branch.cancellationRate}% مقابل متوسط ${averages.cancellationRate}%`);
      }
      if (branch.sales < averages.sales * 0.8) {
        causes.push(`المبيعات ${branch.sales} أقل من متوسط الفروع ${averages.sales}`);
      }
      branch.causes = causes.length ? causes : ['الأداء ضمن المتوسط — لا انحرافات جوهرية'];
    }

    if (!financialFieldVisibility().profit) {
      // Margin/profit are hidden from users without finance.profit.view; the score already ranked on the full data.
      for (const b of branches) {
        b.grossProfit = 0; b.grossMarginPct = 0; b.totalCost = 0; b.netProfit = null;
        b.causes = b.causes.filter((c) => !c.includes('هامش'));
        if (b.causes.length === 0) b.causes = ['الأداء ضمن المتوسط — لا انحرافات جوهرية'];
      }
      averages.grossMarginPct = 0;
    }
    const sorted = [...branches].sort((a, b) => b.performanceScore - a.performanceScore);
    sorted.forEach((b, i) => { b.rank = i + 1; });
    // Best / worst per KPI (own practices) + quantified best-vs-worst explanation.
    const kpiSpecs: [string, string, (b: BranchMetrics) => number | null, 'max' | 'min'][] = [
      ['grossMarginPct', 'هامش الربح', (b) => b.grossMarginPct, 'max'],
      ['foodCostPct', 'Food Cost', (b) => b.foodCostPct, 'min'],
      ['avgTicket', 'متوسط الفاتورة', (b) => b.avgTicket, 'max'],
      ['avgServiceMinutes', 'زمن التحضير', (b) => b.avgServiceMinutes, 'min'],
      ['wastePct', 'الهالك', (b) => b.wastePct, 'min'],
      ['discountPct', 'الخصومات', (b) => b.discountPct, 'min'],
      ['cancellationRate', 'الإلغاءات', (b) => b.cancellationRate, 'min'],
      ['avgRating', 'تقييم العملاء', (b) => b.avgRating, 'max'],
      ['laborPct', 'Labor Cost', (b) => b.laborPct, 'min'],
      ['tableTurnoverPerDay', 'دوران الطاولات', (b) => b.tableTurnoverPerDay, 'max'],
      ['salesPerOperatingDay', 'مبيعات يوم التشغيل', (b) => b.salesPerOperatingDay, 'max'],
    ];
    const bestPractices: BestPractice[] = [];
    for (const [key, label, get, dir] of kpiSpecs) {
      const usable = branches.filter((b) => get(b) !== null);
      if (usable.length < 1) continue;
      const sortedKpi = [...usable].sort((x, y) => dir === 'max' ? (get(y)! - get(x)!) : (get(x)! - get(y)!));
      const best = sortedKpi[0], worst = sortedKpi[sortedKpi.length - 1];
      if (best.branchId === worst.branchId) continue;
      bestPractices.push({
        kpi: key, label, bestBranchId: best.branchId, bestBranchName: best.branchName, bestValue: round2(get(best)!),
        worstBranchId: worst.branchId, worstBranchName: worst.branchName, worstValue: round2(get(worst)!),
        explanation: `${label}: الأفضل «${best.branchName}» (${round2(get(best)!)}${key === 'avgTicket' || key === 'salesPerOperatingDay' ? '' : key === 'avgServiceMinutes' ? ' د' : '%'}) مقابل «${worst.branchName}» (${round2(get(worst)!)}${key === 'avgTicket' || key === 'salesPerOperatingDay' ? '' : key === 'avgServiceMinutes' ? ' د' : '%'}) — انقل ممارسة ${best.branchName} (وصفات/تجهيز/تسعير/خدمة) للفرع الأضعف`,
      });
    }
    const topVsBottomExplanation: string[] = [];
    if (sorted.length >= 2) {
      const top = sorted[0], bottom = sorted[sorted.length - 1];
      const lines: [string, number, number, string][] = [
        ['هامش الربح', top.grossMarginPct, bottom.grossMarginPct, 'نقطة'],
        ['Food Cost', top.foodCostPct, bottom.foodCostPct, 'نقطة'],
        ['متوسط الفاتورة', top.avgTicket, bottom.avgTicket, ''],
        ['زمن التحضير (د)', top.avgServiceMinutes, bottom.avgServiceMinutes, 'دقيقة'],
        ['الهالك %', top.wastePct, bottom.wastePct, 'نقطة'],
        ['الخصومات %', top.discountPct, bottom.discountPct, 'نقطة'],
        ['الإلغاءات %', top.cancellationRate, bottom.cancellationRate, 'نقطة'],
        ['مبيعات يوم التشغيل', top.salesPerOperatingDay, bottom.salesPerOperatingDay, ''],
      ];
      for (const [label, tv, bv, unit] of lines) {
        const delta = round2(tv - bv);
        if (delta !== 0) topVsBottomExplanation.push(`«${top.branchName}» يتفوق على «${bottom.branchName}» في ${label}: ${tv} مقابل ${bv} ${unit} (فرق ${delta > 0 ? '+' : ''}${delta})`);
      }
      if (top.avgRating !== null && bottom.avgRating !== null) topVsBottomExplanation.push(`تقييم العملاء: «${top.branchName}» ${top.avgRating}★ (${top.ratingCount}) مقابل «${bottom.branchName}» ${bottom.avgRating}★ (${bottom.ratingCount})`);
      if (!topVsBottomExplanation.length) topVsBottomExplanation.push('الفرعان متكافئان في المؤشرات الرئيسية خلال الفترة.');
    }
    const periodDays = dateFrom && dateTo ? Math.max(1, Math.round((new Date(dateTo).getTime() - new Date(dateFrom).getTime()) / 86400000) + 1) : null;
    const comparison: BranchComparison = {
      periodFrom: dateFrom ?? null,
      periodTo: dateTo ?? null,
      periodDays,
      branches: sorted,
      averages,
      bestBranchId: sorted[0]?.branchId ?? null,
      worstBranchId: sorted[sorted.length - 1]?.branchId ?? null,
      definitions: KPI_DEFINITIONS,
      bestPractices,
      topVsBottomExplanation,
      generatedAt: new Date().toISOString(),
    };

    this.audit.record({
      actor,
      action: 'إنشاء مقارنة أداء الفروع',
      recordId: `cmp_${new Date().toISOString().slice(0, 10)}`,
      newValues: {
        periodFrom: dateFrom ?? null, periodTo: dateTo ?? null, branchCount: branches.length,
        bestBranchId: comparison.bestBranchId, worstBranchId: comparison.worstBranchId,
      } as unknown as object,
    });
    return comparison;
  }

  /** Drill from a comparison result down to the orders/records that caused it. */
  public getBranchDrilldown(branchId: string, dateFrom?: string, dateTo?: string): BranchDrilldown {
    const actor = this.requirePermission('restaurant.comparison.view');
    const scope = this.branchAccess.sqlScope('o.branch_id', undefined, actor, true);
    const from = dateFrom ? `AND date(o.created_at) >= date('${dateFrom.replace(/'/g, "''")}')` : '';
    const to = dateTo ? `AND date(o.created_at) <= date('${dateTo.replace(/'/g, "''")}')` : '';
    const name = this.db.query<any>(`SELECT COALESCE(name, ?) AS n FROM branches WHERE id=?`, [branchId, branchId])[0]?.n ?? branchId;
    const slowOrders = this.db.query<any>(
      `SELECT o.id AS orderId, o.order_number AS orderNumber, AVG((julianday(i.updated_at)-julianday(i.created_at))*1440) AS mins
         FROM restaurant_orders o JOIN restaurant_order_items i ON i.order_id=o.id AND i.kitchen_status IN ('READY','SERVED')
        WHERE o.branch_id=? AND ${scope.clause} ${from} ${to} GROUP BY o.id HAVING mins > 5 ORDER BY mins DESC LIMIT 15`,
      [branchId, ...scope.params]).map((r: any) => ({ orderId: r.orderId, orderNumber: r.orderNumber, avgPrepMinutes: round2(Number(r.mins)) }));
    const cancelledOrders = this.db.query<any>(
      `SELECT o.id AS orderId, o.order_number AS orderNumber, o.created_at AS createdAt FROM restaurant_orders o
        WHERE o.branch_id=? AND o.status='CANCELLED' AND ${scope.clause} ${from} ${to} ORDER BY o.created_at DESC LIMIT 15`, [branchId, ...scope.params]);
    const topDiscountOrders = this.db.query<any>(
      `SELECT o.id AS orderId, o.order_number AS orderNumber, o.discount_minor/100.0 AS discount FROM restaurant_orders o
        WHERE o.branch_id=? AND COALESCE(o.discount_minor,0)>0 AND ${scope.clause} ${from} ${to} ORDER BY o.discount_minor DESC LIMIT 15`, [branchId, ...scope.params])
      .map((r: any) => ({ ...r, discount: Number(r.discount) }));
    const wasteRecords = this.db.query<any>(
      `SELECT id, date, quantity, total_value/100.0 AS value, reason_name AS reason FROM restaurant_waste_records
        WHERE branch_id=? AND status='APPROVED' ${dateFrom ? `AND date >= date('${dateFrom.replace(/'/g, "''")}')` : ''} ${dateTo ? `AND date <= date('${dateTo.replace(/'/g, "''")}')` : ''}
        ORDER BY total_value DESC LIMIT 15`, [branchId])
      .map((r: any) => ({ id: r.id, date: r.date, quantity: Number(r.quantity), value: round2(Number(r.value)), reason: r.reason }));
    const lowRatings = this.db.query<any>(
      `SELECT id, rating, created_at AS createdAt FROM restaurant_feedback WHERE branch_id=? AND rating IS NOT NULL AND rating <= 2
        ${dateFrom ? `AND date(created_at) >= date('${dateFrom.replace(/'/g, "''")}')` : ''} ${dateTo ? `AND date(created_at) <= date('${dateTo.replace(/'/g, "''")}')` : ''} ORDER BY created_at DESC LIMIT 15`, [branchId]);
    return { branchId, branchName: name, slowOrders, cancelledOrders, topDiscountOrders, wasteRecords, lowRatings };
  }

  /** Compare one branch with itself in the immediately preceding equal-length period. */
  public compareBranchToPreviousPeriod(branchId: string, dateFrom: string, dateTo: string): BranchPeriodDelta {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateFrom) || !/^\d{4}-\d{2}-\d{2}$/.test(dateTo)) throw new Error('فترتان صالحتان مطلوبتان (YYYY-MM-DD).');
    const lenDays = Math.max(1, Math.round((new Date(dateTo).getTime() - new Date(dateFrom).getTime()) / 86400000) + 1);
    const prevTo = new Date(new Date(dateFrom).getTime() - 86400000);
    const prevFrom = new Date(prevTo.getTime() - (lenDays - 1) * 86400000);
    const fmt = (d: Date) => d.toISOString().slice(0, 10);
    const curAll = this.compare(dateFrom, dateTo);
    const prevAll = this.compare(fmt(prevFrom), fmt(prevTo));
    const cur = curAll.branches.find((b) => b.branchId === branchId);
    const prev = prevAll.branches.find((b) => b.branchId === branchId);
    const pick = (b: BranchMetrics | undefined) => b ? { sales: b.sales, grossProfit: b.grossProfit, orders: b.orders, avgTicket: b.avgTicket, wastePct: b.wastePct, avgServiceMinutes: b.avgServiceMinutes } : { sales: 0, grossProfit: 0, orders: 0, avgTicket: 0, wastePct: 0, avgServiceMinutes: 0 };
    const c = pick(cur), p = pick(prev);
    const chg = (k: keyof typeof c) => p[k] !== 0 ? round2(((c[k] - p[k]) / Math.abs(p[k])) * 100) : null;
    const explanations: string[] = [];
    const lbl: [keyof typeof c, string, boolean][] = [['sales', 'المبيعات', true], ['grossProfit', 'الربح الإجمالي', true], ['orders', 'الطلبات', true], ['avgTicket', 'متوسط الفاتورة', true], ['wastePct', 'الهالك %', false], ['avgServiceMinutes', 'زمن التحضير', false]];
    for (const [k, label, higherBetter] of lbl) {
      const v = chg(k);
      if (v === null || v === 0) continue;
      const good = higherBetter ? v > 0 : v < 0;
      explanations.push(`${label}: ${v > 0 ? '+' : ''}${v}% عن الفترة السابقة (${good ? 'تحسّن' : 'تراجع'} — من ${p[k]} إلى ${c[k]})`);
    }
    if (!explanations.length) explanations.push('أداء الفرع مستقر تقريبًا عن الفترة السابقة.');
    return {
      branchId, branchName: cur?.branchName ?? prev?.branchName ?? branchId,
      current: { from: dateFrom, to: dateTo, ...c },
      previous: prev ? { from: fmt(prevFrom), to: fmt(prevTo), ...p } : null,
      changesPct: { sales: chg('sales'), grossProfit: chg('grossProfit'), orders: chg('orders'), avgTicket: chg('avgTicket'), wastePct: chg('wastePct'), avgServiceMinutes: chg('avgServiceMinutes') },
      explanations,
    };
  }
}
