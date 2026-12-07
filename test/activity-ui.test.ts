import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isActivityPathHidden } from '../src/config/activityPageVisibility.ts';
import { isActivityControlHidden } from '../src/config/activityUiRules.ts';
import { resolveHubTabs, resolveHubTabLabel } from '../src/config/activityHubTabs.ts';
import { getActivityRows } from '../src/config/activityCatalog.ts';

test('wildcard hidden paths cover parameterized routes', () => {
  // ceramics hides imported-products tracking for its activity.
  assert.equal(isActivityPathHidden('/customers/imported-products', 'ceramics'), true);
  assert.equal(isActivityPathHidden('/customers/cust_123/imported-products', 'ceramics'), true);
  // The wildcard must not over-match sibling routes.
  assert.equal(isActivityPathHidden('/customers/cust_123/quotations', 'ceramics'), false);
  // Retail-family activities keep the page.
  assert.equal(isActivityPathHidden('/customers/cust_123/imported-products', 'showroom'), false);
});

test('restaurants hide generic cashbox shifts but keep restaurant shifts', () => {
  assert.equal(isActivityPathHidden('/cashboxes', 'restaurant'), true);
  assert.equal(isActivityPathHidden('/finance/treasury', 'restaurant'), true);
  assert.equal(isActivityPathHidden('/operations/shifts', 'restaurant'), true);
  assert.equal(isActivityPathHidden('/hr/shifts', 'restaurant'), true);
  assert.equal(isActivityPathHidden('/restaurant/shifts', 'restaurant'), false);
});

test('activity control rules hide POS checkout for service activities only', () => {
  assert.equal(isActivityControlHidden('sales.pos-checkout', 'custom'), true);
  assert.equal(isActivityControlHidden('sales.pos-checkout', 'manufacturing'), true);
  assert.equal(isActivityControlHidden('sales.pos-checkout', 'ceramics'), false);
  assert.equal(isActivityControlHidden('sales.pos-checkout', 'showroom'), false);
});

test('control rules resolve through family ids too', () => {
  // professional_services family hides barcode labels for all its activities.
  assert.equal(isActivityControlHidden('products.barcode-labels', 'professional_services'), true);
  assert.equal(isActivityControlHidden('products.barcode-labels', 'custom'), true);
  assert.equal(isActivityControlHidden('products.barcode-labels', 'ceramics'), false);
});

test('crm hub tabs get activity labels and activity ordering', () => {
  const tabs = [
    { id: 'dashboard', label: 'لوحة CRM', path: '/crm/dashboard' },
    { id: 'customers', label: 'العملاء', path: '/customers' },
    { id: 'leads', label: 'العملاء المحتملون', path: '/crm/leads' },
  ];
  const resolved = resolveHubTabs('crm', tabs, 'restaurant');
  const byId = new Map(resolved.map((t) => [t.id, t]));
  // The restaurant keeps only the customers tab, with guest wording.
  assert.equal(byId.get('customers')?.label, 'الضيوف والعملاء');
  assert.equal(byId.has('leads'), false);
  assert.deepEqual(resolved.map((t) => t.id), ['customers']);
});

test('resolveHubTabLabel falls back to the provided label', () => {
  assert.equal(resolveHubTabLabel('crm', 'unknown-tab', 'fallback', 'restaurant'), 'fallback');
  assert.equal(resolveHubTabLabel('receivables', 'installments', 'x', 'professional_services'), 'أتعاب بالتقسيط');
});

test('every catalog activity resolves hub labels without crashing', () => {
  const tabs = [{ id: 'customers', label: 'العملاء', path: '/customers' }];
  for (const activity of getActivityRows()) {
    const [tab] = resolveHubTabs('crm', tabs, activity.id);
    if (tab) assert.ok(tab.label.length > 0, `empty label for ${activity.id}`);
  }
});
