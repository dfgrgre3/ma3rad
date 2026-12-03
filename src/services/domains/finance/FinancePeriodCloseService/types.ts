import { isActivityPathHidden } from '../../../../config/activityPageVisibility';
import { getEffectiveBusinessType } from '../../config/BusinessTypeService';
export type CloseCheckStatus = 'PASS' | 'WARNING' | 'FAIL' | 'NOT_APPLICABLE';
export type PeriodWorkflowState = 'OPEN' | 'IN_REVIEW' | 'PENDING_APPROVAL' | 'CLOSED' | 'LOCKED';

export interface FiscalCloseIssue {
  reference: string;
  message: string;
  documentId?: string;
  route?: string;
  amount?: number;
}

export interface FiscalCloseCheck {
  id: string;
  area:
    | 'SALES'
    | 'PURCHASES'
    | 'TREASURY'
    | 'BANKS'
    | 'CUSTOMERS'
    | 'SUPPLIERS'
    | 'INVENTORY'
    | 'COGS'
    | 'FIXED_ASSETS'
    | 'PAYROLL'
    | 'EXPENSES'
    | 'TAXES'
    | 'JOURNALS'
    | 'CONTROLS'
    | 'PRODUCTION'
    | 'INSTALLMENTS'
    | 'QUOTATIONS';
  label: string;
  status: CloseCheckStatus;
  /** Backwards-compatible flag: only FAIL blocks closing; warnings are review notes. */
  passed: boolean;
  issueCount: number;
  issues: string[];
  details: FiscalCloseIssue[];
  route?: string;
}

export interface PeriodCloseTask {
  id: string;
  fiscalPeriodId: string;
  closeRunId?: string | null;
  title: string;
  description?: string | null;
  department?: string | null;
  category: string;
  assigneeUserId?: string | null;
  assigneeName?: string | null;
  dueDate?: string | null;
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  status: 'PENDING' | 'IN_PROGRESS' | 'COMPLETED' | 'REVIEWED' | 'APPROVED' | 'CANCELLED';
  notes?: string | null;
  completedAt?: string | null;
  completedBy?: string | null;
  completedByName?: string | null;
  reviewedAt?: string | null;
  approvedAt?: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface PeriodAdjustment {
  id: string;
  fiscalPeriodId: string;
  adjustmentType: string;
  description: string;
  amount: number;
  debitAccountCode: string;
  creditAccountCode: string;
  status: 'DRAFT' | 'PENDING_APPROVAL' | 'APPROVED' | 'POSTED' | 'REJECTED';
  journalEntryId?: string | null;
  createdBy: string;
  createdAt: string;
  approvedBy?: string | null;
  approvedAt?: string | null;
  postedAt?: string | null;
  rejectionReason?: string | null;
}

export interface PeriodCloseReport {
  id: string;
  fiscalPeriodId: string;
  reportType: string;
  payload: PeriodCloseReportPayload;
  approvedBy?: string | null;
  approvedAt?: string | null;
  createdAt: string;
}

export interface PeriodCloseReportPayload {
  period: { id: string; name: string; startDate: string; endDate: string };
  generatedAt: string;
  trialBalance: Array<{ code: string; name: string; type: string; debit: number; credit: number; balance: number }>;
  profitAndLoss: { revenue: number; expenses: number; grossProfit: number; netProfit: number };
  balanceSheet: { assets: number; liabilities: number; equity: number; balanced: boolean };
  cashFlow: { opening: number; inflow: number; outflow: number; closing: number };
  inventoryValuation: number;
  receivablesAging: Array<{ bucket: string; amount: number }>;
  partySubledgerBalances?: Array<{
    partyType: 'CUSTOMER' | 'SUPPLIER';
    partyId: string;
    controlAccountCode: string;
    balance: number;
  }>;
  subledgerCoverageStartDate?: string;
  legacyManualSubledgerMatches?: Array<{
    partyType: 'CUSTOMER' | 'SUPPLIER';
    verifiedSubledgerBalance: number;
    controlBalance: number;
    evidenceReference: string;
    notes?: string | null;
    createdByName: string;
    createdAt: string;
  }>;
}

export interface FiscalYearOpening {
  id: string;
  fiscalYearId: string;
  sourceYearId?: string | null;
  accountCode: string;
  accountName?: string | null;
  accountType: string;
  debit: number;
  credit: number;
  balance: number;
}

export type QueryFn = (sql: string, params?: any[]) => any[];

export interface PeriodRow {
  id: string;
  fiscalYearId: string;
  periodNumber: number;
  name: string;
  startDate: string;
  endDate: string;
  status: string;
  workflowState?: string | null;
  companyId?: string | null;
  branchId?: string | null;
  closeRunId?: string | null;
}

export interface TaskInput {
  fiscalPeriodId: string;
  title: string;
  description?: string;
  department?: string;
  category?: string;
  assigneeUserId?: string;
  dueDate?: string;
  priority?: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  notes?: string;
}

export interface AdjustmentInput {
  fiscalPeriodId: string;
  adjustmentType:
    | 'ACCRUED_EXPENSE'
    | 'PREPAID_EXPENSE'
    | 'ACCRUED_REVENUE'
    | 'DEFERRED_REVENUE'
    | 'DEPRECIATION'
    | 'BAD_DEBT_PROVISION'
    | 'INVENTORY_VARIANCE'
    | 'COGS_ADJUSTMENT'
    | 'CASH_VARIANCE'
    | 'BANK_VARIANCE'
    | 'PAYROLL_ACCRUAL'
    | 'OTHER';
  description: string;
  amount: number;
  debitAccountCode: string;
  creditAccountCode: string;
}

export const DEFAULT_CLOSE_TASKS: Array<{ title: string; department: string; category: string; priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL' }> = [
  { title: 'مطابقة الخزينة والصناديق', department: 'الخزينة', category: 'TREASURY', priority: 'HIGH' },
  { title: 'مطابقة الحسابات البنكية', department: 'الحسابات', category: 'BANKS', priority: 'HIGH' },
  { title: 'مراجعة أرصدة العملاء', department: 'الحسابات', category: 'CUSTOMERS', priority: 'MEDIUM' },
  { title: 'مراجعة أرصدة الموردين', department: 'المشتريات والحسابات', category: 'SUPPLIERS', priority: 'MEDIUM' },
  { title: 'جرد وتسوية المخزون', department: 'المخازن', category: 'INVENTORY', priority: 'HIGH' },
  { title: 'احتساب وترحيل الإهلاك', department: 'الحسابات', category: 'FIXED_ASSETS', priority: 'MEDIUM' },
  { title: 'مراجعة الرواتب والعمولات', department: 'الموارد البشرية', category: 'PAYROLL', priority: 'MEDIUM' },
  { title: 'إعداد ميزان المراجعة', department: 'المحاسبة', category: 'JOURNALS', priority: 'HIGH' },
  { title: 'مراجعة الضرائب والتسويات', department: 'المحاسبة', category: 'TAXES', priority: 'MEDIUM' },
  { title: 'اعتماد إقفال الفترة', department: 'الإدارة المالية', category: 'APPROVAL', priority: 'CRITICAL' },
];

type CloseTaskTemplate = (typeof DEFAULT_CLOSE_TASKS)[number];

/**
 * Closing checklist for the selected activity: tasks that cannot apply (customer
 * review where customers are hidden, inventory count without stock pages...) are
 * dropped, and each activity adds the closing work only it has — work-in-progress
 * for factories, installment and showroom reconciliation for retail, and so on.
 */
export function getDefaultCloseTasks(businessType: string = getEffectiveBusinessType()): CloseTaskTemplate[] {
  const visible = (path: string) => !isActivityPathHidden(path, businessType);
  const base = DEFAULT_CLOSE_TASKS.filter((task) => {
    if (task.category === 'CUSTOMERS') return visible('/customers');
    if (task.category === 'INVENTORY') return visible('/inventory');
    if (task.category === 'PAYROLL') return visible('/hr') || visible('/employees');
    return true;
  });
  const extra: CloseTaskTemplate[] = [];
  if (visible('/manufacturing')) {
    extra.push(
      { title: 'مراجعة أوامر الإنتاج المفتوحة وتقييم الإنتاج تحت التشغيل', department: 'الإنتاج والتكاليف', category: 'PRODUCTION', priority: 'HIGH' },
      { title: 'إقفال أوامر الإنتاج المكتملة وتسوية انحرافات التكلفة', department: 'الإنتاج والتكاليف', category: 'PRODUCTION', priority: 'HIGH' },
      { title: 'مراجعة مصروفات الصيانة وأوامر الصيانة المفتوحة', department: 'الصيانة', category: 'MAINTENANCE', priority: 'MEDIUM' },
    );
  }
  if (visible('/finance/installments')) {
    extra.push({ title: 'مطابقة الأقساط المحصلة والمتأخرة مع حسابات العملاء', department: 'التحصيل', category: 'INSTALLMENTS', priority: 'HIGH' });
  }
  if (visible('/pos')) {
    extra.push({ title: 'مطابقة مبيعات الكاشير مع إقفال الورديات', department: 'المبيعات', category: 'POS', priority: 'HIGH' });
  }
  if (visible('/quotations')) {
    extra.push({ title: 'إغلاق عروض الأسعار المنتهية قبل نهاية الفترة', department: 'المبيعات', category: 'QUOTATIONS', priority: 'LOW' });
  }
  if (visible('/projects')) {
    extra.push({ title: 'مراجعة تكاليف وإيرادات المشروعات المفتوحة', department: 'المشروعات', category: 'PROJECTS', priority: 'MEDIUM' });
  }
  // Keep the final approval as the last task.
  const approval = base.filter((task) => task.category === 'APPROVAL');
  return [...base.filter((task) => task.category !== 'APPROVAL'), ...extra, ...approval];
}
