import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { ModuleRegistryService } from '../src/services/domains/config/ModuleRegistryService.ts';
import { MODULE_IDS } from '../src/config/moduleRegistry.ts';
import { RestaurantMenuService } from '../src/services/domains/restaurant/RestaurantMenuService.ts';
import { RestaurantRecipeService } from '../src/services/domains/restaurant/RestaurantRecipeService.ts';
import { MenuEngineeringService } from '../src/services/domains/restaurant/MenuEngineeringService.ts';

const q = <T = any>(sql: string, params: any[] = []) => DatabaseManager.getInstance().query<T>(sql, params);
const run = (sql: string, params: any[] = []) => DatabaseManager.getInstance().run(sql, params);

function seedProduct(id: string, costMinor = 5000) {
  run(`INSERT OR REPLACE INTO products (id, product_type, custom_unit, sku, barcode, name, category_id, brand_id, grade, size, base_unit, sell_unit, pieces_per_box, meters_per_box, cost_price, selling_price_m2, min_selling_price_m2, is_active)
      VALUES (?, 'GENERAL', 'حصة', ?, ?, ?, 'cat_floor', 'br_cleo', '', '', 'PIECE', 'PIECE', 1, 1, ?, 25000, 0, 1)`,
    [id, `SKU-${id}`, `BAR-${id}`, `صنف ${id}`, costMinor]);
}

test('menu engineering: matrix by unit contribution, packaging, segments, complements, simulation/sensitivity, hide impact, approved proposals with expected impact, A/B price test', async () => {
  const manager = DatabaseManager.getInstance();
  await manager.initialize();
  await PermissionService.seed();
  const user = AuthService.login('admin', 'admin123');
  user.mustChangePassword = false; user.securityKeySetupRequired = false;
  AuthService.setCurrentUser(user);
  ModuleRegistryService.setEnabledModules([...MODULE_IDS], user, 'menu engineering test');

  seedProduct('prod_me_star'); seedProduct('prod_me_plow'); seedProduct('prod_me_ing');
  const menu = new RestaurantMenuService();
  const recipes = new RestaurantRecipeService();
  const star = menu.saveMenuItem({ productId: 'prod_me_star', unitPrice: 100 });
  const plow = menu.saveMenuItem({ productId: 'prod_me_plow', unitPrice: 60 });
  recipes.saveRecipe({ menuItemId: star.id, yieldQuantity: 1, items: [{ productId: 'prod_me_ing', quantity: 1, unit: 'PIECE' }] }); // cost 50 → contribution 50
  recipes.saveRecipe({ menuItemId: plow.id, yieldQuantity: 1, items: [{ productId: 'prod_me_ing', quantity: 1.1, unit: 'PIECE' }] }); // cost 55 → contribution 5
  const branchId = q<any>(`SELECT branch_id AS b FROM restaurant_menu_items WHERE id = ?`, [star.id])[0].b;
  run(`INSERT OR REPLACE INTO customers (id, code, name, phone) VALUES ('cus_me', 'ME-1', 'عميل منيو', '010')`);

  const mk = (id: string, itemId: string, productId: string, qty: number, priceMinor: number, daysAgo: number, channel = 'POS', packagingMinor = 0) => {
    const d = new Date(); d.setDate(d.getDate() - daysAgo);
    const at = d.toISOString();
    run(`INSERT OR REPLACE INTO restaurant_orders (id, order_number, branch_id, customer_id, warehouse_id, status, service_mode, channel, packaging_fee_minor, created_at)
         VALUES (?, ?, ?, 'cus_me', 'wh_main', 'BILLED', 'DINE_IN', ?, ?, ?)`, [id, `ME-${id}`, branchId, channel, packagingMinor, at]);
    run(`INSERT OR REPLACE INTO restaurant_order_items (id, order_id, product_id, menu_item_id, quantity, unit_price_minor, kitchen_status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 'SERVED', ?, ?)`, [`oi_${id}`, id, productId, itemId, qty, priceMinor, at, at]);
  };
  // Star: high qty + high contribution; Plowhorse: high qty + low contribution (with packaging fee).
  for (let i = 0; i < 10; i++) mk(`me_star_${i}`, star.id, 'prod_me_star', 2, 10000, i % 3);
  for (let i = 0; i < 15; i++) mk(`me_plow_${i}`, plow.id, 'prod_me_plow', 2, 6000, i % 3, i % 2 ? 'QR' : 'POS', i === 0 ? 2000 : 0);
  // One occasional puzzle-ish order at a different price (sensitivity history).
  mk('me_star_old', star.id, 'prod_me_star', 1, 9000, 20);

  const svc = new MenuEngineeringService();
  const report = svc.analyze('2000-01-01', '2999-12-31');
  const starRow = report.items.find((i) => i.productId === 'prod_me_star')!;
  const plowRow = report.items.find((i) => i.productId === 'prod_me_plow')!;
  assert.ok(starRow && plowRow, 'both items must be analysed');
  assert.ok(Math.abs((starRow.unitContribution ?? 0) - 49.52) < 0.01, `contribution must reflect sold prices, got ${starRow.unitContribution}`);
  assert.ok(starRow.category === 'STAR' || starRow.category === 'PUZZLE');
  assert.equal(plowRow.category, 'PLOWHORSE');
  assert.ok(plowRow.quantity > 0 && plowRow.popularityPct > 0);
  assert.ok(plowRow.packagingCostPerUnit > 0, 'packaging fee must be spread into unit cost');
  assert.ok(report.suggestions.some((s) => s.menuItemId === plowRow.menuItemId && s.expectedContributionDelta != null && s.expectedQtyChangePct != null),
    'every price suggestion must quantify expected sales/margin/contribution impact');

  // Sensitivity + simulation: raising plowhorse price cuts qty but raises contribution at inelastic rates.
  const sens = svc.estimatePriceSensitivity(star.id);
  assert.ok(sens.elasticity <= 0 && sens.source.length > 0);
  const sim = svc.simulateMenuChange(plowRow.menuItemId, { newPrice: 70 });
  assert.ok(sim.expectedMarginPct! > 0);
  assert.ok(sim.expectedDailyContribution !== sim.currentDailyContribution);
  const hide = svc.simulateHideItem(plowRow.menuItemId, 0.3);
  assert.ok(hide.netDailyLoss >= 0 && hide.lostDailyContribution > 0);

  // Segments + complements.
  const segs = svc.getItemSegments(plowRow.menuItemId, '2000-01-01', '2999-12-31');
  assert.ok(segs.byChannel.length >= 2, 'plowhorse sells on both channels');
  assert.ok(Array.isArray(svc.getComplementaryItems(star.id, '2000-01-01', '2999-12-31')));
  const sizeProfit = svc.getSizeAndModifierProfitability(star.id);
  assert.ok(Array.isArray(sizeProfit.sizes) && Array.isArray(sizeProfit.modifiers));

  // Proposal workflow: created with expected impact -> approve -> apply changes the price.
  const created = svc.createProposal({ menuItemId: plowRow.menuItemId, kind: 'PRICE', title: 'رفع سعر اختبار', newPrice: 66 });
  assert.equal(created.proposal.status, 'PENDING');
  assert.ok(created.simulation, 'proposal must carry a simulation');
  assert.ok(created.proposal.expectedContributionDelta != null, 'proposal must document expected contribution impact');
  assert.throws(() => svc.applyProposal(created.proposal.id), /معتمد/, 'unapproved proposal must not apply');
  svc.decideProposal(created.proposal.id, 'APPROVED');
  svc.applyProposal(created.proposal.id);
  assert.equal(svc.getProposals('APPLIED').some((p) => p.id === created.proposal.id), true);
  const priceNow = q<any>(`SELECT unit_price_minor AS p FROM restaurant_menu_items WHERE id = ?`, [plow.id])[0].p;
  assert.equal(Number(priceNow), 6600);

  // A/B price test across branch groups completes with a verdict.
  const otherBranch = q<any>(`SELECT id FROM branches WHERE id != ? LIMIT 1`, [branchId])[0]?.id ?? 'br_other';
  const pt = svc.createPriceTest({ menuItemId: star.id, variantName: 'B +10%', priceA: 100, priceB: 110, testBranchIds: [otherBranch], controlBranchIds: [branchId] });
  assert.equal(pt.status, 'DRAFT');
  const done = svc.completePriceTest(pt.id);
  assert.equal(done.status, 'COMPLETED');
  assert.ok(done.result && 'verdict' in done.result);
});
