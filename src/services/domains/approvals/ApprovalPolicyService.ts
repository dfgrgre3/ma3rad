import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { PermissionService } from '../auth/PermissionService';

export type ApprovalPolicyMode = 'DIRECT' | 'APPROVAL' | 'DISABLED';

export interface ApprovalPolicy {
  operationCode: string;
  mode: ApprovalPolicyMode;
  executorRoles: string[];
  approverRoles: string[];
  minApprovals: number;
  allowSelfApproval: boolean;
  maxValue: number | null;
  expiresAfterHours: number | null;
  approvalMode: 'SINGLE' | 'MULTI';
  scopeType: 'BRANCH' | 'WAREHOUSE' | 'COMPANY' | 'SITE' | 'PROJECT' | 'GLOBAL';
  /** قيمة البُعد المستهدف (معرّف الشركة/الموقع/المشروع/الفرع/المستودع)؛ NULL = كامل البُعد. */
  scopeId: string | null;
  updatedAt: string;
}

export interface ApprovalOperationDefinition {
  code: string;
  label: string;
  category: string;
  permission: string;
  integrated: boolean;
}

// Policies are available for the major operations in the application. `integrated`
// marks the operations whose service currently pauses and applies the business effect.
// The remaining entries stay settings-only on purpose: some have no concrete service
// call site yet (finance.income.create, finance.transfer.create), some already have a
// dedicated four-eyes workflow (inventory.count.post), some are ambiguous mappings
// (inventory.return.create), and some need UI approval-id plumbing or operation-level
// permissions before they can be enforced without breaking existing flows.
export const APPROVAL_OPERATIONS: ApprovalOperationDefinition[] = [
  { code: 'inventory.adjustment.create', label: 'إضافة أو تسوية المخزون', category: 'المخزون والمستودعات', permission: 'inventory.adjust', integrated: true },
  { code: 'inventory.transfer.create', label: 'نقل المخزون بين المستودعات', category: 'المخزون والمستودعات', permission: 'inventory.transfer', integrated: true },
  { code: 'inventory.count.post', label: 'ترحيل الجرد', category: 'المخزون والمستودعات', permission: 'inventory.count', integrated: false },
  { code: 'inventory.return.create', label: 'إرجاع المنتجات للمخزون', category: 'المخزون والمستودعات', permission: 'inventory.adjust', integrated: false },
  { code: 'inventory.damage.writeoff', label: 'إعدام تالف أو هدر مخزني', category: 'المخزون والمستودعات', permission: 'inventory.damage.manage', integrated: true },
  { code: 'products.create', label: 'إضافة منتج', category: 'المنتجات', permission: 'ui.products.catalog.create', integrated: true },
  { code: 'products.update', label: 'تعديل بيانات المنتج', category: 'المنتجات', permission: 'ui.products.catalog.update', integrated: true },
  { code: 'products.price.update', label: 'تعديل أسعار المنتج فوق الحد المسموح', category: 'المنتجات', permission: 'ui.products.catalog.update', integrated: true },
  { code: 'products.delete', label: 'حذف منتج', category: 'المنتجات', permission: 'ui.products.catalog.delete', integrated: true },
  { code: 'sales.invoice.create', label: 'إنشاء فاتورة وخصم استثنائي', category: 'المبيعات', permission: 'ui.sales.invoices.create', integrated: false },
  { code: 'sales.price.override', label: 'البيع تحت الحد الأدنى', category: 'المبيعات', permission: 'ui.sales.invoices.create', integrated: true },
  { code: 'sales.invoice.update', label: 'تعديل فاتورة', category: 'المبيعات', permission: 'ui.sales.invoices.update', integrated: false },
  { code: 'sales.invoice.cancel', label: 'إلغاء فاتورة', category: 'المبيعات', permission: 'ui.sales.invoices.delete', integrated: false },
  { code: 'sales.invoice.void', label: 'إلغاء (Void) فاتورة حسب قيمتها', category: 'المبيعات', permission: 'ui.sales.invoices.void', integrated: true },
  { code: 'sales.return.create', label: 'مرتجع أو استرداد أموال', category: 'المبيعات', permission: 'ui.returns.returns.create', integrated: true },
  { code: 'purchases.request.create', label: 'إنشاء طلب شراء', category: 'المشتريات', permission: 'ui.purchases.requests.create', integrated: false },
  { code: 'purchases.order.create', label: 'إنشاء أمر شراء', category: 'المشتريات', permission: 'ui.purchases.orders.create', integrated: false },
  { code: 'purchases.receive', label: 'استلام بضاعة', category: 'المشتريات', permission: 'ui.purchases.orders.create', integrated: false },
  { code: 'purchases.invoice.create', label: 'إنشاء فاتورة شراء', category: 'المشتريات', permission: 'ui.purchases.invoices.create', integrated: false },
  { code: 'purchases.return.create', label: 'مرتجع مورد', category: 'المشتريات', permission: 'ui.purchases.returns.return', integrated: false },
  { code: 'cashier.variance.settle', label: 'تسوية فرق صندوق وردية (عجز/زيادة)', category: 'الحسابات والخزينة', permission: 'ui.cashier.cashier.close_shift', integrated: true },
  { code: 'finance.expense.create', label: 'إضافة مصروف كبير أو تجاوز سقف المصروفات', category: 'الحسابات والخزينة', permission: 'ui.cashier.expenses.expense', integrated: true },
  { code: 'purchases.supplier.payment', label: 'صرف دفعة لمورد فوق الحد المالي', category: 'المشتريات', permission: 'ui.suppliers.suppliers.payment', integrated: true },
  { code: 'finance.income.create', label: 'إضافة إيراد أو صرف أموال', category: 'الحسابات والخزينة', permission: 'finance.approve', integrated: false },
  { code: 'finance.transfer.create', label: 'تحويل أموال أو تعديل أرصدة', category: 'الحسابات والخزينة', permission: 'finance.approve', integrated: false },
  { code: 'finance.journal.delete', label: 'حذف قيد مالي', category: 'الحسابات والخزينة', permission: 'finance.journal.post', integrated: false },
  { code: 'restaurant.order.cancel', label: 'إلغاء طلب مطعم', category: 'المطاعم', permission: 'restaurant.orders.cancel', integrated: true },
  { code: 'restaurant.item.price_change', label: 'تغيير سعر صنف في طلب مطعم', category: 'المطاعم', permission: 'restaurant.orders.update', integrated: true },
  { code: 'restaurant.item.void', label: 'إلغاء صنف من طلب مطعم', category: 'المطاعم', permission: 'restaurant.kitchen.manage', integrated: true },
  { code: 'restaurant.item.sale', label: 'بيع صنف مطعم يحتاج موافقة', category: 'المطاعم', permission: 'restaurant.orders.create', integrated: true },
  { code: 'restaurant.invoice.discount', label: 'خصم على فاتورة مطعم', category: 'المطاعم', permission: 'restaurant.discounts.apply', integrated: true },
  { code: 'restaurant.invoice.void', label: 'إبطال فاتورة مطعم', category: 'المطاعم', permission: 'restaurant.invoices.void', integrated: false },
  { code: 'restaurant.waste.writeoff', label: 'اعتماد هالك مطعم', category: 'المطاعم', permission: 'restaurant.waste.approve', integrated: false },
  { code: 'restaurant.stock.transfer', label: 'تحويل مخزون بين فروع/مخازن المطعم', category: 'المطاعم', permission: 'restaurant.inventory.transfer', integrated: false },
  { code: 'restaurant.loyalty.adjust', label: 'تعديل يدوي كبير لنقاط الولاء', category: 'المطاعم', permission: 'restaurant.loyalty.manage', integrated: true },
  { code: 'restaurant.menu.publish', label: 'نشر صنف منيو يحتاج موافقة', category: 'المطاعم', permission: 'restaurant.menu.manage', integrated: true },
  { code: 'restaurant.recipe.save', label: 'حفظ/تعديل وصفة (تكلفة)', category: 'المطاعم', permission: 'restaurant.recipes.manage', integrated: true },
  { code: 'restaurant.waste.approve', label: 'اعتماد هالك فوق القيمة/النوع المحدد', category: 'المطاعم', permission: 'restaurant.waste.approve', integrated: true },
  { code: 'restaurant.complaint.compensation', label: 'تعويض شكوى عميل كبير', category: 'المطاعم', permission: 'restaurant.feedback.manage', integrated: true },
  { code: 'restaurant.purchase.request', label: 'طلب شراء مطعم', category: 'المطاعم', permission: 'restaurant.purchasing.request', integrated: false },
  { code: 'restaurant.purchase.approve', label: 'اعتماد مشتريات المطعم', category: 'المطاعم', permission: 'restaurant.purchasing.approve', integrated: false },
  { code: 'restaurant.staff.permissions', label: 'تعديل صلاحيات موظفي المطعم', category: 'المطاعم', permission: 'restaurant.staff.permissions', integrated: false },
  { code: 'users.create', label: 'إنشاء مستخدم', category: 'المستخدمون والإدارة', permission: 'ui.users.users.create', integrated: true },
  { code: 'users.update', label: 'تعديل مستخدم أو دور', category: 'المستخدمون والإدارة', permission: 'ui.users.users.update', integrated: true },
  { code: 'users.delete', label: 'حذف مستخدم', category: 'المستخدمون والإدارة', permission: 'ui.users.users.delete', integrated: true },
  { code: 'branches.manage', label: 'إدارة الفروع', category: 'المستخدمون والإدارة', permission: 'ui.branches.branches.manage', integrated: false },
];

const OPERATION_CODES = new Set(APPROVAL_OPERATIONS.map(({ code }) => code));

export class ApprovalPolicyService {
  private readonly db = DatabaseManager.getInstance();

  getPolicies(): ApprovalPolicy[] {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'approvals.settings.manage');
    return this.db.query<any>('SELECT * FROM approval_policies ORDER BY operation_code').map((row) => this.mapPolicy(row));
  }

  getPolicy(operationCode: string): ApprovalPolicy {
    const row = this.db.query<any>('SELECT * FROM approval_policies WHERE operation_code = ?', [operationCode])[0];
    return row ? this.mapPolicy(row) : {
      operationCode, mode: operationCode === 'inventory.adjustment.create' ? 'APPROVAL' : 'DIRECT', executorRoles: [], approverRoles: [], minApprovals: 1,
      allowSelfApproval: false, maxValue: null, expiresAfterHours: null, updatedAt: '',
      approvalMode: 'SINGLE', scopeType: 'BRANCH', scopeId: null,
    };
  }

  assertCanExecute(operationCode: string, actor: ReturnType<typeof AuthService.requireAuth>): ApprovalPolicy {
    const definition = APPROVAL_OPERATIONS.find((operation) => operation.code === operationCode);
    if (!definition) throw new Error('Unknown approval operation.');
    PermissionService.require(actor, definition.permission);
    const policy = this.getPolicy(operationCode);
    if (actor.role === 'ADMIN' || actor.role === 'SUPER_ADMIN') return policy;
    if (policy.mode === 'DISABLED') throw new Error('تم تعطيل هذه العملية بواسطة سياسة الموافقات.');
    if (policy.executorRoles.length && !policy.executorRoles.includes(actor.role)) throw new Error('دور المستخدم غير مخول بتنفيذ هذه العملية.');
    if (policy.mode === 'APPROVAL') PermissionService.require(actor, 'approvals.create');
    return policy;
  }

  isOperation(operationCode: string): boolean {
    return OPERATION_CODES.has(operationCode);
  }

  setPolicy(input: Omit<ApprovalPolicy, 'updatedAt' | 'approvalMode' | 'scopeType' | 'scopeId'> & Partial<Pick<ApprovalPolicy, 'approvalMode' | 'scopeType' | 'scopeId'>>): void {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'approvals.settings.manage');
    if (!OPERATION_CODES.has(input.operationCode)) throw new Error('Unknown approval operation.');
    if (!['DIRECT', 'APPROVAL', 'DISABLED'].includes(input.mode)) throw new Error('Invalid approval mode.');
    const minApprovals = Math.floor(Number(input.minApprovals));
    if (!Number.isFinite(minApprovals) || minApprovals < 1 || minApprovals > 10) throw new Error('Minimum approvals must be between 1 and 10.');
    const maxValue = input.maxValue == null ? null : Number(input.maxValue);
    if (maxValue !== null && (!Number.isFinite(maxValue) || maxValue < 0)) throw new Error('Invalid approval threshold.');
    const expiresAfterHours = input.expiresAfterHours == null ? null : Math.floor(Number(input.expiresAfterHours));
    if (expiresAfterHours !== null && (!Number.isFinite(expiresAfterHours) || expiresAfterHours < 1 || expiresAfterHours > 8760)) throw new Error('Approval expiry must be between 1 and 8760 hours.');
    const roles = this.db.query<{ code: string }>('SELECT code FROM roles').map((row) => row.code);
    const validateRoles = (values: string[]) => {
      if (!Array.isArray(values) || values.some((role) => !roles.includes(role))) throw new Error('Unknown role in approval policy.');
      return [...new Set(values)];
    };
    const scopeTypes = ['BRANCH', 'WAREHOUSE', 'COMPANY', 'SITE', 'PROJECT', 'GLOBAL'];
    const scopeType = scopeTypes.includes(input.scopeType || '') ? input.scopeType! : 'BRANCH';
    const scopeId = scopeType === 'GLOBAL' ? null : (input.scopeId?.trim() || null);
    this.db.run(`
      INSERT INTO approval_policies (
        operation_code, mode, executor_roles, approver_roles, min_approvals,
        allow_self_approval, max_value, expires_after_hours, approval_mode, scope_type, scope_id, updated_by, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ROUND(?*100), ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
      ON CONFLICT(operation_code) DO UPDATE SET mode = excluded.mode,
        executor_roles = excluded.executor_roles, approver_roles = excluded.approver_roles,
        min_approvals = excluded.min_approvals, allow_self_approval = excluded.allow_self_approval,
        max_value = excluded.max_value, expires_after_hours = excluded.expires_after_hours,
        approval_mode = excluded.approval_mode, scope_type = excluded.scope_type,
        scope_id = excluded.scope_id,
        updated_by = excluded.updated_by, updated_at = CURRENT_TIMESTAMP
    `, [input.operationCode, input.mode, JSON.stringify(validateRoles(input.executorRoles)), JSON.stringify(validateRoles(input.approverRoles)),
      minApprovals, input.allowSelfApproval ? 1 : 0, maxValue, expiresAfterHours,
      input.approvalMode === 'MULTI' ? 'MULTI' : 'SINGLE', scopeType, scopeId, actor.id]);
  }

  private mapPolicy(row: any): ApprovalPolicy {
    const parseRoles = (value: string): string[] => {
      try { const parsed = JSON.parse(value || '[]'); return Array.isArray(parsed) ? parsed.filter((role) => typeof role === 'string') : []; }
      catch { return []; }
    };
    return {
      operationCode: row.operationCode, mode: row.mode, executorRoles: parseRoles(row.executorRoles), approverRoles: parseRoles(row.approverRoles),
      minApprovals: Number(row.minApprovals) || 1, allowSelfApproval: Boolean(row.allowSelfApproval),
      approvalMode: row.approvalMode === 'MULTI' ? 'MULTI' : 'SINGLE',
      scopeType: ['BRANCH','WAREHOUSE','COMPANY','SITE','PROJECT','GLOBAL'].includes(row.scopeType) ? row.scopeType : 'BRANCH',
      scopeId: row.scopeId ?? row.scope_id ?? null,
      maxValue: (row.max_value ?? row.maxValue) == null ? null : Number(row.max_value ?? row.maxValue) / 100, expiresAfterHours: row.expiresAfterHours == null ? null : Number(row.expiresAfterHours),
      updatedAt: row.updatedAt,
    };
  }
}

