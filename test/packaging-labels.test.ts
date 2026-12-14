import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { ProductService } from '../src/services/domains/products/ProductService.ts';
import { ManufacturingService } from '../src/services/domains/manufacturing/ManufacturingService.ts';
import { ModuleRegistryService } from '../src/services/domains/config/ModuleRegistryService.ts';
import { PackagingService } from '../src/services/domains/inventory/PackagingService.ts';
import { PATTERNS, code128Decode, code128Modules, code128Svg, code128Values } from '../src/utils/labels/code128.ts';
import { buildSscc, gs1CheckDigit, isValidGtin, isValidSscc } from '../src/utils/labels/gs1.ts';
import type { User } from '../src/types/auth/identity.ts';

// ── pure: Code128 / GS1 ──────────────────────────────────────────────────────

test('Code128: pattern table is well-formed and encodings match an independent reference implementation', () => {
  assert.equal(PATTERNS.length, 107);
  PATTERNS.slice(0, 106).forEach((p, v) => {
    assert.equal(p.length, 6, `symbol ${v}`);
    assert.equal([...p].reduce((s, d) => s + Number(d), 0), 11, `symbol ${v} must span 11 modules`);
  });
  assert.equal(PATTERNS[106], '2331112');
  assert.equal(new Set(PATTERNS).size, 107, 'all patterns are distinct');

  // Reference vectors produced by the python-barcode library (bar/space run lengths, incl. checksum + stop).
  const reference: Record<string, string> = {
    HELLO: '2112142311131321131321311321311331212311132331112',
    '123456': '2112321122321311233311211321312331112',
    'Pallet-42': '2112143131211211242211142211141122141241121221322212312232111231222331112',
  };
  for (const [text, runs] of Object.entries(reference)) {
    assert.equal(code128Modules(text).join(''), runs, `encoding of ${text}`);
    assert.equal(code128Decode(code128Values(text)), text, `round-trip of ${text}`);
  }
});

test('Code128: checksum, subset switching and GS1-128 lead-in', () => {
  const v = code128Values('AB12345678');
  const check = v[v.length - 1];
  const expected = (v[0] + v.slice(1, -1).reduce((s, x, i) => s + x * (i + 1), 0)) % 103;
  assert.equal(check, expected);
  assert.equal(code128Decode(v), 'AB12345678');
  assert.ok(v.includes(99), 'long digit run switches to subset C');

  const gs1 = code128Values('00106141411234567897', { gs1: true });
  assert.deepEqual(gs1.slice(0, 2), [105, 102], 'Start C + FNC1');
  assert.equal(code128Decode(gs1), '00106141411234567897');

  assert.throws(() => code128Values(''), /فارغ/);
  assert.throws(() => code128Values('عربي'), /ASCII/);
  assert.match(code128Svg('LU-000001'), /^<svg[\s\S]*<rect/);
});

test('GS1: check digits, GTIN and SSCC', () => {
  assert.equal(isValidGtin('4006381333931'), true);
  assert.equal(isValidGtin('4006381333932'), false);
  assert.equal(isValidGtin('9780201379624'), true);
  assert.equal(isValidGtin('12345'), false);
  assert.equal(gs1CheckDigit('10614141123456789'), 7, 'GS1 SSCC example payload');
  const sscc = buildSscc(0, '0200000', 1);
  assert.equal(sscc.length, 18);
  assert.equal(isValidSscc(sscc), true);
  assert.equal(isValidSscc(`${sscc.slice(0, 17)}${(Number(sscc[17]) + 1) % 10}`), false);
  assert.throws(() => buildSscc(0, '123', 1), /بادئة/);
  assert.throws(() => buildSscc(10, '0200000', 1), /الامتداد/);
  assert.throws(() => buildSscc(0, '0200000', 10 ** 9), /تجاوز/);
});

// ── service ──────────────────────────────────────────────────────────────────

const mk = (id: string, username: string, role: User['role']): User => ({
  id, username, fullName: username, role, isActive: true, createdAt: '', updatedAt: '',
});
const admin = mk('usr_pkg_admin', 'pkg-admin', 'ADMIN');
const sales = mk('usr_pkg_sales', 'pkg-sales', 'SALES');
const as = (u: User) => { AuthService.setCurrentUser(u); PermissionService.invalidate(u); };

async function boot(): Promise<DatabaseManager> {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  PermissionService.seed();
  for (const u of [admin, sales]) {
    db.run(`INSERT OR REPLACE INTO users (id, username, password_hash, full_name, role, is_active) VALUES (?, ?, 'test', ?, ?, 1)`,
      [u.id, u.username, u.fullName, u.role]);
  }
  as(admin);
  if (!ModuleRegistryService.isModuleEnabled('manufacturing')) {
    ModuleRegistryService.activate('manufacturing', admin);
    as(admin);
  }
  return db;
}

let seq = 0;
function createProduct(barcode?: string): string {
  const n = ++seq;
  return new ProductService().createProduct({
    sku: `PKG-SKU-${n}`, barcode: barcode || `PKG-BAR-${n}`, name: `PKG Product ${n}`, categoryId: 'cat_floor', brandId: 'br_cleo',
  } as any).id;
}

test('WMS-12: leaf/container units, source caps, pack/unpack rules, weights', async () => {
  const db = await boot();
  as(admin);
  const pk = new PackagingService();
  const product = createProduct('4006381333931');
  const other = createProduct();

  // A produced order to pack from (10 produced).
  const mfg = new ManufacturingService();
  const comp = createProduct();
  const bom = await mfg.createBom({ productId: product, name: 'PKG BOM', items: [{ componentProductId: comp, quantity: 1 }] });
  mfg.activateBom(bom.id);
  const order = await mfg.createProductionOrder({ productId: product, bomId: bom.id, quantity: 10, branchId: 'br_main' });
  db.run(`UPDATE production_orders SET produced_qty = 10 WHERE id = ?`, [order.id]);

  const base = { unitType: 'CARTON' as const, warehouseId: 'wh_main', productId: product, sourceType: 'PRODUCTION_ORDER' as const, sourceId: order.id, netWeightKg: 20, tareWeightKg: 1 };
  assert.throws(() => pk.createUnit({ ...base, qty: 0 }), /كمية/);
  assert.throws(() => pk.createUnit({ ...base, productId: other, qty: 1 }), /لا يطابق/);
  assert.throws(() => pk.createUnit({ ...base, qty: 1, productionDate: '2026-02-01', expiryDate: '2026-01-01' }), /قبل تاريخ الإنتاج/);
  assert.throws(() => pk.createUnit({ ...base, qty: 1, warehouseId: 'nope' }), /./);

  const a = pk.createUnit({ ...base, qty: 6, lotRef: 'LOT-1' });
  assert.match(a.code, /^LU-\d{6}$/);
  assert.equal(a.sscc.length, 18);
  assert.equal(a.gtin, '4006381333931', 'valid GTIN is taken from the product barcode');
  assert.throws(() => pk.createUnit({ ...base, qty: 5 }), /تتجاوز/, 'only 4 left to pack from the order');
  const b = pk.createUnit({ ...base, qty: 4 });
  assert.notEqual(a.sscc, b.sscc);
  assert.equal(pk.createUnit({ unitType: 'BOX', warehouseId: 'wh_main', productId: other, qty: 1 }).gtin, null, 'non-GTIN barcode -> no GTIN');

  // Editing respects the cap (excluding itself) and only works while OPEN.
  assert.equal(pk.updateUnit(a.id, { qty: 6, notes: 'ok' }).qty, 6);
  assert.throws(() => pk.updateUnit(a.id, { qty: 7 }), /تتجاوز/);
  assert.throws(() => pk.seal(pk.createUnit({ unitType: 'PALLET', warehouseId: 'wh_main' }).id), /فارغة/);

  const pallet = pk.createUnit({ unitType: 'PALLET', warehouseId: 'wh_main', tareWeightKg: 15 });
  assert.throws(() => pk.pack(a.id, pallet.id), /اختم/, 'children must be sealed before packing');
  pk.seal(a.id); pk.seal(b.id);
  assert.throws(() => pk.pack(a.id, b.id), /مفتوحة|حاوية/);
  assert.throws(() => pk.pack(a.id, a.id), /نفسها/);
  pk.pack(a.id, pallet.id);
  const tree = pk.pack(b.id, pallet.id);
  assert.equal(tree.children.length, 2);
  assert.equal(tree.isContainer, true);
  assert.equal(tree.grossWeightKg, 57, '2 × (20+1) + 15 tare');
  assert.throws(() => pk.pack(a.id, pallet.id), /داخل حاوية/);
  assert.equal(pk.seal(pallet.id).status, 'SEALED');
});

test('WMS-12: sealing, reopen/unpack rules, cycles, shipping, dissolving', async () => {
  const db = await boot();
  as(admin);
  const pk = new PackagingService();
  const product = createProduct();
  const mk1 = (extra = {}) => pk.createUnit({ unitType: 'CARTON', warehouseId: 'wh_main', productId: product, qty: 2, netWeightKg: 5, ...extra });

  const c1 = pk.seal(mk1().id); const c2 = pk.seal(mk1().id);
  const p1 = pk.createUnit({ unitType: 'PALLET', warehouseId: 'wh_main' });
  const p2 = pk.createUnit({ unitType: 'PALLET', warehouseId: 'wh_main' });
  pk.pack(c1.id, p1.id); pk.pack(c2.id, p2.id);
  pk.seal(p2.id);
  // Cycle: p1 into p2 is fine only if p2 is OPEN; nesting then p2 into p1 must be refused.
  assert.throws(() => pk.pack(p1.id, p2.id), /مفتوحة|اختم/);
  pk.reopen(p2.id, 'تعديل');
  pk.seal(p1.id); pk.pack(p1.id, p2.id);
  assert.throws(() => pk.pack(p2.id, p1.id), /مفتوحة|داخل|دائري/);

  // Unpack requires an OPEN parent; reopening a child requires an OPEN parent.
  assert.throws(() => pk.unpack(c1.id), /أعد فتح/);
  assert.throws(() => pk.reopen(c1.id, 'x'), /الحاوية الأم/);
  assert.throws(() => pk.reopen(p2.id, ''), /سبب/);

  // Printing: not before sealing; first print free; reprint needs reason; archived template rejected.
  pk.ensureDefaultTemplates();
  const [full, compact] = pk.getTemplates();
  assert.equal(pk.getTemplates().length, 2);
  assert.throws(() => pk.recordPrint(p2.id, {}), /اختم/);
  pk.seal(p2.id);
  const first = pk.recordPrint(p2.id, { templateId: full.id, copies: 2 });
  assert.equal(first.print.isReprint, false);
  assert.equal(first.label.barcodeText, `00${p2.sscc}`);
  assert.equal(first.label.gs1, true);
  assert.equal(isValidSscc(p2.sscc), true);
  assert.throws(() => pk.recordPrint(p2.id, { templateId: full.id }), /سببًا/);
  assert.throws(() => pk.recordPrint(p2.id, { templateId: full.id, copies: 500, reason: 'تالف' }), /النسخ/);
  const re = pk.recordPrint(p2.id, { templateId: compact.id, reason: 'ملصق تالف' });
  assert.equal(re.print.isReprint, true);
  assert.equal(re.print.printNo, 2);
  assert.equal(re.label.barcodeText, p2.code, 'compact template uses the internal unit code');

  const v2 = pk.newTemplateVersion(full.id, { name: 'كامل v2', fields: ['product', 'qty'] });
  assert.equal(v2.version, 2);
  assert.equal(pk.getTemplates().some((t) => t.id === full.id), false, 'old version retired');
  assert.throws(() => pk.recordPrint(p2.id, { templateId: full.id, reason: 'x y z' }), /للأرشيف/);
  assert.equal(pk.recordPrint(p2.id, { templateId: v2.id, reason: 'قالب جديد' }).print.templateVersion, 2);
  assert.equal(pk.getPrintLog(p2.id).length, 3);
  assert.throws(() => pk.createTemplate({ code: 'LU-60x40', name: 'x', widthMm: 60, heightMm: 40, fields: ['product'] }), /مستخدم/);
  assert.throws(() => pk.createTemplate({ code: 'BAD', name: 'x', widthMm: 60, heightMm: 40, fields: ['hack'] }), /غير معتمد/);

  // Reopening invalidates the printed label: reseal -> next print is again a reprint.
  pk.reopen(p2.id, 'تصحيح وزن');
  pk.updateUnit(p2.id, { tareWeightKg: 12 });
  pk.seal(p2.id);
  assert.throws(() => pk.recordPrint(p2.id, { templateId: v2.id }), /سببًا/);

  // Shipping cascades and prevents further edits; shipped units can still be reprinted with a reason.
  pk.ship(p2.id);
  assert.equal(pk.getUnit(p2.id).status, 'SHIPPED');
  assert.equal(pk.getUnit(p2.id).children[0].status, 'SHIPPED');
  assert.throws(() => pk.dissolve(p2.id, 'x'), /مشحونة/);
  assert.equal(pk.recordPrint(p2.id, { templateId: v2.id, reason: 'نسخة للعميل' }).print.printNo, 4);

  // Dissolve a standalone unit: label becomes void.
  const lone = pk.seal(mk1().id);
  assert.throws(() => pk.dissolve(lone.id, ''), /سبب/);
  assert.equal(pk.dissolve(lone.id, 'خطأ إدخال').status, 'DISSOLVED');
  assert.throws(() => pk.recordPrint(lone.id, { templateId: v2.id }), /ملغاة/);
  assert.throws(() => pk.getLabel(lone.id), /ملغاة/);

  // Dissolving a container releases its children (they are not deleted).
  const d1 = pk.seal(mk1().id);
  const pd = pk.createUnit({ unitType: 'PALLET', warehouseId: 'wh_main' });
  pk.pack(d1.id, pd.id);
  pk.dissolve(pd.id, 'إعادة تجميع');
  assert.equal(pk.getUnit(d1.id).parentId, null);
  assert.equal(pk.getUnit(d1.id).status, 'SEALED');

  // SSCC prefix: validated, applies to new units only, serial restarts per prefix.
  assert.throws(() => pk.setCompanyPrefix('12'), /7 إلى 10/);
  assert.equal(pk.getSettings().isDefaultPrefix, true);
  pk.setCompanyPrefix('6281234');
  const fresh = mk1();
  assert.equal(fresh.sscc.startsWith('06281234'), true);
  assert.equal(isValidSscc(fresh.sscc), true);
  assert.equal(pk.getSettings().isDefaultPrefix, false);
  assert.equal(pk.getUnit(c1.id).sscc.startsWith('00200000'), true, 'existing units keep their SSCC');
  db.run(`DELETE FROM system_settings WHERE key = 'gs1.company_prefix'`);

  // Search + permissions.
  assert.ok(pk.getUnits({ search: fresh.code }).some((u) => u.id === fresh.id));
  as(sales);
  assert.throws(() => pk.createUnit({ unitType: 'CARTON', warehouseId: 'wh_main', productId: product, qty: 1 }), /صلاحية/);
});

test('WMS-12: units from a pick list are capped by the picked quantity', async () => {
  const db = await boot();
  as(admin);
  const pk = new PackagingService();
  const product = createProduct();
  db.run(`INSERT OR REPLACE INTO customers (id, code, name, phone) VALUES ('cus_pkg', 'CUS-PKG', 'PKG Customer', '0500000011')`);
  db.run(
    `INSERT OR REPLACE INTO orders (id, order_number, date, customer_id, branch_id, warehouse_id, status, created_by)
     VALUES ('ord_pkg', 'SO-PKG-1', '2026-01-01', 'cus_pkg', 'br_main', 'wh_main', 'CONFIRMED', ?)`, [admin.id]);
  db.run(`INSERT INTO pick_lists (id, code, order_id, warehouse_id, status) VALUES ('pl_pkg', 'PK-PKG-1', 'ord_pkg', 'wh_main', 'PICKED')`);
  db.run(`INSERT INTO pick_list_lines (id, pick_list_id, product_id, qty_required, qty_picked) VALUES ('pln_pkg', 'pl_pkg', ?, 8, 5)`, [product]);

  const input = { unitType: 'CARTON' as const, warehouseId: 'wh_main', productId: product, sourceType: 'PICK_LIST' as const, sourceId: 'pl_pkg' };
  const u = pk.createUnit({ ...input, qty: 3 });
  assert.equal(u.sourceRef, 'PK-PKG-1');
  assert.throws(() => pk.createUnit({ ...input, qty: 3 }), /تتجاوز/, 'only 2 of the 5 picked remain');
  assert.equal(pk.createUnit({ ...input, qty: 2 }).qty, 2);
  assert.throws(() => pk.createUnit({ ...input, qty: 1, sourceId: 'missing' }), /غير موجودة/);
  assert.throws(() => pk.createUnit({ ...input, qty: 1, productId: createProduct() }), /ملتقطة/);
  // Dissolving a unit frees its quantity again.
  pk.dissolve(u.id, 'إعادة تعبئة');
  assert.equal(pk.createUnit({ ...input, qty: 3 }).qty, 3);
});
