import { financialFieldVisibility } from '../auth/sensitiveFields';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { BranchAccessService } from '../auth/BranchAccessService';
import { ModuleRegistryService } from '../config/ModuleRegistryService';
import { PermissionService } from '../auth/PermissionService';
import { localDateString } from '../../../utils/shared/date';
import { RestaurantAuditIntegrityService } from './RestaurantAuditIntegrityService';
import { round2 } from './restaurantMoney';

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
  causes: string[];
}

export interface BranchComparison {
  periodFrom: string | null;
  periodTo: string | null;
  branches: BranchMetrics[];
  averages: {
    sales: number; grossMarginPct: number; avgServiceMinutes: number; wastePct: number; cancellationRate: number;
  };
  bestBranchId: string | null;
  worstBranchId: string | null;
  generatedAt: string;
}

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
    const comparison: BranchComparison = {
      periodFrom: dateFrom ?? null,
      periodTo: dateTo ?? null,
      branches: sorted,
      averages,
      bestBranchId: sorted[0]?.branchId ?? null,
      worstBranchId: sorted[sorted.length - 1]?.branchId ?? null,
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
}
