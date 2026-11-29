import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { AppConfigService } from '../src/services/domains/config/AppConfigService.ts';
import { CustomizationService } from '../src/services/domains/config/CustomizationService.ts';
import { TerminologyService } from '../src/services/domains/config/TerminologyService.ts';
import { NavigationService } from '../src/services/domains/config/NavigationService.ts';
import { normalizeCustomPagePath } from '../src/config/customizationCatalog.ts';

function loginAdmin(): void {
  PermissionService.seed();
  AuthService.login('admin', 'admin123');
  const user = AuthService.getCurrentUser();
  if (user) user.mustChangePassword = false;
  AppConfigService.setActiveContext(null);
}

test('customization: scoped terminology overrides resolve by active context and survive reload', async () => {
  await DatabaseManager.getInstance().initialize();
  loginAdmin();

  const key = 'entities.customers.plural' as const;
  const original = TerminologyService.getTerm(key);

  CustomizationService.setOverride('terminology', key, 'عملاء المعرض', 'organization');
  assert.equal(TerminologyService.getTerm(key), 'عملاء المعرض');

  // A company-specific override wins over the organization fallback.
  CustomizationService.setOverride('terminology', key, 'عملاء الفرع', 'company', 'co-1');
  assert.equal(TerminologyService.getTerm(key), 'عملاء المعرض');
  AppConfigService.setActiveContext({ companyId: 'co-1' });
  assert.equal(TerminologyService.getTerm(key), 'عملاء الفرع');

  // Removing the scoped override exposes the organization value again.
  CustomizationService.deleteOverride('terminology', key, 'company', 'co-1');
  assert.equal(TerminologyService.getTerm(key), 'عملاء المعرض');

  CustomizationService.setOverride('terminology', key, '', 'organization');
  assert.equal(TerminologyService.getTerm(key), original);
});

test('customization: administrator-defined pages are created, rendered in the menu, edited and deleted', async () => {
  await DatabaseManager.getInstance().initialize();
  loginAdmin();

  const path = normalizeCustomPagePath('exhibition-report');
  assert.equal(path, '/custom/exhibition-report');

  const page = CustomizationService.createPage({
    path,
    label: 'تقرير المعرض',
    description: 'تقرير مخصص',
    blocks: [{ id: 'intro', kind: 'paragraph', label: 'نبذة', value: 'مرحبًا' }],
  });
  assert.equal(page.path, path);
  assert.equal(page.blocks[0]?.value, 'مرحبًا');
  assert.deepEqual(CustomizationService.getPage(path)?.blocks, page.blocks);

  const groups = NavigationService.getGroups();
  const customGroup = groups.find((group) => group.id === 'custom');
  assert.ok(customGroup, 'custom pages group must appear in the navigation');
  assert.ok(customGroup!.items.some((item) => item.to === path && item.label === 'تقرير المعرض'));

  // Scoped page label override changes the menu entry.
  CustomizationService.setOverride('page', path, 'تقرير المعرض - فرع', 'branch', 'br-1');
  AppConfigService.setActiveContext({ branchId: 'br-1' });
  assert.ok(NavigationService.getGroups().find((group) => group.id === 'custom')!
    .items.some((item) => item.label === 'تقرير المعرض - فرع'));

  CustomizationService.updatePage(page.id, { enabled: false });
  assert.equal(CustomizationService.listPages(false).some((item) => item.id === page.id), false);

  CustomizationService.deletePage(page.id);
  assert.equal(CustomizationService.getPage(path), null);
});

test('customization: writes require settings.update permission', async () => {
  await DatabaseManager.getInstance().initialize();
  loginAdmin();
  const path = normalizeCustomPagePath('guarded-page');
  const page = CustomizationService.createPage({ path, label: 'صفحة محمية' });

  AuthService.logout();
  assert.throws(() => CustomizationService.updatePage(page.id, { label: 'محاولة تعديل' }), /صلاحية/);
  assert.throws(() => CustomizationService.setOverride('terminology', 'entities.customers.plural', 'x'), /صلاحية/);

  loginAdmin();
  CustomizationService.deletePage(page.id);
});
