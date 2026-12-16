import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { ProductService } from '../src/services/domains/products/ProductService.ts';
import { ManufacturingService } from '../src/services/domains/manufacturing/ManufacturingService.ts';
import { ModuleRegistryService } from '../src/services/domains/config/ModuleRegistryService.ts';
import { ProjectService } from '../src/services/domains/projects/ProjectService.ts';
import { ProjectExecutionService } from '../src/services/domains/projects/ProjectExecutionService.ts';
import { localDateString } from '../src/utils/shared/date.ts';
import type { User } from '../src/types/auth/identity.ts';

const admin: User = {
  id: 'usr_cost_admin',
  username: 'cost-admin',
  fullName: 'Cost Admin',
  role: 'ADMIN',
  isActive: true,
  createdAt: '',
  updatedAt: '',
};

async function boot(): Promise<DatabaseManager> {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  PermissionService.seed();
  db.run(
    `INSERT OR REPLACE INTO users (id, username, password_hash, full_name, role, is_active)
     VALUES ('usr_cost_admin', 'cost-admin', 'test', 'Cost Admin', 'ADMIN', 1)`
  );
  AuthService.setCurrentUser(admin);
  PermissionService.invalidate(admin);
  if (!ModuleRegistryService.isModuleEnabled('manufacturing')) {
    ModuleRegistryService.activate('manufacturing', admin);
    AuthService.setCurrentUser(admin);
    PermissionService.invalidate(admin);
  }
  return db;
}

function createCustomer(name: string): string {
  const id = `cus_cost_${name.replace(/\W/g, '')}`;
  DatabaseManager.getInstance().run(
    `INSERT OR REPLACE INTO customers (id, code, name, phone) VALUES (?, ?, ?, ?)`,
    [id, `COST-CUS-${id.slice(-6)}`, name, '01000000000']
  );
  return id;
}

test('migration 283 seeds project-WIP, accrued-costs and overhead accounts', async () => {
  const db = await boot();
  const codes = db.query<{ code: string }>(
    "SELECT code FROM chart_of_accounts WHERE code IN ('1301','2107','5206')"
  ).map((r) => r.code);
  for (const code of ['1301', '2107', '5206']) assert.ok(codes.includes(code), `account ${code} seeded`);
  const cols = db.query<{ name: string }>("SELECT name FROM pragma_table_info('project_actual_cost_entries')").map((r) => r.name);
  assert.ok(cols.includes('journal_entry_id'));
});

test('project actual cost posts Dr 1301 / Cr 2107 and stores the journal link', async () => {
  const db = await boot();
  const customerId = createCustomer('Cost Bridge');
  const project = new ProjectService().createProject({ name: 'Cost Bridge Project', customerId });

  const result = await new ProjectExecutionService().addActualCost({
    projectId: project.id,
    date: localDateString(),
    category: 'مواد',
    description: 'مقايسة أولية',
    amount: 7500,
    sourceType: 'MANUAL',
  });
  assert.ok(result.journalEntryId, 'journal entry posted');

  const entry = db.query<{ companyId: string; totalDebit: number; referenceType: string }>(
    'SELECT company_id AS companyId, total_debit / 100.0 AS totalDebit, reference_type AS referenceType FROM journal_entries WHERE id = ?',
    [result.journalEntryId]
  )[0];
  assert.equal(entry.companyId, 'cmp_main');
  assert.equal(entry.totalDebit, 7500);
  assert.equal(entry.referenceType, 'PROJECT_ACTUAL_COST');

  const lines = db.query<{ code: string; debit: number; credit: number }>(
    `SELECT a.code, l.debit / 100.0 AS debit, l.credit / 100.0 AS credit
     FROM journal_entry_lines l JOIN chart_of_accounts a ON a.id = l.account_id
     WHERE l.entry_id = ? ORDER BY l.debit DESC`,
    [result.journalEntryId]
  );
  assert.deepEqual(
    lines.map((l) => [l.code, l.debit, l.credit]),
    [['1301', 7500, 0], ['2107', 0, 7500]]
  );

  const stored = db.query<{ journalEntryId: string | null }>(
    'SELECT journal_entry_id AS journalEntryId FROM project_actual_cost_entries WHERE id = ?',
    [result.id]
  )[0];
  assert.equal(stored.journalEntryId, result.journalEntryId);
});

test('production order completion capitalizes labor and overhead into finished goods', async () => {
  const db = await boot();
  const service = new ManufacturingService();
  const finished = new ProductService().createProduct({
    sku: 'COST-FIN', barcode: 'COST-FIN-BC', name: 'Cost Finished', categoryId: 'cat_floor', brandId: 'br_cleo',
  } as any).id;
  const component = new ProductService().createProduct({
    sku: 'COST-CMP', barcode: 'COST-CMP-BC', name: 'Cost Component', categoryId: 'cat_floor', brandId: 'br_cleo',
  } as any).id;
  const bom = await service.createBom({ productId: finished, name: 'Cost BOM', items: [{ componentProductId: component, quantity: 1 }] });
  service.activateBom(bom.id);

  const workCenter = service.createWorkCenter({ code: 'WC-COST', name: 'Cost line', costPerHour: 120, overheadPerHour: 30 } as any);
  const order = await service.createProductionOrder({
    productId: finished,
    bomId: bom.id,
    quantity: 2,
    operations: [{ workCenterId: workCenter.id, plannedMinutes: 60 }],
  });
  await service.releaseOrder(order.id);
  service.startOrder(order.id);

  db.run(
    `INSERT OR REPLACE INTO warehouse_stock (id, warehouse_id, product_id, quantity_m2)
     VALUES ('ws_cost_component', 'wh_main', ?, 10)`,
    [component]
  );
  await service.consumeMaterial(order.materials[0].id, 2);
  await service.completeOperation(order.operations[0].id, 60);
  const completed = await service.completeOrder(order.id);
  assert.equal(completed.status, 'COMPLETED');

  // 60 min × 120/h = 120 labor; 60 min × 30/h = 30 overhead → Dr 1104 150.
  const entry = db.query<{ id: string; totalDebit: number; referenceType: string }>(
    `SELECT id, total_debit / 100.0 AS totalDebit, reference_type AS referenceType
     FROM journal_entries WHERE reference_type = 'PRODUCTION_COMPLETION_COST' AND reference_id = ?`,
    [order.id]
  )[0];
  assert.ok(entry, 'completion cost journal posted');
  assert.equal(entry.totalDebit, 150);

  const lines = db.query<{ code: string; debit: number; credit: number }>(
    `SELECT a.code, l.debit / 100.0 AS debit, l.credit / 100.0 AS credit
     FROM journal_entry_lines l JOIN chart_of_accounts a ON a.id = l.account_id
     WHERE l.entry_id = ? ORDER BY l.debit DESC`,
    [entry.id]
  );
  assert.deepEqual(
    lines.map((l) => [l.code, l.debit, l.credit]),
    [['1104', 150, 0], ['5202', 0, 120], ['5206', 0, 30]]
  );
});

test('certificate payment posts Dr bank / Cr customer receivables per payment', async () => {
  const db = await boot();
  const customerId = createCustomer('Cert Pay');
  const project = new ProjectService().createProject({ name: 'Cert Pay Project', customerId });

  db.run(
    `INSERT INTO project_apartment_estimates (id, project_id, name, area_m2, total_amount, rooms_json, cost_lines_json, created_by, updated_by)
     VALUES ('est_certpay', ?, 'Estimate', 100, 0, '[]', '[]', 'usr_cost_admin', 'usr_cost_admin')`,
    [project.id]
  );
  db.run(
    `INSERT INTO project_apartment_estimate_versions (id, estimate_id, project_id, version_number, status, snapshot_json, created_by, created_by_name, reviewed_by, reviewed_by_name, reviewed_at)
     VALUES ('ver_certpay', 'est_certpay', ?, 1, 'APPROVED', '{}', 'usr_cost_admin', 'Cost Admin', 'usr_cost_admin', 'Cost Admin', CURRENT_TIMESTAMP)`,
    [project.id]
  );
  db.run(
    `INSERT INTO project_payment_certificates
     (id, project_id, estimate_id, estimate_version_id, certificate_number, certificate_date, description, progress_percent, requested_amount, approved_amount, paid_amount, status, created_by, reviewed_by, reviewed_at)
     VALUES ('ppc_certpay', ?, 'est_certpay', 'ver_certpay', 'PPC-TEST-1', ?, 'مستخلص اختبار', 50, 500000, 500000, 0, 'APPROVED', 'usr_cost_admin', 'usr_cost_admin', CURRENT_TIMESTAMP)`,
    [project.id, localDateString()]
  );

  const result = await new ProjectExecutionService().recordCertificatePayment('ppc_certpay', 2000, 'TRX-1', 'BANK_TRANSFER');
  assert.equal(result.paidAmount, 2000);
  assert.equal(result.remaining, 3000);

  const entry = db.query<{ id: string; totalDebit: number }>(
    `SELECT id, total_debit / 100.0 AS totalDebit FROM journal_entries
     WHERE reference_type = 'PROJECT_CERTIFICATE_PAYMENT' AND reference_id = 'ppc_certpay:1'`
  )[0];
  assert.ok(entry, 'certificate payment journal posted');
  assert.equal(entry.totalDebit, 2000);

  const lines = db.query<{ code: string; debit: number; credit: number }>(
    `SELECT a.code, l.debit / 100.0 AS debit, l.credit / 100.0 AS credit
     FROM journal_entry_lines l JOIN chart_of_accounts a ON a.id = l.account_id
     WHERE l.entry_id = ? ORDER BY l.debit DESC`,
    [entry.id]
  );
  assert.deepEqual(
    lines.map((l) => [l.code, l.debit, l.credit]),
    [['1102', 2000, 0], ['1103', 0, 2000]]
  );

  // A second partial payment must post its own sequenced entry.
  await new ProjectExecutionService().recordCertificatePayment('ppc_certpay', 500, 'TRX-2', 'CASH');
  const second = db.query<{ id: string }>(
    `SELECT id FROM journal_entries WHERE reference_type = 'PROJECT_CERTIFICATE_PAYMENT' AND reference_id = 'ppc_certpay:2'`
  )[0];
  assert.ok(second, 'second payment journal posted');
});
