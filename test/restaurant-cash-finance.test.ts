import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { ModuleRegistryService } from '../src/services/domains/config/ModuleRegistryService.ts';
import { CashierService } from '../src/services/domains/finance/CashierService.ts';
import type { User } from '../src/types/auth/identity.ts';

const mk = (id: string, role: User['role']): User => ({ id, username: id, fullName: id, role, isActive: true, createdAt: '', updatedAt: '' });

async function boot() {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  PermissionService.seed();
  return db;
}
const as = (u: User) => { AuthService.setCurrentUser(u); PermissionService.invalidate(u); };
const entry = (db: DatabaseManager, type: string, ref: string) => db.query<{ code: string; debit: number; credit: number }>(
  `SELECT a.code, l.debit, l.credit FROM journal_entries je JOIN journal_entry_lines l ON l.entry_id = je.id
   JOIN chart_of_accounts a ON a.id = l.account_id WHERE je.reference_type = ? AND je.reference_id = ? ORDER BY l.debit DESC`, [type, ref]);

test('restaurant finance account mapping validates accounts and prevents duplicate classifications', async () => {
  const db = await boot();
  const sfx = `${Date.now()}`;
  const admin = mk(`usr_rmap_${sfx}`, 'ADMIN');
  db.run(`INSERT OR REPLACE INTO users (id, username, password_hash, full_name, role, is_active) VALUES (?, ?, 'x', ?, 'ADMIN', 1)`, [admin.id, admin.username, admin.fullName]);
  db.run(`INSERT OR REPLACE INTO users_branches (user_id, branch_id) VALUES (?, 'br_main')`, [admin.id]);
  as(admin);
  if (!ModuleRegistryService.isModuleEnabled('restaurant')) ModuleRegistryService.activate('restaurant', admin);
  const { RestaurantSettingsService } = await import('../src/services/domains/restaurant/RestaurantSettingsService.ts');
  const settings = new RestaurantSettingsService();
  const base = settings.getFinanceAccountMapping();

  await assert.rejects(
    async () => settings.saveFinanceAccountMapping({
      ...base,
      labor: '5203',
      rent: '5203',
    }),
    /مكرر/
  );
  await assert.rejects(
    async () => settings.saveFinanceAccountMapping({
      ...base,
      labor: '999999',
    }),
    /غير موجود أو موقوف/
  );
  settings.saveFinanceAccountMapping({
    ...base,
    labor: '5202',
    rent: '5203',
  });
  assert.equal(settings.getFinanceAccountMapping().labor, '5202');
});

test('restaurant expense posts to its category account with a cost centre; bank deposit posts 1102/1101', async () => {
  const db = await boot();
  const sfx = `${Date.now()}a`;
  const admin = mk(`usr_rcf_admin_${sfx}`, 'ADMIN');
  db.run(`INSERT OR REPLACE INTO users (id, username, password_hash, full_name, role, is_active) VALUES (?, ?, 'x', ?, 'ADMIN', 1)`, [admin.id, admin.username, admin.fullName]);
  db.run(`INSERT OR REPLACE INTO users_branches (user_id, branch_id) SELECT ?, id FROM branches WHERE is_main = 1`, [admin.id]);
  as(admin);
  const cashier = new CashierService();
  const shift = await cashier.openShift('cr_main', admin.id, 0);

  const exp = await cashier.addExpense('كهرباء', 120, 'فاتورة الكهرباء', 'cr_main', shift.id, 'CASH', 'الشركة', admin.id);
  const row = db.query<{ account_code: string; cost_center_id: string | null }>('SELECT account_code, cost_center_id FROM expenses WHERE id = ?', [exp.id])[0];
  assert.equal(row.account_code, '5209');
  const lines = entry(db, 'EXPENSE', exp.id);
  assert.equal(lines[0].code, '5209');
  assert.equal(lines[0].debit, 12000);

  await assert.rejects(cashier.addExpense('إيجار', 500, 'إيجار', 'cr_main', shift.id, 'CASH', '', admin.id, { enforceReceipt: true }), /مستند إثبات/);

  await assert.rejects(cashier.recordCashMovement(shift.id, 'OUT', 50, ''), /سبب السحب/);
  const mv = await cashier.recordCashMovement(shift.id, 'OUT', 50, 'توريد للبنك', 'BANK');
  const bank = entry(db, 'CASH_MOVEMENT', mv.id);
  assert.deepEqual(bank.map((l) => l.code).sort(), ['1101', '1102']);
  assert.equal(bank.find((l) => l.code === '1102')!.debit, 5000);

  const count = await cashier.recordCashCount(shift.id, 0, 'جرد اختبار');
  assert.equal(typeof count.difference, 'number');
  await cashier.closeShift(shift.id, null, 'إغلاق');
});

test('cash variance: needs independent permission or another user\'s approval, and is posted to 5292', async () => {
  const db = await boot();
  const sfx = `${Date.now()}b`;
  const admin = mk(`usr_rcf_admin2_${sfx}`, 'ADMIN');
  const mgr = mk(`usr_rcf_mgr_${sfx}`, 'MANAGER');
  db.run(`INSERT OR REPLACE INTO users (id, username, password_hash, full_name, role, is_active) VALUES (?, ?, 'x', ?, 'ADMIN', 1), (?, ?, 'x', ?, 'MANAGER', 1)`,
    [admin.id, admin.username, admin.fullName, mgr.id, mgr.username, mgr.fullName]);
  db.run(`INSERT OR REPLACE INTO users_branches (user_id, branch_id) SELECT ?, id FROM branches WHERE is_main = 1`, [mgr.id]);
  db.run(`INSERT OR REPLACE INTO cash_registers (id, name, current_balance, is_default, is_active, branch_id) VALUES (?, 'Reg RCF', 0, 0, 1, 'br_main')`, [`cr_rcf_${sfx}`]);

  // Manager (no approve_variance permission) cannot settle their own shortage.
  db.run(`INSERT OR REPLACE INTO users_branches (user_id, branch_id) SELECT ?, id FROM branches WHERE is_main = 1`, [admin.id]);
  as(admin);
  const cashier = new CashierService();
  const shift = await cashier.openShift(`cr_rcf_${sfx}`, mgr.id, 100);
  for (const perm of ['ui.cashier.cashier.close_shift', 'approvals.create']) {
    db.run(`INSERT OR IGNORE INTO role_permissions (role_code, permission_code) VALUES ('MANAGER', ?)`, [perm]);
  }
  PermissionService.invalidate(mgr);
  as(mgr);
  await assert.rejects(cashier.closeShift(shift.id, 80, 'x', mgr.id, null, undefined, undefined), /سبب فرق/);
  await assert.rejects(cashier.closeShift(shift.id, 80, 'x', mgr.id, null, undefined, 'عجز', 'free-text-approval'), /طلب الموافقة غير موجود/);
  await assert.rejects(cashier.closeShift(shift.id, 80, 'x', mgr.id, null, undefined, 'عجز'), /تتطلب موافقة/);
  assert.equal(db.query<{ c: number }>(`SELECT COUNT(*) AS c FROM approval_requests WHERE payload LIKE ?`, [`%${shift.id}%`])[0].c, 1);
  assert.equal(db.query<{ status: string }>('SELECT status FROM cash_shifts WHERE id = ?', [shift.id])[0].status, 'OPEN');

  // Admin holds the independent permission → can settle directly; the shortage is posted.
  as(admin);
  const closed = await cashier.closeShift(shift.id, 80, 'x', admin.id, null, undefined, 'عجز في العدّ');
  assert.equal(closed.status, 'CLOSED');
  assert.equal(String(closed.approvalId ?? (closed as any).approval_id).startsWith('direct:'), true);
  const lines = entry(db, 'CASH_VARIANCE', shift.id);
  assert.equal(lines[0].code, '5292');
  assert.equal(lines[0].debit, 2000);
  assert.equal(lines[1].code, '1101');
});

test('labor and rent pools are allocated to branches by sales share and reconcile to the pool', async () => {
  const db = await boot();
  const { RestaurantFinanceService } = await import('../src/services/domains/restaurant/RestaurantFinanceService.ts');
  const admin = mk(`usr_rcf_alloc_${Date.now()}`, 'ADMIN');
  db.run(`INSERT OR REPLACE INTO users (id, username, password_hash, full_name, role, is_active) VALUES (?, ?, 'x', ?, 'ADMIN', 1)`, [admin.id, admin.username, admin.fullName]);
  as(admin);
  if (!ModuleRegistryService.isModuleEnabled('restaurant')) ModuleRegistryService.activate('restaurant', admin);
  db.run(`INSERT OR IGNORE INTO branches (id, name, code) VALUES ('br_alloc_a', 'فرع أ', 'ALA'), ('br_alloc_b', 'فرع ب', 'ALB')`);
  const { postLedgerEntry } = await import('../src/database/repositories/ledger.ts');
  const raw = db.getDatabase();
  const post = (ref: string, branchId: string, lines: Array<{ accountCode: string; debit: number; credit: number }>) =>
    postLedgerEntry(raw, { date: '2031-01-15', description: ref, referenceType: 'TEST_ALLOC', referenceId: ref, createdBy: admin.id, branchId, lines });
  post('s_a', 'br_alloc_a', [{ accountCode: '1101', debit: 750, credit: 0 }, { accountCode: '4101', debit: 0, credit: 750 }]);
  post('s_b', 'br_alloc_b', [{ accountCode: '1101', debit: 250, credit: 0 }, { accountCode: '4101', debit: 0, credit: 250 }]);
  post('labor', 'br_alloc_a', [{ accountCode: '5202', debit: 400, credit: 0 }, { accountCode: '1101', debit: 0, credit: 400 }]);
  post('rent', 'br_alloc_b', [{ accountCode: '5203', debit: 200, credit: 0 }, { accountCode: '1101', debit: 0, credit: 200 }]);

  const rep = new RestaurantFinanceService().getBranchAllocatedPnl('2031-01-01', '2031-01-31');
  const a = rep.branches.find((b) => b.branchId === 'br_alloc_a')!;
  const b = rep.branches.find((x) => x.branchId === 'br_alloc_b')!;
  assert.equal(rep.laborPool, 400);
  assert.equal(rep.rentPool, 200);
  assert.equal(a.salesSharePct, 75);
  assert.equal(a.allocatedLabor, 300);
  assert.equal(b.allocatedLabor, 100);
  assert.equal(a.allocatedRent, 150);
  assert.equal(b.allocatedRent, 50);
  assert.equal(a.netProfit, 750 - 300 - 150);
  assert.equal(b.netProfit, 250 - 100 - 50);
  assert.equal(a.allocatedLabor + b.allocatedLabor, rep.laborPool);
});

test('restaurant close reconciliation blocks open orders and cash mismatches', async () => {
  const db = await boot();
  const sfx = `${Date.now()}rc`;
  const admin = mk(`usr_rcf_recon_${sfx}`, 'ADMIN');
  db.run(
    `INSERT OR REPLACE INTO users (id, username, password_hash, full_name, role, is_active)
     VALUES (?, ?, 'x', ?, 'ADMIN', 1)`,
    [admin.id, admin.username, admin.fullName],
  );
  db.run(
    `INSERT OR REPLACE INTO users_branches (user_id, branch_id) VALUES (?, 'br_main')`,
    [admin.id],
  );
  as(admin);
  if (!ModuleRegistryService.isModuleEnabled('restaurant')) ModuleRegistryService.activate('restaurant', admin);

  const cashier = new CashierService();
  const shift = await cashier.openShift('cr_main', admin.id, 0);
  db.run(
    `INSERT OR IGNORE INTO customers (id, code, name, phone) VALUES ('cust_recon', 'CUS-RECON', 'عميل مطابقة', '01000000010')`,
  );
  db.run(
    `INSERT INTO restaurant_orders
       (id, order_number, branch_id, service_mode, customer_id, warehouse_id, status, created_by)
     VALUES (?, ?, 'br_main', 'COUNTER', 'cust_recon', 'wh_main', 'OPEN', ?)`,
    [`ro_recon_${sfx}`, `RST-RECON-${sfx}`, admin.id],
  );

  await assert.rejects(
    cashier.closeShift(shift.id, 0, 'إغلاق الاختبار'),
    /مطابقة المطعم.*طلب مطعم مفتوح/,
  );

  db.run(`UPDATE restaurant_orders SET status = 'CANCELLED' WHERE id = ?`, [`ro_recon_${sfx}`]);
  db.run(`UPDATE cash_shifts SET total_sales_cash = ROUND(?*100) WHERE id = ?`, [1, shift.id]);
  await assert.rejects(
    cashier.closeShift(shift.id, 1, 'إغلاق الاختبار'),
    /مطابقة المطعم.*مبيعات النقد/,
  );

  db.run(`UPDATE cash_shifts SET total_sales_cash = 0 WHERE id = ?`, [shift.id]);
  const reconciliation = cashier.getRestaurantCloseReconciliation(shift.id);
  assert.equal(reconciliation.openOrders, 0);
  assert.equal(reconciliation.ok, true);
  const closed = await cashier.closeShift(shift.id, 0, 'إغلاق المطابقة');
  assert.equal(closed.status, 'CLOSED');
});

test('reservation deposit is a liability on receipt, then forfeited to revenue or refunded', async () => {
  const db = await boot();
  const { RestaurantService } = await import('../src/services/domains/restaurant/RestaurantService.ts');
  const sfx = Date.now();
  const admin = mk(`usr_rcf_dep_${sfx}`, 'ADMIN');
  db.run(`INSERT OR REPLACE INTO users (id, username, password_hash, full_name, role, is_active) VALUES (?, ?, 'x', ?, 'ADMIN', 1)`, [admin.id, admin.username, admin.fullName]);
  db.run(`INSERT OR REPLACE INTO users_branches (user_id, branch_id) SELECT ?, id FROM branches WHERE is_main = 1`, [admin.id]);
  as(admin);
  if (!ModuleRegistryService.isModuleEnabled('restaurant')) ModuleRegistryService.activate('restaurant', admin);
  const svc = new RestaurantService();
  const lines = (ref: string) => entry(db, 'RESERVATION_DEPOSIT', ref);

  // A cash deposit needs an open shift of the signed-in user.
  await assert.rejects(svc.saveReservation({ customerName: 'بدون وردية', reservationDate: '2031-06-01', depositMinor: 1000 }), /افتح وردية/);
  const cashier = new CashierService();
  const shift = await cashier.openShift('cr_main', admin.id, 0);
  const shiftRow = () => db.query<{ i: number; o: number }>('SELECT cash_in_total AS i, cash_out_total AS o FROM cash_shifts WHERE id = ?', [shift.id])[0];

  // Receipt: DR 1101 / CR 2109.
  const a = await svc.saveReservation({ customerName: 'ضيف أ', reservationDate: '2031-06-01', depositMinor: 20000 });
  const posted = db.query<{ code: string; debit: number; credit: number }>(
    `SELECT a.code, l.debit, l.credit FROM journal_entries je JOIN journal_entry_lines l ON l.entry_id = je.id
     JOIN chart_of_accounts a ON a.id = l.account_id WHERE je.reference_type = 'RESERVATION_DEPOSIT' AND je.reference_id LIKE ?`, [`${a.id}:%`]);
  assert.equal(shiftRow().i, 20000); // cash deposit counted in the shift drawer
  assert.equal(posted.find((l) => l.code === '2109')!.credit, 20000);
  assert.equal(posted.find((l) => l.code === '1101')!.debit, 20000);

  // No-show forfeits: DR 2109 / CR 4195.
  await svc.updateReservationStatus(a.id, 'NO_SHOW');
  const forfeit = lines(`${a.id}:forfeit`);
  assert.equal(forfeit.find((l) => l.code === '2109')!.debit, 20000);
  assert.equal(forfeit.find((l) => l.code === '4195')!.credit, 20000);

  // Refunding a forfeited deposit reverses the revenue: DR 4195 / CR 1101.
  await svc.refundReservationDeposit(a.id, 'قرار الإدارة');
  const refundF = lines(`${a.id}:refund`);
  assert.equal(refundF.find((l) => l.code === '4195')!.debit, 20000);
  assert.equal(shiftRow().o, 20000);

  // Held deposit refunded: DR 2109 / CR 1101.
  const b = await svc.saveReservation({ customerName: 'ضيف ب', reservationDate: '2031-06-02', depositMinor: 5000 });
  await svc.refundReservationDeposit(b.id);
  const refundH = lines(`${b.id}:refund`);
  assert.equal(refundH.find((l) => l.code === '2109')!.debit, 5000);
  assert.equal(refundH.find((l) => l.code === '1101')!.credit, 5000);

  // Card deposit lands in the bank account (1102) and the refund leaves from it.
  const c = await svc.saveReservation({ customerName: 'ضيف ج', reservationDate: '2031-06-03', depositMinor: 3000, depositMethod: 'CARD' });
  const cr = db.query<{ code: string }>(
    `SELECT a.code FROM journal_entries je JOIN journal_entry_lines l ON l.entry_id = je.id JOIN chart_of_accounts a ON a.id = l.account_id
     WHERE je.reference_type = 'RESERVATION_DEPOSIT' AND je.reference_id LIKE ?`, [`${c.id}:%`]).map((r) => r.code).sort();
  assert.deepEqual(cr, ['1102', '2109']);
  await svc.refundReservationDeposit(c.id);
  assert.equal(lines(`${c.id}:refund`).find((l) => l.code === '1102')!.credit, 3000);
  assert.equal(shiftRow().i, 25000); // card deposit never touches the drawer (20000 + 5000 cash)
  await cashier.closeShift(shift.id, null, 'إغلاق');
});
