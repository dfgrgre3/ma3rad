import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { PermissionService } from '../auth/PermissionService';
import { BranchAccessService } from '../auth/BranchAccessService';
import { ModuleRegistryService } from '../config/ModuleRegistryService';
import { round2 } from '../finance/financials';

export interface LedgerPnlLine { code: string; name: string; type: string; amount: number }

export interface RestaurantLedgerPnl {
  range: { from: string | null; to: string | null };
  revenue: number;
  cogs: number;
  grossProfit: number;
  labor: number;
  rent: number;
  utilities: number;
  platformAndPaymentFees: number;
  marketingDeliveryMaintenance: number;
  cashVariance: number;
  otherOperating: number;
  totalOperating: number;
  netProfit: number;
  /** Net margin on revenue, null when there is no revenue. */
  netMarginPct: number | null;
  lines: LedgerPnlLine[];
}

export interface BranchAllocatedPnl {
  branchId: string | null;
  branchName: string;
  revenue: number;
  /** Share of total sales (0-100) used to allocate the shared pool. */
  salesSharePct: number;
  cogs: number;
  /** Operating costs posted directly to this branch, excluding labor and rent. */
  directOperating: number;
  allocatedLabor: number;
  allocatedRent: number;
  netProfit: number;
}

export interface BranchAllocationReport {
  range: { from: string | null; to: string | null };
  /** Company-wide labor (5202) and rent (5203) distributed by each branch's share of sales. */
  laborPool: number;
  rentPool: number;
  totalRevenue: number;
  branches: BranchAllocatedPnl[];
}

export type IntegrityStatus = 'OK' | 'WARN' | 'FAIL';
export interface FinanceIntegrityCheck { key: string; label: string; status: IntegrityStatus; count: number; detail: string }

export interface CostAllocationRule { cost: string; accounts: string; basis: string }

/** Documented basis for how each cost reaches the restaurant P&L (shown next to the net profit). */
export const COST_ALLOCATION_RULES: CostAllocationRule[] = [
  { cost: 'تكلفة المواد (COGS)', accounts: '5101 / 5102', basis: 'تُرحَّل مع كل فاتورة بيع من تكلفة المخزون الفعلية (متوسط التكلفة) وتُخفَّض بإرجاع المكونات والمرتجعات.' },
  { cost: 'العمالة', accounts: '5202', basis: 'من قيود الرواتب والاستحقاق (PAYROLL_*) + مصروفات «أجور». تُجمَّع على مستوى الشركة وتُوزَّع على الفروع بنسبة مبيعات كل فرع.' },
  { cost: 'الإيجار', accounts: '5203', basis: 'مصروف «إيجار» يُجمَّع على مستوى الشركة ويُوزَّع على الفروع بنسبة مبيعات كل فرع (جدول «ربحية الفروع بعد التوزيع»).' },
  { cost: 'الكهرباء والمياه والغاز', accounts: '5209 – 5211', basis: 'مصروفات مباشرة بتصنيفاتها على الفرع/مركز التكلفة. لا يوجد توزيع آلي بين أقسام الفرع.' },
  { cost: 'عمولات ورسوم بنكية', accounts: '5216 / 5207 / 5206', basis: 'رسوم البنوك والبطاقات المسجلة على حسابات العمولات تُجمَّع على مستوى الشركة.' },
  { cost: 'فروق الصندوق', accounts: '5292', basis: 'عجز/زيادة الوردية يُرحَّل عند الإغلاق بعد اعتماد التسوية.' },
];

const COGS_PREFIX = '51';
const RESTAURANT_FINANCE_ACCOUNT_DEFAULTS = {
  cogsPrefix: '51',
  labor: '5202',
  rent: '5203',
  utilities: ['5209', '5210', '5211'],
  fees: ['5206', '5207', '5216'],
  marketingDeliveryMaintenance: ['5212', '5213', '5214', '5215', '5204'],
  cashVariance: '5292',
};

interface RestaurantFinanceAccountMapping {
  cogsPrefix: string;
  labor: string;
  rent: string;
  utilities: string[];
  fees: string[];
  marketingDeliveryMaintenance: string[];
  cashVariance: string;
}

export class RestaurantFinanceService {
  private db = DatabaseManager.getInstance();
  private branchAccess = new BranchAccessService();

  private accountMapping(): RestaurantFinanceAccountMapping {
    const row = this.db.query<{ value: string }>(
      `SELECT value FROM system_settings WHERE key = 'restaurant.finance_account_mapping'`, []
    )[0];
    if (!row?.value) return RESTAURANT_FINANCE_ACCOUNT_DEFAULTS;
    try {
      const configured = JSON.parse(row.value) as Partial<RestaurantFinanceAccountMapping>;
      return {
        cogsPrefix: configured.cogsPrefix?.trim() || RESTAURANT_FINANCE_ACCOUNT_DEFAULTS.cogsPrefix,
        labor: configured.labor?.trim() || RESTAURANT_FINANCE_ACCOUNT_DEFAULTS.labor,
        rent: configured.rent?.trim() || RESTAURANT_FINANCE_ACCOUNT_DEFAULTS.rent,
        utilities: configured.utilities?.length ? configured.utilities : RESTAURANT_FINANCE_ACCOUNT_DEFAULTS.utilities,
        fees: configured.fees?.length ? configured.fees : RESTAURANT_FINANCE_ACCOUNT_DEFAULTS.fees,
        marketingDeliveryMaintenance: configured.marketingDeliveryMaintenance?.length
          ? configured.marketingDeliveryMaintenance
          : RESTAURANT_FINANCE_ACCOUNT_DEFAULTS.marketingDeliveryMaintenance,
        cashVariance: configured.cashVariance?.trim() || RESTAURANT_FINANCE_ACCOUNT_DEFAULTS.cashVariance,
      };
    } catch {
      return RESTAURANT_FINANCE_ACCOUNT_DEFAULTS;
    }
  }

  public getCostAllocationRules(): CostAllocationRule[] {
    const mapping = this.accountMapping();
    return [
      { cost: 'تكلفة المواد (COGS)', accounts: `${mapping.cogsPrefix}…`, basis: 'تُرحَّل مع كل فاتورة بيع من تكلفة المخزون الفعلية وتُخفَّض بإرجاع المكونات والمرتجعات.' },
      { cost: 'العمالة', accounts: mapping.labor, basis: 'من قيود الرواتب والاستحقاق والمصروفات المبوبة كأجور، وتُوزَّع على الفروع بنسبة مبيعات كل فرع.' },
      { cost: 'الإيجار', accounts: mapping.rent, basis: 'مصروف الإيجار يُوزَّع على الفروع بنسبة مبيعات كل فرع.' },
      { cost: 'الكهرباء والمياه والغاز', accounts: mapping.utilities.join(' / '), basis: 'مصروفات مباشرة بتصنيفاتها على الفرع أو مركز التكلفة.' },
      { cost: 'عمولات ورسوم بنكية', accounts: mapping.fees.join(' / '), basis: 'رسوم البنوك والبطاقات والمساحات المسجلة على حسابات العمولات.' },
      { cost: 'تسويق وتوصيل وصيانة', accounts: mapping.marketingDeliveryMaintenance.join(' / '), basis: 'مصروفات تشغيلية مباشرة حسب ربطها داخل دليل الحسابات.' },
      { cost: 'فروق الصندوق', accounts: mapping.cashVariance, basis: 'عجز/زيادة الوردية المرحّل عند اعتماد تسوية الإغلاق.' },
    ];
  }

  private requireFinance() {
    ModuleRegistryService.assertModuleEnabled('restaurant');
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'restaurant.reports.view');
    if (!PermissionService.can(actor, 'finance.view') && !PermissionService.can(actor, 'cashier.view')) {
      throw new Error('عرض الأرباح المحاسبية يتطلب صلاحية الاطلاع على الحسابات.');
    }
    return actor;
  }

  private entryFilter(actor: ReturnType<typeof AuthService.requireAuth>, from?: string, to?: string) {
    const scope = this.branchAccess.sqlScope('je.branch_id', undefined, actor);
    const clauses = [scope.clause, 'je.is_posted = 1'];
    const params: unknown[] = [...scope.params];
    if (from) { clauses.push('je.date >= ?'); params.push(from); }
    if (to) { clauses.push('je.date <= ?'); params.push(to); }
    return { where: clauses.join(' AND '), params };
  }

  /** Profit & loss computed from posted journal entries (not from operational tables). */
  public getLedgerPnl(from?: string, to?: string): RestaurantLedgerPnl {
    const actor = this.requireFinance();
    const f = this.entryFilter(actor, from, to);
    const mapping = this.accountMapping();
    const rows = this.db.query<{ code: string; name: string; type: string; debit: number; credit: number }>(
      `SELECT a.code, a.name, a.type, COALESCE(SUM(l.debit),0) AS debit, COALESCE(SUM(l.credit),0) AS credit
       FROM journal_entry_lines l
       JOIN journal_entries je ON je.id = l.entry_id
       JOIN chart_of_accounts a ON a.id = l.account_id
       WHERE ${f.where} AND a.type IN ('REVENUE','EXPENSE')
         AND COALESCE(je.reference_type,'') NOT IN ('YEAR_END_CLOSE')
       GROUP BY a.code, a.name, a.type
       ORDER BY a.code`,
      f.params
    );
    const lines: LedgerPnlLine[] = rows.map((r) => ({
      code: r.code, name: r.name, type: r.type,
      amount: round2((r.type === 'REVENUE' ? r.credit - r.debit : r.debit - r.credit) / 100),
    })).filter((l) => l.amount !== 0);

    const sum = (pred: (l: LedgerPnlLine) => boolean) => round2(lines.filter(pred).reduce((s, l) => s + l.amount, 0));
    const revenue = sum((l) => l.type === 'REVENUE');
    const cogs = sum((l) => l.type === 'EXPENSE' && l.code.startsWith(mapping.cogsPrefix));
    const labor = sum((l) => l.code === mapping.labor);
    const rent = sum((l) => l.code === mapping.rent);
    const utilities = sum((l) => mapping.utilities.includes(l.code));
    const fees = sum((l) => mapping.fees.includes(l.code));
    const mdm = sum((l) => mapping.marketingDeliveryMaintenance.includes(l.code));
    const cashVariance = sum((l) => l.code === mapping.cashVariance);
    const operatingAll = sum((l) => l.type === 'EXPENSE' && !l.code.startsWith(mapping.cogsPrefix));
    const otherOperating = round2(operatingAll - labor - rent - utilities - fees - mdm - cashVariance);
    const grossProfit = round2(revenue - cogs);
    const netProfit = round2(grossProfit - operatingAll);
    return {
      range: { from: from ?? null, to: to ?? null },
      revenue, cogs, grossProfit, labor, rent, utilities, platformAndPaymentFees: fees,
      marketingDeliveryMaintenance: mdm, cashVariance, otherOperating, totalOperating: operatingAll, netProfit,
      netMarginPct: revenue > 0 ? round2((netProfit / revenue) * 100) : null,
      lines,
    };
  }

  /**
   * Labor (5202) and rent (5203) are pooled across all branches and distributed by each branch's
   * share of revenue. Everything else stays with the branch that incurred it. The pools and shares
   * are company-wide so a branch-scoped user sees the same allocation as the owner.
   */
  public getBranchAllocatedPnl(from?: string, to?: string): BranchAllocationReport {
    const actor = this.requireFinance();
    const mapping = this.accountMapping();
    const clauses = ['je.is_posted = 1', `COALESCE(je.reference_type,'') != 'YEAR_END_CLOSE'`];
    const params: unknown[] = [];
    if (from) { clauses.push('je.date >= ?'); params.push(from); }
    if (to) { clauses.push('je.date <= ?'); params.push(to); }
    const rows = this.db.query<{ branchId: string | null; code: string; type: string; debit: number; credit: number }>(
      `SELECT je.branch_id AS branchId, a.code, a.type, COALESCE(SUM(l.debit),0) AS debit, COALESCE(SUM(l.credit),0) AS credit
       FROM journal_entry_lines l JOIN journal_entries je ON je.id = l.entry_id JOIN chart_of_accounts a ON a.id = l.account_id
       WHERE ${clauses.join(' AND ')} AND a.type IN ('REVENUE','EXPENSE')
       GROUP BY je.branch_id, a.code, a.type`, params);

    const perBranch = new Map<string | null, { revenue: number; cogs: number; direct: number }>();
    let laborPool = 0; let rentPool = 0; let totalRevenue = 0;
    for (const r of rows) {
      const b = perBranch.get(r.branchId) ?? { revenue: 0, cogs: 0, direct: 0 };
      if (r.type === 'REVENUE') { const v = (r.credit - r.debit) / 100; b.revenue += v; totalRevenue += v; }
      else {
        const v = (r.debit - r.credit) / 100;
        if (r.code === mapping.labor) laborPool += v;
        else if (r.code === mapping.rent) rentPool += v;
        else if (r.code.startsWith(mapping.cogsPrefix)) b.cogs += v;
        else b.direct += v;
      }
      perBranch.set(r.branchId, b);
    }
    const names = new Map(this.db.query<{ id: string; name: string }>('SELECT id, name FROM branches').map((b) => [b.id, b.name]));
    const visible = this.branchAccess.getAccessibleBranchIds(actor);
    const branches: BranchAllocatedPnl[] = [];
    for (const [branchId, b] of perBranch) {
      if (visible && (branchId === null || !visible.includes(branchId))) continue;
      const share = totalRevenue > 0 ? b.revenue / totalRevenue : 0;
      const allocatedLabor = round2(laborPool * share);
      const allocatedRent = round2(rentPool * share);
      branches.push({
        branchId, branchName: branchId ? (names.get(branchId) ?? branchId) : 'غير منسوب لفرع',
        revenue: round2(b.revenue), salesSharePct: round2(share * 100), cogs: round2(b.cogs),
        directOperating: round2(b.direct), allocatedLabor, allocatedRent,
        netProfit: round2(b.revenue - b.cogs - b.direct - allocatedLabor - allocatedRent),
      });
    }
    branches.sort((x, y) => y.revenue - x.revenue);
    return { range: { from: from ?? null, to: to ?? null }, laborPool: round2(laborPool), rentPool: round2(rentPool), totalRevenue: round2(totalRevenue), branches };
  }

  private count(sql: string, params: unknown[] = []): number {
    try { return Number(this.db.query<{ c: number }>(sql, params)[0]?.c ?? 0); } catch { return -1; }
  }

  /** Cross-module integrity checks proving the profit figure rests on complete ledger data. */
  public getIntegrityChecks(from?: string, to?: string): FinanceIntegrityCheck[] {
    const actor = this.requireFinance();
    const mapping = this.accountMapping();
    const out: FinanceIntegrityCheck[] = [];
    const add = (key: string, label: string, count: number, failIf: 'any' | 'warn', detailOk: string, detailBad: string) => {
      if (count < 0) { out.push({ key, label, status: 'WARN', count: 0, detail: 'تعذر الفحص (جدول غير متاح).' }); return; }
      out.push({ key, label, count, status: count === 0 ? 'OK' : failIf === 'any' ? 'FAIL' : 'WARN', detail: count === 0 ? detailOk : detailBad });
    };
    const dateJe = (a = 'je') => `${from ? ` AND ${a}.date >= '${from.replace(/[^0-9-]/g, '')}'` : ''}${to ? ` AND ${a}.date <= '${to.replace(/[^0-9-]/g, '')}'` : ''}`;
    const dateTxt = (col: string) => `${from ? ` AND ${col} >= '${from.replace(/[^0-9-]/g, '')}'` : ''}${to ? ` AND ${col} <= '${to.replace(/[^0-9-]/g, '')}'` : ''}`;
    const jeScope = this.branchAccess.sqlScope('je.branch_id', undefined, actor);
    const siScope = this.branchAccess.sqlScope('si.branch_id', undefined, actor);
    const exScope = this.branchAccess.sqlScope('e.branch_id', undefined, actor);
    const csScope = this.branchAccess.sqlScope('cs.branch_id', undefined, actor);

    add('unbalanced', 'قيود غير متوازنة', this.count(
      `SELECT COUNT(*) AS c FROM journal_entries je WHERE ${jeScope.clause} AND je.total_debit != je.total_credit${dateJe()}`, jeScope.params),
      'any', 'كل القيود متوازنة.', 'توجد قيود مدينة ≠ دائنة — راجع دفتر اليومية.');

    add('sales_unposted', 'فواتير مطعم بلا قيد بيع', this.count(
      `SELECT COUNT(*) AS c FROM sales_invoices si WHERE si.restaurant_order_id IS NOT NULL AND si.invoice_status != 'VOID' AND ${siScope.clause}
         AND NOT EXISTS (SELECT 1 FROM journal_entries je WHERE je.reference_type = 'SALES_INVOICE' AND je.reference_id = si.id)${dateTxt('si.date')}`, siScope.params),
      'any', 'كل فواتير المطعم مرحّلة.', 'فواتير لم تُرحَّل لدفتر الأستاذ؛ الإيراد والتكلفة ناقصان.');

    add('expense_unposted', 'مصروفات بلا قيد', this.count(
      `SELECT COUNT(*) AS c FROM expenses e WHERE ${exScope.clause}
         AND NOT EXISTS (SELECT 1 FROM journal_entries je WHERE je.reference_type IN ('EXPENSE','EXPENSE_EDIT') AND (je.reference_id = e.id OR je.reference_id LIKE e.id || ':%'))${dateTxt('e.date')}`, exScope.params),
      'any', 'كل المصروفات مرحّلة.', 'مصروفات مسجلة لم تصل لدفتر الأستاذ.');

    add('expense_dims', 'مصروفات بلا فرع أو مركز تكلفة أو حساب', this.count(
      `SELECT COUNT(*) AS c FROM expenses e WHERE ${exScope.clause} AND (e.branch_id IS NULL OR e.cost_center_id IS NULL OR e.account_code IS NULL)${dateTxt('e.date')}`, exScope.params),
      'warn', 'كل المصروفات مربوطة بفرع ومركز تكلفة وحساب.', 'مصروفات قديمة أو ناقصة الأبعاد — لن تظهر بدقة في تحليل الفروع.');

    add('expense_receipts', 'مصروفات تصنيفها يشترط إثباتًا بلا مرفق', this.count(
      `SELECT COUNT(*) AS c FROM expenses e JOIN expense_categories c ON c.name = e.category
       WHERE ${exScope.clause} AND c.requires_receipt = 1 AND (e.attachment IS NULL OR e.attachment = '')${dateTxt('e.date')}`, exScope.params),
      'warn', 'كل المصروفات المشروطة لها مستند.', 'مصروفات تفتقد مستند الإثبات.');

    add('variance_unposted', 'ورديات مغلقة بفرق غير مرحّل', this.count(
      `SELECT COUNT(*) AS c FROM cash_shifts cs WHERE ${csScope.clause} AND cs.status = 'CLOSED' AND cs.cash_difference IS NOT NULL AND cs.cash_difference != 0
         AND NOT EXISTS (SELECT 1 FROM journal_entries je WHERE je.reference_type = 'CASH_VARIANCE' AND je.reference_id = cs.id)${dateTxt('date(cs.closed_at)')}`, csScope.params),
      'warn', 'كل فروق الصناديق مرحّلة.', 'ورديات أُغلقت بفرق قبل تفعيل الترحيل المحاسبي — يختلف رصيد الخزينة المحاسبي عن الفعلي.');

    add('self_approved', 'تسويات فروق اعتُمدت ذاتيًا بصلاحية مستقلة', this.count(
      `SELECT COUNT(*) AS c FROM cash_shifts cs WHERE ${csScope.clause} AND cs.approval_id LIKE 'direct:%'${dateTxt('date(cs.closed_at)')}`, csScope.params),
      'warn', 'لا توجد تسويات ذاتية.', 'تسويات اعتمدها صاحب صلاحية «اعتماد فرق الصندوق» — راجعها دوريًا.');

    const payroll = this.count(
      `SELECT COUNT(*) AS c FROM journal_entries je WHERE ${jeScope.clause} AND (je.reference_type LIKE 'PAYROLL%')${dateJe()}`, jeScope.params);
    const laborExp = this.count(
      `SELECT COUNT(*) AS c FROM expenses e WHERE ${exScope.clause} AND e.category = 'أجور'${dateTxt('e.date')}`, exScope.params);
    out.push({
      key: 'labor_loaded', label: 'تحميل تكلفة العمالة',
      status: payroll > 0 || laborExp > 0 ? 'OK' : 'WARN', count: payroll + Math.max(laborExp, 0),
      detail: payroll > 0 || laborExp > 0 ? 'توجد قيود رواتب/أجور في الفترة.' : 'لا قيود رواتب أو أجور في الفترة — صافي الربح مبالَغ فيه حتى تُرحَّل الرواتب.',
    });
    const rentUtilityCodes = [mapping.rent, ...mapping.utilities];
    const rentUtilityMarks = rentUtilityCodes.map(() => '?').join(',');
    const rentUtil = this.count(
      `SELECT COUNT(*) AS c FROM journal_entry_lines l JOIN journal_entries je ON je.id = l.entry_id JOIN chart_of_accounts a ON a.id = l.account_id
       WHERE ${jeScope.clause} AND a.code IN (${rentUtilityMarks})${dateJe()}`, [...jeScope.params, ...rentUtilityCodes]);
    out.push({
      key: 'rent_energy_loaded', label: 'تحميل الإيجار والطاقة',
      status: rentUtil > 0 ? 'OK' : 'WARN', count: Math.max(rentUtil, 0),
      detail: rentUtil > 0 ? 'توجد قيود إيجار/كهرباء/مياه/غاز.' : 'لا إيجار أو طاقة في الفترة — سجّلها كمصروفات شهرية لتظهر في الربح.',
    });
    return out;
  }
}
