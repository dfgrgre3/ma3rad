import { v4 as uuidv4 } from 'uuid';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { BranchAccessService } from '../auth/BranchAccessService';
import { EmployeeDepartmentAccessService } from '../auth/EmployeeDepartmentAccessService';
import { PermissionService } from '../auth/PermissionService';
import { ModuleRegistryService } from '../config/ModuleRegistryService';
import {
  RESTAURANT_STAFF_AREAS,
  RESTAURANT_STAFF_AREA_PREFIX,
  type RestaurantStaffArea,
} from '../../../config/restaurantStaffingAreas';
import { RestaurantAuditIntegrityService } from './RestaurantAuditIntegrityService';

export { RESTAURANT_STAFF_AREAS };
export type { RestaurantStaffArea };

export interface RestaurantStaffMember {
  id: string;
  code: string;
  name: string;
  jobTitle: string;
  departmentId: string | null;
  attendanceStatus: string | null;
  checkInAt: string | null;
  checkOutAt: string | null;
  scheduleEntryId: string | null;
  scheduleShiftId: string | null;
  scheduleWorkCenterId: string | null;
  scheduleShiftName: string | null;
  scheduleStartTime: string | null;
  scheduleEndTime: string | null;
  isRest: boolean;
  phone: string | null;
  photoUrl: string | null;
  hiredAt: string | null;
  employmentStatus: string | null;
  branchName: string | null;
}

export interface RestaurantAttendanceSummary {
  employeeId: string;
  name: string;
  jobTitle: string;
  presentDays: number;
  absentDays: number;
  lateDays: number;
  lateMinutes: number;
  overtimeMinutes: number;
  leaveDays: number;
}

export interface RestaurantOvertimeRow {
  attendanceId: string;
  employeeId: string;
  status: string;
  checkInAt: string | null;
  lateMinutes: number;
  employeeName: string;
  date: string;
  overtimeMinutes: number;
  approved: boolean;
  hasCheckOut: boolean;
}

export interface RestaurantSwappableShift {
  employeeId: string;
  shiftId: string;
  label: string;
}

export interface RestaurantSwapRow {
  id: string;
  requesterName: string;
  targetName: string;
  requesterShift: string;
  targetShift: string;
  status: string;
  requestedAt: string;
}

export interface RestaurantSuspendedStaff { id: string; code: string; name: string; jobTitle: string }
export interface RestaurantScheduleRow { id: string; name: string; startDate: string; endDate: string; status: string }
export interface RestaurantScheduleEntryRow {
  id: string; employeeName: string; workDate: string; shiftName: string | null; isRest: boolean; area: string | null;
}

export interface RestaurantStaffFinance {
  employeeId: string;
  name: string;
  jobTitle: string;
  baseSalary: number;
  pendingCommissions: number;
  estimatedDue: number;
  payrollStatus: string | null;
  payrollNet: number | null;
}

export interface RestaurantStaffingRequirement {
  id: string;
  area: RestaurantStaffArea;
  areaLabel: string;
  shiftId: string;
  shiftName: string;
  jobRole: string;
  requiredCount: number;
}

export interface RestaurantEmployee360 {
  employeeId: string; name: string; code: string; jobTitle: string; departmentName: string | null;
  branchName: string | null; managerName: string | null; employmentType: string | null;
  employmentStatus: string | null; hiredAt: string | null; probationEnd: string | null;
  linkedUser: { id: string; userName: string; role: string | null; permissions: string[] } | null;
  skills: Array<{ skill: string; level: number; expiry: string | null; certifiedAt: string | null }>;
  requiredSkillsMissing: string[];
  trainings: Array<{ course: string; status: string; score: number | null; certificateExpiry: string | null }>;
  certificatesAlert: Array<{ kind: string; name: string; expiry: string; expired: boolean }>;
  attendance30: { presentDays: number; absentDays: number; lateDays: number; overtimeMinutes: number; leaveDays: number };
  pendingLeaves: number;
  productivity30: { orders: number; revenue: number };
  finance: { baseSalary: number; pendingCommissions: number } | null;
}

export interface RestaurantStaffingCoverage extends RestaurantStaffingRequirement {
  scheduledCount: number;
  presentCount: number;
  scheduledShortage: number;
  presentShortage: number;
}

const AREA_LABELS = new Map<string, string>(RESTAURANT_STAFF_AREAS.map((area) => [area.id, area.label]));

function isValidDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function matchesJobRole(jobTitle: string, jobRole: string): boolean {
  const title = jobTitle.trim().toLocaleLowerCase();
  const role = jobRole.trim().toLocaleLowerCase();
  return Boolean(title && role && (title.includes(role) || role.includes(title)));
}

export class RestaurantStaffService {
  private db = DatabaseManager.getInstance();
  private branchAccess = new BranchAccessService();
  private departmentAccess = new EmployeeDepartmentAccessService();
  private audit = new RestaurantAuditIntegrityService();

  private require(permission: 'restaurant.staff.view' | 'restaurant.staff.manage') {
    ModuleRegistryService.assertModuleEnabled('restaurant');
    const actor = AuthService.requireAuth();
    if (permission === 'restaurant.staff.view') {
      PermissionService.requireAny(actor, ['restaurant.staff.view', 'restaurant.staff.manage']);
    } else {
      PermissionService.require(actor, permission);
    }
    return actor;
  }

  public getWorkforceSnapshot(date: string): RestaurantStaffMember[] {
    const actor = this.require('restaurant.staff.view');
    if (!isValidDate(date)) throw new Error('تاريخ الحضور غير صالح.');

    const branchScope = this.branchAccess.sqlScope('e.branch_id', undefined, actor);
    const departmentScope = this.departmentAccess.sqlScope('e.department_id', actor);
    return this.db.query<RestaurantStaffMember>(
      `SELECT e.id, e.code, e.full_name AS name, e.job_title AS jobTitle,
              e.department_id AS departmentId, a.status AS attendanceStatus,
              a.check_in_at AS checkInAt, a.check_out_at AS checkOutAt,
              se.id AS scheduleEntryId, se.shift_id AS scheduleShiftId,
              se.work_center_id AS scheduleWorkCenterId,
              s.name AS scheduleShiftName, s.start_time AS scheduleStartTime,
              s.end_time AS scheduleEndTime, se.is_rest AS isRest,
              e.phone AS phone, e.photo_url AS photoUrl, e.hired_at AS hiredAt, e.status AS employmentStatus, b.name AS branchName
       FROM employees e
       LEFT JOIN branches b ON b.id = e.branch_id
       LEFT JOIN attendance a ON a.employee_id = e.id AND a.date = ?
       LEFT JOIN hr_shift_schedule_entries se
         ON se.employee_id = e.id AND se.branch_id = e.branch_id AND se.work_date = ?
        AND se.schedule_id = (
          SELECT hs.id FROM hr_shift_schedules hs
          WHERE hs.branch_id = e.branch_id AND hs.status = 'published'
            AND hs.start_date <= ? AND hs.end_date >= ?
          ORDER BY COALESCE(hs.published_at, hs.created_at) DESC, hs.created_at DESC
          LIMIT 1
        )
       LEFT JOIN attendance_shifts s ON s.id = se.shift_id
       WHERE e.is_active = 1 AND COALESCE(e.status, 'ACTIVE') NOT IN ('SUSPENDED', 'TERMINATED', 'INACTIVE')
         AND ${branchScope.clause} AND ${departmentScope.clause}
       ORDER BY e.job_title, e.full_name`,
      [date, date, date, date, ...branchScope.params, ...departmentScope.params],
    ).map((row) => ({ ...row, isRest: Boolean(row.isRest) }));
  }

  /**
   * Financial view of the branch staff for one month (YYYY-MM): base salary, tips/commissions still
   * pending and the HR payroll run result when one exists. Approval and posting stay in HR payroll.
   */
  public getFinancialSnapshot(month: string): RestaurantStaffFinance[] {
    const actor = this.require('restaurant.staff.view');
    PermissionService.requireAny(actor, ['employees.payroll.view', 'employees.payroll.manage']);
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error('الشهر غير صالح.');
    const branchScope = this.branchAccess.sqlScope('e.branch_id', undefined, actor);
    const departmentScope = this.departmentAccess.sqlScope('e.department_id', actor);
    return this.db.query<{
      employeeId: string; name: string; jobTitle: string; baseSalary: number | null;
      pendingMinor: number | null; payrollStatus: string | null; payrollNet: number | null;
    }>(
      `SELECT e.id AS employeeId, e.full_name AS name, e.job_title AS jobTitle, e.base_salary / 100.0 AS baseSalary,
              (SELECT SUM(c.commission_amount) FROM commissions c
                WHERE c.employee_id = e.id AND c.period_month = ? AND c.status = 'PENDING') AS pendingMinor,
              (SELECT r.status FROM payroll_run_items i JOIN payroll_runs r ON r.id = i.payroll_run_id
                WHERE i.employee_id = e.id AND r.period = ? LIMIT 1) AS payrollStatus,
              (SELECT i.net_amount FROM payroll_run_items i JOIN payroll_runs r ON r.id = i.payroll_run_id
                WHERE i.employee_id = e.id AND r.period = ? LIMIT 1) AS payrollNet
       FROM employees e
       WHERE e.is_active = 1 AND COALESCE(e.status, 'ACTIVE') NOT IN ('SUSPENDED', 'TERMINATED', 'INACTIVE')
         AND ${branchScope.clause} AND ${departmentScope.clause}
       ORDER BY e.job_title, e.full_name`,
      [month, month, month, ...branchScope.params, ...departmentScope.params],
    ).map((row) => {
      const baseSalary = Number(row.baseSalary ?? 0);
      const pendingCommissions = Number(row.pendingMinor ?? 0) / 100;
      return {
        employeeId: row.employeeId, name: row.name, jobTitle: row.jobTitle, baseSalary, pendingCommissions,
        estimatedDue: Math.round((baseSalary + pendingCommissions) * 100) / 100,
        payrollStatus: row.payrollStatus, payrollNet: row.payrollNet == null ? null : Number(row.payrollNet),
      };
    });
  }

  /** Absence, lateness, overtime and approved-leave totals per employee for a date range. */
  public getAttendanceSummary(from: string, to: string): RestaurantAttendanceSummary[] {
    const actor = this.require('restaurant.staff.view');
    if (!isValidDate(from) || !isValidDate(to) || from > to) throw new Error('الفترة غير صالحة.');
    const branchScope = this.branchAccess.sqlScope('e.branch_id', undefined, actor);
    const departmentScope = this.departmentAccess.sqlScope('e.department_id', actor);
    return this.db.query<RestaurantAttendanceSummary>(
      `SELECT e.id AS employeeId, e.full_name AS name, e.job_title AS jobTitle,
              COALESCE(SUM(CASE WHEN a.status IN ('PRESENT','LATE') THEN 1 ELSE 0 END), 0) AS presentDays,
              COALESCE(SUM(CASE WHEN a.status = 'ABSENT' THEN 1 ELSE 0 END), 0) AS absentDays,
              COALESCE(SUM(CASE WHEN a.status = 'LATE' OR a.late_minutes > 0 THEN 1 ELSE 0 END), 0) AS lateDays,
              COALESCE(SUM(a.late_minutes), 0) AS lateMinutes,
              COALESCE(SUM(a.overtime_minutes), 0) AS overtimeMinutes,
              COALESCE(SUM(CASE WHEN a.status = 'LEAVE' THEN 1 ELSE 0 END), 0) AS leaveDays
       FROM employees e
       LEFT JOIN attendance a ON a.employee_id = e.id AND a.date BETWEEN ? AND ?
       WHERE e.is_active = 1 AND COALESCE(e.status, 'ACTIVE') NOT IN ('SUSPENDED', 'TERMINATED', 'INACTIVE')
         AND ${branchScope.clause} AND ${departmentScope.clause}
       GROUP BY e.id ORDER BY e.job_title, e.full_name`,
      [from, to, ...branchScope.params, ...departmentScope.params],
    );
  }

  public getOvertimeRecords(from: string, to: string): RestaurantOvertimeRow[] {
    const actor = this.require('restaurant.staff.view');
    if (!isValidDate(from) || !isValidDate(to) || from > to) throw new Error('الفترة غير صالحة.');
    const branchScope = this.branchAccess.sqlScope('e.branch_id', undefined, actor);
    const departmentScope = this.departmentAccess.sqlScope('e.department_id', actor);
    return this.db.query<{ attendanceId: string; employeeId: string; status: string; checkInAt: string | null; lateMinutes: number | null; employeeName: string; date: string; overtimeMinutes: number; approved: number; checkOutAt: string | null }>(
      `SELECT a.id AS attendanceId, a.employee_id AS employeeId, a.status, a.check_in_at AS checkInAt, a.late_minutes AS lateMinutes, e.full_name AS employeeName, a.date, a.overtime_minutes AS overtimeMinutes,
              a.overtime_approved AS approved, a.check_out_at AS checkOutAt
       FROM attendance a JOIN employees e ON e.id = a.employee_id
       WHERE a.date BETWEEN ? AND ? AND a.overtime_minutes > 0 AND ${branchScope.clause} AND ${departmentScope.clause}
       ORDER BY a.date DESC, e.full_name LIMIT 200`,
      [from, to, ...branchScope.params, ...departmentScope.params],
    ).map((r) => ({
      attendanceId: r.attendanceId, employeeId: r.employeeId, status: r.status, checkInAt: r.checkInAt,
      lateMinutes: Number(r.lateMinutes ?? 0), employeeName: r.employeeName, date: r.date,
      overtimeMinutes: Number(r.overtimeMinutes), approved: Boolean(r.approved), hasCheckOut: Boolean(r.checkOutAt),
    }));
  }

  /** Upcoming not-yet-started operation shifts each employee is rostered on (candidates for a swap). */
  public getSwappableShifts(fromDate: string): RestaurantSwappableShift[] {
    const actor = this.require('restaurant.staff.view');
    if (!isValidDate(fromDate)) throw new Error('التاريخ غير صالح.');
    const branchScope = this.branchAccess.sqlScope('e.branch_id', undefined, actor);
    const departmentScope = this.departmentAccess.sqlScope('e.department_id', actor);
    return this.db.query<RestaurantSwappableShift>(
      `SELECT st.employee_id AS employeeId, os.id AS shiftId,
              os.shift_number || ' — ' || os.business_date || ' ' || substr(os.scheduled_start, 12, 5) AS label
       FROM operation_shift_staff st
       JOIN operation_shifts os ON os.id = st.operation_shift_id
       JOIN employees e ON e.id = st.employee_id
       WHERE os.status = 'PLANNED' AND os.business_date >= ? AND st.status NOT IN ('ABSENT', 'LEAVE')
         AND e.is_active = 1 AND ${branchScope.clause} AND ${departmentScope.clause}
       ORDER BY os.business_date, os.scheduled_start LIMIT 500`,
      [fromDate, ...branchScope.params, ...departmentScope.params],
    );
  }

  public getShiftSwapRequests(): RestaurantSwapRow[] {
    const actor = this.require('restaurant.staff.view');
    const branchScope = this.branchAccess.sqlScope('e.branch_id', undefined, actor);
    const departmentScope = this.departmentAccess.sqlScope('e.department_id', actor);
    return this.db.query<RestaurantSwapRow>(
      `SELECT w.id, e.full_name AS requesterName, t.full_name AS targetName,
              rs.shift_number || ' (' || rs.business_date || ')' AS requesterShift,
              ts.shift_number || ' (' || ts.business_date || ')' AS targetShift,
              w.status, w.requested_at AS requestedAt
       FROM operation_shift_swap_requests w
       JOIN employees e ON e.id = w.requester_employee_id
       JOIN employees t ON t.id = w.target_employee_id
       JOIN operation_shifts rs ON rs.id = w.requester_shift_id
       JOIN operation_shifts ts ON ts.id = w.target_shift_id
       WHERE ${branchScope.clause} AND ${departmentScope.clause}
       ORDER BY w.requested_at DESC LIMIT 100`,
      [...branchScope.params, ...departmentScope.params],
    );
  }

  public getSchedules(): RestaurantScheduleRow[] {
    const actor = this.require('restaurant.staff.view');
    const scope = this.branchAccess.sqlScope('branch_id', undefined, actor);
    return this.db.query<RestaurantScheduleRow>(
      `SELECT id, name, start_date AS startDate, end_date AS endDate, status FROM hr_shift_schedules
       WHERE ${scope.clause} AND status <> 'cancelled' ORDER BY start_date DESC LIMIT 30`,
      scope.params,
    );
  }

  public getScheduleEntries(scheduleId: string): RestaurantScheduleEntryRow[] {
    const actor = this.require('restaurant.staff.view');
    const scope = this.branchAccess.sqlScope('se.branch_id', undefined, actor);
    return this.db.query<{ id: string; employeeName: string; workDate: string; shiftName: string | null; isRest: number; workCenterId: string | null }>(
      `SELECT se.id, e.full_name AS employeeName, se.work_date AS workDate, s.name AS shiftName,
              se.is_rest AS isRest, se.work_center_id AS workCenterId
       FROM hr_shift_schedule_entries se
       JOIN employees e ON e.id = se.employee_id
       LEFT JOIN attendance_shifts s ON s.id = se.shift_id
       WHERE se.schedule_id = ? AND ${scope.clause}
       ORDER BY se.work_date, e.full_name LIMIT 1000`,
      [scheduleId, ...scope.params],
    ).map((r) => ({
      id: r.id, employeeName: r.employeeName, workDate: r.workDate, shiftName: r.shiftName, isRest: Boolean(r.isRest),
      area: r.workCenterId?.startsWith(RESTAURANT_STAFF_AREA_PREFIX)
        ? AREA_LABELS.get(r.workCenterId.slice(RESTAURANT_STAFF_AREA_PREFIX.length)) ?? null : null,
    }));
  }

  /** Staff suspended from HR, so a manager can reactivate them. */
  public getSuspendedStaff(): RestaurantSuspendedStaff[] {
    const actor = this.require('restaurant.staff.view');
    const branchScope = this.branchAccess.sqlScope('e.branch_id', undefined, actor);
    const departmentScope = this.departmentAccess.sqlScope('e.department_id', actor);
    return this.db.query<RestaurantSuspendedStaff>(
      `SELECT e.id, e.code, e.full_name AS name, e.job_title AS jobTitle FROM employees e
       WHERE e.status = 'SUSPENDED' AND ${branchScope.clause} AND ${departmentScope.clause} ORDER BY e.full_name`,
      [...branchScope.params, ...departmentScope.params],
    );
  }

  /** Stores a small profile photo (PNG/JPEG/WebP data URL, max ~300 KB) on the employee record. */
  public setEmployeePhoto(employeeId: string, dataUrl: string | null): void {
    const actor = this.require('restaurant.staff.manage');
    PermissionService.require(actor, 'employees.update');
    if (dataUrl !== null) {
      const match = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl);
      if (!match) throw new Error('الصورة يجب أن تكون PNG أو JPEG أو WebP.');
      if ((match[2].length * 3) / 4 > 300 * 1024) throw new Error('حجم الصورة يتجاوز 300 كيلوبايت.');
    }
    const branchScope = this.branchAccess.sqlScope('e.branch_id', undefined, actor);
    const departmentScope = this.departmentAccess.sqlScope('e.department_id', actor);
    const found = this.db.query<{ id: string }>(
      `SELECT e.id FROM employees e WHERE e.id = ? AND ${branchScope.clause} AND ${departmentScope.clause}`,
      [employeeId, ...branchScope.params, ...departmentScope.params],
    )[0];
    if (!found) throw new Error('الموظف غير موجود ضمن نطاقك.');
    this.db.run('UPDATE employees SET photo_url = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [dataUrl, employeeId]);
    this.audit.record({
      actor, action: dataUrl ? 'تحديث صورة موظف' : 'حذف صورة موظف', recordId: employeeId,
      newValues: { hasPhoto: dataUrl !== null },
    });
  }

  public getTransferBranches(): Array<{ id: string; name: string }> {
    const actor = this.require('restaurant.staff.view');
    return this.branchAccess.getSelectableBranches(actor).map((b) => ({ id: b.id, name: b.name }));
  }

  /** Assigns a rostered employee to a station for the day of an existing schedule entry. */
  public assignStation(scheduleEntryId: string, area: RestaurantStaffArea): void {
    const actor = this.require('restaurant.staff.manage');
    const label = AREA_LABELS.get(area);
    if (!label) throw new Error('محطة العمل غير صالحة.');
    const scope = this.branchAccess.sqlScope('branch_id', undefined, actor);
    const entry = this.db.query<{ id: string; workCenterId: string | null; isRest: number }>(
      `SELECT id, work_center_id AS workCenterId, is_rest AS isRest FROM hr_shift_schedule_entries
       WHERE id = ? AND ${scope.clause}`,
      [scheduleEntryId, ...scope.params],
    )[0];
    if (!entry) throw new Error('بند الجدول غير موجود ضمن نطاقك.');
    if (entry.isRest) throw new Error('الموظف في يوم راحة؛ لا يمكن تعيينه على محطة.');
    this.db.run('UPDATE hr_shift_schedule_entries SET work_center_id = ? WHERE id = ?',
      [`${RESTAURANT_STAFF_AREA_PREFIX}${area}`, scheduleEntryId]);
    this.audit.record({
      actor, action: 'تعيين موظف على محطة مطعم', recordId: scheduleEntryId,
      oldValues: { workCenterId: entry.workCenterId }, newValues: { workCenterId: `${RESTAURANT_STAFF_AREA_PREFIX}${area}`, area },
    });
  }

  public getShiftTemplates(): Array<{ id: string; name: string; startTime: string; endTime: string }> {
    const actor = this.require('restaurant.staff.view');
    const scope = this.branchAccess.sqlScope('s.branch_id', undefined, actor);
    return this.db.query(
      `SELECT s.id, s.name, s.start_time AS startTime, s.end_time AS endTime
       FROM attendance_shifts s
       WHERE s.is_active = 1 AND ${scope.clause}
       ORDER BY s.start_time, s.name`,
      scope.params,
    );
  }

  public getStaffingRequirements(): RestaurantStaffingRequirement[] {
    const actor = this.require('restaurant.staff.view');
    const branchScope = this.branchAccess.sqlScope('r.branch_id', undefined, actor);
    const rows = this.db.query<{
      id: string;
      areaId: string;
      areaLabel: string;
      shiftId: string;
      shiftName: string;
      jobRole: string;
      requiredCount: number;
    }>(
      `SELECT r.id, r.work_center_id AS areaId, r.work_center_name AS areaLabel,
              r.shift_id AS shiftId, s.name AS shiftName, r.job_role AS jobRole,
              r.required_count AS requiredCount
       FROM hr_shift_labor_requirements r
       JOIN attendance_shifts s ON s.id = r.shift_id AND s.branch_id = r.branch_id
       WHERE r.work_center_id LIKE ? AND ${branchScope.clause}
       ORDER BY s.start_time, r.work_center_name, r.job_role`,
      [`${RESTAURANT_STAFF_AREA_PREFIX}%`, ...branchScope.params],
    );
    return rows.map((row) => {
      const area = row.areaId.slice(RESTAURANT_STAFF_AREA_PREFIX.length) as RestaurantStaffArea;
      return {
        id: row.id,
        area,
        areaLabel: AREA_LABELS.get(area) ?? row.areaLabel,
        shiftId: row.shiftId,
        shiftName: row.shiftName,
        jobRole: row.jobRole,
        requiredCount: Number(row.requiredCount),
      };
    });
  }

  public getStaffingCoverage(date: string): RestaurantStaffingCoverage[] {
    if (!isValidDate(date)) throw new Error('تاريخ الحضور غير صالح.');
    const employees = this.getWorkforceSnapshot(date);
    return this.getStaffingRequirements().map((requirement) => {
      const matches = employees.filter((employee) =>
        matchesJobRole(employee.jobTitle, requirement.jobRole));
      const scheduledCount = matches.filter((employee) =>
        employee.scheduleShiftId === requirement.shiftId
        && employee.scheduleWorkCenterId === `${RESTAURANT_STAFF_AREA_PREFIX}${requirement.area}`
        && !employee.isRest).length;
      const presentCount = matches.filter((employee) =>
        employee.scheduleShiftId === requirement.shiftId
        && employee.scheduleWorkCenterId === `${RESTAURANT_STAFF_AREA_PREFIX}${requirement.area}`
        && Boolean(employee.checkInAt)
        && employee.attendanceStatus !== 'ABSENT'
        && employee.attendanceStatus !== 'LEAVE').length;
      return {
        ...requirement,
        scheduledCount,
        presentCount,
        scheduledShortage: Math.max(0, requirement.requiredCount - scheduledCount),
        presentShortage: Math.max(0, requirement.requiredCount - presentCount),
      };
    });
  }

  /** Comprehensive employee file: role/department/branch/manager, linked system account + permissions,
   *  skills vs required, trainings/certificates (food-safety included), attendance, productivity, finance. */
  public getEmployee360(employeeId: string): RestaurantEmployee360 {
    const actor = this.require('restaurant.staff.view');
    const branchScope = this.branchAccess.sqlScope('e.branch_id', undefined, actor);
    const departmentScope = this.departmentAccess.sqlScope('e.department_id', actor);
    const e = this.db.query<any>(`SELECT e.id, e.code, e.full_name AS name, e.job_title AS jobTitle, e.employment_type AS employmentType,
            e.status AS employmentStatus, e.hired_at AS hiredAt, e.probation_end_date AS probationEnd, e.user_id AS userId, e.base_salary AS baseSalaryMinor,
            d.name AS departmentName, b.name AS branchName, m.full_name AS managerName
        FROM employees e LEFT JOIN departments d ON d.id = e.department_id LEFT JOIN branches b ON b.id = e.branch_id
        LEFT JOIN employees m ON m.id = e.manager_employee_id
        WHERE e.id = ? AND ${branchScope.clause} AND ${departmentScope.clause}`, [employeeId, ...branchScope.params, ...departmentScope.params])[0];
    if (!e) throw new Error('الموظف غير موجود ضمن نطاقك.');
    const q = (sql: string, ps: unknown[] = []): any[] => { try { return this.db.query<any>(sql, ps); } catch { return []; } };
    let linkedUser: RestaurantEmployee360['linkedUser'] = null;
    if (e.userId) {
      const u = q(`SELECT id, username AS userName, role FROM users WHERE id = ?`, [e.userId])[0];
      if (u) {
        let perms: string[] = [];
        try { perms = this.db.query<{ permission: string }>(`SELECT DISTINCT permission FROM role_permissions WHERE role = ?`, [u.role]).map((r) => r.permission); } catch { /* role store differs */ }
        linkedUser = { id: u.id, userName: u.userName, role: u.role ?? null, permissions: perms };
      }
    }
    const skills = q(`SELECT s.name AS skill, es.level, es.expiry, es.certified_at AS certifiedAt FROM employee_skills es JOIN skills s ON s.id = es.skill_id WHERE es.employee_id = ? ORDER BY s.name`, [employeeId])
      .map((r: any) => ({ skill: r.skill, level: Number(r.level) || 0, expiry: r.expiry ?? null, certifiedAt: r.certifiedAt ?? null }));
    const required = q(`SELECT s.name AS skill FROM job_skills js JOIN skills s ON s.id = js.skill_id WHERE lower(js.job_title) = lower(?)`, [e.jobTitle]).map((r: any) => r.skill);
    const requiredSkillsMissing = required.filter((s: string) => !skills.some((x: any) => x.skill === s));
    const trainings = q(`SELECT c.name AS course, te.status, te.score, te.certificate_expiry AS certificateExpiry FROM training_enrollments te JOIN training_courses c ON c.id = te.course_id WHERE te.employee_id = ? ORDER BY te.created_at DESC LIMIT 30`, [employeeId])
      .map((r: any) => ({ course: r.course, status: r.status, score: r.score == null ? null : Number(r.score), certificateExpiry: r.certificateExpiry ?? null }));
    const today = new Date().toISOString().slice(0, 10);
    const soon = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
    const certificatesAlert: RestaurantEmployee360['certificatesAlert'] = [];
    for (const s of skills) if (s.expiry && s.expiry <= soon) certificatesAlert.push({ kind: 'مهارة/شهادة', name: s.skill, expiry: s.expiry, expired: s.expiry < today });
    for (const t of trainings) if (t.certificateExpiry && t.certificateExpiry <= soon) certificatesAlert.push({ kind: 'تدريب', name: t.course, expiry: t.certificateExpiry, expired: t.certificateExpiry < today });
    if (e.probationEnd && e.probationEnd <= soon) certificatesAlert.push({ kind: 'فترة اختبار', name: e.jobTitle, expiry: e.probationEnd, expired: e.probationEnd < today });
    const from30 = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
    const att = this.getAttendanceSummary(from30, today).find((a) => a.employeeId === employeeId);
    const pendingLeaves = Number(q(`SELECT COUNT(*) AS n FROM employee_leaves WHERE employee_id = ? AND status = 'PENDING'`, [employeeId])[0]?.n || 0);
    let productivity30 = { orders: 0, revenue: 0 };
    if (e.userId) {
      const pr = q(`SELECT COUNT(*) AS orders, COALESCE(SUM(total_amount),0) AS minor FROM restaurant_orders WHERE waiter_id = ? AND status = 'BILLED' AND date(created_at) >= date(?)`, [e.userId, from30])[0];
      if (pr) productivity30 = { orders: Number(pr.orders) || 0, revenue: Math.round((Number(pr.minor) || 0)) / 100 };
    }
    let finance: RestaurantEmployee360['finance'] = null;
    try {
      const month = today.slice(0, 7);
      const pend = Number(q(`SELECT COALESCE(SUM(commission_amount),0) AS v FROM commissions WHERE employee_id = ? AND period_month = ? AND status = 'PENDING'`, [employeeId, month])[0]?.v || 0);
      finance = { baseSalary: Math.round(Number(e.baseSalaryMinor ?? 0)) / 100, pendingCommissions: pend / 100 };
    } catch { /* finance optional */ }
    return {
      employeeId, name: e.name, code: e.code, jobTitle: e.jobTitle, departmentName: e.departmentName ?? null,
      branchName: e.branchName ?? null, managerName: e.managerName ?? null, employmentType: e.employmentType ?? null,
      employmentStatus: e.employmentStatus ?? null, hiredAt: e.hiredAt ?? null, probationEnd: e.probationEnd ?? null,
      linkedUser, skills, requiredSkillsMissing, trainings, certificatesAlert,
      attendance30: att ? { presentDays: att.presentDays, absentDays: att.absentDays, lateDays: att.lateDays, overtimeMinutes: att.overtimeMinutes, leaveDays: att.leaveDays } : { presentDays: 0, absentDays: 0, lateDays: 0, overtimeMinutes: 0, leaveDays: 0 },
      pendingLeaves, productivity30, finance,
    };
  }

  /** Expiring/expired certifications, skills, trainings and probations across in-scope staff. */
  public getComplianceAlerts(days = 30): Array<{ employeeId: string; name: string; jobTitle: string; kind: string; name2: string; expiry: string; expired: boolean }> {
    this.require('restaurant.staff.view');
    const ids = this.getWorkforceSnapshot(new Date().toISOString().slice(0, 10)).map((m) => m.id);
    const out: RestaurantEmployee360['certificatesAlert'] & { employeeId: string; name: string; jobTitle: string }[] = [] as any;
    const result: Array<{ employeeId: string; name: string; jobTitle: string; kind: string; name2: string; expiry: string; expired: boolean }> = [];
    for (const id of ids) {
      try {
        const p = this.getEmployee360(id);
        for (const a of p.certificatesAlert) result.push({ employeeId: id, name: p.name, jobTitle: p.jobTitle, kind: a.kind, name2: a.name, expiry: a.expiry, expired: a.expired });
      } catch { /* skip */ }
    }
    void out; void days;
    return result.sort((a, b) => a.expiry.localeCompare(b.expiry));
  }

  /** Labor cost as % of restaurant sales for a month (payroll net when a run exists, else base salaries + pending commissions). */
  public getLaborCostRatio(month: string): { month: string; laborCost: number; revenue: number; ratioPct: number | null; basis: string } {
    const actor = this.require('restaurant.staff.view'); void actor;
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error('الشهر غير صالح.');
    const from = `${month}-01`;
    const to = new Date(new Date(`${month}-01T00:00:00Z`).getTime() + 32 * 86400000).toISOString().slice(0, 8) + '28';
    const rev = this.db.query<{ minor: number }>(`SELECT COALESCE(SUM(total_amount),0) AS minor FROM restaurant_orders WHERE status = 'BILLED' AND substr(date(created_at),1,7) = ?`, [month])[0];
    const revenue = Math.round(Number(rev?.minor ?? 0)) / 100;
    let laborCost = 0; let basis = 'رواتب أساسية + عمولات معلقة';
    try {
      const run = this.db.query<{ v: number }>(`SELECT COALESCE(SUM(i.net_amount),0) AS v FROM payroll_run_items i JOIN payroll_runs r ON r.id = i.payroll_run_id WHERE r.period = ?`, [month])[0];
      if (Number(run?.v) > 0) { laborCost = Math.round(Number(run.v)) / 100; basis = 'صافي كشف رواتب الشهر'; }
    } catch { /* no payroll run */ }
    if (!laborCost) {
      const fin = this.getFinancialSnapshot(month);
      laborCost = Math.round(fin.reduce((s, f) => s + f.estimatedDue, 0) * 100) / 100;
    }
    void to;
    return { month, laborCost: Math.round(laborCost * 100) / 100, revenue, ratioPct: revenue > 0 ? Math.round((laborCost / revenue) * 10000) / 100 : null, basis };
  }

  /** Self-service: schedule + pending leaves for the employee linked to the current user. */
  public getSelfSchedule(): { employeeId: string; name: string; jobTitle: string; upcoming: Array<{ workDate: string; shiftName: string | null; startTime: string | null; endTime: string | null; isRest: boolean }>; pendingLeaves: number } | null {
    const actor = this.require('restaurant.staff.view');
    const emp = this.db.query<{ id: string; name: string; jobTitle: string }>(`SELECT id, full_name AS name, job_title AS jobTitle FROM employees WHERE user_id = ? LIMIT 1`, [actor.id])[0];
    if (!emp) return null;
    const today = new Date().toISOString().slice(0, 10);
    const upcoming = this.db.query<any>(`SELECT se.work_date AS workDate, s.name AS shiftName, s.start_time AS startTime, s.end_time AS endTime, se.is_rest AS isRest
      FROM hr_shift_schedule_entries se LEFT JOIN attendance_shifts s ON s.id = se.shift_id
      WHERE se.employee_id = ? AND se.work_date >= ? ORDER BY se.work_date LIMIT 31`, [emp.id, today])
      .map((r: any) => ({ workDate: r.workDate, shiftName: r.shiftName ?? null, startTime: r.startTime ?? null, endTime: r.endTime ?? null, isRest: Boolean(r.isRest) }));
    const pendingLeaves = Number(this.db.query<{ n: number }>(`SELECT COUNT(*) AS n FROM employee_leaves WHERE employee_id = ? AND status = 'PENDING'`, [emp.id])[0]?.n || 0);
    return { employeeId: emp.id, name: emp.name, jobTitle: emp.jobTitle, upcoming, pendingLeaves };
  }

  public saveStaffingRequirement(input: {
    id?: string;
    area: RestaurantStaffArea;
    shiftId: string;
    jobRole: string;
    requiredCount: number;
  }): RestaurantStaffingRequirement {
    const actor = this.require('restaurant.staff.manage');
    const areaLabel = AREA_LABELS.get(input.area);
    const jobRole = input.jobRole.trim();
    if (!areaLabel) throw new Error('منطقة العمل غير صالحة.');
    if (!jobRole || jobRole.length > 100) throw new Error('المسمى الوظيفي مطلوب وبحد أقصى 100 حرف.');
    if (!Number.isInteger(input.requiredCount) || input.requiredCount < 1 || input.requiredCount > 500) {
      throw new Error('العدد المطلوب يجب أن يكون بين 1 و500.');
    }

    const branchId = this.branchAccess.getCurrentBranchId(actor);
    const shift = this.db.query<{ name: string }>(
      'SELECT name FROM attendance_shifts WHERE id = ? AND branch_id = ? AND is_active = 1',
      [input.shiftId, branchId],
    )[0];
    if (!shift) throw new Error('الوردية غير نشطة أو لا تتبع الفرع الحالي.');

    const workCenterId = `${RESTAURANT_STAFF_AREA_PREFIX}${input.area}`;
    const requirementId = input.id || `rstreq_${uuidv4().replace(/-/g, '').slice(0, 16)}`;
    const existing = input.id
      ? this.db.query<{
        id: string;
        workCenterId: string;
        workCenterName: string;
        shiftId: string;
        jobRole: string;
        requiredCount: number;
      }>(
        `SELECT id, work_center_id AS workCenterId, work_center_name AS workCenterName,
                shift_id AS shiftId, job_role AS jobRole, required_count AS requiredCount
         FROM hr_shift_labor_requirements
         WHERE id = ? AND branch_id = ? AND work_center_id LIKE ?`,
        [input.id, branchId, `${RESTAURANT_STAFF_AREA_PREFIX}%`],
      )[0]
      : undefined;
    if (input.id && !existing) throw new Error('احتياج العمالة غير موجود ضمن الفرع الحالي.');
    const duplicate = this.db.query<{ id: string }>(
      `SELECT id FROM hr_shift_labor_requirements
       WHERE branch_id = ? AND work_center_id = ? AND shift_id = ?
         AND lower(job_role) = lower(?) LIMIT 1`,
      [branchId, workCenterId, input.shiftId, jobRole],
    )[0];
    if (duplicate && duplicate.id !== requirementId) {
      throw new Error('احتياج هذا المسمى ومنطقة العمل والوردية موجود بالفعل.');
    }

    this.db.run(
      existing
        ? `UPDATE hr_shift_labor_requirements
           SET work_center_id = ?, work_center_name = ?, shift_id = ?, job_role = ?,
               required_count = ?, is_approved = 1, updated_at = CURRENT_TIMESTAMP
           WHERE id = ? AND branch_id = ?`
        : `INSERT INTO hr_shift_labor_requirements
             (id, branch_id, work_center_id, work_center_name, shift_id, job_role,
              required_count, required_skills_json, is_approved)
           VALUES (?, ?, ?, ?, ?, ?, ?, '[]', 1)`,
      existing
        ? [workCenterId, areaLabel, input.shiftId, jobRole, input.requiredCount, requirementId, branchId]
        : [requirementId, branchId, workCenterId, areaLabel, input.shiftId, jobRole, input.requiredCount],
    );
    this.audit.record({
      actor,
      action: existing ? 'تعديل احتياج عمالة المطعم' : 'إضافة احتياج عمالة المطعم',
      recordId: requirementId,
      oldValues: existing ?? null,
      newValues: {
        branchId, area: input.area, shiftId: input.shiftId, shiftName: shift.name,
        jobRole, requiredCount: input.requiredCount,
      },
    });

    const saved = this.getStaffingRequirements().find((row) => row.id === requirementId);
    if (!saved) throw new Error('تم حفظ الاحتياج لكن تعذر تحميله.');
    return saved;
  }
}
