import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { BranchAccessService } from '../src/services/domains/auth/BranchAccessService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { ModuleRegistryService } from '../src/services/domains/config/ModuleRegistryService.ts';
import { RestaurantWorkforcePlanService } from '../src/services/domains/restaurant/RestaurantWorkforcePlanService.ts';
import { RestaurantStaffService } from '../src/services/domains/restaurant/RestaurantStaffService.ts';

async function boot() {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  await PermissionService.seed();
  const user = AuthService.login('admin', 'admin123');
  user.mustChangePassword = false;
  user.securityKeySetupRequired = false;
  AuthService.setCurrentUser(user);
  if (!ModuleRegistryService.isModuleEnabled('restaurant')) ModuleRegistryService.activate('restaurant', user);
  return { db, user };
}

test('forecast demand becomes shift headcount per area, can be applied, and productivity uses scheduled hours', async () => {
  const { db, user } = await boot();
  const branchId = new BranchAccessService().getCurrentBranchId(user);
  const sfx = Date.now();
  const shiftId = `shift_wfp_${sfx}`;
  db.run(`INSERT INTO attendance_shifts (id, branch_id, name, start_time, end_time, created_by) VALUES (?, ?, 'غداء', '12:00', '14:00', ?)`, [shiftId, branchId, user.id]);

  // 3 past weeks of the same weekday: 20 dine-in orders at 12:xx, 2 items each
  const customerId = db.query<{ id: string }>(`SELECT id FROM customers LIMIT 1`)[0]?.id ?? 'c1';
  const warehouseId = db.query<{ id: string }>(`SELECT id FROM warehouses LIMIT 1`)[0]?.id ?? 'w1';
  let weekday = 0;
  const days: string[] = [];
  for (let w = 1; w <= 3; w += 1) {
    const d = new Date(); d.setDate(d.getDate() - 7 * w);
    weekday = d.getDay();
    days.push(d.toISOString().slice(0, 10));
  }
  days.forEach((day, di) => {
    for (let n = 0; n < 20; n += 1) {
      const id = `ord_wfp_${sfx}_${di}_${n}`;
      db.run(
        `INSERT INTO restaurant_orders (id, order_number, branch_id, customer_id, warehouse_id, status, service_mode, discount_minor, created_at)
         VALUES (?, ?, ?, ?, ?, 'BILLED', 'DINE_IN', 0, ?)`,
        [id, `W-${sfx}-${di}-${n}`, branchId, customerId, warehouseId, `${day}T12:${String(n).padStart(2, '0')}:00.000Z`]
      );
      db.run(
        `INSERT INTO restaurant_order_items (id, order_id, product_id, quantity, unit_price_minor, kitchen_status)
         VALUES (?, ?, ?, 2, 5000, 'SERVED')`,
        [`it_${id}`, id, 'p_wfp']
      );
    }
  });

  const plan = new RestaurantWorkforcePlanService();
  const result = plan.suggestShiftStaffing({ weekday });
  const get = (area: string) => result.suggestions.find((s) => s.shiftId === shiftId && s.area === area);
  assert.equal(get('DINING')?.suggested, 3);   // 20 orders/h ÷ 8
  assert.equal(get('KITCHEN')?.suggested, 2);  // 40 items/h ÷ 25
  assert.equal(get('CASHIER')?.suggested, 1);  // 20 orders/h ÷ 30
  assert.equal(get('DELIVERY'), undefined);    // no delivery demand, no requirement

  // applying creates requirements with default roles, then is idempotent (updates the single row)
  const staff = new RestaurantStaffService();
  const applied = plan.applyShiftStaffing([{ area: 'DINING', shiftId, count: 3 }, { area: 'KITCHEN', shiftId, count: 2 }]);
  assert.equal(applied.applied, 2);
  assert.equal(staff.getStaffingRequirements().filter((r) => r.shiftId === shiftId).length, 2);
  plan.applyShiftStaffing([{ area: 'DINING', shiftId, count: 4 }]);
  const dining = staff.getStaffingRequirements().filter((r) => r.shiftId === shiftId && r.area === 'DINING');
  assert.equal(dining.length, 1);
  assert.equal(dining[0].requiredCount, 4);
  assert.equal(plan.suggestShiftStaffing({ weekday }).suggestions.find((s) => s.shiftId === shiftId && s.area === 'DINING')!.delta, -1);

  // productivity: one cook scheduled on a past day for 2 hours, kitchen output 40 items that day range
  const employeeId = `emp_wfp_${sfx}`;
  const scheduleId = `sched_wfp_${sfx}`;
  db.run(`INSERT INTO employees (id, code, full_name, phone, job_title, hired_at, branch_id, is_active) VALUES (?, ?, 'طباخ', '01000000555', 'طاهٍ', ?, ?, 1)`, [employeeId, `WFP-${sfx}`, days[0], branchId]);
  db.run(`INSERT INTO hr_shift_schedules (id, branch_id, name, start_date, end_date, status, created_by, published_at) VALUES (?, ?, 'جدول', ?, ?, 'published', ?, CURRENT_TIMESTAMP)`, [scheduleId, branchId, days[0], days[0], user.id]);
  db.run(`INSERT INTO hr_shift_schedule_entries (id, schedule_id, branch_id, employee_id, work_date, shift_id, is_rest, work_center_id) VALUES (?, ?, ?, ?, ?, ?, 0, 'restaurant:KITCHEN')`, [`e_wfp_${sfx}`, scheduleId, branchId, employeeId, days[0], shiftId]);
  const rows = plan.getAreaProductivity(days[0], days[0]);
  const kitchen = rows.find((r) => r.area === 'KITCHEN')!;
  assert.equal(kitchen.staffHours, 2);
  assert.equal(kitchen.output, 40);
  assert.equal(kitchen.outputPerStaffHour, 20);
  assert.equal(kitchen.utilizationPct, 80);
  assert.equal(kitchen.status, 'BALANCED');
  assert.equal(rows.find((r) => r.area === 'DINING')!.status, 'NO_DATA');
});

test('area capacities are stored, audited, validated and drive the suggestions', async () => {
  await boot();
  const plan = new RestaurantWorkforcePlanService();
  assert.equal(plan.getCapacities().ordersPerWaiterHour, 8);
  const saved = plan.setCapacities({ ordersPerWaiterHour: 10 });
  assert.equal(saved.ordersPerWaiterHour, 10);
  assert.equal(plan.getCapacities().ordersPerWaiterHour, 10);
  assert.equal(plan.suggestShiftStaffing({ weekday: 1 }).capacities.ordersPerWaiterHour, 10);
  assert.throws(() => plan.setCapacities({ kitchenItemsPerCookHour: 0 }));
  assert.throws(() => plan.setCapacities({ ordersPerCashierHour: Number.NaN }));
  plan.setCapacities({ ordersPerWaiterHour: 8 });
});
