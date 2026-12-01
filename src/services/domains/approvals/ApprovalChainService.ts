import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { v4 as uuidv4 } from 'uuid';
import { AuthService } from '../auth/AuthService';
import { PermissionService } from '../auth/PermissionService';
import type { DepartmentApprovalChainStep } from './departmentApprovalChain';

export type ChainScopeType = 'GLOBAL' | 'COMPANY' | 'SITE' | 'BRANCH';

export interface ApprovalChainStepInput {
  approverKind: 'ROLE' | 'EMPLOYEE';
  approverRole?: string | null;
  approverEmployeeId?: string | null;
  label?: string | null;
}

export interface ApprovalChainTemplate {
  id: string;
  name: string;
  scopeType: ChainScopeType;
  scopeId: string | null;
  minAmount: number | null;
  maxAmount: number | null;
  isActive: boolean;
  createdBy: string | null;
  createdAt: string;
  steps: DepartmentApprovalChainStep[];
}

export interface ChainResolutionContext {
  requestedValue?: number | null;
  companyId?: string | null;
  siteId?: string | null;
  projectId?: string | null;
  branchId?: string | null;
}

const SCOPE_RANK: Record<ChainScopeType, number> = { GLOBAL: 0, BRANCH: 1, COMPANY: 2, SITE: 3 };

/**
 * قوالب سلاسل الاعتماد متعددة المستويات (Release 5).
 *
 * كل قالب يعرّف سلسلة خطوات مرتبة (step_order) ضمن نطاق
 * (GLOBAL/COMPANY/SITE/BRANCH) وشريحة قيمة (min_amount..max_amount).
 * عند إنشاء طلب اعتماد تُختار السلسلة الأعلى تخصّصًا المطابقة للسياق
 * وتُلتقط في payload — نفس آلية لقطة سلاسل الأقسام الحالية — فلا تتأثر
 * القرارات اللاحقة بتعديلات القوالب.
 *
 * أولوية الحل: سلسلة قسم الموظف (department_approval_chain) تتقدم، ثم
 * أفضل قالب مطابق، ثم لا سلسلة (يعتمد مسار الأدوار/السياسة).
 */
export class ApprovalChainService {
  private readonly db = DatabaseManager.getInstance();

  /** بيانات القوائم المنسدلة لواجهة بناء السلاسل (أدوار/موظفون/نطاقات). */
  getEditorLookups(): {
    roles: { code: string; name: string }[];
    employees: { id: string; name: string }[];
    branches: { id: string; name: string }[];
    companies: { id: string; name: string }[];
    sites: { id: string; name: string }[];
  } {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'approvals.settings.manage');
    return {
      roles: this.db.query<{ code: string; name: string }>(
        'SELECT code, name FROM roles ORDER BY name'
      ),
      employees: this.db.query<{ id: string; name: string }>(
        `SELECT id, full_name AS name FROM employees WHERE is_active = 1 ORDER BY full_name`
      ),
      branches: this.db.query<{ id: string; name: string }>(
        'SELECT id, name FROM branches WHERE is_active = 1 ORDER BY name'
      ),
      companies: this.db.query<{ id: string; name: string }>(
        'SELECT id, name FROM companies WHERE is_active = 1 ORDER BY name'
      ),
      sites: this.db.query<{ id: string; name: string }>(
        'SELECT id, name FROM sites WHERE is_active = 1 ORDER BY name'
      ),
    };
  }

  listTemplates(): ApprovalChainTemplate[] {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'approvals.settings.manage');
    const templates = this.db.query<any>('SELECT * FROM approval_chain_templates ORDER BY name');
    return templates.map((row) => ({
      id: row.id,
      name: row.name,
      scopeType: row.scopeType ?? row.scope_type,
      scopeId: row.scopeId ?? row.scope_id ?? null,
      // المبالغ مخزنة بالقروش (×100) — query يعيد المفاتيح camelCase.
      minAmount: row.minAmount != null ? Number(row.minAmount) / 100 : null,
      maxAmount: row.maxAmount != null ? Number(row.maxAmount) / 100 : null,
      isActive: Boolean(row.isActive ?? row.is_active),
      createdBy: row.createdBy ?? row.created_by ?? null,
      createdAt: row.createdAt ?? row.created_at,
      steps: this.db.query<any>(
        `SELECT step_order AS stepOrder, approver_kind AS approverKind, approver_role AS approverRole,
                approver_employee_id AS approverEmployeeId, label
         FROM approval_chain_steps WHERE template_id = ? ORDER BY step_order`,
        [row.id]
      ).map((step) => ({
        stepOrder: Number(step.stepOrder),
        approverKind: step.approverKind === 'EMPLOYEE' ? 'EMPLOYEE' : 'ROLE',
        approverRole: step.approverRole ?? null,
        approverEmployeeId: step.approverEmployeeId ?? null,
        approverName: null,
        approverUserId: null,
        label: step.label ?? null,
      })),
    }));
  }

  createTemplate(input: {
    name: string;
    scopeType?: ChainScopeType;
    scopeId?: string | null;
    minAmount?: number | null;
    maxAmount?: number | null;
    steps: ApprovalChainStepInput[];
  }): { id: string } {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'approvals.settings.manage');
    const name = input.name?.trim();
    if (!name) throw new Error('اسم سلسلة الاعتماد مطلوب.');
    const scopeType: ChainScopeType = ['GLOBAL', 'COMPANY', 'SITE', 'BRANCH'].includes(input.scopeType || '')
      ? (input.scopeType as ChainScopeType) : 'GLOBAL';
    if (scopeType !== 'GLOBAL' && !input.scopeId?.trim()) throw new Error('يجب تحديد قيمة النطاق (الشركة/الموقع/الفرع).');
    const minAmount = input.minAmount == null ? null : Number(input.minAmount);
    const maxAmount = input.maxAmount == null ? null : Number(input.maxAmount);
    if (minAmount != null && (!Number.isFinite(minAmount) || minAmount < 0)) throw new Error('حد القيمة الأدنى غير صالح.');
    if (maxAmount != null && (!Number.isFinite(maxAmount) || maxAmount <= 0)) throw new Error('حد القيمة الأقصى غير صالح.');
    if (minAmount != null && maxAmount != null && minAmount >= maxAmount) throw new Error('الحد الأدنى يجب أن يكون أصغر من الحد الأقصى.');
    const steps = this.validateSteps(input.steps);

    const id = `act_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    this.db.executeTransaction((db) => {
      db.run(
        `INSERT INTO approval_chain_templates (id, name, scope_type, scope_id, min_amount, max_amount, created_by)
         VALUES (?, ?, ?, ?, ROUND(?*100), ROUND(?*100), ?)`,
        [id, name, scopeType, scopeType === 'GLOBAL' ? null : input.scopeId!.trim(), minAmount, maxAmount, actor.id]
      );
      steps.forEach((step, index) => {
        db.run(
          `INSERT INTO approval_chain_steps (id, template_id, step_order, approver_kind, approver_role, approver_employee_id, label)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [`acs_${uuidv4().replace(/-/g, '').slice(0, 12)}`, id, index + 1,
           step.approverKind, step.approverRole ?? null, step.approverEmployeeId ?? null, step.label ?? null]
        );
      });
      db.run(
        `INSERT INTO audit_logs (id, user_id, user_name, action, module, record_id, new_values)
         VALUES (?, ?, ?, 'إنشاء سلسلة اعتماد', 'APPROVALS', ?, ?)`,
        [`aud_${uuidv4().substring(0, 8)}`, actor.id, actor.fullName, id,
         JSON.stringify({ name, scopeType, scopeId: input.scopeId ?? null, steps: steps.length })]
      );
    });
    return { id };
  }

  updateTemplate(id: string, input: {
    name: string;
    scopeType?: ChainScopeType;
    scopeId?: string | null;
    minAmount?: number | null;
    maxAmount?: number | null;
    steps: ApprovalChainStepInput[];
  }): void {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'approvals.settings.manage');
    const name = input.name?.trim();
    if (!name) throw new Error('اسم سلسلة الاعتماد مطلوب.');
    const existing = this.db.query<{ id: string }>(
      'SELECT id FROM approval_chain_templates WHERE id = ?', [id]
    )[0];
    if (!existing) throw new Error('سلسلة الاعتماد غير موجودة.');
    const scopeType: ChainScopeType = ['GLOBAL', 'COMPANY', 'SITE', 'BRANCH'].includes(input.scopeType || '')
      ? (input.scopeType as ChainScopeType) : 'GLOBAL';
    if (scopeType !== 'GLOBAL' && !input.scopeId?.trim()) throw new Error('يجب تحديد قيمة النطاق (الشركة/الموقع/الفرع).');
    const minAmount = input.minAmount == null ? null : Number(input.minAmount);
    const maxAmount = input.maxAmount == null ? null : Number(input.maxAmount);
    if (minAmount != null && (!Number.isFinite(minAmount) || minAmount < 0)) throw new Error('حد القيمة الأدنى غير صالح.');
    if (maxAmount != null && (!Number.isFinite(maxAmount) || maxAmount <= 0)) throw new Error('حد القيمة الأقصى غير صالح.');
    if (minAmount != null && maxAmount != null && minAmount >= maxAmount) throw new Error('الحد الأدنى يجب أن يكون أصغر من الحد الأقصى.');
    const steps = this.validateSteps(input.steps);

    this.db.executeTransaction((db) => {
      db.run(
        `UPDATE approval_chain_templates
         SET name = ?, scope_type = ?, scope_id = ?, min_amount = ROUND(?*100), max_amount = ROUND(?*100)
         WHERE id = ?`,
        [name, scopeType, scopeType === 'GLOBAL' ? null : input.scopeId!.trim(), minAmount, maxAmount, id]
      );
      db.run('DELETE FROM approval_chain_steps WHERE template_id = ?', [id]);
      steps.forEach((step, index) => {
        db.run(
          `INSERT INTO approval_chain_steps (id, template_id, step_order, approver_kind, approver_role, approver_employee_id, label)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [`acs_${uuidv4().replace(/-/g, '').slice(0, 12)}`, id, index + 1,
           step.approverKind, step.approverRole ?? null, step.approverEmployeeId ?? null, step.label ?? null]
        );
      });
      db.run(
        `INSERT INTO audit_logs (id, user_id, user_name, action, module, record_id, new_values)
         VALUES (?, ?, ?, 'تعديل سلسلة اعتماد', 'APPROVALS', ?, ?)`,
        [`aud_${uuidv4().substring(0, 8)}`, actor.id, actor.fullName, id,
         JSON.stringify({ name, scopeType, scopeId: input.scopeId ?? null, steps: steps.length })]
      );
    });
  }

  setTemplateActive(id: string, isActive: boolean): void {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'approvals.settings.manage');
    this.db.run('UPDATE approval_chain_templates SET is_active = ? WHERE id = ?', [isActive ? 1 : 0, id]);
  }

  deleteTemplate(id: string): void {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'approvals.settings.manage');
    this.db.run('DELETE FROM approval_chain_templates WHERE id = ?', [id]);
  }

  /**
   * يحسم السلسلة المطبقة على طلب اعتماد. departmentChain (لقطة سلسلة قسم
   * الموظف) لها الأولوية؛ عند غيابها تُختار أفضل سلسلة قوالب مطابقة:
   * أعلى rank للنطاق المطابق، ثم أضيق شريحة قيمة، ثم الأحدث.
   */
  resolveChain(
    db: DatabaseManager,
    departmentChain: DepartmentApprovalChainStep[],
    ctx: ChainResolutionContext
  ): DepartmentApprovalChainStep[] {
    if (departmentChain.length) return departmentChain;
    const value = ctx.requestedValue == null ? null : Number(ctx.requestedValue);
    const candidates = db.query<any>(
      `SELECT t.id FROM approval_chain_templates t
       WHERE t.is_active = 1
         AND (t.min_amount IS NULL OR (? IS NULL OR ? >= t.min_amount / 100.0))
         AND (t.max_amount IS NULL OR (? IS NULL OR ? <= t.max_amount / 100.0))`,
      [value, value, value, value]
    ).filter((row) => this.scopeMatches(db, row.id, ctx));
    if (!candidates.length) return [];

    const scored = candidates.map((row) => {
      const template = db.query<any>('SELECT * FROM approval_chain_templates WHERE id = ?', [row.id])[0];
      const scopeType = (template.scopeType ?? template.scope_type) as ChainScopeType;
      const minPiastres = Number(template.minAmount ?? template.min_amount ?? 0);
      const maxPiastres = Number(template.maxAmount ?? template.max_amount ?? 0);
      const bandWidth = (minPiastres === 0 && maxPiastres === 0)
        ? Number.MAX_SAFE_INTEGER
        : (maxPiastres || Number.MAX_SAFE_INTEGER) - minPiastres;
      return { id: row.id, rank: SCOPE_RANK[scopeType] ?? 0, bandWidth, createdAt: template.createdAt ?? template.created_at };
    }).sort((a, b) => b.rank - a.rank || a.bandWidth - b.bandWidth || String(b.createdAt).localeCompare(String(a.createdAt)));

    const winner = scored[0];
    return db.query<any>(
      `SELECT step_order AS stepOrder, approver_kind AS approverKind, approver_role AS approverRole,
              approver_employee_id AS approverEmployeeId, label
       FROM approval_chain_steps WHERE template_id = ? ORDER BY step_order`,
      [winner.id]
    ).map((step) => ({
      stepOrder: Number(step.stepOrder),
      approverKind: step.approverKind === 'EMPLOYEE' ? 'EMPLOYEE' : 'ROLE',
      approverRole: step.approverRole ?? null,
      approverEmployeeId: step.approverEmployeeId ?? null,
      approverName: null,
      approverUserId: null,
      label: step.label ?? null,
    }));
  }

  /** يتحقق من مطابقة نطاق القالب لسياق الطلب (COMPANY/SITE/BRANCH تطابق scope_id). */
  private scopeMatches(db: DatabaseManager, templateId: string, ctx: ChainResolutionContext): boolean {
    const template = db.query<{ scope_type: string; scope_id: string | null }>(
      'SELECT scope_type, scope_id FROM approval_chain_templates WHERE id = ?',
      [templateId]
    )[0];
    if (!template) return false;
    switch (template.scope_type) {
      case 'GLOBAL': return true;
      case 'COMPANY': return Boolean(ctx.companyId) && template.scope_id === ctx.companyId;
      case 'SITE': return Boolean(ctx.siteId) && template.scope_id === ctx.siteId;
      case 'BRANCH': return Boolean(ctx.branchId) && template.scope_id === ctx.branchId;
      default: return false;
    }
  }

  private validateSteps(steps: ApprovalChainStepInput[]): ApprovalChainStepInput[] {
    if (!Array.isArray(steps) || steps.length === 0) throw new Error('سلسلة الاعتماد تحتاج خطوة واحدة على الأقل.');
    if (steps.length > 10) throw new Error('الحد الأقصى 10 خطوات في سلسلة الاعتماد.');
    return steps.map((step, index) => {
      const kind = step.approverKind === 'EMPLOYEE' ? 'EMPLOYEE' : 'ROLE';
      if (kind === 'ROLE' && !step.approverRole?.trim()) throw new Error(`الخطوة ${index + 1}: حدد الدور المعتمد.`);
      if (kind === 'EMPLOYEE' && !step.approverEmployeeId?.trim()) throw new Error(`الخطوة ${index + 1}: حدد الموظف المعتمد.`);
      if (kind === 'EMPLOYEE') {
        const exists = this.db.query<{ id: string }>(
          'SELECT id FROM employees WHERE id = ? LIMIT 1', [step.approverEmployeeId!.trim()]
        )[0];
        if (!exists) throw new Error(`الخطوة ${index + 1}: الموظف المعتمد غير موجود.`);
      }
      if (kind === 'ROLE') {
        const role = this.db.query<{ code: string }>('SELECT code FROM roles WHERE code = ?', [step.approverRole!.trim()])[0];
        if (!role) throw new Error(`الخطوة ${index + 1}: الدور المعتمد غير موجود.`);
      }
      return {
        approverKind: kind,
        approverRole: kind === 'ROLE' ? step.approverRole!.trim() : null,
        approverEmployeeId: kind === 'EMPLOYEE' ? step.approverEmployeeId!.trim() : null,
        label: step.label?.trim() || null,
      };
    });
  }
}
