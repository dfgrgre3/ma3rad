'use strict';

/**
 * Central invoice creation on PostgreSQL.
 *
 * Every state change (stock, special stock, FIFO layers, serials, reservations,
 * numbering, payments, journal) happens inside ONE transaction using atomic
 * conditional UPDATEs (`... WHERE qty >= $n RETURNING`). Zero rows returned
 * == insufficient stock → the whole transaction rolls back.
 * Money is stored as integer minor units (piastres).
 */

const crypto = require('node:crypto');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS products (
  tenant_id TEXT NOT NULL, id TEXT NOT NULL, sku TEXT, name TEXT NOT NULL,
  selling_price BIGINT NOT NULL DEFAULT 0, min_price BIGINT NOT NULL DEFAULT 0, cost_price BIGINT NOT NULL DEFAULT 0,
  tracks_stock BOOLEAN NOT NULL DEFAULT TRUE, track_serials BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE, category_id TEXT, brand_id TEXT,
  PRIMARY KEY (tenant_id, id)
);
CREATE TABLE IF NOT EXISTS tenant_sales_settings (
  tenant_id TEXT PRIMARY KEY, tax_percentage NUMERIC(8,4) NOT NULL DEFAULT 0, discount_threshold_percent NUMERIC(8,4) NOT NULL DEFAULT 10,
  enforce_actor_permissions BOOLEAN NOT NULL DEFAULT FALSE
);
CREATE TABLE IF NOT EXISTS actor_permissions (
  tenant_id TEXT NOT NULL, actor_id TEXT NOT NULL, permission TEXT NOT NULL,
  PRIMARY KEY (tenant_id, actor_id, permission)
);
CREATE TABLE IF NOT EXISTS customer_loyalty (
  tenant_id TEXT NOT NULL, customer_id TEXT NOT NULL, current_points BIGINT NOT NULL DEFAULT 0 CHECK (current_points >= 0),
  total_points_earned BIGINT NOT NULL DEFAULT 0, total_points_redeemed BIGINT NOT NULL DEFAULT 0,
  PRIMARY KEY (tenant_id, customer_id)
);
CREATE TABLE IF NOT EXISTS loyalty_transactions (
  tenant_id TEXT NOT NULL, id UUID NOT NULL, customer_id TEXT NOT NULL, type TEXT NOT NULL, points BIGINT NOT NULL,
  reference_type TEXT, reference_id TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id)
);
CREATE TABLE IF NOT EXISTS promotions (
  tenant_id TEXT NOT NULL, id TEXT NOT NULL, name TEXT, coupon_code TEXT, promotion_type TEXT NOT NULL,
  discount_percentage NUMERIC(8,4) NOT NULL DEFAULT 0, discount_amount BIGINT NOT NULL DEFAULT 0,
  buy_quantity NUMERIC(18,4) NOT NULL DEFAULT 0, get_quantity NUMERIC(18,4) NOT NULL DEFAULT 0,
  min_order_amount BIGINT NOT NULL DEFAULT 0, applies_to TEXT NOT NULL DEFAULT 'ALL',
  starts_at TEXT NOT NULL, ends_at TEXT NOT NULL, usage_limit INT, usage_count INT NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE, max_discount_amount BIGINT, start_time TEXT, end_time TEXT, weekdays TEXT,
  PRIMARY KEY (tenant_id, id)
);
CREATE TABLE IF NOT EXISTS promotion_targets (
  tenant_id TEXT NOT NULL, promotion_id TEXT NOT NULL, target_type TEXT NOT NULL, target_id TEXT NOT NULL,
  PRIMARY KEY (tenant_id, promotion_id, target_type, target_id)
);
CREATE TABLE IF NOT EXISTS promotion_branches (
  tenant_id TEXT NOT NULL, promotion_id TEXT NOT NULL, branch_id TEXT NOT NULL, PRIMARY KEY (tenant_id, promotion_id, branch_id)
);
CREATE TABLE IF NOT EXISTS promotion_customers (
  tenant_id TEXT NOT NULL, promotion_id TEXT NOT NULL, customer_id TEXT NOT NULL, PRIMARY KEY (tenant_id, promotion_id, customer_id)
);
CREATE TABLE IF NOT EXISTS promotion_usage (
  tenant_id TEXT NOT NULL, id UUID NOT NULL, promotion_id TEXT NOT NULL, invoice_id UUID NOT NULL,
  coupon_code TEXT, discount_amount BIGINT NOT NULL, PRIMARY KEY (tenant_id, id)
);
CREATE TABLE IF NOT EXISTS customers (
  tenant_id TEXT NOT NULL, id TEXT NOT NULL, customer_type TEXT, price_list_id TEXT,
  credit_limit BIGINT NOT NULL DEFAULT 0, current_balance BIGINT NOT NULL DEFAULT 0, total_purchases BIGINT NOT NULL DEFAULT 0,
  PRIMARY KEY (tenant_id, id)
);
CREATE TABLE IF NOT EXISTS customer_price_overrides (
  tenant_id TEXT NOT NULL, customer_id TEXT NOT NULL, product_id TEXT NOT NULL, price_m2 BIGINT NOT NULL,
  valid_from TEXT, valid_to TEXT,
  PRIMARY KEY (tenant_id, customer_id, product_id)
);
CREATE TABLE IF NOT EXISTS price_lists (
  tenant_id TEXT NOT NULL, id TEXT NOT NULL, customer_type TEXT, valid_from TEXT, valid_to TEXT,
  is_default BOOLEAN NOT NULL DEFAULT FALSE, is_active BOOLEAN NOT NULL DEFAULT TRUE,
  PRIMARY KEY (tenant_id, id)
);
CREATE TABLE IF NOT EXISTS price_list_items (
  tenant_id TEXT NOT NULL, id TEXT NOT NULL, price_list_id TEXT NOT NULL, product_id TEXT NOT NULL,
  price_m2 BIGINT NOT NULL, price_box BIGINT NOT NULL DEFAULT 0, min_quantity_m2 NUMERIC(18,4) NOT NULL DEFAULT 0,
  PRIMARY KEY (tenant_id, id)
);
CREATE TABLE IF NOT EXISTS warehouse_stock (
  tenant_id TEXT NOT NULL, product_id TEXT NOT NULL, warehouse_id TEXT NOT NULL,
  quantity_m2 NUMERIC(18,4) NOT NULL DEFAULT 0 CHECK (quantity_m2 >= 0),
  reserved_m2 NUMERIC(18,4) NOT NULL DEFAULT 0,
  last_updated TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, product_id, warehouse_id)
);
CREATE TABLE IF NOT EXISTS inventory_special_stocks (
  tenant_id TEXT NOT NULL, id TEXT NOT NULL, status TEXT NOT NULL,
  remaining_quantity_m2 NUMERIC(18,4) NOT NULL CHECK (remaining_quantity_m2 >= 0),
  PRIMARY KEY (tenant_id, id)
);
CREATE TABLE IF NOT EXISTS inventory_fifo_layers (
  tenant_id TEXT NOT NULL, id TEXT NOT NULL, product_id TEXT NOT NULL, warehouse_id TEXT NOT NULL,
  remaining_m2 NUMERIC(18,4) NOT NULL CHECK (remaining_m2 >= 0), unit_cost BIGINT NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id)
);
CREATE TABLE IF NOT EXISTS product_serials (
  tenant_id TEXT NOT NULL, product_id TEXT NOT NULL, serial_number TEXT NOT NULL,
  warehouse_id TEXT, status TEXT NOT NULL DEFAULT 'IN_STOCK', invoice_id TEXT,
  PRIMARY KEY (tenant_id, product_id, serial_number)
);
CREATE TABLE IF NOT EXISTS stock_reservations (
  tenant_id TEXT NOT NULL, id TEXT NOT NULL, product_id TEXT NOT NULL, warehouse_id TEXT NOT NULL,
  quantity_m2 NUMERIC(18,4) NOT NULL, status TEXT NOT NULL DEFAULT 'ACTIVE', invoice_id TEXT,
  PRIMARY KEY (tenant_id, id)
);
CREATE TABLE IF NOT EXISTS sequence_counters (
  tenant_id TEXT NOT NULL, branch_id TEXT NOT NULL, scope TEXT NOT NULL, year INT NOT NULL,
  value BIGINT NOT NULL DEFAULT 0,
  PRIMARY KEY (tenant_id, branch_id, scope, year)
);
CREATE TABLE IF NOT EXISTS sales_invoices (
  tenant_id TEXT NOT NULL, id UUID NOT NULL, branch_id TEXT NOT NULL, year INT NOT NULL,
  invoice_number TEXT NOT NULL, customer_id TEXT, warehouse_id TEXT NOT NULL,
  subtotal BIGINT NOT NULL DEFAULT 0, discount_amount BIGINT NOT NULL DEFAULT 0, tax_percentage NUMERIC(8,4) NOT NULL DEFAULT 0,
  tax_amount BIGINT NOT NULL DEFAULT 0, shipping_cost BIGINT NOT NULL DEFAULT 0, extra_fees BIGINT NOT NULL DEFAULT 0,
  shift_id TEXT, payment_type TEXT, notes TEXT, discount_percentage NUMERIC(8,4) NOT NULL DEFAULT 0, total_cost BIGINT NOT NULL DEFAULT 0,
  total_amount BIGINT NOT NULL, paid_amount BIGINT NOT NULL DEFAULT 0,
  created_by TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id),
  CONSTRAINT sales_invoices_number_uq UNIQUE (tenant_id, branch_id, year, invoice_number)
);
CREATE TABLE IF NOT EXISTS sales_invoice_items (
  tenant_id TEXT NOT NULL, id UUID NOT NULL, invoice_id UUID NOT NULL, product_id TEXT NOT NULL,
  quantity_m2 NUMERIC(18,4) NOT NULL, unit_price BIGINT NOT NULL, total_price BIGINT NOT NULL,
  total_cost BIGINT NOT NULL DEFAULT 0, special_stock_id TEXT,
  sold_by TEXT, boxes_count NUMERIC(18,4) NOT NULL DEFAULT 0, pieces_count INT NOT NULL DEFAULT 0, discount_amount BIGINT NOT NULL DEFAULT 0,
  PRIMARY KEY (tenant_id, id)
);
CREATE TABLE IF NOT EXISTS inventory_transactions (
  tenant_id TEXT NOT NULL, id UUID NOT NULL, transaction_number TEXT NOT NULL, type TEXT NOT NULL,
  product_id TEXT NOT NULL, warehouse_id TEXT NOT NULL, quantity_m2 NUMERIC(18,4) NOT NULL,
  reference_type TEXT, reference_id TEXT, performed_by TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id)
);
CREATE TABLE IF NOT EXISTS sales_payments (
  tenant_id TEXT NOT NULL, id UUID NOT NULL, invoice_id UUID NOT NULL, method TEXT NOT NULL,
  amount BIGINT NOT NULL CHECK (amount > 0), reference TEXT, bank_account_id TEXT, PRIMARY KEY (tenant_id, id)
);
CREATE TABLE IF NOT EXISTS cash_registers (
  tenant_id TEXT NOT NULL, id TEXT NOT NULL, branch_id TEXT, current_balance BIGINT NOT NULL DEFAULT 0,
  PRIMARY KEY (tenant_id, id)
);
CREATE TABLE IF NOT EXISTS cash_shifts (
  tenant_id TEXT NOT NULL, id TEXT NOT NULL, register_id TEXT NOT NULL, branch_id TEXT, status TEXT NOT NULL DEFAULT 'OPEN',
  total_sales_cash BIGINT NOT NULL DEFAULT 0, total_sales_card BIGINT NOT NULL DEFAULT 0, total_sales_transfer BIGINT NOT NULL DEFAULT 0,
  PRIMARY KEY (tenant_id, id)
);
CREATE TABLE IF NOT EXISTS bank_accounts (
  tenant_id TEXT NOT NULL, id TEXT NOT NULL, current_balance BIGINT NOT NULL DEFAULT 0, is_active BOOLEAN NOT NULL DEFAULT TRUE,
  gl_account_code TEXT NOT NULL DEFAULT '1102',
  PRIMARY KEY (tenant_id, id)
);
CREATE TABLE IF NOT EXISTS journal_entries (
  tenant_id TEXT NOT NULL, id UUID NOT NULL, entry_number TEXT NOT NULL, ref_type TEXT NOT NULL, ref_id UUID NOT NULL,
  branch_id TEXT, description TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id), CONSTRAINT journal_entries_number_uq UNIQUE (tenant_id, branch_id, entry_number)
);
CREATE TABLE IF NOT EXISTS journal_lines (
  tenant_id TEXT NOT NULL, id UUID NOT NULL, entry_id UUID, ref_type TEXT NOT NULL, ref_id UUID NOT NULL,
  account TEXT NOT NULL, debit BIGINT NOT NULL DEFAULT 0, credit BIGINT NOT NULL DEFAULT 0,
  PRIMARY KEY (tenant_id, id)
);
CREATE TABLE IF NOT EXISTS idempotency_keys (
  tenant_id TEXT NOT NULL, key TEXT NOT NULL, request_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'DONE', response JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, key)
);
`;

class InvoiceError extends Error {
  constructor(code, message, status = 422) { super(message); this.code = code; this.status = status; }
}

const TABLES = [...SCHEMA.matchAll(/CREATE TABLE IF NOT EXISTS (\w+)/g)].map((m) => m[1]);

/**
 * Creates the schema. `enableRls` (use on Supabase/any PostgREST-exposed database) turns on
 * Row Level Security with NO policies: the anon/publishable key can then read nothing, while the
 * server's direct Postgres role (which bypasses RLS) keeps full access.
 */
async function migrate(pool, { enableRls = false } = {}) {
  await pool.query(SCHEMA);
  if (enableRls) for (const t of TABLES) await pool.query(`ALTER TABLE ${t} ENABLE ROW LEVEL SECURITY`);
}

async function withTx(pool, fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const out = await fn(client);
    await client.query('COMMIT');
    return out;
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch { /* ignore */ }
    throw err;
  } finally { client.release(); }
}

/** Atomic per tenant/branch/year counter — one UPSERT ... RETURNING, no read-then-write. */
async function nextNumber(client, { tenantId, branchId, scope, year }) {
  const { rows } = await client.query(
    `INSERT INTO sequence_counters (tenant_id, branch_id, scope, year, value) VALUES ($1,$2,$3,$4,1)
     ON CONFLICT (tenant_id, branch_id, scope, year) DO UPDATE SET value = sequence_counters.value + 1
     RETURNING value`,
    [tenantId, branchId, scope, year]);
  return `${scope}-${year}-${String(rows[0].value).padStart(6, '0')}`;
}

function insufficient(what) { return new InvoiceError('INSUFFICIENT_STOCK', `الكمية غير كافية: ${what}`, 409); }

function hashRequest(body) {
  return crypto.createHash('sha256').update(JSON.stringify(body)).digest('hex');
}

function validate(dto) {
  if (!dto || typeof dto !== 'object') throw new InvoiceError('BAD_REQUEST', 'طلب غير صالح', 400);
  for (const k of ['discountApprovalId', 'orderId', 'quotationId']) {
    if (dto[k]) throw new InvoiceError('UNSUPPORTED_FEATURE', `الميزة ${k} غير مدعومة في الفواتير المركزية بعد`, 422);
  }
  if (!dto.warehouseId || !dto.branchId) throw new InvoiceError('BAD_REQUEST', 'المخزن والفرع مطلوبان', 400);
  if (!Array.isArray(dto.items) || !dto.items.length) throw new InvoiceError('BAD_REQUEST', 'الفاتورة بلا أصناف', 400);
  for (const it of dto.items) {
    if (!it.productId || !(Number(it.quantityM2) > 0) || !Number.isInteger(it.unitPrice) || it.unitPrice < 0
      || (it.discountAmount != null && (!Number.isInteger(it.discountAmount) || it.discountAmount < 0))) {
      throw new InvoiceError('BAD_REQUEST', 'بيانات صنف غير صالحة (unitPrice بالقروش كعدد صحيح)', 400);
    }
  }
}

/** Consume FIFO layers oldest-first with conditional updates; returns total cost (minor units). */
async function consumeFifo(client, tenantId, item, warehouseId) {
  let need = Number(item.quantityM2); let cost = 0;
  const { rows: layers } = await client.query(
    `SELECT id, remaining_m2, unit_cost FROM inventory_fifo_layers
     WHERE tenant_id=$1 AND product_id=$2 AND warehouse_id=$3 AND remaining_m2 > 0
     ORDER BY received_at, id FOR UPDATE`, [tenantId, item.productId, warehouseId]);
  for (const layer of layers) {
    if (need <= 0) break;
    const take = Math.min(need, Number(layer.remaining_m2));
    const r = await client.query(
      `UPDATE inventory_fifo_layers SET remaining_m2 = remaining_m2 - $1
       WHERE tenant_id=$2 AND id=$3 AND remaining_m2 >= $1 RETURNING id`, [take, tenantId, layer.id]);
    if (!r.rowCount) throw insufficient(`طبقة FIFO للصنف ${item.productId}`);
    cost += Math.round(take * Number(layer.unit_cost)); need -= take;
  }
  if (need > 1e-9) throw insufficient(`طبقات FIFO للصنف ${item.productId}`);
  return cost;
}


/**
 * Server port of PricingService.getEffectivePrice (all prices in minor units, per base unit):
 * customer override > customer's assigned list > list for customer type > default list > base.
 */
async function effectivePrice(client, tenantId, productId, customerId, qty, basePrice) {
  const today = new Date().toISOString().slice(0, 10);
  const dateOk = (a) => `(${a}.valid_from IS NULL OR ${a}.valid_from <= $3) AND (${a}.valid_to IS NULL OR ${a}.valid_to >= $3)`;
  const listSql = (extraJoin, extraWhere, order) =>
    `SELECT i.price_m2, i.price_box FROM price_list_items i JOIN price_lists pl ON pl.tenant_id=i.tenant_id AND pl.id=i.price_list_id ${extraJoin}
     WHERE i.tenant_id=$1 AND i.product_id=$2 AND pl.is_active = TRUE AND ${dateOk('pl')} AND i.min_quantity_m2 <= $4 ${extraWhere}
     ORDER BY ${order} LIMIT 1`;
  if (customerId) {
    const ov = await client.query(
      `SELECT price_m2 FROM customer_price_overrides o WHERE o.tenant_id=$1 AND o.product_id=$2 AND o.customer_id=$4 AND ${dateOk('o')}`,
      [tenantId, productId, today, customerId]);
    if (ov.rows.length && Number(ov.rows[0].price_m2) > 0) return { priceM2: Number(ov.rows[0].price_m2), priceBox: 0 };
    const assigned = await client.query(
      listSql('JOIN customers c ON c.tenant_id=pl.tenant_id AND c.price_list_id=pl.id', 'AND c.id=$5', 'i.min_quantity_m2 DESC, i.price_m2 ASC'),
      [tenantId, productId, today, qty, customerId]);
    if (assigned.rows.length && Number(assigned.rows[0].price_m2) > 0) {
      return { priceM2: Number(assigned.rows[0].price_m2), priceBox: Number(assigned.rows[0].price_box) || 0 };
    }
    const ct = await client.query(`SELECT customer_type FROM customers WHERE tenant_id=$1 AND id=$2`, [tenantId, customerId]);
    const type = ct.rows[0]?.customer_type === 'ENGINEER' ? 'CONTRACTOR' : ct.rows[0]?.customer_type;
    if (type) {
      const byType = await client.query(listSql('', 'AND pl.customer_type=$5', 'i.min_quantity_m2 DESC, i.price_m2 ASC'),
        [tenantId, productId, today, qty, type]);
      if (byType.rows.length) return { priceM2: Number(byType.rows[0].price_m2), priceBox: Number(byType.rows[0].price_box) || 0 };
    }
  }
  const def = await client.query(listSql('', 'AND pl.is_default = TRUE', 'i.min_quantity_m2 DESC'), [tenantId, productId, today, qty]);
  if (def.rows.length) return { priceM2: Number(def.rows[0].price_m2), priceBox: Number(def.rows[0].price_box) || 0 };
  return { priceM2: basePrice, priceBox: 0 };
}

/** The unit price (per base unit) the cashier is allowed to charge for this line without override rights. */
async function approvedUnitPrice(client, tenantId, item, customerId, basePrice) {
  if (item.pricingSource !== 'POS') return [basePrice];
  const eff = await effectivePrice(client, tenantId, item.productId, customerId, Number(item.quantityM2), basePrice);
  const allowed = [eff.priceM2];
  if (String(item.sellUnit || '').toUpperCase() === 'BOX' && eff.priceBox > 0 && Number(item.unitsPerSellUnit) > 0) {
    allowed.push(Math.round(eff.priceBox / Number(item.unitsPerSellUnit)));
  }
  return allowed;
}

/** Server port of PricingService.evaluatePromotions for a claimed promotion. Amounts in minor units. */
async function evaluatePromotion(client, tenantId, { promotionId, couponCode }, cart, ctx) {
  const today = new Date().toISOString().slice(0, 10);
  const { rows } = await client.query(
    `SELECT * FROM promotions WHERE tenant_id=$1 AND id=$2 AND is_active = TRUE AND starts_at <= $3 AND ends_at >= $3
       AND (usage_limit IS NULL OR usage_limit = 0 OR usage_count < usage_limit)`,
    [tenantId, promotionId, today]);
  const promo = rows[0];
  if (!promo) return null;
  const orderTotal = cart.reduce((s, i) => s + i.amount, 0);
  if (Number(promo.min_order_amount) > 0 && Number(promo.min_order_amount) > orderTotal) return null;
  if (promo.coupon_code && String(promo.coupon_code).toUpperCase() !== String(couponCode || '').trim().toUpperCase()) return null;

  const br = await client.query(`SELECT branch_id FROM promotion_branches WHERE tenant_id=$1 AND promotion_id=$2`, [tenantId, promotionId]);
  if (br.rows.length && !br.rows.some((r) => r.branch_id === ctx.branchId)) return null;
  const cu = await client.query(`SELECT customer_id FROM promotion_customers WHERE tenant_id=$1 AND promotion_id=$2`, [tenantId, promotionId]);
  if (cu.rows.length && !cu.rows.some((r) => r.customer_id === ctx.customerId)) return null;
  const now = ctx.now || new Date();
  if (promo.weekdays) {
    const days = String(promo.weekdays).split(',').filter((d) => d !== '').map(Number);
    if (days.length && !days.includes(now.getDay())) return null;
  }
  if (promo.start_time && promo.end_time) {
    const minutes = now.getHours() * 60 + now.getMinutes();
    const toMin = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
    const from = toMin(promo.start_time); const to = toMin(promo.end_time);
    const inside = from <= to ? minutes >= from && minutes <= to : minutes >= from || minutes <= to;
    if (!inside) return null;
  }

  let scoped = cart;
  if (promo.applies_to !== 'ALL') {
    const type = promo.applies_to === 'PRODUCTS' ? 'PRODUCT' : promo.applies_to === 'CATEGORIES' ? 'CATEGORY' : 'BRAND';
    const t = await client.query(`SELECT target_id FROM promotion_targets WHERE tenant_id=$1 AND promotion_id=$2 AND target_type=$3`, [tenantId, promotionId, type]);
    const set = new Set(t.rows.map((r) => r.target_id));
    scoped = set.size ? cart.filter((i) => set.has(type === 'PRODUCT' ? i.productId : type === 'CATEGORY' ? String(i.categoryId || '') : String(i.brandId || ''))) : [];
  }
  if (!scoped.length) return null;

  const subtotal = scoped.reduce((s, i) => s + i.amount, 0);
  let discount = 0;
  switch (promo.promotion_type) {
    case 'PERCENTAGE': discount = subtotal * Number(promo.discount_percentage || 0) / 100; break;
    case 'FIXED_AMOUNT': discount = Number(promo.discount_amount) || 0; break;
    case 'BUY_X_GET_Y': {
      const buy = Number(promo.buy_quantity || 0); const get = Number(promo.get_quantity || 0);
      if (buy > 0 && get > 0) {
        let freeQty = Math.floor(scoped.reduce((s, i) => s + i.qty, 0) / (buy + get)) * get;
        for (const i of [...scoped].sort((a, b) => a.unitPrice - b.unitPrice)) {
          const free = Math.min(Math.max(0, i.qty), freeQty);
          discount += free * i.unitPrice; freeQty -= free;
          if (freeQty <= 0) break;
        }
      }
      break;
    }
    case 'BUNDLE_PRICE': {
      const bq = Number(promo.buy_quantity || 0); const tq = scoped.reduce((s, i) => s + i.qty, 0);
      if (bq > 0 && tq >= bq) discount = Math.max(0, subtotal / tq * bq - (Number(promo.discount_amount) || 0)) * Math.floor(tq / bq);
      break;
    }
    default: break;
  }
  discount = Math.min(subtotal, Math.max(0, discount));
  if (promo.max_discount_amount != null && Number(promo.max_discount_amount) >= 0) discount = Math.min(discount, Number(promo.max_discount_amount));
  return discount > 0 ? { promotionId: promo.id, discountAmount: Math.round(discount) } : null;
}

class RetryClaim extends Error {}

async function createInvoice(pool, args) {
  try { return await createInvoiceOnce(pool, args); } catch (err) {
    if (err instanceof RetryClaim) return createInvoiceOnce(pool, args);
    throw err;
  }
}

/** Permission codes the server evaluates per acting user (same codes as the desktop permission matrix). */
const PERM = { create: 'ui.sales.invoices.create', approve: 'ui.sales.invoices.approve', credit: 'ui.sales.invoices.credit', tax: 'sales.tax.override' };

async function createInvoiceOnce(pool, { tenantId, actorId, idempotencyKey, dto, canOverridePrice: keyCanOverride = false }) {
  if (!idempotencyKey) throw new InvoiceError('IDEMPOTENCY_KEY_REQUIRED', 'Idempotency-Key مطلوب', 400);
  validate(dto);
  const reqHash = hashRequest(dto);

  return withTx(pool, async (client) => {
    // 1) Idempotency: claim the key atomically; a concurrent duplicate blocks on the PK until we commit.
    const existing = await client.query(
      `SELECT request_hash, response FROM idempotency_keys WHERE tenant_id=$1 AND key=$2`, [tenantId, idempotencyKey]);
    if (existing.rows.length) {
      if (existing.rows[0].request_hash !== reqHash) {
        throw new InvoiceError('IDEMPOTENCY_KEY_REUSED', 'Idempotency-Key استُخدم مع طلب مختلف', 422);
      }
      return { replayed: true, ...existing.rows[0].response };
    }
    try {
      await client.query(
        `INSERT INTO idempotency_keys (tenant_id, key, request_hash, status) VALUES ($1,$2,$3,'PENDING')`,
        [tenantId, idempotencyKey, reqHash]);
    } catch (err) {
      // A concurrent request holds the same key: the PK blocked us until it finished. Retry → replay.
      if (err?.code === '23505') throw new RetryClaim();
      throw err;
    }

    // ── Authorization: API-key scope is the ceiling; once enforced, the acting user's own permissions decide ──
    const cfg0 = (await client.query(`SELECT enforce_actor_permissions FROM tenant_sales_settings WHERE tenant_id=$1`, [tenantId])).rows[0];
    const enforced = !!cfg0?.enforce_actor_permissions;
    let actorHas = () => true;
    if (enforced) {
      if (!actorId) throw new InvoiceError('ACTOR_REQUIRED', 'تحديد المستخدم مطلوب', 403);
      const pr0 = await client.query(`SELECT permission FROM actor_permissions WHERE tenant_id=$1 AND actor_id=$2`, [tenantId, actorId]);
      const set = new Set(pr0.rows.map((r) => r.permission));
      actorHas = (code) => set.has(code);
      if (!actorHas(PERM.create)) throw new InvoiceError('FORBIDDEN', 'لا تملك صلاحية إنشاء فواتير المبيعات', 403);
    }
    const canOverridePrice = keyCanOverride && actorHas(PERM.approve);
    const canTaxOverride = keyCanOverride && (enforced ? actorHas(PERM.tax) || actorHas(PERM.approve) : true);

    const year = new Date().getFullYear();
    const invoiceId = crypto.randomUUID();            // full UUID, never truncated
    const invoiceNumber = await nextNumber(client, { tenantId, branchId: '*', scope: 'CINV', year });
    let subtotal = 0; let grossTotal = 0; let costTotal = 0; let serviceCostTotal = 0; const promoCart = [];
    const itemRows = [];

    for (const item of dto.items) {
      const qty = Number(item.quantityM2);
      const discount = item.discountAmount || 0;
      const lineTotal = Math.round(qty * item.unitPrice) - discount;
      if (lineTotal < 0) throw new InvoiceError('BAD_REQUEST', 'خصم السطر أكبر من قيمته', 400);

      // Server-side pricing authority: the client's price is never trusted on its own.
      const pr = await client.query(
        `SELECT name, selling_price, min_price, cost_price, tracks_stock, track_serials, category_id, brand_id FROM products
         WHERE tenant_id=$1 AND id=$2 AND is_active = TRUE`, [tenantId, item.productId]);
      if (!pr.rows.length) throw new InvoiceError('PRODUCT_NOT_FOUND', `الصنف ${item.productId} غير موجود أو غير نشط`, 422);
      const prod = pr.rows[0];
      const listPrice = Number(prod.selling_price); const costPrice = Number(prod.cost_price);
      if (!canOverridePrice) {
        const approved = await approvedUnitPrice(client, tenantId, item, dto.customerId, listPrice);
        if (!approved.some((a) => Math.abs(a - item.unitPrice) <= 1)) throw new InvoiceError('PRICE_MISMATCH', `سعر الصنف «${prod.name}» لا يطابق السعر المعتمد`, 422);
        if (item.pricingSource === 'ORDER' || item.pricingSource === 'QUOTATION') {
          throw new InvoiceError('PRICE_SOURCE_UNVERIFIED', 'الأسعار المتفق عليها تتطلب صلاحية تعديل الأسعار', 403);
        }
      }
      if (qty > 0 && lineTotal < Math.round(qty * costPrice) && !(canOverridePrice && dto.allowBelowCost)) {
        throw new InvoiceError('PRICE_BELOW_COST', `سعر «${prod.name}» أقل من التكلفة`, 422);
      }
      grossTotal += Math.round(qty * item.unitPrice);
      promoCart.push({ productId: item.productId, categoryId: prod.category_id, brandId: prod.brand_id, qty, unitPrice: item.unitPrice, amount: Math.round(qty * item.unitPrice) });
      if (prod.track_serials && !(item.serialNumbers || []).length) {
        throw new InvoiceError('SERIAL_REQUIRED', `الصنف «${prod.name}» يتطلب أرقاماً تسلسلية`, 422);
      }
      subtotal += lineTotal;
      let lineCost = Math.round(qty * costPrice);

      if (!prod.tracks_stock) {
        // service / non-stock line: no stock, FIFO or serial movement
      } else if (item.specialStockId) {
        const r = await client.query(
          `UPDATE inventory_special_stocks SET remaining_quantity_m2 = remaining_quantity_m2 - $1
           WHERE tenant_id=$2 AND id=$3 AND status='DOWNGRADED_SALE' AND remaining_quantity_m2 >= $1
           RETURNING remaining_quantity_m2`, [qty, tenantId, item.specialStockId]);
        if (!r.rowCount) throw insufficient(`سجل البيع المخفض ${item.specialStockId}`);
      } else {
        const r = await client.query(
          `UPDATE warehouse_stock SET quantity_m2 = quantity_m2 - $1, last_updated = now()
           WHERE tenant_id=$2 AND product_id=$3 AND warehouse_id=$4
             AND (quantity_m2 - reserved_m2) >= $1 RETURNING quantity_m2`,
          [qty, tenantId, item.productId, dto.warehouseId]);
        if (!r.rowCount) throw insufficient(`الصنف ${item.productId}`);
        if (dto.costingMethod === 'FIFO') lineCost = await consumeFifo(client, tenantId, item, dto.warehouseId);
      }

      for (const serial of (prod.tracks_stock ? item.serialNumbers || [] : [])) {
        const s = await client.query(
          `UPDATE product_serials SET status='SOLD', invoice_id=$1
           WHERE tenant_id=$2 AND product_id=$3 AND serial_number=$4 AND status='IN_STOCK' AND warehouse_id=$5
           RETURNING serial_number`, [invoiceId, tenantId, item.productId, serial, dto.warehouseId]);
        if (!s.rowCount) throw new InvoiceError('SERIAL_UNAVAILABLE', `الرقم التسلسلي ${serial} غير متاح`, 409);
      }
      if (item.reservationId) {
        const rv = await client.query(
          `UPDATE stock_reservations SET status='FULFILLED', invoice_id=$1
           WHERE tenant_id=$2 AND id=$3 AND status='ACTIVE' RETURNING id`, [invoiceId, tenantId, item.reservationId]);
        if (!rv.rowCount) throw new InvoiceError('RESERVATION_UNAVAILABLE', 'الحجز غير فعال', 409);
        await client.query(
          `UPDATE warehouse_stock SET reserved_m2 = GREATEST(reserved_m2 - $1, 0)
           WHERE tenant_id=$2 AND product_id=$3 AND warehouse_id=$4`, [qty, tenantId, item.productId, dto.warehouseId]);
      }

      if (prod.tracks_stock) costTotal += lineCost; else serviceCostTotal += lineCost;
      const itemId = crypto.randomUUID();
      itemRows.push({ id: itemId, productId: item.productId, quantityM2: qty, totalPrice: lineTotal });
      await client.query(
        `INSERT INTO sales_invoice_items (tenant_id,id,invoice_id,product_id,quantity_m2,unit_price,total_price,total_cost,special_stock_id,sold_by,boxes_count,pieces_count,discount_amount)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
        [tenantId, itemId, invoiceId, item.productId, qty, item.unitPrice, lineTotal, lineCost, item.specialStockId || null,
          String(item.sellUnit || 'M2').toUpperCase(), Number(item.boxesCount) || 0, Math.max(0, Math.round(Number(item.piecesCount) || 0)), discount]);
      await client.query(
        `INSERT INTO inventory_transactions (tenant_id,id,transaction_number,type,product_id,warehouse_id,quantity_m2,reference_type,reference_id,performed_by)
         VALUES ($1,$2,$3,'SALE',$4,$5,$6,$7,$8,$9)`,
        [tenantId, crypto.randomUUID(), await nextNumber(client, { tenantId, branchId: dto.branchId, scope: 'TX-SALE', year }),
          item.productId, dto.warehouseId, -qty, item.specialStockId ? 'SPECIAL_STOCK_SALE' : 'INVOICE', invoiceId, actorId || null]);
    }

    // ── Totals (server-authoritative; mirrors computeSaleTotals) ──
    const money = (v, label) => {
      if (v == null) return 0;
      if (!Number.isInteger(v) || v < 0) throw new InvoiceError('BAD_REQUEST', `${label} غير صالح`, 400);
      return v;
    };
    const headerDiscount = money(dto.discountAmount, 'الخصم');
    const shipping = money(dto.shippingCost, 'الشحن');
    const extraFees = money(dto.extraFees, 'الرسوم الإضافية');
    if (headerDiscount > subtotal) throw new InvoiceError('BAD_REQUEST', 'الخصم أكبر من الإجمالي', 400);

    // Promotion & loyalty discounts are part of the header discount but are program-governed, not manual.
    let programDiscount = 0; let promoToUse = null;
    if (dto.promotionUsage) {
      const claim = dto.promotionUsage;
      if (!Number.isInteger(claim.discountAmount) || claim.discountAmount < 0) throw new InvoiceError('BAD_REQUEST', 'قيمة العرض غير صالحة (بالقروش كعدد صحيح)', 400);
      const evald = await evaluatePromotion(client, tenantId, claim, promoCart, { branchId: dto.branchId, customerId: dto.customerId });
      if (!evald || Math.abs(evald.discountAmount - claim.discountAmount) > 1) {
        throw new InvoiceError('PROMOTION_INVALID', 'العرض الترويجي غير مؤهل أو قيمة الخصم لا تطابق شروطه', 422);
      }
      programDiscount += evald.discountAmount; promoToUse = { ...claim, discountAmount: evald.discountAmount };
    }
    let loyaltyPoints = 0;
    if (dto.loyaltyRedemption) {
      const { points, discountAmount: lda } = dto.loyaltyRedemption;
      if (!Number.isSafeInteger(points) || points <= 0 || points > 1_000_000_000 || lda !== points * 100 || !dto.customerId) {
        throw new InvoiceError('LOYALTY_INVALID', 'بيانات استبدال نقاط الولاء غير صحيحة', 422);
      }
      loyaltyPoints = points; programDiscount += lda;
    }
    if (headerDiscount < programDiscount) {
      throw new InvoiceError('DISCOUNT_INCONSISTENT', 'الخصم الإجمالي أقل من خصم العروض والولاء المعلن', 422);
    }

    const cfgRow = (await client.query(`SELECT tax_percentage, discount_threshold_percent FROM tenant_sales_settings WHERE tenant_id=$1`, [tenantId])).rows[0];
    const configuredTax = Number(cfgRow?.tax_percentage ?? 0);
    const threshold = Number(cfgRow?.discount_threshold_percent ?? 10);
    const taxPercentage = dto.taxPercentage ?? configuredTax;
    if (Math.abs(taxPercentage - configuredTax) > 0.0001 && !canTaxOverride) {
      throw new InvoiceError('TAX_OVERRIDE_NOT_ALLOWED', 'لا تملك صلاحية تعديل نسبة الضريبة', 403);
    }
    // Total discount (line + header) beyond the policy threshold needs override rights.
    const totalDiscount = (grossTotal - subtotal) + headerDiscount - programDiscount;
    if (grossTotal > 0 && (totalDiscount * 100) / grossTotal > threshold + 1e-9 && !canOverridePrice) {
      throw new InvoiceError('DISCOUNT_NOT_ALLOWED', `الخصم يتجاوز الحد المسموح (${threshold}%) ويتطلب اعتماداً`, 403);
    }
    const taxAmount = Math.round(Math.max(0, subtotal - headerDiscount) * taxPercentage / 100);
    const total = subtotal - headerDiscount + taxAmount + shipping + extraFees;

    // Tender payments: CREDIT legs are the receivable, not tender. Overpayment is change due (capped at the total).
    const TENDER_ACCOUNTS = { CASH: '1101', CARD: '1102', BANK_TRANSFER: null, CHEQUE: '1105', WALLET: '1107', ONLINE: '1106' };
    const tender = (dto.payments || []).filter((p) => p.method !== 'CREDIT');
    if (!tender.every((p) => Number.isInteger(p.amount) && p.amount > 0 && p.method in TENDER_ACCOUNTS)) {
      throw new InvoiceError('BAD_PAYMENT', 'مبالغ الدفع غير صالحة', 400);
    }
    const payments = [];
    let room = total;
    for (const p of tender) {
      if (room <= 0) break;
      const amt = Math.min(p.amount, room);
      payments.push({ ...p, amount: amt }); room -= amt;
    }
    const paid = payments.reduce((s, p) => s + p.amount, 0);
    const changeDue = tender.reduce((s, p) => s + p.amount, 0) - paid;
    const cashPaid = payments.filter((p) => p.method === 'CASH').reduce((s, p) => s + p.amount, 0);
    const cardPaid = payments.filter((p) => p.method === 'CARD').reduce((s, p) => s + p.amount, 0);
    const transferPaid = payments.filter((p) => p.method === 'BANK_TRANSFER' || p.method === 'CHEQUE').reduce((s, p) => s + p.amount, 0);

    await client.query(
      `INSERT INTO sales_invoices (tenant_id,id,branch_id,year,invoice_number,customer_id,warehouse_id,subtotal,discount_amount,tax_percentage,tax_amount,shipping_cost,extra_fees,total_amount,paid_amount,created_by,shift_id,payment_type,notes,discount_percentage,total_cost)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21)`,
      [tenantId, invoiceId, dto.branchId, year, invoiceNumber, dto.customerId || null, dto.warehouseId,
        subtotal, headerDiscount, taxPercentage, taxAmount, shipping, extraFees, total, paid, actorId || null,
        dto.shiftId || null, String(dto.paymentType || (paid >= total ? 'CASH' : paid > 0 ? 'MIXED' : 'CREDIT')), dto.notes || null,
        Number(dto.discountPercentage) || 0, costTotal + serviceCostTotal]);
    if (promoToUse) {
      const u = await client.query(
        `UPDATE promotions SET usage_count = usage_count + 1
         WHERE tenant_id=$1 AND id=$2 AND (usage_limit IS NULL OR usage_limit = 0 OR usage_count < usage_limit) RETURNING usage_count`,
        [tenantId, promoToUse.promotionId]);
      if (!u.rowCount) throw new InvoiceError('PROMOTION_INVALID', 'تجاوز العرض حد الاستخدام', 409);
      await client.query(`INSERT INTO promotion_usage (tenant_id,id,promotion_id,invoice_id,coupon_code,discount_amount) VALUES ($1,$2,$3,$4,$5,$6)`,
        [tenantId, crypto.randomUUID(), promoToUse.promotionId, invoiceId, promoToUse.couponCode || null, promoToUse.discountAmount]);
    }
    if (loyaltyPoints) {
      const l = await client.query(
        `UPDATE customer_loyalty SET current_points = current_points - $1, total_points_redeemed = total_points_redeemed + $1
         WHERE tenant_id=$2 AND customer_id=$3 AND current_points >= $1 RETURNING current_points`, [loyaltyPoints, tenantId, dto.customerId]);
      if (!l.rowCount) throw new InvoiceError('LOYALTY_INSUFFICIENT', 'رصيد نقاط الولاء غير كافٍ', 409);
      await client.query(`INSERT INTO loyalty_transactions (tenant_id,id,customer_id,type,points,reference_type,reference_id) VALUES ($1,$2,$3,'REDEEM',$4,'SALES_INVOICE',$5)`,
        [tenantId, crypto.randomUUID(), dto.customerId, -loyaltyPoints, invoiceId]);
    }
    // Earn 1 point per 10 currency units of the final total, for enrolled customers.
    const earned = dto.customerId ? Math.floor(total / 1000) : 0;
    if (earned > 0) {
      const e = await client.query(
        `UPDATE customer_loyalty SET current_points = current_points + $1, total_points_earned = total_points_earned + $1
         WHERE tenant_id=$2 AND customer_id=$3 RETURNING current_points`, [earned, tenantId, dto.customerId]);
      if (e.rowCount) await client.query(`INSERT INTO loyalty_transactions (tenant_id,id,customer_id,type,points,reference_type,reference_id) VALUES ($1,$2,$3,'EARN',$4,'SALES_INVOICE',$5)`,
        [tenantId, crypto.randomUUID(), dto.customerId, earned, invoiceId]);
    }
    // Customer ledger. Credit limit is enforced atomically in the UPDATE itself (no read-then-write race).
    const remaining = total - paid;
    if (remaining > 0 && !actorHas(PERM.credit)) throw new InvoiceError('CREDIT_NOT_ALLOWED', 'لا تملك صلاحية البيع الآجل', 403);
    if (remaining > 0 && !dto.customerId) throw new InvoiceError('CUSTOMER_REQUIRED', 'البيع الآجل يتطلب عميلاً', 422);
    if (dto.customerId) {
      const cu = await client.query(
        `UPDATE customers SET total_purchases = total_purchases + $1, current_balance = current_balance + $2
         WHERE tenant_id=$3 AND id=$4 AND ($2 = 0 OR credit_limit = 0 OR current_balance + $2 <= credit_limit OR $5::boolean)
         RETURNING current_balance`, [total, remaining, tenantId, dto.customerId, !!canOverridePrice]);
      if (!cu.rowCount) {
        const exists = await client.query(`SELECT credit_limit, current_balance FROM customers WHERE tenant_id=$1 AND id=$2`, [tenantId, dto.customerId]);
        if (exists.rows.length) {
          throw new InvoiceError('CREDIT_LIMIT_EXCEEDED',
            `تجاوز حد الائتمان: الرصيد ${Number(exists.rows[0].current_balance)} + الآجل ${remaining} يتجاوز الحد ${Number(exists.rows[0].credit_limit)}`, 422);
        }
        if (remaining > 0) throw new InvoiceError('CUSTOMER_NOT_FOUND', 'العميل المحدد غير موجود', 422);
      }
    }
    // Treasury: shift & register & bank balances move atomically with the invoice.
    if (cashPaid > 0 && !dto.shiftId) throw new InvoiceError('SHIFT_REQUIRED', 'الدفع النقدي يتطلب وردية مفتوحة', 422);
    if (dto.shiftId && (cashPaid + cardPaid + transferPaid) > 0) {
      const sh = await client.query(
        `UPDATE cash_shifts SET total_sales_cash = total_sales_cash + $1, total_sales_card = total_sales_card + $2, total_sales_transfer = total_sales_transfer + $3
         WHERE tenant_id=$4 AND id=$5 AND status='OPEN' RETURNING register_id`, [cashPaid, cardPaid, transferPaid, tenantId, dto.shiftId]);
      if (!sh.rowCount) throw new InvoiceError('SHIFT_CLOSED', 'الوردية غير موجودة أو مغلقة', 422);
      if (cashPaid > 0) {
        const rg = await client.query(`UPDATE cash_registers SET current_balance = current_balance + $1 WHERE tenant_id=$2 AND id=$3 RETURNING id`,
          [cashPaid, tenantId, sh.rows[0].register_id]);
        if (!rg.rowCount) throw new InvoiceError('REGISTER_NOT_FOUND', 'الخزينة غير موجودة', 422);
      }
    }
    const tenderLines = new Map();
    for (const p of payments) {
      let glCode = TENDER_ACCOUNTS[p.method];
      if (p.method === 'BANK_TRANSFER') {
        if (!p.bankAccountId) throw new InvoiceError('BANK_ACCOUNT_REQUIRED', 'التحويل البنكي يتطلب حساباً بنكياً', 422);
        const bk = await client.query(`UPDATE bank_accounts SET current_balance = current_balance + $1 WHERE tenant_id=$2 AND id=$3 AND is_active = TRUE RETURNING gl_account_code`,
          [p.amount, tenantId, p.bankAccountId]);
        if (!bk.rowCount) throw new InvoiceError('BANK_ACCOUNT_NOT_FOUND', 'الحساب البنكي غير موجود أو غير نشط', 422);
        glCode = bk.rows[0].gl_account_code;
      }
      tenderLines.set(glCode, (tenderLines.get(glCode) || 0) + p.amount);
      await client.query(`INSERT INTO sales_payments (tenant_id,id,invoice_id,method,amount,reference,bank_account_id) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [tenantId, crypto.randomUUID(), invoiceId, p.method, p.amount, p.reference || null, p.bankAccountId || null]);
    }

    // Journal entry in the same transaction, using the same chart-of-accounts codes as the desktop ledger.
    const lines = [];
    for (const [code, amount] of tenderLines) lines.push([code, amount, 0]);
    if (total - paid) lines.push(['1103', total - paid, 0]);                    // customer receivable
    lines.push(['4101', 0, subtotal - headerDiscount]);                         // net sales revenue
    if (shipping) lines.push(['4102', 0, shipping]);
    if (extraFees) lines.push(['4103', 0, extraFees]);
    if (taxAmount) lines.push(['2102', 0, taxAmount]);                          // output tax
    if (costTotal) { lines.push(['5101', costTotal, 0]); lines.push(['1104', 0, costTotal]); }          // COGS / inventory
    if (serviceCostTotal) { lines.push(['5102', serviceCostTotal, 0]); lines.push(['2105', 0, serviceCostTotal]); } // service cost / accrual
    const dr = lines.reduce((x, l) => x + l[1], 0); const cr = lines.reduce((x, l) => x + l[2], 0);
    if (dr !== cr) throw new InvoiceError('LEDGER_UNBALANCED', `القيد غير متوازن (${dr} ≠ ${cr})`, 500);
    const entryId = crypto.randomUUID();
    await client.query(`INSERT INTO journal_entries (tenant_id,id,entry_number,ref_type,ref_id,branch_id,description) VALUES ($1,$2,$3,'INVOICE',$4,$5,$6)`,
      [tenantId, entryId, await nextNumber(client, { tenantId, branchId: dto.branchId, scope: 'JV', year }), invoiceId, dto.branchId, `فاتورة مبيعات ${invoiceNumber}`]);
    for (const [account, debit, credit] of lines) {
      await client.query(`INSERT INTO journal_lines (tenant_id,id,entry_id,ref_type,ref_id,account,debit,credit) VALUES ($1,$2,$3,'INVOICE',$4,$5,$6,$7)`,
        [tenantId, crypto.randomUUID(), entryId, invoiceId, account, debit, credit]);
    }

    const response = { invoiceId, invoiceNumber, subtotal, discountAmount: headerDiscount, taxAmount, shippingCost: shipping, extraFees, totalAmount: total, paidAmount: paid, changeDue, items: itemRows };
    await client.query(`UPDATE idempotency_keys SET status='DONE', response=$3 WHERE tenant_id=$1 AND key=$2`,
      [tenantId, idempotencyKey, JSON.stringify(response)]);
    return { replayed: false, ...response };
  });
}

module.exports = { SCHEMA, migrate, createInvoice, nextNumber, InvoiceError, withTx };

/** Initial/refresh load of balances from a desktop device. Idempotent upsert; skips rows when `overwrite` is false and the row exists. */
async function importStock(pool, tenantId, { settings = null, cashRegisters = [], cashShifts = [], bankAccounts = [], actorPermissions = [], loyalty = [], promotions = [], products = [], customers = [], customerPriceOverrides = [], priceLists = [], priceListItems = [], stock = [], specialStocks = [], fifoLayers = [], serials = [] }, { overwrite = false } = {}) {
  return withTx(pool, async (client) => {
    let n = 0;
    if (settings) {
      await client.query(`INSERT INTO tenant_sales_settings (tenant_id,tax_percentage,discount_threshold_percent,enforce_actor_permissions) VALUES ($1,$2,$3,$4)
        ON CONFLICT (tenant_id) DO UPDATE SET tax_percentage=EXCLUDED.tax_percentage, discount_threshold_percent=EXCLUDED.discount_threshold_percent,
          enforce_actor_permissions=EXCLUDED.enforce_actor_permissions`,
      [tenantId, Number(settings.taxPercentage) || 0, settings.discountThresholdPercent ?? 10, settings.enforceActorPermissions === true]); n++;
    }
    for (const r of cashRegisters) { // balances are owned by the server after first load
      await client.query(`INSERT INTO cash_registers (tenant_id,id,branch_id,current_balance) VALUES ($1,$2,$3,$4) ON CONFLICT (tenant_id,id) DO NOTHING`,
        [tenantId, r.id, r.branchId || null, Math.round(r.currentBalance) || 0]); n++;
    }
    for (const sh of cashShifts) { // totals owned by the server; the status follows the source so a closed shift stops accepting sales
      await client.query(`INSERT INTO cash_shifts (tenant_id,id,register_id,branch_id,status,total_sales_cash,total_sales_card,total_sales_transfer) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
        ON CONFLICT (tenant_id,id) DO UPDATE SET status=EXCLUDED.status`,
        [tenantId, sh.id, sh.registerId, sh.branchId || null, sh.status || 'OPEN', Math.round(sh.totalSalesCash) || 0, Math.round(sh.totalSalesCard) || 0, Math.round(sh.totalSalesTransfer) || 0]); n++;
    }
    for (const b of bankAccounts) {
      await client.query(`INSERT INTO bank_accounts (tenant_id,id,current_balance,is_active,gl_account_code) VALUES ($1,$2,$3,$4,$5)
        ON CONFLICT (tenant_id,id) DO UPDATE SET is_active=EXCLUDED.is_active, gl_account_code=EXCLUDED.gl_account_code`,
        [tenantId, b.id, Math.round(b.currentBalance) || 0, b.isActive !== false, b.glAccountCode || '1102']); n++;
    }
    for (const a of actorPermissions) { // replaced wholesale per actor so revocations propagate
      await client.query(`DELETE FROM actor_permissions WHERE tenant_id=$1 AND actor_id=$2`, [tenantId, a.actorId]);
      for (const code of new Set(a.permissions || [])) {
        await client.query(`INSERT INTO actor_permissions (tenant_id,actor_id,permission) VALUES ($1,$2,$3)`, [tenantId, a.actorId, String(code)]);
      }
      n++;
    }
    for (const l of loyalty) { // balance is owned by the server after first load: never overwritten
      await client.query(`INSERT INTO customer_loyalty (tenant_id,customer_id,current_points,total_points_earned,total_points_redeemed) VALUES ($1,$2,$3,$4,$5)
        ON CONFLICT (tenant_id,customer_id) DO NOTHING`, [tenantId, l.customerId, Math.max(0, Math.round(l.currentPoints) || 0), Math.round(l.totalPointsEarned) || 0, Math.round(l.totalPointsRedeemed) || 0]); n++;
    }
    for (const p of promotions) { // usage_count is owned by the server after first load
      await client.query(`INSERT INTO promotions (tenant_id,id,name,coupon_code,promotion_type,discount_percentage,discount_amount,buy_quantity,get_quantity,min_order_amount,applies_to,starts_at,ends_at,usage_limit,usage_count,is_active,max_discount_amount,start_time,end_time,weekdays)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)
        ON CONFLICT (tenant_id,id) DO UPDATE SET name=EXCLUDED.name, coupon_code=EXCLUDED.coupon_code, promotion_type=EXCLUDED.promotion_type,
          discount_percentage=EXCLUDED.discount_percentage, discount_amount=EXCLUDED.discount_amount, buy_quantity=EXCLUDED.buy_quantity,
          get_quantity=EXCLUDED.get_quantity, min_order_amount=EXCLUDED.min_order_amount, applies_to=EXCLUDED.applies_to, starts_at=EXCLUDED.starts_at,
          ends_at=EXCLUDED.ends_at, usage_limit=EXCLUDED.usage_limit, is_active=EXCLUDED.is_active, max_discount_amount=EXCLUDED.max_discount_amount,
          start_time=EXCLUDED.start_time, end_time=EXCLUDED.end_time, weekdays=EXCLUDED.weekdays`,
        [tenantId, p.id, p.name || null, p.couponCode || null, p.promotionType, Number(p.discountPercentage) || 0, Math.round(p.discountAmount) || 0,
          Number(p.buyQuantity) || 0, Number(p.getQuantity) || 0, Math.round(p.minOrderAmount) || 0, p.appliesTo || 'ALL', p.startsAt, p.endsAt,
          p.usageLimit ?? null, Math.round(p.usageCount) || 0, p.isActive !== false, p.maxDiscountAmount ?? null, p.startTime || null, p.endTime || null, p.weekdays || null]);
      await client.query(`DELETE FROM promotion_targets WHERE tenant_id=$1 AND promotion_id=$2`, [tenantId, p.id]);
      await client.query(`DELETE FROM promotion_branches WHERE tenant_id=$1 AND promotion_id=$2`, [tenantId, p.id]);
      await client.query(`DELETE FROM promotion_customers WHERE tenant_id=$1 AND promotion_id=$2`, [tenantId, p.id]);
      for (const t of p.targets || []) await client.query(`INSERT INTO promotion_targets (tenant_id,promotion_id,target_type,target_id) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING`, [tenantId, p.id, t.targetType, t.targetId]);
      for (const b of p.branchIds || []) await client.query(`INSERT INTO promotion_branches (tenant_id,promotion_id,branch_id) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`, [tenantId, p.id, b]);
      for (const c of p.customerIds || []) await client.query(`INSERT INTO promotion_customers (tenant_id,promotion_id,customer_id) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`, [tenantId, p.id, c]);
      n++;
    }
    for (const c of customers) {
      // credit_limit follows the source; balance & purchases are owned by the server after the first load.
      await client.query(`INSERT INTO customers (tenant_id,id,customer_type,price_list_id,credit_limit,current_balance,total_purchases) VALUES ($1,$2,$3,$4,$5,$6,$7)
        ON CONFLICT (tenant_id,id) DO UPDATE SET customer_type=EXCLUDED.customer_type, price_list_id=EXCLUDED.price_list_id, credit_limit=EXCLUDED.credit_limit`,
      [tenantId, c.id, c.customerType || null, c.priceListId || null, Math.max(0, Math.round(c.creditLimit) || 0), Math.round(c.currentBalance) || 0, Math.round(c.totalPurchases) || 0]); n++;
    }
    for (const o of customerPriceOverrides) {
      await client.query(`INSERT INTO customer_price_overrides (tenant_id,customer_id,product_id,price_m2,valid_from,valid_to) VALUES ($1,$2,$3,$4,$5,$6)
        ON CONFLICT (tenant_id,customer_id,product_id) DO UPDATE SET price_m2=EXCLUDED.price_m2, valid_from=EXCLUDED.valid_from, valid_to=EXCLUDED.valid_to`,
      [tenantId, o.customerId, o.productId, Math.round(o.priceM2) || 0, o.validFrom || null, o.validTo || null]); n++;
    }
    for (const l of priceLists) {
      await client.query(`INSERT INTO price_lists (tenant_id,id,customer_type,valid_from,valid_to,is_default,is_active) VALUES ($1,$2,$3,$4,$5,$6,$7)
        ON CONFLICT (tenant_id,id) DO UPDATE SET customer_type=EXCLUDED.customer_type, valid_from=EXCLUDED.valid_from, valid_to=EXCLUDED.valid_to,
          is_default=EXCLUDED.is_default, is_active=EXCLUDED.is_active`,
      [tenantId, l.id, l.customerType || null, l.validFrom || null, l.validTo || null, !!l.isDefault, l.isActive !== false]); n++;
    }
    for (const i of priceListItems) {
      await client.query(`INSERT INTO price_list_items (tenant_id,id,price_list_id,product_id,price_m2,price_box,min_quantity_m2) VALUES ($1,$2,$3,$4,$5,$6,$7)
        ON CONFLICT (tenant_id,id) DO UPDATE SET price_list_id=EXCLUDED.price_list_id, product_id=EXCLUDED.product_id, price_m2=EXCLUDED.price_m2,
          price_box=EXCLUDED.price_box, min_quantity_m2=EXCLUDED.min_quantity_m2`,
      [tenantId, i.id, i.priceListId, i.productId, Math.round(i.priceM2) || 0, Math.round(i.priceBox) || 0, Number(i.minQuantityM2) || 0]); n++;
    }
    for (const r of products) { // catalog prices are authoritative on the server: always refreshed
      await client.query(
        `INSERT INTO products (tenant_id,id,sku,name,selling_price,min_price,cost_price,tracks_stock,track_serials,is_active,category_id,brand_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
         ON CONFLICT (tenant_id,id) DO UPDATE SET sku=EXCLUDED.sku, name=EXCLUDED.name, selling_price=EXCLUDED.selling_price,
           min_price=EXCLUDED.min_price, cost_price=EXCLUDED.cost_price, tracks_stock=EXCLUDED.tracks_stock,
           track_serials=EXCLUDED.track_serials, is_active=EXCLUDED.is_active, category_id=EXCLUDED.category_id, brand_id=EXCLUDED.brand_id`,
        [tenantId, r.id, r.sku || null, r.name, Math.round(r.sellingPrice) || 0, Math.round(r.minPrice) || 0, Math.round(r.costPrice) || 0,
          r.tracksStock !== false, !!r.trackSerials, r.isActive !== false, r.categoryId || null, r.brandId || null]);
      n++;
    }
    for (const r of stock) {
      const upd = overwrite ? 'DO UPDATE SET quantity_m2 = EXCLUDED.quantity_m2, last_updated = now()' : 'DO NOTHING';
      await client.query(
        `INSERT INTO warehouse_stock (tenant_id,product_id,warehouse_id,quantity_m2) VALUES ($1,$2,$3,$4)
         ON CONFLICT (tenant_id,product_id,warehouse_id) ${upd}`, [tenantId, r.productId, r.warehouseId, Math.max(0, Number(r.quantityM2) || 0)]);
      n++;
    }
    for (const r of specialStocks) {
      await client.query(`INSERT INTO inventory_special_stocks (tenant_id,id,status,remaining_quantity_m2) VALUES ($1,$2,$3,$4)
        ON CONFLICT (tenant_id,id) DO NOTHING`, [tenantId, r.id, r.status, Math.max(0, Number(r.remainingQuantityM2) || 0)]);
      n++;
    }
    for (const r of fifoLayers) {
      await client.query(`INSERT INTO inventory_fifo_layers (tenant_id,id,product_id,warehouse_id,remaining_m2,unit_cost,received_at) VALUES ($1,$2,$3,$4,$5,$6,COALESCE($7, now()))
        ON CONFLICT (tenant_id,id) DO NOTHING`, [tenantId, r.id, r.productId, r.warehouseId, Math.max(0, Number(r.remainingM2) || 0), Math.round(Number(r.unitCost) || 0), r.receivedAt || null]);
      n++;
    }
    for (const r of serials) {
      await client.query(`INSERT INTO product_serials (tenant_id,product_id,serial_number,warehouse_id,status) VALUES ($1,$2,$3,$4,$5)
        ON CONFLICT (tenant_id,product_id,serial_number) DO NOTHING`, [tenantId, r.productId, r.serialNumber, r.warehouseId, r.status || 'IN_STOCK']);
      n++;
    }
    return { imported: n };
  });
}

async function readStock(pool, tenantId, warehouseId) {
  const { rows } = await pool.query(
    `SELECT product_id AS "productId", warehouse_id AS "warehouseId", quantity_m2 AS "quantityM2", reserved_m2 AS "reservedM2"
     FROM warehouse_stock WHERE tenant_id=$1 AND warehouse_id=$2`, [tenantId, warehouseId]);
  return rows.map((r) => ({ ...r, quantityM2: Number(r.quantityM2), reservedM2: Number(r.reservedM2) }));
}

module.exports.importStock = importStock;
module.exports.readStock = readStock;

async function readTreasury(pool, tenantId, { shiftId }) {
  const sh = (await pool.query(`SELECT id, register_id AS "registerId", status, total_sales_cash AS "totalSalesCash", total_sales_card AS "totalSalesCard", total_sales_transfer AS "totalSalesTransfer" FROM cash_shifts WHERE tenant_id=$1 AND id=$2`, [tenantId, shiftId])).rows[0];
  if (!sh) return null;
  const rg = (await pool.query(`SELECT current_balance FROM cash_registers WHERE tenant_id=$1 AND id=$2`, [tenantId, sh.registerId])).rows[0];
  const num = (v) => Number(v);
  return { ...sh, totalSalesCash: num(sh.totalSalesCash), totalSalesCard: num(sh.totalSalesCard), totalSalesTransfer: num(sh.totalSalesTransfer), registerBalance: rg ? num(rg.current_balance) : null };
}
module.exports.readTreasury = readTreasury;

/**
 * Journal feed for desktop devices to mirror into their local ledger.
 * Cursor is the entry's created_at (ISO). Clients re-read with a small overlap and post idempotently
 * (the local ledger de-duplicates on reference), so a late-committing entry is never missed.
 */
async function readJournal(pool, tenantId, { after = null, limit = 200 } = {}) {
  const cap = Math.min(500, Math.max(1, Number(limit) || 200));
  const { rows: entries } = await pool.query(
    `SELECT id, entry_number AS "entryNumber", ref_type AS "refType", ref_id AS "refId", branch_id AS "branchId",
            description, created_at AS "createdAt"
     FROM journal_entries WHERE tenant_id=$1 ${after ? "AND created_at >= $3::timestamptz" : ''}
     ORDER BY created_at, id LIMIT $2`, after ? [tenantId, cap, after] : [tenantId, cap]);
  if (!entries.length) return { entries: [], nextAfter: after };
  const { rows: lines } = await pool.query(
    `SELECT entry_id AS "entryId", account, debit, credit FROM journal_lines WHERE tenant_id=$1 AND entry_id = ANY($2::uuid[])`,
    [tenantId, entries.map((e) => e.id)]);
  const byEntry = new Map();
  for (const l of lines) {
    if (!byEntry.has(l.entryId)) byEntry.set(l.entryId, []);
    byEntry.get(l.entryId).push({ account: l.account, debit: Number(l.debit), credit: Number(l.credit) });
  }
  const out = entries.map((e) => ({ ...e, createdAt: new Date(e.createdAt).toISOString(), lines: byEntry.get(e.id) || [] }));
  return { entries: out, nextAfter: out[out.length - 1].createdAt, hasMore: out.length === cap };
}

async function readCustomerBalances(pool, tenantId) {
  const { rows } = await pool.query(`SELECT id, current_balance AS "currentBalance", total_purchases AS "totalPurchases" FROM customers WHERE tenant_id=$1`, [tenantId]);
  return rows.map((r) => ({ id: r.id, currentBalance: Number(r.currentBalance), totalPurchases: Number(r.totalPurchases) }));
}
module.exports.readJournal = readJournal;
module.exports.readCustomerBalances = readCustomerBalances;

/** Invoice feed (header + items + payments) for desktop devices to mirror into local reports. Cursor: created_at. */
async function readInvoices(pool, tenantId, { after = null, limit = 100 } = {}) {
  const cap = Math.min(300, Math.max(1, Number(limit) || 100));
  const { rows: invs } = await pool.query(
    `SELECT id, branch_id AS "branchId", invoice_number AS "invoiceNumber", customer_id AS "customerId", warehouse_id AS "warehouseId",
            subtotal, discount_amount AS "discountAmount", discount_percentage AS "discountPercentage", tax_percentage AS "taxPercentage",
            tax_amount AS "taxAmount", shipping_cost AS "shippingCost", extra_fees AS "extraFees", total_amount AS "totalAmount",
            paid_amount AS "paidAmount", total_cost AS "totalCost", shift_id AS "shiftId", payment_type AS "paymentType", notes,
            created_by AS "createdBy", created_at AS "createdAt"
     FROM sales_invoices WHERE tenant_id=$1 ${after ? "AND created_at >= $3::timestamptz" : ''} ORDER BY created_at, id LIMIT $2`,
    after ? [tenantId, cap, after] : [tenantId, cap]);
  if (!invs.length) return { invoices: [], nextAfter: after };
  const ids = invs.map((i) => i.id);
  const items = (await pool.query(
    `SELECT id, invoice_id AS "invoiceId", product_id AS "productId", quantity_m2 AS "quantityM2", unit_price AS "unitPrice", total_price AS "totalPrice",
            total_cost AS "totalCost", special_stock_id AS "specialStockId", sold_by AS "soldBy", boxes_count AS "boxesCount", pieces_count AS "piecesCount",
            discount_amount AS "discountAmount"
     FROM sales_invoice_items WHERE tenant_id=$1 AND invoice_id = ANY($2::uuid[])`, [tenantId, ids])).rows;
  const pays = (await pool.query(
    `SELECT id, invoice_id AS "invoiceId", method, amount, reference, bank_account_id AS "bankAccountId"
     FROM sales_payments WHERE tenant_id=$1 AND invoice_id = ANY($2::uuid[])`, [tenantId, ids])).rows;
  const n = (v) => Number(v);
  const out = invs.map((i) => ({
    ...i, createdAt: new Date(i.createdAt).toISOString(),
    subtotal: n(i.subtotal), discountAmount: n(i.discountAmount), taxAmount: n(i.taxAmount), shippingCost: n(i.shippingCost), extraFees: n(i.extraFees),
    totalAmount: n(i.totalAmount), paidAmount: n(i.paidAmount), totalCost: n(i.totalCost), taxPercentage: n(i.taxPercentage), discountPercentage: n(i.discountPercentage),
    items: items.filter((x) => x.invoiceId === i.id).map((x) => ({ ...x, quantityM2: n(x.quantityM2), unitPrice: n(x.unitPrice), totalPrice: n(x.totalPrice), totalCost: n(x.totalCost), boxesCount: n(x.boxesCount), piecesCount: n(x.piecesCount), discountAmount: n(x.discountAmount) })),
    payments: pays.filter((x) => x.invoiceId === i.id).map((x) => ({ ...x, amount: n(x.amount) })),
  }));
  return { invoices: out, nextAfter: out[out.length - 1].createdAt, hasMore: out.length === cap };
}
module.exports.readInvoices = readInvoices;
