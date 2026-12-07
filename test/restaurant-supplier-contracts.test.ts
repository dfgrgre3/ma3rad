import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { ModuleRegistryService } from '../src/services/domains/config/ModuleRegistryService.ts';
import { MODULE_IDS } from '../src/config/moduleRegistry.ts';
import { ProcurementService } from '../src/services/domains/procurement/ProcurementService.ts';
import { RestaurantSupplierContractService } from '../src/services/domains/restaurant/RestaurantSupplierContractService.ts';
import { RestaurantInsightsService } from '../src/services/domains/restaurant/RestaurantInsightsService.ts';

const q = <T = any>(sql: string, params: any[] = []) => DatabaseManager.getInstance().query<T>(sql, params);
const addDays = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };

test('supplier contracts: expiry states, validation, insight and quotation vs contract price', async () => {
  const manager = DatabaseManager.getInstance();
  await manager.initialize();
  await PermissionService.seed();
  const user = AuthService.login('admin', 'admin123');
  user.mustChangePassword = false; user.securityKeySetupRequired = false;
  AuthService.setCurrentUser(user);
  ModuleRegistryService.setEnabledModules([...MODULE_IDS], user, 'contracts test');
  q(`INSERT OR REPLACE INTO suppliers (id, code, name, phone) VALUES ('sup_ct_a', 'CT-A', 'مورد أ', '010')`);
  q(`INSERT OR REPLACE INTO suppliers (id, code, name, phone) VALUES ('sup_ct_b', 'CT-B', 'مورد ب', '011')`);
  q(`INSERT OR REPLACE INTO products (id, product_type, custom_unit, sku, barcode, name, category_id, brand_id, grade, size,
       base_unit, sell_unit, pieces_per_box, meters_per_box, cost_price, selling_price_m2, min_selling_price_m2, is_active)
     VALUES ('prod_ct', 'GENERAL', 'كجم', 'SKU-CT', 'BAR-CT', 'دجاج', 'cat_floor', 'br_cleo', '', '', 'PIECE', 'PIECE', 1, 1, 5000, 0, 0, 1)`);

  const svc = new RestaurantSupplierContractService();
  assert.throws(() => svc.saveContract({ supplierId: 'sup_ct_a', title: 'x', endsAt: 'bad', prices: [] }), /تاريخ انتهاء/);
  assert.throws(() => svc.saveContract({ supplierId: 'sup_ct_a', title: 'x', endsAt: addDays(5),
    prices: [{ productId: 'prod_ct', unitPrice: 1 }, { productId: 'prod_ct', unitPrice: 2 }] }), /مكرر/);

  const soon = svc.saveContract({ supplierId: 'sup_ct_a', title: 'عقد دجاج', endsAt: addDays(5), prices: [{ productId: 'prod_ct', unitPrice: 50 }] });
  const expired = svc.saveContract({ supplierId: 'sup_ct_b', title: 'عقد منتهٍ', endsAt: addDays(-3), prices: [{ productId: 'prod_ct', unitPrice: 40 }] });
  const far = svc.saveContract({ supplierId: 'sup_ct_a', title: 'بعيد', endsAt: addDays(200), prices: [] });
  const byId = new Map(svc.getContracts().map((c) => [c.id, c]));
  assert.equal(byId.get(soon)!.state, 'EXPIRING_SOON');
  assert.equal(byId.get(expired)!.state, 'EXPIRED');
  assert.equal(byId.get(far)!.state, 'ACTIVE');
  assert.equal(byId.get(soon)!.prices[0].unitPrice, 50);
  assert.deepEqual(svc.getExpiring(30).map((c) => c.id).sort(), [expired, soon].sort());

  const insight = new RestaurantInsightsService().getInsights().find((i) => i.id === 'supplier-contracts-expiring');
  assert.ok(insight, 'expiring contracts must raise an insight');
  assert.equal(insight!.severity, 'CRITICAL');

  const proc = new ProcurementService();
  const rfq = proc.createRfq({ items: [{ productId: 'prod_ct', quantityM2: 10 }] });
  proc.addSupplierQuotation({ rfqId: rfq.id, supplierId: 'sup_ct_a', quotationNumber: 'Q-CT-A', items: [{ productId: 'prod_ct', quantityM2: 10, unitCost: 55 }] });
  proc.addSupplierQuotation({ rfqId: rfq.id, supplierId: 'sup_ct_b', quotationNumber: 'Q-CT-B', items: [{ productId: 'prod_ct', quantityM2: 10, unitCost: 45 }] });
  const cmp = svc.compareRfqWithContracts(rfq.id);
  const a = cmp.find((r) => r.supplierId === 'sup_ct_a')!;
  assert.equal(a.contractPrice, 50);
  assert.equal(a.verdict, 'ABOVE_CONTRACT');
  assert.equal(a.variancePct, 10);
  const b = cmp.find((r) => r.supplierId === 'sup_ct_b')!;
  assert.equal(b.verdict, 'NO_CONTRACT', 'an expired contract must not be used as the reference price');

  svc.cancelContract(soon);
  assert.equal(svc.getContracts().find((c) => c.id === soon)!.state, 'CANCELLED');
  assert.equal(svc.compareRfqWithContracts(rfq.id).find((r) => r.supplierId === 'sup_ct_a')!.verdict, 'NO_CONTRACT');
});
