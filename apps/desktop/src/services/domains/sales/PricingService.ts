import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { v4 as uuidv4 } from 'uuid';
import { AuthService } from '../auth/AuthService';
import { PermissionService } from '../auth/PermissionService';
import { localDateString } from '../../../utils/shared/date';
import { unscaleMoneyRow } from '../../../utils/money';

export interface PriceList {
  id: string;
  code: string;
  name: string;
  customerType: 'RETAIL' | 'WHOLESALE' | 'CONTRACTOR' | 'VIP' | 'PROJECT';
  currency: string;
  validFrom?: string | null;
  validTo?: string | null;
  isDefault: boolean;
  isActive: boolean;
  notes?: string | null;
  itemsCount: number;
  createdAt: string;
}

export interface PriceListItem {
  id: string;
  priceListId: string;
  productId: string;
  productName?: string;
  productSku?: string;
  priceM2: number;
  priceBox: number;
  minQuantityM2: number;
}

export interface Promotion {
  id: string;
  code: string;
  name: string;
  promotionType: 'PERCENTAGE' | 'FIXED_AMOUNT' | 'BUY_X_GET_Y' | 'BUNDLE_PRICE';
  discountPercentage: number;
  discountAmount: number;
  bundlePrice: number;
  buyQuantity: number;
  getQuantity: number;
  minOrderAmount: number;
  appliesTo: 'ALL' | 'PRODUCTS' | 'CATEGORIES' | 'BRANDS';
  startsAt: string;
  endsAt: string;
  usageLimit?: number | null;
  usageCount: number;
  isActive: boolean;
  notes?: string | null;
  createdAt: string;
  currentlyRunning?: boolean;
  /** Hard cap on the discount one use can give (major units); null = no cap. */
  maxDiscountAmount?: number | null;
  /** Optional time-of-day window (HH:mm) and days of week (0 = Sunday … 6 = Saturday). */
  startTime?: string | null;
  endTime?: string | null;
  weekdays?: number[];
  /** Empty = every branch. */
  branchIds?: string[];
  /** Empty = every customer. */
  customerIds?: string[];
}

export interface PromotionRestrictionsInput {
  maxDiscountAmount?: number | null;
  startTime?: string | null;
  endTime?: string | null;
  weekdays?: number[];
  branchIds?: string[];
  customerIds?: string[];
}

/** Where/when/for whom the cart is being priced — promotions with restrictions only apply when the context matches. */
export interface PromotionContext {
  branchId?: string | null;
  customerId?: string | null;
  now?: Date;
}

export interface PromotionUsageRow {
  id: string;
  invoiceId: string | null;
  invoiceNumber: string | null;
  couponCode: string | null;
  discountAmount: number;
  usedAt: string;
  reversed: boolean;
}

export interface PromotionReportRow {
  promotionId: string;
  code: string;
  name: string;
  couponCode: string | null;
  isActive: boolean;
  uses: number;
  reversedUses: number;
  totalDiscount: number;
  usageLimit: number | null;
}

export interface AppliedPromotion {
  promotionId: string;
  name: string;
  type: Promotion['promotionType'];
  discountAmount: number;
}

export interface PromotionCartItem {
  productId: string;
  categoryId?: string | null;
  brandId?: string | null;
  qty: number;
  unitPrice: number;
  amount: number;
}

export class PricingService {
  private db = DatabaseManager.getInstance();

  public getPriceLists(): PriceList[] {
    return this.db.query<PriceList>(
      `SELECT pl.*,
        (SELECT COUNT(*) FROM price_list_items i WHERE i.price_list_id = pl.id) AS items_count
       FROM price_lists pl ORDER BY pl.is_default DESC, pl.name`
    ).map((r) => ({ ...r, isDefault: Boolean(r.isDefault), isActive: Boolean(r.isActive) }));
  }

  public createPriceList(input: {
    name: string; customerType?: PriceList['customerType']; validFrom?: string; validTo?: string;
    isDefault?: boolean; notes?: string;
  }): PriceList {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'ui.pricing.pricing.update');
    if (!input.name.trim()) throw new Error('اسم قائمة الأسعار مطلوب.');
    const validFrom = this.normalizeDate(input.validFrom, 'تاريخ البداية');
    const validTo = this.normalizeDate(input.validTo, 'تاريخ النهاية');
    this.assertDateRange(validFrom, validTo);

    const id = `pl_${uuidv4().substring(0, 8)}`;
    return this.db.executeTransaction((db) => {
      const code = db.nextNumber('PL');
      const previousDefaults = input.isDefault ? db.query<any>('SELECT * FROM price_lists WHERE is_default = 1') : [];
      if (input.isDefault) db.run(`UPDATE price_lists SET is_default = 0`);
      db.run(
        `INSERT INTO price_lists (id, code, name, customer_type, valid_from, valid_to, is_default, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id, code, input.name.trim(), input.customerType || 'RETAIL',
          validFrom, validTo, input.isDefault ? 1 : 0, input.notes || null,
        ]
      );
      this.auditPriceChange(db, actor, 'Create price list', id, null, {
        name: input.name.trim(), customerType: input.customerType || 'RETAIL', validFrom, validTo,
        isDefault: Boolean(input.isDefault), notes: input.notes || null,
      });
      for (const previous of previousDefaults) {
        this.auditPriceChange(db, actor, 'Unset default price list', previous.id, previous, { ...previous, is_default: 0 });
      }
      return this.getPriceLists().find((p) => p.id === id)!;
    });
  }

  public updatePriceList(id: string, patch: Partial<PriceList>): void {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'ui.pricing.pricing.update');
    this.db.executeTransaction((db) => {
      const old = db.query<any>('SELECT * FROM price_lists WHERE id = ?', [id])[0];
      if (!old) throw new Error('Price list not found.');
      const has = (key: keyof PriceList) => Object.prototype.hasOwnProperty.call(patch, key);
      const sets = (key: keyof PriceList) => has(key) && patch[key] !== undefined;
      const nextValidFrom = sets('validFrom') ? this.normalizeDate(patch.validFrom, 'Start date') : old.valid_from;
      const nextValidTo = sets('validTo') ? this.normalizeDate(patch.validTo, 'End date') : old.valid_to;
      this.assertDateRange(nextValidFrom, nextValidTo);
      if (patch.name !== undefined && !String(patch.name).trim()) throw new Error('Price list name is required.');
      const previousDefaults = patch.isDefault ? db.query<any>('SELECT * FROM price_lists WHERE is_default = 1 AND id != ?', [id]) : [];
      if (patch.isDefault) db.run('UPDATE price_lists SET is_default = 0');

      const assignments: string[] = [];
      const values: any[] = [];
      const set = (column: string, value: any) => { assignments.push(`${column} = ?`); values.push(value); };
      if (patch.name !== undefined) set('name', String(patch.name).trim());
      if (patch.customerType !== undefined) set('customer_type', patch.customerType);
      if (sets('validFrom')) set('valid_from', nextValidFrom);
      if (sets('validTo')) set('valid_to', nextValidTo);
      if (patch.isDefault !== undefined) set('is_default', patch.isDefault ? 1 : 0);
      if (patch.isActive !== undefined) set('is_active', patch.isActive ? 1 : 0);
      if (patch.notes !== undefined) set('notes', patch.notes);
      if (!assignments.length) return;
      assignments.push('updated_at = ?');
      values.push(new Date().toISOString(), id);
      db.run(`UPDATE price_lists SET ${assignments.join(', ')} WHERE id = ?`, values);
      const updated = db.query<any>('SELECT * FROM price_lists WHERE id = ?', [id])[0];
      this.auditPriceChange(db, actor, 'Update price list', id, old, updated);
      for (const previous of previousDefaults) {
        this.auditPriceChange(db, actor, 'Unset default price list', previous.id, previous, { ...previous, is_default: 0 });
      }
    });
  }

  public togglePriceList(id: string, active: boolean): void {
    this.updatePriceList(id, { isActive: active });
  }

  public getPriceListItems(priceListId: string): PriceListItem[] {
    return this.db.query<PriceListItem>(
      `SELECT i.*, p.name AS product_name, p.sku AS product_sku
       FROM price_list_items i JOIN products p ON p.id = i.product_id
       WHERE i.price_list_id = ? ORDER BY p.name`,
      [priceListId]
    ).map((r: any) => unscaleMoneyRow(r, ['priceM2','priceBox','price_m2','price_box']));
  }

  public addPriceListItem(input: { priceListId: string; productId: string; priceM2: number; priceBox?: number; minQuantityM2?: number }): void {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'ui.pricing.pricing.update');
    const priceM2 = Number(input.priceM2);
    const priceBox = input.priceBox === undefined ? 0 : Number(input.priceBox);
    const minQuantityM2 = input.minQuantityM2 === undefined ? 0 : Number(input.minQuantityM2);
    if (!Number.isFinite(priceM2) || priceM2 <= 0) throw new Error('Meter price must be a finite number greater than zero.');
    if (!Number.isFinite(priceBox) || priceBox < 0) throw new Error('Box price must be a finite non-negative number.');
    if (!Number.isFinite(minQuantityM2) || minQuantityM2 < 0) throw new Error('Minimum quantity must be a finite non-negative number.');
    const existing = this.db.query(
      `SELECT id FROM price_list_items WHERE price_list_id = ? AND product_id = ? AND min_quantity_m2 = ?`,
      [input.priceListId, input.productId, minQuantityM2]
    )[0];
    if (existing) throw new Error('هذا الصنف موجود بالفعل في القائمة بنفس حد الكمية.');

    const id = `pli_${uuidv4().substring(0, 8)}`;
    this.db.executeTransaction((db) => {
      db.run(
        `INSERT INTO price_list_items (id, price_list_id, product_id, price_m2, price_box, min_quantity_m2)
         VALUES (?, ?, ?, ROUND(?*100), ROUND(?*100), ?)`,
        [id, input.priceListId, input.productId, priceM2, priceBox, minQuantityM2]
      );
      this.auditPriceChange(db, actor, 'Add price list item', id, null, {
        priceListId: input.priceListId, productId: input.productId, priceM2, priceBox, minQuantityM2,
      });
    });
  }

  public deletePriceListItem(id: string): void {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'ui.pricing.pricing.update');
    this.db.executeTransaction((db) => {
      const old = db.query<any>('SELECT * FROM price_list_items WHERE id = ?', [id]).map((r: any) => unscaleMoneyRow(r, ['price_m2','priceM2','price_box','priceBox']))[0];
      if (!old) return;
      db.run('DELETE FROM price_list_items WHERE id = ?', [id]);
      this.auditPriceChange(db, actor, 'Delete price list item', id, old, null);
    });
  }

  public getPromotions(search = ''): Promotion[] {
    PermissionService.require(AuthService.requireAuth(), 'ui.promotions.promotions.view');
    return this.queryPromotions(search);
  }

  private queryPromotions(search = ''): Promotion[] {
    let sql = `SELECT * FROM promotions WHERE 1 = 1`;
    const params: any[] = [];
    if (search.trim()) {
      sql += ` AND (name LIKE ? OR code LIKE ? OR notes LIKE ?)`;
      const term = `%${search.trim()}%`;
      params.push(term, term, term);
    }
    sql += ` ORDER BY starts_at DESC`;
    const today = localDateString();
    const rows = this.db.query<any>(sql, params);
    const ids = rows.map((p) => p.id);
    const branchRows = ids.length ? this.db.query<{ promotionId: string; branchId: string }>(
      `SELECT promotion_id AS promotionId, branch_id AS branchId FROM promotion_branches WHERE promotion_id IN (${ids.map(() => '?').join(',')})`, ids) : [];
    const customerRows = ids.length ? this.db.query<{ promotionId: string; customerId: string }>(
      `SELECT promotion_id AS promotionId, customer_id AS customerId FROM promotion_customers WHERE promotion_id IN (${ids.map(() => '?').join(',')})`, ids) : [];
    return rows.map((p) => ({
      ...p,
      discountAmount: (Number(p.discountAmount) || 0) / 100,
      minOrderAmount: (Number(p.minOrderAmount) || 0) / 100,
      bundlePrice: (Number(p.discountAmount) || 0) / 100,
      isActive: Boolean(p.isActive),
      currentlyRunning: Boolean(p.isActive) && p.startsAt <= today && p.endsAt >= today,
      maxDiscountAmount: p.maxDiscountAmount == null ? null : Number(p.maxDiscountAmount) / 100,
      startTime: p.startTime ?? null,
      endTime: p.endTime ?? null,
      weekdays: p.weekdays ? String(p.weekdays).split(',').filter((d) => d !== '').map(Number) : [],
      branchIds: branchRows.filter((b) => b.promotionId === p.id).map((b) => b.branchId),
      customerIds: customerRows.filter((c) => c.promotionId === p.id).map((c) => c.customerId),
    }));
  }

  public createPromotion(input: {
    name: string; promotionType: Promotion['promotionType']; discountPercentage?: number;
    discountAmount?: number; bundlePrice?: number; buyQuantity?: number; getQuantity?: number; minOrderAmount?: number;
    appliesTo?: Promotion['appliesTo']; startsAt: string; endsAt: string;
    usageLimit?: number; notes?: string; couponCode?: string; targetIds?: string[];
  } & PromotionRestrictionsInput): Promotion {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'ui.promotions.promotions.manage');
    if (!input.name.trim()) throw new Error('اسم العرض مطلوب.');
    if (!input.startsAt || !input.endsAt) throw new Error('تواريخ بداية ونهاية العرض مطلوبة.');
    if (input.endsAt < input.startsAt) throw new Error('تاريخ النهاية يجب أن يكون بعد البداية.');
    if (input.promotionType === 'PERCENTAGE' && (!(Number(input.discountPercentage) > 0) || Number(input.discountPercentage) > 100)) throw new Error('نسبة الخصم يجب أن تكون بين 0 و100.');
    if (input.promotionType === 'FIXED_AMOUNT' && !(Number(input.discountAmount) > 0)) throw new Error('مبلغ الخصم يجب أن يكون أكبر من صفر.');
    if (input.promotionType === 'BUY_X_GET_Y' && (!(Number(input.buyQuantity) > 0) || !(Number(input.getQuantity) > 0))) throw new Error('كميتا الشراء والمجاني يجب أن تكونا أكبر من صفر.');
    if (input.promotionType === 'BUNDLE_PRICE' && (!(Number(input.bundlePrice) > 0) || !(Number(input.buyQuantity) > 0))) throw new Error('سعر الحزمة وعدد وحداتها يجب أن يكونا أكبر من صفر.');
    const targets = Array.from(new Set((input.targetIds || []).map((targetId) => targetId.trim()).filter(Boolean)));
    if (input.appliesTo && input.appliesTo !== 'ALL' && targets.length === 0) throw new Error('العناصر المستهدفة مطلوبة.');
    const restrictions = this.normalizeRestrictions(input);

    const id = `promo_${uuidv4().substring(0, 8)}`;
    return this.db.executeTransaction((db) => {
      const code = db.nextNumber('PROMO');
      db.run(
        `INSERT INTO promotions (
          id, code, name, promotion_type, discount_percentage, discount_amount,
          buy_quantity, get_quantity, min_order_amount, applies_to, starts_at, ends_at,
          usage_limit, notes, created_by, coupon_code
        ) VALUES (?, ?, ?, ?, ?, ROUND(?*100), ?, ?, ROUND(?*100), ?, ?, ?, ?, ?, ?, ?)`,
        [
          id, code, input.name.trim(), input.promotionType, input.discountPercentage || 0,
          input.promotionType === 'BUNDLE_PRICE' ? (input.bundlePrice || 0) : (input.discountAmount || 0), input.buyQuantity || 0, input.getQuantity || 0,
          input.minOrderAmount || 0, input.appliesTo || 'ALL', input.startsAt, input.endsAt,
          input.usageLimit ?? null, input.notes || null, actor.id, input.couponCode?.trim() || null,
        ]
      );
      const targetType = input.appliesTo === 'PRODUCTS' ? 'PRODUCT' : input.appliesTo === 'CATEGORIES' ? 'CATEGORY' : 'BRAND';
      for (const targetId of targets) {
        db.run('INSERT INTO promotion_targets (id, promotion_id, target_type, target_id) VALUES (?, ?, ?, ?)',
          [`pt_${uuidv4().substring(0, 8)}`, id, targetType, targetId]);
      }
      this.saveRestrictions(db, id, restrictions);
      this.auditPromotion(actor, 'إنشاء عرض', id, { name: input.name.trim(), type: input.promotionType });
      return this.queryPromotions().find((p) => p.id === id)!;
    });
  }

  /** Validate restriction inputs (cap, time window, weekdays, branches, customers) and normalise them for storage. */
  private normalizeRestrictions(input: PromotionRestrictionsInput) {
    const cap = input.maxDiscountAmount;
    if (cap != null && (!Number.isFinite(Number(cap)) || Number(cap) < 0)) throw new Error('الحد الأقصى للخصم غير صالح.');
    const time = /^([01]\d|2[0-3]):[0-5]\d$/;
    const startTime = input.startTime || null;
    const endTime = input.endTime || null;
    if ((startTime && !time.test(startTime)) || (endTime && !time.test(endTime))) throw new Error('صيغة الوقت يجب أن تكون HH:mm.');
    if ((startTime && !endTime) || (!startTime && endTime)) throw new Error('حدد وقت البداية ووقت النهاية معًا.');
    const weekdays = Array.from(new Set((input.weekdays || []).map(Number)));
    if (weekdays.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) throw new Error('أيام الأسبوع غير صالحة.');
    return {
      maxDiscountMinor: cap == null || cap === ('' as unknown) ? null : Math.round(Number(cap) * 100),
      startTime, endTime,
      weekdays: weekdays.length ? weekdays.sort().join(',') : null,
      branchIds: Array.from(new Set((input.branchIds || []).filter(Boolean))),
      customerIds: Array.from(new Set((input.customerIds || []).filter(Boolean))),
    };
  }

  private saveRestrictions(db: DatabaseManager, promotionId: string, r: ReturnType<PricingService['normalizeRestrictions']>): void {
    db.run(
      `UPDATE promotions SET max_discount_amount = ?, start_time = ?, end_time = ?, weekdays = ? WHERE id = ?`,
      [r.maxDiscountMinor, r.startTime, r.endTime, r.weekdays, promotionId]
    );
    db.run(`DELETE FROM promotion_branches WHERE promotion_id = ?`, [promotionId]);
    for (const branchId of r.branchIds) db.run(`INSERT INTO promotion_branches (promotion_id, branch_id) VALUES (?, ?)`, [promotionId, branchId]);
    db.run(`DELETE FROM promotion_customers WHERE promotion_id = ?`, [promotionId]);
    for (const customerId of r.customerIds) db.run(`INSERT INTO promotion_customers (promotion_id, customer_id) VALUES (?, ?)`, [promotionId, customerId]);
  }

  private auditPromotion(actor: { id: string; fullName?: string }, action: string, recordId: string, values: object): void {
    try {
      this.db.run(
        `INSERT INTO audit_logs (id, user_id, user_name, action, module, record_id, new_values) VALUES (?, ?, ?, ?, 'PRICING', ?, ?)`,
        [`aud_${uuidv4().substring(0, 8)}`, actor.id, actor.fullName ?? actor.id, action, recordId, JSON.stringify(values)]
      );
    } catch { /* audit is best-effort */ }
  }

  /** Edit a promotion. Usage counters and history are kept. */
  public updatePromotion(id: string, input: {
    name: string; promotionType: Promotion['promotionType']; discountPercentage?: number;
    discountAmount?: number; bundlePrice?: number; buyQuantity?: number; getQuantity?: number; minOrderAmount?: number;
    appliesTo?: Promotion['appliesTo']; startsAt: string; endsAt: string;
    usageLimit?: number | null; notes?: string; couponCode?: string; targetIds?: string[];
  } & PromotionRestrictionsInput): Promotion {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'ui.promotions.promotions.manage');
    const existing = this.queryPromotions().find((p) => p.id === id);
    if (!existing) throw new Error('العرض غير موجود.');
    if (!input.name.trim()) throw new Error('اسم العرض مطلوب.');
    if (!input.startsAt || !input.endsAt) throw new Error('تواريخ بداية ونهاية العرض مطلوبة.');
    if (input.endsAt < input.startsAt) throw new Error('تاريخ النهاية يجب أن يكون بعد البداية.');
    if (input.promotionType === 'PERCENTAGE' && (!(Number(input.discountPercentage) > 0) || Number(input.discountPercentage) > 100)) throw new Error('نسبة الخصم يجب أن تكون بين 0 و100.');
    if (input.promotionType === 'FIXED_AMOUNT' && !(Number(input.discountAmount) > 0)) throw new Error('مبلغ الخصم يجب أن يكون أكبر من صفر.');
    if (input.promotionType === 'BUY_X_GET_Y' && (!(Number(input.buyQuantity) > 0) || !(Number(input.getQuantity) > 0))) throw new Error('كميتا الشراء والمجاني يجب أن تكونا أكبر من صفر.');
    if (input.promotionType === 'BUNDLE_PRICE' && (!(Number(input.bundlePrice) > 0) || !(Number(input.buyQuantity) > 0))) throw new Error('سعر الحزمة وعدد وحداتها يجب أن يكونا أكبر من صفر.');
    const targets = Array.from(new Set((input.targetIds || []).map((t) => t.trim()).filter(Boolean)));
    if (input.appliesTo && input.appliesTo !== 'ALL' && targets.length === 0) throw new Error('العناصر المستهدفة مطلوبة.');
    if (input.usageLimit != null && input.usageLimit > 0 && input.usageLimit < existing.usageCount) throw new Error(`حد الاستخدام أقل من عدد الاستخدامات الحالية (${existing.usageCount}).`);
    const restrictions = this.normalizeRestrictions(input);
    const coupon = input.couponCode?.trim() || null;
    if (coupon) {
      const clash = this.db.query<{ id: string }>(`SELECT id FROM promotions WHERE UPPER(coupon_code) = UPPER(?) AND id <> ?`, [coupon, id])[0];
      if (clash) throw new Error('كود القسيمة مستخدم في عرض آخر.');
    }
    return this.db.executeTransaction((db) => {
      db.run(
        `UPDATE promotions SET name = ?, promotion_type = ?, discount_percentage = ?, discount_amount = ROUND(?*100),
           buy_quantity = ?, get_quantity = ?, min_order_amount = ROUND(?*100), applies_to = ?, starts_at = ?, ends_at = ?,
           usage_limit = ?, notes = ?, coupon_code = ? WHERE id = ?`,
        [input.name.trim(), input.promotionType, input.discountPercentage || 0,
          input.promotionType === 'BUNDLE_PRICE' ? (input.bundlePrice || 0) : (input.discountAmount || 0),
          input.buyQuantity || 0, input.getQuantity || 0, input.minOrderAmount || 0, input.appliesTo || 'ALL',
          input.startsAt, input.endsAt, input.usageLimit ?? null, input.notes || null, coupon, id]
      );
      db.run(`DELETE FROM promotion_targets WHERE promotion_id = ?`, [id]);
      const targetType = input.appliesTo === 'PRODUCTS' ? 'PRODUCT' : input.appliesTo === 'CATEGORIES' ? 'CATEGORY' : 'BRAND';
      if (input.appliesTo && input.appliesTo !== 'ALL') {
        for (const targetId of targets) {
          db.run('INSERT INTO promotion_targets (id, promotion_id, target_type, target_id) VALUES (?, ?, ?, ?)', [`pt_${uuidv4().substring(0, 8)}`, id, targetType, targetId]);
        }
      }
      this.saveRestrictions(db, id, restrictions);
      this.auditPromotion(actor, 'تعديل عرض', id, { name: input.name.trim() });
      return this.queryPromotions().find((p) => p.id === id)!;
    });
  }

  /** Copy a promotion (inactive, usage reset, coupon code cleared so codes stay unique). */
  public duplicatePromotion(id: string): Promotion {
    const src = this.queryPromotions().find((p) => p.id === id);
    if (!src) throw new Error('العرض غير موجود.');
    const targets = src.appliesTo === 'ALL' ? [] : this.db.query<{ targetId: string }>(`SELECT target_id AS targetId FROM promotion_targets WHERE promotion_id = ?`, [id]).map((t) => t.targetId);
    const copy = this.createPromotion({
      name: `${src.name} (نسخة)`, promotionType: src.promotionType, discountPercentage: src.discountPercentage,
      discountAmount: src.discountAmount, bundlePrice: src.promotionType === 'BUNDLE_PRICE' ? src.bundlePrice : undefined,
      buyQuantity: src.buyQuantity, getQuantity: src.getQuantity, minOrderAmount: src.minOrderAmount,
      appliesTo: src.appliesTo, startsAt: src.startsAt, endsAt: src.endsAt, usageLimit: src.usageLimit ?? undefined,
      notes: src.notes ?? undefined, targetIds: targets,
      maxDiscountAmount: src.maxDiscountAmount, startTime: src.startTime, endTime: src.endTime, weekdays: src.weekdays,
      branchIds: src.branchIds, customerIds: src.customerIds,
    });
    this.togglePromotion(copy.id, false);
    return { ...copy, isActive: false, currentlyRunning: false };
  }

  /** Individual uses of a promotion / coupon (one row per invoice that applied it). */
  public getPromotionUsage(promotionId: string): PromotionUsageRow[] {
    PermissionService.require(AuthService.requireAuth(), 'ui.promotions.promotions.view');
    return this.db.query<any>(
      `SELECT pu.id, pu.invoice_id AS invoiceId, si.invoice_number AS invoiceNumber, pu.coupon_code AS couponCode,
              pu.discount_amount AS discountMinor, pu.created_at AS usedAt, pu.reversed_at AS reversedAt
       FROM promotion_usage pu LEFT JOIN sales_invoices si ON si.id = pu.invoice_id
       WHERE pu.promotion_id = ? ORDER BY pu.created_at DESC LIMIT 500`, [promotionId]
    ).map((r: any) => ({
      id: r.id, invoiceId: r.invoiceId, invoiceNumber: r.invoiceNumber, couponCode: r.couponCode,
      discountAmount: (Number(r.discountMinor) || 0) / 100, usedAt: r.usedAt, reversed: !!r.reversedAt,
    }));
  }

  /** Per-promotion summary: uses, reversed uses and total discount given. */
  public getPromotionsReport(): PromotionReportRow[] {
    PermissionService.require(AuthService.requireAuth(), 'ui.promotions.promotions.view');
    return this.db.query<any>(
      `SELECT p.id AS promotionId, p.code, p.name, p.coupon_code AS couponCode, p.is_active AS isActive, p.usage_limit AS usageLimit,
              COUNT(pu.id) AS uses,
              COALESCE(SUM(CASE WHEN pu.reversed_at IS NOT NULL THEN 1 ELSE 0 END), 0) AS reversedUses,
              COALESCE(SUM(CASE WHEN pu.reversed_at IS NULL THEN pu.discount_amount ELSE 0 END), 0) AS discountMinor
       FROM promotions p LEFT JOIN promotion_usage pu ON pu.promotion_id = p.id
       GROUP BY p.id ORDER BY discountMinor DESC, p.name`
    ).map((r: any) => ({
      promotionId: r.promotionId, code: r.code, name: r.name, couponCode: r.couponCode ?? null, isActive: !!r.isActive,
      uses: Number(r.uses) || 0, reversedUses: Number(r.reversedUses) || 0, totalDiscount: (Number(r.discountMinor) || 0) / 100,
      usageLimit: r.usageLimit ?? null,
    }));
  }

  public togglePromotion(id: string, active: boolean): void {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'ui.promotions.promotions.manage');
    this.db.run(`UPDATE promotions SET is_active = ? WHERE id = ?`, [active ? 1 : 0, id]);
  }

  public deletePromotion(id: string): void {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'ui.promotions.promotions.manage');
    this.db.run(`DELETE FROM promotions WHERE id = ?`, [id]);
  }

  public getCustomerOverrides(customerId: string): Array<{ id: string; productId: string; productName: string; priceM2: number; validFrom?: string | null; validTo?: string | null }> {
    PermissionService.require(AuthService.requireAuth(), 'ui.pricing.pricing.view');
    return this.db.query(
      `SELECT o.id, o.product_id AS productId, p.name AS productName, o.price_m2 / 100.0 AS priceM2,
              o.valid_from AS validFrom, o.valid_to AS validTo
       FROM customer_price_overrides o JOIN products p ON p.id = o.product_id
       WHERE o.customer_id = ? ORDER BY p.name`,
      [customerId]
    );
  }

  public setCustomerOverride(input: { customerId: string; productId: string; priceM2: number; validFrom?: string | null; validTo?: string | null; notes?: string }): void {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'ui.pricing.pricing.update');
    const priceM2 = Number(input.priceM2);
    if (!Number.isFinite(priceM2) || priceM2 <= 0) throw new Error('Customer override price must be a finite number greater than zero.');
    const validFrom = this.normalizeDate(input.validFrom, 'Start date');
    const validTo = this.normalizeDate(input.validTo, 'End date');
    this.assertDateRange(validFrom, validTo);
    if (!input.customerId || !input.productId) throw new Error('Customer and product are required for a price override.');
    this.db.executeTransaction((db) => {
      const old = db.query<any>(
        'SELECT * FROM customer_price_overrides WHERE customer_id = ? AND product_id = ?', [input.customerId, input.productId]
      ).map((r: any) => unscaleMoneyRow(r, ['price_m2','priceM2']))[0] || null;
      db.run(
        `INSERT INTO customer_price_overrides (id, customer_id, product_id, price_m2, valid_from, valid_to, approved_by, notes)
         VALUES (?, ?, ?, ROUND(?*100), ?, ?, ?, ?)
         ON CONFLICT(customer_id, product_id) DO UPDATE SET price_m2 = excluded.price_m2,
           valid_from = excluded.valid_from, valid_to = excluded.valid_to, approved_by = excluded.approved_by, notes = excluded.notes`,
        [uuidv4(), input.customerId, input.productId, priceM2, validFrom, validTo, actor.id, input.notes ?? old?.notes ?? null]
      );
      const updated = db.query<any>(
        'SELECT * FROM customer_price_overrides WHERE customer_id = ? AND product_id = ?', [input.customerId, input.productId]
      ).map((r: any) => unscaleMoneyRow(r, ['price_m2','priceM2']))[0];
      this.auditPriceChange(db, actor, old ? 'Update customer price override' : 'Create customer price override', updated.id, old, updated);
    });
  }

  public deleteCustomerOverride(customerId: string, productId: string): void {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'ui.pricing.pricing.update');
    this.db.executeTransaction((db) => {
      const old = db.query<any>(
        'SELECT * FROM customer_price_overrides WHERE customer_id = ? AND product_id = ?', [customerId, productId]
      ).map((r: any) => unscaleMoneyRow(r, ['price_m2','priceM2']))[0];
      if (!old) return;
      db.run('DELETE FROM customer_price_overrides WHERE customer_id = ? AND product_id = ?', [customerId, productId]);
      this.auditPriceChange(db, actor, 'Delete customer price override', old.id, old, null);
    });
  }

  /**
   * Resolve the best applicable unit price for a product:
   * customer override → matching active price list (best min-qty tier) → default list → product base price.
   */
  public getEffectivePrice(productId: string, customerId?: string | null, quantityM2 = 0): {
    priceM2: number; priceBox?: number; source: 'OVERRIDE' | 'PRICE_LIST' | 'DEFAULT_LIST' | 'BASE';
    listName?: string; originalPrice: number;
  } {
    const product = this.db.query<any>(`SELECT selling_price_m2 / 100.0 AS basePrice, category_id AS categoryId, brand_id AS brandId FROM products WHERE id = ?`, [productId])[0];
    const basePrice = Number(product?.basePrice) || 0;
    const today = localDateString();

    if (customerId) {
      const override = this.db.query<any>(
        `SELECT price_m2 / 100.0 AS price FROM customer_price_overrides
         WHERE customer_id = ? AND product_id = ?
           AND (valid_from IS NULL OR valid_from <= ?) AND (valid_to IS NULL OR valid_to >= ?)`,
        [customerId, productId, today, today]
      )[0];
      if (override && Number(override.price) > 0) {
        return { priceM2: Number(override.price), source: 'OVERRIDE', originalPrice: basePrice };
      }
    }

    // Explicit price list assigned to the customer (customers.price_list_id) wins over the type-based list.
    if (customerId) {
      const assigned = this.db.query<any>(
        `SELECT i.price_m2 / 100.0 AS price, i.price_box / 100.0 AS priceBox, pl.name AS listName
         FROM customers c
         JOIN price_lists pl ON pl.id = c.price_list_id
         JOIN price_list_items i ON i.price_list_id = pl.id
         WHERE c.id = ? AND i.product_id = ? AND pl.is_active = 1
           AND (pl.valid_from IS NULL OR pl.valid_from <= ?) AND (pl.valid_to IS NULL OR pl.valid_to >= ?)
           AND i.min_quantity_m2 <= ?
         ORDER BY i.min_quantity_m2 DESC, i.price_m2 ASC LIMIT 1`,
        [customerId, productId, today, today, quantityM2]
      )[0];
      if (assigned && Number(assigned.price) > 0) {
        return { priceM2: Number(assigned.price), priceBox: Number(assigned.priceBox) || undefined, source: 'PRICE_LIST', listName: assigned.listName, originalPrice: basePrice };
      }
    }

    const customerType = customerId
      ? this.db.query<any>(`SELECT customer_type AS type FROM customers WHERE id = ?`, [customerId])[0]?.type
      : null;
    const mappedType = customerType === 'ENGINEER' ? 'CONTRACTOR' : customerType;

    if (mappedType) {
      const listItem = this.db.query<any>(
        `SELECT i.price_m2 / 100.0 AS price, i.price_box / 100.0 AS priceBox, pl.name AS listName
         FROM price_list_items i JOIN price_lists pl ON pl.id = i.price_list_id
         WHERE i.product_id = ? AND pl.is_active = 1 AND pl.customer_type = ?
           AND (pl.valid_from IS NULL OR pl.valid_from <= ?) AND (pl.valid_to IS NULL OR pl.valid_to >= ?)
           AND i.min_quantity_m2 <= ?
         ORDER BY i.min_quantity_m2 DESC, i.price_m2 ASC LIMIT 1`,
        [productId, mappedType, today, today, quantityM2]
      )[0];
      if (listItem) {
        return { priceM2: Number(listItem.price), priceBox: Number(listItem.priceBox) || undefined, source: 'PRICE_LIST', listName: listItem.listName, originalPrice: basePrice };
      }
    }

    const defaultItem = this.db.query<any>(
      `SELECT i.price_m2 / 100.0 AS price, i.price_box / 100.0 AS priceBox, pl.name AS listName
       FROM price_list_items i JOIN price_lists pl ON pl.id = i.price_list_id
       WHERE i.product_id = ? AND pl.is_active = 1 AND pl.is_default = 1
         AND (pl.valid_from IS NULL OR pl.valid_from <= ?) AND (pl.valid_to IS NULL OR pl.valid_to >= ?)
         AND i.min_quantity_m2 <= ?
       ORDER BY i.min_quantity_m2 DESC LIMIT 1`,
      [productId, today, today, quantityM2]
    )[0];
    if (defaultItem) {
      return { priceM2: Number(defaultItem.price), priceBox: Number(defaultItem.priceBox) || undefined, source: 'DEFAULT_LIST', listName: defaultItem.listName, originalPrice: basePrice };
    }

    return { priceM2: basePrice, source: 'BASE', originalPrice: basePrice };
  }

  public getBestPromotion(product: { productId: string; categoryId?: string | null; brandId?: string | null }, subtotal = 0, quantity = 0): { name: string; discount: number; code: string } | null {
    const applied = this.evaluatePromotions([{
      ...product,
      qty: quantity,
      unitPrice: quantity > 0 ? subtotal / quantity : 0,
      amount: subtotal,
    }]);
    return applied ? { name: applied.name, discount: applied.discountAmount, code: applied.promotionId } : null;
  }

  /** Evaluate the same canonical promotions created by the pricing console. */
  public evaluatePromotions(cart: PromotionCartItem[], couponCode?: string, onlyPromotionId?: string, ctx: PromotionContext = {}): AppliedPromotion | null {
    if (!cart.length) return null;
    const today = localDateString();
    const rows = this.db.query<any>(
      `SELECT * FROM promotions
       WHERE is_active = 1 AND starts_at <= ? AND ends_at >= ?
         AND (? IS NULL OR id = ?)
         AND (usage_limit IS NULL OR usage_limit = 0 OR usage_count < usage_limit)
         AND (min_order_amount = 0 OR min_order_amount <= ? * 100)
       ORDER BY discount_percentage DESC, discount_amount DESC, starts_at DESC`,
      [today, today, onlyPromotionId || null, onlyPromotionId || null, cart.reduce((sum, item) => sum + item.amount, 0)]
    );

    let best: AppliedPromotion | null = null;
    for (const promo of rows) {
      if (promo.couponCode && String(promo.couponCode).toUpperCase() !== String(couponCode || '').trim().toUpperCase()) continue;
      if (!this.promotionAppliesInContext(promo, ctx)) continue;
      const scoped = this.scopedPromotionItems(promo, cart);
      if (!scoped.length) continue;
      const subtotal = scoped.reduce((sum, item) => sum + item.amount, 0);
      let discount = 0;
      switch (promo.promotionType) {
        case 'PERCENTAGE':
          discount = subtotal * Number(promo.discountPercentage || 0) / 100;
          break;
        case 'FIXED_AMOUNT':
          discount = (Number(promo.discountAmount) || 0) / 100;
          break;
        case 'BUY_X_GET_Y': {
          const buy = Number(promo.buyQuantity || 0);
          const get = Number(promo.getQuantity || 0);
          if (buy > 0 && get > 0) {
            let freeQty = Math.floor(scoped.reduce((sum, item) => sum + item.qty, 0) / (buy + get)) * get;
            for (const item of [...scoped].sort((a, b) => a.unitPrice - b.unitPrice)) {
              const freeHere = Math.min(Math.max(0, item.qty), freeQty);
              discount += freeHere * item.unitPrice;
              freeQty -= freeHere;
              if (freeQty <= 0) break;
            }
          }
          break;
        }
        case 'BUNDLE_PRICE':
          {
            const bundleQuantity = Number(promo.buyQuantity || 0);
            const totalQuantity = scoped.reduce((sum, item) => sum + item.qty, 0);
            if (bundleQuantity > 0 && totalQuantity >= bundleQuantity) {
              const bundleCount = Math.floor(totalQuantity / bundleQuantity);
              const regularBundleTotal = subtotal / totalQuantity * bundleQuantity;
              discount = Math.max(0, regularBundleTotal - (Number(promo.discountAmount) || 0) / 100) * bundleCount;
            }
          }
          break;
      }
      discount = Math.min(subtotal, Math.max(0, discount));
      // Hard cap: a single use never gives more than the promotion's maximum discount.
      if (promo.maxDiscountAmount != null && Number(promo.maxDiscountAmount) >= 0) discount = Math.min(discount, Number(promo.maxDiscountAmount) / 100);
      if (discount > 0 && (!best || discount > best.discountAmount)) {
        best = { promotionId: promo.id, name: promo.name, type: promo.promotionType, discountAmount: Math.round(discount * 100) / 100 };
      }
    }
    return best;
  }

  /** Branch, customer and time-of-day / weekday restrictions. A restriction that cannot be checked (no context) blocks the promotion. */
  private promotionAppliesInContext(promo: any, ctx: PromotionContext): boolean {
    const branches = this.db.query<{ branchId: string }>(`SELECT branch_id AS branchId FROM promotion_branches WHERE promotion_id = ?`, [promo.id]);
    if (branches.length > 0 && !(ctx.branchId && branches.some((b) => b.branchId === ctx.branchId))) return false;
    const customers = this.db.query<{ customerId: string }>(`SELECT customer_id AS customerId FROM promotion_customers WHERE promotion_id = ?`, [promo.id]);
    if (customers.length > 0 && !(ctx.customerId && customers.some((c) => c.customerId === ctx.customerId))) return false;
    const now = ctx.now ?? new Date();
    if (promo.weekdays) {
      const days = String(promo.weekdays).split(',').filter((d) => d !== '').map(Number);
      if (days.length > 0 && !days.includes(now.getDay())) return false;
    }
    if (promo.startTime && promo.endTime) {
      const minutes = now.getHours() * 60 + now.getMinutes();
      const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
      const from = toMin(promo.startTime);
      const to = toMin(promo.endTime);
      // A window like 22:00 → 02:00 crosses midnight.
      const inside = from <= to ? minutes >= from && minutes <= to : minutes >= from || minutes <= to;
      if (!inside) return false;
    }
    return true;
  }

  private scopedPromotionItems(promo: any, cart: PromotionCartItem[]): PromotionCartItem[] {
    if (promo.appliesTo === 'ALL') return cart;
    const targetType = promo.appliesTo === 'PRODUCTS' ? 'PRODUCT'
      : promo.appliesTo === 'CATEGORIES' ? 'CATEGORY' : 'BRAND';
    const targets = this.db.query<{ targetId: string }>(
      'SELECT target_id FROM promotion_targets WHERE promotion_id = ? AND target_type = ?',
      [promo.id, targetType]
    ).map((row) => row.targetId);
    if (!targets.length) return [];
    const targetSet = new Set(targets);
    return cart.filter((item) => targetSet.has(
      targetType === 'PRODUCT' ? item.productId : targetType === 'CATEGORY' ? String(item.categoryId || '') : String(item.brandId || '')
    ));
  }

  private normalizeDate(value: string | null | undefined, label: string): string | null {
    if (value === undefined || value === null || value === '') return null;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error(`${label} must use YYYY-MM-DD format.`);
    const parsed = new Date(`${value}T00:00:00.000Z`);
    if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
      throw new Error(`${label} is not a valid calendar date.`);
    }
    return value;
  }

  private assertDateRange(validFrom: string | null, validTo: string | null): void {
    if (validFrom && validTo && validTo < validFrom) throw new Error('End date must not be earlier than start date.');
  }

  private auditPriceChange(
    db: DatabaseManager,
    actor: { id: string; fullName: string },
    action: string,
    recordId: string,
    oldValues: unknown,
    newValues: unknown
  ): void {
    db.run(
      `INSERT INTO audit_logs (id, user_id, user_name, action, module, record_id, old_values, new_values)
       VALUES (?, ?, ?, ?, 'PRICING', ?, ?, ?)`,
      [`aud_${uuidv4().substring(0, 8)}`, actor.id, actor.fullName, action, recordId,
        oldValues === null ? null : JSON.stringify(oldValues), newValues === null ? null : JSON.stringify(newValues)]
    );
  }

}
