import './integration.setup.ts';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { UnitConsistencyService } from '../src/services/domains/products/UnitConsistencyService.ts';
import { UnitsService } from '../src/services/domains/products/UnitsService.ts';
import { insertInvoiceItems } from '../src/services/domains/sales/invoiceCreation/itemPersistence.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';

test('Units master: default units, conversion factors and review table', async () => {
  await DatabaseManager.getInstance().initialize();
  await PermissionService.seed();
  AuthService.login('admin', 'admin123');
  const current = AuthService.getCurrentUser();
  if (current) current.mustChangePassword = false;
  const service = new UnitsService();
  const units = service.getUnits();
  const byCode = (code: string) => units.find((u) => u.code === code)!;

  assert.equal(byCode('KG').dimension, 'WEIGHT');
  assert.equal(byCode('TON').factorToBase, 1000);
  assert.equal(byCode('G').factorToBase, 0.001);
  assert.equal(byCode('CARTON').factorToBase, 24);
  assert.equal(byCode('PACK').factorToBase, 10);
  assert.equal(byCode('M2').dimension, 'AREA');
  assert.equal(byCode('L').dimension, 'VOLUME');
  assert.equal(byCode('PCS').dimension, 'COUNT');

  const converted = service.convert(2, byCode('CARTON').id, byCode('PCS').id);
  assert.equal(converted.result, 48);
  const tons = service.convert(2, byCode('TON').id, byCode('KG').id);
  assert.equal(tons.result, 2000);
  assert.throws(() => service.convert(1, byCode('TON').id, byCode('M').id), /أبعاد مختلفة/);
  assert.ok(service.getConversionReview().length >= units.length);
});

test('Unit consistency blocks mismatched dimensions across purchase/receipt/issue/production', async () => {
  await DatabaseManager.getInstance().initialize();
  await PermissionService.seed();
  AuthService.login('admin', 'admin123');
  const current = AuthService.getCurrentUser();
  if (current) current.mustChangePassword = false;
  const guard = new UnitConsistencyService();
  // البذر يتم عند أول قراءة من الخدمة.
  new UnitsService().getUnits();
  assert.equal(guard.isEnabled(), true);

  const kgProduct = { productType: 'GENERAL', baseUnit: 'KG', customUnit: '' };
  const cartonProduct = { productType: 'GENERAL', baseUnit: 'BOX', customUnit: '', piecesPerBox: 24 };
  const m2Product = { productType: 'CERAMIC', baseUnit: 'M2', metersPerBox: 1.44 };

  for (const stage of ['أمر الشراء', 'استلام أمر الشراء', 'الصرف', 'أمر الإنتاج']) {
    assert.doesNotThrow(() => guard.assertCompatible(stage, kgProduct, 'KG', 'منتج كجم'));
    assert.doesNotThrow(() => guard.assertCompatible(stage, cartonProduct, 'CARTON', 'كرتونة'));
    assert.throws(
      () => guard.assertCompatible(stage, kgProduct, 'M2', 'منتج كجم'),
      /اختلاف الوحدات/
    );
    assert.throws(
      () => guard.assertCompatible(stage, m2Product, 'KG', 'سيراميك'),
      /اختلاف الوحدات/
    );
  }

  assert.equal(guard.dimensionOf('طن'), 'WEIGHT');
  assert.equal(guard.dimensionOf('كرتونة'), 'COUNT');
  assert.equal(guard.dimensionOf('متر مربع'), 'AREA');
  assert.equal(guard.factor('TON', 'KG'), 1000);
  assert.equal(guard.factor('CARTON', 'PCS'), 24);
  assert.equal(guard.factor('TON', 'M'), null);
});

test('unit validation does not require an authenticated product-view user', async () => {
  await DatabaseManager.getInstance().initialize();
  await PermissionService.seed();
  const user = AuthService.login('admin', 'admin123');
  user.mustChangePassword = false;
  user.securityKeySetupRequired = false;
  AuthService.setCurrentUser(user);
  new UnitsService().getUnits();

  const guard = new UnitConsistencyService();
  AuthService.logout();
  assert.doesNotThrow(() => guard.assertCompatible(
    'صرف المخزون (البيع)',
    { productType: 'GENERAL', baseUnit: 'KG' },
    'G',
    'مكون مخزون'
  ));
  assert.equal(guard.factor('G', 'KG'), 0.001);
});

test('Stock issue (sales invoice) refuses a unit from a different dimension', async () => {
  await DatabaseManager.getInstance().initialize();
  await PermissionService.seed();
  AuthService.login('admin', 'admin123');
  const current = AuthService.getCurrentUser();
  if (current) current.mustChangePassword = false;
  new UnitsService().getUnits();

  const base = {
    id: 'sii_mismatch', invoiceId: '', productId: 'prod_missing', productName: 'صنف اختبار',
    productSku: '', productGrade: '', size: '', quantityM2: 1,
    boxesCount: 0, piecesCount: 0, unitPrice: 1, originalUnitPrice: 1,
    unitCost: 1, discountAmount: 0, totalPrice: 1, totalCost: 1, profit: 0,
    fifoPlan: null, specialStockId: null, specialNumber: null,
    metersPerBox: 1, piecesPerBox: 1, productType: 'GENERAL', tracksStock: false, serialNumbers: [],
  };
  const db = DatabaseManager.getInstance().getDatabase();
  assert.throws(
    () => insertInvoiceItems(db, { warehouseId: 'wh_main', items: [] } as any,
      [{ ...base, baseUom: 'KG', soldBy: 'M2' } as any], 'inv_x', 'INV-X', { id: 'usr_admin' }, 'AVERAGE', false),
    /اختلاف الوحدات.*صرف المخزون/
  );
  // وحدة متوافقة (TON داخل بُعد الوزن) تجتاز تحقق الوحدات؛ قد يفشل الإدراج لاحقاً بسبب بيانات اختبار،
  // لكن يجب ألا يظهر خطأ «اختلاف الوحدات».
  try {
    insertInvoiceItems(db, { warehouseId: 'wh_main', items: [] } as any,
      [{ ...base, id: 'sii_ok', baseUom: 'KG', soldBy: 'TON' } as any], 'inv_y', 'INV-Y', { id: 'usr_admin' }, 'AVERAGE', false);
  } catch (error) {
    assert.doesNotMatch(error instanceof Error ? error.message : String(error), /اختلاف الوحدات/);
  }
});
