import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { EmployeeOrganizationService } from '../src/services/domains/hr/EmployeeOrganizationService.ts';
import { EmployeeService } from '../src/services/domains/hr/EmployeeService.ts';
import { HrMovementsService } from '../src/services/domains/hr/HrMovementsService.ts';

async function bootstrap() {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  await PermissionService.seed();
  AuthService.login('admin', 'admin123');
  { const __u = AuthService.getCurrentUser(); if (__u) __u.mustChangePassword = false; }
  return db;
}

test('hr organization service manages structure, grades, cost centers, transfers and lifecycle', async () => {
  await bootstrap();
  const service = new EmployeeOrganizationService();
  const department = service.createDepartment({ name: 'قسم اختبار' });
  service.updateDepartmentStructure(department.id, { requiredHeadcount: 2 });
  const grade = service.createJobGrade({ name: 'درجة اختبار', level: 1, minSalary: 100, maxSalary: 200 });
  const costCenter = service.createCostCenter({ code: 'CC1', name: 'مركز اختبار' });
  assert.ok(service.getOrgTree().length >= 1);
  assert.ok(service.getVacancies().some((row) => row.departmentId === department.id));
  const employee = (await import('../src/services/domains/hr/EmployeeService.ts')).EmployeeService.create({
    name: 'موظف نقل', location: 'اختبار', role: 'موظف', phone: '0109000099', email: '',
    baseSalary: 1000, salaryType: 'MONTHLY', status: 'ACTIVE', joinedDate: '2020-08-01',
  });
  const transfer = service.transferEmployee({
    employeeId: employee.id,
    toDepartmentId: department.id,
    toJobTitle: 'موظف نقل',
    toGradeId: grade.id,
    transferDate: '2020-08-15',
    reason: 'اختبار',
  });
  assert.equal(transfer.employeeId, employee.id);
  assert.ok(service.getTransfers(employee.id).length >= 1);
  const event = service.addLifecycleEvent({
    employeeId: employee.id,
    eventType: 'PROMOTION',
    eventDate: '2020-08-20',
    fromValue: 'موظف',
    toValue: 'مشرف',
    notes: 'اختبار',
  });
  assert.equal(event.eventType, 'PROMOTION');
  assert.ok(service.getLifecycleEvents(employee.id).length >= 1);
  service.deactivateJobGrade(grade.id);
  service.deactivateCostCenter(costCenter.id);
});

test('HR movement execution applies supported fields and does not hide unsupported fields', async () => {
  const db = await bootstrap();
  const org = new EmployeeOrganizationService();
  const suffix = Date.now();
  const department = org.createDepartment({ name: `قسم حركة ${suffix}` });
  const grade = org.createJobGrade({ name: `درجة حركة ${suffix}`, level: 2, minSalary: 100, maxSalary: 5000 });
  const costCenter = org.createCostCenter({ code: `CC${suffix}`, name: `مركز حركة ${suffix}` });
  const employee = EmployeeService.create({
    name: `موظف حركة ${suffix}`, location: 'اختبار', role: 'موظف', phone: `010${String(suffix).slice(-8)}`,
    email: '', baseSalary: 1000, salaryType: 'MONTHLY', status: 'ACTIVE', joinedDate: '2020-08-01',
  });
  const manager = EmployeeService.create({
    name: `مدير حركة ${suffix}`, location: 'اختبار', role: 'مدير', phone: `011${String(suffix).slice(-8)}`,
    email: '', baseSalary: 2000, salaryType: 'MONTHLY', status: 'ACTIVE', joinedDate: '2020-08-01',
  });
  const movement = HrMovementsService.createMovement({
    employeeId: employee.id, movementType: 'PROMOTION',
    currentDepartment: '', currentDivision: '', currentFactory: '', currentJobTitle: employee.role,
    currentGrade: '', currentCostCenter: '', currentShift: '', currentManager: '', currentSalary: 1000,
    newDepartment: department.id, newDivision: '', newFactory: '', newJobTitle: 'مشرف',
    newGrade: grade.id, newCostCenter: costCenter.id, newShift: '', newManager: manager.id, newSalary: 1500,
    reason: 'اختبار تنفيذ الحركة', requestDate: '2026-01-01', effectiveDate: '2026-01-02', requestedBy: 'admin',
  });
  HrMovementsService.submitForApproval(movement.id);
  HrMovementsService.approve(movement.id);
  assert.equal(HrMovementsService.execute(movement.id).status, 'EXECUTED');

  const employeeRow = db.query<{
    jobTitle: string; role: string; departmentId: string; managerEmployeeId: string;
    jobGradeId: string; costCenterId: string; baseSalary: number;
  }>(
    `SELECT job_title AS jobTitle, role, department_id AS departmentId,
            manager_employee_id AS managerEmployeeId, job_grade_id AS jobGradeId,
            cost_center_id AS costCenterId, base_salary / 100.0 AS baseSalary
     FROM employees WHERE id = ?`,
    [employee.id]
  )[0];
  assert.deepEqual(employeeRow, {
    jobTitle: 'مشرف', role: 'مشرف', departmentId: department.id, managerEmployeeId: manager.id,
    jobGradeId: grade.id, costCenterId: costCenter.id, baseSalary: 1500,
  });

  const unsupported = HrMovementsService.createMovement({
    employeeId: employee.id, movementType: 'SHIFT_CHANGE',
    currentDepartment: '', currentDivision: '', currentFactory: '', currentJobTitle: 'مشرف',
    currentGrade: '', currentCostCenter: '', currentShift: '', currentManager: manager.id, currentSalary: 1500,
    newDepartment: '', newDivision: '', newFactory: '', newJobTitle: '',
    newGrade: '', newCostCenter: '', newShift: 'shift-not-supported', newManager: '', newSalary: 0,
    reason: 'اختبار حقل غير مدعوم', requestDate: '2026-01-01', effectiveDate: '2026-01-02', requestedBy: 'admin',
  });
  HrMovementsService.submitForApproval(unsupported.id);
  HrMovementsService.approve(unsupported.id);
  assert.throws(() => HrMovementsService.execute(unsupported.id), /غير مدعومة بعد/);
  assert.equal(HrMovementsService.getMovements(employee.id).find((row) => row.id === unsupported.id)?.status, 'APPROVED');
});
