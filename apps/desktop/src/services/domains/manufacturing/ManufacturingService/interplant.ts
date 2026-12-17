import { v4 as uuidv4 } from 'uuid';
import { round2 } from '../../finance/financials';
import { localDateString } from '../../../../utils/shared/date';
import { postLedgerEntry } from '../../../../database/repositories/ledger';
import { InventoryLocationStockService } from '../../inventory/InventoryLocationStockService';
import { InventoryCostingService } from '../../inventory/InventoryCostingService';
import type { ManufacturingContext } from './context';

/**
 * تسعير التحويل بين المصانع (Inter-plant transfer pricing).
 *
 * مصنع كبير غالبًا موزّع على مواقع: موقع يصنع نصف منتج وموقع يُكمله. هذه الوحدة
 * تحدد **سعر التحويل** بين المواقع (بالتكلفة، بهامش، بنسبة من سعر القائمة، أو
 * سعر ثابت)، وتُنشئ أوامر تحويل داخلي بسعر محسوب وهامش داخلي معلوم.
 *
 * النطاق المقصود: توثيق القيمة والهامش الداخلي فقط — لا تُرحَّل حركة مخزون ولا
 * قيد محاسبي من هنا (يُربط لاحقًا بـ linked_inventory_transfer_id).
 */

export type TransferPriceMethod = 'COST' | 'COST_PLUS' | 'PERCENT_OF_LIST' | 'FIXED';

export interface TransferPriceRule {
  id: string;
  ruleName: string;
  productId: string | null;
  productName?: string | null;
  categoryId: string | null;
  fromSiteId: string | null;
  fromSiteName?: string | null;
  toSiteId: string | null;
  toSiteName?: string | null;
  method: TransferPriceMethod;
  markupPercent: number;
  fixedPrice: number;
  isActive: boolean;
  branchId: string;
  companyId: string | null;
  notes: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface SaveTransferPriceRuleDTO {
  id?: string;
  ruleName: string;
  productId?: string | null;
  categoryId?: string | null;
  fromSiteId?: string | null;
  toSiteId?: string | null;
  method?: TransferPriceMethod;
  markupPercent?: number;
  fixedPrice?: number;
  isActive?: boolean;
  notes?: string | null;
}

export interface ResolvedTransferPrice {
  unitPrice: number;
  baseCost: number;
  margin: number;
  marginPercent: number | null;
  method: TransferPriceMethod;
  ruleId: string | null;
  ruleName: string | null;
}

export interface InterplantTransferSummary {
  id: string;
  transferNumber: string;
  productId: string;
  productName?: string | null;
  fromSiteId: string;
  fromSiteName?: string | null;
  toSiteId: string;
  toSiteName?: string | null;
  quantity: number;
  quantityReceived: number;
  unitTransferPrice: number;
  totalValue: number;
  baseCost: number;
  marginValue: number;
  pricingRuleId: string | null;
  pricingMethod: string | null;
  status: 'DRAFT' | 'IN_TRANSIT' | 'RECEIVED' | 'CANCELLED';
  transferDate: string | null;
  receivedDate: string | null;
  notes: string | null;
  version: number;
  createdAt: string;
  /** سبب التحويل (TRANSFER_REASONS). */
  reasonCode?: string | null;
  requestedBy?: string | null;
  approvedBy?: string | null;
  approvedAt?: string | null;
  carrierName?: string | null;
  driverName?: string | null;
  vehicleRef?: string | null;
  transportCost?: number;
  handlingCost?: number;
  batchRef?: string | null;
  qualityResult?: string | null;
  qualityNotes?: string | null;
  shortageQty?: number;
  damagedQty?: number;
  discrepancyNotes?: string | null;
  closedAt?: string | null;
  /** Stock/ledger posted on the source side (goods actually moved). */
  stockPosted?: number;
  /** Stock posted on the destination side. */
  stockReceived?: number;
}

export interface InterplantTransfer extends InterplantTransferSummary {
  companyId: string | null;
  branchId: string;
  linkedInventoryTransferId: string | null;
  updatedAt: string;
}

export interface CreateInterplantTransferDTO {
  productId: string;
  fromSiteId: string;
  toSiteId: string;
  quantity: number;
  unitTransferPrice?: number;
  transferDate?: string;
  notes?: string | null;
  /** سبب التحويل: SURPLUS_SHORTAGE / REBALANCE / MAINTENANCE / NEW_PRODUCT / RETURN / OTHER. */
  reasonCode?: string;
  /** مرجع دفعة/لوط المواد المنقولة. */
  batchRef?: string | null;
}

export const TRANSFER_REASON_CODES = ['SURPLUS_SHORTAGE', 'REBALANCE', 'MAINTENANCE', 'NEW_PRODUCT', 'RETURN', 'OTHER'] as const;

export interface InterplantNetworkSuggestion {
  productId: string;
  productName: string;
  fromSiteId: string;
  fromSiteName: string;
  toSiteId: string;
  toSiteName: string;
  availableQty: number;
  requiredQty: number;
  suggestedQty: number;
  unitPrice: number;
  estimatedValue: number;
  transitDays: number;
}

export interface InterplantAnalytics {
  totals: { transfers: number; value: number; baseCost: number; margin: number; marginPercent: number | null };
  byRoute: Array<{ fromSiteId: string; fromSiteName: string; toSiteId: string; toSiteName: string; transfers: number; value: number; margin: number }>;
  topProducts: Array<{ productId: string; productName: string; transfers: number; value: number }>;
  byStatus: Array<{ status: string; transfers: number; value: number }>;
}

const READ_PERMS = ['manufacturing.view', 'manufacturing.costing.view', 'manufacturing.manage'];
const WRITE_PERMS = ['manufacturing.manage', 'manufacturing.costing.manage'];
const METHODS: TransferPriceMethod[] = ['COST', 'COST_PLUS', 'PERCENT_OF_LIST', 'FIXED'];

const RULE_SELECT = `
  SELECT r.*,
         p.name AS productName,
         fs.name AS fromSiteName,
         ts.name AS toSiteName
  FROM manufacturing_transfer_price_rules r
  LEFT JOIN products p ON p.id = r.product_id
  LEFT JOIN sites fs ON fs.id = r.from_site_id
  LEFT JOIN sites ts ON ts.id = r.to_site_id`;

const TRANSFER_SELECT = `
  SELECT t.*,
         p.name AS productName,
         fs.name AS fromSiteName,
         ts.name AS toSiteName
  FROM manufacturing_interplant_transfers t
  LEFT JOIN products p ON p.id = t.product_id
  LEFT JOIN sites fs ON fs.id = t.from_site_id
  LEFT JOIN sites ts ON ts.id = t.to_site_id`;

export class InterplantModule {
  private readonly ctx: ManufacturingContext;
  constructor(ctx: ManufacturingContext) { this.ctx = ctx; }

  // ─── قواعد التسعير ────────────────────────────────────────────────────────

  public getTransferPriceRules(filter?: {
    productId?: string;
    fromSiteId?: string;
    toSiteId?: string;
    includeInactive?: boolean;
  }): TransferPriceRule[] {
    this.ctx.requireAny(READ_PERMS);
    const where: string[] = [];
    const params: unknown[] = [];
    if (!filter?.includeInactive) where.push('r.is_active = 1');
    if (filter?.productId) { where.push('(r.product_id = ? OR r.product_id IS NULL)'); params.push(filter.productId); }
    if (filter?.fromSiteId) { where.push('(r.from_site_id = ? OR r.from_site_id IS NULL)'); params.push(filter.fromSiteId); }
    if (filter?.toSiteId) { where.push('(r.to_site_id = ? OR r.to_site_id IS NULL)'); params.push(filter.toSiteId); }
    const clause = where.length ? ' WHERE ' + where.join(' AND ') : '';
    return this.ctx.db
      .query<any>(`${RULE_SELECT}${clause} ORDER BY r.is_active DESC, r.rule_name`, params)
      .map((row) => this.mapRule(row));
  }

  public saveTransferPriceRule(input: SaveTransferPriceRuleDTO & { id?: string }): TransferPriceRule {
    this.ctx.guardWrites();
    this.ctx.requireAny(WRITE_PERMS);
    const actor = this.ctx.requireAny(WRITE_PERMS);

    const name = String(input.ruleName ?? '').trim();
    if (!name) throw new Error('اسم قاعدة التسعير مطلوب.');
    const method = (input.method ?? 'COST_PLUS') as TransferPriceMethod;
    if (!METHODS.includes(method)) throw new Error('طريقة التسعير غير صالحة.');
    const markup = Number(input.markupPercent ?? 0);
    if (!Number.isFinite(markup) || markup < 0) throw new Error('نسبة الهامش غير صالحة.');
    const fixed = Math.round(Number(input.fixedPrice ?? 0));
    if (!Number.isFinite(fixed) || fixed < 0) throw new Error('السعر الثابت غير صالح.');
    if (input.productId) {
      const exists = this.ctx.db.query<{ id: string }>('SELECT id FROM products WHERE id = ?', [input.productId])[0];
      if (!exists) throw new Error('المنتج المحدد في قاعدة التسعير غير موجود.');
    }
    for (const siteId of [input.fromSiteId, input.toSiteId]) {
      if (!siteId) continue;
      const site = this.ctx.db.query<{ id: string }>('SELECT id FROM sites WHERE id = ?', [siteId])[0];
      if (!site) throw new Error('المصنع المحدد في قاعدة التسعير غير موجود.');
    }
    if (input.fromSiteId && input.toSiteId && input.fromSiteId === input.toSiteId) {
      throw new Error('لا يمكن أن يكون المصدر والهدف نفس المصنع.');
    }

    const now = new Date().toISOString();
    const branchId = this.ctx.db.query<{ id: string }>(
      "SELECT id FROM branches WHERE is_active = 1 ORDER BY is_main DESC LIMIT 1",
    )[0]?.id ?? 'br_main';

    if (input.id) {
      const existing = this.ctx.db.query<{ id: string }>(
        'SELECT id FROM manufacturing_transfer_price_rules WHERE id = ?', [input.id],
      )[0];
      if (!existing) throw new Error('قاعدة التسعير غير موجودة.');
      this.ctx.db.run(
        `UPDATE manufacturing_transfer_price_rules
         SET rule_name = ?, product_id = ?, category_id = ?, from_site_id = ?, to_site_id = ?,
             method = ?, markup_percent = ?, fixed_price = ?, is_active = ?, notes = ?,
             version = version + 1, updated_at = ?
         WHERE id = ?`,
        [
          name, input.productId ?? null, input.categoryId ?? null, input.fromSiteId ?? null, input.toSiteId ?? null,
          method, markup, fixed, input.isActive === false ? 0 : 1, input.notes ?? null, now, input.id,
        ],
      );
      this.ctx.audit('تعديل قاعدة تسعير تحويل بين المصانع', input.id, { ruleName: name, method });
      return this.mapRule(this.loadRuleRow(input.id));
    }

    const id = 'tpr_' + uuidv4().substring(0, 8);
    this.ctx.db.run(
      `INSERT INTO manufacturing_transfer_price_rules (
         id, rule_name, product_id, category_id, from_site_id, to_site_id, method,
         markup_percent, fixed_price, is_active, branch_id, company_id, notes, created_by,
         version, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, 1, ?, ?)`,
      [
        id, name, input.productId ?? null, input.categoryId ?? null, input.fromSiteId ?? null, input.toSiteId ?? null,
        method, markup, fixed, input.isActive === false ? 0 : 1, branchId, input.notes ?? null, actor?.id ?? null,
        now, now,
      ],
    );
    this.ctx.audit('إنشاء قاعدة تسعير تحويل بين المصانع', id, { ruleName: name, method });
    return this.mapRule(this.loadRuleRow(id));
  }

  /** تعطيل منطقي — لا حذف فيزيائي حتى لا تُفقد مرجعية أوامر سابقة. */
  public deleteTransferPriceRule(id: string): void {
    this.ctx.guardWrites();
    this.ctx.requireAny(WRITE_PERMS);
    const row = this.loadRuleRow(id);
    if (!row) throw new Error('قاعدة التسعير غير موجودة.');
    this.ctx.db.run(
      'UPDATE manufacturing_transfer_price_rules SET is_active = 0, version = version + 1, updated_at = ? WHERE id = ?',
      [new Date().toISOString(), id],
    );
    this.ctx.audit('تعطيل قاعدة تسعير تحويل', id, {});
  }

  /**
   * أفضل قاعدة مطابقة: التخصيص الأعلى يفوز — منتج + زوج المواقع، ثم منتج،
   * ثم تصنيف + زوج، ثم تصنيف، ثم قاعدة عامة. بلا قاعدة ⇒ التسعير بالتكلفة.
   */
  public resolveTransferPrice(input: {
    productId: string;
    fromSiteId: string;
    toSiteId: string;
    quantity?: number;
  }): ResolvedTransferPrice {
    this.ctx.requireAny(READ_PERMS);
    const product = this.ctx.db.query<{
      id: string; categoryId: string | null; costPrice: number | null; listPrice: number | null;
    }>(
      'SELECT id, category_id AS categoryId, cost_price AS costPrice, selling_price_m2 AS listPrice FROM products WHERE id = ?',
      [input.productId],
    )[0];
    if (!product) throw new Error('المنتج غير موجود.');
    if (!input.fromSiteId || !input.toSiteId) throw new Error('حدد مصنع المصدر والمصنع الهدف.');
    if (input.fromSiteId === input.toSiteId) throw new Error('لا يمكن التحويل إلى نفس المصنع.');

    const rules = this.ctx.db.query<any>(
      `${RULE_SELECT} WHERE r.is_active = 1`,
    ).map((row) => this.mapRule(row));

    const score = (rule: TransferPriceRule): number => {
      let value = 0;
      if (rule.productId === input.productId) value += 8;
      if (rule.categoryId && rule.categoryId === product.categoryId) value += 4;
      if (rule.fromSiteId === input.fromSiteId) value += 2;
      if (rule.toSiteId === input.toSiteId) value += 1;
      const matches = (!rule.productId || rule.productId === input.productId)
        && (!rule.categoryId || rule.categoryId === product.categoryId)
        && (!rule.fromSiteId || rule.fromSiteId === input.fromSiteId)
        && (!rule.toSiteId || rule.toSiteId === input.toSiteId);
      return matches ? value : -1;
    };

    let best: { rule: TransferPriceRule; score: number } | null = null;
    for (const rule of rules) {
      const current = score(rule);
      if (current < 0) continue;
      if (!best || current > best.score) best = { rule, score: current };
    }

    const baseCost = Math.max(0, Math.round(Number(product.costPrice ?? 0)));
    const listPrice = Math.max(0, Math.round(Number(product.listPrice ?? 0)));
    if (!best) {
      return { unitPrice: baseCost, baseCost, margin: 0, marginPercent: null, method: 'COST', ruleId: null, ruleName: null };
    }

    const rule = best.rule;
    let unitPrice = baseCost;
    if (rule.method === 'COST') unitPrice = baseCost;
    else if (rule.method === 'COST_PLUS') unitPrice = Math.round(baseCost * (1 + rule.markupPercent / 100));
    else if (rule.method === 'PERCENT_OF_LIST') unitPrice = Math.round(listPrice * (rule.markupPercent / 100));
    else unitPrice = Math.round(rule.fixedPrice);

    const margin = unitPrice - baseCost;
    return {
      unitPrice,
      baseCost,
      margin,
      marginPercent: baseCost > 0 ? round2((margin / baseCost) * 100) : null,
      method: rule.method,
      ruleId: rule.id,
      ruleName: rule.ruleName,
    };
  }

  // ─── أوامر التحويل ───────────────────────────────────────────────────────

  public getInterplantTransfers(filter?: {
    status?: string;
    fromSiteId?: string;
    toSiteId?: string;
    productId?: string;
    limit?: number;
  }): InterplantTransferSummary[] {
    const actor = this.ctx.requireAny(READ_PERMS);
    const scope = this.ctx.branchAccess.sqlScope('t.branch_id', undefined, actor);
    const where: string[] = [scope.clause];
    const params: unknown[] = [...scope.params];
    if (filter?.status) {
      if (!['DRAFT', 'IN_TRANSIT', 'RECEIVED', 'CANCELLED'].includes(filter.status)) {
        throw new Error('حالة أمر التحويل غير صالحة.');
      }
      where.push('t.status = ?');
      params.push(filter.status);
    }
    if (filter?.fromSiteId) { where.push('t.from_site_id = ?'); params.push(filter.fromSiteId); }
    if (filter?.toSiteId) { where.push('t.to_site_id = ?'); params.push(filter.toSiteId); }
    if (filter?.productId) { where.push('t.product_id = ?'); params.push(filter.productId); }
    const limit = Math.min(Math.max(Math.floor(Number(filter?.limit) || 300), 1), 1000);
    params.push(limit);
    return this.ctx.db
      .query<any>(
        `${TRANSFER_SELECT} WHERE ${where.join(' AND ')} ORDER BY t.created_at DESC LIMIT ?`,
        params,
      )
      .map((row) => this.mapTransfer(row));
  }

  public getInterplantTransfer(id: string): InterplantTransfer | null {
    const actor = this.ctx.requireAny(READ_PERMS);
    const row = this.ctx.db.query<any>(`${TRANSFER_SELECT} WHERE t.id = ?`, [id])[0];
    if (!row) return null;
    this.ctx.branchAccess.requireBranchAccess(row.branch_id, actor);
    return this.mapTransfer(row) as InterplantTransfer;
  }

  public createInterplantTransfer(input: CreateInterplantTransferDTO): InterplantTransfer {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(WRITE_PERMS);

    const quantity = Number(input.quantity);
    if (!Number.isFinite(quantity) || quantity <= 0) throw new Error('الكمية يجب أن تكون أكبر من صفر.');
    if (!input.productId) throw new Error('المنتج مطلوب.');
    if (!input.fromSiteId || !input.toSiteId) throw new Error('حدد مصنع المصدر والمصنع الهدف.');
    if (input.fromSiteId === input.toSiteId) throw new Error('لا يمكن التحويل إلى نفس المصنع.');
    for (const siteId of [input.fromSiteId, input.toSiteId]) {
      const site = this.ctx.db.query<{ id: string }>('SELECT id FROM sites WHERE id = ?', [siteId])[0];
      if (!site) throw new Error('المصنع المحدد غير موجود.');
    }

    const resolved = this.resolveTransferPrice({
      productId: input.productId,
      fromSiteId: input.fromSiteId,
      toSiteId: input.toSiteId,
    });
    const unitPrice = input.unitTransferPrice != null
      ? Math.round(Number(input.unitTransferPrice))
      : resolved.unitPrice;
    if (!Number.isFinite(unitPrice) || unitPrice < 0) throw new Error('سعر التحويل غير صالح.');

    const totalValue = Math.round(unitPrice * quantity);
    const baseCost = Math.round(resolved.baseCost * quantity);
    const marginValue = totalValue - baseCost;

    const id = 'iht_' + uuidv4().substring(0, 8);
    const now = new Date().toISOString();
    const fromSite = this.ctx.db.query<{ branchId: string | null; companyId: string | null }>(
      'SELECT branch_id AS branchId, company_id AS companyId FROM sites WHERE id = ?', [input.fromSiteId],
    )[0];
    const branchId = fromSite?.branchId
      ?? this.ctx.db.query<{ id: string }>("SELECT id FROM branches WHERE is_active = 1 ORDER BY is_main DESC LIMIT 1")[0]?.id
      ?? 'br_main';
    const transferDate = input.transferDate || localDateString();

    if (input.reasonCode && !TRANSFER_REASON_CODES.includes(input.reasonCode as typeof TRANSFER_REASON_CODES[number])) {
      throw new Error('سبب التحويل غير معروف.');
    }

    this.ctx.db.executeTransaction(() => {
      const sequence = this.ctx.db.query<{ count: number }>(
        'SELECT COUNT(*) AS count FROM manufacturing_interplant_transfers',
      )[0];
      const transferNumber = 'IHT-' + transferDate.slice(0, 4) + '-' + String((Number(sequence?.count) || 0) + 1).padStart(4, '0');
      this.ctx.db.run(
        `INSERT INTO manufacturing_interplant_transfers (
           id, transfer_number, product_id, from_site_id, to_site_id, quantity,
           unit_transfer_price, total_value, base_cost, margin_value, pricing_rule_id, pricing_method,
           status, transfer_date, received_date, quantity_received, notes, branch_id, company_id,
           created_by, version, created_at, updated_at, reason_code, batch_ref, requested_by
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'DRAFT', ?, NULL, 0, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?)`,
        [
          id, transferNumber, input.productId, input.fromSiteId, input.toSiteId, quantity,
          unitPrice, totalValue, baseCost, marginValue, resolved.ruleId, resolved.method,
          transferDate, input.notes ?? null, branchId, fromSite?.companyId ?? null, actor?.id ?? null, now, now,
          input.reasonCode ?? null, input.batchRef?.trim() || null, actor?.id ?? null,
        ],
      );
    });

    this.ctx.audit('إنشاء أمر تحويل بين المصانع', id, { productId: input.productId, quantity, unitPrice, reasonCode: input.reasonCode ?? null });
    return this.getInterplantTransfer(id)!;
  }

  /** Source/destination warehouse of a plant: its own warehouse first, then its branch's. */
  private resolveSiteWarehouse(siteId: string): string | null {
    try {
      const site = this.ctx.db.query<{ branchId: string | null }>('SELECT branch_id AS branchId FROM sites WHERE id = ?', [siteId])[0];
      const row = this.ctx.db.query<{ id: string }>(
        `SELECT id FROM warehouses WHERE is_active = 1 AND (site_id = ? OR (site_id IS NULL AND branch_id = ?))
         ORDER BY CASE WHEN site_id = ? THEN 0 ELSE 1 END, id LIMIT 1`,
        [siteId, site?.branchId ?? '', siteId],
      )[0];
      return row?.id ?? null;
    } catch { return null; }
  }

  /**
   * Posts one leg of an interplant transfer: warehouse stock, location stock,
   * an inventory transaction and the internal-goods ledger entry
   * (OUT: Dr WIP 1205 / Cr inventory 1104; IN: the reverse).
   * Returns the inventory transaction id.
   */
  private postInterplantStock(input: {
    direction: 'OUT' | 'IN';
    warehouseId: string;
    productId: string;
    quantity: number;
    referenceType: string;
    referenceId: string;
    description: string;
    actorId: string;
    branchId: string | null;
    unitCost?: number;
  }): string | null {
    const qty = round2(Number(input.quantity));
    if (!(qty > 0)) return null;
    let txId: string | null = null;
    this.ctx.db.executeTransaction(() => {
      const now = new Date().toISOString();
      // FIFO: plan the layer consumption BEFORE the stock decrement (the plan
      // reconciles against warehouse_stock.quantity_m2), then commit it on the
      // inventory transaction. Receiving creates a matching new layer.
      const fifoEnabled = (() => { try { return InventoryCostingService.costingMethod(this.ctx.db) === 'FIFO'; } catch { return false; } })();
      const fifoPlan = input.direction === 'OUT' && fifoEnabled
        ? InventoryCostingService.planFifo(this.ctx.db, input.productId, input.warehouseId, qty)
        : null;
      const fallbackCost = (Number(this.ctx.db.query<{ cost: number }>('SELECT cost_price AS cost FROM products WHERE id = ?', [input.productId])[0]?.cost) || 0) / 100;
      const unitCost = fifoPlan?.unitCost ?? input.unitCost ?? fallbackCost;
      const totalCost = fifoPlan ? fifoPlan.totalCost : qty * unitCost;
      const value = Math.round(totalCost * 100) / 100;
      if (input.direction === 'OUT') {
        this.ctx.db.run(
          'UPDATE warehouse_stock SET quantity_m2 = MAX(0, quantity_m2 - ?), last_updated = ? WHERE warehouse_id = ? AND product_id = ?',
          [qty, now, input.warehouseId, input.productId],
        );
        InventoryLocationStockService.release(this.ctx.db, {
          warehouseId: input.warehouseId, productId: input.productId, quantity: qty,
          actorId: input.actorId, reason: input.description,
        });
      } else {
        this.ctx.db.run(
          `INSERT INTO warehouse_stock (id, warehouse_id, product_id, quantity_m2, last_updated)
           VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(warehouse_id, product_id) DO UPDATE SET quantity_m2 = quantity_m2 + ?, last_updated = ?`,
          [`ws_${uuidv4().replace(/-/g, '').slice(0, 12)}`, input.warehouseId, input.productId, qty, now, qty, now],
        );
        InventoryLocationStockService.receive(this.ctx.db, {
          warehouseId: input.warehouseId, productId: input.productId, quantity: qty,
          actorId: input.actorId, reason: input.description,
        });
      }
      txId = `itx_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
      const txNumber = (this.ctx.db as any).nextNumber?.('INV') ?? `INV-${Date.now()}`;
      this.ctx.db.run(
        `INSERT INTO inventory_transactions (id, transaction_number, type, product_id, warehouse_id, quantity_m2, boxes_count, unit_cost, total_cost, reference_type, reference_id, notes, performed_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 0, ROUND(?*100), ROUND(?*100), ?, ?, ?, ?, ?)`,
        [txId, txNumber, input.direction === 'OUT' ? 'ADJUSTMENT_SUB' : 'ADJUSTMENT_ADD',
          input.productId, input.warehouseId, qty, unitCost, qty * unitCost,
          input.referenceType, input.referenceId, input.description, input.actorId, now],
      );
      if (fifoPlan) InventoryCostingService.consumeFifo(this.ctx.db, txId!, fifoPlan);
      if (input.direction === 'IN' && fifoEnabled) {
        InventoryCostingService.addLayer(this.ctx.db, {
          productId: input.productId, warehouseId: input.warehouseId, sourceTransactionId: txId!,
          sourceType: 'INTERPLANT_TRANSFER', sourceId: input.referenceId, date: localDateString(),
          quantity: qty, unitCost,
        });
      }
      if (value > 0.004) {
        postLedgerEntry(this.ctx.db.getDatabase(), {
          date: localDateString(), description: input.description,
          referenceType: input.referenceType, referenceId: txId,
          createdBy: input.actorId, branchId: input.branchId,
          lines: input.direction === 'OUT'
            ? [{ accountCode: '1205', debit: value, credit: 0 }, { accountCode: '1104', debit: 0, credit: value }]
            : [{ accountCode: '1104', debit: value, credit: 0 }, { accountCode: '1205', debit: 0, credit: value }],
        });
      }
    });
    return txId;
  }

  public sendInterplantTransfer(id: string, payload?: { carrierName?: string; driverName?: string; vehicleRef?: string; transportCost?: number; handlingCost?: number }): InterplantTransferSummary {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(WRITE_PERMS);
    const row = this.loadTransferRow(id);
    if (!row) throw new Error('أمر التحويل غير موجود.');
    if (row.status !== 'DRAFT') throw new Error('لا يمكن إرسال أمر تحويل إلا من حالة المسودة.');
    // Keep the legacy direct-send flow working: sending without a prior explicit
    // approval records the approval (actor + time) instead of blocking.
    if (!row.approved_at) {
      this.ctx.db.run(
        `UPDATE manufacturing_interplant_transfers SET approved_by = ?, approved_at = ? WHERE id = ? AND approved_at IS NULL`,
        [actor?.id ?? null, new Date().toISOString(), id],
      );
    }
    const transport = Number(payload?.transportCost ?? 0);
    const handling = Number(payload?.handlingCost ?? 0);
    if (!Number.isFinite(transport) || transport < 0 || !Number.isFinite(handling) || handling < 0) {
      throw new Error('تكلفة النقل أو المناولة غير صالحة.');
    }
    // Post source stock + ledger when the plant actually has the goods; the
    // documentary transfer flow stays available for plants without stock yet.
    const sourceWarehouseId = this.resolveSiteWarehouse(row.from_site_id);
    let stockPosted = 0;
    let issueTxId: string | null = null;
    if (sourceWarehouseId) {
      const available = Number(this.ctx.db.query<any>(
        'SELECT quantity_m2 FROM warehouse_stock WHERE warehouse_id = ? AND product_id = ?', [sourceWarehouseId, row.product_id],
      )[0]?.quantity_m2 || 0);
      if (available >= Number(row.quantity) - 1e-6) {
        issueTxId = this.postInterplantStock({
          direction: 'OUT', warehouseId: sourceWarehouseId, productId: row.product_id, quantity: Number(row.quantity),
          referenceType: 'INTERPLANT_TRANSFER_SEND', referenceId: id,
          description: `إرسال تحويل بين المصانع ${row.transfer_number}`,
          actorId: actor?.id ?? 'system', branchId: row.branch_id ?? null,
        });
        stockPosted = issueTxId ? 1 : 0;
      }
    }
    this.ctx.db.run(
      `UPDATE manufacturing_interplant_transfers
       SET status = 'IN_TRANSIT', carrier_name = ?, driver_name = ?, vehicle_ref = ?,
           transport_cost = ?, handling_cost = ?, from_warehouse_id = ?, stock_posted = ?, stock_issue_tx_id = ?,
           version = version + 1, updated_at = ?
       WHERE id = ?`,
      [payload?.carrierName?.trim() || null, payload?.driverName?.trim() || null, payload?.vehicleRef?.trim() || null,
        Math.round(transport), Math.round(handling), sourceWarehouseId, stockPosted, issueTxId, new Date().toISOString(), id],
    );
    this.ctx.audit('إرسال أمر تحويل بين المصانع', id, { carrier: payload?.carrierName ?? null, driver: payload?.driverName ?? null, stockPosted: Boolean(stockPosted), warehouse: sourceWarehouseId });
    return this.mapTransfer(this.loadTransferRow(id)!);
  }

  /** اعتماد أمر التحويل من مدير التخطيط/العمليات قبل الصرف. */
  public approveInterplantTransfer(id: string): InterplantTransferSummary {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(WRITE_PERMS);
    const row = this.loadTransferRow(id);
    if (!row) throw new Error('أمر التحويل غير موجود.');
    if (row.status !== 'DRAFT') throw new Error('لا يمكن اعتماد أمر تحويل بعد صرفه.');
    if (row.approved_at) throw new Error('أمر التحويل معتمد بالفعل.');
    this.ctx.db.run(
      `UPDATE manufacturing_interplant_transfers SET approved_by = ?, approved_at = ?, version = version + 1, updated_at = ? WHERE id = ?`,
      [actor?.id ?? null, new Date().toISOString(), new Date().toISOString(), id],
    );
    this.ctx.audit('اعتماد أمر تحويل بين المصانع', id, {});
    return this.mapTransfer(this.loadTransferRow(id)!);
  }

  public receiveInterplantTransfer(id: string, payload?: {
    quantityReceived?: number; receivedDate?: string;
    qualityResult?: 'PASS' | 'FAIL' | 'CONDITIONAL'; qualityNotes?: string;
    shortageQty?: number; damagedQty?: number; discrepancyNotes?: string;
  }): InterplantTransferSummary {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(WRITE_PERMS);
    const row = this.loadTransferRow(id);
    if (!row) throw new Error('أمر التحويل غير موجود.');
    if (row.status !== 'IN_TRANSIT') throw new Error('لا يمكن الاستلام قبل إرسال أمر التحويل.');

    const quantityReceived = payload?.quantityReceived == null ? Number(row.quantity) : Number(payload.quantityReceived);
    if (!Number.isFinite(quantityReceived) || quantityReceived <= 0) throw new Error('الكمية المستلمة غير صالحة.');
    if (quantityReceived > Number(row.quantity) + 1e-6) {
      throw new Error('الكمية المستلمة تتجاوز الكمية المرسلة (' + Number(row.quantity) + ').');
    }
    const shortage = Math.max(0, Number(payload?.shortageQty) || 0);
    const damaged = Math.max(0, Number(payload?.damagedQty) || 0);
    if (shortage + damaged > Number(row.quantity) + 1e-6) throw new Error('العجز والتلف يتجاوزان الكمية المرسلة.');
    if (shortage + damaged + quantityReceived > Number(row.quantity) + 1e-6) {
      throw new Error('المستلم + العجز + التالف يتجاوز الكمية المرسلة.');
    }
    if (payload?.qualityResult && !['PASS', 'FAIL', 'CONDITIONAL'].includes(payload.qualityResult)) {
      throw new Error('نتيجة فحص الجودة غير صالحة.');
    }
    if ((shortage > 0 || damaged > 0 || payload?.qualityResult === 'FAIL') && !payload?.discrepancyNotes?.trim() && !payload?.qualityNotes?.trim()) {
      throw new Error('سجّل ملاحظات الفرق أو فحص الجودة عند وجود عجز/تلف/رفض.');
    }

    const now = new Date().toISOString();
    let destinationWarehouseId: string | null = null;
    let stockReceived = 0;
    if (Number(row.stock_posted) === 1 && Number(row.stock_received) !== 1) {
      destinationWarehouseId = this.resolveSiteWarehouse(row.to_site_id);
      if (destinationWarehouseId) {
        const receiveTxId = this.postInterplantStock({
          direction: 'IN', warehouseId: destinationWarehouseId, productId: row.product_id, quantity: quantityReceived,
          referenceType: 'INTERPLANT_TRANSFER_RECEIVE', referenceId: id,
          description: `استلام تحويل بين المصانع ${row.transfer_number}`,
          actorId: actor?.id ?? 'system', branchId: row.branch_id ?? null,
          unitCost: Number(row.unit_transfer_price) > 0 ? Number(row.unit_transfer_price) / 100 : undefined,
        });
        stockReceived = receiveTxId ? 1 : 0;
      }
      // Whatever was neither received nor declared as shortage/damage goes back
      // to the source plant so no quantity is lost in transit.
      const unaccounted = Math.round((Number(row.quantity) - quantityReceived - shortage - damaged) * 1e6) / 1e6;
      if (unaccounted > 1e-6 && row.from_warehouse_id) {
        this.postInterplantStock({
          direction: 'IN', warehouseId: row.from_warehouse_id, productId: row.product_id, quantity: unaccounted,
          referenceType: 'INTERPLANT_TRANSFER_UNRECEIVED', referenceId: id,
          description: `إعادة كمية غير مستلمة من التحويل ${row.transfer_number}`,
          actorId: actor?.id ?? 'system', branchId: row.branch_id ?? null,
        });
      }
    }
    this.ctx.db.run(
      `UPDATE manufacturing_interplant_transfers
       SET status = 'RECEIVED', quantity_received = ?, received_date = ?, received_by = ?,
           quality_result = ?, quality_notes = ?, shortage_qty = ?, damaged_qty = ?, discrepancy_notes = ?,
           to_warehouse_id = COALESCE(?, to_warehouse_id), stock_received = MAX(stock_received, ?),
           version = version + 1, updated_at = ?
       WHERE id = ?`,
      [quantityReceived, payload?.receivedDate || localDateString(), actor?.id ?? null,
        payload?.qualityResult ?? null, payload?.qualityNotes?.trim() || null, shortage, damaged,
        payload?.discrepancyNotes?.trim() || null, destinationWarehouseId, stockReceived, now, id],
    );
    this.ctx.audit('استلام أمر تحويل بين المصانع', id, { quantityReceived, shortage, damaged, qualityResult: payload?.qualityResult ?? null, stockReceived: Boolean(stockReceived), warehouse: destinationWarehouseId });
    return this.mapTransfer(this.loadTransferRow(id)!);
  }

  /** إغلاق التحويل بعد تسوية الفروقات وإرجاع/احتساب العجز. */
  public closeInterplantTransfer(id: string, notes?: string): InterplantTransferSummary {
    this.ctx.guardWrites();
    this.ctx.requireAny(WRITE_PERMS);
    const row = this.loadTransferRow(id);
    if (!row) throw new Error('أمر التحويل غير موجود.');
    if (row.status !== 'RECEIVED') throw new Error('لا يُغلق التحويل قبل استلامه.');
    if (row.closed_at) throw new Error('أمر التحويل مغلق بالفعل.');
    const shortage = Number(row.shortage_qty) || 0;
    const damaged = Number(row.damaged_qty) || 0;
    if ((shortage > 0 || damaged > 0) && !row.discrepancy_notes && !notes?.trim()) {
      throw new Error('سجّل ملاحظات تسوية الفروقات قبل الإغلاق.');
    }
    this.ctx.db.run(
      `UPDATE manufacturing_interplant_transfers SET closed_at = ?, notes = COALESCE(?, notes), version = version + 1, updated_at = ? WHERE id = ?`,
      [new Date().toISOString(), notes?.trim() ? 'تسوية الإغلاق: ' + notes.trim() : null, new Date().toISOString(), id],
    );
    this.ctx.audit('إغلاق أمر تحويل بين المصانع', id, { shortage, damaged });
    return this.mapTransfer(this.loadTransferRow(id)!);
  }

  public cancelInterplantTransfer(id: string, reason?: string): InterplantTransferSummary {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(WRITE_PERMS);
    const row = this.loadTransferRow(id);
    if (!row) throw new Error('أمر التحويل غير موجود.');
    if (row.status === 'RECEIVED') throw new Error('لا يمكن إلغاء أمر تحويل مستلم.');
    if (row.status === 'CANCELLED') throw new Error('أمر التحويل ملغى بالفعل.');
    // Goods already left the source plant: put them back before cancelling.
    if (Number(row.stock_posted) === 1 && Number(row.stock_received) !== 1 && row.from_warehouse_id) {
      this.postInterplantStock({
        direction: 'IN', warehouseId: row.from_warehouse_id, productId: row.product_id, quantity: Number(row.quantity),
        referenceType: 'INTERPLANT_TRANSFER_CANCEL', referenceId: id,
        description: `إلغاء تحويل بين المصانع ${row.transfer_number}`,
        actorId: actor?.id ?? 'system', branchId: row.branch_id ?? null,
      });
    }
    this.ctx.db.run(
      `UPDATE manufacturing_interplant_transfers
       SET status = 'CANCELLED', notes = COALESCE(?, notes), version = version + 1, updated_at = ?
       WHERE id = ?`,
      ['سبب الإلغاء: ' + (reason?.trim() || 'غير مذكور'), new Date().toISOString(), id],
    );
    this.ctx.audit('إلغاء أمر تحويل بين المصانع', id, { reason: reason ?? null });
    return this.mapTransfer(this.loadTransferRow(id)!);
  }

  public getInterplantAnalytics(filter?: { siteId?: string; from?: string; to?: string }): InterplantAnalytics {
    const actor = this.ctx.requireAny(READ_PERMS);
    const scope = this.ctx.branchAccess.sqlScope('t.branch_id', undefined, actor);
    const where: string[] = [scope.clause];
    const params: unknown[] = [...scope.params];
    if (filter?.from) { where.push('t.created_at >= ?'); params.push(filter.from + 'T00:00:00'); }
    if (filter?.to) { where.push('t.created_at <= ?'); params.push(filter.to + 'T23:59:59'); }
    if (filter?.siteId) {
      where.push('(t.from_site_id = ? OR t.to_site_id = ?)');
      params.push(filter.siteId, filter.siteId);
    }
    const clause = ' WHERE ' + where.join(' AND ');

    const totalsRow = this.ctx.db.query<{ transfers: number; value: number; baseCost: number; margin: number }>(
      `SELECT COUNT(*) AS transfers,
              COALESCE(SUM(t.total_value), 0) AS value,
              COALESCE(SUM(t.base_cost), 0) AS baseCost,
              COALESCE(SUM(t.margin_value), 0) AS margin
       FROM manufacturing_interplant_transfers t${clause}`,
      params,
    )[0];

    const value = Number(totalsRow?.value || 0);
    const baseCost = Number(totalsRow?.baseCost || 0);
    const margin = Number(totalsRow?.margin || 0);

    const byRoute = this.ctx.db.query<any>(
      `SELECT t.from_site_id AS fromSiteId, fs.name AS fromSiteName,
              t.to_site_id AS toSiteId, ts.name AS toSiteName,
              COUNT(*) AS transfers,
              COALESCE(SUM(t.total_value), 0) AS value,
              COALESCE(SUM(t.margin_value), 0) AS margin
       FROM manufacturing_interplant_transfers t
       LEFT JOIN sites fs ON fs.id = t.from_site_id
       LEFT JOIN sites ts ON ts.id = t.to_site_id
       ${clause}
       GROUP BY t.from_site_id, t.to_site_id
       ORDER BY value DESC`,
      params,
    ).map((row) => ({
      fromSiteId: String(row.fromSiteId),
      fromSiteName: row.fromSiteName ? String(row.fromSiteName) : String(row.fromSiteId),
      toSiteId: String(row.toSiteId),
      toSiteName: row.toSiteName ? String(row.toSiteName) : String(row.toSiteId),
      transfers: Number(row.transfers || 0),
      value: Number(row.value || 0) / 100,
      margin: Number(row.margin || 0) / 100,
    }));

    const topProducts = this.ctx.db.query<any>(
      `SELECT t.product_id AS productId, p.name AS productName,
              COUNT(*) AS transfers, COALESCE(SUM(t.total_value), 0) AS value
       FROM manufacturing_interplant_transfers t
       LEFT JOIN products p ON p.id = t.product_id
       ${clause}
       GROUP BY t.product_id
       ORDER BY value DESC
       LIMIT 10`,
      params,
    ).map((row) => ({
      productId: String(row.productId),
      productName: row.productName ? String(row.productName) : String(row.productId),
      transfers: Number(row.transfers || 0),
      value: Number(row.value || 0) / 100,
    }));

    const byStatus = this.ctx.db.query<any>(
      `SELECT t.status AS status, COUNT(*) AS transfers, COALESCE(SUM(t.total_value), 0) AS value
       FROM manufacturing_interplant_transfers t${clause}
       GROUP BY t.status`,
      params,
    ).map((row) => ({
      status: String(row.status),
      transfers: Number(row.transfers || 0),
      value: Number(row.value || 0) / 100,
    }));

    return {
      totals: {
        transfers: Number(totalsRow?.transfers || 0),
        value: value / 100,
        baseCost: baseCost / 100,
        margin: margin / 100,
        marginPercent: baseCost > 0 ? round2((margin / baseCost) * 100) : null,
      },
      byRoute,
      topProducts,
      byStatus,
    };
  }

  // ─── تحويل الصفوف ────────────────────────────────────────────────────────

  /**
   * شبكة المصانع: الفائض/العجز لكل مصنع ولكل منتج، مع اقتراح أفضل تحويل
   * (المصدر الأكبر فائضًا → الهدف الأكبر عجزًا) وسعره وتقدير قيمته.
   * الأرقام من أرصدة مخازن المصانع وطلبات مواد أوامر الإنتاج.
   */
  public getInterplantNetwork(): {
    nodes: Array<{ siteId: string; siteName: string; surplus: number; deficit: number; products: Array<{ productId: string; productName: string; stock: number; demand: number; net: number }> }>;
    suggestions: InterplantNetworkSuggestion[];
  } {
    this.ctx.requireAny(READ_PERMS);
    const sites = this.ctx.db.query<{ id: string; name: string; branchId: string | null }>(
      `SELECT id, name, branch_id AS branchId FROM sites WHERE site_type = 'PLANT' AND is_active = 1 ORDER BY name`,
    );
    const stock = new Map<string, number>(); // siteId|productId
    const productNames = new Map<string, string>();
    for (const site of sites) {
      const warehouseIds = this.ctx.db.query<{ id: string }>(
        `SELECT id FROM warehouses WHERE site_id = ? OR (site_id IS NULL AND ? IS NOT NULL AND branch_id = ?)`,
        [site.id, site.branchId, site.branchId],
      ).map((row) => row.id);
      if (!warehouseIds.length) continue;
      const inClause = warehouseIds.map(() => '?').join(', ');
      for (const [table, qtyColumn] of [['stock_balances', 'quantity'], ['warehouse_stock', 'quantity_m2']] as const) {
        try {
          const rows = this.ctx.db.query<any>(
            `SELECT product_id AS productId, SUM(${qtyColumn}) AS qty FROM ${table}
             WHERE warehouse_id IN (${inClause}) GROUP BY product_id`,
            warehouseIds,
          );
          for (const row of rows) {
            const productId = String(row.productId);
            const nameRow = this.ctx.db.query<{ name: string }>('SELECT name FROM products WHERE id = ?', [productId])[0];
            if (nameRow) productNames.set(productId, nameRow.name);
            stock.set(`${site.id}|${productId}`, (stock.get(`${site.id}|${productId}`) ?? 0) + Number(row.qty || 0));
          }
          break; // first existing table wins
        } catch { /* fall back to the next table */ }
      }
    }
    const demand = new Map<string, number>();
    try {
      const rows = this.ctx.db.query<any>(
        `SELECT o.site_id AS siteId, m.product_id AS productId,
                SUM(MAX(0, m.planned_qty - COALESCE(m.consumed_qty, 0))) AS demand
         FROM production_order_materials m JOIN production_orders o ON o.id = m.order_id
         WHERE m.status IN ('SHORTAGE', 'PENDING') AND o.site_id IS NOT NULL
         GROUP BY o.site_id, m.product_id`,
      );
      for (const row of rows) demand.set(`${row.siteId}|${row.productId}`, Number(row.demand) || 0);
    } catch { /* materials table optional */ }

    const keys = new Set([...stock.keys(), ...demand.keys()]);
    const nodes = sites.map((site) => {
      const products: Array<{ productId: string; productName: string; stock: number; demand: number; net: number }> = [];
      for (const key of keys) {
        const [productSiteId, productId] = key.split('|');
        if (productSiteId !== site.id) continue;
        const stockQty = Math.round((stock.get(key) ?? 0) * 100) / 100;
        const demandQty = Math.round((demand.get(key) ?? 0) * 100) / 100;
        if (stockQty === 0 && demandQty === 0) continue;
        products.push({ productId, productName: productNames.get(productId) ?? productId, stock: stockQty, demand: demandQty, net: Math.round((stockQty - demandQty) * 100) / 100 });
      }
      products.sort((a, b) => b.net - a.net);
      return {
        siteId: site.id, siteName: site.name,
        surplus: Math.round(products.filter((p) => p.net > 0).reduce((sum, p) => sum + p.net, 0) * 100) / 100,
        deficit: Math.round(products.filter((p) => p.net < 0).reduce((sum, p) => sum - p.net, 0) * 100) / 100,
        products,
      };
    });

    const suggestions: InterplantNetworkSuggestion[] = [];
    for (const target of nodes) {
      for (const need of target.products.filter((p) => p.net < 0)) {
        const requiredQty = Math.abs(need.net);
        const sources = nodes
          .filter((source) => source.siteId !== target.siteId)
          .map((source) => ({ source, product: source.products.find((p) => p.productId === need.productId && p.net > 0) }))
          .filter((entry) => Boolean(entry.product))
          .sort((a, b) => (b.product?.net ?? 0) - (a.product?.net ?? 0));
        const best = sources[0];
        if (!best?.product) continue;
        const suggestedQty = Math.round(Math.min(best.product.net, requiredQty) * 100) / 100;
        if (suggestedQty <= 0) continue;
        let unitPrice = 0;
        try {
          unitPrice = this.resolveTransferPrice({ productId: need.productId, fromSiteId: best.source.siteId, toSiteId: target.siteId }).unitPrice;
        } catch { unitPrice = 0; }
        suggestions.push({
          productId: need.productId, productName: need.productName,
          fromSiteId: best.source.siteId, fromSiteName: best.source.siteName,
          toSiteId: target.siteId, toSiteName: target.siteName,
          availableQty: best.product.net, requiredQty, suggestedQty,
          unitPrice, estimatedValue: Math.round(unitPrice * suggestedQty),
          transitDays: 1,
        });
      }
    }
    suggestions.sort((a, b) => b.requiredQty - a.requiredQty);
    return { nodes, suggestions };
  }

  private loadRuleRow(id: string): any {
    return this.ctx.db.query<any>(`${RULE_SELECT} WHERE r.id = ?`, [id])[0];
  }

  private loadTransferRow(id: string): any {
    return this.ctx.db.query<any>(`${TRANSFER_SELECT} WHERE t.id = ?`, [id])[0];
  }

  private mapRule(row: any): TransferPriceRule {
    return {
      id: String(row.id),
      ruleName: String(row.rule_name ?? row.ruleName ?? ''),
      productId: row.product_id ?? null,
      productName: row.productName ?? null,
      categoryId: row.category_id ?? null,
      fromSiteId: row.from_site_id ?? null,
      fromSiteName: row.fromSiteName ?? null,
      toSiteId: row.to_site_id ?? null,
      toSiteName: row.toSiteName ?? null,
      method: (row.method ?? 'COST_PLUS') as TransferPriceMethod,
      markupPercent: Number(row.markup_percent ?? 0),
      fixedPrice: Number(row.fixed_price ?? 0),
      isActive: Number(row.is_active ?? 1) === 1,
      branchId: String(row.branch_id ?? ''),
      companyId: row.company_id ?? null,
      notes: row.notes ?? null,
      version: Number(row.version ?? 1),
      createdAt: String(row.created_at ?? ''),
      updatedAt: String(row.updated_at ?? ''),
    };
  }

  private mapTransfer(row: any): InterplantTransferSummary {
    return {
      id: String(row.id),
      transferNumber: String(row.transfer_number ?? ''),
      productId: String(row.product_id ?? ''),
      productName: row.productName ?? null,
      fromSiteId: String(row.from_site_id ?? ''),
      fromSiteName: row.fromSiteName ?? null,
      toSiteId: String(row.to_site_id ?? ''),
      toSiteName: row.toSiteName ?? null,
      quantity: Number(row.quantity ?? 0),
      quantityReceived: Number(row.quantity_received ?? 0),
      unitTransferPrice: Number(row.unit_transfer_price ?? 0),
      totalValue: Number(row.total_value ?? 0),
      baseCost: Number(row.base_cost ?? 0),
      marginValue: Number(row.margin_value ?? 0),
      pricingRuleId: row.pricing_rule_id ?? null,
      pricingMethod: row.pricing_method ?? null,
      status: (row.status ?? 'DRAFT') as InterplantTransferSummary['status'],
      transferDate: row.transfer_date ?? null,
      receivedDate: row.received_date ?? null,
      notes: row.notes ?? null,
      version: Number(row.version ?? 1),
      createdAt: String(row.created_at ?? ''),
      companyId: row.company_id ?? null,
      branchId: String(row.branch_id ?? ''),
      linkedInventoryTransferId: row.linked_inventory_transfer_id ?? null,
      updatedAt: String(row.updated_at ?? ''),
      reasonCode: row.reason_code ?? null,
      requestedBy: row.requested_by ?? null,
      approvedBy: row.approved_by ?? null,
      approvedAt: row.approved_at ?? null,
      carrierName: row.carrier_name ?? null,
      driverName: row.driver_name ?? null,
      vehicleRef: row.vehicle_ref ?? null,
      transportCost: Number(row.transport_cost ?? 0),
      handlingCost: Number(row.handling_cost ?? 0),
      batchRef: row.batch_ref ?? null,
      qualityResult: row.quality_result ?? null,
      qualityNotes: row.quality_notes ?? null,
      shortageQty: Number(row.shortage_qty ?? 0),
      damagedQty: Number(row.damaged_qty ?? 0),
      discrepancyNotes: row.discrepancy_notes ?? null,
      closedAt: row.closed_at ?? null,
      stockPosted: Number(row.stock_posted ?? 0),
      stockReceived: Number(row.stock_received ?? 0),
    } as InterplantTransfer;
  }
}
