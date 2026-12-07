'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { newDb } = require('pg-mem');
const { migrate, createInvoice, importStock, readStock, readTreasury, readJournal, readCustomerBalances, readInvoices } = require('../lib/pgInvoicing');

let pool;
const T = 't1';
const base = (over = {}) => ({ shiftId: 'shMain', customerId: 'walk', branchId: 'b1', warehouseId: 'w1', items: [{ productId: 'p1', quantityM2: 6, unitPrice: 1000 }], payments: [{ method: 'CASH', amount: 6000 }], ...over });

// Set TEST_DATABASE_URL to run against a real PostgreSQL (isolated throwaway schema); otherwise pg-mem.
const REAL = process.env.TEST_DATABASE_URL;
const schema = `inv_test_${process.pid}_${Date.now()}`;
let admin;

after(async () => {
  if (REAL) { await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`); await admin.end(); await pool.end(); }
});

before(async () => {
  if (REAL) {
    const { Pool } = require('pg');
    admin = new Pool({ connectionString: REAL, max: 1 });
    await admin.query(`CREATE SCHEMA ${schema}`);
    pool = new Pool({ connectionString: REAL, max: 10 });
    // Works through poolers (Supabase) that reject startup `options`.
    pool.on('connect', (c) => c.query(`SET search_path TO ${schema}`));
  } else {
    const { Pool } = newDb().adapters.createPg();
    pool = new Pool();
  }
  await migrate(pool, { enableRls: !!REAL });
  await importStock(pool, 't1', { cashRegisters: [{ id: 'regMain' }], cashShifts: [{ id: 'shMain', registerId: 'regMain' }], customers: [{ id: 'walk' }, { id: 'nobody' }, { id: 'lc1' }], products: [{ id: 'p1', name: 'P1', sellingPrice: 1000, costPrice: 600 }, { id: 'svc', name: 'Service', sellingPrice: 500, tracksStock: false }] });
  await pool.query(`INSERT INTO warehouse_stock (tenant_id,product_id,warehouse_id,quantity_m2) VALUES ('t1','p1','w1',10)`);
});

test('sells, numbers sequentially, deducts stock', async () => {
  const r = await createInvoice(pool, { tenantId: T, idempotencyKey: 'k1', dto: base() });
  assert.equal(r.invoiceNumber.endsWith('000001'), true);
  assert.equal(r.invoiceId.length, 36);
  const { rows } = await pool.query(`SELECT quantity_m2 FROM warehouse_stock WHERE product_id='p1'`);
  assert.equal(Number(rows[0].quantity_m2), 4);
});

test('same Idempotency-Key replays without double deduction', async () => {
  const r = await createInvoice(pool, { tenantId: T, idempotencyKey: 'k1', dto: base() });
  assert.equal(r.replayed, true);
  const { rows } = await pool.query(`SELECT quantity_m2 FROM warehouse_stock WHERE product_id='p1'`);
  assert.equal(Number(rows[0].quantity_m2), 4);
});

test('same key with different body is rejected', async () => {
  await assert.rejects(createInvoice(pool, { tenantId: T, idempotencyKey: 'k1', dto: base({ items: [{ productId: 'p1', quantityM2: 1, unitPrice: 1 }], payments: [] }) }), { code: 'IDEMPOTENCY_KEY_REUSED' });
});

test('insufficient stock rejects and rolls back (no number burned, no partial state)', async () => {
  await assert.rejects(createInvoice(pool, { tenantId: T, idempotencyKey: 'k2', dto: base({ items: [{ productId: 'p1', quantityM2: 5, unitPrice: 1000 }], payments: [] }) }), { code: 'INSUFFICIENT_STOCK' });
  const { rows } = await pool.query(`SELECT count(*)::int AS n FROM sales_invoices`);
  assert.equal(rows[0].n, 1);
  const stock = await pool.query(`SELECT quantity_m2 FROM warehouse_stock WHERE product_id='p1'`);
  assert.equal(Number(stock.rows[0].quantity_m2), 4);
});

test('concurrent sales of the last stock: exactly one wins', async () => {
  await pool.query(`UPDATE warehouse_stock SET quantity_m2 = 3 WHERE product_id='p1'`);
  const mk = (k) => createInvoice(pool, { tenantId: T, idempotencyKey: k, dto: base({ items: [{ productId: 'p1', quantityM2: 3, unitPrice: 1000 }], payments: [] }) });
  const res = await Promise.allSettled([mk('c1'), mk('c2')]);
  assert.equal(res.filter((x) => x.status === 'fulfilled').length, 1);
  assert.equal(res.filter((x) => x.status === 'rejected' && x.reason.code === 'INSUFFICIENT_STOCK').length, 1);
});

test('special stock and serials use conditional updates', async () => {
  await pool.query(`INSERT INTO inventory_special_stocks VALUES ('t1','s1','DOWNGRADED_SALE',2)`);
  await pool.query(`INSERT INTO product_serials (tenant_id,product_id,serial_number,warehouse_id) VALUES ('t1','p1','SN1','w1')`);
  await pool.query(`UPDATE warehouse_stock SET quantity_m2 = 5 WHERE product_id='p1'`);
  await assert.rejects(createInvoice(pool, { tenantId: T, idempotencyKey: 's1', dto: base({ items: [{ productId: 'p1', quantityM2: 3, unitPrice: 1000, specialStockId: 's1' }], payments: [] }) }), { code: 'INSUFFICIENT_STOCK' });
  await createInvoice(pool, { tenantId: T, idempotencyKey: 's2', dto: base({ items: [{ productId: 'p1', quantityM2: 1, unitPrice: 1000, serialNumbers: ['SN1'] }], payments: [] }) });
  await assert.rejects(createInvoice(pool, { tenantId: T, idempotencyKey: 's3', dto: base({ items: [{ productId: 'p1', quantityM2: 1, unitPrice: 1000, serialNumbers: ['SN1'] }], payments: [] }) }), { code: 'SERIAL_UNAVAILABLE' });
});

test('importStock seeds balances without overwriting existing, readStock returns them', async () => {
  await importStock(pool, 't2', { stock: [{ productId: 'p9', warehouseId: 'w1', quantityM2: 7 }] });
  await importStock(pool, 't2', { stock: [{ productId: 'p9', warehouseId: 'w1', quantityM2: 99 }] });
  assert.equal((await readStock(pool, 't2', 'w1'))[0].quantityM2, 7);
  assert.equal((await readStock(pool, 't1', 'w1')).some((r) => r.productId === 'p9'), false);
  await importStock(pool, 't2', { stock: [{ productId: 'p9', warehouseId: 'w1', quantityM2: 99 }] }, { overwrite: true });
  assert.equal((await readStock(pool, 't2', 'w1'))[0].quantityM2, 99);
});

test('server enforces catalog price, discounts and below-cost; override scope allows', async () => {
  await pool.query(`UPDATE warehouse_stock SET quantity_m2 = 50 WHERE product_id='p1'`);
  const mk = (k, item, extra = {}) => createInvoice(pool, { tenantId: T, idempotencyKey: k, dto: base({ items: [{ productId: 'p1', quantityM2: 1, unitPrice: 1000, ...item }], payments: [] }), ...extra });
  await assert.rejects(mk('pr1', { unitPrice: 1 }), { code: 'PRICE_MISMATCH' });
  await assert.rejects(mk('pr2', { discountAmount: 200 }), { code: 'DISCOUNT_NOT_ALLOWED' });
  await assert.rejects(mk('pr3', { pricingSource: 'ORDER' }), { code: 'PRICE_SOURCE_UNVERIFIED' });
  await assert.rejects(createInvoice(pool, { tenantId: T, idempotencyKey: 'x', dto: base({ items: [{ productId: 'nope', quantityM2: 1, unitPrice: 1 }] }) }), { code: 'PRODUCT_NOT_FOUND' });
  await assert.rejects(mk('pr4', { unitPrice: 500 }, { canOverridePrice: true }), { code: 'PRICE_BELOW_COST' });
  const ok = await mk('pr5', { unitPrice: 800, discountAmount: 50 }, { canOverridePrice: true });
  assert.equal(ok.totalAmount, 750);
  const cost = await pool.query(`SELECT total_cost FROM sales_invoice_items WHERE invoice_id=$1`, [ok.invoiceId]);
  assert.equal(Number(cost.rows[0].total_cost), 600);
});

test('service products move no stock', async () => {
  const r = await createInvoice(pool, { tenantId: T, idempotencyKey: 'svc1', dto: base({ items: [{ productId: 'svc', quantityM2: 2, unitPrice: 500 }], payments: [] }) });
  assert.equal(r.totalAmount, 1000);
});

test('pricing rules: override > assigned list > type list > default list > base (POS source only)', async () => {
  await pool.query(`UPDATE warehouse_stock SET quantity_m2 = 100 WHERE product_id='p1'`);
  await pool.query(`UPDATE products SET cost_price = 100 WHERE id='p1'`);
  await importStock(pool, 't1', {
    customers: [{ id: 'cA', customerType: 'WHOLESALE' }, { id: 'cB', priceListId: 'plAssigned' }, { id: 'cC' }, { id: 'cD', customerType: 'ENGINEER' }],
    priceLists: [
      { id: 'plWhole', customerType: 'WHOLESALE' }, { id: 'plAssigned' }, { id: 'plDef', isDefault: true }, { id: 'plContr', customerType: 'CONTRACTOR' },
    ],
    priceListItems: [
      { id: 'i1', priceListId: 'plWhole', productId: 'p1', priceM2: 900 },
      { id: 'i2', priceListId: 'plAssigned', productId: 'p1', priceM2: 850, priceBox: 1200 },
      { id: 'i3', priceListId: 'plDef', productId: 'p1', priceM2: 950 },
      { id: 'i4', priceListId: 'plWhole', productId: 'p1', priceM2: 800, minQuantityM2: 10 },
      { id: 'i5', priceListId: 'plContr', productId: 'p1', priceM2: 700 },
    ],
    customerPriceOverrides: [{ customerId: 'cC', productId: 'p1', priceM2: 400 }],
  });
  const sell = (k, customerId, unitPrice, qty = 1, extra = {}) => createInvoice(pool, { tenantId: T, idempotencyKey: k, dto: base({ customerId, items: [{ productId: 'p1', quantityM2: qty, unitPrice, pricingSource: 'POS', ...extra }], payments: [] }) });
  await sell('pp1', 'cA', 900);                                   // type list
  await sell('pp2', 'cA', 800, 10);                               // quantity break
  await assert.rejects(sell('pp3', 'cA', 1000), { code: 'PRICE_MISMATCH' });
  await sell('pp4', 'cB', 850);                                   // assigned list
  await sell('pp5', 'cC', 400);                                   // override beats all
  await sell('pp6', 'cD', 700);                                   // ENGINEER -> CONTRACTOR
  await sell('pp7', 'nobody', 950);                               // default list
  await sell('pp8', 'cB', 600, 2, { sellUnit: 'BOX', unitsPerSellUnit: 2 });  // box price 1200 / 2 m2
  await assert.rejects(sell('pp9', 'cA', 900, 1, { pricingSource: undefined }), { code: 'PRICE_MISMATCH' }); // non-POS => base only
});

test('totals: header discount, server tax, shipping, fees; balanced journal', async () => {
  await importStock(pool, 't1', { settings: { taxPercentage: 14, discountThresholdPercent: 10 } });
  await pool.query(`UPDATE warehouse_stock SET quantity_m2 = 100 WHERE product_id='p1'`);
  const mk = (k, extra, opts = {}) => createInvoice(pool, { tenantId: T, idempotencyKey: k, dto: base({ items: [{ productId: 'p1', quantityM2: 10, unitPrice: 1000 }], payments: [], ...extra }), ...opts });
  const r = await mk('t1', { discountAmount: 500, shippingCost: 300, extraFees: 100 });
  // subtotal 10000 - 500 = 9500; tax 14% = 1330; total 9500+1330+300+100 = 11230
  assert.equal(r.taxAmount, 1330);
  assert.equal(r.totalAmount, 11230);
  const j = await pool.query(`SELECT sum(debit)::int AS d, sum(credit)::int AS c FROM journal_lines WHERE ref_id=$1`, [r.invoiceId]);
  assert.equal(j.rows[0].d, j.rows[0].c);
  const acct = Object.fromEntries((await pool.query(`SELECT account, sum(debit)::int AS d, sum(credit)::int AS c FROM journal_lines WHERE ref_id=$1 GROUP BY account`, [r.invoiceId])).rows.map((x) => [x.account, x]));
  assert.equal(acct['1103'].d, 11230);          // unpaid → receivable
  assert.equal(acct['4101'].c, 9500);           // net revenue (discount netted, no separate discount line)
  assert.equal(acct['2102'].c, 1330);           // output tax
  assert.equal(acct['4102'].c, 300); assert.equal(acct['4103'].c, 100);
  assert.equal(acct['5101'].d, 1000); assert.equal(acct['1104'].c, 1000); // 10 m2 x cost 100 → COGS / inventory
  const je = await pool.query(`SELECT entry_number FROM journal_entries WHERE ref_id=$1`, [r.invoiceId]);
  assert.match(je.rows[0].entry_number, /^JV-\d{4}-\d{6}$/);
  await assert.rejects(mk('t2', { discountAmount: 1500 }), { code: 'DISCOUNT_NOT_ALLOWED' });
  await assert.rejects(mk('t3', { taxPercentage: 0 }), { code: 'TAX_OVERRIDE_NOT_ALLOWED' });
  await assert.rejects(mk('t4', { payments: [{ method: 'CASH', amount: 0.5 }] }), { code: 'BAD_PAYMENT' });
  const ok = await mk('t5', { discountAmount: 1500, taxPercentage: 0 }, { canOverridePrice: true });
  assert.equal(ok.totalAmount, 8500);
});

test('unsupported features (order/quotation/approval) are rejected instead of silently dropped', async () => {
  await assert.rejects(createInvoice(pool, { tenantId: T, idempotencyKey: 'u1', dto: base({ orderId: 'o1' }) }), { code: 'UNSUPPORTED_FEATURE' });
  await assert.rejects(createInvoice(pool, { tenantId: T, idempotencyKey: 'u2', dto: base({ discountApprovalId: 'a1' }) }), { code: 'UNSUPPORTED_FEATURE' });
});

test('promotions: server re-evaluates, caps usage atomically, rejects forged discounts', async () => {
  await pool.query(`DELETE FROM price_list_items`); await pool.query(`DELETE FROM customer_price_overrides`); // isolate from the pricing-rules test
  await pool.query(`UPDATE warehouse_stock SET quantity_m2 = 100 WHERE product_id='p1'`);
  await pool.query(`UPDATE products SET cost_price = 100 WHERE id='p1'`);
  await importStock(pool, 't1', { settings: { taxPercentage: 0, discountThresholdPercent: 5 }, promotions: [
    { id: 'pr10', promotionType: 'PERCENTAGE', discountPercentage: 10, startsAt: '2000-01-01', endsAt: '2999-01-01', usageLimit: 1 },
    { id: 'prCoupon', promotionType: 'FIXED_AMOUNT', discountAmount: 300, couponCode: 'SAVE3', startsAt: '2000-01-01', endsAt: '2999-01-01' },
    { id: 'prOld', promotionType: 'PERCENTAGE', discountPercentage: 10, startsAt: '2000-01-01', endsAt: '2001-01-01' },
  ] });
  const mk = (k, promotionUsage, discountAmount, opts = {}) => createInvoice(pool, { tenantId: T, idempotencyKey: k, ...opts,
    dto: base({ items: [{ productId: 'p1', quantityM2: 10, unitPrice: 1000, pricingSource: 'POS' }], payments: [], promotionUsage, discountAmount }) });
  // 10% of 10000 = 1000; threshold is only 5% but program discounts are exempt from it
  await assert.rejects(mk('pm1', { promotionId: 'pr10', discountAmount: 2000 }, 2000), { code: 'PROMOTION_INVALID' });       // forged amount
  await assert.rejects(mk('pm2', { promotionId: 'prOld', discountAmount: 1000 }, 1000), { code: 'PROMOTION_INVALID' });       // expired
  await assert.rejects(mk('pm3', { promotionId: 'prCoupon', discountAmount: 300 }, 300), { code: 'PROMOTION_INVALID' });       // coupon missing
  await assert.rejects(mk('pm4', { promotionId: 'pr10', discountAmount: 1000 }, 500), { code: 'DISCOUNT_INCONSISTENT' });      // not applied to invoice
  const ok = await mk('pm5', { promotionId: 'pr10', discountAmount: 1000 }, 1000);
  assert.equal(ok.totalAmount, 9000);
  await assert.rejects(mk('pm6', { promotionId: 'pr10', discountAmount: 1000 }, 1000), { code: 'PROMOTION_INVALID' });         // usage limit reached
  const c = await mk('pm7', { promotionId: 'prCoupon', couponCode: 'save3', discountAmount: 300 }, 300);
  assert.equal(c.totalAmount, 9700);
});

test('promotion usage is capped under concurrency', async () => {
  await importStock(pool, 't1', { promotions: [{ id: 'prOnce', promotionType: 'FIXED_AMOUNT', discountAmount: 100, startsAt: '2000-01-01', endsAt: '2999-01-01', usageLimit: 1 }] });
  const mk = (k) => createInvoice(pool, { tenantId: T, idempotencyKey: k, dto: base({ items: [{ productId: 'p1', quantityM2: 1, unitPrice: 1000, pricingSource: 'POS' }], payments: [], promotionUsage: { promotionId: 'prOnce', discountAmount: 100 }, discountAmount: 100 }) });
  const res = await Promise.allSettled([mk('po1'), mk('po2'), mk('po3')]);
  if (REAL) assert.equal(res.filter((x) => x.status === 'fulfilled').length, 1);
  else assert.ok(res.filter((x) => x.status === 'fulfilled').length >= 1);
});

test('loyalty: redeem is atomic against the balance, earn credits enrolled customers', { skip: REAL ? false : 'pg-mem mis-evaluates CHECK on UPDATE' }, async () => {
  await importStock(pool, 't1', { loyalty: [{ customerId: 'lc1', currentPoints: 50 }] });
  await pool.query(`UPDATE warehouse_stock SET quantity_m2 = 100 WHERE product_id='p1'`);
  const mk = (k, red, discountAmount) => createInvoice(pool, { tenantId: T, idempotencyKey: k,
    dto: base({ customerId: 'lc1', items: [{ productId: 'p1', quantityM2: 10, unitPrice: 1000, pricingSource: 'POS' }], payments: [], loyaltyRedemption: red, discountAmount }) });
  await assert.rejects(mk('l1', { points: 60, discountAmount: 6000 }, 6000), { code: 'LOYALTY_INSUFFICIENT' });
  await assert.rejects(mk('l2', { points: 10, discountAmount: 500 }, 500), { code: 'LOYALTY_INVALID' });
  const r = await mk('l3', { points: 40, discountAmount: 4000 }, 4000);       // 40 EGP off; threshold exempt
  assert.equal(r.totalAmount, 6000);
  const bal = await pool.query(`SELECT current_points FROM customer_loyalty WHERE customer_id='lc1'`);
  assert.equal(Number(bal.rows[0].current_points), 10 + 6); // 50-40, then earned floor(60/10)=6
});

test('credit sales: limit enforced atomically, balance updated, override allowed', async () => {
  await pool.query(`DELETE FROM price_list_items`); await pool.query(`DELETE FROM customer_price_overrides`);
  await pool.query(`UPDATE warehouse_stock SET quantity_m2 = 1000 WHERE product_id='p1'`);
  await importStock(pool, 't1', { settings: { taxPercentage: 0, discountThresholdPercent: 10 }, customers: [{ id: 'cr1', creditLimit: 5000, currentBalance: 1000 }, { id: 'cr2', creditLimit: 0 }] });
  const mk = (k, customerId, qty, paid = 0, opts = {}) => createInvoice(pool, { tenantId: T, idempotencyKey: k, ...opts,
    dto: base({ customerId, items: [{ productId: 'p1', quantityM2: qty, unitPrice: 1000, pricingSource: 'POS' }], payments: paid ? [{ method: 'CASH', amount: paid }] : [] }) });
  await assert.rejects(mk('cl1', 'cr1', 5), { code: 'CREDIT_LIMIT_EXCEEDED' });      // 1000 + 5000 > 5000
  await assert.rejects(mk('cl2', null, 1), { code: 'CUSTOMER_REQUIRED' });
  await assert.rejects(mk('cl3', 'ghost', 1), { code: 'CUSTOMER_NOT_FOUND' });
  await mk('cl4', 'cr1', 4);                                                          // 1000 + 4000 = 5000 ok
  let bal = await pool.query(`SELECT current_balance, total_purchases FROM customers WHERE id='cr1'`);
  assert.equal(Number(bal.rows[0].current_balance), 5000);
  await assert.rejects(mk('cl5', 'cr1', 1), { code: 'CREDIT_LIMIT_EXCEEDED' });
  await mk('cl6', 'cr1', 1, 1000);                                                    // fully paid: allowed at the limit
  await mk('cl7', 'cr1', 1, 0, { canOverridePrice: true });                          // override beyond limit
  bal = await pool.query(`SELECT current_balance FROM customers WHERE id='cr1'`);
  assert.equal(Number(bal.rows[0].current_balance), 6000);
  await mk('cl8', 'cr2', 3);                                                          // limit 0 = unlimited
});

test('credit limit holds under concurrency', { skip: REAL ? false : 'needs real PostgreSQL row locking' }, async () => {
  await importStock(pool, 't1', { customers: [{ id: 'cr3', creditLimit: 3000, currentBalance: 0 }] });
  const mk = (k) => createInvoice(pool, { tenantId: T, idempotencyKey: k, dto: base({ customerId: 'cr3', items: [{ productId: 'p1', quantityM2: 2, unitPrice: 1000, pricingSource: 'POS' }], payments: [] }) });
  const res = await Promise.allSettled([mk('cc1'), mk('cc2'), mk('cc3')]);
  assert.equal(res.filter((x) => x.status === 'fulfilled').length, 1);   // 2000 each, limit 3000
});

test('per-user permissions: key scope is the ceiling, the acting user decides once enforced', async () => {
  await pool.query(`DELETE FROM price_list_items`); await pool.query(`DELETE FROM customer_price_overrides`);
  await pool.query(`UPDATE warehouse_stock SET quantity_m2 = 1000 WHERE product_id='p1'`);
  await importStock(pool, 't1', { settings: { taxPercentage: 0, discountThresholdPercent: 10, enforceActorPermissions: true }, customers: [{ id: 'pc1' }],
    actorPermissions: [
      { actorId: 'cashier', permissions: ['ui.sales.invoices.create'] },
      { actorId: 'creditor', permissions: ['ui.sales.invoices.create', 'ui.sales.invoices.credit'] },
      { actorId: 'manager', permissions: ['ui.sales.invoices.create', 'ui.sales.invoices.credit', 'ui.sales.invoices.approve'] },
      { actorId: 'noCreate', permissions: [] },
    ] });
  const mk = (k, actorId, over = {}, opts = {}) => createInvoice(pool, { tenantId: T, idempotencyKey: k, actorId, ...opts,
    dto: base({ customerId: 'pc1', items: [{ productId: 'p1', quantityM2: 1, unitPrice: 1000, pricingSource: 'POS' }], payments: [{ method: 'CASH', amount: 1000 }], ...over }) });
  await assert.rejects(mk('pu0', undefined), { code: 'ACTOR_REQUIRED' });
  await assert.rejects(mk('pu1', 'noCreate'), { code: 'FORBIDDEN' });
  await assert.rejects(mk('pu1b', 'stranger'), { code: 'FORBIDDEN' });
  await mk('pu2', 'cashier');                                                                       // plain paid sale
  await assert.rejects(mk('pu3', 'cashier', { payments: [] }), { code: 'CREDIT_NOT_ALLOWED' });      // no credit right
  await mk('pu4', 'creditor', { payments: [] });                                                    // credit right
  const cheap = { items: [{ productId: 'p1', quantityM2: 1, unitPrice: 800, pricingSource: 'POS' }], payments: [] };
  await assert.rejects(mk('pu5', 'manager', cheap), { code: 'PRICE_MISMATCH' });                    // key has no override scope
  await assert.rejects(mk('pu6', 'creditor', cheap, { canOverridePrice: true }), { code: 'PRICE_MISMATCH' }); // key ok, user lacks approve
  await mk('pu7', 'manager', cheap, { canOverridePrice: true });                                    // both
});

test('treasury: shift/register/bank move with the invoice; change due capped; shift rules', { skip: REAL ? false : 'pg-mem ROLLBACK does not undo UPDATEs' }, async () => {
  await pool.query(`DELETE FROM price_list_items`); await pool.query(`DELETE FROM customer_price_overrides`);
  await pool.query(`UPDATE warehouse_stock SET quantity_m2 = 1000 WHERE product_id='p1'`);
  await importStock(pool, 't1', {
    settings: { taxPercentage: 0, discountThresholdPercent: 10, enforceActorPermissions: false }, customers: [{ id: 'tc1' }],
    cashRegisters: [{ id: 'reg1', currentBalance: 10000 }],
    cashShifts: [{ id: 'sh1', registerId: 'reg1', status: 'OPEN' }, { id: 'shX', registerId: 'reg1', status: 'CLOSED' }],
    bankAccounts: [{ id: 'bk1', currentBalance: 0, glAccountCode: '1109' }, { id: 'bkOff', isActive: false }],
  });
  const mk = (k, payments, extra = {}) => createInvoice(pool, { tenantId: T, idempotencyKey: k,
    dto: base({ customerId: 'tc1', items: [{ productId: 'p1', quantityM2: 3, unitPrice: 1000, pricingSource: 'POS' }], payments, ...extra }) });
  await assert.rejects(mk('tr1', [{ method: 'CASH', amount: 3000 }], { shiftId: undefined }), { code: 'SHIFT_REQUIRED' });
  await assert.rejects(mk('tr2', [{ method: 'CASH', amount: 3000 }], { shiftId: 'shX' }), { code: 'SHIFT_CLOSED' });
  await assert.rejects(mk('tr3', [{ method: 'BANK_TRANSFER', amount: 3000 }], { shiftId: 'sh1' }), { code: 'BANK_ACCOUNT_REQUIRED' });
  await assert.rejects(mk('tr4', [{ method: 'BANK_TRANSFER', amount: 3000, bankAccountId: 'bkOff' }], { shiftId: 'sh1' }), { code: 'BANK_ACCOUNT_NOT_FOUND' });
  // 3000 total: cash tendered 5000 (change 2000 is NOT revenue/cash-in-drawer)
  const a = await mk('tr5', [{ method: 'CASH', amount: 5000 }], { shiftId: 'sh1' });
  assert.equal(a.paidAmount, 3000); assert.equal(a.changeDue, 2000);
  // split: 1000 cash + 1000 card + 1000 transfer, plus a CREDIT leg that is ignored as tender
  const b = await mk('tr6', [{ method: 'CASH', amount: 1000 }, { method: 'CARD', amount: 1000 }, { method: 'BANK_TRANSFER', amount: 1000, bankAccountId: 'bk1' }, { method: 'CREDIT', amount: 500 }], { shiftId: 'sh1' });
  assert.equal(b.paidAmount, 3000);
  const t = await readTreasury(pool, T, { shiftId: 'sh1' });
  assert.equal(t.totalSalesCash, 4000); assert.equal(t.totalSalesCard, 1000); assert.equal(t.totalSalesTransfer, 1000);
  assert.equal(t.registerBalance, 10000 + 4000);
  const gl = await pool.query(`SELECT account, sum(debit)::int AS d FROM journal_lines WHERE ref_id=$1 GROUP BY account`, [b.invoiceId]);
  const byAcc = Object.fromEntries(gl.rows.map((x) => [x.account, x.d]));
  assert.equal(byAcc['1101'], 1000); assert.equal(byAcc['1102'], 1000); assert.equal(byAcc['1109'], 1000); // cash / card / bank GL
  const bk = await pool.query(`SELECT current_balance FROM bank_accounts WHERE id='bk1'`);
  assert.equal(Number(bk.rows[0].current_balance), 1000);
  // a rejected sale leaves the treasury untouched
  await assert.rejects(mk('tr7', [{ method: 'BANK_TRANSFER', amount: 1, bankAccountId: 'nope' }, { method: 'CASH', amount: 2999 }], { shiftId: 'sh1' }), { code: 'BANK_ACCOUNT_NOT_FOUND' });
  assert.equal((await readTreasury(pool, T, { shiftId: 'sh1' })).registerBalance, 14000);
});

test('service lines post cost against the accrual account (5102/2105)', async () => {
  await importStock(pool, 't1', { products: [{ id: 'svc2', name: 'Svc2', sellingPrice: 500, costPrice: 200, tracksStock: false }] });
  const r = await createInvoice(pool, { tenantId: T, idempotencyKey: 'svc-gl', actorId: 'manager', dto: base({ items: [{ productId: 'svc2', quantityM2: 2, unitPrice: 500, pricingSource: 'POS' }], payments: [] }) });
  const j = Object.fromEntries((await pool.query(`SELECT account, sum(debit)::int AS d, sum(credit)::int AS c FROM journal_lines WHERE ref_id=$1 GROUP BY account`, [r.invoiceId])).rows.map((x) => [x.account, x]));
  assert.equal(j['5102'].d, 400); assert.equal(j['2105'].c, 400); assert.equal(j['5101'], undefined);
});

test('journal feed: paged by created_at, lines balanced, customer balances readable', async () => {
  const all = await readJournal(pool, T, { limit: 500 });
  assert.ok(all.entries.length >= 5);
  for (const e of all.entries) {
    assert.equal(e.lines.reduce((s, l) => s + l.debit, 0), e.lines.reduce((s, l) => s + l.credit, 0));
    assert.match(e.entryNumber, /^JV-/);
  }
  const first = await readJournal(pool, T, { limit: 2 });
  assert.equal(first.entries.length, 2);
  const rest = await readJournal(pool, T, { after: first.nextAfter, limit: 500 });
  assert.ok(rest.entries.every((e) => e.createdAt >= first.nextAfter)); // '>=' so same-millisecond neighbours are never skipped; clients de-duplicate
  assert.ok(rest.entries.length >= all.entries.length - 2);
  assert.equal((await readJournal(pool, 'nobody-tenant', {})).entries.length, 0);
  const bal = await readCustomerBalances(pool, T);
  assert.ok(bal.find((c) => c.id === 'cr1').currentBalance >= 0);
});

test('invoice feed: header, items and payments for local mirroring; CINV numbers are tenant-wide unique', async () => {
  const feed = await readInvoices(pool, T, { limit: 300 });
  assert.ok(feed.invoices.length >= 5);
  const numbers = feed.invoices.map((i) => i.invoiceNumber);
  assert.equal(new Set(numbers).size, numbers.length);
  assert.ok(numbers.every((n) => /^CINV-\d{4}-\d{6}$/.test(n)));
  for (const inv of feed.invoices) {
    assert.ok(inv.items.length >= 1);
    assert.equal(inv.items.reduce((s, i) => s + i.totalPrice, 0), inv.subtotal);
    assert.equal(inv.payments.reduce((s, p) => s + p.amount, 0), inv.paidAmount);
  }
});
