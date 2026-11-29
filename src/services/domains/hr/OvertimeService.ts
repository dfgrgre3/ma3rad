import { v4 as uuidv4 } from 'uuid';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { PermissionService } from '../auth/PermissionService';
import { ModuleRegistryService } from '../config/ModuleRegistryService';

export type OvertimeApprovalStatus = 'PENDING' | 'APPROVED' | 'REJECTED';
export type OvertimeExecutionStatus = 'PENDING' | 'APPROVED' | 'SETTLED' | 'REJECTED';

export interface OvertimeRequest {
  id: string;
  employeeId: string;
  employeeName: string;
  department: string | null;
  requestDate: string;
  requestedHours: number;
  executedHours: number;
  approvedForPayrollHours: number;
  reason: string | null;
  status: OvertimeApprovalStatus;
  executionStatus: OvertimeExecutionStatus;
  approvedBy: string | null;
  approvedAt: string | null;
  createdAt: string;
}

export class OvertimeService {
  private static get db() {
    return DatabaseManager.getInstance();
  }

  private static requireManage() {
    const actor = AuthService.getCurrentUser();
    if (!actor) throw new Error('يجب تسجيل الدخول أولاً.');
    PermissionService.requireAny(actor, ['employees.attendance.manage', 'employees.manage', 'employees.payroll.manage']);
    return actor;
  }

  private static ensureTables() {
    this.db.run(`
      CREATE TABLE IF NOT EXISTS hr_overtime_requests (
        id TEXT PRIMARY KEY,
        employee_id TEXT NOT NULL,
        employee_name TEXT NOT NULL,
        department TEXT,
        request_date TEXT NOT NULL,
        requested_hours REAL NOT NULL,
        executed_hours REAL NOT NULL DEFAULT 0,
        approved_for_payroll_hours REAL NOT NULL DEFAULT 0,
        reason TEXT,
        status TEXT NOT NULL DEFAULT 'PENDING',
        execution_status TEXT NOT NULL DEFAULT 'PENDING',
        approved_by TEXT,
        approved_at TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);
  }

  static listRequests(employeeId?: string): OvertimeRequest[] {
    this.ensureTables();
    const sql = employeeId
      ? `SELECT id, employee_id AS employeeId, employee_name AS employeeName, department,
                request_date AS requestDate, requested_hours AS requestedHours,
                executed_hours AS executedHours, approved_for_payroll_hours AS approvedForPayrollHours,
                reason, status, execution_status AS executionStatus,
                approved_by AS approvedBy, approved_at AS approvedAt, created_at AS createdAt
         FROM hr_overtime_requests WHERE employee_id = ? ORDER BY request_date DESC, created_at DESC`
      : `SELECT id, employee_id AS employeeId, employee_name AS employeeName, department,
                request_date AS requestDate, requested_hours AS requestedHours,
                executed_hours AS executedHours, approved_for_payroll_hours AS approvedForPayrollHours,
                reason, status, execution_status AS executionStatus,
                approved_by AS approvedBy, approved_at AS approvedAt, created_at AS createdAt
         FROM hr_overtime_requests ORDER BY request_date DESC, created_at DESC`;
    return this.db.query<OvertimeRequest>(sql, employeeId ? [employeeId] : []);
  }

  static createRequest(input: {
    employeeId: string;
    employeeName: string;
    department?: string;
    requestDate: string;
    requestedHours: number;
    reason?: string;
  }): OvertimeRequest {
    this.requireManage();
    this.ensureTables();
    if (input.requestedHours <= 0) {
      throw new Error('عدد ساعات العمل الإضافي المطلوبة يجب أن يكون أكبر من صفر.');
    }
    const id = `ot_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    this.db.run(
      `INSERT INTO hr_overtime_requests
       (id, employee_id, employee_name, department, request_date, requested_hours, reason, status, execution_status)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'PENDING', 'PENDING')`,
      [id, input.employeeId, input.employeeName, input.department || null, input.requestDate, input.requestedHours, input.reason || null]
    );
    return this.listRequests(input.employeeId).find((r) => r.id === id)!;
  }

  static approveRequest(id: string): OvertimeRequest {
    const actor = this.requireManage();
    this.ensureTables();
    const existing = this.db.query<{ id: string; status: string }>(
      `SELECT id, status FROM hr_overtime_requests WHERE id = ?`,
      [id]
    )[0];
    if (!existing) throw new Error('طلب العمل الإضافي غير موجود.');
    if (existing.status !== 'PENDING') throw new Error('تم البت في طلب العمل الإضافي مسبقاً.');

    const now = new Date().toISOString();
    this.db.run(
      `UPDATE hr_overtime_requests SET status = 'APPROVED', approved_by = ?, approved_at = ? WHERE id = ?`,
      [actor.id, now, id]
    );
    return this.listRequests().find((r) => r.id === id)!;
  }

  static rejectRequest(id: string): OvertimeRequest {
    const actor = this.requireManage();
    this.ensureTables();
    const existing = this.db.query<{ id: string; status: string }>(
      `SELECT id, status FROM hr_overtime_requests WHERE id = ?`,
      [id]
    )[0];
    if (!existing) throw new Error('طلب العمل الإضافي غير موجود.');
    const now = new Date().toISOString();
    this.db.run(
      `UPDATE hr_overtime_requests SET status = 'REJECTED', execution_status = 'REJECTED', approved_by = ?, approved_at = ? WHERE id = ?`,
      [actor.id, now, id]
    );
    return this.listRequests().find((r) => r.id === id)!;
  }

  static recordExecution(id: string, executedHours: number): OvertimeRequest {
    this.requireManage();
    this.ensureTables();
    const existing = this.db.query<{ id: string; status: string; requestedHours: number }>(
      `SELECT id, status, requested_hours AS requestedHours FROM hr_overtime_requests WHERE id = ?`,
      [id]
    )[0];
    if (!existing) throw new Error('طلب العمل الإضافي غير موجود.');
    if (existing.status !== 'APPROVED') {
      throw new Error('لا يمكن تسجيل تنفيذ عمل إضافي قبل اعتماد الطلب.');
    }
    if (executedHours < 0) {
      throw new Error('ساعات التنفيذ لا يمكن أن تكون سالبة.');
    }
    // مطابقة التنفيذ مع الموافقة: لا تتجاوز الساعات المعتمدة للرواتب الساعات الموافق عليها
    const approvedForPayroll = Math.min(executedHours, existing.requestedHours);
    this.db.run(
      `UPDATE hr_overtime_requests
       SET executed_hours = ?, approved_for_payroll_hours = ?, execution_status = 'APPROVED'
       WHERE id = ?`,
      [executedHours, approvedForPayroll, id]
    );
    return this.listRequests().find((r) => r.id === id)!;
  }
}
