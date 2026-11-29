import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { AuthorizationService } from '../src/services/domains/auth/authorization/AuthorizationService.ts';
import { PermissionChecker } from '../src/services/domains/auth/permissions/permissionChecker.ts';
import { UserPermissionService } from '../src/services/domains/auth/permissions/userPermissionService.ts';
import { ProjectService } from '../src/services/domains/projects/ProjectService.ts';
import type { User } from '../src/types/auth/identity.ts';

const adminUser: User = {
  id: 'usr_orgscope_admin',
  username: 'orgscope-admin',
  fullName: 'Org Scope Admin',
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
     VALUES ('usr_orgscope_admin', 'orgscope-admin', 'test', 'Org Scope Admin', 'ADMIN', 1)`
  );
  AuthService.setCurrentUser(adminUser);
  PermissionService.invalidate(adminUser);
  return db;
}

function makeUser(db: DatabaseManager, id: string, role: string): User {
  db.run(
    'INSERT INTO users (id, username, password_hash, full_name, role, is_active) VALUES (?, ?, ?, ?, ?, 1)',
    [id, id, 'test-only', id, role]
  );
  return { id, username: id, fullName: id, role, isActive: true, createdAt: '', updatedAt: '' } as User;
}

function seedOrgs(db: DatabaseManager) {
  db.run(
    `INSERT OR REPLACE INTO companies (id, code, name, currency, is_active, created_at, updated_at)
     VALUES ('cmp_scope_a', 'SCA', 'Scope Co A', 'EGP', 1, datetime('now'), datetime('now')),
            ('cmp_scope_b', 'SCB', 'Scope Co B', 'EGP', 1, datetime('now'), datetime('now'))`
  );
  db.run(
    `INSERT OR REPLACE INTO sites (id, company_id, code, name, site_type, is_active)
     VALUES ('site_scope_a1', 'cmp_scope_a', 'A1', 'Site A1', 'PLANT', 1),
            ('site_scope_b1', 'cmp_scope_b', 'B1', 'Site B1', 'PLANT', 1)`
  );
}

test('scoped GRANT applies only inside its company dimension', async () => {
  const db = await boot();
  seedOrgs(db);
  const role = PermissionService.createRole({ code: 'test_orgscope_viewer', name: 'Org scope viewer' }, adminUser);
  PermissionService.setRolePermissions(role.code, ['employees.view'], adminUser);
  const user = makeUser(db, 'usr_orgscope_grant', role.code);

  UserPermissionService.setUserOverride(
    user.id, 'projects.view', 'GRANT', adminUser, undefined,
    undefined, { companyId: 'cmp_scope_a' }
  );
  resetCaches(user.id);

  assert.equal(AuthorizationService.evaluate(user, 'projects.view', { companyId: 'cmp_scope_a' }).allowed, true);
  assert.equal(AuthorizationService.evaluate(user, 'projects.view', { companyId: 'cmp_scope_b' }).allowed, false);
  // بلا سياق تنظيمي لا تنطبق المنحة المقيّدة (fail-closed).
  assert.equal(AuthorizationService.evaluate(user, 'projects.view', {}).allowed, false);
});

test('scoped DENY overrides a role grant only inside its scope', async () => {
  const db = await boot();
  seedOrgs(db);
  const role = PermissionService.createRole({ code: 'test_orgscope_member', name: 'Org scope member' }, adminUser);
  PermissionService.setRolePermissions(role.code, ['projects.view', 'projects.delete'], adminUser);
  const user = makeUser(db, 'usr_orgscope_deny', role.code);

  UserPermissionService.setUserOverride(
    user.id, 'projects.delete', 'DENY', adminUser, undefined,
    undefined, { companyId: 'cmp_scope_a' }
  );
  resetCaches(user.id);

  assert.equal(AuthorizationService.evaluate(user, 'projects.delete', { companyId: 'cmp_scope_a' }).allowed, false);
  assert.equal(AuthorizationService.evaluate(user, 'projects.delete', { companyId: 'cmp_scope_b' }).allowed, true);
  // المنح غير المقيّدة للدور لا تتأثر.
  assert.equal(AuthorizationService.evaluate(user, 'projects.view', { companyId: 'cmp_scope_a' }).allowed, true);
});

test('site/project dimensions resolve through project and site records', async () => {
  const db = await boot();
  seedOrgs(db);
  const role = PermissionService.createRole({ code: 'test_orgscope_dims', name: 'Org scope dims' }, adminUser);
  PermissionService.setRolePermissions(role.code, ['employees.view'], adminUser);
  const user = makeUser(db, 'usr_orgscope_dims', role.code);

  const customerId = 'cus_orgscope';
  db.run(`INSERT OR REPLACE INTO customers (id, code, name, phone) VALUES (?, ?, ?, ?)`, [customerId, 'OSC-1', 'Org Scope', '01000000000']);
  const project = new ProjectService().createProject({ name: 'Scoped Project', customerId });
  db.run('UPDATE projects SET company_id = ?, site_id = ? WHERE id = ?', ['cmp_scope_a', 'site_scope_a1', project.id]);

  // منحة على مستوى الموقع — يجب أن تطابق عبر projectId (يُشتق site/company).
  UserPermissionService.setUserOverride(
    user.id, 'projects.approve', 'GRANT', adminUser, undefined,
    undefined, { siteId: 'site_scope_a1' }
  );
  // منحة على مستوى المشروع نفسه.
  UserPermissionService.setUserOverride(
    user.id, 'projects.close', 'GRANT', adminUser, undefined,
    undefined, { projectId: project.id }
  );
  resetCaches(user.id);

  assert.equal(AuthorizationService.evaluate(user, 'projects.approve', { projectId: project.id }).allowed, true);
  assert.equal(AuthorizationService.evaluate(user, 'projects.approve', { siteId: 'site_scope_b1' }).allowed, false);
  assert.equal(AuthorizationService.evaluate(user, 'projects.close', { projectId: project.id }).allowed, true);
  assert.equal(AuthorizationService.evaluate(user, 'projects.close', { projectId: 'prj_other' }).allowed, false);
});

function resetCaches(userId: string) {
  PermissionChecker.invalidate({ id: userId } as User);
}
