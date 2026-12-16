import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { ConsistencyAuditService } from '../src/services/domains/finance/ConsistencyAuditService.ts';
import type { User } from '../src/types/auth/identity.ts';

function asUser(id: string, username: string): User {
  const user: User = {
    id, username, fullName: username, role: 'ACCOUNTANT', isActive: true, createdAt: '', updatedAt: '',
  };
  AuthService.setCurrentUser(user);
  PermissionService.invalidate(user);
  return user;
}

test('AUDIT-02: audit runs and checks respect branch scope', async () => {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  await PermissionService.seed();

  db.run(`INSERT INTO branches (id, code, name, is_main, is_active)
          VALUES ('br_aud_a', 'AUD-A', 'Audit A', 0, 1), ('br_aud_b', 'AUD-B', 'Audit B', 0, 1)`);
  for (const [id, name, branches] of [
    ['usr_aud_one', 'aud-one', ['br_aud_a']],
    ['usr_aud_multi', 'aud-multi', ['br_aud_a', 'br_aud_b']],
  ] as const) {
    db.run(`INSERT INTO users (id, username, password_hash, full_name, role, is_active, branch_scope)
            VALUES (?, ?, 'x', ?, 'ACCOUNTANT', 1, 'ASSIGNED')`, [id, name, name]);
    for (const b of branches) db.run(`INSERT INTO users_branches (user_id, branch_id) VALUES (?, ?)`, [id, b]);
    db.run(`INSERT INTO user_permissions (user_id, permission_code, effect) VALUES (?, 'finance.view', 'GRANT')`, [id]);
  }

  const audit = new ConsistencyAuditService();

  // Unrestricted admin records one run per branch.
  const admin = AuthService.login('admin', 'admin123');
  admin.mustChangePassword = false;
  admin.securityKeySetupRequired = false;
  AuthService.setCurrentUser(admin);
  const runA = audit.runAudit({ runType: 'FULL', branchId: 'br_aud_a' });
  const runB = audit.runAudit({ runType: 'FULL', branchId: 'br_aud_b' });
  assert.equal(runA.summary.GL_VS_JOURNAL?.scope, 'GLOBAL', 'ledger check must be labelled company-wide');
  assert.equal(runA.summary.JOURNAL_BALANCE_INTEGRITY?.scope ?? 'BRANCH', 'BRANCH');
  assert.ok(audit.listRuns().some((r) => r.id === runB.id), 'admin sees all runs');

  // Single-branch user.
  asUser('usr_aud_one', 'aud-one');
  assert.throws(() => audit.runAudit({ runType: 'FULL', branchId: 'br_aud_b' }), /ليس لديك صلاحية الوصول/);
  const own = audit.runAudit({ runType: 'FULL', branchId: 'br_aud_a' });
  assert.equal(own.summary.GL_VS_JOURNAL?.status, 'SKIPPED', 'company-wide ledger check hidden from branch-limited user');
  assert.equal(own.summary.INVENTORY_VS_GL?.status, 'SKIPPED');
  const oneRuns = audit.listRuns(500);
  assert.ok(oneRuns.length > 0);
  assert.ok(oneRuns.every((r) => r.branchId === 'br_aud_a'), 'only own-branch runs listed');
  assert.ok(!oneRuns.some((r) => r.id === runB.id));
  assert.equal(audit.getRun(runB.id), null, 'other-branch run is not readable');
  assert.ok(audit.getRun(runA.id), 'own-branch run is readable');

  // Multi-branch user sees both branches' runs but still no unscoped (ALL) runs.
  asUser('usr_aud_multi', 'aud-multi');
  const multiRuns = audit.listRuns(500);
  assert.ok(multiRuns.some((r) => r.id === runA.id) && multiRuns.some((r) => r.id === runB.id));
  assert.ok(multiRuns.every((r) => r.branchId === 'br_aud_a' || r.branchId === 'br_aud_b'));
  assert.ok(audit.getRun(runB.id));
});
