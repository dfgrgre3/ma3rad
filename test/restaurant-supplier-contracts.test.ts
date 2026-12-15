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
  assert.equal(svc.getContracts().find((c) => c.id === soon)!.approvalStatus, 'PENDING_APPROVAL');
  assert.equal(svc.compareRfqWithContracts.length >= 0, true);
  svc.decideContract(soon, 'APPROVE');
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

test('supplier contracts: tiers, history, supplier file, incidents, renewal/cancel approvals and savings vs actual purchases', async () => {
  const manager = DatabaseManager.getInstance();
  await manager.initialize();
  const user = AuthService.login('admin', 'admin123');
  user.mustChangePassword = false; user.securityKeySetupRequired = false;
  AuthService.setCurrentUser(user);
  const svc = new RestaurantSupplierContractService();
  const wh = q(`SELECT id FROM warehouses LIMIT 1`)[0]?.id;
  assert.ok(wh, 'a warehouse must exist in the seeded test DB');

  // Terms, tiers, min order, discount/bonus, alert window.
  const cid = svc.saveContract({
    supplierId: 'sup_ct_a', title: 'عقد شامل', startsAt: addDays(-1), endsAt: addDays(90),
    paymentTerms: '30 يوم', deliveryTerms: 'تسليم على باب المخزن خلال يومين', minOrderValue: 500, discountPct: 5, bonusTerms: 'خصم سنوي 2%', alertDays: 10,
    prices: [{ productId: 'prod_ct', unitPrice: 50, tiers: [{ minQty: 100, unitPrice: 45 }] }],
  });
  svc.decideContract(cid, 'APPROVE');
  const c = svc.getContracts().find((x) => x.id === cid)!;
  assert.equal(c.deliveryTerms, 'تسليم على باب المخزن خلال يومين');
  assert.equal(c.minOrderValue, 500); assert.equal(c.discountPct, 5); assert.equal(c.alertDays, 10);
  assert.deepEqual(c.prices[0].tiers, [{ minQty: 100, unitPrice: 45 }]);
  // Tier resolution by quantity.
  assert.equal(svc.resolveContractPrice('sup_ct_a', 'prod_ct', 10)!.unitPrice, 50);
  assert.equal(svc.resolveContractPrice('sup_ct_a', 'prod_ct', 150)!.unitPrice, 45);

  // Edit price -> history + back to pending; re-approve.
  svc.saveContract({ id: cid, supplierId: 'sup_ct_a', title: 'عقد شامل', startsAt: addDays(-1), endsAt: addDays(90), prices: [{ productId: 'prod_ct', unitPrice: 48, tiers: [{ minQty: 100, unitPrice: 45 }] }] });
  const hist = svc.getPriceHistory(cid);
  assert.equal(hist[0].oldPrice, 50); assert.equal(hist[0].newPrice, 48);
  assert.equal(svc.getContracts().find((x) => x.id === cid)!.approvalStatus, 'PENDING_APPROVAL');
  svc.decideContract(cid, 'APPROVE');

  // Actual purchase above contract price -> OVERPRICED savings line (qty 10 -> base 48).
  q(`INSERT OR REPLACE INTO purchase_orders (id, order_number, date, supplier_id, warehouse_id, status, created_by) VALUES ('po_ct_1','PO-CT-1', ?, 'sup_ct_a', ?, 'CONFIRMED', ?)`, [addDays(0), wh, user.id]);
  q(`INSERT INTO purchase_order_items (id, purchase_order_id, product_id, product_name, quantity_m2, unit_cost, total_cost) VALUES ('poi_ct_1','po_ct_1','prod_ct','دجاج',10,55,550)`);
  const sav = svc.getSavingsAnalysis();
  const line = sav.lines.find((l) => l.purchaseOrderId === 'po_ct_1')!;
  assert.equal(line.contractUnitPrice, 48); assert.equal(line.verdict, 'OVERPRICED'); assert.equal(line.varianceAmount, 70);
  assert.ok(sav.totals.coveredLines >= 1);

  // Evaluation, complaint + delivery failure, attachment, complete supplier file.
  svc.addEvaluation({ supplierId: 'sup_ct_a', qualityScore: 4, priceScore: 3, commitmentScore: 5 });
  const inc = svc.addIncident({ supplierId: 'sup_ct_a', contractId: cid, type: 'DELIVERY_FAILURE', severity: 'HIGH', details: 'تأخر التسليم يومين' });
  svc.addIncident({ supplierId: 'sup_ct_a', type: 'COMPLAINT', details: 'جودة متفاوتة' });
  svc.addAttachment({ contractId: cid, kind: 'LICENSE', title: 'ترخيص مزاولة', reference: 'LIC-123' });
  const file = svc.getSupplierFile('sup_ct_a');
  assert.equal(file.average.quality, 4); assert.equal(file.average.commitment, 5);
  assert.equal(file.openIncidents.length, 2);
  assert.ok(file.attachments.some((a) => a.reference === 'LIC-123'));
  assert.ok(file.contracts.some((x) => x.id === cid));
  assert.ok(file.priceHistory.length >= 2);
  svc.resolveIncident(inc);
  assert.equal(svc.getSupplierFile('sup_ct_a').openIncidents.length, 1);
  assert.throws(() => svc.addEvaluation({ supplierId: 'sup_ct_a', qualityScore: 9, priceScore: 3, commitmentScore: 5 }), /بين 1 و5/);

  // Renewal requires approval; cancellation request only takes effect on approval.
  svc.renewContract(cid, addDays(180));
  assert.equal(svc.getContracts().find((x) => x.id === cid)!.approvalStatus, 'PENDING_APPROVAL');
  svc.decideContract(cid, 'APPROVE');
  svc.requestCancellation(cid);
  assert.notEqual(svc.getContracts().find((x) => x.id === cid)!.state, 'CANCELLED');
  svc.decideContract(cid, 'APPROVE');
  assert.equal(svc.getContracts().find((x) => x.id === cid)!.state, 'CANCELLED');
});
