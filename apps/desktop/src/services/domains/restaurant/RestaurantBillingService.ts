import { v4 as uuidv4 } from 'uuid';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { ModuleRegistryService } from '../config/ModuleRegistryService';
import { PermissionService } from '../auth/PermissionService';
import { SalesService } from '../sales/SalesService';
import { SettingsService } from '../config/SettingsService';
import { OperationApprovalGate } from '../approvals/OperationApprovalGate';
import { writeAuditLog } from '../security/auditWriter';
import { RestaurantEngagementService } from './RestaurantEngagementService';
import { RestaurantRecipeService } from './RestaurantRecipeService';
import { restaurantSettingsService } from './RestaurantSettingsService';
import { RestaurantGiftCardService, GIFT_CARD_REFERENCE_PREFIX } from './RestaurantGiftCardService';
import { RestaurantWaiterPayService } from './RestaurantWaiterPayService';
import { computeTax } from './restaurantTax';
import { roundingAdjustment } from '@ceramisys/domain-restaurant';
import { round2 } from '../finance/financials';
import { major, minor } from '@ceramisys/domain-restaurant';
import { ORDER_TYPE_PROFILES } from './restaurantConstants';
import type { OperationApprovalInput } from './RestaurantKitchenService';
import type { PaymentType, SalesInvoice } from '../../../types';
import type { RestaurantOrder } from './types';

export interface BillOrderOptions {
  discountMinor?: number; serviceChargeMinor?: number; taxPercentage?: number; couponCode?: string;
  /** Cashier shift to book the invoice against; defaults to the current user's open shift. */
  shiftId?: string;
  /** Tip in major units (requires the tips setting). Booked with the service charge as an extra fee. */
  tipAmount?: number;
  /** Split tender breakdown. CREDIT legs are not tender — they become the invoice balance. */
  payments?: { method: PaymentType; amount: number; reference?: string; bankAccountId?: string }[];
  /** Bill only these order-item ids (split billing); billed items leave the order. */
  itemIds?: string[];
  /** Pay part of the bill with a gift card; `payments` must carry a WALLET leg referenced GC:<code> for the same amount. */
  giftCard?: { code: string; amount: number };
  /** Redeem loyalty points as a discount on this bill. */
  loyaltyRedemption?: { points: number; discountAmount?: number };
  /** Approval id for a manual discount above the configured threshold. */
  approvalId?: string;
  /** Why the manual discount was granted (asked by the POS discount window). */
  discountReason?: string;
}

export interface BillOrderState {
  redeemed: { customerId: string; points: number } | null;
  saleCreated: boolean;
  giftTxnId?: string; giftBranchId?: string; giftActorId?: string;
}

/**
 * Billing & collection: billOrder/billOrderCore (tax, discounts, coupons,
 * loyalty redemption, gift-card tender, split billing, tips) and loyalty
 * earning. Extracted from RestaurantService (delegated, API unchanged).
 * Order loading and operation approvals stay in RestaurantService via deps.
 */
export interface RestaurantBillingDeps {
  getOrderInternalAsync: (orderId: string, actor: ReturnType<typeof AuthService.requireAuth>) => Promise<RestaurantOrder | null>;
  resolveOperationApproval: (input: OperationApprovalInput) => string | null;
}

export class RestaurantBillingService {
  private db = DatabaseManager.getInstance();
  private sales = new SalesService();
  private recipes = new RestaurantRecipeService();
  private engagement = new RestaurantEngagementService();
  private waiterPay = new RestaurantWaiterPayService();
  private giftCards = new RestaurantGiftCardService();
  constructor(private deps: RestaurantBillingDeps) {}

  private requirePermission(permission: string) {
    ModuleRegistryService.assertModuleEnabled('restaurant');
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, permission);
    return actor;
  }

  private audit(userId: string, userName: string, action: string, recordId: string, values: object): void {
    writeAuditLog({ userId, userName, action, module: 'RESTAURANT', recordId, newValues: JSON.stringify(values), source: 'RESTAURANT' });
  }

  private auditIn(_db: DatabaseManager, userId: string, userName: string, action: string, recordId: string, values: object): void {
    writeAuditLog({ userId, userName, action, module: 'RESTAURANT', recordId, newValues: JSON.stringify(values), source: 'RESTAURANT' });
  }

  public async billOrder(
    orderId: string,
    paymentType: PaymentType = 'CASH',
    options: BillOrderOptions = {},
  ): Promise<SalesInvoice> {
    const state: BillOrderState = { redeemed: null, saleCreated: false };
    try {
      return await this.billOrderCore(orderId, paymentType, options, state);
    } catch (error) {
      if (state.redeemed && !state.saleCreated) {
        try { await this.engagement.refundRedemption(state.redeemed.customerId, state.redeemed.points, orderId); }
        catch { /* the original error is more useful than a failed refund */ }
      }
      if (state.giftTxnId && !state.saleCreated) {
        try { await this.giftCards.releaseRedeem(state.giftTxnId, state.giftActorId ?? '', state.giftBranchId ?? ''); }
        catch (releaseError) { console.error('Failed to release gift card redemption', releaseError); }
      }
      throw error;
    }
  }

  private async billOrderCore(
    orderId: string,
    paymentType: PaymentType = 'CASH',
    options: BillOrderOptions = {},
    state: BillOrderState = { redeemed: null, saleCreated: false },
  ): Promise<SalesInvoice> {
    const actor = this.requirePermission('sales.create');
    PermissionService.require(actor, 'restaurant.invoices.create');
    PermissionService.require(actor, 'restaurant.orders.update');
    PermissionService.require(actor, 'sales.view');
    // Never charge the same electronic tender twice: a retry after a lost reply
    // must not create a second invoice for the same card/wallet transaction.
    for (const leg of options.payments ?? []) {
      const ref = leg.reference?.trim();
      if (!ref || (ref.startsWith('GC:') && leg.method === 'WALLET')) continue;
      const duplicate = (await this.db.queryAsync<{ id: string }>(
        `SELECT p.invoice_id AS id FROM sales_invoice_payments p
         WHERE p.reference = ? LIMIT 1`, [ref]))[0];
      if (duplicate) throw new Error(`مرجع الدفع ${ref} استُخدم بالفعل في فاتورة أخرى — تم منع التحصيل المكرر.`);
    }
    if (!['CASH', 'CHEQUE', 'MIXED', 'CREDIT'].includes(paymentType)) {
      throw new Error('وسيلة التحصيل غير صالحة — الدفع البنكي والإلكتروني ملغي.');
    }
    for (const leg of options.payments ?? []) {
      const isGiftCardLeg = leg.method === 'WALLET' && leg.reference?.trim().toUpperCase().startsWith('GC:');
      if (!isGiftCardLeg && ['CARD', 'BANK_TRANSFER', 'WALLET'].includes(leg.method)) {
        throw new Error('وسيلة الدفع البنكي/الإلكتروني ملغاة — متاح النقدي والشيك والآجل فقط.');
      }
    }
    const order = await this.deps.getOrderInternalAsync(orderId, actor);
    if (!order) throw new Error('طلب المطعم غير موجود.');
    if (order.status === 'CANCELLED') throw new Error('لا يمكن فوترة طلب ملغى.');
    // شروط السياق وحد مبلغ الفوترة (حالة الطلب/وقت العمل/المبلغ).
    PermissionService.require(actor, 'restaurant.invoices.create', undefined, {
      recordStatus: order.status, amount: order.total, operation: 'restaurant.invoices.create',
    });

    const existing = (await this.db.queryAsync<{ id: string }>(
      `SELECT id FROM restaurant_orders WHERE id = ? AND invoice_id IS NOT NULL`, [orderId]
    ))[0];
    if (existing && !options.itemIds?.length) {
      const inv = (await this.db.queryAsync<{ invoiceId: string }>(
        `SELECT invoice_id AS invoiceId FROM restaurant_orders WHERE id = ?`, [orderId]
      ))[0];
      return (await this.sales.getInvoiceByIdAsync(inv.invoiceId))!;
    }

    const openItems = order.items.filter((i) => i.kitchenStatus !== 'VOID' && !i.billedInvoiceId);
    if (openItems.length === 0) throw new Error('لا توجد أصناف صالحة في الطلب.');
    const billableItems = options.itemIds?.length
      ? openItems.filter((i) => options.itemIds!.includes(i.id))
      : openItems;
    if (options.itemIds?.length && billableItems.length !== new Set(options.itemIds).size) {
      throw new Error('بعض الأصناف المحددة للفوترة غير موجودة أو ملغاة في الطلب.');
    }
    if (billableItems.length === 0) throw new Error('لا توجد أصناف صالحة للفوترة.');
    const pending = billableItems.filter((i) => i.kitchenStatus !== 'SERVED');
    if (pending.length > 0) {
      throw new Error(`يوجد ${pending.length} صنف لم يُسلَّم بعد — أكمل التقديم من المطبخ أولاً.`);
    }
    const isFullBill = billableItems.length === openItems.length;

    const itemsTotal = round2(billableItems.reduce((sum, i) => sum + i.lineTotal, 0));
    const manualDiscountMinor = options.discountMinor ?? order.discountMinor;
    const manualDiscount = major(manualDiscountMinor);
    if (manualDiscount > 0) {
      PermissionService.require(actor, 'restaurant.discounts.apply', undefined, {
        recordStatus: order.status, amount: manualDiscount, operation: 'restaurant.discounts.apply',
      });
    }
    if (manualDiscount > 0) {
      const policy = restaurantSettingsService.getDiscountPolicy();
      if (policy.requireReason && !options.discountReason?.trim()) throw new Error('سبب الخصم مطلوب.');
      if (options.couponCode && !policy.allowStacking) throw new Error('لا يمكن الجمع بين الخصم اليدوي والكوبون على نفس الفاتورة.');
      const limit = actor.role === 'ADMIN' || actor.role === 'SUPER_ADMIN' ? undefined : policy.roleMaxPct[actor.role];
      if (limit !== undefined && itemsTotal > 0 && (manualDiscount / itemsTotal) * 100 > limit + 0.001) {
        throw new Error(`الحد الأقصى للخصم لدورك ${limit}% من قيمة الأصناف.`);
      }
      if (options.discountReason?.trim()) {
        this.audit(actor.id, actor.fullName, 'سبب خصم طلب مطعم', orderId, {
          orderNumber: order.orderNumber, discount: manualDiscount, reason: options.discountReason.trim(),
        });
      }
    }
    const discountApprovalId = manualDiscount > 0
      ? this.deps.resolveOperationApproval({
        operationCode: 'restaurant.invoice.discount',
        permission: 'restaurant.discounts.apply',
        requestType: 'OTHER',
        approvalId: options.approvalId,
        requestedValue: manualDiscount,
        title: `خصم على طلب مطعم ${order.orderNumber} بقيمة ${manualDiscount}`,
        description: `قيمة الخصم اليدوي: ${manualDiscount}`,
        branchId: order.branchId,
        matchDetails: { orderId, discount: manualDiscount },
        dedupeKey: `restaurant-discount:${orderId}:${manualDiscount}`,
      })
      : null;
    const serviceChargeMinor = options.serviceChargeMinor ?? order.serviceChargeMinor;
    // A coupon is validated against the items total and stacked on top of the manual
    // discount. It is redeemed only after the bill is committed (see below).
    const couponCode = (options.couponCode ?? order.couponCode ?? '').trim().toUpperCase();
    if (couponCode && !isFullBill) {
      throw new Error('كوبون الخصم يُطبق على الفاتورة الكاملة فقط — ألغِ تقسيم الفاتورة أولاً.');
    }
    let couponId: string | null = null;
    let couponDiscountMinor = 0;
    if (couponCode) {
      const validated = await this.engagement.validateCoupon(couponCode, itemsTotal, order.branchId, {
        channel: order.serviceMode === 'DELIVERY' ? 'DELIVERY' : order.channel,
        customerId: order.customerId,
        items: billableItems.map((item) => ({
          productId: item.productId,
          menuItemId: item.menuItemId,
          unitPrice: item.unitPrice,
          quantity: item.quantity,
        })),
      });
      couponId = validated.couponId;
      couponDiscountMinor = Math.round(validated.discount * 100);
    }
    let loyaltyDiscountMinor = 0;
    const loyaltyRedemption = options.loyaltyRedemption;
    if (loyaltyRedemption && Number(loyaltyRedemption.points) > 0) {
      const redeemValue = restaurantSettingsService.getPolicySettings().loyaltyRedeemValue;
      const redeemedValue = await this.engagement.redeemPointsForOrder(
        order.customerId, Math.floor(loyaltyRedemption.points), orderId, redeemValue,
      );
      loyaltyDiscountMinor = Math.round(redeemedValue * 100);
      state.redeemed = { customerId: order.customerId, points: Math.floor(loyaltyRedemption.points) };
    }
    const discountMinor = Math.min(
      Math.round(itemsTotal * 100),
      manualDiscountMinor + couponDiscountMinor + loyaltyDiscountMinor,
    );
    const discount = major(discountMinor);
    const serviceCharge = major(serviceChargeMinor);
    const taxPercentage = options.taxPercentage ?? SettingsService.getSettings().defaultTaxPercentage;
    // Delivery fee belongs to the whole order — charge it only on a full bill.
    const deliveryFee = isFullBill ? order.deliveryFee : 0;
    const packagingFee = isFullBill ? major(order.typeDetails.packagingFeeMinor) : 0;
    const taxResult = computeTax({
      net: Math.max(0, round2(itemsTotal - discount)), service: serviceCharge, delivery: deliveryFee, packaging: packagingFee,
      taxPct: taxPercentage, rules: restaurantSettingsService.getTaxRules(), extraEnabled: ORDER_TYPE_PROFILES[order.serviceMode].tax,
    });
    const tax = taxResult.total;
    const policy = restaurantSettingsService.getOperationalSettings();
    const requestedTip = Number(options.tipAmount ?? 0);
    if (!Number.isFinite(requestedTip) || requestedTip < 0) throw new Error('قيمة الإكرامية غير صالحة.');
    if (requestedTip > 0 && !policy.tipsEnabled) throw new Error('الإكرامية غير مفعّلة في إعدادات المطعم.');
    const tip = round2(requestedTip);
    const beforeRounding = round2(itemsTotal - discount + serviceCharge + tax + deliveryFee + packagingFee + tip);
    // Rounding is upward only (booked as an extra fee, which must be non-negative).
    const rounding = roundingAdjustment(beforeRounding, policy.roundingMode);
    const total = round2(beforeRounding + rounding);
    if (total < 0) throw new Error('إجمالي الفاتورة لا يمكن أن يكون سالباً.');

    const giftCard = options.giftCard && Number(options.giftCard.amount) > 0
      ? { code: String(options.giftCard.code).trim().toUpperCase(), amount: round2(Number(options.giftCard.amount)) }
      : null;
    if (giftCard) {
      await this.giftCards.assertRedeemable(giftCard.code, giftCard.amount);
      const leg = (options.payments ?? []).find((p) => p.method === 'WALLET' && p.reference?.trim().toUpperCase() === `${GIFT_CARD_REFERENCE_PREFIX}${giftCard.code}`);
      if (!leg || Math.abs(round2(leg.amount) - giftCard.amount) > 0.009) {
        throw new Error('سطر دفع بطاقة الهدية لا يطابق المبلغ أو الكود.');
      }
      if (giftCard.amount > total + 0.009) throw new Error('مبلغ بطاقة الهدية يتجاوز إجمالي الفاتورة.');
    }

    // Split tender: CREDIT legs are receivable, not collected money — they are
    // excluded from `payments` and surface as the invoice's remaining balance.
    const tenderInputs = (options.payments ?? []).filter((p) => p.amount > 0);
    let invoicePaymentType = paymentType;
    let paidAmount = total;
    let paymentsDto: { method: PaymentType; amount: number; reference?: string; bankAccountId?: string }[] | undefined;
    if (options.payments) {
      const methods = new Set(tenderInputs.map((p) => p.method));
      invoicePaymentType = methods.size > 1 ? 'MIXED' : (tenderInputs[0]?.method ?? 'CREDIT');
      paidAmount = round2(tenderInputs
        .filter((p) => p.method !== 'CREDIT')
        .reduce((sum, p) => sum + p.amount, 0));
      const tenders = tenderInputs.filter((p) => p.method !== 'CREDIT');
      paymentsDto = tenders.length ? tenders.map((p) => ({ ...p })) : undefined;
    }

    if (giftCard) {
      // Redeem first (balance + liability), link the invoice afterwards; a failed bill releases it again.
      state.giftTxnId = (await this.giftCards.redeemReserved(giftCard.code, giftCard.amount, { orderId, invoiceId: '', branchId: order.branchId, actorId: actor.id })).txnId;
      state.giftBranchId = order.branchId;
      state.giftActorId = actor.id;
    }
    // The sale + order/invoice link commit atomically through the durable
    // transaction: flush() exports the snapshot in the database Worker and
    // awaits the disk write, instead of freezing the cashier UI on a
    // synchronous full-database export after every bill. Everything before
    // (validations, loyalty/gift redemption) and after (linking gift card,
    // waiter pay, coupon consume, recipe consumption) keeps its current
    // semantics and compensation behaviour.
    const invoice = await this.db.executeDurableTransaction(async () => {
      let created: SalesInvoice;
      try {
        created = await this.sales.createSale({
        customerId: order.customerId,
        warehouseId: order.warehouseId,
        shiftId: options.shiftId,
        items: billableItems.map((item) => {
          const modifierTotal = item.modifiers.reduce((sum, m) => sum + m.priceMinor, 0) / 100;
          return {
            productId: item.productId,
            soldBy: item.baseUnit || 'PIECE',
            uom: item.baseUnit || 'PIECE',
            quantity: item.quantity,
            quantityM2: item.quantity,
            boxesCount: 0,
            piecesCount: 0,
            unitPrice: round2(item.unitPrice + modifierTotal),
            discountAmount: major(item.discountMinor) || undefined,
            skipPriceValidation: true,
          };
        }),
        discountAmount: discount,
        // The sales layer recomputes VAT from the rate; taxable fees widen its base. Extra taxes are booked as fees.
        taxableFees: round2(taxResult.vatBase - Math.max(0, round2(itemsTotal - discount))),
        taxPercentage,
        shippingCost: deliveryFee,
        extraFees: round2(serviceCharge + packagingFee + tip + rounding + (tax - taxResult.vat)),
        paidAmount,
        paymentType: invoicePaymentType,
        payments: paymentsDto,
        notes: `طلب مطعم ${order.orderNumber}${order.tableNumber ? ` — طاولة ${order.tableNumber}` : ''}${tip > 0 ? ` — إكرامية ${tip}` : ''}${packagingFee > 0 ? ` — رسوم تغليف ${packagingFee}` : ''}${rounding > 0 ? ` — تقريب ${rounding}` : ''}`,
        performedBy: actor.id,
        });
        state.saleCreated = true;
      } catch (error) {
      const committed = this.db.query<{ invoiceId: string }>(
        `SELECT invoice_id AS invoiceId FROM restaurant_orders WHERE id = ? AND invoice_id IS NOT NULL`,
        [orderId]
      )[0];
      if (!committed) throw error;
      state.saleCreated = true;
      return this.sales.getInvoiceById(committed.invoiceId)!;
    }

      const invoiceTaxMinor = minor(created.taxAmount);
    this.db.executeTransaction((db) => {
      if (isFullBill) {
        db.run(
          `UPDATE restaurant_orders SET status = 'BILLED', invoice_id = ?,
             discount_minor = ?, service_charge_minor = ?, tax_minor = ?,
             coupon_code = ?, updated_at = CURRENT_TIMESTAMP
           WHERE id = ?`,
          [created.id, discountMinor, serviceChargeMinor, invoiceTaxMinor,
            couponCode || order.couponCode, orderId]
        );
        if (order.tableId) {
          db.run(
            `UPDATE restaurant_tables SET needs_cleaning = 1, waiter_name = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
            [order.tableId]
          );
        }
      } else {
        // Keep billed lines so their kitchen history remains available to reports.
        db.run(`UPDATE restaurant_orders SET updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [orderId]);
      }
      for (const item of billableItems) {
        db.run(
          `UPDATE restaurant_order_items SET billed_invoice_id = ?, updated_at = CURRENT_TIMESTAMP
           WHERE id = ? AND billed_invoice_id IS NULL`,
          [created.id, item.id]
        );
      }
      db.run(
        `UPDATE sales_invoices SET restaurant_order_id = ? WHERE id = ?`,
        [orderId, created.id]
      );
      taxResult.lines.forEach((line, index) => {
        db.run(
          `INSERT INTO restaurant_invoice_taxes (id, invoice_id, sort_order, tax_code, name, pct, base_minor, amount_minor)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [`rit_${uuidv4().replace(/-/g, '').slice(0, 12)}`, created.id, index, line.id, line.name, line.pct, minor(line.base), minor(line.amount)]
        );
      });
      if (discountApprovalId) {
        new OperationApprovalGate(db).consume(discountApprovalId, 'RESTAURANT_INVOICE', created.id, db);
      }
      this.auditIn(db, actor.id, actor.fullName, 'تحصيل طلب مطعم', orderId, {
        orderNumber: order.orderNumber, invoiceNumber: created.invoiceNumber, total,
        partial: !isFullBill, itemCount: billableItems.length,
        discountMinor, couponCode: couponCode || null, couponDiscountMinor, loyaltyDiscountMinor,
        discountApprovalId: discountApprovalId ?? null,
      });
      this.waiterPay.accrueOnBill({
        orderId, orderNumber: order.orderNumber, branchId: order.branchId, waiterUserId: order.waiterId,
        shiftId: options.shiftId ?? null, invoiceId: created.id, netBase: round2(itemsTotal - discount), tip,
        commissionPct: policy.waiterCommissionPct, actorId: actor.id,
      });
      });
      return created;
    });
    if (giftCard && state.giftTxnId) {
      await this.giftCards.linkInvoice(state.giftTxnId, invoice.id);
      this.audit(actor.id, actor.fullName, 'استبدال بطاقة هدية', orderId, { code: giftCard.code, amount: giftCard.amount, invoiceNumber: invoice.invoiceNumber });
    }
    // The coupon is consumed once the bill is committed; a redemption failure must
    // never surface as a failed payment after the invoice was already issued.
    if (couponId) {
      try {
        await this.engagement.redeemCoupon(couponId, orderId, couponDiscountMinor, {
          customerId: order.customerId,
          channel: order.channel,
        });
      } catch (error) {
        console.error(`Failed to redeem restaurant coupon ${couponId} after billing order ${orderId}`, error);
      }
    }
    // Deduct recipe ingredients (opt-in per recipe). Never blocks or undoes a paid bill: failures are stored for retry.
    const consumption = await this.recipes.consumeForBilledItems({
      orderId, orderNumber: order.orderNumber, invoiceId: invoice.id, warehouseId: order.warehouseId,
      items: billableItems.map((i) => ({
        id: i.id, menuItemId: i.menuItemId, productId: i.productId, quantity: i.quantity,
        modifierNames: i.modifiers.map((m) => m.name),
        modifierIds: i.modifiers.flatMap((m) => m.modifierId ? [m.modifierId] : []),
        excludedProductIds: i.exclusions.flatMap((x) => x.productId ? [x.productId] : []),
      })),
    });
    if (consumption.failed > 0) {
      this.audit(actor.id, actor.fullName, 'تعذر خصم مكونات الوصفات عند الفوترة', orderId, {
        orderNumber: order.orderNumber, failedLines: consumption.failed, error: consumption.error ?? null,
      });
    }
    if (isFullBill) await this.awardLoyaltyPoints(order.customerId, orderId, total);
    return invoice;
  }


  /**
   * Best-effort loyalty earning after a full bill. Only customers already enrolled
   * in the loyalty programme earn automatically (avoids pooling points on a generic
   * walk-in customer); a failure here must never fail the bill itself.
   */
  private async awardLoyaltyPoints(customerId: string, orderId: string, total: number): Promise<void> {
    try {
      const enrolled = (await this.db.queryAsync<{ id: string }>(
        `SELECT id FROM restaurant_loyalty_accounts WHERE customer_id = ?`, [customerId]
      ))[0];
      if (!enrolled) return;
      const already = (await this.db.queryAsync<{ id: string }>(
        `SELECT id FROM restaurant_loyalty_transactions WHERE order_id = ? AND type = 'EARN' LIMIT 1`, [orderId]
      ))[0];
      if (already) return;
      const { loyaltyPointsPerCurrency } = restaurantSettingsService.getPolicySettings();
      await new RestaurantEngagementService().earnForOrder(customerId, orderId, total, loyaltyPointsPerCurrency);
    } catch {
      /* loyalty is optional — never block billing */
    }
  }
}
