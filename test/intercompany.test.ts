import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { CompanyService } from '../src/services/domains/organization/CompanyService.ts';
import { BranchService } from '../src/services/domains/organization/BranchService.ts';
import { IntercompanySupplyService } from '../src/services/domains/inventory/IntercompanySupplyService.ts';
import type { User } from '../src/types/auth/identity.ts';

const admin: User = {
  id: 'usr_ic_admin',
  username: 'ic-admin',
  fullName: 'IC Admin',
  role: 'ADMIN',
  isActive: true,
  createdAt: '',
  updatedAt: '',
};

const approver: User = {
  id: 'usr_ic_approver',
  username: 'ic-approver',
  fullName: 'IC Approver',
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
     VALUES ('usr_ic_admin', 'ic-admin', 'test', 'IC Admin', 'ADMIN', 1),
            ('usr_ic_approver', 'ic-approver', 'test', 'IC Approver', 'ADMIN', 1)`
  );
  AuthService.setCurrentUser(admin);
  PermissionService.invalidate(admin);
  return db;
}

function seedSecondCompany(db: DatabaseManager) {
  const beta = new CompanyService().createCompany({ code: 'IC-B', name: 'Beta Industries', currency: 'EGP' });
  const betaBranch = new BranchService().createBranch({ name: 'Beta Plant Branch', code: 'IC-B-1', companyId: beta.id });
  db.run(
    `INSERT OR REPLACE INTO warehouses (id, code, name, branch_id, company_id, warehouse_type, is_default, is_active)
     VALUES ('wh_ic_beta', 'WH-IC-B', 'مخزن بيتا', ?, ?, 'MAIN_WAREHOUSE', 0, 1)`,
    [betaBranch.id, beta.id]
  );
  db.run(
    `INSERT OR REPLACE INTO warehouses (id, code, name, branch_id, company_id, warehouse_type, is_default, is_active)
     VALUES ('wh_ic_main2', 'WH-IC-M2', 'مخزن رئيسي بديل', 'br_main', 'cmp_main', 'MAIN_WAREHOUSE', 0, 1)`
  );
  db.run(`INSERT OR IGNORE INTO categories (id, name) VALUES ('cat_ic', 'بلاط')`);
  db.run(`INSERT OR IGNORE INTO brands (id, name) VALUES ('brand_ic', 'براند')`);
  db.run(
    `INSERT OR REPLACE INTO products (id, sku, barcode, name, category_id, brand_id, size, cost_price, selling_price_m2, is_active)
     VALUES ('prod_ic_tile', 'IC-TILE', 'IC-TILE-BC', 'بلاط داخلي', 'cat_ic', 'brand_ic', '60x60', 15000, 25000, 1)`
  );
  return { beta, betaBranch };
}

test('migration 281 creates intercompany tables, transfer link and ledger accounts', async () => {
  const db = await boot();
  for (const table of ['intercompany_requests', 'intercompany_request_items']) {
    const exists = db.query<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type='table' AND name = ?", [table]
    )[0];
    assert.ok(exists, `${table} exists`);
  }
  const transferCols = db.query<{ name: string }>("SELECT name FROM pragma_table_info('stock_transfers')").map((r) => r.name);
  assert.ok(transferCols.includes('intercompany_request_id'));
  const accounts = db.query<{ code: string }>(
    "SELECT code FROM chart_of_accounts WHERE code IN ('1310','2310','4150','5150')"
  ).map((r) => r.code);
  for (const code of ['1310', '2310', '4150', '5150']) {
    assert.ok(accounts.includes(code), `account ${code} seeded`);
  }
});

test('intercompany request lifecycle creates linked transfer and posts pair journals', async () => {
  const db = await boot();
  const { beta } = seedSecondCompany(db);
  const service = new IntercompanySupplyService();

  const mainWarehouse = 'wh_ic_main2';

  const created = await service.createRequest({
    fromCompanyId: 'cmp_main',
    toCompanyId: beta.id,
    fromWarehouseId: mainWarehouse,
    toWarehouseId: 'wh_ic_beta',
    pricingType: 'COST',
    notes: 'توريد لمشروع بيتا',
    items: [{ productId: 'prod_ic_tile', quantityM2: 10 }],
  });
  assert.equal(created.status, 'DRAFT');
  assert.equal(created.items.length, 1);
  assert.equal(created.totalValue, 1500); // 10 × 150 (cost_price 15000 piastres)

  await assert.rejects(
    service.createRequest({
      fromCompanyId: 'cmp_main', toCompanyId: 'cmp_main',
      fromWarehouseId: mainWarehouse, toWarehouseId: mainWarehouse,
      items: [{ productId: 'prod_ic_tile', quantityM2: 1 }],
    }),
    /نفس الشركة/
  );
  await assert.rejects(
    service.createRequest({
      fromCompanyId: 'cmp_main', toCompanyId: beta.id,
      fromWarehouseId: 'wh_ic_beta', toWarehouseId: 'wh_ic_beta',
      items: [{ productId: 'prod_ic_tile', quantityM2: 1 }],
    }),
    /المخزن المورّد/
  );

  await service.submitRequest(created.id);
  // Maker-checker: the requester cannot approve their own request.
  await assert.rejects(service.approveRequest(created.id), /بنفسك/);

  AuthService.setCurrentUser(approver);
  PermissionService.invalidate(approver);
  const approved = await service.approveRequest(created.id);
  assert.equal(approved.status, 'APPROVED');

  const executed = await service.executeRequest(created.id);
  assert.equal(executed.status, 'IN_PROGRESS');
  assert.ok(executed.transferId, 'transfer linked');

  const transfer = db.query<{ status: string; intercompanyRequestId: string }>(
    'SELECT status, intercompany_request_id AS intercompanyRequestId FROM stock_transfers WHERE id = ?',
    [executed.transferId]
  )[0];
  assert.equal(transfer.status, 'APPROVED');
  assert.equal(transfer.intercompanyRequestId, created.id);

  // Simulate full receipt, then settle → pair journals posted per company.
  db.run("UPDATE stock_transfers SET status = 'RECEIVED_FULL' WHERE id = ?", [executed.transferId]);
  const settled = await service.settleRequest(created.id);
  assert.equal(settled.status, 'COMPLETED');
  assert.ok(settled.journalEntrySellerId);
  assert.ok(settled.journalEntryBuyerId);

  const sellerEntry = db.query<{ companyId: string; totalDebit: number }>(
    'SELECT company_id AS companyId, total_debit / 100.0 AS totalDebit FROM journal_entries WHERE id = ?',
    [settled.journalEntrySellerId]
  )[0];
  assert.equal(sellerEntry.companyId, 'cmp_main');
  assert.equal(sellerEntry.totalDebit, 1500);

  const buyerEntry = db.query<{ companyId: string; totalDebit: number }>(
    'SELECT company_id AS companyId, total_debit / 100.0 AS totalDebit FROM journal_entries WHERE id = ?',
    [settled.journalEntryBuyerId]
  )[0];
  assert.equal(buyerEntry.companyId, beta.id);
  assert.equal(buyerEntry.totalDebit, 1500);

  // Idempotent: settling again must not duplicate entries.
  const again = await service.settleRequest(created.id);
  assert.equal(again.journalEntrySellerId, settled.journalEntrySellerId);
  const journalCount = db.query<{ cnt: number }>(
    "SELECT COUNT(*) AS cnt FROM journal_entries WHERE reference_type IN ('INTERCOMPANY_SALE','INTERCOMPANY_PURCHASE')"
  )[0].cnt;
  assert.equal(journalCount, 2);

  const balances = service.getIntercompanyBalances();
  const receivable = balances.find((b) => b.companyId === 'cmp_main' && b.accountCode === '1310');
  assert.equal(receivable?.netBalance, 1500);
  const payable = balances.find((b) => b.companyId === beta.id && b.accountCode === '2310');
  assert.equal(payable?.netBalance, -1500);
});
