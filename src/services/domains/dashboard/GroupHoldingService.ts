import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { BranchAccessService } from '../auth/BranchAccessService';
import { PermissionService } from '../auth/PermissionService';

export type GroupPeriodRange = 'today' | 'month' | 'quarter' | 'year';

export interface GroupCompanySummary {
  id: string;
  code: string;
  name: string;
  currency: string;
  isActive: boolean;
  branchCount: number;
  warehouseCount: number;
  factoryCount: number;
  activeProjects: number;
  openOrders: number;
  revenue: number;
  expenses: number;
  grossProfit: number;
  netProfit: number;
  inventoryValue: number;
  /** القيم محوّلة إلى عملة الأساس المسجلة في جدول currencies. */
  revenueBase: number;
  expensesBase: number;
  netProfitBase: number;
  inventoryValueBase: number;
}

export interface GroupAlertItem {
  id: string;
  type: 'low_stock' | 'delayed_project' | 'maintenance' | 'approval';
  title: string;
  subtitle: string;
  severity: 'warning' | 'danger' | 'info';
  link: string;
}

export interface GroupHoldingOverview {
  periodLabel: string;
  from: string;
  to: string;
  totals: {
    companies: number;
    branches: number;
    warehouses: number;
    factories: number;
    activeProjects: number;
    openManufacturingOrders: number;
    pendingApprovals: number;
    productionCompletionPct: number;
    projectCompletionPct: number;
    revenue: number;
    expenses: number;
    grossProfit: number;
    netProfit: number;
    inventoryValue: number;
    /** إجماليات موحدة بعملة الأساس (معاملات بين الشركات معلومة منفصلة). */
    baseCurrency: string;
    revenueBase: number;
    expensesBase: number;
    netProfitBase: number;
    inventoryValueBase: number;
    /** قيمة المعاملات المنفذة بين شركات المجموعة خلال الفترة (بعملة الأساس). */
    intercompanyVolumeBase: number;
  };
  companies: GroupCompanySummary[];
  alerts: GroupAlertItem[];
}

function resolveDateRange(range: GroupPeriodRange): { from: string; to: string; label: string } {
  const now = new Date();
  const to = now.toISOString().slice(0, 10);
  const start = new Date(now);
  if (range === 'today') {
    return { from: to, to, label: 'اليوم' };
  }
  if (range === 'month') {
    start.setDate(1);
    return { from: start.toISOString().slice(0, 10), to, label: 'الشهر الحالي' };
  }
  if (range === 'quarter') {
    const qMonth = Math.floor(now.getMonth() / 3) * 3;
    start.setMonth(qMonth, 1);
    return { from: start.toISOString().slice(0, 10), to, label: 'الربع الحالي' };
  }
  start.setMonth(0, 1);
  return { from: start.toISOString().slice(0, 10), to, label: 'السنة الحالية' };
}

export class GroupHoldingService {
  private db = DatabaseManager.getInstance();
  private access = new BranchAccessService();

  public getOverview(range: GroupPeriodRange, selectedCompanyId?: string): GroupHoldingOverview {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'dashboard.view');

    const { from, to, label } = resolveDateRange(range);
    const allowedCompanies = this.access.getAccessibleCompanyIds(actor);
    const baseCurrency = this.resolveBaseCurrency();
    const rates = this.resolveCurrencyRates(to);

    let companyWhere = 'c.is_active = 1';
    const companyParams: string[] = [];
    if (allowedCompanies !== null) {
      if (allowedCompanies.length === 0) {
        companyWhere += ' AND 1 = 0';
      } else {
        companyWhere += ` AND c.id IN (${allowedCompanies.map(() => '?').join(', ')})`;
        companyParams.push(...allowedCompanies);
      }
    }

    const companyRows = this.db.query<any>(
      `SELECT c.id, c.code, c.name, COALESCE(c.currency, 'EGP') AS currency, c.is_active AS isActive,
              (SELECT COUNT(*) FROM branches b WHERE b.company_id = c.id AND b.is_active = 1) AS branchCount,
              (SELECT COUNT(*) FROM warehouses w WHERE w.company_id = c.id AND w.is_active = 1) AS warehouseCount
       FROM companies c
       WHERE ${companyWhere}
       ORDER BY c.name ASC`,
      companyParams
    );

    const targetCompanies = selectedCompanyId
      ? companyRows.filter((c) => c.id === selectedCompanyId)
      : companyRows;

    // Branch ids per company — branch-scoped tables (projects, expenses,
    // production_orders, ...) resolve their company through branches.
    const companyIds = targetCompanies.map((c) => c.id);
    const branchIdsByCompany = new Map<string, string[]>();
    if (companyIds.length > 0) {
      const branchRows = this.db.query<{ id: string; companyId: string }>(
        `SELECT id, company_id AS companyId FROM branches
         WHERE company_id IN (${companyIds.map(() => '?').join(', ')}) AND is_active = 1`,
        companyIds
      );
      for (const row of branchRows) {
        const list = branchIdsByCompany.get(row.companyId) ?? [];
        list.push(row.id);
        branchIdsByCompany.set(row.companyId, list);
      }
    }
    const allBranchIds = [...branchIdsByCompany.values()].flat();

    const inClause = (ids: string[]) => ids.map(() => '?').join(', ');

    const companies: GroupCompanySummary[] = targetCompanies.map((c) => {
      const branchIds = branchIdsByCompany.get(c.id) ?? [];
      const branchScope = branchIds.length > 0 ? `IN (${inClause(branchIds)})` : 'IN (NULL)';
      const bParams = branchIds;

      const revRow = this.safeQueryOne<{ total: number; gp: number }>(
        `SELECT COALESCE(SUM(total_amount), 0) / 100.0 AS total,
                COALESCE(SUM(gross_profit), 0) / 100.0 AS gp
         FROM sales_invoices
         WHERE company_id = ? AND invoice_status != 'VOID' AND date(date) BETWEEN ? AND ?`,
        [c.id, from, to]
      );
      const expRow = this.safeQueryOne<{ total: number }>(
        `SELECT COALESCE(SUM(e.amount), 0) / 100.0 AS total
         FROM expenses e
         WHERE e.branch_id ${branchScope} AND date(e.date) BETWEEN ? AND ?`,
        [...bParams, from, to]
      );
      const projRow = this.safeQueryOne<{ cnt: number }>(
        `SELECT COUNT(*) AS cnt FROM projects p
         WHERE p.branch_id ${branchScope} AND p.status = 'ACTIVE'`,
        bParams
      );
      const mfgRow = this.safeQueryOne<{ cnt: number }>(
        `SELECT COUNT(*) AS cnt FROM production_orders po
         WHERE po.company_id = ?
           AND po.status IN ('PLANNED', 'RELEASED', 'IN_PROGRESS')`,
        [c.id]
      );
      const factoryRow = this.safeQueryOne<{ cnt: number }>(
        `SELECT COUNT(*) AS cnt FROM sites
         WHERE company_id = ? AND site_type = 'PLANT' AND is_active = 1`,
        [c.id]
      );
      const stockRow = this.safeQueryOne<{ total: number }>(
        `SELECT COALESCE(SUM(ws.quantity_m2 * p.cost_price), 0) / 100.0 AS total
         FROM warehouse_stock ws
         JOIN warehouses w ON w.id = ws.warehouse_id
         JOIN products p ON p.id = ws.product_id
         WHERE w.company_id = ? AND ws.quantity_m2 > 0`,
        [c.id]
      );

      const revenue = Number(revRow?.total ?? 0);
      const expenses = Number(expRow?.total ?? 0);
      const inventoryValue = Number(stockRow?.total ?? 0);
      const rate = rates.get(c.currency ?? '') ?? 1;
      return {
        id: c.id,
        code: c.code,
        name: c.name,
        currency: c.currency,
        isActive: Boolean(c.isActive),
        branchCount: Number(c.branchCount ?? 0),
        warehouseCount: Number(c.warehouseCount ?? 0),
        factoryCount: Number(factoryRow?.cnt ?? 0),
        activeProjects: Number(projRow?.cnt ?? 0),
        openOrders: Number(mfgRow?.cnt ?? 0),
        revenue,
        expenses,
        grossProfit: Number(revRow?.gp ?? 0),
        netProfit: revenue - expenses,
        inventoryValue,
        revenueBase: revenue * rate,
        expensesBase: expenses * rate,
        netProfitBase: (revenue - expenses) * rate,
        inventoryValueBase: inventoryValue * rate,
      };
    });

    const totals = companies.reduce(
      (acc, c) => {
        acc.branches += c.branchCount;
        acc.warehouses += c.warehouseCount;
        acc.factories += c.factoryCount;
        acc.activeProjects += c.activeProjects;
        acc.openManufacturingOrders += c.openOrders;
        acc.revenue += c.revenue;
        acc.expenses += c.expenses;
        acc.grossProfit += c.grossProfit;
        acc.netProfit += c.netProfit;
        acc.inventoryValue += c.inventoryValue;
        acc.revenueBase += c.revenueBase;
        acc.expensesBase += c.expensesBase;
        acc.netProfitBase += c.netProfitBase;
        acc.inventoryValueBase += c.inventoryValueBase;
        return acc;
      },
      {
        companies: companies.length,
        branches: 0,
        warehouses: 0,
        factories: 0,
        activeProjects: 0,
        openManufacturingOrders: 0,
        pendingApprovals: 0,
        productionCompletionPct: 0,
        projectCompletionPct: 0,
        revenue: 0,
        expenses: 0,
        grossProfit: 0,
        netProfit: 0,
        inventoryValue: 0,
        baseCurrency,
        revenueBase: 0,
        expensesBase: 0,
        netProfitBase: 0,
        inventoryValueBase: 0,
        intercompanyVolumeBase: 0,
      }
    );

    // قيمة المعاملات بين الشركات خلال الفترة — تُحوَّل لعملة الأساس ولا
    // تُخصم من الإيرادات لأن التوريد الداخلي لا يمر عبر فواتير المبيعات.
    if (companyIds.length > 0) {
      const icRows = this.safeQueryAll<{ totalValue: number; currency: string | null }>(
        `SELECT total_value / 100.0 AS totalValue, currency
         FROM intercompany_requests
         WHERE status = 'COMPLETED'
           AND from_company_id IN (${companyIds.map(() => '?').join(', ')})
           AND date(COALESCE(settled_at, updated_at)) BETWEEN ? AND ?`,
        [...companyIds, from, to]
      );
      totals.intercompanyVolumeBase = icRows.reduce((sum, row) => {
        const rate = rates.get(row.currency ?? '') ?? 1;
        return sum + Number(row.totalValue ?? 0) * rate;
      }, 0);
    }

    // Production completion — scoped to the selected companies.
    if (companyIds.length > 0) {
      const mfgStats = this.safeQueryOne<{ total: number; completed: number }>(
        `SELECT COUNT(*) AS total,
                SUM(CASE WHEN status = 'COMPLETED' THEN 1 ELSE 0 END) AS completed
         FROM production_orders
         WHERE company_id IN (${companyIds.map(() => '?').join(', ')}) AND status != 'CANCELLED'`,
        companyIds
      );
      if (mfgStats && mfgStats.total > 0) {
        totals.productionCompletionPct = Math.round(
          (Number(mfgStats.completed ?? 0) / Number(mfgStats.total)) * 100
        );
      }
    }

    // Project completion mirrors ProjectService.computeProgress:
    // delivered units ratio when the project has units, else status fallback.
    if (allBranchIds.length > 0) {
      const projStats = this.safeQueryOne<{ avgProgress: number }>(
        `SELECT AVG(
           CASE
             WHEN p.status = 'COMPLETED' THEN 100
             WHEN p.status = 'CANCELLED' THEN 0
             WHEN (SELECT COUNT(*) FROM project_units u WHERE u.project_id = p.id) > 0 THEN
               ROUND(100.0 *
                 (SELECT COUNT(*) FROM project_units ud
                  WHERE ud.project_id = p.id AND ud.status = 'DELIVERED') /
                 (SELECT COUNT(*) FROM project_units ut WHERE ut.project_id = p.id))
             WHEN p.status = 'ACTIVE' THEN 25
             WHEN p.status = 'ON_HOLD' THEN 15
             ELSE 0
           END
         ) AS avgProgress
         FROM projects p
         WHERE p.branch_id IN (${inClause(allBranchIds)}) AND p.status IN ('ACTIVE', 'ON_HOLD')`,
        allBranchIds
      );
      totals.projectCompletionPct = Math.round(Number(projStats?.avgProgress ?? 0));
    }

    // Pending approvals within the selected companies' branches.
    if (allBranchIds.length > 0) {
      const pending = this.safeQueryOne<{ cnt: number }>(
        `SELECT COUNT(*) AS cnt FROM approval_requests
         WHERE status = 'PENDING' AND branch_id IN (${inClause(allBranchIds)})`,
        allBranchIds
      );
      totals.pendingApprovals = Number(pending?.cnt ?? 0);
    }

    const alerts: GroupAlertItem[] = [];

    const lowStock = this.safeQueryOne<{ cnt: number }>(
      `SELECT COUNT(DISTINCT p.id) AS cnt
       FROM products p
       JOIN warehouse_stock ws ON ws.product_id = p.id
       JOIN warehouses w ON w.id = ws.warehouse_id
       WHERE p.is_active = 1 AND p.min_stock_level > 0
         AND ws.quantity_m2 - COALESCE(ws.reserved_m2, 0) <= p.min_stock_level
         ${allBranchIds.length > 0 ? `AND w.company_id IN (${companyIds.map(() => '?').join(', ')})` : ''}`,
      allBranchIds.length > 0 ? companyIds : []
    );
    if ((lowStock?.cnt ?? 0) > 0) {
      alerts.push({
        id: 'low-stock',
        type: 'low_stock',
        title: `${lowStock?.cnt} أصناف وصلت إلى حد إعادة الطلب`,
        subtitle: 'يوصى بمراجعة خطة إعادة الطلب والمشتريات',
        severity: 'warning',
        link: '/inventory/reorder-planning',
      });
    }

    const delayedProjects = this.safeQueryOne<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM projects p
       WHERE p.status = 'ACTIVE' AND p.expected_end_date IS NOT NULL
         AND date(p.expected_end_date) < date('now')
         ${allBranchIds.length > 0 ? `AND p.branch_id IN (${inClause(allBranchIds)})` : ''}`,
      allBranchIds
    );
    if ((delayedProjects?.cnt ?? 0) > 0) {
      alerts.push({
        id: 'delayed-projects',
        type: 'delayed_project',
        title: `${delayedProjects?.cnt} مشروعات متأخرة عن الموعد المخطط`,
        subtitle: 'تتطلب مراجعة الجدول الزمني ومراحل التنفيذ',
        severity: 'danger',
        link: '/projects',
      });
    }

    const openMaint = this.safeQueryOne<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM manufacturing_maintenance
       WHERE status IN ('SCHEDULED', 'IN_PROGRESS')
         ${allBranchIds.length > 0 ? `AND branch_id IN (${inClause(allBranchIds)})` : ''}`,
      allBranchIds
    );
    if ((openMaint?.cnt ?? 0) > 0) {
      alerts.push({
        id: 'open-maintenance',
        type: 'maintenance',
        title: `${openMaint?.cnt} طلبات صيانة مجدولة أو قيد التنفيذ`,
        subtitle: 'مراجعة حالة الماكينات وأوامر الصيانة',
        severity: 'info',
        link: '/manufacturing?tab=maintenance',
      });
    }

    if (totals.pendingApprovals > 0) {
      alerts.push({
        id: 'pending-approvals',
        type: 'approval',
        title: `${totals.pendingApprovals} طلبات بانتظار الاعتماد`,
        subtitle: 'موافقات مطلوبة اتخاذ إجراء بشأنها',
        severity: 'warning',
        link: '/approvals',
      });
    }

    return {
      periodLabel: label,
      from,
      to,
      totals,
      companies,
      alerts,
    };
  }

  /** عملة الأساس: العملة المعلّمة is_base في جدول currencies، وإلا EGP. */
  private resolveBaseCurrency(): string {
    const row = this.safeQueryOne<{ code: string }>(
      `SELECT code FROM currencies WHERE is_base = 1 AND is_active = 1 LIMIT 1`
    );
    return row?.code ?? 'EGP';
  }

  /**
   * أسعار الصرف حتى تاريخ `asOf`: أحدث سعر مسجل في currency_exchange_rates
   * لذلك التاريخ، وإلا السعر الافتراضي في currencies، وإلا 1 (عملة بلا سعر
   * تُعامل كعملة الأساس — السلوك المحافظ للمجموعات أحادية العملة).
   */
  private resolveCurrencyRates(asOf: string): Map<string, number> {
    const rates = new Map<string, number>();
    const defaults = this.safeQueryAll<{ code: string; exchangeRate: number }>(
      'SELECT code, exchange_rate AS exchangeRate FROM currencies WHERE is_active = 1'
    );
    for (const row of defaults) rates.set(row.code, Number(row.exchangeRate) || 1);
    const latest = this.safeQueryAll<{ currencyCode: string; rate: number }>(
      `SELECT currency_code AS currencyCode, rate
       FROM currency_exchange_rates
       WHERE date(rate_date) <= date(?)
       ORDER BY rate_date DESC`,
      [asOf]
    );
    // الصفوف مرتبة تنازليًا حسب التاريخ — أول ظهور لكل عملة هو الأحدث.
    const seen = new Set<string>();
    for (const row of latest) {
      if (seen.has(row.currencyCode)) continue;
      seen.add(row.currencyCode);
      const value = Number(row.rate);
      if (Number.isFinite(value) && value > 0) rates.set(row.currencyCode, value);
    }
    return rates;
  }

  private safeQueryOne<T>(sql: string, params: any[] = []): T | null {
    try {
      const rows = this.db.query<T>(sql, params);
      return rows[0] ?? null;
    } catch {
      return null;
    }
  }

  private safeQueryAll<T>(sql: string, params: any[] = []): T[] {
    try {
      return this.db.query<T>(sql, params);
    } catch {
      return [];
    }
  }
}
