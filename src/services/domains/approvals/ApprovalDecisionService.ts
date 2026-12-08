import { SodEngine, FINANCIAL_APPROVAL_TYPES } from '../security/SodEngine';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { v4 as uuidv4 } from 'uuid';
import { AuthService } from '../auth/AuthService';
import { BranchAccessService } from '../auth/BranchAccessService';
import { PermissionService } from '../auth/PermissionService';
import { ModuleRegistryService } from '../config/ModuleRegistryService';
import { localDateString } from '../../../utils/shared/date';
import type { ApprovalRequest } from './approvalTypes';
import { ApprovalPolicyService } from './ApprovalPolicyService';
import { NotificationService } from '../notifications/NotificationService';
import { applyRegisteredApprovalEffect } from './ApprovalEffectRegistry';
import { applyRegisteredRejectionEffect } from './ApprovalEffectRegistry';
import { extractApprovalChainFromPayload, resolveUserEmployeeId, type DepartmentApprovalChainStep } from './departmentApprovalChain';
import '../inventory/InventoryService';

export class ApprovalDecisionService {
  private readonly db = DatabaseManager.getInstance();
  private readonly branchAccess = new BranchAccessService();

  /**
   * Configurable SoD rules for approvals (see SegregationOfDutiesService):
   *  - a permission administrator may not approve a financial request they filed themselves;
   *  - whoever recorded the supplier invoice may not approve the payment made against it.
   */
  private enforceSegregationOfDuties(row: ApprovalRequest, actor: ReturnType<typeof AuthService.requireAuth>, overrideReason?: string): void {
    const sod = new SodEngine();
    const hasPermission = (code: string) => PermissionService.can(actor, code);
    const magnitude = Number(row.requestedValue);
    const amount = Number.isFinite(magnitude) ? magnitude : null;
    const priors = [{ duty: 'REQUEST', userId: row.requestedBy }];
    if (FINANCIAL_APPROVAL_TYPES.includes(row.requestType)) {
      sod.evaluate({ recordType: 'APPROVAL', recordId: row.id, duty: 'APPROVE_FINANCIAL', actor, magnitude: amount, priors, overrideReason, hasPermission });
    }
    if (row.requestType === 'SUPPLIER_PAYMENT' && row.payload) {
      let invoiceId: string | null = null;
      try { invoiceId = (JSON.parse(row.payload) as { details?: { invoiceId?: string | null } }).details?.invoiceId ?? null; } catch { invoiceId = null; }
      if (invoiceId) {
        const recorder = this.db.query<{ createdBy: string | null }>(`SELECT created_by AS createdBy FROM purchase_invoices WHERE id = ?`, [invoiceId])[0]?.createdBy;
        sod.evaluate({
          recordType: 'SUPPLIER_PAYMENT', recordId: row.id, duty: 'APPROVE_PAYMENT', actor, magnitude: amount,
          priors: [{ duty: 'RECORD_INVOICE', userId: recorder }], overrideReason,
        });
      }
    }
  }

  decide(id: string, approved: boolean, notes?: string, options: { sodOverrideReason?: string } = {}): void {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, approved ? 'ui.approvals.inbox.approve' : 'ui.approvals.inbox.reject');
    ModuleRegistryService.assertModuleEnabled('approvals');
    const row = this.db.query<ApprovalRequest>(
      `SELECT a.*, a.request_type AS requestType, a.reference_type AS referenceType,
              a.reference_id AS referenceId, a.requested_by AS requestedBy, a.requested_value AS requestedValue,
              a.current_value AS currentValue, a.payload AS payload
       FROM approval_requests a WHERE a.id = ? AND ${this.branchAccess.sqlScope('a.branch_id', undefined, actor).clause}`,
      [id, ...this.branchAccess.sqlScope('a.branch_id', undefined, actor).params]
    )[0];
    if (!row) throw new Error('الطلب غير موجود.');
    if (row.status !== 'PENDING') throw new Error('تم اتخاذ قرار في هذا الطلب بالفعل.');
    if (!approved && !notes?.trim()) throw new Error('يجب كتابة سبب الرفض.');
    // Department approval chain snapshotted at request time: it takes
    // precedence over role-based approver lists and enforces ordered steps.
    const approvalChain = extractApprovalChainFromPayload(row.payload);
    if (row.requestType === 'STOCK_ADJUSTMENT' && row.referenceType === 'STOCK_ADJUSTMENT') {
      const details = row.payload ? JSON.parse(row.payload) as { policy?: { approverRoles?: string[]; allowSelfApproval?: boolean; minApprovals?: number; approvalMode?: string }; operationCode?: string } : {};
      const policy = details.policy || new ApprovalPolicyService().getPolicy('inventory.adjustment.create');
      PermissionService.require(actor, 'inventory.adjustment.approve');
      if (!policy.allowSelfApproval && row.requestedBy === actor.id) throw new Error('لا يمكن لمنشئ طلب المخزون اعتماده.');
      if (policy.approverRoles?.length && !policy.approverRoles.includes(actor.role) && actor.role !== 'ADMIN' && actor.role !== 'SUPER_ADMIN') {
        throw new Error('دور المستخدم غير مخول لاعتماد هذا الطلب.');
      }
    }
    if (row.requestedBy === actor.id) {
      const details = row.payload ? JSON.parse(row.payload) as { operationCode?: string; policy?: { allowSelfApproval?: boolean } } : {};
      if (row.requestType !== 'STOCK_ADJUSTMENT' && ModuleRegistryService.getModuleSettings('approvals').requireSegregationOfDuties === true && !details.policy?.allowSelfApproval) {
        throw new Error('لا يمكنك اعتماد طلب أنشأته بنفسك وفق سياسة فصل المهام.');
      }
    }
    if (approved) this.enforceSegregationOfDuties(row, actor, options.sodOverrideReason);
    if (row.payload) {
      const payload = JSON.parse(row.payload) as { operationCode?: string; policy?: { approverRoles?: string[]; allowSelfApproval?: boolean } };
      if (payload.operationCode
        && payload.operationCode !== 'inventory.adjustment.create'
        && !new ApprovalPolicyService().isOperation(payload.operationCode)) {
        throw new Error(`لا يمكن اعتماد هذا الطلب؛ عملية الموافقة ${payload.operationCode} غير معروفة.`);
      }
      if (approved && !approvalChain.length && payload.policy?.approverRoles?.length && !payload.policy.approverRoles.includes(actor.role) && actor.role !== 'ADMIN' && actor.role !== 'SUPER_ADMIN') {
        throw new Error('دور المستخدم غير مخول لاعتماد هذا الطلب.');
      }
    }
    if (approvalChain.length) {
      const approvedSoFar = this.db.query<{ count: number }>(
        `SELECT COUNT(*) AS count FROM approval_decisions
         WHERE approval_request_id = ? AND decision = 'APPROVED'`,
        [id]
      )[0]?.count || 0;
      if (approvedSoFar < approvalChain.length) {
        const isAdmin = actor.role === 'ADMIN' || actor.role === 'SUPER_ADMIN';
        if (!isAdmin) {
          const actorEmployeeId = resolveUserEmployeeId(this.db, actor.id);
          const required = approvalChain[approvedSoFar];
          if (!this.stepSatisfiedBy(required, actor.role, actorEmployeeId)) {
            throw new Error(
              `هذا الطلب في انتظار اعتماد الخطوة ${approvedSoFar + 1} من ${approvalChain.length} بواسطة ${required.approverName || required.label || required.approverRole || 'المعتمد المحدد في سلسلة الاعتماد'}.`
            );
          }
        }
      }
    }
    this.db.executeTransaction((db) => {
      if (!db.query<{ id: string }>(`SELECT id FROM approval_requests WHERE id = ? AND status = 'PENDING'`, [id])[0]) {
        throw new Error('تغيرت حالة الطلب؛ أعد تحميل قائمة الموافقات.');
      }
      if (!approved && !notes?.trim()) throw new Error('يجب كتابة سبب الرفض.');
      if (approvalChain.length) {
        const approvedSoFar = db.query<{ count: number }>(
          `SELECT COUNT(*) AS count FROM approval_decisions
           WHERE approval_request_id = ? AND decision = 'APPROVED'`,
          [id]
        )[0]?.count || 0;
        if (approved) {
          if (db.query<{ id: string }>(
            'SELECT id FROM approval_decisions WHERE approval_request_id = ? AND decided_by = ?',
            [id, actor.id]
          ).length) {
            throw new Error('سجلت قرارك لهذا الطلب بالفعل.');
          }
          db.run(
            `INSERT INTO approval_decisions (id, approval_request_id, decision, decided_by, notes)
             VALUES (?, ?, 'APPROVED', ?, ?)`,
            [`apd_${uuidv4().substring(0, 8)}`, id, actor.id, notes || null]
          );
          if (approvedSoFar + 1 < approvalChain.length) {
            db.run(
              `INSERT INTO audit_logs (id, user_id, user_name, action, module, record_id, new_values)
               VALUES (?, ?, ?, 'اعتماد مرحلي لتسلسل الإدارة', 'APPROVALS', ?, ?)`,
              [`aud_${uuidv4().substring(0, 8)}`, actor.id, actor.fullName, id,
               JSON.stringify({ step: approvedSoFar + 1, total: approvalChain.length })]
            );
            return;
          }
        }
      } else {
        if (!approved && row.payload) {
          const rejectionPolicy = JSON.parse(row.payload) as { policy?: { approvalMode?: string } };
          if (rejectionPolicy.policy?.approvalMode === 'MULTI') db.run(`INSERT OR IGNORE INTO approval_decisions (id, approval_request_id, decision, decided_by, notes) VALUES (?, ?, 'REJECTED', ?, ?)`, [`apd_${uuidv4().substring(0, 8)}`, id, actor.id, notes || null]);
        }
        if (approved && row.payload) {
          const details = JSON.parse(row.payload) as { policy?: { approvalMode?: string; minApprovals?: number } };
          if (details.policy?.approvalMode === 'MULTI') {
            if (db.query<{ id: string }>('SELECT id FROM approval_decisions WHERE approval_request_id = ? AND decided_by = ?', [id, actor.id]).length) {
              throw new Error('سجلت قرارك لهذا الطلب بالفعل.');
            }
            db.run(`INSERT INTO approval_decisions (id, approval_request_id, decision, decided_by, notes) VALUES (?, ?, 'APPROVED', ?, ?)`,
              [`apd_${uuidv4().substring(0, 8)}`, id, actor.id, notes || null]);
            const approvals = db.query<{ count: number }>(`SELECT COUNT(*) AS count FROM approval_decisions WHERE approval_request_id = ? AND decision = 'APPROVED'`, [id])[0]?.count || 0;
            if (approvals < Math.max(1, details.policy.minApprovals || 1)) {
              db.run(`INSERT INTO audit_logs (id, user_id, user_name, action, module, record_id, new_values) VALUES (?, ?, ?, 'تسجيل موافقة مرحلية', 'APPROVALS', ?, ?)`,
                [`aud_${uuidv4().substring(0, 8)}`, actor.id, actor.fullName, id, JSON.stringify({ approvals, required: details.policy.minApprovals })]);
              return;
            }
          }
        }
      }

      const applied = row.requestType === 'STOCK_ADJUSTMENT'
        ? (approved ? applyRegisteredApprovalEffect(row, actor, db) : applyRegisteredRejectionEffect(row, actor, db))
        : approved ? this.applyApprovedEffect(row, db, actor.id) : null;
      db.run(`INSERT OR IGNORE INTO approval_decisions (id, approval_request_id, decision, decided_by, notes) VALUES (?, ?, ?, ?, ?)`,
        [`apd_${uuidv4().substring(0, 8)}`, id, approved ? 'APPROVED' : 'REJECTED', actor.id, notes || null]);
      db.run(
        `UPDATE approval_requests SET status = ?, decided_by = ?, decided_at = ?, decision_notes = ? WHERE id = ? AND status = 'PENDING'`,
        [approved ? 'APPROVED' : 'REJECTED', actor.id, new Date().toISOString(), notes || null, id]
      );
      db.run(
        `INSERT INTO audit_logs (id, user_id, user_name, action, module, record_id, new_values)
         VALUES (?, ?, ?, ?, 'APPROVALS', ?, ?)`,
        [
          `aud_${uuidv4().substring(0, 8)}`, actor.id, actor.fullName,
          approved ? 'اعتماد طلب' : 'رفض طلب', id,
          JSON.stringify({ decision: approved ? 'APPROVED' : 'REJECTED', notes, applied }),
        ]
      );
    });

    // Notify the requester once the request reaches a terminal state. In
    // MULTI-approval mode a staged vote leaves the request PENDING, so the
    // requester is only pinged on the final decision.
    try {
      const final = this.db.query<{ status: string; requestNumber: string | null }>(
        `SELECT status, request_number AS requestNumber FROM approval_requests WHERE id = ?`,
        [id]
      )[0];
      if (final && (final.status === 'APPROVED' || final.status === 'REJECTED')) {
        new NotificationService().createNotification(
          'SYSTEM',
          approved ? 'تم اعتماد طلبك' : 'تم رفض طلبك',
          `${final.requestNumber || ''}: ${row.title}${notes?.trim() ? ` — ${notes.trim()}` : ''}`.trim(),
          row.requestedBy,
          'APPROVAL',
          id
        );
      }
    } catch { /* notifications must never block the decision */ }
  }

  /**
   * مطابقة خطوة سلسلة: خطوة الموظف تتطلب نفس الموظف المرتبط بالمستخدم،
   * وخطوة الدور تقبل أي مستخدم يحمل الدور (عدا ADMIN الذي يتجاوز السلسلة).
   */
  private stepSatisfiedBy(
    step: DepartmentApprovalChainStep,
    actorRole: string,
    actorEmployeeId: string | null
  ): boolean {
    if (step.approverKind === 'ROLE' || (!step.approverEmployeeId && step.approverRole)) {
      return Boolean(step.approverRole) && actorRole === step.approverRole;
    }
    return Boolean(step.approverEmployeeId) && actorEmployeeId === step.approverEmployeeId;
  }

  private applyApprovedEffect(row: ApprovalRequest, db: DatabaseManager, actorId?: string): string | null {
    if (row.referenceType === 'CONTRACT' && row.referenceId) {
      const contract = db.query<{ status: string; startDate: string | null; endDate: string | null }>(
        `SELECT status, start_date AS startDate, end_date AS endDate FROM enterprise_contracts WHERE id = ?`,
        [row.referenceId]
      )[0];
      if (contract && contract.status === 'DRAFT') {
        const today = localDateString();
        const startDate = contract.startDate && contract.startDate <= (contract.endDate || '')
          ? contract.startDate
          : today;
        db.run(
          "UPDATE enterprise_contracts SET status = 'ACTIVE', start_date = ?, updated_at = ? WHERE id = ?",
          [startDate, new Date().toISOString(), row.referenceId]
        );
        return `تم تفعيل العقد ${row.referenceId}`;
      }
      return null;
    }

    if (row.referenceType === 'EMPLOYEE_CONTRACT' && row.referenceId) {
      const now = new Date().toISOString();
      db.run(
        `UPDATE employee_contracts SET approved_by = ?, approved_at = ?, updated_at = ?
         WHERE id = ? AND status = 'DRAFT' AND approved_at IS NULL`,
        [actorId || row.requestedBy, now, now, row.referenceId]
      );
      return `تم اعتماد العقد ${row.referenceId}`;
    }

    if (row.referenceType === 'DOCUMENT' && row.referenceId) {
      const document = db.query<{ status: string }>(
        `SELECT status FROM enterprise_documents WHERE id = ?`,
        [row.referenceId]
      )[0];
      if (document && document.status === 'DRAFT') {
        db.run(
          "UPDATE enterprise_documents SET status = 'ACTIVE', updated_at = ? WHERE id = ?",
          [new Date().toISOString(), row.referenceId]
        );
        return `تم تفعيل المستند ${row.referenceId}`;
      }
      return null;
    }

    if (row.requestType === 'DISCOUNT') {
      // The commercial effect is applied atomically when the pending sale is
      // posted: the sales service matches this approval to the invoice and
      // consumes it (reference_type becomes SALES_INVOICE). Approving here only
      // authorises that next invoice.
      return 'تم اعتماد الخصم؛ سيُستهلك الاعتماد عند إصدار الفاتورة المرتبطة.';
    }

    if (!row.referenceId || row.requestedValue == null) return null;
    const value = Number(row.requestedValue);
    if (!Number.isFinite(value) || value < 0) return null;

    if (row.requestType === 'CREDIT_LIMIT') {
      const customer = db.query<{ id: string; credit_limit: number | string | null }>(
        `SELECT id, credit_limit / 100.0 AS credit_limit FROM customers WHERE id = ?`,
        [row.referenceId]
      )[0];
      if (!customer) return null;
      db.run(
        `UPDATE customers SET credit_limit = ROUND(?*100), updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
        [value, row.referenceId]
      );
      return `تم تحديث حد الائتمان من ${Number(customer.credit_limit) || 0} إلى ${value}`;
    }

    if (row.requestType === 'PRICE_CHANGE') {
      const product = db.query<{ id: string; selling_price_m2: number | string | null }>(
        `SELECT id, selling_price_m2 / 100.0 AS selling_price_m2 FROM products WHERE id = ?`,
        [row.referenceId]
      )[0];
      if (!product) return null;
      db.run(
        `UPDATE products SET selling_price_m2 = ROUND(?*100), updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
        [value, row.referenceId]
      );
      return `تم تحديث سعر البيع من ${Number(product.selling_price_m2) || 0} إلى ${value}`;
    }
    return null;
  }

}






