import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { ProductService } from '../src/services/domains/products/ProductService.ts';
import { ManufacturingService } from '../src/services/domains/manufacturing/ManufacturingService.ts';
import { ModuleRegistryService } from '../src/services/domains/config/ModuleRegistryService.ts';
import type { User } from '../src/types/auth/identity.ts';

/**
 * تكامل التشغيل الخارجي (subcontracting) مع المخزون والتكاليف والقيود.
 *
 * Migration 414 يُهيّئ حساب «خدمات التشغيل الخارجي (مقاولو الباطن)» 5217،
 * وتُرحَّل تكلفة عقود التشغيل الخارجي المستلمة عند إغلاق أمر الإنتاج:
 *
 *   مدين 1104 مخزون الإنتاج التام  /  دائن 5217 خدمات التشغيل الخارجي
 *
 * يغطي الملف: وجود الحساب، صرف المواد عبر عقد تشغيل خارجي
 * (إنشاء ← اعتماد ← ترحيل) بأثره المخزني والقيادي، احتساب التكلفة على أمر
 * الإنتاج، وترحيل القيد عند إغلاق الأمر.
 *
 * ملاحظة تنظيف: دفتر حركات المخزون (inventory_transactions) والقيود
 * (journal_entries) وسجل التدقيق (audit_logs) append-only بحكم triggers في
 * قاعدة البيانات، فلا يحذفها التنظيف؛ يُطبَّق التنظيف على بقية ما ينشئه
 * الاختبار (عقود، أذون صرف، أوامر إنتاج، مخزون، مكوّنات BOM، مورّدون،
 * مستخدمون).
 */

const ADMIN: User = {
  id: 'usr_subint_admin',
  username: 'subint-admin',
  fullName: 'Subcontract Integration Admin',
  role: 'ADMIN',
  isActive: true,
  createdAt: '',
  updatedAt: '',
};

/** مستخدم ثانٍ معتمد لصرف المواد (فصل الواجبات: المنشئ لا يعتمد إذنه). */
const APPROVER: User = {
  id: 'usr_subint_approver',
  username: 'subint-approver',
  fullName: 'Subcontract Integration Approver',
  role: 'PRODUCTION_MANAGER',
  isActive: true,
  createdAt: '',
  updatedAt: '',
};

/** مستخدم ثالث بلا صلاحية اعتماد صرف المواد. */
const OUTSIDER: User = {
  id: 'usr_subint_outsider',
  username: 'subint-outsider',
  fullName: 'Subcontract Integration Outsider',
  role: 'PRODUCTION_SUPERVISOR',
  isActive: true,
  createdAt: '',
  updatedAt: '',
};

const MAIN_BRANCH_ID = 'br_main';
const MAIN_WAREHOUSE_ID = 'wh_main';
const ACCOUNT_CODE = '5217';

function insertUser(db: DatabaseManager, user: User): void {
  db.run(
    `INSERT OR REPLACE INTO users (id, username, password_hash, full_name, role, is_active)
     VALUES (?, ?, 'test', ?, ?, 1)`,
    [user.id, user.username, user.fullName, user.role],
  );
  db.run('INSERT OR IGNORE INTO users_branches (user_id, branch_id) VALUES (?, ?)', [user.id, MAIN_BRANCH_ID]);
}

function asUser(user: User): void {
  AuthService.setCurrentUser(user);
  PermissionService.invalidate(user);
}

async function boot(): Promise<DatabaseManager> {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  PermissionService.seed();
  insertUser(db, ADMIN);
  insertUser(db, APPROVER);
  insertUser(db, OUTSIDER);
  asUser(ADMIN);
  if (!ModuleRegistryService.isModuleEnabled('manufacturing')) {
    ModuleRegistryService.activate('manufacturing', ADMIN);
    asUser(ADMIN);
  }
  // صرف المواد يمر عبر MaterialIssueService الذي يحرسه تفعيل وحدة المخزون.
  if (!ModuleRegistryService.isModuleEnabled('inventory')) {
    ModuleRegistryService.activate('inventory', ADMIN);
    asUser(ADMIN);
  }
  return db;
}

// ── بيانات الاختبار والتنظيف ─────────────────────────────────────────────────

interface CreatedRows {
  productIds: string[];
  orderIds: string[];
  bomIds: string[];
  subcontractIds: string[];
  supplierIds: string[];
}

function newRows(): CreatedRows {
  return { productIds: [], orderIds: [], bomIds: [], subcontractIds: [], supplierIds: [] };
}

const ph = (count: number) => Array.from({ length: count }, () => '?').join(',');

/**
 * يحذف ما أنشأه الاختبار من جداول قابلة للحذف. الدفاتر append-only (حركات
 * المخزون، القيود، سجل التدقيق) تُترك كما هي، ولهذا تُنفَّذ الحذوف بأفضل
 * جهد ممكن: أي صف محمي أو مرتبط بدفتر ثابت يُترك دون إفشال الاختبار.
 */
function cleanup(db: DatabaseManager, rows: CreatedRows): void {
  const attempt = (sql: string, params: string[] = []): void => {
    try {
      db.run(sql, params);
    } catch {
      // صف محمي (دفتر ثابت/مرجع لحركة مخزون) أو جدول غير موجود: يُترك كما هو.
    }
  };

  const productPh = rows.productIds.length ? ph(rows.productIds.length) : null;
  const orderPh = rows.orderIds.length ? ph(rows.orderIds.length) : null;
  const subcontractPh = rows.subcontractIds.length ? ph(rows.subcontractIds.length) : null;

  // أذون الصرف المرتبطة بالعقود (تُقرأ قبل حذف العقود).
  const issueIds = subcontractPh
    ? db.query<{ id: string }>(
      'SELECT material_issue_id AS id FROM manufacturing_subcontracts'
        + ' WHERE id IN (' + subcontractPh + ') AND material_issue_id IS NOT NULL',
      rows.subcontractIds,
    ).map((row) => row.id)
    : [];
  const issuePh = issueIds.length ? ph(issueIds.length) : null;

  // مخزون البِن (product_location_stock) وطبقات التكلفة المرتبطة بالمنتجات.
  if (productPh) {
    for (const table of ['warehouse_location_movements', 'product_location_stock', 'inventory_cost_layers']) {
      attempt('DELETE FROM ' + table + ' WHERE product_id IN (' + productPh + ')', rows.productIds);
    }
    attempt('DELETE FROM warehouse_stock WHERE product_id IN (' + productPh + ')', rows.productIds);
  }

  // أولاد أمر الإنتاج قبل الأمر نفسه.
  if (orderPh) {
    attempt('DELETE FROM product_batches WHERE production_order_id IN (' + orderPh + ')', rows.orderIds);
    attempt('DELETE FROM material_issue_lots WHERE production_order_id IN (' + orderPh + ')', rows.orderIds);
    attempt('DELETE FROM production_order_materials WHERE order_id IN (' + orderPh + ')', rows.orderIds);
    attempt('DELETE FROM production_order_operations WHERE order_id IN (' + orderPh + ')', rows.orderIds);
  }

  // أذون الصرف وبنودها.
  if (issuePh) {
    attempt('DELETE FROM material_issue_lots WHERE inventory_transaction_id IN'
      + ' (SELECT id FROM inventory_transactions WHERE reference_id IN (' + issuePh + '))', issueIds);
    attempt('DELETE FROM material_issue_items WHERE issue_id IN (' + issuePh + ')', issueIds);
    attempt('DELETE FROM material_issues WHERE id IN (' + issuePh + ')', issueIds);
  }

  // عقود التشغيل الخارجي وموادها.
  if (subcontractPh) {
    attempt('DELETE FROM manufacturing_subcontract_materials WHERE subcontract_id IN (' + subcontractPh + ')', rows.subcontractIds);
    attempt('DELETE FROM manufacturing_subcontracts WHERE id IN (' + subcontractPh + ')', rows.subcontractIds);
  }

  if (orderPh) {
    attempt('DELETE FROM production_orders WHERE id IN (' + orderPh + ')', rows.orderIds);
  }

  // المكوّنات: BOM ثم المنتجات. المنتج المرتبط بحركة مخزون ثابتة يبقى.
  if (rows.bomIds.length) {
    const bomPh = ph(rows.bomIds.length);
    attempt('DELETE FROM bom_items WHERE bom_id IN (' + bomPh + ')', rows.bomIds);
    attempt('DELETE FROM bills_of_materials WHERE id IN (' + bomPh + ')', rows.bomIds);
  }
  if (productPh) {
    attempt('DELETE FROM products WHERE id IN (' + productPh + ')', rows.productIds);
  }
  if (rows.supplierIds.length) {
    attempt('DELETE FROM suppliers WHERE id IN (' + ph(rows.supplierIds.length) + ')', rows.supplierIds);
  }

  attempt("DELETE FROM users_branches WHERE user_id IN ('usr_subint_approver', 'usr_subint_outsider')");
  attempt("DELETE FROM users WHERE id IN ('usr_subint_approver', 'usr_subint_outsider')");
}

function createProduct(rows: CreatedRows, suffix: string, name: string, costPriceMinor = 0): string {
  const db = DatabaseManager.getInstance();
  const categoryId = db.query<{ id: string }>('SELECT id FROM categories LIMIT 1')[0]?.id;
  const brandId = db.query<{ id: string }>('SELECT id FROM brands LIMIT 1')[0]?.id;
  const product = new ProductService().createProduct({
    sku: 'SUBI-' + suffix,
    barcode: 'SUBI-BC-' + suffix,
    name,
    categoryId,
    brandId,
  } as any);
  rows.productIds.push(product.id);
  if (costPriceMinor) {
    db.run('UPDATE products SET cost_price = ? WHERE id = ?', [costPriceMinor, product.id]);
  }
  return product.id;
}

function createSupplier(rows: CreatedRows, suffix: string): string {
  const db = DatabaseManager.getInstance();
  const supplierId = 'sup_subint_' + suffix;
  db.run(
    "INSERT OR REPLACE INTO suppliers (id, code, name, phone) VALUES (?, ?, ?, '01000000000')",
    [supplierId, 'SUP-SUBI-' + suffix.toUpperCase(), 'مورّد تشغيل خارجي ' + suffix],
  );
  rows.supplierIds.push(supplierId);
  return supplierId;
}

/** منتج تام + مكوّن + BOM مفعّل — أساس كل أوامر الإنتاج في هذا الملف. */
async function createProductWithBom(rows: CreatedRows, suffix: string, componentCostMinor = 0): Promise<{
  finished: string;
  component: string;
  bomId: string;
}> {
  const service = new ManufacturingService();
  const finished = createProduct(rows, suffix + '-FIN', 'منتج تشغيل خارجي ' + suffix);
  const component = createProduct(rows, suffix + '-CMP', 'مكوّن تشغيل خارجي ' + suffix, componentCostMinor);
  const bom = await service.createBom({
    productId: finished,
    name: 'BOM تشغيل خارجي ' + suffix,
    items: [{ componentProductId: component, quantity: 1 }],
  });
  rows.bomIds.push(bom.id);
  service.activateBom(bom.id);
  return { finished, component, bomId: bom.id };
}

function setStock(productId: string, quantity: number, warehouseId = MAIN_WAREHOUSE_ID): void {
  DatabaseManager.getInstance().run(
    `INSERT INTO warehouse_stock (id, warehouse_id, product_id, quantity_m2, reserved_m2)
     VALUES (?, ?, ?, ?, 0)
     ON CONFLICT(warehouse_id, product_id) DO UPDATE SET quantity_m2 = ?`,
    ['ws_subint_' + productId.slice(-8), warehouseId, productId, quantity, quantity],
  );
}

function stockOf(productId: string, warehouseId = MAIN_WAREHOUSE_ID): number {
  const row = DatabaseManager.getInstance().query<{ quantity: number }>(
    'SELECT COALESCE(quantity_m2, 0) AS quantity FROM warehouse_stock WHERE warehouse_id = ? AND product_id = ?',
    [warehouseId, productId],
  )[0];
  return Number(row?.quantity || 0);
}

// ── أ) الحساب المحاسبي ───────────────────────────────────────────────────────

test('414: migration seeds the outsourced-subcontracting expense account 5217', async () => {
  const db = await boot();
  const account = db.query<{ id: string; code: string; name: string; type: string; isActive: number }>(
    'SELECT id, code, name, type, is_active AS isActive FROM chart_of_accounts WHERE code = ?',
    [ACCOUNT_CODE],
  )[0];
  assert.ok(account, 'account 5217 is seeded in chart_of_accounts after initialize()');
  assert.equal(account!.code, ACCOUNT_CODE);
  assert.equal(account!.type, 'EXPENSE');
  assert.match(account!.name, /التشغيل الخارجي/);
  assert.equal(Number(account!.isActive), 1);
});

// ── ب) تدفق صرف المواد عبر عقد تشغيل خارجي ───────────────────────────────────

test('subcontract material issue: draft → approve (separation of duties) → post moves stock and posts ledger', async () => {
  const db = await boot();
  const rows = newRows();
  const service = new ManufacturingService();

  try {
    const { finished, component, bomId } = await createProductWithBom(rows, 'ISSUE', 400); // 4.00 للوحدة
    const supplierId = createSupplier(rows, 'issue');
    setStock(component, 50);

    const order = await service.createProductionOrder({ productId: finished, bomId, quantity: 5 });
    rows.orderIds.push(order.id);

    const contract = await service.createSubcontract({
      productId: finished,
      supplierId,
      quantitySent: 5,
      unitCost: 1000,
      productionOrderId: order.id,
      materials: [{ productId: component, quantitySent: 5, unit: 'PIECE' }],
    });
    rows.subcontractIds.push(contract.id);
    assert.equal(contract.status, 'DRAFT');
    assert.equal(contract.productionOrderId, order.id, 'the contract is linked to the production order');

    const sent = service.sendSubcontract(contract.id);
    assert.equal(sent.status, 'SENT');

    // ── إنشاء فاتورة الصرف ──────────────────────────────────────────────────
    const withIssue = await service.createMaterialIssueForSubcontract(contract.id, { warehouseId: MAIN_WAREHOUSE_ID });
    assert.ok(withIssue.materialIssueId, 'the contract now carries a material issue id');
    assert.ok(withIssue.materialIssueNumber, 'the material issue number is returned through the contract');
    assert.equal(withIssue.materialIssueStatus, 'DRAFT', 'the issue is created as a draft pending approval');

    const issueId = withIssue.materialIssueId!;
    const issueRow = db.query<{ issueNumber: string; status: string; approvalStatus: string; totalValue: number }>(
      'SELECT issue_number AS issueNumber, status, approval_status AS approvalStatus, total_value AS totalValue'
        + ' FROM material_issues WHERE id = ?',
      [issueId],
    )[0];
    assert.ok(issueRow, 'the material issue row exists');
    assert.equal(issueRow!.issueNumber, withIssue.materialIssueNumber);
    assert.equal(issueRow!.status, 'DRAFT');
    assert.equal(issueRow!.approvalStatus, 'PENDING');
    assert.equal(Number(issueRow!.totalValue), 5 * 400, 'issue value = quantity × product cost price (piasters)');

    const issueItems = db.query<{ productId: string; quantityM2: number }>(
      'SELECT product_id AS productId, quantity_m2 AS quantityM2 FROM material_issue_items WHERE issue_id = ?',
      [issueId],
    );
    assert.equal(issueItems.length, 1, 'the contract material becomes the single issue line');
    assert.equal(issueItems[0].productId, component);
    assert.equal(Number(issueItems[0].quantityM2), 5);

    // إعادة الاستدعاء على نفس العقد ممنوعة.
    await assert.rejects(
      service.createMaterialIssueForSubcontract(contract.id, { warehouseId: MAIN_WAREHOUSE_ID }),
      /مرتبطة بهذا العقد بالفعل/,
      'a contract can only carry one material issue',
    );

    // الترحيل قبل الاعتماد ممنوع.
    await assert.rejects(
      service.postSubcontractMaterialIssue(contract.id),
      /غير معتمد/,
      'posting before approval is refused by MaterialIssueService',
    );
    assert.equal(stockOf(component), 50, 'nothing left the warehouse before posting');

    // ── الاعتماد: منشئ الإذن لا يعتمده ──────────────────────────────────────
    await assert.rejects(
      service.approveSubcontractMaterialIssue(contract.id),
      /لا يمكن لمنشئ الإذن اعتماده/,
      'separation of duties: the creator cannot approve their own issue',
    );

    // ── مستخدم ثالث بلا صلاحية الاعتماد ────────────────────────────────────
    asUser(OUTSIDER);
    await assert.rejects(
      service.approveSubcontractMaterialIssue(contract.id),
      /صلاحية/,
      'a user without approval permissions cannot approve the subcontract issue',
    );

    // ── الاعتماد بمستخدم مخوّل ──────────────────────────────────────────────
    asUser(APPROVER);
    const approved = await service.approveSubcontractMaterialIssue(contract.id);
    // سلوك فعلي: materialIssueStatus يعكس material_issues.status فقط (يبقى
    // DRAFT بعد الاعتماد لأن الاعتماد يغيّر approval_status)، ويتحول إلى
    // POSTED بعد الترحيل.
    assert.equal(approved.materialIssueStatus, 'DRAFT', 'approval keeps the issue header in DRAFT until posting');
    assert.equal(approved.materialIssueId, issueId, 'the contract still points at the same issue');
    const approvedRow = db.query<{ status: string; approvalStatus: string; approvedBy: string | null }>(
      'SELECT status, approval_status AS approvalStatus, approved_by AS approvedBy FROM material_issues WHERE id = ?',
      [issueId],
    )[0];
    assert.equal(approvedRow!.status, 'DRAFT', 'approval does not post the issue');
    assert.equal(approvedRow!.approvalStatus, 'APPROVED');
    assert.equal(approvedRow!.approvedBy, APPROVER.id);

    // ── الترحيل بعد الاعتماد ────────────────────────────────────────────────
    asUser(ADMIN);
    const posted = await service.postSubcontractMaterialIssue(contract.id);
    assert.equal(posted.materialIssueStatus, 'POSTED', 'the issue is posted through the contract');

    const postedRow = db.query<{ status: string; postedBy: string | null }>(
      'SELECT status, posted_by AS postedBy FROM material_issues WHERE id = ?',
      [issueId],
    )[0];
    assert.equal(postedRow!.status, 'POSTED');
    assert.equal(postedRow!.postedBy, ADMIN.id);

    assert.equal(stockOf(component), 45, 'posting deducts the issued quantity from warehouse stock');

    const movements = db.query<{ type: string; quantityM2: number; totalCost: number; referenceType: string }>(
      'SELECT type, quantity_m2 AS quantityM2, total_cost AS totalCost, reference_type AS referenceType'
        + " FROM inventory_transactions WHERE reference_type = 'MATERIAL_ISSUE' AND reference_id = ?",
      [issueId],
    );
    assert.equal(movements.length, 1, 'posting writes exactly one inventory movement for the line');
    assert.equal(movements[0].type, 'ADJUSTMENT_SUB');
    assert.equal(Number(movements[0].quantityM2), -5, 'the movement is an outbound quantity');
    assert.equal(Number(movements[0].totalCost), 5 * 400, 'the movement keeps the frozen issue value');

    const entry = db.query<{ id: string; totalDebit: number; referenceType: string }>(
      'SELECT id, total_debit / 100.0 AS totalDebit, reference_type AS referenceType'
        + " FROM journal_entries WHERE reference_type = 'MATERIAL_ISSUE' AND reference_id = ?",
      [issueId],
    )[0];
    assert.ok(entry, 'the issue posts a ledger entry');
    assert.equal(entry!.totalDebit, 20, 'Dr 5201 / Cr 1104 for 5 × 4.00');
    const lines = db.query<{ code: string; debit: number; credit: number }>(
      'SELECT a.code, l.debit / 100.0 AS debit, l.credit / 100.0 AS credit'
        + ' FROM journal_entry_lines l JOIN chart_of_accounts a ON a.id = l.account_id'
        + ' WHERE l.entry_id = ? ORDER BY l.debit DESC',
      [entry!.id],
    );
    assert.deepEqual(lines.map((line) => [line.code, line.debit, line.credit]), [
      ['5201', 20, 0],
      ['1104', 0, 20],
    ]);
  } finally {
    asUser(ADMIN);
    cleanup(db, rows);
  }
});

// ── ج) احتساب تكلفة التشغيل الخارجي على أمر الإنتاج ──────────────────────────

test('subcontract cost is aggregated on the production order once the contract is received', async () => {
  const db = await boot();
  const rows = newRows();
  const service = new ManufacturingService();

  try {
    const { finished, bomId } = await createProductWithBom(rows, 'COST', 0);
    const supplierId = createSupplier(rows, 'cost');
    const order = await service.createProductionOrder({ productId: finished, bomId, quantity: 4 });
    rows.orderIds.push(order.id);

    const contract = await service.createSubcontract({
      productId: finished,
      supplierId,
      quantitySent: 4,
      unitCost: 2500,
      productionOrderId: order.id,
    });
    rows.subcontractIds.push(contract.id);
    service.sendSubcontract(contract.id);

    assert.equal(service.getOrderSubcontractCost(order.id), 0, 'a contract still in transit is not capitalized');
    assert.equal(service.getProductionOrderCost(order.id).subcontractCost, 0);

    const received = service.recordSubcontractReceipt(contract.id, { quantityReceived: 4 });
    assert.equal(received.status, 'RECEIVED');
    assert.equal(received.totalCost, 4 * 2500, 'contract total cost = unit cost × received quantity (piasters)');

    const expected = (4 * 2500) / 100; // 100.00 وحدات كبرى
    assert.equal(service.getOrderSubcontractCost(order.id), expected, 'getOrderSubcontractCost converts piasters to units');

    const cost = service.getProductionOrderCost(order.id);
    assert.equal(cost.subcontractCost, expected, 'subcontractCost reflects the received contract');
    assert.equal(cost.totalCost, expected, 'totalCost includes the subcontract cost (no other cost component here)');
  } finally {
    asUser(ADMIN);
    cleanup(db, rows);
  }
});

// ── د) القيد عند إغلاق أمر الإنتاج ───────────────────────────────────────────

test('completing a production order posts PRODUCTION_COMPLETION_COST with a 5217 credit for subcontract work', async () => {
  const db = await boot();
  const rows = newRows();
  const service = new ManufacturingService();

  try {
    // أمر بلا عمليات مسعّرة: المكوّن الوحيد للتكلفة هو التشغيل الخارجي
    // (تكلفة المكوّن صفرية كي لا يُنتج الصرف/الاستلام أي قيد آخر).
    const { finished, component, bomId } = await createProductWithBom(rows, 'CLOSE', 0);
    setStock(component, 10);

    const supplierId = createSupplier(rows, 'close');
    const order = await service.createProductionOrder({ productId: finished, bomId, quantity: 2 });
    rows.orderIds.push(order.id);

    const contract = await service.createSubcontract({
      productId: finished,
      supplierId,
      quantitySent: 2,
      unitCost: 1500,
      productionOrderId: order.id,
    });
    rows.subcontractIds.push(contract.id);
    service.sendSubcontract(contract.id);
    const received = service.recordSubcontractReceipt(contract.id, { quantityReceived: 2 });
    assert.equal(received.status, 'RECEIVED');

    const subcontractCost = (2 * 1500) / 100; // 30.00
    await service.releaseOrder(order.id);
    service.startOrder(order.id);
    const completed = await service.completeOrder(order.id);
    assert.equal(completed.status, 'COMPLETED', 'the order closes without any priced routing');

    const entry = db.query<{ id: string; totalDebit: number; referenceType: string; description: string }>(
      'SELECT id, total_debit / 100.0 AS totalDebit, reference_type AS referenceType, description'
        + " FROM journal_entries WHERE reference_type = 'PRODUCTION_COMPLETION_COST' AND reference_id = ?",
      [order.id],
    )[0];
    assert.ok(entry, 'closing the order posts a PRODUCTION_COMPLETION_COST journal entry');
    assert.equal(entry!.referenceType, 'PRODUCTION_COMPLETION_COST');
    assert.equal(entry!.totalDebit, subcontractCost, 'the entry is debited with the subcontract service value');
    assert.match(entry!.description, /تشغيل خارجي/);

    const lines = db.query<{ code: string; debit: number; credit: number }>(
      'SELECT a.code, l.debit / 100.0 AS debit, l.credit / 100.0 AS credit'
        + ' FROM journal_entry_lines l JOIN chart_of_accounts a ON a.id = l.account_id'
        + ' WHERE l.entry_id = ? ORDER BY l.debit DESC',
      [entry!.id],
    );
    assert.deepEqual(
      lines.map((line) => [line.code, line.debit, line.credit]),
      [['1104', subcontractCost, 0], [ACCOUNT_CODE, 0, subcontractCost]],
      'Dr 1104 finished goods / Cr 5217 outsourced subcontracting services',
    );

    // تكلفة الأمر بعد الإغلاق تطابق قيمة العقد.
    assert.equal(service.getProductionOrderCost(order.id).subcontractCost, subcontractCost);
  } finally {
    asUser(ADMIN);
    cleanup(db, rows);
  }
});
