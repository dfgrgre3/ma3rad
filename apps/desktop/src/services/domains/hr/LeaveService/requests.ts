import { v4 as uuidv4 } from 'uuid';
import { PermissionService } from '../../auth/PermissionService';
import type { User } from '../../../../types/auth/identity';
import type {
  CreateLeaveRequestDTO,
  EmployeeLeaveRequest,
  LeaveApprovalStep,
  LeaveStatus,
} from '../../../../types/hr/leave';
import type { LeaveServiceDeps } from './types';
import { assertDate, LEAVE_TYPES } from './utils';
import { employeeDataScope } from './access';
import {
  assertAnnualBalance,
  assertTypeLimits,
} from './balanceRules';
import {
  assertEmploymentPeriod,
  assertNoOverlap,
  assertPayrollPeriodsEditable,
  getChargeableDays,
} from './requestQueries';
import { applyApprovedLeaveAttendance, restoreLeaveAttendance } from './attendanceBridge';

type RequestRow = EmployeeLeaveRequest & {
  workflowStatus?: LeaveStatus;
  approvalStepsJson?: string | null;
};

const defaultApprovalSteps: LeaveApprovalStep[] = [{
  stepOrder: 1,
  roleName: 'المعتمد',
  label: 'مراجعة الطلب',
  status: 'PENDING',
}];

export function hydrateRequest(row: RequestRow): EmployeeLeaveRequest {
  let approvalSteps: LeaveApprovalStep[] | undefined;
  if (row.approvalStepsJson) {
    try {
      approvalSteps = JSON.parse(row.approvalStepsJson) as LeaveApprovalStep[];
    } catch (error) {
      console.error(`Invalid approval steps for leave request ${row.id}`, error);
      throw new Error('تعذر قراءة مراحل اعتماد طلب الإجازة.');
    }
  }
  const { approvalStepsJson: _approvalStepsJson, workflowStatus, ...request } = row;
  return {
    ...request,
    status: workflowStatus ?? row.status,
    approvalSteps,
  };
}

function validateAttachment(input: CreateLeaveRequestDTO): void {
  if (!input.attachmentDataUrl) return;
  if (input.attachmentDataUrl.length > 7_000_100) {
    throw new Error('حجم المرفق يتجاوز الحد الأقصى (5 ميجابايت).');
  }
  const allowedTypes = ['application/pdf', 'image/jpeg', 'image/png'];
  const match = /^data:(application\/pdf|image\/jpeg|image\/png);base64,([A-Za-z0-9+/]+={0,2})$/.exec(input.attachmentDataUrl);
  if (!match || !allowedTypes.includes(match[1])) {
    throw new Error('نوع المرفق غير مدعوم؛ استخدم PDF أو صورة PNG/JPEG.');
  }
  if (input.attachmentMimeType && input.attachmentMimeType !== match[1]) {
    throw new Error('نوع الملف لا يطابق محتوى المرفق.');
  }
  const estimatedBytes = Math.floor(match[2].length * 3 / 4);
  if (estimatedBytes > 5 * 1024 * 1024) {
    throw new Error('حجم المرفق يتجاوز الحد الأقصى (5 ميجابايت).');
  }
  const attachmentName = input.attachmentName;
  const hasControlCharacter = attachmentName
    ? Array.from(attachmentName).some((character) => {
        const code = character.charCodeAt(0);
        return code < 32 || code === 127;
      })
    : false;
  if (!attachmentName?.trim() || attachmentName.length > 255 || /[\\/]/.test(attachmentName) || hasControlCharacter) {
    throw new Error('اسم المرفق غير صالح.');
  }
}

function approvalStepsFor(input: CreateLeaveRequestDTO, days: number): LeaveApprovalStep[] {
  const steps: LeaveApprovalStep[] = [
    {
      stepOrder: 1,
      roleName: 'مشرف القسم',
      label: 'مراجعة توافر البديل وسير العمل',
      status: 'PENDING',
    },
    {
      stepOrder: 2,
      roleName: 'الموارد البشرية',
      label: 'مراجعة الرصيد والسياسة والمستندات',
      status: 'PENDING',
    },
  ];
  if (days >= 5 || input.leaveType === 'UNPAID' || input.leaveTypeCode === 'EXC') {
    steps.push({
      stepOrder: 3,
      roleName: 'الإدارة العليا',
      label: 'اعتماد الإجازات الطويلة أو الاستثنائية',
      status: 'PENDING',
    });
  }
  return steps;
}

function saveDetails(
  db: LeaveServiceDeps['db'],
  requestId: string,
  input: CreateLeaveRequestDTO,
  steps: LeaveApprovalStep[]
): void {
  const existing = db.query<{
    leaveTypeCode: string | null;
    leaveTypeName: string | null;
    substituteEmployeeId: string | null;
    substituteEmployeeName: string | null;
    attachmentName: string | null;
    attachmentMimeType: string | null;
    attachmentDataUrl: string | null;
  }>(
    `SELECT leave_type_code AS leaveTypeCode, leave_type_name AS leaveTypeName,
            substitute_employee_id AS substituteEmployeeId,
            substitute_employee_name AS substituteEmployeeName,
            attachment_name AS attachmentName, attachment_mime_type AS attachmentMimeType,
            attachment_data_url AS attachmentDataUrl
     FROM employee_leave_request_details WHERE request_id = ?`,
    [requestId]
  )[0];
  const hasNewAttachment = input.attachmentDataUrl !== undefined && input.attachmentDataUrl !== null;
  const substituteEmployeeName = input.substituteEmployeeId === undefined
    ? existing?.substituteEmployeeName ?? null
    : input.substituteEmployeeId
      ? db.query<{ name: string }>('SELECT name FROM employees WHERE id = ?', [input.substituteEmployeeId])[0]?.name ?? null
      : null;
  db.run(
    `INSERT INTO employee_leave_request_details (
       request_id, leave_type_code, leave_type_name, substitute_employee_id,
       substitute_employee_name, attachment_name, attachment_mime_type,
       attachment_data_url, approval_steps_json, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(request_id) DO UPDATE SET
       leave_type_code = excluded.leave_type_code,
       leave_type_name = excluded.leave_type_name,
       substitute_employee_id = excluded.substitute_employee_id,
       substitute_employee_name = excluded.substitute_employee_name,
       attachment_name = excluded.attachment_name,
       attachment_mime_type = excluded.attachment_mime_type,
       attachment_data_url = excluded.attachment_data_url,
       approval_steps_json = excluded.approval_steps_json,
       updated_at = excluded.updated_at`,
    [
      requestId,
      input.leaveTypeCode ?? existing?.leaveTypeCode ?? null,
      input.leaveTypeName ?? existing?.leaveTypeName ?? null,
      input.substituteEmployeeId === undefined
        ? existing?.substituteEmployeeId ?? null
        : input.substituteEmployeeId || null,
      substituteEmployeeName,
      hasNewAttachment ? input.attachmentName ?? null : existing?.attachmentName ?? input.attachmentName ?? null,
      hasNewAttachment ? input.attachmentMimeType ?? null : existing?.attachmentMimeType ?? input.attachmentMimeType ?? null,
      hasNewAttachment ? input.attachmentDataUrl : existing?.attachmentDataUrl ?? null,
      JSON.stringify(steps),
      new Date().toISOString(),
    ]
  );
}

function validateRequest(
  deps: LeaveServiceDeps,
  actor: User,
  input: CreateLeaveRequestDTO,
  draft: boolean,
  excludeId?: string
): { branchId: string; leaveType: CreateLeaveRequestDTO['leaveType']; days: number } {
  const { db, branchAccess, departmentAccess } = deps;
  if (!input.employeeId) throw new Error('يجب اختيار الموظف.');
  assertDate(input.startDate, 'تاريخ البداية');
  assertDate(input.endDate, 'تاريخ النهاية');
  if (input.endDate < input.startDate) throw new Error('تاريخ النهاية يجب أن يكون بعد تاريخ البداية.');
  validateAttachment(input);

  const leaveType = input.leaveType || 'ANNUAL';
  if (!LEAVE_TYPES.includes(leaveType)) throw new Error('نوع الإجازة غير صالح.');

  const employee = db.query<{ branchId: string | null; isActive: number | null }>(
    `SELECT branch_id AS branchId, is_active AS isActive FROM employees WHERE id = ?`,
    [input.employeeId]
  )[0];
  if (!employee) throw new Error('الموظف المحدد غير موجود.');
  if (employee.isActive === 0) throw new Error('لا يمكن تسجيل إجازة لموظف غير نشط.');
  if (!employee.branchId) throw new Error('الموظف غير مرتبط بفرع.');
  branchAccess.requireBranchAccess(employee.branchId, actor);
  departmentAccess.requireEmployeeAccess(input.employeeId, actor);
  if (input.substituteEmployeeId) {
    const substitute = db.query<{ branchId: string | null; isActive: number | null }>(
      `SELECT branch_id AS branchId, is_active AS isActive FROM employees WHERE id = ?`,
      [input.substituteEmployeeId]
    )[0];
    if (!substitute || substitute.isActive === 0) throw new Error('الموظف البديل غير موجود أو غير نشط.');
    if (substitute.branchId !== employee.branchId) throw new Error('يجب اختيار بديل من فرع الموظف نفسه.');
    departmentAccess.requireEmployeeAccess(input.substituteEmployeeId, actor);
  }
  assertEmploymentPeriod(db, input.employeeId, input.startDate, input.endDate);

  const days = getChargeableDays(db, input.employeeId, employee.branchId, input.startDate, input.endDate);
  if (!draft) {
    assertPayrollPeriodsEditable(db, {
      branchId: employee.branchId,
      startDate: input.startDate,
      endDate: input.endDate,
    });
    if (!days) throw new Error('الفترة المحددة لا تتضمن أيام دوام بعد استثناء العطلات وأيام الراحة المجدولة.');
    assertNoOverlap(db, input.employeeId, input.startDate, input.endDate, excludeId);
    assertTypeLimits(db, input.employeeId, employee.branchId, leaveType, input.startDate, input.endDate, excludeId);
    if (leaveType === 'ANNUAL') {
      assertAnnualBalance(db, input.employeeId, employee.branchId, input.startDate, input.endDate, actor.id, excludeId);
    }
  }
  return { branchId: employee.branchId, leaveType, days };
}

function insertAudit(
  db: LeaveServiceDeps['db'],
  actor: User,
  requestId: string,
  action: string,
  oldValues: Record<string, unknown> | null,
  newValues: Record<string, unknown>
): void {
  db.run(
    `INSERT INTO audit_logs (id, user_id, user_name, action, module, record_id, old_values, new_values)
     VALUES (?, ?, ?, ?, 'HR', ?, ?, ?)`,
    [
      `aud_${uuidv4().substring(0, 8)}`,
      actor.id,
      actor.fullName,
      action,
      requestId,
      oldValues ? JSON.stringify(oldValues) : null,
      JSON.stringify(newValues),
    ]
  );
}

export function hydrateRequests(rows: RequestRow[]): EmployeeLeaveRequest[] {
  return rows.map(hydrateRequest);
}

export function queryRequest(
  deps: LeaveServiceDeps,
  actor: User,
  id: string
): EmployeeLeaveRequest | null {
  const { db } = deps;
  const scope = employeeDataScope(deps, actor);
  const draftScope = PermissionService.can(actor, 'hr.leave.approve')
    ? ''
    : 'AND (l.workflow_status != \'DRAFT\' OR l.requested_by = ?)';
  const params: Array<string> = [id, ...scope.params];
  if (draftScope) params.push(actor.id);
  const row = db.query<RequestRow>(
    `SELECT l.*, l.workflow_status AS workflowStatus,
            d.leave_type_code AS leaveTypeCode, d.leave_type_name AS leaveTypeName,
            d.substitute_employee_id AS substituteEmployeeId,
            d.substitute_employee_name AS substituteEmployeeName,
            d.attachment_name AS attachmentName, d.attachment_mime_type AS attachmentMimeType,
            d.approval_steps_json AS approvalStepsJson,
            e.name AS employee_name, b.name AS branch_name,
            ru.full_name AS requester_name, du.full_name AS decider_name
     FROM employee_leave_requests l
     JOIN employees e ON e.id = l.employee_id
     LEFT JOIN employee_leave_request_details d ON d.request_id = l.id
     LEFT JOIN branches b ON b.id = l.branch_id
     LEFT JOIN users ru ON ru.id = l.requested_by
     LEFT JOIN users du ON du.id = l.decided_by
     WHERE l.id = ? AND ${scope.clause} ${draftScope}`,
    params
  )[0];
  return row ? hydrateRequest(row) : null;
}

export function requireRequestExists(
  deps: LeaveServiceDeps,
  actor: User,
  id: string
): EmployeeLeaveRequest {
  const request = queryRequest(deps, actor, id);
  if (!request) throw new Error('طلب الإجازة غير موجود أو ليس لديك صلاحية الوصول إليه.');
  return request;
}

async function createRequest(
  deps: LeaveServiceDeps,
  actor: User,
  input: CreateLeaveRequestDTO,
  draft: boolean
): Promise<EmployeeLeaveRequest> {
  const { db } = deps;
  const { branchId, leaveType, days } = validateRequest(deps, actor, input, draft);
  const id = `leave_${uuidv4().replace(/-/g, '').slice(0, 16)}`;
  const steps = approvalStepsFor(input, days);
  const timestamp = new Date().toISOString();
  await db.executeDurableTransaction(async (txnDb) => {
    txnDb.run(
      `INSERT INTO employee_leave_requests (
         id, employee_id, branch_id, leave_type, start_date, end_date, days, reason,
         status, workflow_status, requested_by, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', ?, ?, ?, ?)`,
      [
        id, input.employeeId, branchId, leaveType, input.startDate, input.endDate,
        days, input.reason?.trim() || null, draft ? 'DRAFT' : 'PENDING', actor.id, timestamp, timestamp,
      ]
    );
    saveDetails(txnDb, id, input, steps);
    insertAudit(
      txnDb,
      actor,
      id,
      draft ? 'حفظ مسودة إجازة' : 'طلب إجازة',
      null,
      {
        employeeId: input.employeeId,
        leaveType,
        startDate: input.startDate,
        endDate: input.endDate,
        days,
        workflowStatus: draft ? 'DRAFT' : 'PENDING',
      }
    );
  });
  return requireRequestExists(deps, actor, id);
}

export async function requestLeave(
  deps: LeaveServiceDeps,
  actor: User,
  input: CreateLeaveRequestDTO
): Promise<EmployeeLeaveRequest> {
  return await createRequest(deps, actor, input, Boolean(input.isDraft));
}

function assertCanEditRequest(actor: User, request: EmployeeLeaveRequest): void {
  if (request.requestedBy !== actor.id && !PermissionService.can(actor, 'hr.leave.approve')) {
    throw new Error('ليس لديك صلاحية تعديل هذا الطلب.');
  }
}

export async function saveDraft(
  deps: LeaveServiceDeps,
  actor: User,
  id: string,
  input: CreateLeaveRequestDTO
): Promise<EmployeeLeaveRequest> {
  const { db } = deps;
  const request = requireRequestExists(deps, actor, id);
  assertCanEditRequest(actor, request);
  if (!['DRAFT', 'RETURNED_FOR_EDIT', 'DOCUMENT_REQUESTED'].includes(request.status)) {
    throw new Error('لا يمكن حفظ الطلب كمسودة في حالته الحالية.');
  }
  if (request.status !== 'DRAFT') assertPayrollPeriodsEditable(db, request);
  if (input.employeeId !== request.employeeId) throw new Error('لا يمكن تغيير الموظف في طلب الإجازة.');
  const { branchId, leaveType, days } = validateRequest(deps, actor, input, true);
  const steps = approvalStepsFor(input, days);
  const timestamp = new Date().toISOString();
  await db.executeDurableTransaction(async (txnDb) => {
    txnDb.run(
      `UPDATE employee_leave_requests
       SET branch_id = ?, leave_type = ?, start_date = ?, end_date = ?, days = ?,
           reason = ?, status = 'PENDING', workflow_status = 'DRAFT',
           decided_by = NULL, decided_at = NULL, decision_note = NULL, updated_at = ?
       WHERE id = ?`,
      [
        branchId, leaveType, input.startDate, input.endDate, days,
        input.reason?.trim() || null, timestamp, id,
      ]
    );
    saveDetails(txnDb, id, input, steps);
    insertAudit(txnDb, actor, id, 'تحديث مسودة إجازة', { status: request.status }, {
      status: 'DRAFT', startDate: input.startDate, endDate: input.endDate, days,
    });
  });
  return requireRequestExists(deps, actor, id);
}

export async function resubmitRequest(
  deps: LeaveServiceDeps,
  actor: User,
  id: string,
  input: CreateLeaveRequestDTO
): Promise<EmployeeLeaveRequest> {
  const { db } = deps;
  const request = requireRequestExists(deps, actor, id);
  assertCanEditRequest(actor, request);
  if (!['DRAFT', 'RETURNED_FOR_EDIT', 'DOCUMENT_REQUESTED'].includes(request.status)) {
    throw new Error('لا يمكن إعادة إرسال الطلب في حالته الحالية.');
  }
  if (request.status === 'DOCUMENT_REQUESTED' && !input.attachmentDataUrl) {
    throw new Error('يجب إرفاق المستند المطلوب قبل إعادة إرسال الطلب.');
  }
  if (input.employeeId !== request.employeeId) throw new Error('لا يمكن تغيير الموظف في طلب الإجازة.');
  const { branchId, leaveType, days } = validateRequest(deps, actor, input, false, id);
  const steps = approvalStepsFor(input, days);
  const timestamp = new Date().toISOString();
  await db.executeDurableTransaction(async (txnDb) => {
    txnDb.run(
      `UPDATE employee_leave_requests
       SET branch_id = ?, leave_type = ?, start_date = ?, end_date = ?, days = ?,
           reason = ?, status = 'PENDING', workflow_status = 'PENDING',
           decided_by = NULL, decided_at = NULL, decision_note = NULL, updated_at = ?
       WHERE id = ?`,
      [
        branchId, leaveType, input.startDate, input.endDate, days,
        input.reason?.trim() || null, timestamp, id,
      ]
    );
    saveDetails(txnDb, id, input, steps);
    insertAudit(txnDb, actor, id, 'إعادة إرسال طلب إجازة', { status: request.status }, {
      status: 'PENDING', startDate: input.startDate, endDate: input.endDate, days,
    });
  });
  return requireRequestExists(deps, actor, id);
}

export function getRequestAttachment(
  deps: LeaveServiceDeps,
  actor: User,
  id: string
): { fileName: string; mimeType: string; dataUrl: string } | null {
  requireRequestExists(deps, actor, id);
  return deps.db.query<{ fileName: string; mimeType: string; dataUrl: string }>(
    `SELECT attachment_name AS fileName, attachment_mime_type AS mimeType,
            attachment_data_url AS dataUrl
     FROM employee_leave_request_details
     WHERE request_id = ? AND attachment_data_url IS NOT NULL`,
    [id]
  )[0] ?? null;
}

async function transitionPendingRequest(
  deps: LeaveServiceDeps,
  actor: User,
  id: string,
  nextStatus: 'RETURNED_FOR_EDIT' | 'DOCUMENT_REQUESTED',
  note: string
): Promise<EmployeeLeaveRequest> {
  const { db } = deps;
  const request = requireRequestExists(deps, actor, id);
  if (request.status !== 'PENDING') throw new Error('لا يمكن تغيير حالة طلب ليس قيد المراجعة.');
  if (!note.trim()) throw new Error('اكتب ملاحظة توضح الإجراء المطلوب من الموظف.');
  assertPayrollPeriodsEditable(db, request);
  const timestamp = new Date().toISOString();
  await db.executeDurableTransaction(async (txnDb) => {
    txnDb.run(
      `UPDATE employee_leave_requests
       SET workflow_status = ?, decided_by = ?, decided_at = ?, decision_note = ?, updated_at = ?
       WHERE id = ?`,
      [nextStatus, actor.id, timestamp, note.trim(), timestamp, id]
    );
    insertAudit(txnDb, actor, id, nextStatus === 'DOCUMENT_REQUESTED' ? 'طلب مستند للإجازة' : 'إعادة إجازة للتعديل', {
      status: request.status,
    }, { status: nextStatus, note: note.trim() });
  });
  return requireRequestExists(deps, actor, id);
}

export async function requestDocuments(
  deps: LeaveServiceDeps,
  actor: User,
  id: string,
  note: string
): Promise<EmployeeLeaveRequest> {
  return await transitionPendingRequest(deps, actor, id, 'DOCUMENT_REQUESTED', note);
}

export async function returnForEdit(
  deps: LeaveServiceDeps,
  actor: User,
  id: string,
  note: string
): Promise<EmployeeLeaveRequest> {
  return await transitionPendingRequest(deps, actor, id, 'RETURNED_FOR_EDIT', note);
}

export async function decide(
  deps: LeaveServiceDeps,
  actor: User,
  id: string,
  decision: 'APPROVED' | 'REJECTED',
  note?: string
): Promise<EmployeeLeaveRequest> {
  const { db } = deps;
  const request = requireRequestExists(deps, actor, id);
  if (request.status !== 'PENDING') throw new Error('لا يمكن البت في طلب ليس قيد الانتظار.');
  assertPayrollPeriodsEditable(db, request);

  const steps = request.approvalSteps?.length
    ? [...request.approvalSteps]
    : [...defaultApprovalSteps];
  const nextStepIndex = steps.findIndex((step) => step.status === 'PENDING');
  if (nextStepIndex < 0) throw new Error('لا توجد مرحلة اعتماد معلقة لهذا الطلب.');
  if (decision === 'APPROVED') {
    assertEmploymentPeriod(db, request.employeeId, request.startDate, request.endDate);
    assertNoOverlap(db, request.employeeId, request.startDate, request.endDate, request.id);
    assertTypeLimits(
      db, request.employeeId, request.branchId, request.leaveType, request.startDate, request.endDate, request.id
    );
    if (request.leaveType === 'ANNUAL') {
      assertAnnualBalance(
        db, request.employeeId, request.branchId, request.startDate, request.endDate, actor.id, request.id
      );
    }
  }

  const timestamp = new Date().toISOString();
  steps[nextStepIndex] = {
    ...steps[nextStepIndex],
    status: decision === 'APPROVED' ? 'APPROVED' : 'REJECTED',
    actorId: actor.id,
    actorName: actor.fullName,
    actedAt: timestamp,
    note: note?.trim() || null,
  };
  if (decision === 'REJECTED') {
    for (let index = nextStepIndex + 1; index < steps.length; index += 1) {
      if (steps[index].status === 'PENDING') steps[index] = { ...steps[index], status: 'SKIPPED' };
    }
  }
  const finalApproval = decision === 'APPROVED' && steps.every((step) => step.status !== 'PENDING');
  const nextStatus: LeaveStatus = decision === 'REJECTED'
    ? 'REJECTED'
    : finalApproval ? 'APPROVED' : 'PENDING';
  const days = getChargeableDays(db, request.employeeId, request.branchId, request.startDate, request.endDate);

  await db.executeDurableTransaction(async (txnDb) => {
    if (finalApproval) applyApprovedLeaveAttendance(txnDb, request, actor);
    txnDb.run(
      `UPDATE employee_leave_requests
       SET status = ?, workflow_status = ?, days = ?, decided_by = ?, decided_at = ?,
           decision_note = ?, updated_at = ?
       WHERE id = ?`,
      [
        nextStatus === 'APPROVED' || nextStatus === 'REJECTED' ? nextStatus : 'PENDING',
        nextStatus,
        days,
        actor.id,
        timestamp,
        note?.trim() || null,
        timestamp,
        id,
      ]
    );
    txnDb.run(
      `UPDATE employee_leave_request_details
       SET approval_steps_json = ?, updated_at = ?
       WHERE request_id = ?`,
      [JSON.stringify(steps), timestamp, id]
    );
    insertAudit(
      txnDb,
      actor,
      id,
      decision === 'REJECTED'
        ? 'رفض إجازة'
        : finalApproval ? 'اعتماد إجازة' : 'اعتماد مرحلة إجازة',
      { status: request.status },
      { status: nextStatus, note: note?.trim() || null, approvalSteps: steps }
    );
  });
  return requireRequestExists(deps, actor, id);
}

export async function cancel(
  deps: LeaveServiceDeps,
  actor: User,
  id: string,
  note?: string
): Promise<EmployeeLeaveRequest> {
  const { db } = deps;
  const request = requireRequestExists(deps, actor, id);
  if (request.status !== 'DRAFT') assertPayrollPeriodsEditable(db, request);
  if (request.status === 'CANCELLED' || request.status === 'REJECTED') {
    throw new Error('الطلب غير قابل للإلغاء في حالته الحالية.');
  }
  const canManage = PermissionService.can(actor, 'hr.leave.approve');
  const isRequester = request.requestedBy === actor.id;
  if (!canManage && !isRequester) {
    throw new Error('ليس لديك صلاحية إلغاء هذا الطلب.');
  }
  const timestamp = new Date().toISOString();
  await db.executeDurableTransaction(async (txnDb) => {
    if (request.status === 'APPROVED') {
      restoreLeaveAttendance(txnDb, request.id, request.employeeId, actor);
    }
    txnDb.run(
      `UPDATE employee_leave_requests
       SET status = 'CANCELLED', workflow_status = 'CANCELLED',
           decided_by = ?, decided_at = ?, decision_note = ?, updated_at = ?
       WHERE id = ?`,
      [actor.id, timestamp, note?.trim() || null, timestamp, id]
    );
    insertAudit(txnDb, actor, id, 'إلغاء إجازة', { status: request.status }, { status: 'CANCELLED' });
  });
  return requireRequestExists(deps, actor, id);
}
