import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  listScreens,
  screenPermissionBase,
  screenRequirementFor,
  tabPermissionCode,
} from '../src/config/screenRegistry.ts';
import { PAGE_VIEW_PERMISSIONS } from '../src/config/permissionMatrix.ts';
import { ROUTE_PERMISSIONS } from '../src/config/routePermissions.ts';
import { NAV_GROUPS } from '../src/config/navigation.tsx';

const samplePath = (pattern: string): string =>
  pattern.includes(':') ? pattern.replace(/:[^/]+/g, 'x1') : pattern;

test('screen registry covers every route rule and page-view pattern', () => {
  const screens = listScreens();
  const patterns = new Set(screens.map((screen) => screen.pathPattern));
  for (const rule of ROUTE_PERMISSIONS) {
    assert.ok(patterns.has(rule.path), `missing screen for route rule ${rule.path}`);
  }
  for (const pattern of Object.keys(PAGE_VIEW_PERMISSIONS)) {
    assert.ok(patterns.has(pattern), `missing screen for page view ${pattern}`);
  }
});

test('requirement merges route rule and page-view code', () => {
  const sales = screenRequirementFor('/sales');
  assert.ok(sales);
  assert.ok(sales.all.includes('sales.view'));
  assert.ok(sales.all.includes('ui.sales.invoices.view'));

  const statements = screenRequirementFor('/reports/statements');
  assert.ok(statements);
  assert.ok(statements.all.includes('reports.financial.view'));
});

test('dynamic page patterns resolve to their own view code', () => {
  const detail = screenRequirementFor('/products/123');
  assert.ok(detail);
  assert.ok(detail.all.includes('products.view'));
  assert.ok(detail.all.includes('ui.products.detail.view'));
});

test('unknown paths have no screen requirement', () => {
  assert.equal(screenRequirementFor('/no-such-screen'), null);
  assert.equal(screenRequirementFor(null), null);
  assert.equal(screenRequirementFor(undefined), null);
});

test('fixed conflicts stay unified', () => {
  const debts = screenRequirementFor('/finance/debts');
  assert.ok(debts?.all.includes('finance.debts.view'));
});

test('restaurant nav permissions match route permissions', () => {
  const paths = [
    '/restaurant/alerts',
    '/restaurant/maintenance',
    '/restaurant/supplier-contracts',
    '/restaurant/orders-analysis',
  ];
  for (const path of paths) {
    const route = ROUTE_PERMISSIONS.find((rule) => rule.path === path);
    assert.ok(route, `missing route rule for ${path}`);
    const item = NAV_GROUPS.flatMap((group) => group.items).find((navItem) => navItem.to === path);
    assert.ok(item, `missing navigation item for ${path}`);
    assert.deepEqual([...(item.anyPerms ?? [])].sort(), [...(route.any ?? [])].sort(),
      `navigation and route permissions differ for ${path}`);
  }
});

test('screen permission base and tab codes', () => {
  const base = screenPermissionBase('/sales');
  assert.equal(base, 'ui.sales.invoices');
  assert.equal(tabPermissionCode(base!, 'payments'), 'ui.sales.invoices.section.payments.view');
  assert.equal(tabPermissionCode(base!, 'no-such-tab'), null);
  assert.equal(screenPermissionBase('/no-such-screen'), null);
});
