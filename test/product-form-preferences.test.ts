import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { ProductFormPreferencesService } from '../src/services/domains/products/ProductFormPreferencesService.ts';
import { ProductService } from '../src/services/domains/products/ProductService.ts';
import { resolveProductCatalogActivity } from '../src/config/productCatalogActivity.ts';

test('product catalog fields and classifications follow the selected business activity', () => {
  const ceramics = resolveProductCatalogActivity('ceramics');
  assert.equal(ceramics.showProductTypeSelector, true);
  assert.equal(ceramics.defaultProductType, 'CERAMIC');

  const showroom = resolveProductCatalogActivity('showroom');
  assert.deepEqual(showroom.productTypeOptions.map((option) => option.value), ['GENERAL']);
  assert.equal(showroom.showItemClassFilter, false);

  const manufacturing = resolveProductCatalogActivity('manufacturing');
  assert.equal(manufacturing.requireItemClass, true);
  assert.equal(manufacturing.showItemClassInBasic, true);
  assert.ok(manufacturing.itemClasses.includes('RAW'));

  const restaurant = resolveProductCatalogActivity('restaurant');
  assert.equal(restaurant.requireItemClass, true);
  assert.deepEqual(restaurant.itemClasses, ['RAW', 'PACKAGING', 'SEMI_FINISHED', 'FINISHED']);
  assert.equal(resolveProductCatalogActivity('custom').showProductTypeSelector, true);
});

test('product form defaults and tone choices persist in the database and can be cleared', async () => {
  await DatabaseManager.getInstance().initialize();
  AuthService.login('admin', 'admin123');
  { const __u = AuthService.getCurrentUser(); if (__u) __u.mustChangePassword = false; }

  const rawProducts = new ProductService().getProductsPage('', undefined, undefined, 1, 25, { itemClass: 'RAW' });
  assert.ok(rawProducts.items.every((product) => product.itemClass === 'RAW'));

  const service = new ProductFormPreferencesService();
  const tone = `test-tone-${Date.now()}`;
  service.saveField('tone', tone);
  assert.equal(service.getPreferences().tone, tone);

  service.saveField('color', 'حليبي');
  service.replacePreferences({ tone });
  assert.deepEqual(service.getPreferences(), { tone });

  service.clearField('tone');
  assert.equal(Object.prototype.hasOwnProperty.call(service.getPreferences(), 'tone'), false);
  assert.deepEqual(service.getPreferences(), {});

  assert.equal(service.addTone(tone), tone);
  assert.ok(service.getTones().includes(tone));
  assert.throws(() => service.addTone(tone), /موجود بالفعل/);

  service.saveField('tone', tone);
  service.deleteTone(tone);
  assert.ok(!service.getTones().includes(tone));
  assert.equal(Object.prototype.hasOwnProperty.call(service.getPreferences(), 'tone'), false);
});
