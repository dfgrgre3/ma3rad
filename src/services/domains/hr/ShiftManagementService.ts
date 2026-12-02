import { v4 as uuidv4 } from 'uuid';
import type { DatabaseManager as DatabaseAdapter } from '../../../database/repositories/databaseManager';
import type { BranchAccessService } from '../auth/BranchAccessService';
import { requireView as getCurrentActor } from './AttendanceService/context';

export type ShiftType = 'morning' | 'evening' | 'night' | 'admin';
export type ShiftTemplateStatus = 'draft' | 'approved' | 'inactive';
export type ShiftScheduleStatus = 'draft' | 'approved' | 'published' | 'cancelled';

export interface InternalBreak {
  name: string;
  startTime: string;
  endTime: string;
  paid: boolean;
}

export interface RotationRule {
  enabled: boolean;
  cycleDays: number;
  sequence: string[];
}

export interface ShiftTemplate {
  id: string;
  branchId: string;
  code: string;
  name: string;
  shiftType: ShiftType;
  startTime: string;
  endTime: string;
  crossesMidnight: boolean;
  scheduledHours: number;
  breakMinutes: number;
  graceMinutes: number;
  overtimeAfterMinutes: number;
  earlyCheckinMinutes: number;
  earlyLeavePenaltyMinutes: number;
  workdays: number[];
  restDays: number[];
  internalBreaks: InternalBreak[];
  rotationRule: RotationRule;
  holidayPolicy: string;
  weeklyVariation: Record<string, { startTime: string; endTime: string }>;
  status: ShiftTemplateStatus;
  isActive: boolean;
}

export interface ShiftSchedule {
  id: string;
  branchId: string;
  name: string;
  startDate: string;
  endDate: string;
  status: ShiftScheduleStatus;
  createdBy: string;
  approvedBy?: string | null;
  publishedAt?: string | null;
}

export interface ShiftScheduleEntry {
  id: string;
  scheduleId: string;
  branchId: string;
  employeeId: string;
  employeeName?: string;
  jobTitle?: string;
  workDate: string;
  shiftId: string | null;
  shiftCode?: string;
  shiftName?: string;
  isRest: boolean;
  workCenterId?: string | null;
  notes?: string | null;
}

export interface ShiftLaborRequirement {
  id: string;
  branchId: string;
  workCenterId: string;
  workCenterName: string;
  shiftId: string;
  jobRole: string;
  requiredCount: number;
  requiredSkills: string[];
  isApproved: boolean;
}

export interface LaborShortageRow {
  requirementId: string;
  jobRole: string;
  requiredCount: number;
  scheduledCount: number;
  availableCount: number;
  shortage: number;
  eligibleSubstitutes: Array<{ id: string; name: string; jobTitle: string }>;
}

export interface ProductionLaborReadiness {
  ready: boolean;
  workCenterId: string;
  shiftId: string;
  workDate: string;
  totalRequired: number;
  totalAvailable: number;
  totalShortage: number;
  details: LaborShortageRow[];
}

function parseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function calculateShiftHours(startTime: string, endTime: string, crossesMidnight: boolean, breakMinutes: number): number {
  const [sh, sm] = startTime.split(':').map(Number);
  const [eh, em] = endTime.split(':').map(Number);
  if ([sh, sm, eh, em].some((n) => Number.isNaN(n))) return 8;
  const startTotal = sh * 60 + sm;
  let endTotal = eh * 60 + em;
  if (crossesMidnight || endTotal <= startTotal) {
    endTotal += 24 * 60;
  }
  const netMinutes = Math.max(0, endTotal - startTotal - Math.max(0, breakMinutes));
  return Number((netMinutes / 60).toFixed(2));
}

export function getShiftTemplates(db: DatabaseAdapter, branchAccess: BranchAccessService): ShiftTemplate[] {
  const actor = getCurrentActor();
  const scope = branchAccess.sqlScope('branch_id', undefined, actor);
  const rows = db.query<Record<string, unknown>>(
    `SELECT id, branch_id AS branchId, code, name, shift_type AS shiftType,
            start_time AS startTime, end_time AS endTime, crosses_midnight AS crossesMidnight,
            scheduled_hours AS scheduledHours, break_minutes AS breakMinutes,
            grace_minutes AS graceMinutes, overtime_after_minutes AS overtimeAfterMinutes,
            early_checkin_minutes AS earlyCheckinMinutes,
            early_leave_penalty_minutes AS earlyLeavePenaltyMinutes,
            workdays_json AS workdaysJson, rest_days_json AS restDaysJson,
            internal_breaks_json AS internalBreaksJson, rotation_rule_json AS rotationRuleJson,
            holiday_policy AS holidayPolicy, weekly_variation_json AS weeklyVariationJson,
            status, is_active AS isActive
     FROM attendance_shifts
     WHERE ${scope.clause}
     ORDER BY code, name`,
    scope.params
  );

  return rows.map((r) => ({
    id: String(r.id),
    branchId: String(r.branchId),
    code: String(r.code || r.name || ''),
    name: String(r.name),
    shiftType: (r.shiftType as ShiftType) || 'morning',
    startTime: String(r.startTime),
    endTime: String(r.endTime),
    crossesMidnight: Boolean(r.crossesMidnight),
    scheduledHours: Number(r.scheduledHours ?? 8),
    breakMinutes: Number(r.breakMinutes ?? 0),
    graceMinutes: Number(r.graceMinutes ?? 0),
    overtimeAfterMinutes: Number(r.overtimeAfterMinutes ?? 0),
    earlyCheckinMinutes: Number(r.earlyCheckinMinutes ?? 0),
    earlyLeavePenaltyMinutes: Number(r.earlyLeavePenaltyMinutes ?? 0),
    workdays: parseJson<number[]>(r.workdaysJson as string, [0, 1, 2, 3, 4, 6]),
    restDays: parseJson<number[]>(r.restDaysJson as string, [5]),
    internalBreaks: parseJson<InternalBreak[]>(r.internalBreaksJson as string, []),
    rotationRule: parseJson<RotationRule>(r.rotationRuleJson as string, { enabled: false, cycleDays: 7, sequence: [] }),
    holidayPolicy: String(r.holidayPolicy || 'paid_off'),
    weeklyVariation: parseJson<Record<string, { startTime: string; endTime: string }>>(r.weeklyVariationJson as string, {}),
    status: (r.status as ShiftTemplateStatus) || 'approved',
    isActive: Boolean(r.isActive),
  }));
}

export function saveShiftTemplate(
  db: DatabaseAdapter,
  branchAccess: BranchAccessService,
  data: Partial<ShiftTemplate> & { name: string; startTime: string; endTime: string }
): ShiftTemplate {
  const actor = getCurrentActor();
  const branchId = branchAccess.getCurrentBranchId(actor);
  const id = data.id || `shift_${uuidv4().replace(/-/g, '').slice(0, 16)}`;
  const crossesMidnight = data.crossesMidnight ?? (data.endTime <= data.startTime);
  const breakMinutes = data.breakMinutes ?? 0;
  const scheduledHours = data.scheduledHours ?? calculateShiftHours(data.startTime, data.endTime, crossesMidnight, breakMinutes);
  const workdays = data.workdays?.length ? data.workdays : [0, 1, 2, 3, 4, 6];
  const restDays = data.restDays ?? [0, 1, 2, 3, 4, 5, 6].filter((d) => !workdays.includes(d));

  db.run(
    `INSERT INTO attendance_shifts (
      id, branch_id, code, name, shift_type, start_time, end_time, crosses_midnight,
      scheduled_hours, break_minutes, grace_minutes, overtime_after_minutes,
      early_checkin_minutes, early_leave_penalty_minutes, workdays_json, rest_days_json,
      internal_breaks_json, rotation_rule_json, holiday_policy, weekly_variation_json,
      status, is_active, created_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      code = excluded.code,
      name = excluded.name,
      shift_type = excluded.shift_type,
      start_time = excluded.start_time,
      end_time = excluded.end_time,
      crosses_midnight = excluded.crosses_midnight,
      scheduled_hours = excluded.scheduled_hours,
      break_minutes = excluded.break_minutes,
      grace_minutes = excluded.grace_minutes,
      overtime_after_minutes = excluded.overtime_after_minutes,
      early_checkin_minutes = excluded.early_checkin_minutes,
      early_leave_penalty_minutes = excluded.early_leave_penalty_minutes,
      workdays_json = excluded.workdays_json,
      rest_days_json = excluded.rest_days_json,
      internal_breaks_json = excluded.internal_breaks_json,
      rotation_rule_json = excluded.rotation_rule_json,
      holiday_policy = excluded.holiday_policy,
      weekly_variation_json = excluded.weekly_variation_json,
      status = excluded.status,
      is_active = excluded.is_active,
      updated_at = CURRENT_TIMESTAMP`,
    [
      id,
      branchId,
      (data.code || data.name).trim(),
      data.name.trim(),
      data.shiftType || 'morning',
      data.startTime,
      data.endTime,
      crossesMidnight ? 1 : 0,
      scheduledHours,
      breakMinutes,
      data.graceMinutes ?? 15,
      data.overtimeAfterMinutes ?? 30,
      data.earlyCheckinMinutes ?? 15,
      data.earlyLeavePenaltyMinutes ?? 15,
      JSON.stringify(workdays),
      JSON.stringify(restDays),
      JSON.stringify(data.internalBreaks ?? []),
      JSON.stringify(data.rotationRule ?? { enabled: false, cycleDays: 7, sequence: [] }),
      data.holidayPolicy || 'paid_off',
      JSON.stringify(data.weeklyVariation ?? {}),
      data.status || 'draft',
      data.status === 'inactive' ? 0 : 1,
      actor.id,
    ]
  );

  const saved = getShiftTemplates(db, branchAccess).find((s) => s.id === id);
  if (!saved) throw new Error('تعذر حفظ قالب الوردية.');
  return saved;
}

export function duplicateShiftTemplate(db: DatabaseAdapter, branchAccess: BranchAccessService, id: string): ShiftTemplate {
  const existing = getShiftTemplates(db, branchAccess).find((s) => s.id === id);
  if (!existing) throw new Error('قالب الوردية غير موجود.');
  return saveShiftTemplate(db, branchAccess, {
    ...existing,
    id: undefined,
    code: `${existing.code}-COPY`,
    name: `${existing.name} (نسخة)`,
    status: 'draft',
  });
}

export function updateShiftTemplateStatus(
  db: DatabaseAdapter,
  branchAccess: BranchAccessService,
  id: string,
  status: ShiftTemplateStatus
): void {
  const actor = getCurrentActor();
  const scope = branchAccess.sqlScope('branch_id', undefined, actor);
  db.run(
    `UPDATE attendance_shifts SET status = ?, is_active = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND ${scope.clause}`,
    [status, status === 'inactive' ? 0 : 1, id, ...scope.params]
  );
}

export function getShiftSchedules(db: DatabaseAdapter, branchAccess: BranchAccessService): ShiftSchedule[] {
  const actor = getCurrentActor();
  const scope = branchAccess.sqlScope('branch_id', undefined, actor);
  return db.query<ShiftSchedule>(
    `SELECT id, branch_id AS branchId, name, start_date AS startDate, end_date AS endDate,
            status, created_by AS createdBy, approved_by AS approvedBy, published_at AS publishedAt
     FROM hr_shift_schedules
     WHERE ${scope.clause}
     ORDER BY start_date DESC`,
    scope.params
  );
}

export function createShiftSchedule(
  db: DatabaseAdapter,
  branchAccess: BranchAccessService,
  data: { name: string; startDate: string; endDate: string }
): ShiftSchedule {
  const actor = getCurrentActor();
  const branchId = branchAccess.getCurrentBranchId(actor);
  const id = `sched_${uuidv4().replace(/-/g, '').slice(0, 16)}`;
  db.run(
    `INSERT INTO hr_shift_schedules (id, branch_id, name, start_date, end_date, status, created_by)
     VALUES (?, ?, ?, ?, ?, 'draft', ?)`,
    [id, branchId, data.name.trim(), data.startDate, data.endDate, actor.id]
  );
  const created = getShiftSchedules(db, branchAccess).find((s) => s.id === id);
  if (!created) throw new Error('تعذر إنشاء جدول الورديات.');
  return created;
}

export function getShiftScheduleEntries(
  db: DatabaseAdapter,
  branchAccess: BranchAccessService,
  scheduleId: string
): ShiftScheduleEntry[] {
  const actor = getCurrentActor();
  const scope = branchAccess.sqlScope('e.branch_id', undefined, actor);
  return db.query<ShiftScheduleEntry>(
    `SELECT e.id, e.schedule_id AS scheduleId, e.branch_id AS branchId,
            e.employee_id AS employeeId, emp.name AS employeeName, emp.job_title AS jobTitle,
            e.work_date AS workDate, e.shift_id AS shiftId,
            s.code AS shiftCode, s.name AS shiftName,
            e.is_rest AS isRest, e.work_center_id AS workCenterId, e.notes
     FROM hr_shift_schedule_entries e
     LEFT JOIN employees emp ON emp.id = e.employee_id
     LEFT JOIN attendance_shifts s ON s.id = e.shift_id
     WHERE e.schedule_id = ? AND ${scope.clause}
     ORDER BY e.work_date, emp.name`,
    [scheduleId, ...scope.params]
  ).map((r) => ({ ...r, isRest: Boolean(r.isRest) }));
}

export function upsertScheduleEntry(
  db: DatabaseAdapter,
  branchAccess: BranchAccessService,
  data: {
    scheduleId: string;
    employeeId: string;
    workDate: string;
    shiftId: string | null;
    isRest?: boolean;
    workCenterId?: string | null;
    notes?: string | null;
  }
): void {
  const actor = getCurrentActor();
  const branchId = branchAccess.getCurrentBranchId(actor);
  const id = `sent_${uuidv4().replace(/-/g, '').slice(0, 16)}`;
  db.run(
    `INSERT INTO hr_shift_schedule_entries (id, schedule_id, branch_id, employee_id, work_date, shift_id, is_rest, work_center_id, notes)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(schedule_id, employee_id, work_date) DO UPDATE SET
       shift_id = excluded.shift_id,
       is_rest = excluded.is_rest,
       work_center_id = excluded.work_center_id,
       notes = excluded.notes`,
    [id, data.scheduleId, branchId, data.employeeId, data.workDate, data.isRest ? null : data.shiftId, data.isRest ? 1 : 0, data.workCenterId ?? null, data.notes ?? null]
  );
}

export interface AutoDistributeOptions {
  maxConsecutiveDays?: number;
  maxWeeklyHours?: number;
  leaveDatesByEmployee?: Record<string, string[]>;
  shiftHoursById?: Record<string, number>;
}

export function autoDistributeSchedule(
  db: DatabaseAdapter,
  branchAccess: BranchAccessService,
  scheduleId: string,
  employeeIds: string[],
  shiftIds: string[],
  dates: string[],
  workCenterId?: string | null,
  options?: AutoDistributeOptions
): number {
  if (!employeeIds.length || !shiftIds.length || !dates.length) return 0;
  const maxConsecutive = options?.maxConsecutiveDays ?? 6;
  const maxWeeklyHours = options?.maxWeeklyHours ?? 48;
  const leaveMap = options?.leaveDatesByEmployee ?? {};
  const shiftHours = options?.shiftHoursById ?? {};

  let count = 0;
  employeeIds.forEach((empId, empIdx) => {
    const empLeaves = new Set(leaveMap[empId] ?? []);
    let consecutiveWorkDays = 0;
    let weeklyHours = 0;

    dates.forEach((date, dayIdx) => {
      if (dayIdx > 0 && dayIdx % 7 === 0) {
        weeklyHours = 0;
      }

      const onLeave = empLeaves.has(date);
      const needsRest = consecutiveWorkDays >= maxConsecutive || (dayIdx + empIdx) % 7 === 6;
      const candidateShiftId = shiftIds[(empIdx + Math.floor(dayIdx / 2)) % shiftIds.length];
      const candidateHours = shiftHours[candidateShiftId] ?? 8;
      const exceedsHours = weeklyHours + candidateHours > maxWeeklyHours;

      const isRest = onLeave || needsRest || exceedsHours;
      const shiftId = isRest ? null : candidateShiftId;

      if (isRest) {
        consecutiveWorkDays = 0;
      } else {
        consecutiveWorkDays += 1;
        weeklyHours += candidateHours;
      }

      upsertScheduleEntry(db, branchAccess, {
        scheduleId,
        employeeId: empId,
        workDate: date,
        shiftId,
        isRest,
        workCenterId: workCenterId ?? null,
        notes: onLeave ? 'إجازة' : null,
      });
      count += 1;
    });
  });
  return count;
}

export function copySchedulePattern(
  db: DatabaseAdapter,
  branchAccess: BranchAccessService,
  scheduleId: string,
  sourceDates: string[],
  targetDates: string[]
): number {
  if (!sourceDates.length || !targetDates.length) return 0;
  const existing = getShiftScheduleEntries(db, branchAccess, scheduleId);
  const byDateAndEmp = new Map<string, ShiftScheduleEntry>();
  existing.forEach((entry) => {
    byDateAndEmp.set(`${entry.workDate}::${entry.employeeId}`, entry);
  });

  const employeeIds = Array.from(new Set(existing.map((e) => e.employeeId)));
  let copied = 0;
  targetDates.forEach((targetDate, idx) => {
    const srcDate = sourceDates[idx % sourceDates.length];
    employeeIds.forEach((empId) => {
      const src = byDateAndEmp.get(`${srcDate}::${empId}`);
      if (!src) return;
      upsertScheduleEntry(db, branchAccess, {
        scheduleId,
        employeeId: empId,
        workDate: targetDate,
        shiftId: src.shiftId,
        isRest: src.isRest,
        workCenterId: src.workCenterId ?? null,
        notes: src.notes ?? null,
      });
      copied += 1;
    });
  });
  return copied;
}

export function swapScheduleEntries(
  db: DatabaseAdapter,
  branchAccess: BranchAccessService,
  entryIdA: string,
  entryIdB: string
): void {
  const actor = getCurrentActor();
  const scope = branchAccess.sqlScope('branch_id', undefined, actor);
  const rows = db.query<{ id: string; shiftId: string | null; isRest: number }>(
    `SELECT id, shift_id AS shiftId, is_rest AS isRest FROM hr_shift_schedule_entries WHERE id IN (?, ?) AND ${scope.clause}`,
    [entryIdA, entryIdB, ...scope.params]
  );
  if (rows.length !== 2) throw new Error('تعذر العثور على سجلّي التبديل.');
  const [a, b] = rows;
  db.run('UPDATE hr_shift_schedule_entries SET shift_id = ?, is_rest = ? WHERE id = ?', [b.shiftId, b.isRest, a.id]);
  db.run('UPDATE hr_shift_schedule_entries SET shift_id = ?, is_rest = ? WHERE id = ?', [a.shiftId, a.isRest, b.id]);
}

export function updateScheduleStatus(
  db: DatabaseAdapter,
  branchAccess: BranchAccessService,
  scheduleId: string,
  status: ShiftScheduleStatus
): void {
  const actor = getCurrentActor();
  const scope = branchAccess.sqlScope('branch_id', undefined, actor);
  if (status === 'approved') {
    db.run(
      `UPDATE hr_shift_schedules SET status = 'approved', approved_by = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND ${scope.clause}`,
      [actor.id, scheduleId, ...scope.params]
    );
  } else if (status === 'published') {
    db.run(
      `UPDATE hr_shift_schedules SET status = 'published', published_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND ${scope.clause}`,
      [scheduleId, ...scope.params]
    );
  } else if (status === 'cancelled') {
    // A cancelled schedule keeps its entries for history but is no longer a working roster. Terminal: it cannot be re-approved.
    db.run(
      `UPDATE hr_shift_schedules SET status = 'cancelled', updated_at = CURRENT_TIMESTAMP WHERE id = ? AND status <> 'cancelled' AND ${scope.clause}`,
      [scheduleId, ...scope.params]
    );
    try {
      db.run(
        `INSERT INTO audit_logs (id, user_id, user_name, action, module, record_id, new_values) VALUES (?, ?, ?, ?, 'HR', ?, ?)`,
        [`aud_${Math.random().toString(36).slice(2, 10)}`, actor.id, (actor as { fullName?: string }).fullName ?? actor.id, 'إلغاء جدول ورديات', scheduleId, JSON.stringify({ status: 'cancelled' })]
      );
    } catch { /* audit is best-effort */ }
  }
}

export function getLaborRequirements(
  db: DatabaseAdapter,
  branchAccess: BranchAccessService,
  workCenterId?: string,
  shiftId?: string
): ShiftLaborRequirement[] {
  const actor = getCurrentActor();
  const scope = branchAccess.sqlScope('branch_id', undefined, actor);
  const filters = [scope.clause];
  const params: unknown[] = [...scope.params];
  if (workCenterId) {
    filters.push('work_center_id = ?');
    params.push(workCenterId);
  }
  if (shiftId) {
    filters.push('shift_id = ?');
    params.push(shiftId);
  }
  return db.query<Record<string, unknown>>(
    `SELECT id, branch_id AS branchId, work_center_id AS workCenterId, work_center_name AS workCenterName,
            shift_id AS shiftId, job_role AS jobRole, required_count AS requiredCount,
            required_skills_json AS requiredSkillsJson, is_approved AS isApproved
     FROM hr_shift_labor_requirements
     WHERE ${filters.join(' AND ')}
     ORDER BY work_center_name, job_role`,
    params
  ).map((r) => ({
    id: String(r.id),
    branchId: String(r.branchId),
    workCenterId: String(r.workCenterId),
    workCenterName: String(r.workCenterName),
    shiftId: String(r.shiftId),
    jobRole: String(r.jobRole),
    requiredCount: Number(r.requiredCount ?? 1),
    requiredSkills: parseJson<string[]>(r.requiredSkillsJson as string, []),
    isApproved: Boolean(r.isApproved),
  }));
}

export function saveLaborRequirement(
  db: DatabaseAdapter,
  branchAccess: BranchAccessService,
  data: Omit<ShiftLaborRequirement, 'id' | 'branchId' | 'isApproved'> & { id?: string; isApproved?: boolean }
): ShiftLaborRequirement {
  const actor = getCurrentActor();
  const branchId = branchAccess.getCurrentBranchId(actor);
  const id = data.id || `slreq_${uuidv4().replace(/-/g, '').slice(0, 16)}`;
  db.run(
    `INSERT INTO hr_shift_labor_requirements (
      id, branch_id, work_center_id, work_center_name, shift_id, job_role, required_count, required_skills_json, is_approved
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      work_center_id = excluded.work_center_id,
      work_center_name = excluded.work_center_name,
      shift_id = excluded.shift_id,
      job_role = excluded.job_role,
      required_count = excluded.required_count,
      required_skills_json = excluded.required_skills_json,
      is_approved = excluded.is_approved,
      updated_at = CURRENT_TIMESTAMP`,
    [
      id,
      branchId,
      data.workCenterId,
      data.workCenterName,
      data.shiftId,
      data.jobRole.trim(),
      Math.max(1, data.requiredCount),
      JSON.stringify(data.requiredSkills ?? []),
      data.isApproved ? 1 : 0,
    ]
  );
  const saved = getLaborRequirements(db, branchAccess).find((r) => r.id === id);
  if (!saved) throw new Error('تعذر حفظ احتياج العمالة.');
  return saved;
}

export function calculateLaborShortage(
  db: DatabaseAdapter,
  branchAccess: BranchAccessService,
  workCenterId: string,
  shiftId: string,
  workDate: string
): ProductionLaborReadiness {
  const actor = getCurrentActor();
  const scope = branchAccess.sqlScope('e.branch_id', undefined, actor);
  const requirements = getLaborRequirements(db, branchAccess, workCenterId, shiftId);

  const scheduled = db.query<{ employeeId: string; jobTitle: string }>(
    `SELECT e.employee_id AS employeeId, COALESCE(emp.job_title, '') AS jobTitle
     FROM hr_shift_schedule_entries e
     LEFT JOIN employees emp ON emp.id = e.employee_id
     WHERE e.work_date = ? AND e.shift_id = ? AND e.is_rest = 0 AND ${scope.clause}
       AND (e.work_center_id IS NULL OR e.work_center_id = ?)`,
    [workDate, shiftId, ...scope.params, workCenterId]
  );

  const allActiveEmployees = db.query<{ id: string; name: string; jobTitle: string }>(
    `SELECT id, name, COALESCE(job_title, '') AS jobTitle FROM employees WHERE status = 'active'`
  );

  const scheduledIds = new Set(scheduled.map((s) => s.employeeId));
  let totalRequired = 0;
  let totalAvailable = 0;

  const details: LaborShortageRow[] = requirements.map((req) => {
    const matched = scheduled.filter((s) => s.jobTitle.includes(req.jobRole) || req.jobRole.includes(s.jobTitle));
    const scheduledCount = matched.length;
    const availableCount = scheduledCount;
    const shortage = Math.max(0, req.requiredCount - availableCount);
    totalRequired += req.requiredCount;
    totalAvailable += Math.min(req.requiredCount, availableCount);

    const eligibleSubstitutes = allActiveEmployees
      .filter((emp) => !scheduledIds.has(emp.id) && (emp.jobTitle.includes(req.jobRole) || req.jobRole.includes(emp.jobTitle)))
      .slice(0, 5);

    return {
      requirementId: req.id,
      jobRole: req.jobRole,
      requiredCount: req.requiredCount,
      scheduledCount,
      availableCount,
      shortage,
      eligibleSubstitutes,
    };
  });

  const totalShortage = Math.max(0, totalRequired - totalAvailable);
  return {
    ready: totalShortage === 0,
    workCenterId,
    shiftId,
    workDate,
    totalRequired,
    totalAvailable,
    totalShortage,
    details,
  };
}
