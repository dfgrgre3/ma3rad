import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { EmployeeService } from '../src/services/domains/hr/EmployeeService.ts';
import { AttendanceService } from '../src/services/domains/hr/AttendanceService.ts';
import { AttendanceTimeService } from '../src/services/domains/hr/AttendanceTimeService.ts';
import { HrRecordStoreService } from '../src/services/domains/hr/HrRecordStoreService.ts';

async function setupEmployee(name: string, phone: string, date: string, shiftId?: string) {
  const db = DatabaseManager.getInstance();
  const employee = EmployeeService.create({
    name, location: 'اختبار', role: 'فني', phone, email: '', baseSalary: 2600,
    salaryType: 'MONTHLY', status: 'ACTIVE', joinedDate: '2020-09-01',
  });
  const shift = AttendanceService.saveShift({
    name: `وردية ${employee.id}`, startTime: '09:00', endTime: '17:00', breakMinutes: 0, graceMinutes: 0,
    overtimeAfterMinutes: 0, workdays: [0, 1, 2, 3, 4, 5, 6],
  });
  AttendanceService.assignShift(employee.id, shift.id, '2020-09-01');
  const osId = `os_${employee.id}`;
  db.run(
    `INSERT INTO operation_shifts (id, shift_number, definition_id, branch_id, business_date, scheduled_start, scheduled_end, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'CLOSED')`,
    [osId, `OS-${employee.id}`, shift.id, employee.branchId, date, `${date}T09:00:00`, `${date}T17:00:00`]);
  db.run(
    `INSERT INTO operation_shift_staff (id, operation_shift_id, employee_id, role, status, check_in_at, check_out_at, late_minutes, overtime_minutes)
     VALUES (?, ?, ?, 'STAFF', 'PRESENT', ?, ?, 0, 60)`,
    [`st_${employee.id}`, osId, employee.id, `${date}T09:00:00`, `${date}T18:00:00`]);
  AttendanceTimeService.syncDailySummary(employee.id, date, 'usr_admin');
  const daily = db.query<any>('SELECT id FROM attendance WHERE employee_id=? AND date=?', [employee.id, date])[0];
  AttendanceService.approveOvertime(daily.id);
  return employee;
}

test('attendance overtime is paid only up to hours authorised by an approved overtime request', async () => {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  await PermissionService.seed();
  AuthService.login('admin', 'admin123');
  { const u = AuthService.getCurrentUser(); if (u) u.mustChangePassword = false; }
  const date = '2020-09-07';

  const free = await setupEmployee('موظف بلا طلبات', '0109100001', date);
  // No overtime request exists anywhere yet: attendance behaviour is unchanged.
  let run = EmployeeService.calculatePayrollRun('2020-09');
  assert.equal(run.items.find((r) => r.employeeId === free.id)!.overtimeMinutes, 60);

  const covered = await setupEmployee('موظف بطلب معتمد', '0109100002', date);
  const uncovered = await setupEmployee('موظف بلا تغطية', '0109100003', date);
  db.run("DELETE FROM payroll_runs WHERE period = '2020-09'");
  HrRecordStoreService.replaceAll('overtime_requests', [
    { id: 'ot_a', status: 'APPROVED', date, employees: [{ employeeId: covered.id, authorizedHours: 0.5, requestedHours: 1, executionStatus: 'APPROVED' }] },
    { id: 'ot_b', status: 'PENDING', date, employees: [{ employeeId: uncovered.id, authorizedHours: 1, requestedHours: 1, executionStatus: 'PENDING_REVIEW' }] },
  ] as any);

  run = EmployeeService.calculatePayrollRun('2020-09');
  assert.equal(run.items.find((r) => r.employeeId === covered.id)!.overtimeMinutes, 30, 'capped at the authorised half hour');
  assert.equal(run.items.find((r) => r.employeeId === uncovered.id)!.overtimeMinutes, 0, 'a pending request authorises nothing');
  assert.equal(run.items.find((r) => r.employeeId === free.id)!.overtimeMinutes, 0, 'enforced once the module is in use');
});
