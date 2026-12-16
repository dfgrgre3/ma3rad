import { v4 as uuidv4 } from 'uuid';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { BranchAccessService } from '../auth/BranchAccessService';
import { ModuleRegistryService } from '../config/ModuleRegistryService';
import { PermissionService } from '../auth/PermissionService';
import { RestaurantAuditIntegrityService } from './RestaurantAuditIntegrityService';
import { NotificationService } from '../notifications/NotificationService';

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
export type RestaurantTaskRecurrence = 'NONE' | 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'SEASONAL';
export const RESTAURANT_TASK_RECURRENCES: RestaurantTaskRecurrence[] = ['NONE', 'DAILY', 'WEEKLY', 'MONTHLY', 'SEASONAL'];
export const RESTAURANT_TASK_RECURRENCE_LABELS: Record<RestaurantTaskRecurrence, string> = {
  NONE: 'مرة واحدة', DAILY: 'يوميًا', WEEKLY: 'أسبوعيًا', MONTHLY: 'شهريًا', SEASONAL: 'موسميًا (ربع سنوي)',
};

export interface RestaurantTaskTemplate {
  id: string;
  label: string;
  category: string;
  area: string | null;
  recurrence: RestaurantTaskRecurrence;
  priority: RestaurantTaskPriority;
  requiredEvidenceCount: number;
  instructions: string;
  checklist: string[];
}

/** Built-in per-department task templates (opening/closing checklists and recurring routines). */
export const RESTAURANT_TASK_TEMPLATES: RestaurantTaskTemplate[] = [
  {
    id: 'OPENING', label: 'فتح المطعم', category: 'GENERAL', area: 'الافتتاح', recurrence: 'DAILY', priority: 'HIGH', requiredEvidenceCount: 1,
    instructions: 'صورة لمحطة التحضير جاهزة قبل الفتح مع قراءة حرارة الثلاجات.',
    checklist: ['تشغيل المعدات والثلاجات وفحص الحرارة', 'تجهيز محطات التحضير والبار', 'مراجعة حجوزات اليوم', 'فتح وردية الكاشير', 'تصوير جاهزية الصالة'],
  },
  {
    id: 'CLOSING', label: 'إغلاق المطعم', category: 'KITCHEN_CLEANING', area: 'الإغلاق', recurrence: 'DAILY', priority: 'HIGH', requiredEvidenceCount: 1,
    instructions: 'صورة للمطبخ نظيفاً بعد الإغلاق وتقرير فروق النقدية إن وجدت.',
    checklist: ['إيقاف المعدات وإطفاء النار', 'تنظيف المحطات والأرضيات', 'تخزين الخامات بدرجات حرارة سليمة', 'إغلاق الورديات ومطابقة النقدية', 'تأمين الأبواب والمخازن'],
  },
  {
    id: 'TEMPERATURE_DAILY', label: 'فحص درجات الحرارة اليومي', category: 'TEMPERATURE_CHECK', area: 'الثلاجات', recurrence: 'DAILY', priority: 'NORMAL', requiredEvidenceCount: 1,
    instructions: 'صورة لقراءات الحرارة لكل ثلاجة خلال الفترة الآمنة.',
    checklist: ['قراءة حرارة كل ثلاجة', 'تسجيل أي انحراف ومعالجته', 'تصوير لوحة القراءات'],
  },
  {
    id: 'FRIDGE_WEEKLY', label: 'جرد وتنظيف الثلاجات الأسبوعي', category: 'FRIDGE_COUNT', area: 'المخزون البارد', recurrence: 'WEEKLY', priority: 'NORMAL', requiredEvidenceCount: 2,
    instructions: 'صور الدفعات منتهية الصلاحية بعد فرزها وقائمة الجرد.',
    checklist: ['جرد كل الدفعات وتواريخ الصلاحية', 'فرز المنتهي والقريب من الانتهاء', 'تنظيف الثلاجات من الداخل', 'تصوير قائمة الجرد'],
  },
  {
    id: 'TABLE_CLEANING', label: 'تنظيف الطاولات والصالة', category: 'TABLE_CLEANING', area: 'الصالة', recurrence: 'DAILY', priority: 'NORMAL', requiredEvidenceCount: 1,
    instructions: 'صورة للصالة بعد التنظيف الشامل.',
    checklist: ['تنظيف كل الطاولات والكراسي', 'تعقيم الأسطح', 'فحص أدوات المائدة المكسورة', 'تصوير الصالة'],
  },
  {
    id: 'STATION_PREP', label: 'تحضير المحطة اليومي', category: 'STATION_PREP', area: 'المطبخ', recurrence: 'DAILY', priority: 'NORMAL', requiredEvidenceCount: 1,
    instructions: 'صورة للمحطة مجهزة بمكونات اليوم قبل الذروة.',
    checklist: ['تجهيز مكونات اليوم حسب خطة التحضير', 'فحص تواريخ صلاحية المكونات', 'تصوير المحطة جاهزة'],
  },
  {
    id: 'RECEIVING', label: 'استلام خامات مورد', category: 'RECEIVING', area: 'المخزن', recurrence: 'NONE', priority: 'HIGH', requiredEvidenceCount: 2,
    instructions: 'صورة لفاتورة المورد مطابقة للكميات المستلمة مع فحص الجودة والحرارة.',
    checklist: ['مطابقة الكميات مع أمر الشراء', 'فحص الجودة والحرارة', 'تصوير الفاتورة والبضاعة', 'تسجيل أي نقص أو تالف'],
  },
  {
    id: 'MONTHLY_INVENTORY', label: 'الجرد الشهري الشامل', category: 'GENERAL', area: 'المخزن', recurrence: 'MONTHLY', priority: 'HIGH', requiredEvidenceCount: 2,
    instructions: 'صورة لمحضر الجرد النهائي وفروقاته.',
    checklist: ['جرد كل الأصناف بالمخزن', 'تسجيل الفروقات وأسبابها', 'تصوير محضر الجرد', 'اعتماد الفروق من المدير'],
  },
  {
    id: 'SEASONAL_MENU', label: 'مراجعة المنيو والأسعار الموسمية', category: 'GENERAL', area: 'المنيو', recurrence: 'SEASONAL', priority: 'NORMAL', requiredEvidenceCount: 1,
    instructions: 'صورة أو مستند لنتائج المراجعة (أصناف راكدة / أسعار المكونات).',
    checklist: ['تحليل الأصناف الأبطأ والأكثر هالكاً', 'مراجعة أسعار المكونات الموسمية', 'اقتراح تعديلات المنيو', 'تصوير ملخص المراجعة'],
  },
];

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
  /** Substitute (delegate) employee who takes over when the task is escalated overdue. */
  delegateEmployeeId: string | null;
  delegateName: string | null;
  /** Linked operation-shift instance (when the task belongs to a specific shift). */
  operationShiftId: string | null;
  /** Minimum evidence attachments required before submission. */
  requiredEvidenceCount: number;
  /** Weekday mask (0=Sunday..6=Saturday) for WEEKLY recurrence; null = due weekday. */
  recurrenceDays: number[] | null;
  escalatedAt: string | null;
  createdAt: string;
}

export interface RestaurantTaskReportRow {
  key: string;
  label: string;
  assigned: number;
  approved: number;
  rejected: number;
  cancelled: number;
  submitted: number;
  openOverdue: number;
  completionPct: number;
  onTimeApprovedPct: number | null;
}

export interface RestaurantTaskHistoryEntry {
  id: string;
  action: string;
  userName: string;
  createdAt: string;
  oldValues: Record<string, unknown> | null;
  newValues: Record<string, unknown> | null;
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
              t.delegate_employee_id AS delegateEmployeeId, de.full_name AS delegateName,
              t.operation_shift_id AS operationShiftId,
              COALESCE(t.required_evidence_count, 1) AS requiredEvidenceCount,
              t.recurrence_days AS recurrenceDaysJson, t.escalated_at AS escalatedAt,
              (SELECT COUNT(*) FROM restaurant_task_evidence ev WHERE ev.task_id = t.id) AS evidenceCount
       FROM restaurant_tasks t
       LEFT JOIN employees e ON e.id = t.assignee_employee_id
       LEFT JOIN employees de ON de.id = t.delegate_employee_id
       JOIN users u ON u.id = t.assignee_user_id
       JOIN users creator ON creator.id = t.created_by
       WHERE ${clauses.join(' AND ')}
       ORDER BY CASE WHEN t.due_at IS NOT NULL AND t.due_at < datetime('now') THEN 0 ELSE 1 END,
                CASE t.priority WHEN 'URGENT' THEN 0 WHEN 'HIGH' THEN 1 WHEN 'NORMAL' THEN 2 ELSE 3 END,
                t.due_at, t.created_at DESC`,
      params
    ).map((row: any) => {
      const { checklistJson, recurrenceDaysJson, ...rest } = row;
      let recurrenceDays: number[] | null = null;
      try {
        const parsed = recurrenceDaysJson ? JSON.parse(recurrenceDaysJson) : null;
        if (Array.isArray(parsed)) recurrenceDays = parsed.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6);
      } catch { recurrenceDays = null; }
      return { ...rest, checklist: parseChecklist(checklistJson), recurrenceDays } as RestaurantTask;
    });
  }

  /** Validates an optional delegate/shift link and returns the column values to store. */
  private resolveTaskLinks(input: { delegateEmployeeId?: string | null; assigneeEmployeeId?: string; operationShiftId?: string | null; branchId?: string | null }): { delegateEmployeeId: string | null; operationShiftId: string | null } {
    let delegateEmployeeId: string | null = null;
    if (input.delegateEmployeeId) {
      if (input.assigneeEmployeeId && input.delegateEmployeeId === input.assigneeEmployeeId) throw new Error('البديل لا يمكن أن يكون الموظف المسند نفسه.');
      const delegate = this.db.query<{ branchId: string | null }>(
        `SELECT branch_id AS branchId FROM employees WHERE id = ? AND is_active = 1 AND user_id IS NOT NULL`, [input.delegateEmployeeId],
      )[0];
      if (!delegate) throw new Error('الموظف البديل غير نشط أو لا يملك حساب مستخدم.');
      if (delegate.branchId && input.branchId && delegate.branchId !== input.branchId) throw new Error('الموظف البديل من فرع مختلف عن المهمة.');
      delegateEmployeeId = input.delegateEmployeeId;
    }
    let operationShiftId: string | null = null;
    if (input.operationShiftId) {
      const shift = this.db.query<{ branchId: string | null }>(
        `SELECT branch_id AS branchId FROM operation_shifts WHERE id = ?`, [input.operationShiftId],
      )[0];
      if (!shift) throw new Error('وردية التشغيل المرتبطة غير موجودة.');
      if (shift.branchId && input.branchId && shift.branchId !== input.branchId) throw new Error('وردية التشغيل تتبع فرعاً مختلفاً عن المهمة.');
      operationShiftId = input.operationShiftId;
    }
    return { delegateEmployeeId, operationShiftId };
  }

  /** Manager edit of a task that is not yet submitted/closed. */
  public updateTask(taskId: string, patch: {
    title?: string; description?: string | null; dueAt?: string | null; priority?: RestaurantTaskPriority;
    category?: string; area?: string | null; instructions?: string | null; checklist?: string[];
    delegateEmployeeId?: string | null; operationShiftId?: string | null; requiredEvidenceCount?: number;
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
    if (patch.dueAt === null) throw new Error('موعد تسليم المهمة مطلوب لكل مهمة.');
    if (patch.dueAt && !Number.isFinite(Date.parse(patch.dueAt))) throw new Error('موعد التسليم غير صالح.');
    const dueAt = patch.dueAt === undefined ? before.dueAt : patch.dueAt;
    const links = patch.delegateEmployeeId !== undefined || patch.operationShiftId !== undefined
      ? this.resolveTaskLinks({
          delegateEmployeeId: patch.delegateEmployeeId === undefined ? before.delegateEmployeeId : patch.delegateEmployeeId,
          assigneeEmployeeId: before.assigneeEmployeeId ?? undefined,
          operationShiftId: patch.operationShiftId === undefined ? before.operationShiftId : patch.operationShiftId,
          branchId: before.branchId,
        })
      : { delegateEmployeeId: before.delegateEmployeeId, operationShiftId: before.operationShiftId };
    const requiredEvidenceCount = patch.requiredEvidenceCount === undefined
      ? before.requiredEvidenceCount
      : Math.min(5, Math.max(1, Math.floor(patch.requiredEvidenceCount) || 1));
    const checklist = patch.checklist === undefined
      ? before.checklist
      : normalizeChecklist(patch.checklist).map((item) => ({ ...item, done: before.checklist.find((b) => b.text === item.text)?.done ?? false }));
    this.db.run(
      `UPDATE restaurant_tasks SET title = ?, description = ?, due_at = ?, priority = ?, category = ?, area = ?,
         instructions = ?, checklist_json = ?, delegate_employee_id = ?, operation_shift_id = ?,
         required_evidence_count = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [title, patch.description === undefined ? before.description : patch.description?.trim() || null, dueAt, priority, category,
        patch.area === undefined ? before.area : patch.area?.trim().slice(0, 80) || null,
        patch.instructions === undefined ? before.instructions : patch.instructions?.trim().slice(0, 2000) || null,
        JSON.stringify(checklist), links.delegateEmployeeId, links.operationShiftId, requiredEvidenceCount, taskId]
    );
    const updated = this.getTaskForManager(taskId, actor);
    this.audit.record({
      actor, action: 'تعديل مهمة مطعم', recordId: taskId,
      oldValues: {
        title: before.title, dueAt: before.dueAt, priority: before.priority, category: before.category,
        delegateEmployeeId: before.delegateEmployeeId, operationShiftId: before.operationShiftId,
        requiredEvidenceCount: before.requiredEvidenceCount,
      },
      newValues: {
        title: updated.title, dueAt: updated.dueAt, priority: updated.priority, category: updated.category,
        delegateEmployeeId: updated.delegateEmployeeId, operationShiftId: updated.operationShiftId,
        requiredEvidenceCount: updated.requiredEvidenceCount,
      },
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
      oldValues: { status: before.status }, newValues: { status: 'CANCELLED', reason: note.trim(), seriesStopped: before.recurrence !== 'NONE' },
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
    this.audit.record({
      actor, action: done ? 'تعليم بند قائمة مهمة' : 'إلغاء تعليم بند قائمة مهمة', recordId: taskId,
      newValues: { index, item: task.checklist[index]?.text ?? null, done: Boolean(done) },
    });
    return this.getTaskForAssignee(taskId, actor.id);
  }

  /** Next occurrence datetime (ISO) strictly after `dueIso` for a recurrence, preserving time-of-day. */
  private nextOccurrenceDue(dueIso: string, recurrence: RestaurantTaskRecurrence, recurrenceDays: number[] | null): string | null {
    const base = new Date(dueIso);
    if (!Number.isFinite(base.getTime())) return null;
    const d = new Date(base);
    if (recurrence === 'DAILY') {
      d.setUTCDate(d.getUTCDate() + 1);
    } else if (recurrence === 'WEEKLY') {
      const days = recurrenceDays?.length ? recurrenceDays : [base.getUTCDay()];
      do { d.setUTCDate(d.getUTCDate() + 1); } while (!days.includes(d.getUTCDay()));
    } else if (recurrence === 'MONTHLY' || recurrence === 'SEASONAL') {
      const addMonths = recurrence === 'MONTHLY' ? 1 : 3;
      const day = base.getUTCDate();
      d.setUTCDate(1);
      d.setUTCMonth(d.getUTCMonth() + addMonths);
      const lastDay = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
      d.setUTCDate(Math.min(day, lastDay));
    } else {
      return null;
    }
    return d.toISOString();
  }

  /**
   * Creates today's occurrence for every recurring series (daily/weekly/monthly/seasonal)
   * whose next scheduled date is today. Idempotent: a series already holding a task
   * for that date is skipped. Missed past occurrences are not backfilled.
   */
  public generateRecurringTasks(today: string = new Date().toISOString().slice(0, 10)): number {
    const actor = this.require('restaurant.tasks.manage');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(today)) throw new Error('التاريخ غير صالح.');
    const scope = this.branchAccess.sqlScope('t.branch_id', undefined, actor);
    const latest = this.db.query<any>(
      `SELECT t.* FROM restaurant_tasks t
       WHERE t.recurrence IN ('DAILY','WEEKLY','MONTHLY','SEASONAL') AND t.series_id IS NOT NULL AND ${scope.clause}
         AND t.due_at = (SELECT MAX(x.due_at) FROM restaurant_tasks x WHERE x.series_id = t.series_id)
         AND substr(t.due_at, 1, 10) < ?`,
      [...scope.params, today]
    );
    let created = 0;
    for (const row of latest) {
      const employee = this.db.query<{ isActive: number }>('SELECT is_active AS isActive FROM employees WHERE id = ?', [row.assignee_employee_id])[0];
      if (!employee?.isActive) continue;
      let recurrenceDays: number[] | null = null;
      try { const p = row.recurrence_days ? JSON.parse(row.recurrence_days) : null; if (Array.isArray(p)) recurrenceDays = p; } catch { recurrenceDays = null; }
      let dueAt = this.nextOccurrenceDue(String(row.due_at), row.recurrence, recurrenceDays);
      // Walk forward past missed occurrences until today (or stop if already past today).
      let guard = 0;
      while (dueAt && dueAt.slice(0, 10) < today && guard++ < 400) {
        dueAt = this.nextOccurrenceDue(dueAt, row.recurrence, recurrenceDays);
      }
      if (!dueAt || dueAt.slice(0, 10) !== today) continue;
      const exists = this.db.query<{ n: number }>(
        `SELECT COUNT(*) AS n FROM restaurant_tasks WHERE series_id = ? AND substr(due_at, 1, 10) = ?`,
        [row.series_id, today],
      )[0]?.n ?? 0;
      if (exists > 0) continue;
      const checklist = parseChecklist(row.checklist_json).map((item) => ({ ...item, done: false }));
      const id = `rtk_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
      this.db.executeTransaction((db) => {
        db.run(
          `INSERT INTO restaurant_tasks
             (id, task_number, title, description, branch_id, assignee_user_id, assignee_employee_id, due_at, created_by,
              priority, category, area, instructions, checklist_json, recurrence, series_id,
              delegate_employee_id, required_evidence_count, recurrence_days)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [id, db.nextNumber('RTK'), row.title, row.description, row.branch_id, row.assignee_user_id, row.assignee_employee_id,
            dueAt, row.created_by, row.priority, row.category, row.area, row.instructions, JSON.stringify(checklist), row.recurrence, row.series_id,
            row.delegate_employee_id ?? null, row.required_evidence_count ?? 1, row.recurrence_days ?? null]
        );
      });
      this.audit.record({ actor, action: 'توليد مهمة مطعم متكررة', recordId: id, newValues: { seriesId: row.series_id, dueAt, recurrence: row.recurrence } });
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
    recurrenceDays?: number[] | null;
    delegateEmployeeId?: string | null;
    operationShiftId?: string | null;
    requiredEvidenceCount?: number;
  }): RestaurantTask {
    const actor = this.require('restaurant.tasks.manage');
    const title = input.title.trim();
    if (!title) throw new Error('عنوان المهمة مطلوب.');
    // Every task carries a deadline: no due date, no task (completion condition).
    if (!input.dueAt) throw new Error('موعد تسليم المهمة مطلوب لكل مهمة.');
    if (!Number.isFinite(Date.parse(input.dueAt))) throw new Error('موعد التسليم غير صالح.');
    const priority = input.priority ?? 'NORMAL';
    if (!RESTAURANT_TASK_PRIORITIES.includes(priority)) throw new Error('أولوية المهمة غير صالحة.');
    const category = input.category ?? 'GENERAL';
    if (!CATEGORY_IDS.has(category)) throw new Error('فئة المهمة غير صالحة.');
    const area = input.area?.trim().slice(0, 80) || null;
    const instructions = input.instructions?.trim().slice(0, 2000) || null;
    const checklist = normalizeChecklist(input.checklist);
    const recurrence = input.recurrence ?? 'NONE';
    if (!RESTAURANT_TASK_RECURRENCES.includes(recurrence)) throw new Error('نوع التكرار غير صالح.');
    let recurrenceDays: number[] | null = null;
    if (recurrence === 'WEEKLY') {
      const days = [...new Set((input.recurrenceDays ?? []).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort();
      recurrenceDays = days.length ? days : [new Date(input.dueAt).getUTCDay()];
    }
    const requiredEvidenceCount = Math.min(5, Math.max(1, Math.floor(input.requiredEvidenceCount ?? 1) || 1));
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
    const links = this.resolveTaskLinks({
      delegateEmployeeId: input.delegateEmployeeId ?? null,
      assigneeEmployeeId: input.assigneeEmployeeId,
      operationShiftId: input.operationShiftId ?? null,
      branchId,
    });

    const taskId = `rtk_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    this.db.executeTransaction((db) => {
      const taskNumber = db.nextNumber('RTK');
      db.run(
        `INSERT INTO restaurant_tasks
           (id, task_number, title, description, branch_id, assignee_user_id, assignee_employee_id, due_at, created_by,
            priority, category, area, instructions, checklist_json, recurrence, series_id,
            delegate_employee_id, operation_shift_id, required_evidence_count, recurrence_days)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [taskId, taskNumber, title, input.description?.trim() || null, branchId, employee.userId,
          input.assigneeEmployeeId, input.dueAt, actor.id, priority, category, area, instructions,
          JSON.stringify(checklist), recurrence, recurrence !== 'NONE' ? taskId : null,
          links.delegateEmployeeId, links.operationShiftId, requiredEvidenceCount,
          recurrenceDays ? JSON.stringify(recurrenceDays) : null]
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
    const requiredEvidence = Math.max(1, before.requiredEvidenceCount || 1);
    if (before.evidenceCount < requiredEvidence) {
      throw new Error(requiredEvidence > 1
        ? `يلزم إرفاق ${requiredEvidence} أدلة على الأقل قبل إرسال المهمة للمراجعة (المرفق حالياً ${before.evidenceCount}).`
        : 'أرفق صورة أو دليلاً قبل إرسال المهمة للمراجعة.');
    }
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

  /** Built-in task templates (per department routines incl. opening/closing). */
  public listTemplates(): RestaurantTaskTemplate[] {
    ModuleRegistryService.assertModuleEnabled('restaurant');
    const actor = AuthService.requireAuth();
    const canManage = PermissionService.can(actor, 'restaurant.tasks.manage');
    const canSubmit = PermissionService.can(actor, 'restaurant.tasks.submit');
    if (!canManage && !canSubmit) PermissionService.require(actor, 'restaurant.tasks.view');
    return RESTAURANT_TASK_TEMPLATES;
  }

  /** Creates a task from a built-in template (title/checklist/instructions prefilled). */
  public createFromTemplate(templateId: string, input: {
    assigneeEmployeeId: string; dueAt: string; branchId?: string | null;
    delegateEmployeeId?: string | null; operationShiftId?: string | null; requiredEvidenceCount?: number;
    recurrenceDays?: number[] | null;
  }): RestaurantTask {
    const template = RESTAURANT_TASK_TEMPLATES.find((t) => t.id === templateId);
    if (!template) throw new Error('قالب المهمة غير موجود.');
    return this.createTask({
      title: template.label,
      branchId: input.branchId ?? null,
      assigneeEmployeeId: input.assigneeEmployeeId,
      dueAt: input.dueAt,
      priority: template.priority,
      category: template.category,
      area: template.area,
      instructions: template.instructions,
      checklist: [...template.checklist],
      recurrence: template.recurrence,
      recurrenceDays: input.recurrenceDays ?? null,
      delegateEmployeeId: input.delegateEmployeeId ?? null,
      operationShiftId: input.operationShiftId ?? null,
      requiredEvidenceCount: input.requiredEvidenceCount ?? template.requiredEvidenceCount,
    });
  }

  /** Manager reassignment to another employee (resets checklist progress, fully audited). */
  public reassignTask(taskId: string, employeeId: string, reason?: string): RestaurantTask {
    const actor = this.require('restaurant.tasks.manage');
    const before = this.getTaskForManager(taskId, actor);
    if (before.status !== 'ASSIGNED' && before.status !== 'REJECTED') throw new Error('يمكن إعادة إسناد المهام المفتوحة فقط.');
    const employee = this.db.query<{ userId: string; branchId: string | null; name: string }>(
      `SELECT user_id AS userId, branch_id AS branchId, full_name AS name FROM employees WHERE id = ? AND is_active = 1`, [employeeId],
    )[0];
    if (!employee?.userId) throw new Error('الموظف غير نشط أو لا يملك حساب مستخدم.');
    if (employee.branchId && before.branchId && employee.branchId !== before.branchId) throw new Error('لا يمكن إسناد المهمة إلى موظف من فرع مختلف.');
    const checklist = before.checklist.map((item) => ({ ...item, done: false }));
    this.db.run(
      `UPDATE restaurant_tasks SET assignee_user_id = ?, assignee_employee_id = ?, checklist_json = ?,
         submitted_at = NULL, escalated_at = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [employee.userId, employeeId, JSON.stringify(checklist), taskId],
    );
    this.audit.record({
      actor, action: 'إعادة إسناد مهمة مطعم', recordId: taskId,
      oldValues: { assigneeUserId: before.assigneeUserId, assigneeName: before.assigneeName },
      newValues: { assigneeUserId: employee.userId, assigneeName: employee.name, reason: reason?.trim() || null },
    });
    try {
      new NotificationService().createNotification('SYSTEM', `مهمة جديدة: ${before.title}`, `أُسندت إليك مهمة «${before.title}»${before.dueAt ? ` بموعد ${before.dueAt}` : ''}.`, employee.userId, 'RESTAURANT_TASK', taskId);
    } catch { /* notification is best-effort */ }
    return this.getTaskForManager(taskId, actor);
  }

  /**
   * Escalates every overdue open task once: reassigns to its delegate when one
   * is configured, otherwise notifies the task creator. Idempotent per task.
   */
  public escalateOverdueTasks(): { escalated: number; reassigned: number } {
    const actor = this.require('restaurant.tasks.manage');
    const scope = this.branchAccess.sqlScope('t.branch_id', undefined, actor);
    const overdue = this.db.query<any>(
      `SELECT t.id FROM restaurant_tasks t
       WHERE t.status IN ('ASSIGNED','REJECTED') AND t.due_at IS NOT NULL AND t.due_at < datetime('now')
         AND t.escalated_at IS NULL AND ${scope.clause}`,
      scope.params,
    );
    let escalated = 0;
    let reassigned = 0;
    for (const row of overdue) {
      const task = this.getTaskForManager(row.id, actor);
      this.db.run(`UPDATE restaurant_tasks SET escalated_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [task.id]);
      escalated += 1;
      const delegate = task.delegateEmployeeId ? this.db.query<{ userId: string; name: string }>(
        `SELECT user_id AS userId, full_name AS name FROM employees WHERE id = ? AND is_active = 1 AND user_id IS NOT NULL AND user_id != ?`,
        [task.delegateEmployeeId, task.assigneeUserId],
      )[0] : null;
      if (delegate) {
        const checklist = task.checklist.map((item) => ({ ...item, done: false }));
        this.db.run(
          `UPDATE restaurant_tasks SET assignee_user_id = ?, assignee_employee_id = ?, checklist_json = ?,
             submitted_at = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
          [delegate.userId, task.delegateEmployeeId, JSON.stringify(checklist), task.id],
        );
        this.audit.record({
          actor, action: 'تصعيد مهمة متأخرة إلى البديل', recordId: task.id,
          oldValues: { assigneeUserId: task.assigneeUserId, assigneeName: task.assigneeName, dueAt: task.dueAt },
          newValues: { assigneeUserId: delegate.userId, assigneeName: delegate.name },
        });
        try {
          new NotificationService().createNotification('SYSTEM', `مهمة متأخرة مُصعّدة: ${task.title}`, `صُعّدت إليك المهمة المتأخرة «${task.title}» كبديل عن ${task.assigneeName}.`, delegate.userId, 'RESTAURANT_TASK', task.id);
        } catch { /* best-effort */ }
        reassigned += 1;
      } else {
        this.audit.record({
          actor, action: 'تصعيد مهمة متأخرة بدون بديل', recordId: task.id,
          oldValues: { assigneeUserId: task.assigneeUserId, dueAt: task.dueAt },
          newValues: { notifiedUserId: task.createdBy },
        });
        try {
          new NotificationService().createNotification('SYSTEM', `مهمة متأخرة: ${task.title}`, `تجاوزت المهمة «${task.title}» موعدها (${task.dueAt}) وليس لها بديل مسجل — المسؤول الحالي: ${task.assigneeName}.`, task.createdBy, 'RESTAURANT_TASK', task.id);
        } catch { /* best-effort */ }
      }
    }
    return { escalated, reassigned };
  }

  /** Completion/lateness report by employee and by category (managers). */
  public getTaskReport(dateFrom?: string, dateTo?: string): { byEmployee: RestaurantTaskReportRow[]; byCategory: RestaurantTaskReportRow[] } {
    const actor = this.require('restaurant.tasks.manage');
    const scope = this.branchAccess.sqlScope('t.branch_id', undefined, actor);
    const clauses = [scope.clause];
    const params: unknown[] = [...scope.params];
    if (dateFrom) { clauses.push('date(t.created_at) >= date(?)'); params.push(dateFrom); }
    if (dateTo) { clauses.push('date(t.created_at) <= date(?)'); params.push(dateTo); }
    const agg = (groupBy: string, join: string) => this.db.query<any>(
      `SELECT ${groupBy} AS gkey,
              COUNT(*) AS assigned,
              SUM(CASE WHEN t.status = 'APPROVED' THEN 1 ELSE 0 END) AS approved,
              SUM(CASE WHEN t.status = 'REJECTED' THEN 1 ELSE 0 END) AS rejected,
              SUM(CASE WHEN t.status = 'CANCELLED' THEN 1 ELSE 0 END) AS cancelled,
              SUM(CASE WHEN t.submitted_at IS NOT NULL THEN 1 ELSE 0 END) AS submitted,
              SUM(CASE WHEN t.status IN ('ASSIGNED','REJECTED') AND t.due_at IS NOT NULL AND t.due_at < datetime('now') THEN 1 ELSE 0 END) AS openOverdue,
              SUM(CASE WHEN t.status = 'APPROVED' AND t.submitted_at IS NOT NULL AND t.due_at IS NOT NULL AND t.submitted_at <= t.due_at THEN 1 ELSE 0 END) AS onTimeApproved
       FROM restaurant_tasks t ${join}
       WHERE ${clauses.join(' AND ')}
       GROUP BY gkey ORDER BY assigned DESC`,
      params,
    ).map((r: any) => {
      const assigned = Number(r.assigned) || 0;
      const approved = Number(r.approved) || 0;
      return {
        key: String(r.gkey ?? ''), label: String(r.gkey ?? ''),
        assigned, approved,
        rejected: Number(r.rejected) || 0,
        cancelled: Number(r.cancelled) || 0,
        submitted: Number(r.submitted) || 0,
        openOverdue: Number(r.openOverdue) || 0,
        completionPct: assigned ? Math.round((approved / assigned) * 10000) / 100 : 0,
        onTimeApprovedPct: approved ? Math.round(((Number(r.onTimeApproved) || 0) / approved) * 10000) / 100 : null,
      } as RestaurantTaskReportRow;
    });
    const byEmployee = agg(`COALESCE(e.full_name, u.full_name)`, `LEFT JOIN employees e ON e.id = t.assignee_employee_id JOIN users u ON u.id = t.assignee_user_id`);
    const byCategoryRaw = agg(`t.category`, ``);
    for (const row of byCategoryRaw) row.label = RESTAURANT_TASK_CATEGORIES.find((c) => c.id === row.key)?.label ?? row.key;
    return { byEmployee, byCategory: byCategoryRaw };
  }

  /** Full change history of one task from the tamper-evident audit trail. */
  public getTaskHistory(taskId: string): RestaurantTaskHistoryEntry[] {
    const actor = AuthService.requireAuth();
    const task = this.getTasks().find((t) => t.id === taskId);
    if (!task) throw new Error('المهمة غير موجودة أو خارج نطاق صلاحيتك.');
    if (!PermissionService.can(actor, 'restaurant.tasks.manage') && task.assigneeUserId !== actor.id) {
      throw new Error('غير مصرح بعرض سجل هذه المهمة.');
    }
    const parse = (raw: unknown): Record<string, unknown> | null => {
      try { const v = typeof raw === 'string' ? JSON.parse(raw) : raw; return v && typeof v === 'object' ? v as Record<string, unknown> : null; } catch { return null; }
    };
    return this.db.query<any>(
      `SELECT id, action, user_name AS userName, created_at AS createdAt, old_values AS oldValues, new_values AS newValues
       FROM audit_logs WHERE module = 'RESTAURANT' AND record_id = ? ORDER BY created_at, rowid`,
      [taskId],
    ).map((r: any) => ({
      id: r.id, action: r.action, userName: r.userName, createdAt: r.createdAt,
      oldValues: parse(r.oldValues), newValues: parse(r.newValues),
    }));
  }

  /** Operation shifts a task can be linked to (today or currently open). */
  public listTaskShifts(): Array<{ id: string; label: string }> {
    const actor = this.require('restaurant.tasks.manage');
    try {
      const scope = this.branchAccess.sqlScope('os.branch_id', undefined, actor);
      return this.db.query<any>(
        `SELECT os.id, os.business_date AS businessDate, os.status,
                sd.name AS definitionName
         FROM operation_shifts os
         LEFT JOIN operation_shift_definitions sd ON sd.id = os.definition_id
         WHERE ${scope.clause} AND (date(os.business_date) = date('now') OR os.status = 'OPEN')
         ORDER BY os.business_date DESC LIMIT 20`,
        scope.params,
      ).map((r: any) => ({
        id: r.id,
        label: `${r.definitionName ?? 'وردية'} — ${String(r.businessDate ?? '').slice(0, 10)} (${r.status ?? ''})`,
      }));
    } catch { return []; }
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
