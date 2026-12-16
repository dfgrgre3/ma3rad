import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { CompanyService } from '../src/services/domains/organization/CompanyService.ts';
import { postLedgerEntry } from '../src/database/repositories/ledger.ts';
import { CompanyAccountService } from '../src/services/domains/finance/CompanyAccountService.ts';
import { ConsolidationService } from '../src/services/domains/finance/ConsolidationService.ts';
import { localDateString } from '../src/utils/shared/date.ts';
import type { User } from '../src/types/auth/identity.ts';

const admin: User = {
  id: 'usr_coa_admin',
  username: 'coa-admin',
  fullName: 'COA Admin',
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
     VALUES ('usr_coa_admin', 'coa-admin', 'test', 'COA Admin', 'ADMIN', 1)`
  );
  AuthService.setCurrentUser(admin);
  PermissionService.invalidate(admin);
  return db;
}

function seedBeta(db: DatabaseManager, suffix: string) {
  return new CompanyService().createCompany({ code: `COA-B${suffix}`, name: `Gamma ${suffix}`, currency: 'EGP' });
}

test('migration 282 adds company ownership, group codes and the local account map', async () => {
  const db = await boot();
  const cols = db.query<{ name: string }>("SELECT name FROM pragma_table_info('chart_of_accounts')").map((r) => r.name);
  assert.ok(cols.includes('company_id'));
  assert.ok(cols.includes('group_code'));
  const map = db.query<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE type='table' AND name = 'company_account_map'"
  )[0];
  assert.ok(map, 'company_account_map exists');
});

// Runs before the company-chart test so its journal postings cannot pollute
// the exact consolidated figures asserted here (tests share one database).
test('consolidation aggregates by group code and eliminates intercompany postings', async () => {
  const db = await boot();
  const beta = seedBeta(db, '1');
  const today = localDateString();

  // Ordinary revenue for both companies.
  postLedgerEntry(db.getDatabase(), {
    date: today,
    description: 'TEST main revenue',
    referenceType: 'TEST_CONSOL_MAIN',
    referenceId: 'test_consol_main',
    createdBy: admin.id,
    companyId: 'cmp_main',
    lines: [
      { accountCode: '1101', debit: 1000, credit: 0 },
      { accountCode: '4101', debit: 0, credit: 1000 },
    ],
  });
  postLedgerEntry(db.getDatabase(), {
    date: today,
    description: 'TEST beta revenue',
    referenceType: 'TEST_CONSOL_BETA',
    referenceId: 'test_consol_beta',
    createdBy: admin.id,
    companyId: beta.id,
    lines: [
      { accountCode: '1101', debit: 400, credit: 0 },
      { accountCode: '4101', debit: 0, credit: 400 },
    ],
  });

  // Intercompany pair: seller cmp_main, buyer beta — 500 each way.
  postLedgerEntry(db.getDatabase(), {
    date: today,
    description: 'TEST IC sale',
    referenceType: 'INTERCOMPANY_SALE',
    referenceId: 'test_ic_sale_1',
    createdBy: admin.id,
    companyId: 'cmp_main',
    lines: [
      { accountCode: '1310', debit: 500, credit: 0 },
      { accountCode: '4150', debit: 0, credit: 500 },
    ],
  });
  postLedgerEntry(db.getDatabase(), {
    date: today,
    description: 'TEST IC purchase',
    referenceType: 'INTERCOMPANY_PURCHASE',
    referenceId: 'test_ic_purchase_1',
    createdBy: admin.id,
    companyId: beta.id,
    lines: [
      { accountCode: '5150', debit: 500, credit: 0 },
      { accountCode: '2310', debit: 0, credit: 500 },
    ],
  });

  const service = new ConsolidationService();
  const tb = service.getConsolidatedTrialBalance('2000-01-01', '2100-01-01');
  const byCode = new Map(tb.map((r) => [r.groupCode, r]));

  const revenue4101 = byCode.get('4101');
  assert.equal(revenue4101?.credit, 1400);
  assert.equal(revenue4101?.eliminationCredit, 0);

  const icRevenue = byCode.get('4150');
  assert.equal(icRevenue?.credit, 500);
  assert.equal(icRevenue?.eliminationCredit, 500);
  assert.equal(icRevenue?.adjustedCredit, 0);

  const icExpense = byCode.get('5150');
  assert.equal(icExpense?.debit, 500);
  assert.equal(icExpense?.eliminationDebit, 500);
  assert.equal(icExpense?.adjustedDebit, 0);

  const icReceivable = byCode.get('1310');
  assert.equal(icReceivable?.debit, 500);
  assert.equal(icReceivable?.eliminationDebit, 500);

  const icPayable = byCode.get('2310');
  assert.equal(icPayable?.credit, 500);
  assert.equal(icPayable?.eliminationCredit, 500);

  const statements = service.getConsolidatedStatements('2000-01-01', '2100-01-01');
  // Revenue: 4101 (1400) + 4150 adjusted to 0 → 1400; expenses: 5150 adjusted to 0 → 0.
  assert.equal(statements.totals.revenue, 1400);
  assert.equal(statements.totals.expenses, 0);
  assert.equal(statements.totals.netProfit, 1400);
  assert.equal(statements.companies.length, 2);
});

test('company chart supports local codes, owned accounts and company-scoped balances', async () => {
  const db = await boot();
  const beta = seedBeta(db, '2');
  const service = new CompanyAccountService();

  const groupAccount = db.query<{ id: string }>(
    "SELECT id FROM chart_of_accounts WHERE code = '4150'"
  )[0];
  assert.ok(groupAccount, 'group IC revenue account exists');

  // Local code mapping onto a group account.
  service.setAccountMapping(beta.id, '9001', groupAccount.id);
  const mappings = service.listMappings(beta.id);
  assert.equal(mappings.length, 1);
  assert.equal(mappings[0].localCode, '9001');
  assert.equal(mappings[0].accountCode, '4150');

  // Company-owned account with a consolidation group code.
  const owned = service.createCompanyAccount(beta.id, {
    localCode: '9100',
    name: 'مصروفات محلية',
    type: 'EXPENSE',
    groupCode: '5150',
  });
  assert.equal(owned.isCompanyOwned, true);
  assert.equal(owned.companyId, beta.id);
  assert.equal(owned.groupCode, '5150');

  const chart = service.getCompanyChart(beta.id);
  const local = chart.find((a) => a.localCode === '9100');
  assert.ok(local, 'company account visible with local code');
  const mapped = chart.find((a) => a.localCode === '9001');
  assert.equal(mapped?.id, groupAccount.id);

  // Posting with the local codes resolves through the map / owned account.
  const today = localDateString();
  postLedgerEntry(db.getDatabase(), {
    date: today,
    description: 'TEST company local posting',
    referenceType: 'TEST_COMPANY_COA',
    referenceId: 'test_coa_post_1',
    createdBy: admin.id,
    companyId: beta.id,
    lines: [
      { accountCode: '9100', debit: 100, credit: 0 },
      { accountCode: '9001', debit: 0, credit: 100 },
    ],
  });

  const refreshed = service.getCompanyChart(beta.id);
  assert.equal(refreshed.find((a) => a.localCode === '9100')?.companyBalance, 100);
  // REVENUE accounts report credit-positive balances within the company.
  const revenueRow = refreshed.find((a) => a.id === groupAccount.id);
  assert.equal(revenueRow?.companyBalance, 100);

  // Another company cannot post into beta's owned account.
  assert.throws(
    () => postLedgerEntry(db.getDatabase(), {
      date: today,
      description: 'TEST cross-company account misuse',
      referenceType: 'TEST_COMPANY_COA_BAD',
      referenceId: 'test_coa_post_bad',
      createdBy: admin.id,
      companyId: 'cmp_main',
      lines: [
        { accountCode: owned.code, debit: 10, credit: 0 },
        { accountCode: '1101', debit: 0, credit: 10 },
      ],
    }),
    /belongs to another company/
  );
});
