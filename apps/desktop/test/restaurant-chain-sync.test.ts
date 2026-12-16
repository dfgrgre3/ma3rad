import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { v4 as uuidv4 } from 'uuid';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { ModuleRegistryService } from '../src/services/domains/config/ModuleRegistryService.ts';
import { RestaurantMenuService } from '../src/services/domains/restaurant/RestaurantMenuService.ts';
import { RestaurantRecipeService } from '../src/services/domains/restaurant/RestaurantRecipeService.ts';
import { RestaurantChainHqService } from '../src/services/domains/restaurant/RestaurantChainHqService.ts';
import { RestaurantChainSyncService } from '../src/sync/RestaurantChainSyncService.ts';
import { MasterDataSyncService } from '../src/sync/MasterDataSyncService.ts';
import { SyncPolicyService } from '../src/sync/SyncPolicyService.ts';
import { OutboxRepository } from '../src/sync/OutboxRepository.ts';
import { PullChangesService, EventDispatcher } from '../src/sync/PullChangesService.ts';
import { DEFAULT_BRANCH_ID } from '../src/database/migrations/settings.ts';
import type { SyncEvent } from '../src/types/sync/index.ts';

function q<T = any>(sql: string, params: any[] = []): T[] {
  return DatabaseManager.getInstance().query<T>(sql, params);
}

async function boot() {
  const manager = DatabaseManager.getInstance();
  await manager.initialize();
  await PermissionService.seed();
  const user = AuthService.login('admin', 'admin123');
  user.mustChangePassword = false;
  user.securityKeySetupRequired = false;
  AuthService.setCurrentUser(user);
  if (!ModuleRegistryService.isModuleEnabled('restaurant')) {
    ModuleRegistryService.activate('restaurant', user);
  }
  return manager;
}

function seedProduct(id: string): void {
  q(
    `INSERT OR REPLACE INTO products (
       id, product_type, custom_unit, sku, barcode, name, category_id, brand_id, grade, size,
       base_unit, sell_unit, pieces_per_box, meters_per_box, cost_price, selling_price_m2,
       min_selling_price_m2, is_active
     ) VALUES (?, 'GENERAL', 'حصة', ?, ?, ?, 'cat_floor', 'br_cleo', '', '',
       'PIECE', 'PIECE', 1, 1, ?, ?, 0, 1)`,
    [id, `SKU-${id}`, `BAR-${id}`, `صنف سلسلة ${id}`, 5000, 25000],
  );
}

function configureIdentity(tenantId: string, branchId: string, deviceId: string, canManagePolicies: boolean) {
  const identity = { tenantId, branchId, deviceId, canManagePolicies };
  MasterDataSyncService.configure(identity);
  RestaurantChainSyncService.configure(identity);
  return identity;
}

function resetIdentities() {
  MasterDataSyncService.configure(null);
  RestaurantChainSyncService.configure(null);
}

interface SeededChain {
  tenantId: string;
  categoryId: string;
  stationId: string;
  groupId: string;
  modifierId: string;
  itemId: string;
  recipeId: string;
  priceListId: string;
  productId: string;
  ingredientProductId: string;
  extraBranchId: string;
}

/** Insert a row using only columns that exist in the live schema (schemas evolved across migrations). */
function insertRow(table: string, row: Record<string, unknown>): void {
  const present = new Set(q<{ name: string }>(`PRAGMA table_info("${table}")`).map((c) => c.name));
  const columns = Object.keys(row).filter((c) => present.has(c));
  q(
    `INSERT INTO "${table}" (${columns.map((c) => `"${c}"`).join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`,
    columns.map((c) => row[c]),
  );
}

/** Seed one full chain dataset directly in SQL (the state a head office would publish). */
function seedChainDataset(tag: string): SeededChain {
  const tenantId = `chain-tenant-${tag}`;
  const productId = `prod_chain_${tag}`;
  const ingredientProductId = `prod_chain_ing_${tag}`;
  seedProduct(productId);
  seedProduct(ingredientProductId);
  const categoryId = `rmc_chain_${tag}`;
  const stationId = `rks_chain_${tag}`;
  const groupId = `rmg_chain_${tag}`;
  const modifierId = `rmod_chain_${tag}`;
  const itemId = `rmi_chain_${tag}`;
  const recipeId = `rrc_chain_${tag}`;
  const recipeItemId = `rri_chain_${tag}`;
  const priceListId = `rpl_chain_${tag}`;
  const extraBranchId = `br_chain_extra_${tag}`;

  insertRow('restaurant_menu_categories', { id: categoryId, branch_id: null, name: `رئيسية ${tag}`, name_en: 'Mains', sort_order: 1, is_active: 1 });
  insertRow('restaurant_kitchen_stations', { id: stationId, branch_id: DEFAULT_BRANCH_ID, name: `مطبخ ${tag}`, printer_target: 'kitchen-1', sort_order: 1, is_active: 1 });
  insertRow('restaurant_modifier_groups', { id: groupId, branch_id: DEFAULT_BRANCH_ID, name: `إضافات ${tag}`, is_required: 0, required: 0, selection_type: 'SINGLE', min_select: 0, max_select: 1, sort_order: 1, is_active: 1, created_by: 'usr_admin' });
  insertRow('restaurant_modifiers', { id: modifierId, group_id: groupId, name: `جبنة إضافية ${tag}`, price_minor: 150, price_delta: 1.5, sort_order: 1, is_active: 1 });
  insertRow('restaurant_menu_items', { id: itemId, branch_id: DEFAULT_BRANCH_ID, product_id: productId, menu_category_id: categoryId, unit_price_minor: 4200, is_available: 1, is_hidden: 0, station_id: stationId, publication_status: 'PUBLISHED' });
  q(`INSERT INTO restaurant_item_modifier_map (menu_item_id, group_id) VALUES (?, ?)`, [itemId, groupId]);
  q(`INSERT INTO restaurant_menu_item_branches (menu_item_id, branch_id) VALUES (?, ?)`, [itemId, extraBranchId]);
  q(`INSERT INTO restaurant_menu_category_branches (category_id, branch_id) VALUES (?, ?)`, [categoryId, extraBranchId]);
  q(`INSERT INTO restaurant_menu_item_service_modes (menu_item_id, service_mode) VALUES (?, 'DINE_IN')`, [itemId]);
  insertRow('restaurant_recipes', { id: recipeId, branch_id: DEFAULT_BRANCH_ID, menu_item_id: itemId, yield_quantity: 1, yield_unit: 'PIECE', is_active: 1, created_by: 'usr_admin' });
  insertRow('restaurant_recipe_items', { id: recipeItemId, recipe_id: recipeId, product_id: ingredientProductId, quantity: 0.5, unit: 'KG' });
  insertRow('restaurant_price_lists', { id: priceListId, branch_id: DEFAULT_BRANCH_ID, name: `قائمة ${tag}`, channel: 'ALL', is_active: 1, created_by: 'usr_admin' });
  insertRow('restaurant_price_list_items', { list_id: priceListId, product_id: productId, price: 42.5 });

  return { tenantId, categoryId, stationId, groupId, modifierId, itemId, recipeId, priceListId, productId, ingredientProductId, extraBranchId };
}

function deleteSeededRows(seed: SeededChain) {
  for (const sql of [
    `DELETE FROM restaurant_price_list_items WHERE list_id = '${seed.priceListId}'`,
    `DELETE FROM restaurant_price_lists WHERE id = '${seed.priceListId}'`,
    `DELETE FROM restaurant_recipe_items WHERE recipe_id = '${seed.recipeId}'`,
    `DELETE FROM restaurant_recipes WHERE id = '${seed.recipeId}'`,
    `DELETE FROM restaurant_item_modifier_map WHERE menu_item_id = '${seed.itemId}'`,
    `DELETE FROM restaurant_modifiers WHERE id = '${seed.modifierId}'`,
    `DELETE FROM restaurant_modifier_groups WHERE id = '${seed.groupId}'`,
    `DELETE FROM restaurant_menu_item_branches WHERE menu_item_id = '${seed.itemId}'`,
    `DELETE FROM restaurant_menu_category_branches WHERE category_id = '${seed.categoryId}'`,
    `DELETE FROM restaurant_menu_item_service_modes WHERE menu_item_id = '${seed.itemId}'`,
    `DELETE FROM restaurant_menu_items WHERE id = '${seed.itemId}'`,
    `DELETE FROM restaurant_kitchen_stations WHERE id = '${seed.stationId}'`,
    `DELETE FROM restaurant_menu_categories WHERE id = '${seed.categoryId}'`,
  ]) {
    q(sql);
  }
  q(`DELETE FROM products WHERE id IN (?, ?)`, [seed.productId, seed.ingredientProductId]);
}

test('chain sync: publishAll from head office re-creates the full menu dataset on a branch', async () => {
  const manager = await boot();
  const tag = uuidv4().slice(0, 8);
  const seed = seedChainDataset(tag);
  const chainSync = new RestaurantChainSyncService(manager);
  const outbox = new OutboxRepository(manager);

  try {
    configureIdentity(seed.tenantId, DEFAULT_BRANCH_ID, `hq-device-${tag}`, true);
    const result = chainSync.publishAll();
    assert.ok(result.total >= 10, `expected many published events, got ${result.total}`);
    assert.ok((result.byEntityType['restaurant_menu_item'] ?? 0) >= 1);
    assert.ok((result.byEntityType['restaurant_recipe_item'] ?? 0) >= 1);
    assert.ok((result.byEntityType['restaurant_price_list_item'] ?? 0) >= 1);
    assert.ok((result.byEntityType['restaurant_item_modifier_map'] ?? 0) >= 1);
    assert.ok(result.products >= 2, 'all referenced products should be captured');
    assert.equal(new SyncPolicyService(manager).get('product').managedByHeadOffice, true);

    const events = outbox
      .listPending(1000, { configured: true, authority: true })
      .filter((e) => e.tenantId === seed.tenantId);
    assert.ok(events.length >= 10);
    const lastProductIndex = events.reduce(
      (last, event, index) => event.entityType === 'product' ? index : last,
      -1,
    );
    const firstRestaurantIndex = events.findIndex((event) => event.entityType.startsWith('restaurant_'));
    assert.ok(lastProductIndex >= 0, 'product events should be included in the published batch');
    assert.ok(lastProductIndex < firstRestaurantIndex, 'products must precede restaurant dependencies');

    // Simulate the receiving branch: its restaurant tables hold none of this dataset,
    // its referenced products are absent, and its version ledger is empty for this tenant.
    deleteSeededRows(seed);
    q(`DELETE FROM sync_entity_versions WHERE tenant_id = ?`, [seed.tenantId]);
    assert.equal(q(`SELECT id FROM restaurant_menu_items WHERE id = ?`, [seed.itemId]).length, 0);
    assert.equal(q(`SELECT id FROM products WHERE id IN (?, ?)`, [seed.productId, seed.ingredientProductId]).length, 0);

    configureIdentity(seed.tenantId, seed.extraBranchId, `branch-device-${tag}`, false);
    const dispatcher = new EventDispatcher();
    const masterDataSync = new MasterDataSyncService(manager);
    masterDataSync.registerHandlers(dispatcher);
    chainSync.registerHandlers(dispatcher);
    const pull = new PullChangesService(undefined, undefined, dispatcher);
    const applied = await pull.applyIncoming(events);
    const failedEvents = q(
      `SELECT entity_type AS entityType, entity_id AS entityId, error
       FROM sync_inbox WHERE tenant_id = ? AND status IN ('FAILED', 'REJECTED')`,
      [seed.tenantId],
    );
    const inboxStatuses = q(
      `SELECT entity_type AS entityType, entity_id AS entityId, status
       FROM sync_inbox WHERE tenant_id = ? ORDER BY received_at`,
      [seed.tenantId],
    );
    assert.equal(applied.failed, 0, `apply failures: ${JSON.stringify({ applied, failedEvents, inboxStatuses })}`);
    assert.ok(applied.applied >= 10);

    // Dataset restored with values intact.
    const category = q<{ name: string; branchId: string | null }>(
      `SELECT name, branch_id AS branchId FROM restaurant_menu_categories WHERE id = ?`, [seed.categoryId],
    )[0];
    assert.equal(category?.name, `رئيسية ${tag}`);
    assert.equal(category?.branchId, null);
    const item = q<{ priceMinor: number; branchId: string }>(
      `SELECT unit_price_minor AS priceMinor, branch_id AS branchId FROM restaurant_menu_items WHERE id = ?`, [seed.itemId],
    )[0];
    assert.equal(item?.priceMinor, 4200);
    assert.equal(q(`SELECT id FROM products WHERE id IN (?, ?)`, [seed.productId, seed.ingredientProductId]).length, 2);
    assert.equal(q(`SELECT 1 FROM restaurant_item_modifier_map WHERE menu_item_id = ? AND group_id = ?`, [seed.itemId, seed.groupId]).length, 1);
    assert.equal(q(`SELECT 1 FROM restaurant_menu_item_branches WHERE menu_item_id = ? AND branch_id = ?`, [seed.itemId, seed.extraBranchId]).length, 1);
    assert.equal(q(`SELECT 1 FROM restaurant_menu_category_branches WHERE category_id = ? AND branch_id = ?`, [seed.categoryId, seed.extraBranchId]).length, 1);
    assert.equal(q(`SELECT 1 FROM restaurant_menu_item_service_modes WHERE menu_item_id = ? AND service_mode = 'DINE_IN'`, [seed.itemId]).length, 1);
    const recipeItem = q<{ quantity: number }>(
      `SELECT quantity FROM restaurant_recipe_items WHERE recipe_id = ? AND product_id = ?`, [seed.recipeId, seed.ingredientProductId],
    )[0];
    assert.equal(recipeItem?.quantity, 0.5);
    const priceItem = q<{ price: number }>(
      `SELECT price FROM restaurant_price_list_items WHERE list_id = ? AND product_id = ?`, [seed.priceListId, seed.productId],
    )[0];
    assert.equal(priceItem?.price, 42.5);
    // created_by of the publishing user was remapped to a local user when the column exists.
    const priceListColumns = q<{ name: string }>(`PRAGMA table_info(restaurant_price_lists)`).map((c) => c.name);
    if (priceListColumns.includes('created_by')) {
      const priceList = q<{ createdBy: string }>(
        `SELECT created_by AS createdBy FROM restaurant_price_lists WHERE id = ?`, [seed.priceListId],
      )[0];
      assert.ok(priceList?.createdBy === 'usr_admin', 'price list created_by should be populated from a local user');
    }
  } finally {
    resetIdentities();
    q(`DELETE FROM sync_entity_versions WHERE tenant_id = ?`, [seed.tenantId]);
    q(`DELETE FROM sync_outbox WHERE tenant_id = ?`, [seed.tenantId]);
    q(`DELETE FROM sync_inbox WHERE tenant_id = ?`, [seed.tenantId]);
    deleteSeededRows(seed);
  }
});

test('chain sync: stale version events do not overwrite newer branch data', async () => {
  const manager = await boot();
  const tag = uuidv4().slice(0, 8);
  const seed = seedChainDataset(tag);
  const chainSync = new RestaurantChainSyncService(manager);

  try {
    configureIdentity(seed.tenantId, DEFAULT_BRANCH_ID, `hq-device-${tag}`, true);
    q(`DELETE FROM sync_entity_versions WHERE tenant_id = ? AND entity_type = 'restaurant_menu_category' AND entity_id = ?`, [seed.tenantId, seed.categoryId]);
    const eventId = chainSync.captureById(manager, 'restaurant_menu_category', seed.categoryId, 'UPSERT');
    assert.ok(eventId);
    const outbox = new OutboxRepository(manager);
    const captured = outbox.getById(eventId!)!;
    assert.equal(captured.entityVersion, 1);

    // Branch applies v1, then locally renames; a replayed v1 with old name must be ignored.
    const dispatcher = new EventDispatcher();
    chainSync.registerHandlers(dispatcher);
    await dispatcher.dispatch(captured);
    q(`UPDATE restaurant_menu_categories SET name = ? WHERE id = ?`, [`اسم الفرع ${tag}`, seed.categoryId]);

    const stale: SyncEvent = {
      ...captured,
      eventId: `stale-${uuidv4()}`,
      payload: { row: { id: seed.categoryId, branch_id: null, name: `رئيسية ${tag}`, sort_order: 1, is_active: 1 } },
    };
    await dispatcher.dispatch(stale);
    const row = q<{ name: string }>(`SELECT name FROM restaurant_menu_categories WHERE id = ?`, [seed.categoryId])[0];
    assert.equal(row?.name, `اسم الفرع ${tag}`);
  } finally {
    resetIdentities();
    q(`DELETE FROM sync_entity_versions WHERE tenant_id = ?`, [seed.tenantId]);
    q(`DELETE FROM sync_outbox WHERE tenant_id = ?`, [seed.tenantId]);
    deleteSeededRows(seed);
  }
});

test('chain sync: menu service writes are captured when head-office sync is configured', async () => {
  const manager = await boot();
  const tag = uuidv4().slice(0, 8);
  const tenantId = `chain-hooks-${tag}`;
  const menuService = new RestaurantMenuService();
  const outbox = new OutboxRepository(manager);

  try {
    configureIdentity(tenantId, DEFAULT_BRANCH_ID, `hq-hooks-${tag}`, true);
    const before = outbox.countPending();
    const category = menuService.saveCategory({ name: `فئة خطاف ${tag}` });
    const station = menuService.saveStation({ name: `محطة خطاف ${tag}` });
    assert.ok(category.id && station.id);
    const pending = outbox
      .listPending(100, { configured: true, authority: true })
      .filter((e) => e.tenantId === tenantId);
    assert.ok(pending.some((e) => e.entityType === 'restaurant_menu_category' && e.entityId === category.id), 'category capture missing');
    assert.ok(pending.some((e) => e.entityType === 'restaurant_kitchen_station' && e.entityId === station.id), 'station capture missing');
    assert.ok(outbox.countPending() >= before + 2);

    // Without configuration, local writes still succeed and queue nothing.
    resetIdentities();
    const quiet = menuService.saveCategory({ name: `فئة صامتة ${tag}` });
    assert.ok(quiet.id);
    const afterQuiet = outbox
      .listPending(100, { configured: true, authority: true })
      .filter((e) => e.entityId === quiet.id);
    assert.equal(afterQuiet.length, 0);
  } finally {
    resetIdentities();
    q(`DELETE FROM sync_entity_versions WHERE tenant_id = ?`, [tenantId]);
    q(`DELETE FROM sync_outbox WHERE tenant_id = ?`, [tenantId]);
    q(`DELETE FROM restaurant_menu_categories WHERE name LIKE ?`, [`%${tag}`]);
    q(`DELETE FROM restaurant_kitchen_stations WHERE name LIKE ?`, [`%${tag}`]);
  }
});

test('chain sync: policy gate blocks capture and publishAll', async () => {
  const manager = await boot();
  const tag = uuidv4().slice(0, 8);
  const tenantId = `chain-gate-${tag}`;
  const chainSync = new RestaurantChainSyncService(manager);
  const policies = new SyncPolicyService(manager);
  const seed = seedChainDataset(tag);

  try {
    configureIdentity(tenantId, DEFAULT_BRANCH_ID, `hq-gate-${tag}`, true);
    policies.update({ entityType: 'restaurant_menu_item', enabled: false, outboundEnabled: true, inboundEnabled: true, dataScope: 'TENANT' });
    assert.equal(chainSync.captureById(manager, 'restaurant_menu_item', seed.itemId), null);
    const result = chainSync.publishAll();
    assert.equal(result.byEntityType['restaurant_menu_item'], 0);
    assert.ok((result.byEntityType['restaurant_menu_category'] ?? 0) >= 1, 'other entities still publish');
  } finally {
    policies.update({ entityType: 'restaurant_menu_item', enabled: true, outboundEnabled: true, inboundEnabled: true, dataScope: 'TENANT' });
    resetIdentities();
    q(`DELETE FROM sync_entity_versions WHERE tenant_id = ?`, [tenantId]);
    q(`DELETE FROM sync_outbox WHERE tenant_id = ?`, [tenantId]);
    deleteSeededRows(seed);
  }
});

test('chain HQ service: status reflects configuration and publishMenu records an audit entry', async () => {
  const manager = await boot();
  const tag = uuidv4().slice(0, 8);
  const tenantId = `chain-hq-${tag}`;
  const seed = seedChainDataset(tag);
  const hq = new RestaurantChainHqService();

  try {
    configureIdentity(tenantId, DEFAULT_BRANCH_ID, `hq-svc-${tag}`, true);
    const status = hq.getStatus();
    assert.equal(status.configured, true);
    assert.equal(status.isHeadOffice, true);
    assert.equal(status.entities.length, 24);
    const itemStatus = status.entities.find((e) => e.entityType === 'restaurant_menu_item');
    assert.ok(itemStatus && itemStatus.localCount >= 1);
    assert.equal(itemStatus?.enabled, true);

    const published = hq.publishMenu();
    assert.ok(published.total >= 10);
    const after = hq.getStatus();
    assert.ok(after.recentPublishes.length >= 1, 'publish should appear in recent publishes');
    assert.ok(after.recentPublishes[0].total >= 1);

    const toggled = hq.setEntityPolicy('restaurant_menu_item', { enabled: false });
    assert.equal(toggled.enabled, false);
  } finally {
    try {
      hq.setEntityPolicy('restaurant_menu_item', { enabled: true });
    } catch { /* identity may already be reset */ }
    resetIdentities();
    q(`DELETE FROM sync_entity_versions WHERE tenant_id = ?`, [tenantId]);
    q(`DELETE FROM sync_outbox WHERE tenant_id = ?`, [tenantId]);
    deleteSeededRows(seed);
  }
});

test('chain HQ control: policy versions/rollback, local permissions & approvals, publish waves with verification, queue monitoring, compliance', async () => {
  const manager = await boot();
  const tag = uuidv4().slice(0, 8);
  const tenantId = `chain-ctl-${tag}`;
  const hq = new RestaurantChainHqService();
  try {
    configureIdentity(tenantId, DEFAULT_BRANCH_ID, `hq-ctl-${tag}`, true);

    // Policy versioning: every change snapshots the outgoing policy; rollback restores it.
    const before = hq.setEntityPolicy('restaurant_menu_item', { enabled: true });
    assert.equal(before.enabled, true);
    hq.setEntityPolicy('restaurant_menu_item', { enabled: false });
    const versions = hq.getPolicyVersions('restaurant_menu_item');
    assert.ok(versions.length >= 1);
    const rolled = hq.rollbackPolicy('restaurant_menu_item', versions[0].id);
    assert.equal(rolled.enabled, versions[0].snapshot.enabled);
    hq.setEntityPolicy('restaurant_menu_item', { enabled: true });

    // Local-edit permissions + change-request approval flow.
    const otherBranch = q<any>(`SELECT id FROM branches WHERE id != ? LIMIT 1`, [DEFAULT_BRANCH_ID])[0]?.id ?? 'br_other';
    hq.setLocalPermission({ branchId: otherBranch, entityType: 'restaurant_menu_branch_price', canEditLocally: false, requiresApproval: true });
    const perm = hq.canBranchEditLocally(otherBranch, 'restaurant_menu_branch_price');
    assert.equal(perm.allowed, false); assert.equal(perm.requiresApproval, true);
    const reqId = hq.submitChangeRequest({ branchId: otherBranch, entityType: 'restaurant_menu_branch_price', title: 'طلب سعر محلي', detail: 'سعر موسمي' });
    assert.equal(hq.getChangeRequests('PENDING').some((r) => r.id === reqId), true);
    hq.decideChangeRequest(reqId, 'APPROVED', 'موافق');
    assert.equal(hq.getChangeRequests().find((r) => r.id === reqId)?.status, 'APPROVED');
    assert.throws(() => hq.decideChangeRequest(reqId, 'REJECTED'), /البت/);

    // Staged wave: create -> publish -> verify receipt (manual + missing detection).
    const wave = hq.createPublishWave({ name: 'موجة تجريبية', branchIds: [otherBranch] });
    assert.equal(wave.status, 'DRAFT');
    const published = hq.publishWave(wave.id);
    assert.equal(published.status, 'PUBLISHED');
    assert.ok(published.publishedAt);
    let ver = hq.getWaveVerification(wave.id);
    assert.equal(ver.branches.length, 1);
    assert.equal(ver.complete, false, 'branch without sync/receipt must be reported missing');
    assert.deepEqual(ver.missingBranchIds, [otherBranch]);
    hq.markWaveBranchReceived(wave.id, otherBranch);
    ver = hq.getWaveVerification(wave.id);
    assert.equal(ver.complete, true);
    assert.equal(ver.branches[0].source, 'MANUAL');

    // Queue monitoring + manual retry of failed events.
    q(`INSERT INTO sync_outbox (event_id, tenant_id, branch_id, entity_type, entity_id, operation_type, payload, delivery_status, attempts, last_error)
       VALUES ('ev_ctl_failed', ?, ?, 'restaurant_menu_item', 'x1', 'UPSERT', '{}', 'FAILED', 3, 'network down')`, [tenantId, DEFAULT_BRANCH_ID]);
    const queue = hq.getSyncQueueStatus();
    assert.ok(queue.byStatus.some((s) => s.status === 'FAILED'));
    assert.ok(queue.failed.some((f) => f.eventId === 'ev_ctl_failed'));
    const retried = hq.retryFailedSync();
    assert.ok(retried >= 1);
    assert.equal(q<any>(`SELECT delivery_status AS s FROM sync_outbox WHERE event_id='ev_ctl_failed'`)[0].s, 'PENDING');

    // Branch connections + compliance + differences are computable.
    const conns = hq.getBranchConnections();
    assert.ok(Array.isArray(conns));
    const comp = hq.getComplianceReport();
    assert.ok(comp.entitiesTotal >= 19 && comp.entitiesManagedByHq >= 1);
    assert.ok(comp.branches.length >= 1);
    assert.ok(hq.getBranchDifferences().length >= 1);
    assert.ok(hq.getUnifiedReportLinks().some((l) => l.path === '/restaurant/branch-comparison'));
    assert.ok(Array.isArray(hq.listConflicts()));
  } finally {
    resetIdentities();
    q(`DELETE FROM sync_entity_versions WHERE tenant_id = ?`, [tenantId]);
    q(`DELETE FROM sync_outbox WHERE tenant_id = ?`, [tenantId]);
  }
});

test('chain sync: recipe service writes capture recipe and items', async () => {
  const manager = await boot();
  const tag = uuidv4().slice(0, 8);
  const tenantId = `chain-recipe-${tag}`;
  const productId = `prod_recipe_${tag}`;
  const ingredientId = `prod_recipe_ing_${tag}`;
  seedProduct(productId);
  seedProduct(ingredientId);
  const menuService = new RestaurantMenuService();
  const recipeService = new RestaurantRecipeService();
  const outbox = new OutboxRepository(manager);
  let itemId: string | null = null;

  try {
    configureIdentity(tenantId, DEFAULT_BRANCH_ID, `hq-recipe-${tag}`, true);
    const item = menuService.saveMenuItem({ productId, unitPrice: 30 });
    itemId = item.id;
    const recipe = recipeService.saveRecipe({
      menuItemId: item.id,
      items: [{ productId: ingredientId, quantity: 2, unit: 'PIECE' }],
    });
    assert.ok(recipe.id);
    const pending = outbox
      .listPending(200, { configured: true, authority: true })
      .filter((e) => e.tenantId === tenantId);
    assert.ok(pending.some((e) => e.entityType === 'restaurant_recipe' && e.entityId === recipe.id), 'recipe capture missing');
    assert.ok(pending.some((e) => e.entityType === 'restaurant_recipe_item'), 'recipe item capture missing');
    assert.ok(pending.some((e) => e.entityType === 'restaurant_menu_item' && e.entityId === item.id), 'menu item capture missing');
  } finally {
    resetIdentities();
    q(`DELETE FROM sync_entity_versions WHERE tenant_id = ?`, [tenantId]);
    q(`DELETE FROM sync_outbox WHERE tenant_id = ?`, [tenantId]);
    q(`DELETE FROM restaurant_recipe_items WHERE recipe_id IN (SELECT id FROM restaurant_recipes WHERE menu_item_id = ?)`, [itemId]);
    q(`DELETE FROM restaurant_recipes WHERE menu_item_id = ?`, [itemId]);
    q(`DELETE FROM restaurant_menu_items WHERE id = ?`, [itemId]);
  }
});
