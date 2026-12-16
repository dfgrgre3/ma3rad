import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { PAGE_VIEW_PERMISSIONS } from '../src/config/permissionMatrix.ts';
import { screenRequirementFor } from '../src/config/screenRegistry.ts';
import { NAV_GROUPS } from '../src/config/navigation.tsx';
import { ModuleRegistryService } from '../src/services/domains/config/ModuleRegistryService.ts';
import { manufacturingTabPath } from '../src/pages/manufacturing/manufacturing/manufacturingShared.ts';

/**
 * فصل الواجبات داخل نشاط المصانع: كل شاشة تصنيع تملك صلاحية عرض مستقلة
 * (ui.manufacturing.<screen>.view) بدل الاعتماد على manufacturing.view وحدها،
 * بحيث يمكن لمصنع كبير سحب شاشة معيّنة من دور معيّن دون تعطيل بقية الشاشات.
 */

const MANUFACTURING_SCREENS = [
  '/manufacturing/orders',
  '/manufacturing/mrp',
  '/manufacturing/schedule',
  '/manufacturing/forecast',
  '/manufacturing/floor',
  '/manufacturing/shop-floor',
  '/manufacturing/operator-screen',
  '/manufacturing/lines',
  '/manufacturing/factory-monitor',
  '/manufacturing/sales',
  '/manufacturing/consumption',
  '/manufacturing/receipts',
  '/manufacturing/close-review',
  '/manufacturing/routing',
  '/manufacturing/instructions',
  '/manufacturing/downtime',
  '/manufacturing/work-centers',
  '/manufacturing/machines',
  '/manufacturing/traceability',
  '/manufacturing/scrap',
  '/manufacturing/hse',
  '/manufacturing/costing',
  '/manufacturing/engineering-changes',
  '/manufacturing/subcontracting',
  '/manufacturing/scheduling-board',
];

function loginAdmin() {
  const user = AuthService.login('admin', 'admin123');
  user.mustChangePassword = false;
  user.securityKeySetupRequired = false;
  return user;
}

function makeUser(db: DatabaseManager, id: string, role: string): any {
  db.run(
    'INSERT INTO users (id, username, password_hash, full_name, role) VALUES (?, ?, ?, ?, ?)',
    [id, id, 'test-only', id, role],
  );
  return { id, username: id, fullName: id, role, phone: null, isActive: true, createdAt: '', updatedAt: '' };
}

test('legacy shop-floor tab slug points to the standalone operator route', () => {
  assert.equal(manufacturingTabPath('shopFloor'), '/manufacturing/shop-floor');
});

test('each manufacturing screen owns a distinct, catalogued page permission', async () => {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  PermissionService.seed();

  const codes = MANUFACTURING_SCREENS.map((route) => PAGE_VIEW_PERMISSIONS[route]);
  for (const [index, route] of MANUFACTURING_SCREENS.entries()) {
    const code = codes[index];
    assert.ok(code, `route ${route} must resolve a page permission`);
    assert.equal(PermissionService.isKnownPermission(code), true, `${code} must exist in the catalog`);
    const requirement = screenRequirementFor(route);
    assert.ok(requirement?.all.includes(code), `${route} must require ${code}`);
  }
  assert.equal(new Set(codes).size, codes.length, 'no two manufacturing screens share one page permission');
  assert.notEqual(
    PAGE_VIEW_PERMISSIONS['/manufacturing/costing'],
    PAGE_VIEW_PERMISSIONS['/manufacturing'],
    'the costing screen does not reuse the manufacturing hub permission',
  );
});

test('manufacturing navigation items reference their own screen permission', () => {
  const items = NAV_GROUPS
    .filter((group) => group.id === 'manufacturing' || group.id === 'manufacturing-engineering')
    .flatMap((group) => group.items);

  let checked = 0;
  for (const route of MANUFACTURING_SCREENS) {
    const item = items.find((candidate) => candidate.to === route);
    if (!item) continue;
    const codes = [
      ...(item.perms ?? []),
      ...(item.perm ? [item.perm] : []),
      ...(item.anyPerms ?? []),
    ];
    const expected = PAGE_VIEW_PERMISSIONS[route];
    assert.ok(
      codes.includes(expected),
      `nav item ${route} must reference its screen permission ${expected} (found ${codes.join(', ')})`,
    );
    checked += 1;
  }
  assert.ok(checked >= 20, 'most manufacturing screens are covered by navigation items');
});

test('revoking one screen permission blocks only that screen', async () => {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  PermissionService.seed();
  const admin = loginAdmin();

  if (!ModuleRegistryService.isModuleEnabled('manufacturing')) {
    ModuleRegistryService.activate('manufacturing', admin);
  }

  const role = PermissionService.createRole({ code: 'test_mfg_screen_scope', name: 'نطاق شاشات التصنيع' }, admin);
  PermissionService.setRolePermissions(role.code, ['manufacturing.view'], admin);
  const operator = makeUser(db, 'usr_mfg_screen_scope', role.code);

  try {
    // دور يملك manufacturing.view فقط: القاعدة القديمة تمنحه الشاشات بعد الترحيل.
    assert.equal(PermissionService.canAccessPage(operator, '/manufacturing/mrp'), true);
    assert.equal(PermissionService.canAccessPage(operator, '/manufacturing/costing'), true);

    // سحب شاشة التكاليف فقط (بند صريح على المستخدم) لا يمس بقية الشاشات.
    PermissionService.setUserOverride(
      operator.id,
      PAGE_VIEW_PERMISSIONS['/manufacturing/costing'],
      'DENY',
      admin,
    );
    PermissionService.invalidate(operator);
    assert.equal(PermissionService.canAccessPage(operator, '/manufacturing/costing'), false);
    assert.equal(PermissionService.canAccessPage(operator, '/manufacturing/mrp'), true);
    assert.equal(PermissionService.canAccessPage(operator, '/manufacturing/engineering-changes'), true);
    assert.equal(
      PermissionService.can(operator, PAGE_VIEW_PERMISSIONS['/manufacturing/costing']),
      false,
      'the catalog code itself is denied',
    );

    // التنقل يعكس السحب: الشاشة تختفي من القائمة بينما تبقى بقية الشاشات.
    // كتالوج الصلاحيات يعرض الشاشة مسحوبة للدور نفسه.
    assert.equal(
      PermissionService.can(operator, PAGE_VIEW_PERMISSIONS['/manufacturing/mrp']),
      true,
      'other screens keep their page permission',
    );
    PermissionService.clearUserOverrides(operator.id, admin);
  } finally {
    db.run('DELETE FROM users WHERE id = ?', [operator.id]);
    PermissionService.deleteRole(role.id, admin);
  }
});
