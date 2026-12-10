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

export type RestaurantTaskPriority = 'LOW' | 'NORMAL' | 'HIGH' | 'URGENT';
export const RESTAURANT_TASK_PRIORITIES: RestaurantTaskPriority[] = ['LOW', 'NORMAL', 'HIGH', 'URGENT'];
export const RESTAURANT_TASK_CATEGORIES = [
  { id: 'GENERAL', label: 'عام' },
  { id: 'TABLE_CLEANING', label: 'تنظيف الطاولات' },
  { id: 'STATION_PREP', label: 'تحضير المحطة' },
  { id: 'FRIDGE_COUNT', label: 'جرد الثلاجات' },
  { id: 'SUPPLIER_ORDER', label: 'تجهيز طلبات الموردين' },
  { id: 'KITCHEN_CLEANING', label: 'تنظيف المطبخ' },
  { id: 'TEMPERATURE_CHECK', label: 'فحص درجات الحرارة' },
  { id: 'RECEIVING', label: 'استلام الخامات' },
  { id: 'BEVERAGE_REFILL', label: 'إعادة تعبئة محطة المشروبات' },
] as const;
const CATEGORY_IDS: Set<string> = new Set(RESTAURANT_TASK_CATEGORIES.map((c) => c.id));

export interface RestaurantChecklistItem { text: string; done: boolean }
export type RestaurantTaskRecurrence = 'NONE' | 'DAILY';

export interface RestaurantTask {
  checklist: RestaurantChecklistItem[];
  recurrence: RestaurantTaskRecurrence;
  seriesId: string | null;
  priority: RestaurantTaskPriority;
  category: string;
  area: string | null;
  instructions: string | null;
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

function parseChecklist(raw: unknown): RestaurantChecklistItem[] {
  try {
    const parsed = JSON.parse(typeof raw === 'string' ? raw : '[]');
    return Array.isArray(parsed)
      ? parsed.filter((i) => i && typeof i.text === 'string').map((i) => ({ text: i.text, done: Boolean(i.done) }))
      : [];
  } catch { return []; }
}

function normalizeChecklist(items?: string[]): RestaurantChecklistItem[] {
  const seen = new Set<string>();
  const result: RestaurantChecklistItem[] = [];
  for (const raw of items ?? []) {
    const text = String(raw).trim().slice(0, 200);
    if (text && !seen.has(text)) { seen.add(text); result.push({ text, done: false }); }
  }
  if (result.length > 30) throw new Error('الحد الأقصى 30 بندًا في قائمة المراجعة.');
  return result;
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
              t.priority, t.category, t.area, t.instructions, t.checklist_json AS checklistJson,
              t.recurrence, t.series_id AS seriesId,
              (SELECT COUNT(*) FROM restaurant_task_evidence ev WHERE ev.task_id = t.id) AS evidenceCount
       FROM restaurant_tasks t
       LEFT JOIN employees e ON e.id = t.assignee_employee_id
       JOIN users u ON u.id = t.assignee_user_id
       JOIN users creator ON creator.id = t.created_by
       WHERE ${clauses.join(' AND ')}
       ORDER BY CASE WHEN t.due_at IS NOT NULL AND t.due_at < datetime('now') THEN 0 ELSE 1 END,
                CASE t.priority WHEN 'URGENT' THEN 0 WHEN 'HIGH' THEN 1 WHEN 'NORMAL' THEN 2 ELSE 3 END,
                t.due_at, t.created_at DESC`,
      params
    ).map((row: any) => {
      const { checklistJson, ...rest } = row;
      return { ...rest, checklist: parseChecklist(checklistJson) } as RestaurantTask;
    });
  }

  /** Manager edit of a task that is not yet submitted/closed. */
  public updateTask(taskId: string, patch: {
    title?: string; description?: string | null; dueAt?: string | null; priority?: RestaurantTaskPriority;
    category?: string; area?: string | null; instructions?: string | null; checklist?: string[];
  }): RestaurantTask {
    const actor = this.require('restaurant.tasks.manage');
    const before = this.getTaskForManager(taskId, actor);
    if (before.status !== 'ASSIGNED' && before.status !== 'REJECTED') throw new Error('يمكن تعديل المهام المسندة أو المرفوضة فقط.');
    const title = (patch.title ?? before.title).trim();
    if (!title) throw new Error('عنوان المهمة مطلوب.');
    const priority = patch.priority ?? before.priority;
    if (!RESTAURANT_TASK_PRIORITIES.includes(priority)) throw new Error('أولوية المهمة غير صالحة.');
    const category = patch.category ?? before.category;
    if (!CATEGORY_IDS.has(category)) throw new Error('فئة المهمة غير صالحة.');
    if (patch.dueAt && !Number.isFinite(Date.parse(patch.dueAt))) throw new Error('موعد التسليم غير صالح.');
    const dueAt = patch.dueAt === undefined ? before.dueAt : patch.dueAt || null;
    const checklist = patch.checklist === undefined
      ? before.checklist
      : normalizeChecklist(patch.checklist).map((item) => ({ ...item, done: before.checklist.find((b) => b.text === item.text)?.done ?? false }));
    this.db.run(
      `UPDATE restaurant_tasks SET title = ?, description = ?, due_at = ?, priority = ?, category = ?, area = ?,
         instructions = ?, checklist_json = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [title, patch.description === undefined ? before.description : patch.description?.trim() || null, dueAt, priority, category,
        patch.area === undefined ? before.area : patch.area?.trim().slice(0, 80) || null,
        patch.instructions === undefined ? before.instructions : patch.instructions?.trim().slice(0, 2000) || null,
        JSON.stringify(checklist), taskId]
    );
    const updated = this.getTaskForManager(taskId, actor);
    this.audit.record({
      actor, action: 'تعديل مهمة مطعم', recordId: taskId,
      oldValues: { title: before.title, dueAt: before.dueAt, priority: before.priority },
      newValues: { title: updated.title, dueAt: updated.dueAt, priority: updated.priority },
    });
    return updated;
  }

  /** Cancels a task; cancelling a recurring task also stops its future occurrences. */
  public cancelTask(taskId: string, note?: string): RestaurantTask {
    const actor = this.require('restaurant.tasks.manage');
    const before = this.getTaskForManager(taskId, actor);
    if (before.status === 'APPROVED' || before.status === 'CANCELLED') throw new Error('لا يمكن إلغاء مهمة معتمدة أو ملغاة.');
    if (!note?.trim()) throw new Error('اكتب سبب الإلغاء.');
    this.db.run(
      `UPDATE restaurant_tasks SET status = 'CANCELLED', review_note = ?, reviewed_by = ?, reviewed_at = CURRENT_TIMESTAMP,
         recurrence = 'NONE', updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [note.trim(), actor.id, taskId]
    );
    const updated = this.getTaskForManager(taskId, actor);
    this.audit.record({
      actor, action: 'إلغاء مهمة مطعم', recordId: taskId,
      oldValues: { status: before.status }, newValues: { status: 'CANCELLED', reason: note.trim(), seriesStopped: before.recurrence === 'DAILY' },
    });
    return updated;
  }

  /** The assignee ticks/unticks a checklist item while the task is still open. */
  public setChecklistItem(taskId: string, index: number, done: boolean): RestaurantTask {
    const actor = this.require('restaurant.tasks.submit');
    const task = this.getTaskForAssignee(taskId, actor.id);
    if (task.status !== 'ASSIGNED' && task.status !== 'REJECTED') throw new Error('لا يمكن تعديل القائمة في حالة المهمة الحالية.');
    if (!Number.isInteger(index) || index < 0 || index >= task.checklist.length) throw new Error('بند القائمة غير موجود.');
    const checklist = task.checklist.map((item, i) => (i === index ? { ...item, done: Boolean(done) } : item));
    this.db.run('UPDATE restaurant_tasks SET checklist_json = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND assignee_user_id = ?',
      [JSON.stringify(checklist), taskId, actor.id]);
    return this.getTaskForAssignee(taskId, actor.id);
  }

  /**
   * Creates today's occurrence for every daily series whose latest task is dated before today.
   * Idempotent: a series already holding a task for today (or later) is skipped.
   */
  public generateRecurringTasks(today: string = new Date().toISOString().slice(0, 10)): number {
    const actor = this.require('restaurant.tasks.manage');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(today)) throw new Error('التاريخ غير صالح.');
    const scope = this.branchAccess.sqlScope('t.branch_id', undefined, actor);
    const latest = this.db.query<any>(
      `SELECT t.* FROM restaurant_tasks t
       WHERE t.recurrence = 'DAILY' AND t.series_id IS NOT NULL AND ${scope.clause}
         AND t.due_at = (SELECT MAX(x.due_at) FROM restaurant_tasks x WHERE x.series_id = t.series_id)
         AND substr(t.due_at, 1, 10) < ?`,
      [...scope.params, today]
    );
    let created = 0;
    for (const row of latest) {
      const employee = this.db.query<{ isActive: number }>('SELECT is_active AS isActive FROM employees WHERE id = ?', [row.assignee_employee_id])[0];
      if (!employee?.isActive) continue;
      const dueAt = `${today}${String(row.due_at).slice(10)}`;
      const checklist = parseChecklist(row.checklist_json).map((item) => ({ ...item, done: false }));
      const id = `rtk_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
      this.db.executeTransaction((db) => {
        db.run(
          `INSERT INTO restaurant_tasks
             (id, task_number, title, description, branch_id, assignee_user_id, assignee_employee_id, due_at, created_by,
              priority, category, area, instructions, checklist_json, recurrence, series_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'DAILY', ?)`,
          [id, db.nextNumber('RTK'), row.title, row.description, row.branch_id, row.assignee_user_id, row.assignee_employee_id,
            dueAt, row.created_by, row.priority, row.category, row.area, row.instructions, JSON.stringify(checklist), row.series_id]
        );
      });
      this.audit.record({ actor, action: 'توليد مهمة مطعم متكررة', recordId: id, newValues: { seriesId: row.series_id, dueAt } });
      created += 1;
    }
    return created;
  }

  public createTask(input: {
    title: string;
    description?: string;
    branchId?: string | null;
    assigneeEmployeeId: string;
    dueAt?: string | null;
    priority?: RestaurantTaskPriority;
    category?: string;
    area?: string | null;
    instructions?: string | null;
    checklist?: string[];
    recurrence?: RestaurantTaskRecurrence;
  }): RestaurantTask {
    const actor = this.require('restaurant.tasks.manage');
    const title = input.title.trim();
    if (!title) throw new Error('عنوان المهمة مطلوب.');
    if (input.dueAt && !Number.isFinite(Date.parse(input.dueAt))) throw new Error('موعد التسليم غير صالح.');
    const priority = input.priority ?? 'NORMAL';
    if (!RESTAURANT_TASK_PRIORITIES.includes(priority)) throw new Error('أولوية المهمة غير صالحة.');
    const category = input.category ?? 'GENERAL';
    if (!CATEGORY_IDS.has(category)) throw new Error('فئة المهمة غير صالحة.');
    const area = input.area?.trim().slice(0, 80) || null;
    const instructions = input.instructions?.trim().slice(0, 2000) || null;
    const checklist = normalizeChecklist(input.checklist);
    const recurrence = input.recurrence ?? 'NONE';
    if (recurrence !== 'NONE' && recurrence !== 'DAILY') throw new Error('نوع التكرار غير صالح.');
    if (recurrence === 'DAILY' && !input.dueAt) throw new Error('المهمة المتكررة تحتاج موعد تسليم لتحديد وقتها اليومي.');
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
           (id, task_number, title, description, branch_id, assignee_user_id, assignee_employee_id, due_at, created_by,
            priority, category, area, instructions, checklist_json, recurrence, series_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [taskId, taskNumber, title, input.description?.trim() || null, branchId, employee.userId,
          input.assigneeEmployeeId, input.dueAt || null, actor.id, priority, category, area, instructions,
          JSON.stringify(checklist), recurrence, recurrence === 'DAILY' ? taskId : null]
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
        priority, category, area,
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
    if (before.checklist.some((item) => !item.done)) throw new Error('أكمل بنود قائمة المراجعة قبل الإرسال.');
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
