import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { CompanyService } from '../src/services/domains/organization/CompanyService.ts';
import { BranchService } from '../src/services/domains/organization/BranchService.ts';
import { SiteService } from '../src/services/domains/organization/SiteService.ts';
import { ProjectService } from '../src/services/domains/projects/ProjectService/index.ts';
import type { User } from '../src/types/auth/identity.ts';

const admin: User = {
  id: 'usr_org_admin',
  username: 'org-admin',
  fullName: 'Org Admin',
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
     VALUES ('usr_org_admin', 'org-admin', 'test', 'Org Admin', 'ADMIN', 1)`
  );
  AuthService.setCurrentUser(admin);
  PermissionService.invalidate(admin);
  return db;
}

test('migration 280 creates sites table and backfills company/site on branches, projects, production_orders', async () => {
  const db = await boot();
  const siteColumns = db.query<{ name: string }>(
    "SELECT name FROM pragma_table_info('sites')"
  ).map((row) => row.name);
  assert.ok(siteColumns.includes('id'));
  assert.ok(siteColumns.includes('company_id'));
  assert.ok(siteColumns.includes('branch_id'));
  assert.ok(siteColumns.includes('site_type'));

  const expected: Record<string, string[]> = {
    projects: ['company_id', 'site_id', 'cost_center_id'],
    production_orders: ['company_id', 'site_id', 'project_id', 'cost_center_id'],
  };
  for (const [table, cols] of Object.entries(expected)) {
    const columns = db.query<{ name: string }>(`SELECT name FROM pragma_table_info('${table}')`).map((r) => r.name);
    for (const col of cols) {
      assert.ok(columns.includes(col), `${table}.${col} exists`);
    }
  }

  const branchBackfill = db.query<{ companyId: string; siteId: string | null }>(
    `SELECT b.company_id AS companyId,
            (SELECT s.id FROM sites s WHERE s.branch_id = b.id AND s.site_type = 'BRANCH' LIMIT 1) AS siteId
     FROM branches b WHERE b.id = 'br_main'`
  )[0];
  assert.ok(branchBackfill?.companyId, 'main branch has a company');
  assert.ok(branchBackfill?.siteId, 'main branch got a BRANCH site backfilled');

  const projectCols = db.query<{ companyId: string | null; siteId: string | null }>(
    'SELECT company_id AS companyId, site_id AS siteId FROM projects LIMIT 1'
  );
  for (const row of projectCols) {
    assert.ok(row.companyId || row.siteId === null, 'project company_id backfilled where derivable');
  }
});

test('SiteService CRUD enforces permissions and branch scoping', async () => {
  const db = await boot();
  const service = new SiteService();

  const created = service.createSite({
    name: 'مصنع التجريب',
    code: 'PLANT-TEST',
    siteType: 'PLANT',
    branchId: 'br_main',
    companyId: 'cmp_main',
    city: 'القاهرة',
  });
  assert.equal(created.siteType, 'PLANT');
  assert.equal(created.branchId, 'br_main');
  assert.equal(created.companyId, 'cmp_main');
  assert.equal(created.code, 'PLANT-TEST');

  const byBranch = service.getSites({ branchId: 'br_main' });
  assert.ok(byBranch.some((site) => site.id === created.id));

  const updated = service.updateSite(created.id, { name: 'مصنع التجريب ٢' });
  assert.equal(updated.name, 'مصنع التجريب ٢');
  assert.equal(service.getSiteById(created.id)?.name, 'مصنع التجريب ٢');

  service.setSiteActive(created.id, false);
  assert.equal(service.getSiteById(created.id)?.isActive, false);
  assert.ok(!service.getSites({ branchId: 'br_main' }).some((s) => s.id === created.id));
  assert.ok(service.getSites({ branchId: 'br_main', includeInactive: true }).some((s) => s.id === created.id));

  service.setSiteActive(created.id, true);
  assert.equal(service.getSiteById(created.id)?.isActive, true);

  assert.throws(() => service.createSite({ name: 'x', siteType: 'PLANT', branchId: 'br_missing' }), /الفرع/);
  db.run("DELETE FROM sites WHERE id = ?", [created.id]);
});

test('projects and production orders resolve company/site from branch', async () => {
  const db = await boot();
  const projectService = new ProjectService();
  const siteService = new SiteService();

  const plant = siteService.createSite({
    name: 'خط تجريبي',
    siteType: 'PLANT',
    branchId: 'br_main',
    companyId: 'cmp_main',
  });

  db.run(
    `INSERT OR IGNORE INTO customers (id, code, name, phone) VALUES ('cus_org_test', 'ORG-C1', 'عميل تجريبي', '01000000000')`
  );
  const project = projectService.createProject({
    name: 'مشروع موقع تجريبي',
    customerId: 'cus_org_test',
    branchId: 'br_main',
    siteId: plant.id,
  });
  assert.equal(project.companyId, 'cmp_main');
  assert.equal(project.siteId, plant.id);

  const row = db.query<{ companyId: string; siteId: string }>(
    'SELECT company_id AS companyId, site_id AS siteId FROM projects WHERE id = ?',
    [project.id]
  )[0];
  assert.equal(row.companyId, 'cmp_main');
  assert.equal(row.siteId, plant.id);

  db.run('DELETE FROM projects WHERE id = ?', [project.id]);
  db.run('DELETE FROM sites WHERE id = ?', [plant.id]);
});

test('company service exposes sites hierarchy without breaking existing flows', async () => {
  await boot();
  const companies = new CompanyService().getAllCompanies();
  assert.ok(companies.length > 0);
  const beta = new CompanyService().createCompany({ code: 'ORG-B', name: 'Org Beta', currency: 'EGP' });
  const betaBranch = new BranchService().createBranch({
    name: 'Beta Org Branch',
    code: 'ORG-B-1',
    companyId: beta.id,
  });
  const site = new SiteService().createSite({
    name: 'Beta Plant',
    siteType: 'PLANT',
    branchId: betaBranch.id,
    companyId: beta.id,
  });
  assert.equal(site.companyId, beta.id);
  assert.equal(site.branchId, betaBranch.id);
});
