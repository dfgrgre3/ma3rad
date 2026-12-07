import { v4 as uuidv4 } from 'uuid';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { BranchAccessService } from '../auth/BranchAccessService';
import { ModuleRegistryService } from '../config/ModuleRegistryService';
import { PermissionService } from '../auth/PermissionService';
import { RestaurantAuditIntegrityService } from './RestaurantAuditIntegrityService';

const MAX_EVIDENCE_BYTES = 2 * 1024 * 1024;
const ALLOWED_EVIDENCE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']);

export type RestaurantTaskStatus = 'ASSIGNED' | 'SUBMITTED' | 'APPROVED' | 'REJECTED' | 'CANCELLED';

export interface RestaurantTask {
  id: string;
  taskNumber: string;
  title: string;
  description: string | null;
  branchId: string | null;
  assigneeUserId: string;
  assigneeEmployeeId: string | null;
  assigneeName: string;
  dueAt: string | null;
  status: RestaurantTaskStatus;
  createdBy: string;
  createdByName: string;
  reviewedBy: string | null;
  reviewNote: string | null;
  submittedAt: string | null;
  reviewedAt: string | null;
  evidenceCount: number;
  createdAt: string;
}

export interface RestaurantTaskEvidence {
  id: string;
  taskId: string;
  fileName: string;
  mimeType: string;
  dataUrl: string;
  uploadedAt: string;
}

export interface RestaurantTaskEmployee {
  employeeId: string;
  userId: string;
  name: string;
  branchId: string | null;
}

export class RestaurantTaskService {
  private db = DatabaseManager.getInstance();
  private branchAccess = new BranchAccessService();
  private audit = new RestaurantAuditIntegrityService();

  private require(permission: string) {
    ModuleRegistryService.assertModuleEnabled('restaurant');
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, permission);
    return actor;
  }

  public getEmployees(): RestaurantTaskEmployee[] {
    const actor = this.require('restaurant.tasks.manage');
    const scope = this.branchAccess.sqlScope('e.branch_id', undefined, actor);
    return this.db.query<any>(
      `SELECT e.id AS employeeId, e.user_id AS userId, e.full_name AS name, e.branch_id AS branchId
       FROM employees e
       JOIN users u ON u.id = e.user_id
       WHERE e.is_active = 1 AND e.user_id IS NOT NULL AND ${scope.clause}
       ORDER BY e.full_name`,
      scope.params
    );
  }

  public getTasks(): RestaurantTask[] {
    ModuleRegistryService.assertModuleEnabled('restaurant');
    const actor = AuthService.requireAuth();
    const canManage = PermissionService.can(actor, 'restaurant.tasks.manage');
    const canSubmit = PermissionService.can(actor, 'restaurant.tasks.submit');
    if (!canManage && !canSubmit) PermissionService.require(actor, 'restaurant.tasks.view');
    const scope = this.branchAccess.sqlScope('t.branch_id', undefined, actor);
    const clauses = [scope.clause];
    const params: unknown[] = [...scope.params];
    if (!canManage) {
      clauses.push('t.assignee_user_id = ?');
      params.push(actor.id);
    }
    return this.db.query<any>(
      `SELECT t.id, t.task_number AS taskNumber, t.title, t.description, t.branch_id AS branchId,
              t.assignee_user_id AS assigneeUserId, t.assignee_employee_id AS assigneeEmployeeId,
              COALESCE(e.full_name, u.full_name) AS assigneeName, t.due_at AS dueAt, t.status,
              t.created_by AS createdBy, creator.full_name AS createdByName,
              t.reviewed_by AS reviewedBy, t.review_note AS reviewNote, t.submitted_at AS submittedAt,
              t.reviewed_at AS reviewedAt, t.created_at AS createdAt,
              (SELECT COUNT(*) FROM restaurant_task_evidence ev WHERE ev.task_id = t.id) AS evidenceCount
       FROM restaurant_tasks t
       LEFT JOIN employees e ON e.id = t.assignee_employee_id
       JOIN users u ON u.id = t.assignee_user_id
       JOIN users creator ON creator.id = t.created_by
       WHERE ${clauses.join(' AND ')}
       ORDER BY CASE WHEN t.due_at IS NOT NULL AND t.due_at < datetime('now') THEN 0 ELSE 1 END,
                t.due_at, t.created_at DESC`,
      params
    );
  }

  public createTask(input: {
    title: string;
    description?: string;
    branchId?: string | null;
    assigneeEmployeeId: string;
    dueAt?: string | null;
  }): RestaurantTask {
    const actor = this.require('restaurant.tasks.manage');
    const title = input.title.trim();
    if (!title) throw new Error('عنوان المهمة مطلوب.');
    if (input.dueAt && !Number.isFinite(Date.parse(input.dueAt))) throw new Error('موعد التسليم غير صالح.');
    const employee = this.db.query<{ userId: string; branchId: string | null; name: string }>(
      `SELECT user_id AS userId, branch_id AS branchId, full_name AS name
       FROM employees WHERE id = ? AND is_active = 1`,
      [input.assigneeEmployeeId]
    )[0];
    if (!employee?.userId) throw new Error('الموظف غير نشط أو لا يملك حساب مستخدم.');
    const branchId = input.branchId ?? employee.branchId;
    if (branchId) this.branchAccess.requireBranchAccess(branchId, actor);
    if (employee.branchId && branchId && employee.branchId !== branchId) {
      throw new Error('لا يمكن إسناد المهمة إلى موظف من فرع مختلف.');
    }

    const taskId = `rtk_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    this.db.executeTransaction((db) => {
      const taskNumber = db.nextNumber('RTK');
      db.run(
        `INSERT INTO restaurant_tasks
           (id, task_number, title, description, branch_id, assignee_user_id, assignee_employee_id, due_at, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [taskId, taskNumber, title, input.description?.trim() || null, branchId, employee.userId,
          input.assigneeEmployeeId, input.dueAt || null, actor.id]
      );
    });
    const created = this.getTasks().find((task) => task.id === taskId);
    if (!created) throw new Error('تم إنشاء المهمة لكن تعذر تحميلها.');
    this.audit.record({
      actor,
      action: 'إنشاء مهمة مطعم',
      recordId: taskId,
      newValues: {
        taskNumber: created.taskNumber, title, branchId, assigneeUserId: employee.userId,
        assigneeEmployeeId: input.assigneeEmployeeId, dueAt: input.dueAt || null,
      },
    });
    return created;
  }

  public addEvidence(taskId: string, input: { fileName: string; mimeType: string; dataUrl: string }): RestaurantTaskEvidence {
    const actor = this.require('restaurant.tasks.submit');
    const task = this.getTaskForAssignee(taskId, actor.id);
    if (task.status !== 'ASSIGNED' && task.status !== 'REJECTED') throw new Error('لا يمكن إرفاق دليل لهذه المهمة في حالتها الحالية.');
    if (!ALLOWED_EVIDENCE_TYPES.has(input.mimeType)) throw new Error('نوع الملف غير مدعوم. ارفع صورة أو ملف PDF.');
    if (!input.dataUrl.startsWith(`data:${input.mimeType};base64,`)) throw new Error('محتوى الملف غير صالح.');
    const encoded = input.dataUrl.split(',')[1] ?? '';
    if (!encoded || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encoded)) {
      throw new Error('محتوى الملف غير صالح.');
    }
    const padding = encoded.endsWith('==') ? 2 : encoded.endsWith('=') ? 1 : 0;
    const bytes = (encoded.length / 4) * 3 - padding;
    if (!encoded || bytes > MAX_EVIDENCE_BYTES) throw new Error('حجم الدليل يتجاوز 2 ميجابايت.');
    const fileName = input.fileName.trim().slice(0, 180);
    if (!fileName) throw new Error('اسم الملف مطلوب.');
    const evidenceId = `rte_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    this.db.run(
      `INSERT INTO restaurant_task_evidence (id, task_id, file_name, mime_type, data_url, uploaded_by)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [evidenceId, taskId, fileName, input.mimeType, input.dataUrl, actor.id]
    );
    this.audit.record({
      actor, action: 'إرفاق دليل لمهمة مطعم', recordId: taskId,
      newValues: { evidenceId, fileName, mimeType: input.mimeType },
    });
    return this.getEvidence(taskId).find((item) => item.id === evidenceId)!;
  }

  public submitTask(taskId: string): RestaurantTask {
    const actor = this.require('restaurant.tasks.submit');
    const before = this.getTaskForAssignee(taskId, actor.id);
    if (before.status !== 'ASSIGNED' && before.status !== 'REJECTED') throw new Error('لا يمكن إرسال المهمة في حالتها الحالية.');
    if (before.evidenceCount < 1) throw new Error('أرفق صورة أو دليلاً قبل إرسال المهمة للمراجعة.');
    this.db.run(
      `UPDATE restaurant_tasks SET status = 'SUBMITTED', submitted_at = CURRENT_TIMESTAMP,
         reviewed_by = NULL, reviewed_at = NULL, review_note = NULL, updated_at = CURRENT_TIMESTAMP
       WHERE id = ? AND assignee_user_id = ?`,
      [taskId, actor.id]
    );
    const updated = this.getTaskForAssignee(taskId, actor.id);
    this.audit.record({
      actor, action: 'إرسال مهمة مطعم للمراجعة', recordId: taskId,
      oldValues: { status: before.status },
      newValues: { status: updated.status, evidenceCount: updated.evidenceCount },
    });
    return updated;
  }

  public reviewTask(taskId: string, decision: 'APPROVED' | 'REJECTED', note?: string): RestaurantTask {
    const actor = this.require('restaurant.tasks.manage');
    const before = this.getTaskForManager(taskId, actor);
    if (before.status !== 'SUBMITTED') throw new Error('يمكن مراجعة المهام المرسلة فقط.');
    if (decision === 'REJECTED' && !note?.trim()) throw new Error('اكتب سبب رفض الدليل.');
    this.db.run(
      `UPDATE restaurant_tasks SET status = ?, reviewed_by = ?, reviewed_at = CURRENT_TIMESTAMP,
         review_note = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'SUBMITTED'`,
      [decision, actor.id, note?.trim() || null, taskId]
    );
    const updated = this.getTaskForManager(taskId, actor);
    this.audit.record({
      actor, action: decision === 'APPROVED' ? 'اعتماد إنجاز مهمة مطعم' : 'رفض إنجاز مهمة مطعم',
      recordId: taskId,
      oldValues: { status: before.status, reviewNote: before.reviewNote },
      newValues: { status: updated.status, reviewNote: updated.reviewNote, reviewedBy: actor.id },
    });
    return updated;
  }

  public getEvidence(taskId: string): RestaurantTaskEvidence[] {
    const actor = AuthService.requireAuth();
    const task = this.getTasks().find((item) => item.id === taskId);
    if (!task) throw new Error('المهمة غير موجودة أو خارج نطاق صلاحيتك.');
    if (!PermissionService.can(actor, 'restaurant.tasks.manage') && task.assigneeUserId !== actor.id) {
      throw new Error('غير مصرح بعرض أدلة هذه المهمة.');
    }
    return this.db.query<any>(
      `SELECT id, task_id AS taskId, file_name AS fileName, mime_type AS mimeType,
              data_url AS dataUrl, uploaded_at AS uploadedAt
       FROM restaurant_task_evidence WHERE task_id = ? ORDER BY uploaded_at`,
      [taskId]
    );
  }

  private getTaskForAssignee(taskId: string, userId: string): RestaurantTask {
    const task = this.getTasks().find((item) => item.id === taskId);
    if (!task || task.assigneeUserId !== userId) {
      throw new Error('المهمة غير موجودة أو خارج نطاق صلاحيتك.');
    }
    return task;
  }

  private getTaskForManager(taskId: string, actor: ReturnType<typeof AuthService.requireAuth>): RestaurantTask {
    const task = this.getTasks().find((item) => item.id === taskId);
    if (!task) throw new Error('المهمة غير موجودة أو خارج نطاق الفرع.');
    if (task.branchId) this.branchAccess.requireBranchAccess(task.branchId, actor);
    return task;
  }
}
