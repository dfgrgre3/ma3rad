import { v4 as uuidv4 } from 'uuid';
import { round2 } from '../../finance/financials';
import { localDateString } from '../../../../utils/shared/date';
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
           created_by, version, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'DRAFT', ?, NULL, 0, ?, ?, ?, ?, 1, ?, ?)`,
        [
          id, transferNumber, input.productId, input.fromSiteId, input.toSiteId, quantity,
          unitPrice, totalValue, baseCost, marginValue, resolved.ruleId, resolved.method,
          transferDate, input.notes ?? null, branchId, fromSite?.companyId ?? null, actor?.id ?? null, now, now,
        ],
      );
    });

    this.ctx.audit('إنشاء أمر تحويل بين المصانع', id, { productId: input.productId, quantity, unitPrice });
    return this.getInterplantTransfer(id)!;
  }

  public sendInterplantTransfer(id: string): InterplantTransferSummary {
    this.ctx.guardWrites();
    this.ctx.requireAny(WRITE_PERMS);
    const row = this.loadTransferRow(id);
    if (!row) throw new Error('أمر التحويل غير موجود.');
    if (row.status !== 'DRAFT') throw new Error('لا يمكن إرسال أمر تحويل إلا من حالة المسودة.');
    this.ctx.db.run(
      "UPDATE manufacturing_interplant_transfers SET status = 'IN_TRANSIT', version = version + 1, updated_at = ? WHERE id = ?",
      [new Date().toISOString(), id],
    );
    this.ctx.audit('إرسال أمر تحويل بين المصانع', id, {});
    return this.mapTransfer(this.loadTransferRow(id)!);
  }

  public receiveInterplantTransfer(id: string, payload?: { quantityReceived?: number; receivedDate?: string }): InterplantTransferSummary {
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

    const now = new Date().toISOString();
    this.ctx.db.run(
      `UPDATE manufacturing_interplant_transfers
       SET status = 'RECEIVED', quantity_received = ?, received_date = ?, received_by = ?,
           version = version + 1, updated_at = ?
       WHERE id = ?`,
      [quantityReceived, payload?.receivedDate || localDateString(), actor?.id ?? null, now, id],
    );
    this.ctx.audit('استلام أمر تحويل بين المصانع', id, { quantityReceived });
    return this.mapTransfer(this.loadTransferRow(id)!);
  }

  public cancelInterplantTransfer(id: string, reason?: string): InterplantTransferSummary {
    this.ctx.guardWrites();
    this.ctx.requireAny(WRITE_PERMS);
    const row = this.loadTransferRow(id);
    if (!row) throw new Error('أمر التحويل غير موجود.');
    if (row.status === 'RECEIVED') throw new Error('لا يمكن إلغاء أمر تحويل مستلم.');
    if (row.status === 'CANCELLED') throw new Error('أمر التحويل ملغى بالفعل.');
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
    } as InterplantTransfer;
  }
}
