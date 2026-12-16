import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { ApprovalService } from '../src/services/domains/approvals/ApprovalService.ts';
import { ApprovalChainService } from '../src/services/domains/approvals/ApprovalChainService.ts';
import type { User } from '../src/types/auth/identity.ts';

const admin: User = {
  id: 'usr_chain_admin', username: 'chain-admin', fullName: 'Chain Admin',
  role: 'ADMIN', isActive: true, createdAt: '', updatedAt: '',
};
const requester: User = {
  id: 'usr_chain_requester', username: 'chain-requester', fullName: 'Chain Requester',
  role: 'SALES', isActive: true, createdAt: '', updatedAt: '',
};
const accountant: User = {
  id: 'usr_chain_accountant', username: 'chain-accountant', fullName: 'Chain Accountant',
  role: 'ACCOUNTANT', isActive: true, createdAt: '', updatedAt: '',
};
const manager: User = {
  id: 'usr_chain_manager', username: 'chain-manager', fullName: 'Chain Manager',
  role: 'MANAGER', isActive: true, createdAt: '', updatedAt: '',
};

async function boot(): Promise<DatabaseManager> {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  PermissionService.seed();
  db.run(
    `INSERT OR REPLACE INTO users (id, username, password_hash, full_name, role, is_active)
     VALUES ('usr_chain_admin', 'chain-admin', 'test', 'Chain Admin', 'ADMIN', 1),
            ('usr_chain_requester', 'chain-requester', 'test', 'Chain Requester', 'SALES', 1),
            ('usr_chain_accountant', 'chain-accountant', 'test', 'Chain Accountant', 'ACCOUNTANT', 1),
            ('usr_chain_manager', 'chain-manager', 'test', 'Chain Manager', 'MANAGER', 1)`
  );
  for (const userId of ['usr_chain_requester', 'usr_chain_accountant', 'usr_chain_manager']) {
    db.run(
      `INSERT OR REPLACE INTO users_branches (user_id, branch_id)
       SELECT ?, id FROM branches WHERE is_main = 1`,
      [userId]
    );
  }
  for (const user of [requester, accountant, manager]) {
    db.run(
      `INSERT OR REPLACE INTO user_permissions (user_id, permission_code, effect)
       VALUES (?, 'ui.approvals.inbox.create', 'GRANT'),
              (?, 'ui.approvals.inbox.approve', 'GRANT'),
              (?, 'ui.approvals.inbox.view', 'GRANT')`,
      [user.id, user.id, user.id]
    );
  }
  AuthService.setCurrentUser(admin);
  PermissionService.invalidate(admin);
  return db;
}

function asUser(user: User): void {
  AuthService.setCurrentUser(user);
  PermissionService.invalidate(user);
}

function payloadChain(requestId: string): Array<{ approverRole?: string; approverEmployeeId?: string; stepOrder: number }> {
  const row = DatabaseManager.getInstance().query<{ payload: string }>(
    'SELECT payload FROM approval_requests WHERE id = ?', [requestId]
  )[0];
  const payload = row.payload ? JSON.parse(row.payload) : {};
  return payload.details?.approvalChain ?? payload.approvalChain ?? [];
}

test('migration 284 adds scope columns and chain template tables', async () => {
  const db = await boot();
  const cols = db.query<{ name: string }>("SELECT name FROM pragma_table_info('approval_requests')").map((r) => r.name);
  for (const col of ['company_id', 'site_id', 'project_id']) assert.ok(cols.includes(col), `approval_requests.${col}`);
  const tables = db.query<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('approval_chain_templates','approval_chain_steps')"
  ).map((r) => r.name);
  assert.deepEqual(tables.sort(), ['approval_chain_steps', 'approval_chain_templates']);
  const policyCols = db.query<{ name: string }>("SELECT name FROM pragma_table_info('approval_policies')").map((r) => r.name);
  assert.ok(policyCols.includes('scope_id'));
});

test('amount-banded company-scoped chain template is snapshotted on the request', async () => {
  const db = await boot();
  const chains = new ApprovalChainService();

  // سلسلة عامة صغيرة القيمة — لا تطابق الطلب الكبير.
  chains.createTemplate({
    name: 'Small global', scopeType: 'GLOBAL',
    minAmount: null, maxAmount: 1000,
    steps: [{ approverKind: 'ROLE', approverRole: 'MANAGER' }],
  });
  // سلسلة شركة بقيمة ≥ 1000 — مطابقتان (نطاق + شريحة).
  chains.createTemplate({
    name: 'Large company', scopeType: 'COMPANY', scopeId: 'cmp_main',
    minAmount: 1000, maxAmount: null,
    steps: [
      { approverKind: 'ROLE', approverRole: 'ACCOUNTANT', label: 'مراجعة مالية' },
      { approverKind: 'ROLE', approverRole: 'MANAGER', label: 'اعتماد نهائي' },
    ],
  });

  asUser(requester);
  const approvals = new ApprovalService();
  const request = approvals.createRequest({
    requestType: 'EXPENSE', title: 'Large expense', requestedValue: 5000,
  });

  const row = db.query<{ companyId: string | null; branchId: string }>(
    'SELECT company_id AS companyId, branch_id AS branchId FROM approval_requests WHERE id = ?',
    [request.id]
  )[0];
  assert.equal(row.companyId, 'cmp_main');
  assert.equal(row.branchId, 'br_main');

  const chain = payloadChain(request.id);
  assert.equal(chain.length, 2);
  assert.equal(chain[0].approverRole, 'ACCOUNTANT');
  assert.equal(chain[1].approverRole, 'MANAGER');

  // طلب صغير القيمة → السلسلة العامة ذات الخطوة الواحدة.
  const small = approvals.createRequest({ requestType: 'EXPENSE', title: 'Small expense', requestedValue: 100 });
  const smallChain = payloadChain(small.id);
  assert.equal(smallChain.length, 1);
  assert.equal(smallChain[0].approverRole, 'MANAGER');
});

test('ordered chain steps reject out-of-order approvers and finalize in sequence', async () => {
  const db = await boot();
  // عزل الاختبار عن قوالب الاختبار السابق (نفس قاعدة البيانات).
  db.run('DELETE FROM approval_chain_steps');
  db.run('DELETE FROM approval_chain_templates');
  const chains = new ApprovalChainService();
  chains.createTemplate({
    name: 'Ordered finance', scopeType: 'GLOBAL',
    minAmount: null, maxAmount: null,
    steps: [
      { approverKind: 'ROLE', approverRole: 'ACCOUNTANT' },
      { approverKind: 'ROLE', approverRole: 'MANAGER' },
    ],
  });

  asUser(requester);
  const approvals = new ApprovalService();
  const request = approvals.createRequest({ requestType: 'EXPENSE', title: 'Sequenced approval', requestedValue: 10 });

  // المدير لا يمكنه اعتماد الخطوة الأولى (دور المحاسب).
  asUser(manager);
  assert.throws(() => approvals.decide(request.id, true), /خطوة 1/);

  // المحاسب يعتمد الخطوة الأولى — الطلب يبقى معلقًا.
  asUser(accountant);
  approvals.decide(request.id, true, 'ok');
  let status = db.query<{ status: string }>('SELECT status FROM approval_requests WHERE id = ?', [request.id])[0].status;
  assert.equal(status, 'PENDING');

  // المدير يكمل الخطوة الأخيرة — يُعتمد نهائيًا.
  asUser(manager);
  approvals.decide(request.id, true, 'final');
  status = db.query<{ status: string }>('SELECT status FROM approval_requests WHERE id = ?', [request.id])[0].status;
  assert.equal(status, 'APPROVED');

  const decisions = db.query<{ decision: string; decidedBy: string }>(
    'SELECT decision, decided_by AS decidedBy FROM approval_decisions WHERE approval_request_id = ? ORDER BY decided_at',
    [request.id]
  );
  assert.equal(decisions.length, 2);
});
