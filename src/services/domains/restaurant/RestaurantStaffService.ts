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
              s.end_time AS scheduleEndTime, se.is_rest AS isRest
       FROM employees e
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
