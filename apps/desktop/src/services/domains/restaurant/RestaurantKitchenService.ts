import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { BranchAccessService } from '../auth/BranchAccessService';
import { ManufacturingService, type ProductionOrder } from '../manufacturing/ManufacturingService';
import { ModuleRegistryService } from '../config/ModuleRegistryService';
import { PermissionService } from '../auth/PermissionService';
import { NotificationService } from '../notifications/NotificationService';
import { writeAuditLog } from '../security/auditWriter';
import { OperationApprovalGate } from '../approvals/OperationApprovalGate';
import { RestaurantWasteService } from './RestaurantWasteService';
import { isServiceProduct } from '../../../utils/products/productUnits';
import { KITCHEN_TRANSITIONS } from './restaurantConstants';
import { minor } from '@ceramisys/domain-restaurant';
import { round2 } from '../finance/financials';
import type { RestaurantKitchenStatus, RestaurantOrder, RestaurantOrderItem, RestaurantOrderTypeDetails } from './types';

/** أكواد أسباب إلغاء صنف الطلب (للتقارير والتدقيق). */
export const RESTAURANT_VOID_REASONS = {
  WRONG_ORDER: 'خطأ في الطلب',
  CUSTOMER_CHANGED: 'العميل غيّر رأيه',
  QUALITY: 'مشكلة جودة',
  OUT_OF_STOCK: 'الصنف غير متوفر',
  DELAY: 'تأخير التحضير',
  OTHER: 'سبب آخر',
} as const;
export type RestaurantVoidReasonCode = keyof typeof RESTAURANT_VOID_REASONS;

export type OrderItemForUpdate = RestaurantOrderItem & { orderStatus: string; warehouseId: string; branchId: string; productType: string; baseUnit: string; unitPriceMinor: number };

export interface OperationApprovalInput {
  operationCode: string;
  permission: string;
  requestType: 'OTHER';
  approvalId?: string;
  requestedValue: number;
  title: string;
  description?: string;
  branchId?: string | null;
  matchDetails: Record<string, unknown>;
  dedupeKey: string;
}

/**
 * Kitchen flow: item status transitions, readiness, delivery-order
 * preparation, voiding items and recipe production linkage. Extracted from
 * RestaurantService (delegated, API unchanged). Shared order/approval helpers
 * stay in RestaurantService and arrive here through injected deps.
 */
export interface RestaurantKitchenDeps {
  getOrder: (orderId: string) => RestaurantOrder | null;
  getItemForUpdate: (itemId: string, actor: ReturnType<typeof AuthService.requireAuth>) => OrderItemForUpdate;
  recordKitchenTransition: (db: DatabaseManager, item: RestaurantOrderItem, fromStatus: string, toStatus: string, userId: string, reason?: string | null) => void;
  resolveOperationApproval: (input: OperationApprovalInput) => string | null;
  resyncLineReservation: (db: DatabaseManager, orderId: string, orderItemId: string) => void;
}

export class RestaurantKitchenService {
  private db = DatabaseManager.getInstance();
  private branchAccess = new BranchAccessService();
  private manufacturing = new ManufacturingService();
  constructor(private deps: RestaurantKitchenDeps) {}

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

  public async updateKitchenStatus(itemId: string, nextStatus: RestaurantKitchenStatus): Promise<RestaurantOrder> {
    const actor = this.requirePermission('restaurant.kitchen.manage');
    PermissionService.require(actor, 'restaurant.view');
    const item = this.deps.getItemForUpdate(itemId, actor);
    if (!KITCHEN_TRANSITIONS[item.kitchenStatus]?.includes(nextStatus)) {
      throw new Error(`لا يمكن نقل الصنف من حالة ${item.kitchenStatus} إلى ${nextStatus}.`);
    }
    if (nextStatus === 'PREPARING') await this.startRecipeProduction(item, actor);
    if (nextStatus === 'READY' && item.productionOrderId) await this.completeRecipeProduction(item.productionOrderId);
    this.db.executeTransaction((db) => {
      db.run(
        `UPDATE restaurant_order_items SET kitchen_status = ?,
           preparing_at = CASE WHEN ? = 'PREPARING' THEN COALESCE(preparing_at, CURRENT_TIMESTAMP) ELSE preparing_at END,
           ready_at = CASE WHEN ? = 'READY' THEN COALESCE(ready_at, CURRENT_TIMESTAMP) ELSE ready_at END,
           served_at = CASE WHEN ? = 'SERVED' THEN COALESCE(served_at, CURRENT_TIMESTAMP) ELSE served_at END,
           cancelled_at = CASE WHEN ? = 'VOID' THEN COALESCE(cancelled_at, CURRENT_TIMESTAMP) ELSE cancelled_at END,
           updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
        [nextStatus, nextStatus, nextStatus, nextStatus, nextStatus, itemId]
      );
      this.deps.recordKitchenTransition(db, item, item.kitchenStatus, nextStatus, actor.id);
      this.syncOrderReadiness(db, item.orderId);
    });
    this.audit(actor.id, actor.fullName, 'تحديث حالة صنف مطعم', itemId, { from: item.kitchenStatus, to: nextStatus });
    // Alert the responsible waiter (and unaddressed screens) once the last live
    // line completes: the order is fully ready for serving/handover.
    if (nextStatus === 'READY') {
      try {
        const fresh = this.deps.getOrder(item.orderId);
        const live = fresh?.items.filter((i) => i.kitchenStatus !== 'VOID') ?? [];
        if (fresh && live.length > 0 && live.every((i) => i.kitchenStatus === 'READY' || i.kitchenStatus === 'SERVED')) {
          new NotificationService().createNotification(
            'SYSTEM',
            `الطلب ${fresh.orderNumber} جاهز`,
            `اكتمل تحضير الطلب ${fresh.orderNumber}${fresh.tableNumber != null ? ` (طاولة ${fresh.tableNumber})` : ''} — بانتظار التقديم/التسليم.`,
            fresh.waiterId ?? undefined,
            'RESTAURANT_ORDER',
            fresh.id,
          );
        }
      } catch { /* notification is best-effort; the transition already committed */ }
    }
    return this.deps.getOrder(item.orderId)!;
  }

  /**
   * Keeps the order-level readiness (pickup / curbside / drive-thru…) in step with its lines:
   * all live lines READY or SERVED → READY; any line back in NEW/PREPARING → PREPARING.
   * A HANDED_OVER order is never touched.
   */
  public syncOrderReadiness(db: DatabaseManager, orderId: string): void {
    const pending = db.query<{ n: number }>(
      `SELECT COUNT(*) AS n FROM restaurant_order_items WHERE order_id = ? AND kitchen_status IN ('NEW', 'PREPARING')`, [orderId]
    )[0]?.n ?? 0;
    const live = db.query<{ n: number }>(
      `SELECT COUNT(*) AS n FROM restaurant_order_items WHERE order_id = ? AND kitchen_status != 'VOID'`, [orderId]
    )[0]?.n ?? 0;
    if (pending === 0 && live > 0) {
      db.run(`UPDATE restaurant_orders SET ready_status = 'READY' WHERE id = ? AND ready_status = 'PREPARING'`, [orderId]);
    } else if (pending > 0) {
      db.run(`UPDATE restaurant_orders SET ready_status = 'PREPARING' WHERE id = ? AND ready_status = 'READY'`, [orderId]);
    }
  }

  /**
   * Readiness may never jump ahead of the kitchen lines: READY and
   * HANDED_OVER both require every live line READY/SERVED (pickup handover
   * legitimately happens from READY, without a SERVED step).
   * Applied by both setOrderReadyStatus and updateOrderDetails so the order
   * patch cannot bypass the kitchen cycle.
   */
  public assertReadyStatusTransition(order: RestaurantOrder, status: RestaurantOrderTypeDetails['readyStatus']): void {
    if (!['PREPARING', 'READY', 'HANDED_OVER'].includes(status)) throw new Error('حالة الجاهزية غير صالحة.');
    const live = order.items.filter((i) => i.kitchenStatus !== 'VOID');
    if (status === 'READY' && live.some((i) => i.kitchenStatus === 'NEW' || i.kitchenStatus === 'PREPARING')) {
      throw new Error('لا يمكن إعلان الجاهزية قبل انتهاء تحضير كل الأصناف.');
    }
    if (status === 'HANDED_OVER' && (live.length === 0 || live.some((i) => i.kitchenStatus === 'NEW' || i.kitchenStatus === 'PREPARING'))) {
      throw new Error('لا يمكن تأكيد التسليم قبل تجهيز كل الأصناف.');
    }
  }

  /** Mark an open order ready for pickup / handed over to the customer (kitchen or cashier). */
  public setOrderReadyStatus(orderId: string, status: RestaurantOrderTypeDetails['readyStatus']): RestaurantOrder {
    ModuleRegistryService.assertModuleEnabled('restaurant');
    const actor = AuthService.requireAuth();
    PermissionService.requireAny(actor, ['restaurant.kitchen.manage', 'restaurant.orders.update']);
    if (!['PREPARING', 'READY', 'HANDED_OVER'].includes(status)) throw new Error('حالة الجاهزية غير صالحة.');
    const order = this.deps.getOrder(orderId);
    if (!order) throw new Error('طلب المطعم غير موجود.');
    if (order.status !== 'OPEN') throw new Error('الطلب مغلق.');
    this.branchAccess.requireBranchAccess(order.branchId, actor);
    this.assertReadyStatusTransition(order, status);
    this.db.run(`UPDATE restaurant_orders SET ready_status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [status, orderId]);
    this.audit(actor.id, actor.fullName, 'تحديث جاهزية طلب مطعم', orderId, {
      orderNumber: order.orderNumber, from: order.typeDetails.readyStatus, to: status,
    });
    return this.deps.getOrder(orderId)!;
  }

  /**
   * Starts preparation of every not-yet-started line of a delivery order. Called by
   * the delivery pipeline when the dispatcher moves the delivery to PREPARING: the
   * `restaurant.delivery.manage` they already hold covers the transition, so the
   * kitchen permission is relaxed here — but the transition rules, kitchen history,
   * recipe/production link and readiness sync all run exactly as if the kitchen
   * screen had moved each line itself. (Writing `kitchen_status` directly used to
   * skip all of that, so a delivered dish never consumed its recipe.)
   */
  public async startDeliveryOrderPreparation(orderId: string): Promise<void> {
    const actor = AuthService.requireAuth();
    PermissionService.requireAny(actor, ['restaurant.delivery.manage', 'restaurant.kitchen.manage']);
    const order = this.deps.getOrder(orderId);
    if (!order) throw new Error('طلب المطعم غير موجود.');
    // A closed (e.g. prepaid/billed) delivery order has no NEW lines to start: a paid
    // bill already required every line to be SERVED. Skip silently instead of failing
    // a delivery transition the dispatcher is allowed to make.
    if (order.status !== 'OPEN') return;
    this.branchAccess.requireBranchAccess(order.branchId, actor);
    let started = 0;
    for (const item of order.items) {
      if (item.kitchenStatus !== 'NEW') continue;
      const detail = this.deps.getItemForUpdate(item.id, actor);
      if (!KITCHEN_TRANSITIONS[detail.kitchenStatus]?.includes('PREPARING')) continue;
      await this.startRecipeProduction(detail, actor);
      this.db.executeTransaction((db) => {
        db.run(
          `UPDATE restaurant_order_items SET kitchen_status = 'PREPARING', preparing_at = COALESCE(preparing_at, CURRENT_TIMESTAMP), updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
          [item.id]
        );
        this.deps.recordKitchenTransition(db, detail, detail.kitchenStatus, 'PREPARING', actor.id);
        this.syncOrderReadiness(db, detail.orderId);
      });
      started += 1;
    }
    if (started > 0) {
      this.audit(actor.id, actor.fullName, 'بدء تحضير أصناف طلب توصيل', orderId, {
        orderNumber: order.orderNumber, items: started,
      });
    }
  }

  public async voidOrderItem(
    itemId: string,
    reason?: string,
    options: { reasonCode?: RestaurantVoidReasonCode; approvalId?: string } = {},
  ): Promise<RestaurantOrder> {
    const actor = this.requirePermission('restaurant.kitchen.manage');
    const item = this.deps.getItemForUpdate(itemId, actor);
    if (item.kitchenStatus === 'SERVED' || item.kitchenStatus === 'VOID') {
      throw new Error('لا يمكن إلغاء صنف مُسلَّم أو ملغى بالفعل.');
    }
    const codeLabel = options.reasonCode ? RESTAURANT_VOID_REASONS[options.reasonCode] : undefined;
    if (options.reasonCode && !codeLabel) throw new Error('كود سبب الإلغاء غير معروف.');
    const note = reason?.trim() ?? '';
    if (!codeLabel && !note) throw new Error('سبب إلغاء الصنف مطلوب.');
    const fullReason = [codeLabel, note].filter(Boolean).join(' — ');
    const order = this.deps.getOrder(item.orderId);
    const approvalId = this.deps.resolveOperationApproval({
      operationCode: 'restaurant.item.void',
      permission: 'restaurant.kitchen.manage',
      requestType: 'OTHER',
      approvalId: options.approvalId,
      requestedValue: round2(item.unitPrice * item.quantity),
      title: `إلغاء صنف ${item.productName} من الطلب ${order?.orderNumber ?? ''}`.trim(),
      description: `السبب: ${fullReason}`,
      branchId: item.branchId,
      matchDetails: { itemId, orderId: item.orderId },
      dedupeKey: `restaurant-void:${itemId}`,
    });
    this.db.executeTransaction((db) => {
      db.run(
        `UPDATE restaurant_order_items SET kitchen_status = 'VOID', cancelled_at = COALESCE(cancelled_at, CURRENT_TIMESTAMP), notes = COALESCE(notes || ' | ', '') || ?,
           updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
        [`ملغى: ${fullReason}`, itemId]
      );
      this.deps.recordKitchenTransition(db, item, item.kitchenStatus, 'VOID', actor.id, fullReason);
      this.deps.resyncLineReservation(db, item.orderId, itemId);
      if (approvalId) new OperationApprovalGate(db).consume(approvalId, 'RESTAURANT_ORDER', item.orderId, db);
      this.auditIn(db, actor.id, actor.fullName, 'إلغاء صنف طلب مطعم', itemId, {
        from: item.kitchenStatus, reasonCode: options.reasonCode ?? null, reason: fullReason, approvalId: approvalId ?? null,
      });
    });
    await this.closeVoidedProduction(item, fullReason);
    return this.deps.getOrder(item.orderId)!;
  }

  /**
   * Closes the production side of a voided kitchen line.
   *
   * Materials are only issued when the order completes, so an unfinished production
   * order just needs cancelling — that also releases its stock reservations, which
   * otherwise sit on the ingredients forever. A completed order already consumed its
   * ingredients and received the dish into stock, so the dish is booked as a *waste
   * draft* (reason «إلغاء طلب بعد التحضير») that the kitchen disposes of through the
   * normal approval flow; the deduction never happens silently.
   */
  private async closeVoidedProduction(
    item: { id: string; productId: string; quantity: number; productName: string; productionOrderId: string | null },
    reason: string,
  ): Promise<void> {
    if (!item.productionOrderId) return;
    if (!ModuleRegistryService.isModuleEnabled('manufacturing')) return;
    await this.manufacturing.runKitchenLinkAsync(async () => {
      const production = this.manufacturing.getProductionOrder(item.productionOrderId!);
      if (production.status === 'PLANNED' || production.status === 'RELEASED' || production.status === 'IN_PROGRESS') {
        await this.manufacturing.cancelOrder(item.productionOrderId!, reason);
        return;
      }
      if (production.status !== 'COMPLETED' || !production.warehouseId) return;
      try {
        new RestaurantWasteService().saveDraft({
          warehouseId: production.warehouseId,
          productId: item.productId,
          quantity: Number(production.quantity),
          reasonId: 'rwr_cancel_after_prep',
          notes: `إلغاء الصنف «${item.productName}» بعد اكتمال التحضير — ${reason}`,
        });
      } catch (error) {
        // A missing waste permission or reason must not fail the void itself; the
        // finished dish stays in stock and the failure is audited for follow-up.
        console.error(`Failed to book waste draft for voided item ${item.id}`, error);
        this.audit(AuthService.requireAuth().id, AuthService.requireAuth().fullName,
          'تعذر تسجيل هالك إلغاء صنف بعد التحضير', item.id, { reason, error: (error as Error)?.message ?? null });
      }
    });
  }

  public getItemForUpdate(itemId: string, actor: ReturnType<typeof AuthService.requireAuth>) {
    const scope = this.branchAccess.sqlScope('o.branch_id', undefined, actor);
    const item = this.db.query<RestaurantOrderItem & { orderStatus: string; warehouseId: string; branchId: string; productType: string; baseUnit: string; unitPriceMinor: number }>(
      `SELECT i.id, i.order_id AS orderId, i.product_id AS productId,
              p.name AS productName, p.base_unit AS baseUnit, p.product_type AS productType,
              i.quantity, i.unit_price_minor AS unitPriceMinor, i.notes,
              i.station_id AS stationId, st.name AS stationName,
              i.kitchen_status AS kitchenStatus, i.production_order_id AS productionOrderId,
              i.billed_invoice_id AS billedInvoiceId,
              o.status AS orderStatus, o.warehouse_id AS warehouseId, o.branch_id AS branchId,
              p.base_unit AS baseUnit, i.menu_item_id AS menuItemId
       FROM restaurant_order_items i
       JOIN restaurant_orders o ON o.id = i.order_id
       JOIN products p ON p.id = i.product_id
       LEFT JOIN restaurant_kitchen_stations st ON st.id = i.station_id
       WHERE i.id = ? AND ${scope.clause}`,
      [itemId, ...scope.params]
    )[0];
    if (!item) throw new Error('صنف الطلب غير موجود أو خارج نطاق الفرع.');
    if (item.orderStatus !== 'OPEN') throw new Error('طلب المطعم مغلق.');
    if (item.billedInvoiceId) throw new Error('تمت فوترة هذا الصنف بالفعل.');
    return item;
  }

  private async startRecipeProduction(
    item: RestaurantOrderItem & { warehouseId: string; branchId: string; productType: string; baseUnit: string },
    _actor: ReturnType<typeof AuthService.requireAuth>
  ): Promise<void> {
    // A recipe customised per branch has its own mirror BOM; prefer it over the
    // company-wide one so the kitchen consumes what this branch actually serves.
    const bom = (await this.db.queryAsync<{ id: string }>(
      `SELECT id FROM bills_of_materials
       WHERE product_id = ? AND status = 'ACTIVE' AND (branch_id = ? OR branch_id IS NULL)
       ORDER BY CASE WHEN branch_id = ? THEN 0 ELSE 1 END, created_at DESC
       LIMIT 1`,
      [item.productId, item.branchId, item.branchId]
    ))[0];
    if (!bom) return;
    // A service item has no stock movement, so it can never be produced: its
    // ingredients are deducted from the recipe at billing instead. (A BOM left on a
    // service item from an older version is ignored rather than stalling the kitchen.)
    if (isServiceProduct({ productType: item.productType, baseUnit: item.baseUnit })) return;
    // A hand-made BOM that survived a manufacturing module switch is stale: the dish
    // is prepared manually, and stalling the kitchen here would lock the order.
    if (!ModuleRegistryService.isModuleEnabled('manufacturing')) return;
    // The kitchen link owns the automatic production calls so a chef (who holds
    // restaurant.kitchen.manage, not manufacturing.*) can start the dish.
    await this.manufacturing.runKitchenLinkAsync(async () => {
      let productionOrderId = item.productionOrderId;
      if (!productionOrderId) {
        const production = await this.manufacturing.createProductionOrder({
          productId: item.productId,
          bomId: bom.id,
          quantity: item.quantity,
          warehouseId: item.warehouseId,
          branchId: item.branchId,
        });
        productionOrderId = production.id;
        await this.db.runAsync(
          `UPDATE restaurant_order_items SET production_order_id = ?, updated_at = CURRENT_TIMESTAMP
           WHERE id = ? AND production_order_id IS NULL`,
          [productionOrderId, item.id]
        );
        const linked = (await this.db.queryAsync<{ productionOrderId: string }>(
          `SELECT production_order_id AS productionOrderId FROM restaurant_order_items WHERE id = ?`,
          [item.id]
        ))[0]?.productionOrderId;
        if (linked !== productionOrderId) {
          await this.manufacturing.cancelOrder(productionOrderId);
          productionOrderId = linked;
        }
      }
      if (!productionOrderId) throw new Error('تعذر ربط أمر التحضير بتذكرة المطبخ.');
      let production = this.manufacturing.getProductionOrder(productionOrderId);
      if (production.status === 'PLANNED') production = await this.manufacturing.releaseOrder(productionOrderId);
      if (production.status === 'RELEASED') this.manufacturing.startOrder(productionOrderId);
    });
  }

  private async completeRecipeProduction(productionOrderId: string): Promise<ProductionOrder | null> {
    if (!ModuleRegistryService.isModuleEnabled('manufacturing')) return null;
    return this.manufacturing.runKitchenLinkAsync(async () => {
      const production = this.manufacturing.getProductionOrder(productionOrderId);
      if (production.status === 'COMPLETED') return production;
      if (production.status !== 'IN_PROGRESS') throw new Error('أمر تحضير الوصفة ليس قيد التنفيذ.');
      return this.manufacturing.completeOrder(productionOrderId);
    });
  }

  // ── Billing ─────────────────────────────────────────────────────────────

  /**
   * Bills an order (full or split). Loyalty points redeemed for this bill are given back when the bill
   * fails before the invoice is created, so a failed payment never burns the customer's points.
   */
}
