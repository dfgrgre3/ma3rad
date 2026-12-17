import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { UserPermissionService } from '../src/services/domains/auth/permissions/userPermissionService.ts';
import { ProductService } from '../src/services/domains/products/ProductService.ts';
import { PurchaseRequestService } from '../src/services/domains/purchases/PurchaseRequestService.ts';
import { ApprovalDecisionService } from '../src/services/domains/approvals/ApprovalDecisionService.ts';
import { QmsService } from '../src/services/domains/operations/QmsService.ts';
import { ModuleRegistryService } from '../src/services/domains/config/ModuleRegistryService.ts';
import {
  CONFLICTING_PERMISSIONS, SegregationOfDutiesService, isSodViolation, type SodMode,
} from '../src/services/domains/security/SegregationOfDutiesService.ts';
import type { User } from '../src/types/auth/identity.ts';

const mk = (id: string, username: string, role: User['role']): User => ({
  id, username, fullName: username, role, isActive: true, createdAt: '', updatedAt: '',
});
const alice = mk('usr_sod_alice', 'sod-alice', 'ADMIN');
const bob = mk('usr_sod_bob', 'sod-bob', 'ADMIN');
const carol = mk('usr_sod_carol', 'sod-carol', 'ADMIN');
const sales = mk('usr_sod_sales', 'sod-sales', 'SALES');
const as = (u: User) => { AuthService.setCurrentUser(u); PermissionService.invalidate(u); };

async function boot(): Promise<DatabaseManager> {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  PermissionService.seed();
  for (const u of [alice, bob, carol, sales]) {
    db.run(`INSERT OR REPLACE INTO users (id, username, password_hash, full_name, role, is_active) VALUES (?, ?, 'test', ?, ?, 1)`,
      [u.id, u.username, u.fullName, u.role]);
  }
  as(alice);
  for (const m of ['approvals', 'inventory']) {
    if (!ModuleRegistryService.isModuleEnabled(m as any)) { ModuleRegistryService.activate(m as any, alice); as(alice); }
  }
  return db;
}

const setMode = (sod: SegregationOfDutiesService, code: string, mode: SodMode, minAmount?: number | null) =>
  sod.setRule(code, minAmount === undefined ? { mode } : { mode, minAmount });

let seq = 0;
const product = () => {
  const n = ++seq;
  return new ProductService().createProduct({ sku: `SOD-${n}`, barcode: `SOD-BAR-${n}`, name: `SoD Product ${n}`, categoryId: 'cat_floor', brandId: 'br_cleo' } as any).id;
};
const newPr = async (svc: PurchaseRequestService, pid: string, qty: number, cost: number) =>
  svc.createRequest({ branchId: 'br_main', items: [{ productId: pid, quantityM2: qty, estimatedUnitCost: cost }] });

test('SoD rules: shipped defaults, validation and audit trail', async () => {
  const db = await boot();
  as(alice);
  const sod = new SegregationOfDutiesService();
  const rules = sod.getRules();
  const byCode = (c: string) => rules.find((r) => r.code === c)!;
  assert.equal(byCode('SELF_ROLE_GRANT').mode, 'BLOCK', 'privilege-escalation guard is on by default');
  for (const c of ['PR_CREATE_APPROVE', 'PAYMENT_INVOICE_RECORDER', 'QUALITY_HOLD_RELEASE', 'SECURITY_ADMIN_OWN_FINANCIAL']) {
    assert.equal(byCode(c).mode, 'OFF', `${c} ships off so single-owner shops keep working`);
  }
  assert.throws(() => sod.setRule('SELF_ROLE_GRANT', { mode: 'OFF' }), /تعطيل منع المنح الذاتي/);
  assert.throws(() => sod.setRule('PR_CREATE_APPROVE', { mode: 'MAYBE' as any }), /غير صالح/);
  assert.throws(() => sod.setRule('PR_CREATE_APPROVE', { minAmount: -5 }), /غير صالح/);
  assert.throws(() => sod.setRule('NOPE', { mode: 'BLOCK' }), /غير موجودة/);
  sod.setRule('PR_CREATE_APPROVE', { mode: 'OVERRIDE', minAmount: 100 });
  assert.equal(byCode('PR_CREATE_APPROVE').mode, 'OFF');
  assert.equal(sod.getRules().find((r) => r.code === 'PR_CREATE_APPROVE')!.minAmount, 100);
  sod.setRule('PR_CREATE_APPROVE', { mode: 'OFF', minAmount: null });
  assert.ok(db.query<any>(`SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'تعديل قاعدة فصل المهام'`)[0].n >= 2);

  as(sales);
  assert.throws(() => sod.setRule('PR_CREATE_APPROVE', { mode: 'BLOCK' }), /صلاحية|permission/i);
  assert.throws(() => sod.getRules(), /صلاحية/);
});

test('SoD: purchase request creator cannot approve (BLOCK), thresholds, OVERRIDE with a logged reason', async () => {
  const db = await boot();
  as(alice);
  const sod = new SegregationOfDutiesService();
  const pr = new PurchaseRequestService();
  const pid = product();
  db.run(`DELETE FROM sod_events`);

  // Rule OFF: legacy behavior is untouched — the creator can approve.
  const legacy = await newPr(pr, pid, 10, 100);
  pr.decide(legacy.id, 'APPROVED');

  // BLOCK: creator refused, someone else is fine; the refusal is logged.
  setMode(sod, 'PR_CREATE_APPROVE', 'BLOCK', null);
  const r1 = await newPr(pr, pid, 10, 100);
  assert.throws(() => pr.decide(r1.id, 'APPROVED'), (e: unknown) => isSodViolation(e) && !e.overridable && e.ruleCode === 'PR_CREATE_APPROVE');
  assert.equal(db.query<any>(`SELECT status FROM purchase_requests WHERE id = ?`, [r1.id])[0].status, 'PENDING', 'nothing was approved');
  as(bob);
  pr.decide(r1.id, 'APPROVED');
  assert.equal(db.query<any>(`SELECT status FROM purchase_requests WHERE id = ?`, [r1.id])[0].status, 'APPROVED');
  as(alice);
  assert.equal(sod.getEvents({ outcome: 'BLOCKED' }).filter((e) => e.recordId === r1.id).length, 1);
  // Rejecting / cancelling your own request is not a conflict.
  const r2 = await newPr(pr, pid, 1, 10);
  pr.decide(r2.id, 'CANCELLED');

  // Threshold: only requests worth >= 1000 are restricted.
  setMode(sod, 'PR_CREATE_APPROVE', 'BLOCK', 1000);
  const small = await newPr(pr, pid, 5, 100);   // 500
  const big = await newPr(pr, pid, 20, 100);    // 2000
  pr.decide(small.id, 'APPROVED');
  assert.throws(() => pr.decide(big.id, 'APPROVED'), isSodViolation);

  // OVERRIDE: needs a real reason; success is logged as OVERRIDDEN for audit review.
  setMode(sod, 'PR_CREATE_APPROVE', 'OVERRIDE', 1000);
  assert.throws(() => pr.decide(big.id, 'APPROVED'), (e: unknown) => isSodViolation(e) && e.overridable);
  assert.throws(() => pr.decide(big.id, 'APPROVED', { sodOverrideReason: 'x' }), isSodViolation);
  pr.decide(big.id, 'APPROVED', { sodOverrideReason: 'غياب المعتمد الثاني — حالة طارئة' });
  const ov = sod.getEvents({ outcome: 'OVERRIDDEN' }).find((e) => e.recordId === big.id)!;
  assert.equal(ov.actorId, alice.id);
  assert.match(ov.reason || '', /طارئة/);
  assert.equal(ov.magnitude, 2000);

  // Reviewing an exception: not your own; needs a note; only once.
  as(bob);
  assert.throws(() => sod.reviewEvent(ov.id, ''), /ملاحظة/);
  assert.equal(sod.reviewEvent(ov.id, 'تمت المراجعة — مبرر مقبول').reviewedBy, bob.id);
  assert.throws(() => sod.reviewEvent(ov.id, 'مرة ثانية'), /بالفعل/);
  as(alice);
  const second = sod.getEvents({ outcome: 'BLOCKED' })[0];
  assert.throws(() => sod.reviewEvent(second.id, 'أراجع حدثي'), /بنفسك/);
  assert.ok(sod.getEvents({ unreviewedOnly: true }).every((e) => !e.reviewedAt));

  setMode(sod, 'PR_CREATE_APPROVE', 'OFF', null);
});

test('SoD: approvals — invoice recorder cannot approve its payment; permission admin cannot approve own financial request', async () => {
  const db = await boot();
  as(alice);
  const sod = new SegregationOfDutiesService();
  const approvals = new ApprovalDecisionService();
  const supplier = 'sup_sod';
  db.run(`INSERT OR REPLACE INTO suppliers (id, code, name, phone) VALUES (?, 'SUP-SOD', 'SoD Supplier', '0500000201')`, [supplier]);
  db.run(
    `INSERT OR REPLACE INTO purchase_invoices (id, invoice_number, date, supplier_id, warehouse_id, subtotal, total_amount, remaining_amount, created_by)
     VALUES ('pinv_sod', 'PINV-SOD-1', '2026-01-01', ?, 'wh_main', 100000, 100000, 100000, ?)`, [supplier, alice.id]);
  const insertRequest = (id: string, type: string, requestedBy: string, details: Record<string, unknown>, value: number) =>
    db.run(
      `INSERT OR REPLACE INTO approval_requests (id, request_number, request_type, title, requested_by, branch_id, requested_value, payload, status)
       VALUES (?, ?, ?, ?, ?, 'br_main', ?, ?, 'PENDING')`,
      [id, `APR-SOD-${id}`, type, `SoD ${type}`, requestedBy, value, JSON.stringify({ details })]);

  // Payment requested by Bob against an invoice Alice recorded.
  insertRequest('apr_sod_pay', 'SUPPLIER_PAYMENT', bob.id, { invoiceId: 'pinv_sod', supplierId: supplier, amount: 1000 }, 1000);
  setMode(sod, 'PAYMENT_INVOICE_RECORDER', 'BLOCK', null);
  assert.throws(() => approvals.decide('apr_sod_pay', true), (e: unknown) => isSodViolation(e) && e.ruleCode === 'PAYMENT_INVOICE_RECORDER');
  assert.equal(db.query<any>(`SELECT status FROM approval_requests WHERE id = 'apr_sod_pay'`)[0].status, 'PENDING');
  // A payment with no invoice link has no recorder to conflict with — the rule simply does not apply.
  insertRequest('apr_sod_pay2', 'SUPPLIER_PAYMENT', bob.id, { supplierId: supplier, amount: 50 }, 50);
  assert.doesNotThrow(() => { try { approvals.decide('apr_sod_pay2', true); } catch (e) { if (isSodViolation(e)) throw e; } });
  // Rejecting is never blocked by SoD.
  assert.doesNotThrow(() => { try { approvals.decide('apr_sod_pay', false, 'مرفوض'); } catch (e) { if (isSodViolation(e)) throw e; } });
  setMode(sod, 'PAYMENT_INVOICE_RECORDER', 'OFF', null);

  // Permission administrator (Alice holds users.permissions) approving her own expense request.
  insertRequest('apr_sod_exp', 'EXPENSE', alice.id, { amount: 800 }, 800);
  setMode(sod, 'SECURITY_ADMIN_OWN_FINANCIAL', 'BLOCK', null);
  assert.throws(() => approvals.decide('apr_sod_exp', true), (e: unknown) => isSodViolation(e) && e.ruleCode === 'SECURITY_ADMIN_OWN_FINANCIAL');
  // A user without that permission is not caught by this particular rule.
  insertRequest('apr_sod_exp2', 'EXPENSE', sales.id, { amount: 10 }, 10);
  as(bob);
  assert.doesNotThrow(() => { try { approvals.decide('apr_sod_exp2', true); } catch (e) { if (isSodViolation(e)) throw e; } });
  as(alice);
  setMode(sod, 'SECURITY_ADMIN_OWN_FINANCIAL', 'OFF', null);
});

test('SoD: releasing a high-severity quality hold needs someone other than who placed it', async () => {
  const db = await boot();
  as(alice);
  const sod = new SegregationOfDutiesService();
  const qms = new QmsService();
  const pid = product();
  const nc = (severity: string) => qms.openNonconformance({ productId: pid, itemName: 'SoD item', description: 'defect', severity: severity as any });
  const hold = (ncId: string) => qms.holdQuantity({ productId: pid, quantity: 5, reason: 'inspection', ncId });
  const releaseOf = (id: string) => db.query<any>(`SELECT status FROM qms_batch_holds WHERE id = ?`, [id])[0].status;

  const low = hold(nc('LOW').id);
  const high = hold(nc('HIGH').id);

  // Rule OFF: legacy behavior.
  qms.resolveHold(low.id, 'RELEASED');
  assert.equal(releaseOf(low.id), 'RELEASED');

  setMode(sod, 'QUALITY_HOLD_RELEASE', 'BLOCK');   // seeded minimum = severity rank 3 (HIGH)
  const low2 = hold(nc('MEDIUM').id);
  qms.resolveHold(low2.id, 'RELEASED');            // below the minimum severity -> not restricted
  assert.equal(releaseOf(low2.id), 'RELEASED');
  assert.throws(() => qms.resolveHold(high.id, 'RELEASED'), (e: unknown) => isSodViolation(e) && e.ruleCode === 'QUALITY_HOLD_RELEASE');
  assert.equal(releaseOf(high.id), 'HELD');
  qms.resolveHold(high.id, 'SCRAPPED');            // scrapping is not a release
  assert.equal(releaseOf(high.id), 'SCRAPPED');

  const crit = hold(nc('CRITICAL').id);
  as(carol);
  qms.resolveHold(crit.id, 'RELEASED');            // an independent person may release
  assert.equal(releaseOf(crit.id), 'RELEASED');
  as(alice);
  setMode(sod, 'QUALITY_HOLD_RELEASE', 'OFF');
});

test('SoD: nobody can change their own role or permission overrides', async () => {
  const db = await boot();
  as(alice);
  const sod = new SegregationOfDutiesService();
  db.run(`DELETE FROM sod_events`);

  // Self-grant through per-user permission overrides is refused (all three entry points)…
  assert.throws(() => UserPermissionService.setUserOverride(alice.id, 'finance.approve', 'ALLOW', alice), (e: unknown) => isSodViolation(e) && e.ruleCode === 'SELF_ROLE_GRANT');
  assert.throws(() => UserPermissionService.replaceUserOverrideScopes(alice.id, 'finance.approve', [{ effect: 'ALLOW' }], alice), isSodViolation);
  assert.throws(() => UserPermissionService.clearUserOverrides(alice.id, alice), isSodViolation);
  // …while another administrator may do it, and system calls without an actor are unaffected.
  assert.doesNotThrow(() => UserPermissionService.setUserOverride(bob.id, 'finance.approve', 'ALLOW', alice));
  assert.doesNotThrow(() => UserPermissionService.setUserOverride(bob.id, 'finance.approve', null, null));
  assert.equal(sod.getEvents({ outcome: 'BLOCKED' }).filter((e) => e.ruleCode === 'SELF_ROLE_GRANT').length, 3);

  // Role escalation on one's own account is refused; editing other fields is fine.
  const updateUser = (id: string, patch: any, actor: User) => new AuthService().updateUser(id, patch, actor);
  db.run(`UPDATE users SET role = 'MANAGER' WHERE id = ?`, [carol.id]);
  const carolAsManager = { ...carol, role: 'MANAGER' as const };
  as(alice);
  db.run(`INSERT OR IGNORE INTO user_permissions (user_id, permission_code, effect, company_id, site_id, project_id) VALUES (?, 'ui.users.users.update', 'ALLOW', '', '', '')`, [carol.id]);
  PermissionService.invalidate(carolAsManager);
  as(carolAsManager);
  assert.throws(() => updateUser(carol.id, { role: 'ADMIN' }, carolAsManager), (e: unknown) => isSodViolation(e) && e.ruleCode === 'SELF_ROLE_GRANT');
  assert.equal(db.query<any>(`SELECT role FROM users WHERE id = ?`, [carol.id])[0].role, 'MANAGER', 'role unchanged');
  assert.doesNotThrow(() => updateUser(carol.id, { phone: '0500000333' }, carolAsManager));
  assert.equal(db.query<any>(`SELECT role FROM users WHERE id = ?`, [carol.id])[0].role, 'MANAGER');
  db.run(`UPDATE users SET role = 'ADMIN' WHERE id = ?`, [carol.id]);
  as(alice);
});

test('SoD: conflicting-permission scanner and preset', async () => {
  await boot();
  as(alice);
  const sod = new SegregationOfDutiesService();
  assert.ok(CONFLICTING_PERMISSIONS.length >= 5);
  const rows = sod.scanUserConflicts();
  const a = rows.find((r) => r.userId === alice.id);
  assert.ok(a && a.ownerRole && a.conflicts.length > 0, 'ADMIN holds everything, flagged as an owner role');
  assert.equal(rows.some((r) => r.userId === sales.id && r.conflicts.some((c) => c.code === 'SECFIN')), false);

  for (const r of sod.getRules()) if (r.kind !== 'SELF_ACTION') setMode(sod, r.code, 'OFF');
  const changed = sod.applyRecommendedPreset();
  assert.equal(changed, sod.getRules().filter((r) => r.kind !== 'SELF_ACTION').length);
  assert.ok(sod.getRules().every((r) => r.mode === 'BLOCK'));
  for (const r of sod.getRules()) if (r.kind !== 'SELF_ACTION') setMode(sod, r.code, 'OFF');
});
