import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { BranchAccessService } from '../src/services/domains/auth/BranchAccessService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { ModuleRegistryService } from '../src/services/domains/config/ModuleRegistryService.ts';
import { AttendanceService } from '../src/services/domains/hr/AttendanceService.ts';
import { LeaveService } from '../src/services/domains/hr/LeaveService.ts';
import { RestaurantStaffService } from '../src/services/domains/restaurant/RestaurantStaffService.ts';
import { RestaurantTaskService } from '../src/services/domains/restaurant/RestaurantTaskService.ts';
import { RestaurantWaiterPayService } from '../src/services/domains/restaurant/RestaurantWaiterPayService.ts';

async function boot() {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  await PermissionService.seed();
  const user = AuthService.login('admin', 'admin123');
  user.mustChangePassword = false;
  user.securityKeySetupRequired = false;
  AuthService.setCurrentUser(user);
  if (!ModuleRegistryService.isModuleEnabled('restaurant')) ModuleRegistryService.activate('restaurant', user);
  const branchId = new BranchAccessService().getCurrentBranchId(user);
  return { db, user, branchId };
}

function addEmployee(db: DatabaseManager, branchId: string, sfx: string, name: string, userId?: string) {
  const id = `emp_hrops_${sfx}`;
  db.run(
    `INSERT INTO employees (id, code, full_name, phone, job_title, hired_at, joined_date, branch_id, is_active, user_id)
     VALUES (?, ?, ?, '01000000777', 'ويتر', '2025-01-01', '2025-01-01', ?, 1, ?)`,
    [id, `HO-${sfx}`, name, branchId, userId ?? null]
  );
  return id;
}

test('tasks: priority/checklist, edit, cancel, checklist gates submission and daily series regenerate once', async () => {
  const { db, user, branchId } = await boot();
  const sfx = `${Date.now()}`;
  const employeeId = addEmployee(db, branchId, `t${sfx}`, 'موظف مهام', user.id);
  db.run('UPDATE employees SET user_id = ? WHERE id = ?', [user.id, employeeId]);
  const tasks = new RestaurantTaskService();

  const yesterday = new Date(Date.now() - 86_400_000).toISOString();
  const created = tasks.createTask({
    title: `فحص حرارة ${sfx}`, assigneeEmployeeId: employeeId, dueAt: yesterday, priority: 'URGENT', category: 'TEMPERATURE_CHECK',
    area: 'الثلاجة', checklist: ['قراءة الحرارة', 'تصوير'], recurrence: 'DAILY',
  });
  assert.equal(created.priority, 'URGENT');
  assert.equal(created.checklist.length, 2);
  assert.equal(created.recurrence, 'DAILY');
  assert.throws(() => tasks.createTask({ title: 'x', assigneeEmployeeId: employeeId, recurrence: 'DAILY' }), /موعد تسليم/);

  const edited = tasks.updateTask(created.id, { title: `فحص حرارة معدل ${sfx}`, priority: 'HIGH' });
  assert.equal(edited.priority, 'HIGH');
  assert.equal(edited.checklist.length, 2);

  assert.throws(() => tasks.submitTask(created.id), /قائمة المراجعة/);
  tasks.setChecklistItem(created.id, 0, true);
  tasks.setChecklistItem(created.id, 1, true);
  assert.throws(() => tasks.submitTask(created.id), /دليلاً/);

  const today = new Date().toISOString().slice(0, 10);
  assert.ok(tasks.generateRecurringTasks(today) >= 1);
  assert.equal(tasks.generateRecurringTasks(today), 0, 'second run is idempotent');
  const series = tasks.getTasks().filter((t) => t.seriesId === created.id);
  assert.equal(series.length, 2);
  const fresh = series.find((t) => t.id !== created.id)!;
  assert.ok(fresh.checklist.every((i) => !i.done), 'new occurrence starts with an unticked checklist');

  assert.throws(() => tasks.cancelTask(fresh.id), /سبب الإلغاء/);
  const cancelled = tasks.cancelTask(fresh.id, 'إيقاف السلسلة');
  assert.equal(cancelled.status, 'CANCELLED');
  assert.equal(cancelled.recurrence, 'NONE');
});

test('tips: hours method weights by attendance, participation splits equally, service charge joins the pool', async () => {
  const { db, user, branchId } = await boot();
  const sfx = `${Date.now()}`;
  const a = addEmployee(db, branchId, `a${sfx}`, 'ويتر أ');
  const b = addEmployee(db, branchId, `b${sfx}`, 'ويتر ب');
  const day = '2030-03-10';
  db.run(`INSERT INTO attendance (id, employee_id, date, status, check_in_at, check_out_at) VALUES (?, ?, ?, 'PRESENT', ?, ?)`,
    [`att_a_${sfx}`, a, day, `${day}T09:00:00`, `${day}T17:00:00`]);
  db.run(`INSERT INTO attendance (id, employee_id, date, status, check_in_at, check_out_at) VALUES (?, ?, ?, 'PRESENT', ?, ?)`,
    [`att_b_${sfx}`, b, day, `${day}T09:00:00`, `${day}T13:00:00`]);
  const seedTips = (n: number, minorEach: number) => {
    for (let i = 0; i < n; i += 1) {
      db.run(`INSERT INTO restaurant_order_tips (id, order_id, invoice_id, branch_id, waiter_id, tip_minor, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [`tip_ho_${sfx}_${n}_${i}`, `o_${sfx}_${n}_${i}`, `i_${sfx}_${n}_${i}`, branchId, user.id, minorEach, `${day}T12:00:00`]);
    }
  };
  const pay = new RestaurantWaiterPayService();

  seedTips(3, 10_000); // 300.00
  const res = pay.distributeTips({ from: day, to: day, branchId, method: 'HOURS', waitersPct: 100, waiterEmployeeIds: [a, b], kitchenEmployeeIds: [] });
  assert.equal(res.total, 300);
  const rows = db.query<{ employee_id: string; commission_amount: number; notes: string }>(
    `SELECT employee_id, commission_amount, notes FROM commissions WHERE source_id LIKE ?`, [`restaurant_tips:${res.distributionId}:%`]);
  const amount = (id: string) => rows.find((r) => r.employee_id === id)!.commission_amount;
  assert.equal(amount(a), 20_000, '8h of 12h');
  assert.equal(amount(b), 10_000, '4h of 12h');
  assert.match(rows[0].notes, /ساعات العمل/);

  const day2 = '2030-03-11';
  db.run(`INSERT INTO restaurant_order_tips (id, order_id, invoice_id, branch_id, waiter_id, tip_minor, created_at) VALUES (?, ?, ?, ?, ?, 10000, ?)`,
    [`tip_ho2_${sfx}`, `o2_${sfx}`, `i2_${sfx}`, branchId, user.id, `${day2}T12:00:00`]);
  const res2 = pay.distributeTips({ from: day2, to: day2, branchId, method: 'PARTICIPATION', waitersPct: 70, waiterEmployeeIds: [a], kitchenEmployeeIds: [b] });
  const rows2 = db.query<{ commission_amount: number }>(`SELECT commission_amount FROM commissions WHERE source_id LIKE ?`, [`restaurant_tips:${res2.distributionId}:%`]);
  assert.deepEqual(rows2.map((r) => r.commission_amount).sort(), [5000, 5000]);

  assert.throws(() => pay.distributeTips({ from: day2, to: day2, branchId, waitersPct: 50, waiterEmployeeIds: [a], kitchenEmployeeIds: [b] }), /غير موزعة/);
  assert.throws(() => pay.distributeTips({ from: day2, to: day2, branchId, waitersPct: 50, serviceChargePct: 120, waiterEmployeeIds: [a], kitchenEmployeeIds: [b] }), /نسبة الخدمة/);
});

test('staff: attendance summary, station assignment and financial snapshot', async () => {
  const { db, user, branchId } = await boot();
  const sfx = `${Date.now()}`;
  const emp = addEmployee(db, branchId, `s${sfx}`, 'موظف طاقم');
  db.run('UPDATE employees SET base_salary = 500000 WHERE id = ?', [emp]);
  const day = '2030-04-01';
  db.run(`INSERT INTO attendance (id, employee_id, date, status, late_minutes, overtime_minutes) VALUES (?, ?, ?, 'LATE', 20, 30)`, [`att_s_${sfx}`, emp, day]);
  db.run(`INSERT INTO attendance (id, employee_id, date, status) VALUES (?, ?, '2030-04-02', 'ABSENT')`, [`att_s2_${sfx}`, emp]);
  const staff = new RestaurantStaffService();
  const row = staff.getAttendanceSummary('2030-04-01', '2030-04-30').find((r) => r.employeeId === emp)!;
  assert.equal(row.absentDays, 1);
  assert.equal(row.lateMinutes, 20);
  assert.equal(row.overtimeMinutes, 30);
  assert.ok(staff.getOvertimeRecords('2030-04-01', '2030-04-30').some((o) => o.date === day && !o.approved));
  assert.throws(() => staff.getAttendanceSummary('2030-05-01', '2030-04-01'), /الفترة/);

  const shiftId = `shift_ho_${sfx}`;
  db.run(`INSERT INTO attendance_shifts (id, branch_id, name, start_time, end_time, created_by) VALUES (?, ?, 'ص', '08:00', '16:00', ?)`, [shiftId, branchId, user.id]);
  const scheduleId = `sched_ho_${sfx}`;
  db.run(`INSERT INTO hr_shift_schedules (id, branch_id, name, start_date, end_date, status, created_by) VALUES (?, ?, 'ج', '2030-04-01', '2030-04-07', 'draft', ?)`, [scheduleId, branchId, user.id]);
  const entryId = `se_ho_${sfx}`;
  db.run(`INSERT INTO hr_shift_schedule_entries (id, schedule_id, branch_id, employee_id, work_date, shift_id, is_rest) VALUES (?, ?, ?, ?, '2030-04-01', ?, 0)`, [entryId, scheduleId, branchId, emp, shiftId]);
  staff.assignStation(entryId, 'KITCHEN');
  assert.equal(staff.getScheduleEntries(scheduleId).find((e) => e.id === entryId)?.area, 'المطبخ');
  assert.throws(() => staff.assignStation('missing', 'KITCHEN'), /غير موجود/);

  const fin = staff.getFinancialSnapshot('2030-04').find((r) => r.employeeId === emp)!;
  assert.equal(fin.baseSalary, 5000);
  assert.throws(() => staff.getFinancialSnapshot('2030-13'), /الشهر/);
});

test('service charge: configured share joins the staff pool once and marks orders distributed', async () => {
  const { db, user, branchId } = await boot();
  const sfx = `${Date.now()}`;
  const a = addEmployee(db, branchId, `sc${sfx}`, 'ويتر خدمة');
  const customerId = db.query<{ id: string }>(`SELECT id FROM customers LIMIT 1`)[0]?.id ?? 'c1';
  const warehouseId = db.query<{ id: string }>(`SELECT id FROM warehouses LIMIT 1`)[0]?.id ?? 'w1';
  const day = '2031-05-05';
  for (let i = 0; i < 2; i += 1) {
    db.run(
      `INSERT INTO restaurant_orders (id, order_number, branch_id, customer_id, warehouse_id, status, service_mode, discount_minor, service_charge_minor, created_at)
       VALUES (?, ?, ?, ?, ?, 'BILLED', 'DINE_IN', 0, 10000, ?)`,
      [`ord_sc_${sfx}_${i}`, `SC-${sfx}-${i}`, branchId, customerId, warehouseId, `${day}T13:00:00`]
    );
  }
  const pay = new RestaurantWaiterPayService();
  assert.equal(pay.getTipsSummary(day, day, branchId).serviceCharge, 200);
  const res = pay.distributeTips({ from: day, to: day, branchId, waitersPct: 100, serviceChargePct: 50, waiterEmployeeIds: [a], kitchenEmployeeIds: [] });
  assert.equal(res.total, 100, '50% of 200 service charge');
  assert.equal(pay.getTipsSummary(day, day, branchId).serviceCharge, 0);
  assert.throws(() => pay.distributeTips({ from: day, to: day, branchId, waitersPct: 100, serviceChargePct: 50, waiterEmployeeIds: [a], kitchenEmployeeIds: [] }), /غير موزعة/);
  assert.ok(user.id);
});

test('staff: photo validation/storage and suspended list for reactivation', async () => {
  const { db, branchId } = await boot();
  const sfx = `${Date.now()}`;
  const emp = addEmployee(db, branchId, `p${sfx}`, 'موظف صورة');
  const staff = new RestaurantStaffService();
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
  staff.setEmployeePhoto(emp, png);
  assert.equal(staff.getWorkforceSnapshot('2030-06-01').find((m) => m.id === emp)?.photoUrl, png);
  assert.throws(() => staff.setEmployeePhoto(emp, 'data:text/html;base64,AAAA'), /PNG/);
  assert.throws(() => staff.setEmployeePhoto(emp, `data:image/png;base64,${'A'.repeat(500_000)}`), /300/);
  assert.throws(() => staff.setEmployeePhoto('missing', png), /غير موجود/);
  staff.setEmployeePhoto(emp, null);
  assert.equal(staff.getWorkforceSnapshot('2030-06-01').find((m) => m.id === emp)?.photoUrl, null);

  db.run(`UPDATE employees SET status = 'SUSPENDED' WHERE id = ?`, [emp]);
  assert.ok(staff.getSuspendedStaff().some((p) => p.id === emp));
  assert.ok(!staff.getWorkforceSnapshot('2030-06-01').some((m) => m.id === emp));
});

test('overtime without check-out: manual checkout becomes a correction, then overtime can be approved', async () => {
  const { db, branchId } = await boot();
  const sfx = `${Date.now()}`;
  const emp = addEmployee(db, branchId, `ot${sfx}`, 'موظف إضافي');
  const day = '2025-02-03';
  db.run(`INSERT INTO attendance (id, employee_id, date, status, check_in_at, overtime_minutes) VALUES (?, ?, ?, 'PRESENT', ?, 60)`,
    [`att_ot_${sfx}`, emp, day, `${day}T09:00:00`]);
  const staff = new RestaurantStaffService();
  const row = staff.getOvertimeRecords(day, day).find((r) => r.employeeId === emp)!;
  assert.equal(row.hasCheckOut, false);
  assert.throws(() => AttendanceService.approveOvertime(row.attendanceId), /ساعات إضافية مكتملة/);

  const saved = AttendanceService.saveManualRecord({
    employeeId: emp, date: day, status: 'PRESENT', lateMinutes: 0, overtimeMinutes: 60,
    checkInAt: row.checkInAt, checkOutAt: `${day}T18:00:00`,
  });
  assert.equal(saved.pendingApproval, true);
  const correction = AttendanceService.getCorrectionRequests().find((c) => c.employeeId === emp)!;
  AttendanceService.decideCorrection(correction.id, true, '');
  AttendanceService.approveOvertime(row.attendanceId);
  assert.equal(staff.getOvertimeRecords(day, day).find((r) => r.employeeId === emp)?.approved, true);
});

test('leave: returned-for-edit request can be edited and resubmitted by the manager', async () => {
  const { db, branchId } = await boot();
  const sfx = `${Date.now()}`;
  const emp = addEmployee(db, branchId, `lv${sfx}`, 'موظف إجازة');
  const leaves = new LeaveService();
  const created = await leaves.requestLeave({ employeeId: emp, leaveType: 'UNPAID', startDate: '2031-07-01', endDate: '2031-07-02', reason: 'أول' });
  assert.equal(created.status, 'PENDING');
  assert.ok(leaves.getRequests({ from: '2031-07-01', to: '2031-07-31' }).some((l) => l.id === created.id));
  await leaves.returnForEdit(created.id, 'غيّر التاريخ');
  assert.equal(leaves.getRequest(created.id).status, 'RETURNED_FOR_EDIT');
  const again = await leaves.resubmitRequest(created.id, { employeeId: emp, leaveType: 'UNPAID', startDate: '2031-07-03', endDate: '2031-07-04', reason: 'معدل' });
  assert.equal(again.status, 'PENDING');
  assert.equal(again.startDate, '2031-07-03');
});
