import { v4 as uuidv4 } from 'uuid';
import { localDateString } from '../../../utils/shared/date';
import { RestaurantDeliveryService } from './RestaurantDeliveryService';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { BranchAccessService } from '../auth/BranchAccessService';
import { ManufacturingService, type ProductionOrder } from '../manufacturing/ManufacturingService';
import { ModuleRegistryService } from '../config/ModuleRegistryService';
import { SettingsService } from '../config/SettingsService';
import { PermissionService } from '../auth/PermissionService';
import { SalesService } from '../sales/SalesService';
import { round2 } from '../finance/financials';
import { RestaurantEngagementService } from './RestaurantEngagementService';
import { RestaurantRecipeService } from './RestaurantRecipeService';
import { restaurantSettingsService } from './RestaurantSettingsService';
import { loadReservationRules, loadReservationMeta, patchReservationMetaLocal, loadTableRules, toMinutes, withinWindow } from './restaurantFloorRules';
import { loadTimePriceRules } from './timePricingStore';
import { RestaurantTablesService } from './RestaurantTablesService';
import { RestaurantOrdersQueryService } from './RestaurantOrdersQueryService';
import { RestaurantBillingService, type BillOrderOptions } from './RestaurantBillingService';
import { RestaurantKitchenService, type OrderItemForUpdate, type RestaurantVoidReasonCode } from './RestaurantKitchenService';
import { RestaurantReservationsService } from './RestaurantReservationsService';
import { RestaurantGiftCardService, GIFT_CARD_REFERENCE_PREFIX, type IssueGiftCardInput, type GiftCardStatus } from './RestaurantGiftCardService';
import { RestaurantWaiterPayService, type TipsDistributionInput } from './RestaurantWaiterPayService';
import { RestaurantWasteService } from './RestaurantWasteService';
import { computeTax } from './restaurantTax';
import { roundingAdjustment } from '@ceramisys/domain-restaurant';
import { OperationApprovalGate } from '../approvals/OperationApprovalGate';
import { ApprovalPolicyService } from '../approvals/ApprovalPolicyService';
import { CashierService } from '../finance/CashierService';
import { paymentAccountCode, postLedgerEntry } from '../../../database/repositories/ledger';
import { writeAuditLog } from '../security/auditWriter';
import { isServiceProduct } from '../../../utils/products/productUnits';
import { stockPolicyService } from './StockPolicyService';
import { NotificationService } from '../notifications/NotificationService';
import type { PaymentType, SalesInvoice } from '../../../types';
import type {
  CreateRestaurantOrderInput,
  RestaurantDashboardKpis,
  RestaurantOrder,
  RestaurantOrderItem,
  RestaurantOrderItemInput,
  RestaurantOrderItemModifier,
  RestaurantCourse,
  RestaurantExclusion,
  RestaurantOrderTypeDetails,
  RestaurantOrderFinancials,
  RestaurantReservation,
  RestaurantStuckOrder,
  RestaurantTableHistory,
  RestaurantTableHistoryEntry,
  RestaurantSection,
  RestaurantServiceMode,
  RestaurantTable,
  RestaurantTableBoardEntry,
  RestaurantTableBoardStatus,
  RestaurantTableShape,
  RestaurantWaitlistEntry,
} from './types';
import type { RestaurantKitchenStatus, RestaurantReservationStatus, RestaurantWaitlistStatus } from './types';
import { RESTAURANT_COURSES } from './types';

export { SERVICE_MODE_LABELS };

import { parseRules, ruleViolations, SIZE_PREFIX, TEMPERATURE_PREFIX, TEMPERATURE_CODES, TEMPERATURE_LABELS } from './modifierRules';
import { KITCHEN_TRANSITIONS, SERVICE_MODE_LABELS, ALL_SERVICE_MODES, ORDER_TYPE_PROFILES, menuChannelForMode } from './restaurantConstants';
import { resolveRestaurantPrice } from './RestaurantPricingEngine';
import { resolvePriceListMap } from './priceListResolver';
import { major, minor } from '@ceramisys/domain-restaurant';
import { ORDER_SELECT, mapOrderRow, type OrderRow } from './orderMapping';

function isUnknownRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readQrPayloadItems(payload: unknown): Record<string, unknown>[] {
  if (Array.isArray(payload)) return payload.filter(isUnknownRecord);
  if (isUnknownRecord(payload) && Array.isArray(payload.items)) {
    return payload.items.filter(isUnknownRecord);
  }
  return [];
}

export { RESTAURANT_VOID_REASONS, type RestaurantVoidReasonCode } from './RestaurantKitchenService';

export class RestaurantService {
  private db = DatabaseManager.getInstance();
  private branchAccess = new BranchAccessService();
  private manufacturing = new ManufacturingService();
  private sales = new SalesService();
  private recipes = new RestaurantRecipeService();
  private engagement = new RestaurantEngagementService();
  private waiterPay = new RestaurantWaiterPayService();
  private giftCards = new RestaurantGiftCardService();
  private tablesSvc = new RestaurantTablesService({ getOpenOrders: () => this.getOpenOrders() });
  private ordersQuerySvc: RestaurantOrdersQueryService = new RestaurantOrdersQueryService();
  private billingSvc: RestaurantBillingService = new RestaurantBillingService({
    getOrderInternalAsync: (orderId, actor) => this.getOrderInternalAsync(orderId, actor),
    resolveOperationApproval: (input) => this.resolveOperationApproval(input),
  });
  private kitchenSvc: RestaurantKitchenService = new RestaurantKitchenService({
    getOrder: (orderId) => this.getOrder(orderId),
    getItemForUpdate: (itemId, actor) => this.getItemForUpdate(itemId, actor),
    recordKitchenTransition: (db, item, from, to, userId, reason) => this.recordKitchenTransition(db, item, from, to, userId, reason),
    resolveOperationApproval: (input) => this.resolveOperationApproval(input),
    resyncLineReservation: (db, orderId, itemId) => this.resyncLineReservation(db, orderId, itemId),
  });
  private reservationsSvc = new RestaurantReservationsService({ getOrder: (orderId) => this.getOrder(orderId) });

  private requirePermission(permission: string) {
    ModuleRegistryService.assertModuleEnabled('restaurant');
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, permission);
    return actor;
  }

  // ── Sections ────────────────────────────────────────────────────────────

  // ── Extracted to tablesSvc (delegated; signatures unchanged) ──
  public getSections() : RestaurantSection[] { return this.tablesSvc.getSections(); }
  public saveSection(input: { id?: string; name: string; color?: string; sortOrder?: number; isActive?: boolean }) : RestaurantSection { return this.tablesSvc.saveSection(input); }
  public deleteSection(id: string) : void { return this.tablesSvc.deleteSection(id); }
  public getTables() : RestaurantTable[] { return this.tablesSvc.getTables(); }
  public setTableState(tableId: string, state: 'NORMAL' | 'CLOSED' | 'MANAGER', reason?: string) : void { return this.tablesSvc.setTableState(tableId, state, reason); }
  public splitTable(tableId: string) : RestaurantTable { return this.tablesSvc.splitTable(tableId); }
  public mergeSplitTableBack(tableId: string) : void { return this.tablesSvc.mergeSplitTableBack(tableId); }
  public saveTable(input: { id?: string; tableNumber: number; label?: string; capacity?: number; sectionId?: string | null; shape?: RestaurantTableShape; posX?: number | null; posY?: number | null; isActive?: boolean; }) : RestaurantTable { return this.tablesSvc.saveTable(input); }
  public updateTablePosition(tableId: string, posX: number, posY: number) : void { return this.tablesSvc.updateTablePosition(tableId, posX, posY); }
  public setTableActive(tableId: string, isActive: boolean) : void { return this.tablesSvc.setTableActive(tableId, isActive); }
  public getInvoiceTaxLines(invoiceId: string): Array<{ id: string; name: string; pct: number; base: number; amount: number }> { return this.tablesSvc.getInvoiceTaxLines(invoiceId); }
  public setTableCleaning(tableId: string, needsCleaning: boolean) : void { return this.tablesSvc.setTableCleaning(tableId, needsCleaning); }
  public startTableCleaning(tableId: string, assigneeName?: string) : void { return this.tablesSvc.startTableCleaning(tableId, assigneeName); }
  public finishTableCleaning(tableId: string) : void { return this.tablesSvc.finishTableCleaning(tableId); }
  public requestTableAssistance(tableId: string) : void { return this.tablesSvc.requestTableAssistance(tableId); }
  public clearTableAssistance(tableId: string) : void { return this.tablesSvc.clearTableAssistance(tableId); }
  public getTablesBoard(now: Date = new Date()) : RestaurantTableBoardEntry[] { return this.tablesSvc.getTablesBoard(now); }
  public getFloorTodayStats(date?: string): { completedToday: number; avgDwellMinutes: number | null; avgFirstReadyMinutes: number | null; ordersWithTiming: number } { return this.tablesSvc.getFloorTodayStats(date); }
  public setTableWaiter(tableId: string, waiterName: string | null) : void { return this.tablesSvc.setTableWaiter(tableId, waiterName); }
  public ensureTableQrToken(tableId: string) : string { return this.tablesSvc.ensureTableQrToken(tableId); }
  public revokeTableQrToken(tableId: string) : void { return this.tablesSvc.revokeTableQrToken(tableId); }
  public getTableHistory(tableId: string, limit = 50) : RestaurantTableHistory { return this.tablesSvc.getTableHistory(tableId, limit); }
  public regenerateTableQrToken(tableId: string) : string { return this.tablesSvc.regenerateTableQrToken(tableId); }
  // ── Extracted to RestaurantOrdersQueryService (delegated; signatures unchanged) ──
  private hydrateOrder(row: OrderRow): RestaurantOrder { return this.ordersQuerySvc.hydrateOrder(row); }
  private async getOrderInternalAsync(orderId: string, actor: ReturnType<typeof AuthService.requireAuth>): Promise<RestaurantOrder | null> { return await this.ordersQuerySvc.getOrderInternalAsync(orderId, actor); }
  public getOpenOrders(): RestaurantOrder[] { return this.ordersQuerySvc.getOpenOrders(); }
  public getOpenOrderPaid(): Record<string, number> { return this.ordersQuerySvc.getOpenOrderPaid(); }
  public reopenOrder(orderId: string, reason: string): RestaurantOrder { return this.ordersQuerySvc.reopenOrder(orderId, reason); }
  public getOrder(orderId: string): RestaurantOrder | null { return this.ordersQuerySvc.getOrder(orderId); }
  public getOrders(filters: { status?: 'OPEN' | 'BILLED' | 'CANCELLED' | 'ALL'; serviceMode?: RestaurantServiceMode; channel?: 'POS' | 'QR'; tableId?: string; dateFrom?: string; dateTo?: string; search?: string; limit?: number } = {}): RestaurantOrder[] { return this.ordersQuerySvc.getOrders(filters); }
  public getStuckOrders(stuckAfterMin = 30): RestaurantStuckOrder[] { return this.ordersQuerySvc.getStuckOrders(stuckAfterMin); }
  public getReturnedAmountsByOrder(): Record<string, number> { return this.ordersQuerySvc.getReturnedAmountsByOrder(); }
  public getOrderFinancials(orderId: string): RestaurantOrderFinancials { return this.ordersQuerySvc.getOrderFinancials(orderId); }
  private resolveOrderBranch(input: CreateRestaurantOrderInput, actor: ReturnType<typeof AuthService.requireAuth>): string {
    if (input.tableId) {
      const table = this.db.query<{ branchId: string; isActive: number }>(
        `SELECT branch_id AS branchId, is_active AS isActive FROM restaurant_tables WHERE id = ?`,
        [input.tableId]
      )[0];
      if (!table || !table.isActive) throw new Error('الطاولة غير نشطة.');
      if (this.db.query<{ s: string }>(`SELECT table_state AS s FROM restaurant_tables WHERE id = ?`, [input.tableId])[0]?.s === 'CLOSED') {
        throw new Error('الطاولة مغلقة ولا تقبل طلبات.');
      }
      this.branchAccess.requireBranchAccess(table.branchId, actor);
      return table.branchId;
    }
    return this.branchAccess.requireWarehouseAccess(input.warehouseId, actor);
  }

  /** Server-side guard for modifier rules (conflicts, requirements, size limits) and temperature choice. */
  private assertModifierRules(
    productName: string,
    menuItemId: string | null,
    branchId: string,
    modifiers: Array<{ modifierId: string | null; name: string }>,
    serviceMode?: RestaurantServiceMode,
  ): void {
    const sizeName = modifiers.find((m) => m.name.startsWith(SIZE_PREFIX))?.name.slice(SIZE_PREFIX.length) ?? null;
    const temp = modifiers.find((m) => m.name.startsWith(TEMPERATURE_PREFIX));
    if (temp && menuItemId) {
      const row = this.db.query<{ t: string | null }>(`SELECT temperature_options AS t FROM restaurant_menu_items WHERE id = ?`, [menuItemId])[0];
      const allowed = (row?.t ?? '').split(',').filter((c) => (TEMPERATURE_CODES as string[]).includes(c));
      const chosen = temp.name.slice(TEMPERATURE_PREFIX.length);
      if (allowed.length > 0 && !allowed.some((c) => TEMPERATURE_LABELS[c as keyof typeof TEMPERATURE_LABELS] === chosen)) {
        throw new Error(`درجة الحرارة «${chosen}» غير متاحة للصنف «${productName}».`);
      }
    }
    const ids = modifiers.map((m) => m.modifierId).filter((id): id is string => !!id);
    // Group selection limits (min/max/required, service modes, nested groups, per-option max quantity)
    // are enforced for every group linked to the item — even with zero selections — so no
    // channel (POS/QR/API) can bypass them. Runs before the empty-selection shortcut below.
    if (menuItemId) {
      const linked = this.db.query<any>(
        `SELECT g.id, g.name, g.is_required AS isRequiredFlag, g.min_select AS minSelect,
                g.max_select AS maxSelect, g.service_modes AS serviceModesJson
         FROM restaurant_modifier_groups g
         JOIN restaurant_item_modifier_map map ON map.group_id = g.id
         WHERE map.menu_item_id = ? AND g.is_active = 1 AND g.branch_id = ?`,
        [menuItemId, branchId],
      );
      if (linked.length) {
        const groupOf = new Map<string, string>();
        if (ids.length) {
          for (const r of this.db.query<{ id: string; groupId: string; childGroupId: string | null; maxQuantity: number | null }>(
            `SELECT id, group_id AS groupId, child_group_id AS childGroupId, max_quantity AS maxQuantity
             FROM restaurant_modifiers WHERE id IN (${ids.map(() => '?').join(',')})`,
            ids,
          )) groupOf.set(r.id, r.groupId);
        }
        const parseModes = (raw: unknown): string[] => {
          try { const p = raw ? JSON.parse(String(raw)) : null; return Array.isArray(p) ? p.map(String) : []; } catch { return []; }
        };
        // Child groups (combo-style nesting): a group is a child when any option references it.
        const allChildGroupIds = new Set<string>(
          this.db.query<{ childGroupId: string }>(
            `SELECT DISTINCT child_group_id AS childGroupId FROM restaurant_modifiers WHERE child_group_id IS NOT NULL`,
          ).map((r) => r.childGroupId),
        );
        const selectedParentChildIds = new Set<string>();
        if (ids.length) {
          for (const r of this.db.query<{ childGroupId: string }>(
            `SELECT child_group_id AS childGroupId FROM restaurant_modifiers WHERE id IN (${ids.map(() => '?').join(',')}) AND child_group_id IS NOT NULL`,
            ids,
          )) selectedParentChildIds.add(r.childGroupId);
        }
        const occurrences = new Map<string, number>();
        for (const id of ids) occurrences.set(id, (occurrences.get(id) ?? 0) + 1);
        for (const g of linked) {
          const count = ids.filter((id) => groupOf.get(id) === g.id).length;
          const modes = parseModes(g.serviceModesJson);
          if (modes.length && serviceMode && !modes.includes(serviceMode) && count > 0) {
            throw new Error(`مجموعة «${g.name}» غير متاحة لنوع الخدمة الحالي.`);
          }
          const isChildGroup = allChildGroupIds.has(g.id);
          const parentSelected = selectedParentChildIds.has(g.id);
          if (isChildGroup && !parentSelected) {
            // Nested group is dormant until its parent option is chosen.
            if (count > 0) throw new Error(`اختيارات مجموعة «${g.name}» تتطلب اختيار الإضافة الأم أولاً.`);
            continue;
          }
          const effMin = Math.max(g.isRequiredFlag === 1 ? 1 : 0, g.minSelect ?? 0);
          if (count < effMin) throw new Error(`مجموعة «${g.name}» تتطلب اختيار ${effMin} على الأقل`);
          if (g.maxSelect > 0 && count > g.maxSelect) throw new Error(`مجموعة «${g.name}» تسمح بحد أقصى ${g.maxSelect}`);
        }
        if (ids.length) {
          for (const r of this.db.query<{ id: string; name: string; maxQuantity: number | null }>(
            `SELECT id, name, max_quantity AS maxQuantity FROM restaurant_modifiers WHERE id IN (${ids.map(() => '?').join(',')})`,
            ids,
          )) {
            if (r.maxQuantity != null && (occurrences.get(r.id) ?? 0) > r.maxQuantity) {
              throw new Error(`الحد الأقصى للإضافة «${r.name}» هو ${r.maxQuantity} مرة في الطلب.`);
            }
          }
        }
      }
    }
    if (ids.length === 0) return;
    const rows = this.db.query<{ id: string; name: string; priceMinor: number; rulesJson: string | null }>(
      `SELECT m.id, m.name, m.price_minor AS priceMinor, m.rules_json AS rulesJson
       FROM restaurant_modifiers m
       JOIN restaurant_modifier_groups g ON g.id = m.group_id
       JOIN restaurant_item_modifier_map map ON map.group_id = g.id
       WHERE m.id IN (${ids.map(() => '?').join(',')})
         AND m.is_active = 1 AND g.is_active = 1 AND g.branch_id = ?
         AND map.menu_item_id = ?`,
      [...ids, branchId, menuItemId]
    );
    for (const mod of modifiers) {
      if (!mod.modifierId) continue;
      const trusted = rows.find((row) => row.id === mod.modifierId);
      if (!trusted) throw new Error(`الإضافة غير مسموح بها للصنف «${productName}» أو غير نشطة.`);
      if (mod.name !== trusted.name) throw new Error(`اسم الإضافة غير صالح للصنف «${productName}».`);
    }
    const options = modifiers.map((m) => ({
      name: m.name,
      rules: parseRules(rows.find((r) => r.id === m.modifierId)?.rulesJson),
    }));
    const violations = ruleViolations(options, sizeName);
    if (violations.length) throw new Error(`اختيارات غير متوافقة في «${productName}»: ${violations.join(' ')}`);
  }

  /**
   * Items flagged «requires approval» can only be sold by a non-admin after a manager approves
   * an approval request for that item. Returns the approval to consume with the order line.
   */
  private requireItemSaleApproval(
    menuItemId: string, productName: string, branchId: string,
    actor: ReturnType<typeof AuthService.requireAuth>, approvalId?: string
  ): string | null {
    if (actor.role === 'ADMIN' || actor.role === 'SUPER_ADMIN') return null;
    const code = 'restaurant.item.sale';
    const match = { menuItemId };
    const gate = new OperationApprovalGate(this.db);
    const id = approvalId ?? gate.findApproved(code, 'OTHER', match);
    if (id) { gate.assertApproved(id, code, match); return id; }
    const requested = gate.requestApproval({
      operationCode: code, requestType: 'OTHER', title: `بيع صنف يحتاج موافقة: ${productName}`,
      branchId, details: { ...match, productName, dedupeKey: `restaurant-item:${menuItemId}:${actor.id}` },
    });
    return gate.throwRequested(requested);
  }

  private normalizeGroup(label: string | null | undefined): string | null {
    const v = (label ?? '').trim();
    if (v.length > 40) throw new Error('اسم المجموعة طويل (الحد 40 حرفاً).');
    return v || null;
  }

  /** Puts a line into a named group (or clears it with null). Allowed on any live line of an open order. */
  public setItemGroup(itemId: string, label: string | null): RestaurantOrder {
    const actor = this.requirePermission('restaurant.orders.update');
    const item = this.getItemForUpdate(itemId, actor);
    if (item.kitchenStatus === 'VOID') throw new Error('الصنف ملغى.');
    const group = this.normalizeGroup(label);
    this.db.run(`UPDATE restaurant_order_items SET group_label = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [group, itemId]);
    this.audit(actor.id, actor.fullName, 'تعيين مجموعة لصنف', itemId, { orderId: item.orderId, productName: item.productName, group });
    return this.getOrder(item.orderId)!;
  }

  private normalizeCourse(course: string | null | undefined): RestaurantCourse | null {
    if (!course) return null;
    if (!(RESTAURANT_COURSES as string[]).includes(course)) throw new Error('مرحلة التقديم غير صالحة.');
    return course as RestaurantCourse;
  }

  /** Sets the preparation priority and/or serving course of a line that has not been served yet. */
  public setItemPriorityCourse(itemId: string, patch: { priority?: number; course?: RestaurantCourse | null }): RestaurantOrder {
    const actor = this.requirePermission('restaurant.orders.update');
    const item = this.getItemForUpdate(itemId, actor);
    if (item.kitchenStatus === 'SERVED' || item.kitchenStatus === 'VOID') throw new Error('لا يمكن تغيير أولوية صنف سُلِّم أو أُلغي.');
    const sets: string[] = [];
    const params: unknown[] = [];
    if (patch.priority !== undefined) { sets.push('priority = ?'); params.push(patch.priority ? 1 : 0); }
    if (patch.course !== undefined) { sets.push('course = ?'); params.push(this.normalizeCourse(patch.course)); }
    if (!sets.length) return this.getOrder(item.orderId)!;
    this.db.run(`UPDATE restaurant_order_items SET ${sets.join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [...params, itemId]);
    this.audit(actor.id, actor.fullName, 'تعديل أولوية/مرحلة صنف', itemId, { orderId: item.orderId, productName: item.productName, ...patch });
    return this.getOrder(item.orderId)!;
  }

  /**
   * Moves a whole line to another OPEN order of the same branch. NEW lines need order-update permission;
   * lines already in preparation / ready also need kitchen-management permission; served, voided or billed lines cannot move.
   */
  public moveOrderItem(itemId: string, targetOrderId: string): RestaurantOrder {
    const actor = this.requirePermission('restaurant.orders.update');
    const item = this.getItemForUpdate(itemId, actor);
    if (item.kitchenStatus === 'SERVED' || item.kitchenStatus === 'VOID') throw new Error('لا يمكن نقل صنف سُلِّم أو أُلغي.');
    if (item.kitchenStatus !== 'NEW') PermissionService.require(actor, 'restaurant.kitchen.manage');
    if (targetOrderId === item.orderId) throw new Error('الصنف في هذا الطلب بالفعل.');
    const target = this.getOrder(targetOrderId);
    if (!target) throw new Error('الطلب الهدف غير موجود.');
    if (target.status !== 'OPEN') throw new Error('الطلب الهدف مغلق.');
    if (target.branchId !== item.branchId) throw new Error('لا يمكن النقل بين فرعين.');
    const source = this.getOrder(item.orderId)!;
    this.db.executeTransaction((db) => {
      db.run(`UPDATE restaurant_order_items SET order_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [targetOrderId, itemId]);
      db.run(
        `UPDATE stock_reservations SET reference_id = ?, notes = CASE WHEN notes IS NULL THEN ? ELSE notes END
         WHERE reference_type = 'ORDER' AND reference_id = ? AND order_item_id = ? AND status = 'ACTIVE'`,
        [targetOrderId, 'حجز مكونات صنف طلب مطعم (تم نقله)', item.orderId, itemId]
      );
      db.run(`UPDATE restaurant_orders SET updated_at = CURRENT_TIMESTAMP WHERE id IN (?, ?)`, [targetOrderId, item.orderId]);
      this.auditIn(db, actor.id, actor.fullName, 'نقل صنف إلى طلب آخر', itemId, { from: source.orderNumber, to: target.orderNumber, productName: item.productName, kitchenStatus: item.kitchenStatus });
      this.auditIn(db, actor.id, actor.fullName, 'استلام صنف منقول من طلب آخر', targetOrderId, { from: source.orderNumber, productName: item.productName });
    });
    return this.getOrder(targetOrderId)!;
  }

  /**
   * Changes a NEW line's unit price. A reason is mandatory, the change is audited and, when the
   * `restaurant.item.price_change` policy requires it, an approval request gates it.
   */
  public changeItemPrice(itemId: string, newPrice: number, reason: string, options: { approvalId?: string } = {}): RestaurantOrder {
    const actor = this.requirePermission('restaurant.orders.update');
    PermissionService.require(actor, 'restaurant.item.price_change');
    const item = this.getItemForUpdate(itemId, actor);
    if (!reason?.trim()) throw new Error('سبب تغيير السعر مطلوب.');
    const price = Number(newPrice);
    if (!Number.isFinite(price) || price < 0) throw new Error('سعر الصنف غير صالح.');
    const row = this.db.query<{ unitPriceMinor: number; quantity: number; kitchenStatus: string }>(
      `SELECT unit_price_minor AS unitPriceMinor, quantity, kitchen_status AS kitchenStatus FROM restaurant_order_items WHERE id = ?`, [itemId]
    )[0];
    if (row.kitchenStatus !== 'NEW') throw new Error('لا يمكن تغيير السعر بعد بدء تحضير الصنف.');
    const order = this.getOrder(item.orderId)!;
    const newMinor = minor(price);
    if (newMinor === row.unitPriceMinor) throw new Error('السعر الجديد مطابق للحالي.');
    const diff = round2(Math.abs(major(newMinor - row.unitPriceMinor)) * row.quantity);
    const approvalId = this.resolveOperationApproval({
      operationCode: 'restaurant.item.price_change', permission: 'restaurant.orders.update', requestType: 'OTHER',
      approvalId: options.approvalId, requestedValue: diff,
      title: `تغيير سعر ${item.productName} في الطلب ${order.orderNumber}`, description: `السبب: ${reason.trim()}`,
      branchId: order.branchId,
      matchDetails: { itemId, newPriceMinor: newMinor },
      dedupeKey: `restaurant-price:${itemId}:${newMinor}`,
    });
    this.db.executeTransaction((db) => {
      db.run(`UPDATE restaurant_order_items SET unit_price_minor = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [newMinor, itemId]);
      if (approvalId) new OperationApprovalGate(db).consume(approvalId, 'RESTAURANT_ORDER', item.orderId, db);
      this.recordManualPriceChange(db, item.orderId, itemId, item.productId, item.menuItemId, {
        oldPriceMinor: row.unitPriceMinor,
        newPriceMinor: newMinor,
        reason: reason.trim(),
        approvalId,
      }, actor, 'POS');
      this.auditIn(db, actor.id, actor.fullName, 'تغيير سعر صنف', itemId, {
        orderId: item.orderId, productName: item.productName, oldPriceMinor: row.unitPriceMinor, newPriceMinor: newMinor, reason: reason.trim(), approvalId: approvalId ?? null,
      });
    });
    return this.getOrder(item.orderId)!;
  }

  /** Packaging fee in minor units; only order types that package may charge it. */
  private packagingFeeFor(mode: RestaurantServiceMode, feeMinor: number | undefined): number {
    const fee = Math.round(Number(feeMinor ?? 0));
    if (!Number.isFinite(fee) || fee < 0) throw new Error('رسوم التغليف غير صالحة.');
    if (fee > 0 && !ORDER_TYPE_PROFILES[mode].packaging) throw new Error('نوع الطلب هذا لا يدعم رسوم التغليف.');
    return fee;
  }

  /** Validates requested exclusions against the menu item's allowed list and resolves their stock product. */
  private resolveExclusions(
    productName: string, menuItemId: string | null, requested: Array<{ name: string }> | undefined
  ): Array<{ name: string; productId: string | null }> {
    const names = Array.from(new Set((requested ?? []).map((e) => e.name.trim()).filter(Boolean)));
    if (names.length === 0) return [];
    const allowed = menuItemId ? this.db.query<{ name: string; productId: string | null }>(
      `SELECT name, product_id AS productId FROM restaurant_menu_item_exclusions WHERE menu_item_id = ?`, [menuItemId]
    ) : [];
    return names.map((name) => {
      const hit = allowed.find((a) => a.name.trim().toLowerCase() === name.toLowerCase());
      if (!hit) throw new Error(`لا يمكن استبعاد «${name}» من «${productName}».`);
      return { name: hit.name, productId: hit.productId };
    });
  }

  private buildOrderItem(
    input: RestaurantOrderItemInput,
    branchId: string,
    actor: ReturnType<typeof AuthService.requireAuth>,
    serviceMode: RestaurantServiceMode,
    warehouseId?: string,
    orderChannel?: string,
  ): {
    productId: string; productName: string; baseUnit: string; menuItemId: string | null;
    stationId: string | null; quantity: number; unitPriceMinor: number; discountMinor: number;
    notes: string | null; seatNo: number | null;
    modifiers: Array<{ modifierId: string | null; name: string; priceMinor: number }>;
    exclusions: Array<{ name: string; productId: string | null }>;
    approvalId: string | null;
    manualPriceChange: { oldPriceMinor: number; newPriceMinor: number; reason: string; approvalId: string | null } | null;
    stockOverride: { reason: string; requiredStock: Record<string, number>; availableStock: Record<string, number> } | null;
    priority: number;
    course: RestaurantCourse | null;
    groupLabel: string | null;
  } {
    const quantity = Number(input.quantity);
    if (!Number.isFinite(quantity) || quantity <= 0) throw new Error('كمية أحد الأصناف غير صالحة.');
    const company = this.branchAccess.companyScope('p.company_id', actor);
    const menuItem = input.menuItemId
      ? this.db.query<any>(
          `SELECT m.id, m.product_id AS productId, m.station_id AS stationId, m.menu_category_id AS menuCategoryId,
                  COALESCE((SELECT bp.price_minor FROM restaurant_menu_branch_prices bp
                            WHERE bp.menu_item_id = m.id AND bp.size_id = '' AND bp.branch_id = ?), m.unit_price_minor) AS unitPriceMinor,
                  m.is_available AS isAvailable,
                  m.is_hidden AS isHidden, m.requires_approval AS requiresApproval, p.name AS productName, p.base_unit AS baseUnit
           FROM restaurant_menu_items m JOIN products p ON p.id = m.product_id
           WHERE m.id = ? AND (m.branch_id = ? OR EXISTS (SELECT 1 FROM restaurant_menu_item_branches vb WHERE vb.menu_item_id = m.id AND vb.branch_id = ?))
             AND ${company.clause}`,
          [branchId, input.menuItemId, branchId, branchId, ...company.params]
        )[0]
      : undefined;
    if (input.menuItemId && (!menuItem || !menuItem.isAvailable || menuItem.isHidden)) {
      throw new Error('الصنف غير متاح في المنيو.');
    }
    const productId = menuItem?.productId ?? input.productId;
    const product = menuItem ?? this.db.query<any>(
      `SELECT NULL AS id, p.id AS productId, NULL AS stationId, NULL AS unitPriceMinor,
              1 AS isAvailable, 0 AS isHidden,
              p.name AS productName, p.base_unit AS baseUnit
       FROM products p
       WHERE p.id = ? AND p.is_active = 1 AND ${company.clause}`,
      [productId, ...company.params]
    )[0];
    if (!product) throw new Error('أحد الأصناف غير موجود أو غير نشط.');
    try {
      const quarantinedLot = this.db.query<{ lotNumber: string | null }>(
        `SELECT l.lot_number AS lotNumber
         FROM product_expiry_lots l
         JOIN restaurant_lot_quarantine q ON q.lot_id = l.id
         WHERE l.product_id = ?
           AND q.status IN ('HELD','DISPOSAL_PENDING')
           AND (? IS NULL OR l.warehouse_id IS NULL OR l.warehouse_id = ?)
         ORDER BY l.expiry_date ASC LIMIT 1`,
        [productId, warehouseId ?? null, warehouseId ?? null]
      )[0];
      if (quarantinedLot) {
        throw new Error(`لا يمكن بيع «${product.productName}»؛ التشغيلة ${quarantinedLot.lotNumber ?? 'المتعلقة'} محجورة.`);
      }
    } catch (error) {
      if (error instanceof Error && /محجورة/.test(error.message)) throw error;
    }
    // The POS sends an explicit unitPrice because it already resolved the central pricing
    // engine in the UI. Every other channel (QR, online, external) is priced here by the
    // same engine, so the menu display and the saved order line can never diverge.
    const baseUnitPriceMinor = product.unitPriceMinor != null
      ? product.unitPriceMinor
      : minor(Number(this.db.query<{ price: number }>(
          `SELECT selling_price_m2 / 100.0 AS price FROM products WHERE id = ?`, [productId]
        )[0]?.price ?? 0));
    const channel = menuChannelForMode(serviceMode);
    const resolvedBase = resolveRestaurantPrice({
      branchId,
      channel,
      productId,
      categoryId: menuItem?.menuCategoryId ?? null,
      basePrice: major(baseUnitPriceMinor),
      priceMap: resolvePriceListMap(this.db, branchId, channel),
      timeRules: loadTimePriceRules(this.db),
    }).price;
    let trustedUnitPriceMinor = minor(resolvedBase);
    if (input.sizeId && menuItem) {
      const sizeRow = this.db.query<{ priceMinor: number; isAvailable: number }>(
        `SELECT price_minor AS priceMinor, is_available AS isAvailable
         FROM restaurant_menu_item_sizes WHERE id = ? AND menu_item_id = ?`,
        [input.sizeId, menuItem.id]
      )[0];
      if (!sizeRow || sizeRow.isAvailable !== 1) throw new Error('حجم الصنف غير صالح أو غير متاح.');
      const sizeOverride = this.db.query<{ priceMinor: number }>(
        `SELECT price_minor AS priceMinor FROM restaurant_menu_branch_prices
         WHERE menu_item_id = ? AND size_id = ? AND branch_id = ?`,
        [menuItem.id, input.sizeId, branchId]
      )[0];
      trustedUnitPriceMinor = sizeOverride?.priceMinor ?? sizeRow.priceMinor;
    }
    let unitPriceMinor = trustedUnitPriceMinor;
    let manualPriceChange: { oldPriceMinor: number; newPriceMinor: number; reason: string; approvalId: string | null } | null = null;
    if (input.unitPrice != null) {
      const requestedMinor = minor(input.unitPrice);
      if (requestedMinor !== trustedUnitPriceMinor) {
        PermissionService.require(actor, 'restaurant.item.price_change');
        if (!input.priceChangeReason?.trim()) throw new Error('سبب تغيير سعر الصنف مطلوب.');
        const diff = round2(Math.abs(major(requestedMinor - trustedUnitPriceMinor)) * quantity);
        const manualApprovalId = this.resolveOperationApproval({
          operationCode: 'restaurant.item.price_change',
          permission: 'restaurant.item.price_change',
          requestType: 'OTHER',
          approvalId: input.approvalId,
          requestedValue: diff,
          title: `تغيير سعر ${product.productName}`,
          description: `السبب: ${input.priceChangeReason.trim()}`,
          branchId,
          matchDetails: { menuItemId: menuItem?.id ?? null, productId, oldPriceMinor: trustedUnitPriceMinor, newPriceMinor: requestedMinor },
          dedupeKey: `restaurant-pos-price:${menuItem?.id ?? productId}:${requestedMinor}`,
        });
        manualPriceChange = {
          oldPriceMinor: trustedUnitPriceMinor,
          newPriceMinor: requestedMinor,
          reason: input.priceChangeReason.trim(),
          approvalId: manualApprovalId,
        };
      }
      unitPriceMinor = requestedMinor;
    }
    if (!Number.isFinite(unitPriceMinor) || unitPriceMinor < 0) {
      throw new Error(`سعر الصنف «${product.productName}» غير صالح.`);
    }
    const freeTaken = new Map<string, number>();
    const modifiers = (input.modifiers ?? []).map((mod) => {
      if (!mod.modifierId) {
        return { modifierId: null, name: mod.name, priceMinor: 0 };
      }
      const trusted = this.db.query<{ name: string; priceMinor: number; groupId: string; freeSelectCount: number }>(
        `SELECT m.name, m.price_minor AS priceMinor, g.id AS groupId, g.free_select_count AS freeSelectCount
         FROM restaurant_modifiers m
         JOIN restaurant_modifier_groups g ON g.id = m.group_id
         JOIN restaurant_item_modifier_map map ON map.group_id = g.id
         WHERE m.id = ? AND m.is_active = 1 AND g.is_active = 1 AND g.branch_id = ?
           AND map.menu_item_id = ?`,
        [mod.modifierId, branchId, menuItem?.id ?? '']
      )[0];
      if (!trusted && menuItem) throw new Error(`الإضافة غير مسموح بها للصنف «${product.productName}» أو غير نشطة.`);
      // The first `freeSelectCount` selections per group are free (server-side, all channels).
      let priceMinor = trusted?.priceMinor ?? 0;
      if (trusted) {
        const taken = (freeTaken.get(trusted.groupId) ?? 0) + 1;
        freeTaken.set(trusted.groupId, taken);
        if (taken <= (trusted.freeSelectCount ?? 0)) priceMinor = 0;
      }
      return {
        modifierId: mod.modifierId,
        name: trusted?.name ?? mod.name,
        priceMinor,
      };
    });
    this.assertModifierRules(product.productName, menuItem?.id ?? null, branchId, modifiers, serviceMode);
    const exclusions = this.resolveExclusions(product.productName, menuItem?.id ?? null, input.exclusions);
    const approvalId = menuItem?.requiresApproval === 1 ? this.requireItemSaleApproval(menuItem.id, product.productName, branchId, actor, input.approvalId) : null;
    if (Number(input.discount) > 0) {
      PermissionService.require(actor, 'restaurant.discounts.apply');
    }
    const discountMinor = Math.min(
      minor(Math.max(0, Number(input.discount) || 0)),
      Math.max(0, unitPriceMinor * quantity + modifiers.reduce((s, m) => s + m.priceMinor, 0) * quantity)
    );
    let stockOverride: { reason: string; requiredStock: Record<string, number>; availableStock: Record<string, number> } | null = null;
    const stockPolicySettings = stockPolicyService.resolvePolicy(branchId, orderChannel);
    if (stockPolicySettings.enabled && menuItem) {
      // Fresh re-check at sale time (never the POS cart snapshot): reserve, criticality and approved substitutes applied.
      const policyCheck = stockPolicyService.checkWithPolicy({
        menuItemId: menuItem.id, sizeId: input.sizeId ?? null, quantity, warehouseId, branchId, channel: orderChannel,
        modifierIds: modifiers.map((mod) => mod.modifierId).filter((id): id is string => !!id), actor,
      });
      if (policyCheck.action === 'BLOCK') {
        throw new Error(`لا يمكن إنشاء الطلب: ${policyCheck.message}`);
      }
      if (policyCheck.action === 'NEEDS_OVERRIDE') {
        const override = input.stockOverride;
        if (!override?.reason?.trim()) {
          throw new Error('تجاوز نقص المخزون يتطلب سببًا موثقًا وموافقة صريحة.');
        }
        if (!stockPolicyService.canOverrideAtLevel(stockPolicySettings.overrideLevel, actor)) {
          throw new Error('ليس لديك صلاحية توثيق تجاوز نقص المخزون بالمستوى المطلوب لهذا الفرع/القناة.');
        }
        stockOverride = {
          reason: override.reason.trim(),
          requiredStock: policyCheck.shortages.length
            ? Object.fromEntries(policyCheck.shortages.map((x) => [x.productId, x.required]))
            : override.requiredStock,
          availableStock: policyCheck.shortages.length
            ? Object.fromEntries(policyCheck.shortages.map((x) => [x.productId, x.available]))
            : override.availableStock,
        };
      }
    }
    return {
      productId,
      productName: product.productName,
      baseUnit: product.baseUnit,
      menuItemId: menuItem?.id ?? null,
      stationId: menuItem?.stationId ?? null,
      quantity,
      unitPriceMinor,
      discountMinor,
      notes: input.notes?.trim() || null,
      seatNo: input.seatNo ?? null,
      modifiers,
      exclusions,
      approvalId,
      manualPriceChange,
      stockOverride,
      priority: input.priority ? 1 : 0,
      course: this.normalizeCourse(input.course),
      groupLabel: this.normalizeGroup(input.groupLabel),
    };
  }

  private assertCoordinates(lat?: number | null, lng?: number | null): void {
    if (lat == null && lng == null) return;
    if (lat == null || lng == null || !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
      throw new Error('إحداثيات موقع العميل غير صالحة.');
    }
  }

  private ingredientReserveStrict(): boolean {
    const settings = stockPolicyService.resolvePolicy();
    return settings.enabled && settings.policy === 'BLOCK';
  }

  private reserveBuiltLine(db: DatabaseManager, args: {
    orderId: string; orderItemId: string; menuItemId: string | null; sizeId: string | null;
    quantity: number; warehouseId: string;
    exclusions: Array<{ productId: string | null }>;
    modifiers: Array<{ modifierId: string | null }>;
  }): void {
    if (!args.menuItemId) return;
    new RestaurantRecipeService().reserveIngredientsForOrder(db, {
      orderId: args.orderId,
      orderItemId: args.orderItemId,
      menuItemId: args.menuItemId,
      sizeId: args.sizeId,
      quantity: args.quantity,
      warehouseId: args.warehouseId,
      excludedProductIds: args.exclusions.map((exclusion) => exclusion.productId).filter((id): id is string => !!id),
      modifierIds: args.modifiers.map((mod) => mod.modifierId).filter((id): id is string => !!id),
      strict: this.ingredientReserveStrict(),
    });
  }

  private resyncLineReservation(db: DatabaseManager, orderId: string, orderItemId: string): void {
    const recipes = new RestaurantRecipeService();
    if (recipes.detachLineReservation(db, orderId, orderItemId)) {
      recipes.reserveAllOpenLines(db, orderId, this.ingredientReserveStrict());
      return;
    }
    recipes.reserveLineFromRow(db, orderItemId, this.ingredientReserveStrict());
  }

  public createOrder(input: CreateRestaurantOrderInput): RestaurantOrder {
    const actor = this.requirePermission('restaurant.orders.create');
    PermissionService.require(actor, 'restaurant.view');
    const branchId = this.resolveOrderBranch(input, actor);
    // The walk-in customer is the caller's job to supply, but a missing id must
    // surface as the friendly error below rather than as a driver bind failure.
    const customerId = input.customerId?.trim() || null;
    const customer = customerId ? this.db.query<{ id: string }>(
      `SELECT c.id FROM customers c
       WHERE c.id = ?
         AND (c.company_id IS NULL OR c.company_id = (
           SELECT b.company_id FROM branches b WHERE b.id = ?
         ))`,
      [customerId, branchId]
    )[0] : undefined;
    if (!customer) throw new Error('العميل غير موجود.');

    if (input.tableId) {
      const table = this.db.query<{ id: string; branchId: string; isActive: number }>(
        `SELECT id, branch_id AS branchId, is_active AS isActive
         FROM restaurant_tables WHERE id = ?`, [input.tableId]
      )[0];
      if (!table || !table.isActive || table.branchId !== branchId) {
        throw new Error('الطاولة غير نشطة أو لا تتبع الفرع المحدد.');
      }
      if (this.db.query<{ s: string }>(`SELECT table_state AS s FROM restaurant_tables WHERE id = ?`, [input.tableId])[0]?.s === 'CLOSED') {
        throw new Error('الطاولة مغلقة ولا تقبل طلبات.');
      }
      const occupied = this.db.query<{ id: string }>(
        `SELECT id FROM restaurant_orders WHERE table_id = ? AND status = 'OPEN' LIMIT 1`,
        [input.tableId]
      )[0];
      if (occupied) throw new Error('الطاولة مرتبطة بطلب مفتوح بالفعل.');
    }

    if (!input.items.length) throw new Error('أضف صنفاً واحداً على الأقل.');
    const items = input.items.map((item) => this.buildOrderItem(item, branchId, actor, input.serviceMode, input.warehouseId, input.channel));

    if (input.serviceMode === 'DELIVERY') {
      const subtotalMinor = items.reduce((sum, it) =>
        sum + Math.round((it.unitPriceMinor + it.modifiers.reduce((m, x) => m + x.priceMinor, 0)) * it.quantity) - it.discountMinor, 0);
      new RestaurantDeliveryService().assertMinimumOrder(input.deliveryZone, branchId, subtotalMinor);
    }
    this.assertCoordinates(input.deliveryLat, input.deliveryLng);

    if (!ALL_SERVICE_MODES.includes(input.serviceMode)) throw new Error('نوع الطلب غير صالح.');
    const td = input.typeDetails ?? {};
    this.assertOrderTypeRequirements(input.serviceMode, {
      table: !!input.tableId, guestName: !!input.guestName?.trim(), guestPhone: !!input.guestPhone?.trim(),
      scheduledAt: !!td.scheduledAt, vehicleInfo: !!td.vehicleInfo?.trim(), roomNumber: !!td.roomNumber?.trim(),
      eventGuests: !!td.eventGuests, delivery: !!input.deliveryAddress?.trim(),
    });
    const channel = input.channel ?? 'POS';
    if (channel !== 'POS' && channel !== 'QR') {
      throw new Error('قناة الطلب غير صالحة.');
    }
    const id = `ro_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    const now = new Date().toISOString();
    this.db.executeTransaction((db) => {
      if (input.tableId) {
        const occupied = db.query<{ id: string }>(
          `SELECT id FROM restaurant_orders WHERE table_id = ? AND status = 'OPEN' LIMIT 1`,
          [input.tableId]
        )[0];
        if (occupied) throw new Error('الطاولة مرتبطة بطلب مفتوح بالفعل.');
      }
      const orderNumber = db.nextNumber('RST');
      db.run(
        `INSERT INTO restaurant_orders
          (id, order_number, branch_id, table_id, service_mode, channel, guest_name, guest_phone,
           customer_id, warehouse_id,
           waiter_id, guest_count, notes, delivery_zone, delivery_address, delivery_phone,
           delivery_fee_minor, delivery_lat, delivery_lng, created_by, created_at, updated_at,
           scheduled_at, vehicle_info, room_number, event_guests, deposit_minor, packaging_notes, delivery_instructions, packaging_fee_minor)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, orderNumber, branchId, input.tableId || null, input.serviceMode, channel,
          input.guestName?.trim() || null, input.guestPhone?.trim() || null,
          customerId,
          input.warehouseId, input.waiterId || actor.id, input.guestCount ?? 1,
          input.notes?.trim() || null, input.deliveryZone?.trim() || null,
          input.deliveryAddress?.trim() || null, input.deliveryPhone?.trim() || null,
          Math.round(input.deliveryFeeMinor ?? 0), input.deliveryLat ?? null, input.deliveryLng ?? null, actor.id, now, now,
          td.scheduledAt || null, td.vehicleInfo?.trim() || null, td.roomNumber?.trim() || null,
          td.eventGuests ?? null, Math.max(0, Math.round(td.depositMinor ?? 0)),
          td.packagingNotes?.trim() || null, td.deliveryInstructions?.trim() || null,
          this.packagingFeeFor(input.serviceMode, td.packagingFeeMinor)]
      );
      for (let itemIndex = 0; itemIndex < items.length; itemIndex += 1) {
        const item = items[itemIndex];
        const sourceLine = input.items[itemIndex];
        const itemId = `roi_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
        db.run(
          `INSERT INTO restaurant_order_items
            (id, order_id, product_id, menu_item_id, quantity, unit_price_minor, discount_minor, notes, seat_no, station_id, created_at, updated_at, priority, course, group_label)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [itemId, id, item.productId, item.menuItemId, item.quantity, item.unitPriceMinor,
            item.discountMinor, item.notes, item.seatNo, item.stationId, now, now, item.priority, item.course, item.groupLabel]
        );
        for (const mod of item.modifiers) {
          db.run(
            `INSERT INTO restaurant_order_item_modifiers (id, order_item_id, modifier_id, name, price_minor)
             VALUES (?, ?, ?, ?, ?)`,
            [`rom_${uuidv4().replace(/-/g, '').slice(0, 12)}`, itemId, mod.modifierId, mod.name, mod.priceMinor]
          );
        }
        if (item.approvalId) new OperationApprovalGate(db).consume(item.approvalId, 'RESTAURANT_ORDER', id, db);
        if (item.manualPriceChange) {
          if (item.manualPriceChange.approvalId) new OperationApprovalGate(db).consume(item.manualPriceChange.approvalId, 'RESTAURANT_ORDER', id, db);
          this.recordManualPriceChange(db, id, itemId, item.productId, item.menuItemId, item.manualPriceChange, actor, 'POS');
        }
        if (item.stockOverride) {
          stockPolicyService.recordOverrideInDb(db, actor, {
            orderId: id,
            menuItemId: item.menuItemId ?? item.productId,
            menuItemName: item.productName,
            sizeId: input.items.find((x) => x.menuItemId === item.menuItemId)?.sizeId ?? null,
            quantity: item.quantity,
            requiredStock: item.stockOverride.requiredStock,
            availableStock: item.stockOverride.availableStock,
            reason: item.stockOverride.reason,
          });
        }
        for (const ex of item.exclusions) {
          db.run(
            `INSERT INTO restaurant_order_item_exclusions (id, order_item_id, name, product_id) VALUES (?, ?, ?, ?)`,
            [`rox_${uuidv4().replace(/-/g, '').slice(0, 12)}`, itemId, ex.name, ex.productId]
          );
        }
        this.reserveBuiltLine(db, {
          orderId: id, orderItemId: itemId, menuItemId: item.menuItemId, sizeId: sourceLine.sizeId ?? null,
          quantity: item.quantity, warehouseId: input.warehouseId, exclusions: item.exclusions, modifiers: item.modifiers,
        });
      }
      this.auditIn(db, actor.id, actor.fullName, 'إنشاء طلب مطعم', id, {
        orderNumber, serviceMode: input.serviceMode, channel, tableId: input.tableId || null, items: items.length,
        itemNames: items.map((b) => `${b.quantity}× ${b.productName}`),
      });
    });
    return this.getOrder(id)!;
  }

  /**
   * Converts a local online order into an internal
   * restaurant order so it flows through the kitchen and dispatch pipeline.
   *
   * `items_json` accepts either a bare array or `{ items: [...] }`; each entry
   * may carry `productId` / `menuItemId`, or a `name` matched against the
   * branch menu. The local QR row is linked to the new order on success.
   */
  public acceptOnlineOrder(
    onlineOrderId: string,
    input: { customerId?: string; warehouseId?: string; deliveryFeeMinor?: number; notes?: string } = {}
  ): RestaurantOrder {
    const actor = this.requirePermission('restaurant.orders.create');
    PermissionService.require(actor, 'restaurant.view');
    const row = this.db.query<{
      platform: string; externalRef: string; branchId: string | null; customerName: string | null;
      phone: string | null; address: string | null; itemsJson: string | null;
      status: string; linkedOrderId: string | null; rawJson: string | null;
    }>(
      `SELECT platform, external_ref AS externalRef, branch_id AS branchId,
              customer_name AS customerName, phone, address, items_json AS itemsJson,
              status, restaurant_order_id AS linkedOrderId, raw_json AS rawJson
       FROM restaurant_external_delivery_orders WHERE id = ? AND platform = 'ONLINE'`,
      [onlineOrderId]
    )[0];
    if (!row) throw new Error('طلب QR غير موجود.');
    if (row.linkedOrderId) throw new Error('طلب QR مرتبط بطلب داخلي بالفعل.');
    if (row.status !== 'NEW') {
      throw new Error('لا يمكن تحويل إلا طلب QR جديد.');
    }
    if (!row.branchId) throw new Error('طلب QR غير مرتبط بفرع.');
    this.branchAccess.requireBranchAccess(row.branchId, actor);

    let payload: unknown = null;
    try { payload = row.itemsJson ? JSON.parse(row.itemsJson) : null; }
    catch { throw new Error('أصناف طلب QR غير صالحة (JSON).'); }
    const rawItems = readQrPayloadItems(payload);
    if (!rawItems.length) {
      throw new Error('لا توجد أصناف في طلب QR.');
    }

    const items: RestaurantOrderItemInput[] = rawItems.map((raw, index) => {
      const quantity = Number(raw?.quantity ?? raw?.qty ?? 1);
      if (!Number.isFinite(quantity) || quantity <= 0) {
        throw new Error(`كمية غير صالحة في الصنف رقم ${index + 1}.`);
      }
      let productId: string | undefined = typeof raw.productId === 'string'
        ? raw.productId
        : typeof raw.product_id === 'string' ? raw.product_id : undefined;
      let menuItemId: string | undefined = typeof raw.menuItemId === 'string'
        ? raw.menuItemId
        : typeof raw.menu_item_id === 'string' ? raw.menu_item_id : undefined;
      if (menuItemId && !productId) {
        productId = this.db.query<{ productId: string }>(
          `SELECT product_id AS productId FROM restaurant_menu_items
           WHERE id = ? AND branch_id = ?`, [menuItemId, row.branchId]
        )[0]?.productId;
      }
      if (!productId && typeof raw.name === 'string' && raw.name.trim()) {
        const name = raw.name.trim();
        const match = this.db.query<{ id: string; menuItemId: string | null }>(
          `SELECT p.id, mi.id AS menuItemId
           FROM products p
           LEFT JOIN restaurant_menu_items mi ON mi.product_id = p.id AND mi.branch_id = ?
           WHERE p.name = ? COLLATE NOCASE AND p.is_active = 1
           ORDER BY mi.id IS NULL LIMIT 1`,
          [row.branchId, name]
        )[0];
        if (match) { productId = match.id; menuItemId = menuItemId ?? match.menuItemId ?? undefined; }
      }
      if (!productId) {
        throw new Error(`تعذر مطابقة الصنف «${typeof raw.name === 'string' ? raw.name : index + 1}» بمنتجات الفرع.`);
      }
      const unitPrice = Number(raw.unitPrice ?? raw.price);
      return {
        productId,
        menuItemId,
        quantity,
        unitPrice: Number.isFinite(unitPrice) && unitPrice >= 0 ? unitPrice : undefined,
        notes: typeof raw.notes === 'string' ? raw.notes : undefined,
        modifiers: Array.isArray(raw.modifierDetails)
          ? raw.modifierDetails
              .filter((m): m is Record<string, unknown> & { name: string } => isUnknownRecord(m) && typeof m.name === 'string')
              .map((m) => ({
                modifierId: typeof m.modifierId === 'string' ? m.modifierId : undefined,
                name: m.name,
                priceMinor: Number(m.priceMinor) || 0,
              }))
          : undefined,
      };
    });

    const customerId = input.customerId ?? 'cust_cash';
    if (!this.db.query<{ id: string }>(`SELECT id FROM customers WHERE id = ? AND is_active = 1`, [customerId])[0]) {
      throw new Error('عميل الفاتورة غير موجود أو غير نشط.');
    }
    const warehouseId = input.warehouseId ?? this.db.query<{ id: string }>(
      `SELECT id FROM warehouses WHERE branch_id = ? ORDER BY id LIMIT 1`, [row.branchId]
    )[0]?.id;
    if (!warehouseId) throw new Error('لا يوجد مستودع متاح في فرع الطلب.');

    let online: { serviceMode?: string; zone?: string | null; deliveryFeeMinor?: number; notes?: string | null } = {};
    try { online = JSON.parse(row.rawJson || '{}') ?? {}; } catch { online = {}; }
    const serviceMode: RestaurantServiceMode = online.serviceMode === 'TAKEAWAY' ? 'TAKEAWAY' : 'DELIVERY';

    const order = this.createOrder({
      serviceMode,
      channel: 'QR',
      customerId,
      warehouseId,
      guestName: row.customerName ?? undefined,
      guestPhone: row.phone ?? undefined,
      deliveryAddress: serviceMode === 'DELIVERY' ? row.address ?? undefined : undefined,
      deliveryPhone: serviceMode === 'DELIVERY' ? row.phone ?? undefined : undefined,
      deliveryZone: serviceMode === 'DELIVERY' ? online.zone ?? undefined : undefined,
      deliveryFeeMinor: input.deliveryFeeMinor ?? (serviceMode === 'DELIVERY' ? online.deliveryFeeMinor : undefined),
      notes: input.notes?.trim() || `طلب QR — ${row.externalRef}${online.notes ? ` — ${online.notes}` : ''}`,
      items,
    });

    const deliveryService = new RestaurantDeliveryService();
    if (serviceMode === 'DELIVERY') deliveryService.ensureDeliveryOrder(order.id);
    this.db.run(
      `UPDATE restaurant_external_delivery_orders
       SET status = 'ACCEPTED', restaurant_order_id = ?, accepted_at = COALESCE(accepted_at, CURRENT_TIMESTAMP),
           updated_at = CURRENT_TIMESTAMP
       WHERE id = ? AND platform = 'ONLINE' AND status = 'NEW'`,
      [order.id, onlineOrderId]
    );
    this.audit(actor.id, actor.fullName, 'تحويل طلب QR إلى طلب مطعم', order.id, {
      externalRef: row.externalRef, onlineOrderId,
    });
    return order;
  }

  /** Append items to an existing OPEN order (second round of drinks, etc.). */
  public addItemsToOrder(orderId: string, items: RestaurantOrderItemInput[]): RestaurantOrder {
    const actor = this.requirePermission('restaurant.orders.update');
    PermissionService.require(actor, 'restaurant.view');
    const order = this.getOrder(orderId);
    if (!order) throw new Error('طلب المطعم غير موجود.');
    if (order.status !== 'OPEN') throw new Error('لا يمكن إضافة أصناف لطلب مغلق.');
    const built = items.map((item) => this.buildOrderItem(item, order.branchId, actor, order.serviceMode, order.warehouseId, (order as any).channel));
    const now = new Date().toISOString();
    this.db.executeTransaction((db) => {
      const legacy = db.query<{ id: string }>(
        `SELECT id FROM stock_reservations
         WHERE reference_type = 'ORDER' AND reference_id = ? AND status = 'ACTIVE' AND order_item_id IS NULL`,
        [orderId]
      );
      for (let itemIndex = 0; itemIndex < built.length; itemIndex += 1) {
        const item = built[itemIndex];
        const sourceLine = items[itemIndex];
        const itemId = `roi_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
        db.run(
          `INSERT INTO restaurant_order_items
            (id, order_id, product_id, menu_item_id, quantity, unit_price_minor, discount_minor, notes, seat_no, station_id, created_at, updated_at, priority, course, group_label)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [itemId, orderId, item.productId, item.menuItemId, item.quantity, item.unitPriceMinor,
            item.discountMinor, item.notes, item.seatNo, item.stationId, now, now, item.priority, item.course, item.groupLabel]
        );
        for (const mod of item.modifiers) {
          db.run(
            `INSERT INTO restaurant_order_item_modifiers (id, order_item_id, modifier_id, name, price_minor)
             VALUES (?, ?, ?, ?, ?)`,
            [`rom_${uuidv4().replace(/-/g, '').slice(0, 12)}`, itemId, mod.modifierId, mod.name, mod.priceMinor]
          );
        }
        if (item.approvalId) new OperationApprovalGate(db).consume(item.approvalId, 'RESTAURANT_ORDER', orderId, db);
        if (item.manualPriceChange) {
          if (item.manualPriceChange.approvalId) new OperationApprovalGate(db).consume(item.manualPriceChange.approvalId, 'RESTAURANT_ORDER', orderId, db);
          this.recordManualPriceChange(db, orderId, itemId, item.productId, item.menuItemId, item.manualPriceChange, actor, 'POS');
        }
        if (item.stockOverride) {
          stockPolicyService.recordOverrideInDb(db, actor, {
            orderId,
            menuItemId: item.menuItemId ?? item.productId,
            menuItemName: item.productName,
            sizeId: null,
            quantity: item.quantity,
            requiredStock: item.stockOverride.requiredStock,
            availableStock: item.stockOverride.availableStock,
            reason: item.stockOverride.reason,
          });
        }
        for (const ex of item.exclusions) {
          db.run(
            `INSERT INTO restaurant_order_item_exclusions (id, order_item_id, name, product_id) VALUES (?, ?, ?, ?)`,
            [`rox_${uuidv4().replace(/-/g, '').slice(0, 12)}`, itemId, ex.name, ex.productId]
          );
        }
        if (legacy.length === 0) {
          this.reserveBuiltLine(db, {
            orderId, orderItemId: itemId, menuItemId: item.menuItemId, sizeId: sourceLine.sizeId ?? null,
            quantity: item.quantity, warehouseId: order.warehouseId, exclusions: item.exclusions, modifiers: item.modifiers,
          });
        }
      }
      if (legacy.length > 0) {
        const recipes = new RestaurantRecipeService();
        recipes.releaseIngredientsForOrder(db, orderId);
        recipes.reserveAllOpenLines(db, orderId, this.ingredientReserveStrict());
      }
      db.run(`UPDATE restaurant_orders SET updated_at = ? WHERE id = ?`, [now, orderId]);
      this.syncOrderReadiness(db, orderId);
      this.auditIn(db, actor.id, actor.fullName, 'إضافة أصناف لطلب مطعم', orderId, { count: built.length, items: built.map((b) => `${b.quantity}× ${b.productName}`) });
    });
    return this.getOrder(orderId)!;
  }

  public updateItemQuantity(
    itemId: string,
    quantity: number,
    options: { stockOverride?: { reason: string; requiredStock: Record<string, number>; availableStock: Record<string, number> } } = {}
  ): RestaurantOrder {
    const actor = this.requirePermission('restaurant.orders.update');
    const item = this.getItemForUpdate(itemId, actor);
    if (!Number.isFinite(quantity) || quantity <= 0) throw new Error('الكمية غير صالحة.');
    // Once the kitchen started the line, only increases are allowed; reductions go through voidOrderItem (reason + approval policy).
    if (item.kitchenStatus !== 'NEW' && quantity < item.quantity) {
      throw new Error('لا يمكن تقليل كمية صنف بدأ تحضيره؛ استخدم «إلغاء صنف» لتسجيل السبب والموافقة.');
    }
    if (quantity > item.quantity && item.menuItemId) {
      const sizeName = this.db.query<{ name: string }>(
        `SELECT name FROM restaurant_order_item_modifiers WHERE order_item_id = ? AND name LIKE 'الحجم: %' LIMIT 1`,
        [itemId]
      )[0]?.name?.slice('الحجم: '.length);
      const sizeId = sizeName
        ? this.db.query<{ id: string }>(
          `SELECT id FROM restaurant_menu_item_sizes WHERE menu_item_id = ? AND name = ? LIMIT 1`,
          [item.menuItemId, sizeName]
        )[0]?.id ?? null
        : null;
      const modifierIds = this.db.query<{ id: string }>(
        `SELECT modifier_id AS id FROM restaurant_order_item_modifiers
         WHERE order_item_id = ? AND modifier_id IS NOT NULL`,
        [itemId]
      ).map((row) => row.id);
      const excludedProductIds = this.db.query<{ productId: string }>(
        `SELECT product_id AS productId FROM restaurant_order_item_exclusions WHERE order_item_id = ?`,
        [itemId]
      ).map((row) => row.productId);

      const orderMeta = this.db.query<any>(`SELECT branch_id AS branchId, channel FROM restaurant_orders WHERE id=?`, [item.orderId])[0];
      const policy = stockPolicyService.resolvePolicy(orderMeta?.branchId, orderMeta?.channel);
      if (policy.enabled) {
        const policyCheck = stockPolicyService.checkWithPolicy({
          menuItemId: item.menuItemId, sizeId, quantity, warehouseId: item.warehouseId,
          branchId: orderMeta?.branchId, channel: orderMeta?.channel, modifierIds, excludedProductIds, actor,
        });
        if (policyCheck.action === 'BLOCK') {
          throw new Error(`لا يمكن زيادة الكمية: ${policyCheck.message}`);
        }
        if (policyCheck.action === 'NEEDS_OVERRIDE') {
          if (!options.stockOverride?.reason?.trim()) {
            throw new Error('زيادة الكمية تتطلب سببًا موثقًا وموافقة صريحة على تجاوز نقص المخزون.');
          }
          if (!stockPolicyService.canOverrideAtLevel(policy.overrideLevel, actor)) {
            throw new Error('ليس لديك صلاحية توثيق تجاوز نقص المخزون بالمستوى المطلوب عند زيادة الكمية.');
          }
        }
      }
    }
    this.db.executeTransaction((db) => {
      db.run(
        `UPDATE restaurant_order_items SET quantity = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
        [quantity, itemId]
      );
      this.resyncLineReservation(db, item.orderId, itemId);
      if (quantity > item.quantity && item.menuItemId && options.stockOverride?.reason?.trim()) {
        const sizeName = this.db.query<{ name: string }>(
          `SELECT name FROM restaurant_order_item_modifiers WHERE order_item_id = ? AND name LIKE 'الحجم: %' LIMIT 1`,
          [itemId]
        )[0]?.name?.slice('الحجم: '.length);
        const sizeId = sizeName
          ? this.db.query<{ id: string }>(
            `SELECT id FROM restaurant_menu_item_sizes WHERE menu_item_id = ? AND name = ? LIMIT 1`,
            [item.menuItemId, sizeName]
          )[0]?.id ?? null
          : null;
        stockPolicyService.recordOverrideInDb(db, actor, {
          orderId: item.orderId,
          menuItemId: item.menuItemId,
          menuItemName: item.productName,
          sizeId,
          quantity,
          requiredStock: options.stockOverride.requiredStock,
          availableStock: options.stockOverride.availableStock,
          reason: options.stockOverride.reason,
        });
      }
      this.auditIn(db, actor.id, actor.fullName, 'تغيير كمية صنف طلب مطعم', itemId, {
        orderId: item.orderId, productName: item.productName, oldQuantity: item.quantity, newQuantity: quantity,
      });
    });
    return this.getOrder(item.orderId)!;
  }

  public updateItemNotes(itemId: string, notes: string): RestaurantOrder {
    const actor = this.requirePermission('restaurant.orders.update');
    const item = this.getItemForUpdate(itemId, actor);
    this.db.run(
      `UPDATE restaurant_order_items SET notes = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [notes.trim() || null, itemId]
    );
    return this.getOrder(item.orderId)!;
  }

  public removeOrderItem(itemId: string): RestaurantOrder {
    const actor = this.requirePermission('restaurant.orders.update');
    const item = this.getItemForUpdate(itemId, actor);
    if (item.kitchenStatus !== 'NEW') {
      throw new Error('لا يمكن حذف صنف بدأ تحضيره؛ ألغِه من المطبخ أولاً.');
    }
    this.db.executeTransaction((db) => {
      const recipes = new RestaurantRecipeService();
      const rebuild = recipes.detachLineReservation(db, item.orderId, itemId);
      db.run(`DELETE FROM restaurant_order_items WHERE id = ?`, [itemId]);
      if (rebuild) recipes.reserveAllOpenLines(db, item.orderId, this.ingredientReserveStrict());
    });
    const remaining = this.db.query<{ c: number }>(
      `SELECT COUNT(*) AS c FROM restaurant_order_items
       WHERE order_id = ? AND billed_invoice_id IS NULL`, [item.orderId]
    )[0]?.c ?? 0;
    if (remaining === 0) {
      this.cancelOrderInternal(item.orderId, actor, 'أُلغي تلقائياً لعدم وجود أصناف');
    }
    return this.getOrder(item.orderId)!;
  }

  /**
   * Replace an order line with new options in ONE transaction (POS "edit item").
   * The new line is added before the old one is removed so removing the only
   * line can never auto-cancel the order, and a failure leaves the order intact.
   */
  public replaceOrderItem(itemId: string, input: RestaurantOrderItemInput[]): RestaurantOrder {
    const actor = this.requirePermission('restaurant.orders.update');
    if (input.some((line) => Number(line.discount) > 0)) {
      PermissionService.require(actor, 'restaurant.discounts.apply');
    }
    const existingRow = this.db.query<{
      orderId: string; branchId: string; serviceMode: RestaurantServiceMode;
      productId: string; menuItemId: string | null; unitPriceMinor: number;
      kitchenStatus: RestaurantKitchenStatus; warehouseId: string;
    }>(
      `SELECT i.order_id AS orderId, o.branch_id AS branchId, o.service_mode AS serviceMode,
              i.product_id AS productId, i.menu_item_id AS menuItemId,
              i.unit_price_minor AS unitPriceMinor, i.kitchen_status AS kitchenStatus,
              o.warehouse_id AS warehouseId
       FROM restaurant_order_items i JOIN restaurant_orders o ON o.id = i.order_id
       WHERE i.id = ?`, [itemId]
    )[0];
    if (!existingRow) throw new Error('صنف الطلب غير موجود.');
    if (existingRow.kitchenStatus !== 'NEW') throw new Error('لا يمكن تعديل صنف بدأ تحضيره.');

    const prepared = input.map((line) => {
      const sameItem = (line.menuItemId ?? null) === (existingRow.menuItemId ?? null);
      if (line.unitPrice != null && sameItem && minor(line.unitPrice) === existingRow.unitPriceMinor) {
        return { line: { ...line, unitPrice: undefined, priceChangeReason: undefined }, preserve: true };
      }
      return { line, preserve: false };
    });
    const built = prepared.map(({ line, preserve }) => {
      const item = this.buildOrderItem(line, existingRow.branchId, actor, existingRow.serviceMode, existingRow.warehouseId, (existingRow as any).channel);
      if (preserve) {
        item.unitPriceMinor = existingRow.unitPriceMinor;
        item.manualPriceChange = null;
        const gross = item.unitPriceMinor * item.quantity
          + item.modifiers.reduce((sum, mod) => sum + mod.priceMinor, 0) * item.quantity;
        item.discountMinor = Math.min(minor(Math.max(0, Number(line.discount) || 0)), Math.max(0, gross));
      }
      return { item, source: line };
    });
    const now = new Date().toISOString();
    return this.db.executeTransaction((db) => {
      const recipes = new RestaurantRecipeService();
      const rebuild = recipes.detachLineReservation(db, existingRow.orderId, itemId);
      for (const { item, source } of built) {
        const itemIdNew = `roi_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
        db.run(
          `INSERT INTO restaurant_order_items
            (id, order_id, product_id, menu_item_id, quantity, unit_price_minor, discount_minor, notes, seat_no, station_id, created_at, updated_at, priority, course, group_label)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [itemIdNew, existingRow.orderId, item.productId, item.menuItemId, item.quantity, item.unitPriceMinor,
            item.discountMinor, item.notes, item.seatNo, item.stationId, now, now, item.priority, item.course, item.groupLabel]
        );
        for (const mod of item.modifiers) {
          db.run(
            `INSERT INTO restaurant_order_item_modifiers (id, order_item_id, modifier_id, name, price_minor)
             VALUES (?, ?, ?, ?, ?)`,
            [`rom_${uuidv4().replace(/-/g, '').slice(0, 12)}`, itemIdNew, mod.modifierId, mod.name, mod.priceMinor]
          );
        }
        if (item.approvalId) new OperationApprovalGate(db).consume(item.approvalId, 'RESTAURANT_ORDER', existingRow.orderId, db);
        if (item.manualPriceChange) {
          if (item.manualPriceChange.approvalId) new OperationApprovalGate(db).consume(item.manualPriceChange.approvalId, 'RESTAURANT_ORDER', existingRow.orderId, db);
          this.recordManualPriceChange(db, existingRow.orderId, itemIdNew, item.productId, item.menuItemId, item.manualPriceChange, actor, 'POS');
        }
        if (item.stockOverride) {
          stockPolicyService.recordOverrideInDb(db, actor, {
            orderId: existingRow.orderId,
            menuItemId: item.menuItemId ?? item.productId,
            menuItemName: item.productName,
            sizeId: source.sizeId ?? null,
            quantity: item.quantity,
            requiredStock: item.stockOverride.requiredStock,
            availableStock: item.stockOverride.availableStock,
            reason: item.stockOverride.reason,
          });
        }
        for (const ex of item.exclusions) {
          db.run(
            `INSERT INTO restaurant_order_item_exclusions (id, order_item_id, name, product_id) VALUES (?, ?, ?, ?)`,
            [`rox_${uuidv4().replace(/-/g, '').slice(0, 12)}`, itemIdNew, ex.name, ex.productId]
          );
        }
        if (!rebuild) {
          this.reserveBuiltLine(db, {
            orderId: existingRow.orderId, orderItemId: itemIdNew, menuItemId: item.menuItemId,
            sizeId: source.sizeId ?? null, quantity: item.quantity, warehouseId: existingRow.warehouseId,
            exclusions: item.exclusions, modifiers: item.modifiers,
          });
        }
      }
      db.run(`DELETE FROM restaurant_order_items WHERE id = ?`, [itemId]);
      if (rebuild) recipes.reserveAllOpenLines(db, existingRow.orderId, this.ingredientReserveStrict());
      db.run(`UPDATE restaurant_orders SET updated_at = ? WHERE id = ?`, [now, existingRow.orderId]);
      this.syncOrderReadiness(db, existingRow.orderId);
      this.auditIn(db, actor.id, actor.fullName, 'استبدال صنف في طلب مطعم', existingRow.orderId, {
        oldItemId: itemId, replacementCount: built.length,
      });
      return this.getOrder(existingRow.orderId)!;
    });
  }

  /** Edit unit price, line discount, notes or seat of an order line from the POS. */
  public updateOrderItem(
    itemId: string,
    patch: { unitPrice?: number; discount?: number; priceChangeReason?: string; notes?: string; seatNo?: number | null }
  ): RestaurantOrder {
    const actor = this.requirePermission('restaurant.orders.update');
    if (patch.discount !== undefined && Math.max(0, Number(patch.discount) || 0) > 0) {
      PermissionService.require(actor, 'restaurant.discounts.apply');
    }
    const item = this.getItemForUpdate(itemId, actor);
    const row = this.db.query<{
      quantity: number; unitPriceMinor: number; discountMinor: number;
      modifierTotalMinor: number; kitchenStatus: RestaurantKitchenStatus;
      menuItemId: string | null; productId: string;
    }>(
      `SELECT i.quantity, i.unit_price_minor AS unitPriceMinor, i.discount_minor AS discountMinor,
              i.kitchen_status AS kitchenStatus,
              i.menu_item_id AS menuItemId, i.product_id AS productId,
              (SELECT COALESCE(SUM(m.price_minor), 0) FROM restaurant_order_item_modifiers m
               WHERE m.order_item_id = i.id) AS modifierTotalMinor
       FROM restaurant_order_items i WHERE i.id = ?`,
      [itemId]
    )[0];
    if (!row) throw new Error('صنف الطلب غير موجود.');

    const sets: string[] = [];
    const params: unknown[] = [];

    if (patch.unitPrice !== undefined || patch.discount !== undefined) {
      if (row.kitchenStatus !== 'NEW') {
        throw new Error('لا يمكن تعديل السعر أو الخصم بعد بدء تحضير الصنف.');
      }
    }
    if (patch.unitPrice !== undefined) {
      const price = Number(patch.unitPrice);
      if (!Number.isFinite(price) || price < 0) throw new Error('سعر الصنف غير صالح.');
      const newMinor = minor(price);
      if (newMinor !== row.unitPriceMinor) {
        PermissionService.require(actor, 'restaurant.item.price_change');
        if (!patch.priceChangeReason?.trim()) throw new Error('سبب تغيير سعر الصنف مطلوب.');
        sets.push('unit_price_minor = ?');
        params.push(newMinor);
      }
    }
    if (patch.discount !== undefined) {
      if (Math.max(0, Number(patch.discount) || 0) > 0) {
        PermissionService.require(actor, 'restaurant.discounts.apply');
      }
      const effectiveUnitMinor = patch.unitPrice !== undefined ? minor(Number(patch.unitPrice)) : row.unitPriceMinor;
      const cap = Math.max(0, (effectiveUnitMinor + row.modifierTotalMinor) * row.quantity);
      const discount = Math.min(minor(Math.max(0, Number(patch.discount) || 0)), cap);
      sets.push('discount_minor = ?');
      params.push(discount);
    }
    if (patch.notes !== undefined) {
      sets.push('notes = ?');
      params.push(patch.notes.trim() || null);
    }
    if (patch.seatNo !== undefined) {
      if (patch.seatNo !== null && (!Number.isInteger(patch.seatNo) || patch.seatNo < 1)) {
        throw new Error('رقم المقعد غير صالح.');
      }
      sets.push('seat_no = ?');
      params.push(patch.seatNo);
    }
    if (sets.length === 0) return this.getOrder(item.orderId)!;
    let manualPriceChange: { oldPriceMinor: number; newPriceMinor: number; reason: string; approvalId: string | null } | null = null;
    if (patch.unitPrice !== undefined) {
      const newMinor = minor(Number(patch.unitPrice));
      if (newMinor !== row.unitPriceMinor) {
        const order = this.getOrder(item.orderId)!;
        const approvalId = this.resolveOperationApproval({
          operationCode: 'restaurant.item.price_change',
          permission: 'restaurant.item.price_change',
          requestType: 'OTHER',
          requestedValue: round2(Math.abs(major(newMinor - row.unitPriceMinor)) * row.quantity),
          title: `تغيير سعر ${item.productName} في الطلب ${order.orderNumber}`,
          description: `السبب: ${patch.priceChangeReason!.trim()}`,
          branchId: order.branchId,
          matchDetails: { itemId, oldPriceMinor: row.unitPriceMinor, newPriceMinor: newMinor },
          dedupeKey: `restaurant-price:${itemId}:${newMinor}`,
        });
        manualPriceChange = {
          oldPriceMinor: row.unitPriceMinor,
          newPriceMinor: newMinor,
          reason: patch.priceChangeReason!.trim(),
          approvalId,
        };
      }
    }
    sets.push('updated_at = CURRENT_TIMESTAMP');
    params.push(itemId);
    this.db.executeTransaction((db) => {
      db.run(`UPDATE restaurant_order_items SET ${sets.join(', ')} WHERE id = ?`, params);
      if (manualPriceChange) {
        if (manualPriceChange.approvalId) new OperationApprovalGate(db).consume(manualPriceChange.approvalId, 'RESTAURANT_ORDER', item.orderId, db);
        this.recordManualPriceChange(db, item.orderId, itemId, row.productId, row.menuItemId, manualPriceChange, actor, 'POS');
      }
      this.auditIn(db, actor.id, actor.fullName, 'تعديل صنف طلب مطعم', itemId, {
        orderId: item.orderId, patch: { unitPrice: patch.unitPrice, discount: patch.discount, notes: patch.notes, seatNo: patch.seatNo },
      });
    });
    return this.getOrder(item.orderId)!;
  }

  /** Move an OPEN order to a different table (or clear its table with null). */
  public assignOrderToTable(orderId: string, tableId: string | null): RestaurantOrder {
    const actor = this.requirePermission('restaurant.orders.update');
    const order = this.getOrder(orderId);
    if (!order) throw new Error('طلب المطعم غير موجود.');
    if (order.status !== 'OPEN') throw new Error('لا يمكن نقل طلب مغلق.');
    this.branchAccess.requireBranchAccess(order.branchId, actor);
    if (tableId) {
      const table = this.db.query<{ id: string; branchId: string; isActive: number }>(
        `SELECT id, branch_id AS branchId, is_active AS isActive FROM restaurant_tables WHERE id = ?`,
        [tableId]
      )[0];
      if (!table || !table.isActive) throw new Error('الطاولة غير نشطة.');
      if (this.db.query<{ s: string }>(`SELECT table_state AS s FROM restaurant_tables WHERE id = ?`, [tableId])[0]?.s === 'CLOSED') {
        throw new Error('الطاولة مغلقة ولا تقبل طلبات.');
      }
      if (table.branchId !== order.branchId) throw new Error('الطاولة تتبع فرعاً مختلفاً عن الطلب.');
      const occupied = this.db.query<{ id: string }>(
        `SELECT id FROM restaurant_orders WHERE table_id = ? AND status = 'OPEN' AND id != ? LIMIT 1`,
        [tableId, orderId]
      )[0];
      if (occupied) throw new Error('الطاولة مرتبطة بطلب مفتوح آخر.');
    }
    this.db.run(
      `UPDATE restaurant_orders SET table_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [tableId, orderId]
    );
    this.audit(actor.id, actor.fullName, 'نقل طلب مطعم إلى طاولة', orderId, {
      tableId, orderNumber: order.orderNumber,
      fromTableId: order.tableId, fromTableNumber: order.tableNumber,
    });
    return this.getOrder(orderId)!;
  }

  /**
   * Assign the responsible waiter to an OPEN order (employee transfer): sets
   * the order's waiter_id for sales attribution/payroll when the name resolves
   * to exactly one active user, and mirrors the name onto its table.
   */
  public assignOrderWaiter(orderId: string, waiterName: string | null): RestaurantOrder {
    const actor = this.requirePermission('restaurant.orders.update');
    const order = this.getOrder(orderId);
    if (!order) throw new Error('طلب المطعم غير موجود.');
    if (order.status !== 'OPEN') throw new Error('لا يمكن تغيير نادل طلب مغلق.');
    this.branchAccess.requireBranchAccess(order.branchId, actor);
    const name = waiterName?.trim() || null;
    let waiterId: string | null = null;
    let resolved = false;
    if (name) {
      const matches = this.db.query<{ id: string }>(
        `SELECT id FROM users WHERE is_active = 1 AND TRIM(full_name) = ?`, [name],
      );
      if (matches.length > 1) throw new Error(`اسم النادل «${name}» مكرر لدى أكثر من مستخدم — عيّن النادل من شاشة الموظفين.`);
      if (matches.length === 1) { waiterId = matches[0].id; resolved = true; }
    }
    this.db.run(
      `UPDATE restaurant_orders SET waiter_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [waiterId, orderId],
    );
    if (order.tableId) {
      this.db.run(
        `UPDATE restaurant_tables SET waiter_name = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
        [name, order.tableId],
      );
    }
    this.audit(actor.id, actor.fullName, 'تعيين نادل طلب مطعم', orderId, {
      orderNumber: order.orderNumber, waiterName: name, fromWaiterId: order.waiterId, toWaiterId: waiterId, resolved,
    });
    return this.getOrder(orderId)!;
  }

  /**
   * Move an OPEN, unpaid order to another branch (chain managers): clears the
   * source-branch table/waiter, re-points the warehouse, and re-validates
   * recipe stock at the target warehouse under the stock policy. Billed or
   * partly-paid orders can never move — their money already sits in a branch.
   */
  public assignOrderToBranch(orderId: string, branchId: string): RestaurantOrder {
    const actor = this.requirePermission('restaurant.orders.update');
    const row = this.db.query<{ branchId: string; status: string; orderNumber: string; tableId: string | null; invoiceId: string | null }>(
      `SELECT branch_id AS branchId, status, order_number AS orderNumber, table_id AS tableId, invoice_id AS invoiceId
       FROM restaurant_orders WHERE id = ?`, [orderId],
    )[0];
    if (!row) throw new Error('طلب المطعم غير موجود.');
    if (row.status !== 'OPEN') throw new Error('لا يمكن نقل طلب مغلق إلى فرع آخر.');
    if (row.invoiceId) throw new Error('الطلب عليه فاتورة جزئية — لا يمكن نقله إلى فرع آخر.');
    const partial = this.db.query<{ n: number }>(
      `SELECT COUNT(*) AS n FROM sales_invoices WHERE restaurant_order_id = ? AND invoice_status != 'VOID'`, [orderId],
    )[0]?.n ?? 0;
    if (partial > 0) throw new Error('الطلب عليه تحصيل جزئي — لا يمكن نقله إلى فرع آخر.');
    if (row.branchId === branchId) throw new Error('الطلب في هذا الفرع بالفعل.');
    // Both branches must be accessible to the actor (requireBranchAccess would
    // demand the target be the *current* branch, which a transfer by definition is not).
    const accessible = this.branchAccess.getAccessibleBranchIds(actor);
    if (accessible && (!accessible.includes(row.branchId) || !accessible.includes(branchId))) {
      throw new Error('لا تملك صلاحية الوصول إلى أحد الفرعين (المصدر أو المستهدف).');
    }
    const warehouseId = this.db.query<{ id: string }>(
      `SELECT id FROM warehouses WHERE branch_id = ? ORDER BY id LIMIT 1`, [branchId],
    )[0]?.id;
    if (!warehouseId) throw new Error('لا يوجد مستودع متاح في الفرع المستهدف.');

    const orderRow = this.db.query<OrderRow>(`${ORDER_SELECT} WHERE o.id = ?`, [orderId])[0];
    const order = orderRow ? this.hydrateOrder(orderRow) : this.getOrder(orderId)!;
    const policy = stockPolicyService.resolvePolicy(branchId, (orderRow?.channel as string | undefined) ?? (order as any).channel);
    if (policy.enabled && policy.policy === 'BLOCK') {
      const recipes = new RestaurantRecipeService();
      for (const item of order.items) {
        if (item.kitchenStatus === 'VOID' || !item.menuItemId) continue;
        let ok = false;
        try {
          ok = recipes.checkIngredientStock(
            item.menuItemId, null, item.quantity, warehouseId,
            item.modifiers.map((m) => m.modifierId).filter((id): id is string => !!id),
          ).ok;
        } catch { ok = false; }
        if (!ok) throw new Error(`مخزون مكونات الصنف «${item.productName}» غير كافٍ في مستودع الفرع المستهدف — تم منع النقل.`);
      }
    }

    this.db.run(
      `UPDATE restaurant_orders SET branch_id = ?, warehouse_id = ?, table_id = NULL, waiter_id = NULL,
         updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [branchId, warehouseId, orderId],
    );
    this.audit(actor.id, actor.fullName, 'نقل طلب مطعم إلى فرع', orderId, {
      orderNumber: row.orderNumber, fromBranchId: row.branchId, toBranchId: branchId,
      fromTableId: row.tableId, warehouseId,
    });
    // The source table frees up for cleaning exactly like a table transfer.
    if (row.tableId) {
      try { this.setTableCleaning(row.tableId, true); } catch { /* table may have been removed meanwhile */ }
    }
    // Fetch without the current-branch scope: the order now lives in the target branch.
    const movedRow = this.db.query<OrderRow>(`${ORDER_SELECT} WHERE o.id = ?`, [orderId])[0];
    return movedRow ? this.hydrateOrder(movedRow) : order;
  }

  /** Throws when a required field of the order type is missing. */
  private assertOrderTypeRequirements(mode: RestaurantServiceMode, have: Record<string, boolean>): void {
    const LABELS: Record<string, string> = {
      table: 'الطاولة', guestName: 'اسم العميل', guestPhone: 'هاتف العميل', scheduledAt: 'الموعد',
      vehicleInfo: 'بيانات السيارة', roomNumber: 'رقم الغرفة', eventGuests: 'عدد الأشخاص', delivery: 'عنوان التسليم',
    };
    const missing = ORDER_TYPE_PROFILES[mode].required.filter((f) => LABELS[f] && !have[f]).map((f) => LABELS[f]);
    if (missing.length) throw new Error(`بيانات ناقصة لنوع الطلب «${SERVICE_MODE_LABELS[mode]}»: ${missing.join('، ')}`);
  }

  /** Update order-level fields: notes, guest count, service mode, delivery details. */
  public updateOrderDetails(
    orderId: string,
    patch: {
      notes?: string; guestCount?: number; serviceMode?: RestaurantServiceMode;
      deliveryZone?: string; deliveryAddress?: string; deliveryPhone?: string;
      deliveryFee?: number; guestName?: string; guestPhone?: string;
      deliveryLat?: number | null; deliveryLng?: number | null;
      typeDetails?: Partial<RestaurantOrderTypeDetails>;
    }
  ): RestaurantOrder {
    const actor = this.requirePermission('restaurant.orders.update');
    const order = this.getOrder(orderId);
    if (!order) throw new Error('طلب المطعم غير موجود.');
    if (order.status !== 'OPEN') throw new Error('لا يمكن تعديل طلب مغلق.');
    const sets: string[] = [];
    const params: unknown[] = [];
    if (patch.notes !== undefined) { sets.push('notes = ?'); params.push(patch.notes.trim() || null); }
    if (patch.guestCount !== undefined) {
      if (!Number.isInteger(patch.guestCount) || patch.guestCount < 1) throw new Error('عدد الضيوف غير صالح.');
      sets.push('guest_count = ?'); params.push(patch.guestCount);
    }
    if (patch.serviceMode !== undefined) {
      if (!ALL_SERVICE_MODES.includes(patch.serviceMode)) {
        throw new Error('نوع الطلب غير صالح.');
      }
      sets.push('service_mode = ?'); params.push(patch.serviceMode);
    }
    if (patch.deliveryLat !== undefined || patch.deliveryLng !== undefined) {
      this.assertCoordinates(patch.deliveryLat, patch.deliveryLng);
      sets.push('delivery_lat = ?', 'delivery_lng = ?');
      params.push(patch.deliveryLat ?? null, patch.deliveryLng ?? null);
    }
    if ((patch.serviceMode ?? order.serviceMode) === 'DELIVERY' && (patch.deliveryZone !== undefined || patch.serviceMode !== undefined)) {
      new RestaurantDeliveryService().assertMinimumOrder(
        patch.deliveryZone ?? order.deliveryZone, order.branchId, Math.round(order.subtotal * 100));
    }
    if (patch.deliveryZone !== undefined) { sets.push('delivery_zone = ?'); params.push(patch.deliveryZone.trim() || null); }
    if (patch.deliveryAddress !== undefined) { sets.push('delivery_address = ?'); params.push(patch.deliveryAddress.trim() || null); }
    if (patch.deliveryPhone !== undefined) { sets.push('delivery_phone = ?'); params.push(patch.deliveryPhone.trim() || null); }
    if (patch.deliveryFee !== undefined) {
      if (!Number.isFinite(patch.deliveryFee) || patch.deliveryFee < 0) throw new Error('رسوم التوصيل غير صالحة.');
      sets.push('delivery_fee_minor = ?'); params.push(minor(patch.deliveryFee));
    }
    const td = patch.typeDetails;
    if (td) {
      const text = (v: string | null | undefined) => (v ?? '').trim() || null;
      if (td.scheduledAt !== undefined) { sets.push('scheduled_at = ?'); params.push(td.scheduledAt || null); }
      if (td.vehicleInfo !== undefined) { sets.push('vehicle_info = ?'); params.push(text(td.vehicleInfo)); }
      if (td.roomNumber !== undefined) { sets.push('room_number = ?'); params.push(text(td.roomNumber)); }
      if (td.eventGuests !== undefined) {
        if (td.eventGuests !== null && (!Number.isInteger(td.eventGuests) || td.eventGuests < 1)) throw new Error('عدد الأشخاص غير صالح.');
        sets.push('event_guests = ?'); params.push(td.eventGuests);
      }
      if (td.depositMinor !== undefined) {
        if (!Number.isFinite(td.depositMinor) || td.depositMinor < 0) throw new Error('العربون غير صالح.');
        sets.push('deposit_minor = ?'); params.push(Math.round(td.depositMinor));
      }
      if (td.packagingNotes !== undefined) { sets.push('packaging_notes = ?'); params.push(text(td.packagingNotes)); }
      if (td.packagingFeeMinor !== undefined) { sets.push('packaging_fee_minor = ?'); params.push(this.packagingFeeFor(patch.serviceMode ?? order.serviceMode, td.packagingFeeMinor)); }
      if (td.deliveryInstructions !== undefined) { sets.push('delivery_instructions = ?'); params.push(text(td.deliveryInstructions)); }
      if (td.readyStatus !== undefined) {
        this.assertReadyStatusTransition(order, td.readyStatus);
        sets.push('ready_status = ?'); params.push(td.readyStatus);
      }
    }
    if (patch.guestName !== undefined) { sets.push('guest_name = ?'); params.push(patch.guestName.trim() || null); }
    if (patch.guestPhone !== undefined) { sets.push('guest_phone = ?'); params.push(patch.guestPhone.trim() || null); }
    if (sets.length === 0) return order;
    sets.push('updated_at = CURRENT_TIMESTAMP');
    params.push(orderId);
    this.db.run(`UPDATE restaurant_orders SET ${sets.join(', ')} WHERE id = ?`, params);
    this.audit(actor.id, actor.fullName, 'تعديل بيانات طلب مطعم', orderId, { orderNumber: order.orderNumber });
    return this.getOrder(orderId)!;
  }

  public requestBill(orderId: string): void {
    const actor = this.requirePermission('restaurant.orders.update');
    const order = this.getOrder(orderId);
    if (!order || order.status !== 'OPEN') throw new Error('الطلب غير متاح.');
    this.db.run(
      `UPDATE restaurant_orders SET bill_requested = 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [orderId]
    );
    this.audit(actor.id, actor.fullName, 'طلب حساب مطعم', orderId, { orderNumber: order.orderNumber });
  }

  public clearBillRequest(orderId: string): void {
    this.requirePermission('restaurant.orders.update');
    this.db.run(
      `UPDATE restaurant_orders SET bill_requested = 0, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [orderId]
    );
  }

  public cancelOrder(orderId: string, reason?: string, options: { approvalId?: string } = {}): void {
    const actor = this.requirePermission('restaurant.orders.cancel');
    const order = this.getOrder(orderId);
    if (!order) throw new Error('طلب المطعم غير موجود.');
    // شروط السياق (حالة الطلب/وقت العمل/override) قبل أي قاعدة أخرى.
    PermissionService.require(actor, 'restaurant.orders.cancel', undefined, { recordStatus: order.status });
    if (order.status !== 'OPEN') throw new Error('لا يمكن إلغاء طلب مغلق.');
    const approvalId = this.resolveOperationApproval({
      operationCode: 'restaurant.order.cancel',
      permission: 'restaurant.orders.cancel',
      requestType: 'OTHER',
      approvalId: options.approvalId,
      requestedValue: order.total,
      title: `إلغاء طلب مطعم ${order.orderNumber}`,
      description: reason?.trim() ? `سبب الإلغاء: ${reason.trim()}` : undefined,
      branchId: order.branchId,
      matchDetails: { orderId, orderNumber: order.orderNumber, total: order.total },
      dedupeKey: `restaurant-cancel:${orderId}`,
    });
    this.cancelOrderInternal(orderId, actor, reason, approvalId);
  }

  /**
   * طلب إلغاء بدل الإلغاء المباشر (الكاشير/الكابتن): ينشئ طلب اعتماد بنفس
   * رمز عملية restaurant.order.cancel، فيجده المدير صاحب restaurant.orders.cancel
   * ويعتمده ثم ينفّذ cancelOrder دون طلب جديد. idempotent لكل طلب.
   */
  public requestOrderCancellation(orderId: string, reason: string): string {
    const actor = this.requirePermission('restaurant.invoices.cancel_request');
    const order = this.getOrder(orderId);
    if (!order) throw new Error('طلب المطعم غير موجود.');
    if (order.status !== 'OPEN') throw new Error('لا يمكن طلب إلغاء طلب مغلق.');
    if (!reason?.trim()) throw new Error('سبب الإلغاء مطلوب.');
    PermissionService.require(actor, 'restaurant.invoices.cancel_request', undefined, { recordStatus: order.status });
    const operationCode = 'restaurant.order.cancel';
    const matchDetails = { orderId, orderNumber: order.orderNumber, total: order.total };
    const requestId = new OperationApprovalGate(this.db).requestApproval({
      operationCode,
      requestType: 'OTHER',
      title: `طلب إلغاء طلب مطعم ${order.orderNumber}`,
      description: `سبب الإلغاء: ${reason.trim()}`,
      branchId: order.branchId,
      requestedValue: order.total,
      details: { ...matchDetails, dedupeKey: `restaurant-cancel:${orderId}`, policy: new ApprovalPolicyService().getPolicy(operationCode) },
    });
    this.audit(actor.id, actor.fullName, 'طلب إلغاء طلب مطعم', orderId, { reason: reason.trim(), approvalId: requestId });
    return requestId;
  }

  private cancelOrderInternal(
    orderId: string,
    actor: ReturnType<typeof AuthService.requireAuth>,
    reason?: string,
    approvalId?: string | null,
  ): void {
    this.db.executeTransaction((db) => {
      new RestaurantRecipeService().releaseIngredientsForOrder(db, orderId);
      db.run(
        `UPDATE restaurant_orders SET status = 'CANCELLED', updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
        [orderId]
      );
      if (reason) {
        db.run(`UPDATE restaurant_orders SET notes = COALESCE(notes || ' | ', '') || ? WHERE id = ?`, [reason, orderId]);
      }
      if (approvalId) new OperationApprovalGate(db).consume(approvalId, 'RESTAURANT_ORDER', orderId, db);
      this.auditIn(db, actor.id, actor.fullName, 'إلغاء طلب مطعم', orderId, { reason: reason ?? null, approvalId: approvalId ?? null });
    });
  }

  /**
   * Applies the configured approval policy for a sensitive restaurant operation.
   * Returns the consumed approval id when one was required, otherwise null.
   * When the policy is DIRECT with no threshold the gate is skipped entirely, so
   * default behaviour (and existing roles) are unaffected.
   */
  private resolveOperationApproval(input: {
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
  }): string | null {
    const policy = new ApprovalPolicyService().getPolicy(input.operationCode);
    if (policy.mode === 'DIRECT' && policy.maxValue == null) return null;
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, input.permission);
    const gate = new OperationApprovalGate(this.db);
    const { required } = gate.evaluate(input.operationCode, input.requestedValue);
    if (!required) return null;
    const approvalId = input.approvalId
      ?? gate.findApproved(input.operationCode, input.requestType, input.matchDetails);
    if (input.approvalId) {
      gate.assertApproved(input.approvalId, input.operationCode, input.matchDetails);
    }
    if (!approvalId) {
      const requestedId = gate.requestApproval({
        operationCode: input.operationCode,
        requestType: input.requestType,
        title: input.title,
        description: input.description,
        branchId: input.branchId ?? null,
        requestedValue: input.requestedValue,
        details: { ...input.matchDetails, dedupeKey: input.dedupeKey, policy },
      });
      gate.throwRequested(requestedId);
    }
    return approvalId;
  }

  // ── Kitchen ─────────────────────────────────────────────────────────────

  // ── Extracted to RestaurantKitchenService (delegated; signatures unchanged) ──
  public async updateKitchenStatus(itemId: string, nextStatus: RestaurantKitchenStatus): Promise<RestaurantOrder> { return await this.kitchenSvc.updateKitchenStatus(itemId, nextStatus); }
  public setOrderReadyStatus(orderId: string, status: RestaurantOrderTypeDetails['readyStatus']): RestaurantOrder { return this.kitchenSvc.setOrderReadyStatus(orderId, status); }
  public async startDeliveryOrderPreparation(orderId: string): Promise<void> { return await this.kitchenSvc.startDeliveryOrderPreparation(orderId); }
  public async voidOrderItem(itemId: string, reason?: string, options: { reasonCode?: RestaurantVoidReasonCode; approvalId?: string } = {}): Promise<RestaurantOrder> { return await this.kitchenSvc.voidOrderItem(itemId, reason, options); }
  private getItemForUpdate(itemId: string, actor: ReturnType<typeof AuthService.requireAuth>): OrderItemForUpdate { return this.kitchenSvc.getItemForUpdate(itemId, actor); }
  private syncOrderReadiness(db: DatabaseManager, orderId: string): void { this.kitchenSvc.syncOrderReadiness(db, orderId); }
  private assertReadyStatusTransition(order: RestaurantOrder, status: RestaurantOrderTypeDetails['readyStatus']): void { this.kitchenSvc.assertReadyStatusTransition(order, status); }
  // ── Extracted to RestaurantBillingService (delegated; signatures unchanged) ──
  public async billOrder(orderId: string, paymentType: PaymentType = 'CASH', options: BillOrderOptions = {}): Promise<SalesInvoice> { return await this.billingSvc.billOrder(orderId, paymentType, options); }
  // ── بطاقات الهدايا ────────────────────────────────────────────────────────
  public async issueGiftCard(input: IssueGiftCardInput) { return await this.giftCards.issue(input); }
  public async cancelGiftCard(cardId: string, reason: string) { return await this.giftCards.cancel(cardId, reason); }
  public async setGiftCardFrozen(cardId: string, frozen: boolean, reason?: string) { return await this.giftCards.setFrozen(cardId, frozen, reason); }
  public lookupGiftCard(code: string) { return this.giftCards.lookup(code); }
  public listGiftCards(filter: { status?: GiftCardStatus | 'ALL'; search?: string } = {}) { return this.giftCards.list(filter); }
  public getGiftCardTransactions(cardId: string) { return this.giftCards.getTransactions(cardId); }
  public getGiftCardLiability() { return this.giftCards.getOutstandingLiability(); }
  public async reloadGiftCard(cardId: string, amount: number, method: 'CASH' | 'CARD') { return await this.giftCards.reload(cardId, amount, method); }
  public async transferGiftCard(cardId: string, toName: string, toEmail?: string, toPhone?: string) { return await this.giftCards.transfer(cardId, toName, toEmail, toPhone); }
  public getGiftCardIntegrity() { return this.giftCards.getIntegrityReport(); }
  public getGiftCardFraudSignals() { return this.giftCards.getFraudSignals(); }
  public getGiftCardSalesReport() { return this.giftCards.getSalesReport(); }

  /** إكراميات غير موزعة في فترة (للمدير). */
  public getTipsSummary(from: string, to: string, branchId?: string | null) {
    return this.waiterPay.getTipsSummary(from, to, branchId);
  }

  public getTipEligibleEmployees() {
    return this.waiterPay.getEligibleEmployees();
  }

  /** يوزّع إكراميات الفترة على موظفين كعمولات معلقة في HR. */
  public distributeTips(input: TipsDistributionInput) {
    return this.waiterPay.distributeTips(input);
  }

  // ── Reservations ────────────────────────────────────────────────────────

  // ── Extracted to reservationsSvc (delegated; signatures unchanged) ──
  public getReservations(date?: string) : RestaurantReservation[] { return this.reservationsSvc.getReservations(date); }
  public async saveReservation(input: { id?: string; customerName: string; phone?: string; guestsCount?: number; reservationDate: string; reservationTime?: string; tableId?: string | null; status?: RestaurantReservationStatus; occasion?: string; depositMinor?: number; notes?: string; extraTableIds?: string[]; isEvent?: boolean; depositMethod?: 'CASH' | 'CARD' | 'BANK_TRANSFER'; childrenCount?: number; sourceChannel?: 'WALKIN' | 'PHONE' | 'WEBSITE' | 'APP'; customerId?: string | null; }) : Promise<RestaurantReservation> { return await this.reservationsSvc.saveReservation(input); }
  public async updateReservationStatus(id: string, status: RestaurantReservationStatus, opts?: { reason?: string }) : Promise<void> { return await this.reservationsSvc.updateReservationStatus(id, status, opts); }
  public async refundReservationDeposit(id: string, reason?: string) : Promise<void> { return await this.reservationsSvc.refundReservationDeposit(id, reason); }
  public logOrderDelayReason(orderId: string, reason: string) : void { return this.reservationsSvc.logOrderDelayReason(orderId, reason); }
  public getWaitlist() : RestaurantWaitlistEntry[] { return this.reservationsSvc.getWaitlist(); }
  public addToWaitlist(input: { customerName: string; phone?: string; guestsCount?: number; notes?: string }) : RestaurantWaitlistEntry { return this.reservationsSvc.addToWaitlist(input); }
  public updateWaitlistStatus(id: string, status: RestaurantWaitlistStatus) : void { return this.reservationsSvc.updateWaitlistStatus(id, status); }
  public getDashboardKpis(): RestaurantDashboardKpis {
    const actor = this.requirePermission('restaurant.view');
    const scope = this.branchAccess.sqlScope('o.branch_id', undefined, actor);
    const today = localDateString();
    const billed = this.db.query<{ totalMinor: number; count: number }>(
      `SELECT COALESCE(SUM(si.total_amount - COALESCE(si.returned_amount, 0)), 0) AS totalMinor,
              COUNT(DISTINCT o.id) AS count
       FROM sales_invoices si
       JOIN restaurant_orders o ON o.id = si.restaurant_order_id
       WHERE si.invoice_status != 'VOID' AND date(o.created_at) = date(?) AND ${scope.clause}`,
      [today, ...scope.params]
    )[0];
    const open = this.db.query<{ c: number }>(
      `SELECT COUNT(*) AS c FROM restaurant_orders o WHERE o.status = 'OPEN' AND ${scope.clause}`,
      scope.params
    )[0]?.c ?? 0;
    const tables = this.getTables();
    const occupied = tables.filter((t) => t.occupied).length;
    const lateItems = this.db.query<{ c: number }>(
      `SELECT COUNT(*) AS c FROM restaurant_order_items i
       JOIN restaurant_orders o ON o.id = i.order_id
       WHERE o.status = 'OPEN' AND i.kitchen_status IN ('NEW','PREPARING')
         AND julianday('now') - julianday(i.created_at) > 30
         AND ${this.branchAccess.sqlScope('o.branch_id', undefined, actor).clause}`,
      this.branchAccess.sqlScope('o.branch_id', undefined, actor).params
    )[0]?.c ?? 0;

    const todaySales = major(billed?.totalMinor ?? 0);
    const todayOrders = billed?.count ?? 0;
    return {
      todaySales,
      todayOrders,
      openOrders: open,
      occupiedTables: occupied,
      totalTables: tables.filter((t) => t.isActive).length,
      avgTicket: todayOrders > 0 ? round2(todaySales / todayOrders) : 0,
      lateKitchenItems: lateItems,
    };
  }

  // ── helpers ─────────────────────────────────────────────────────────────

  /** Merge two open orders: move every item of `sourceId` into `targetId`, then close the source (frees its table). */
  public mergeOrders(targetId: string, sourceId: string): RestaurantOrder {
    const actor = this.requirePermission('restaurant.orders.update');
    if (targetId === sourceId) throw new Error('لا يمكن دمج الطلب مع نفسه.');
    const target = this.getOrder(targetId);
    const source = this.getOrder(sourceId);
    if (!target || !source) throw new Error('طلب المطعم غير موجود.');
    if (target.status !== 'OPEN' || source.status !== 'OPEN') throw new Error('الدمج متاح للطلبات المفتوحة فقط.');
    if (target.branchId !== source.branchId) throw new Error('الطلبان يتبعان فرعين مختلفين.');
    this.branchAccess.requireBranchAccess(target.branchId, actor);
    if (target.serviceMode !== source.serviceMode) throw new Error('لا يمكن دمج طلبين من نوعين مختلفين (صالة/تيك أوي/توصيل).');
    if (source.items.some((i) => i.billedInvoiceId)) throw new Error('الطلب المصدر به أصناف مفوترة جزئياً — أغلق الفاتورة أولاً قبل الدمج.');
    this.db.run(
      `UPDATE restaurant_order_items SET order_id = ?, updated_at = CURRENT_TIMESTAMP
       WHERE order_id = ? AND billed_invoice_id IS NULL`,
      [targetId, sourceId]
    );
    this.db.run(
      `UPDATE restaurant_orders SET guest_count = COALESCE(guest_count, 0) + ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [Math.max(0, Number(source.guestCount) || 0), targetId]
    );
    this.db.run(
      `UPDATE restaurant_orders SET status = 'CANCELLED', table_id = NULL, bill_requested = 0,
         notes = COALESCE(notes || ' | ', '') || ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [`مدموج في ${target.orderNumber}`, sourceId]
    );
    this.audit(actor.id, actor.fullName, 'دمج طلبات مطعم', targetId, {
      target: target.orderNumber, source: source.orderNumber, movedItems: source.items.length,
    });
    return this.getOrder(targetId)!;
  }

  /**
   * Split an open order: move the selected lines (or part of a line's quantity)
   * into a NEW open order, optionally on another free table. Returns the new order.
   *
   * - Whole lines keep their kitchen status, station and production link.
   * - A partial quantity can only be split from a line that is still NEW and has
   *   no production order yet (otherwise stock was already consumed for the full line).
   * - The source must keep at least one live line (to move everything use a table transfer).
   */
  public splitOrderItems(
    orderId: string,
    selections: Array<{ itemId: string; quantity?: number }>,
    options: { tableId?: string | null } = {}
  ): RestaurantOrder {
    const actor = this.requirePermission('restaurant.orders.update');
    const order = this.getOrder(orderId);
    if (!order) throw new Error('طلب المطعم غير موجود.');
    if (order.status !== 'OPEN') throw new Error('التقسيم متاح للطلبات المفتوحة فقط.');
    this.branchAccess.requireBranchAccess(order.branchId, actor);
    if (!selections.length) throw new Error('اختر صنفاً واحداً على الأقل للتقسيم.');
    if (new Set(selections.map((s) => s.itemId)).size !== selections.length) throw new Error('صنف مكرر في التقسيم.');

    const tableId = options.tableId || null;
    if (tableId) {
      const table = this.db.query<{ branchId: string; isActive: number; state: string | null }>(
        `SELECT branch_id AS branchId, is_active AS isActive, table_state AS state FROM restaurant_tables WHERE id = ?`, [tableId]
      )[0];
      if (!table || !table.isActive) throw new Error('الطاولة غير نشطة.');
      if (table.state === 'CLOSED') throw new Error('الطاولة مغلقة ولا تقبل طلبات.');
      if (table.branchId !== order.branchId) throw new Error('الطاولة تتبع فرعاً مختلفاً عن الطلب.');
      if (this.db.query<{ id: string }>(`SELECT id FROM restaurant_orders WHERE table_id = ? AND status = 'OPEN' LIMIT 1`, [tableId])[0]) {
        throw new Error('الطاولة مرتبطة بطلب مفتوح بالفعل.');
      }
    }

    type Row = { id: string; quantity: number; kitchenStatus: string; productionOrderId: string | null; billedInvoiceId: string | null };
    const rows = this.db.query<Row>(
      `SELECT id, quantity, kitchen_status AS kitchenStatus, production_order_id AS productionOrderId,
              billed_invoice_id AS billedInvoiceId
       FROM restaurant_order_items WHERE order_id = ?`, [orderId]
    );
    const byId = new Map(rows.map((r) => [r.id, r]));
    const plan: Array<{ row: Row; moveQty: number; whole: boolean }> = [];
    for (const sel of selections) {
      const row = byId.get(sel.itemId);
      if (!row) throw new Error('صنف لا يتبع هذا الطلب.');
      if (row.kitchenStatus === 'VOID') throw new Error('لا يمكن تقسيم صنف ملغى.');
      if (row.billedInvoiceId) throw new Error('لا يمكن تقسيم صنف تمت فوترته.');
      const qty = sel.quantity ?? row.quantity;
      if (!Number.isFinite(qty) || qty <= 0 || qty > row.quantity) throw new Error('كمية التقسيم غير صالحة.');
      const whole = qty === row.quantity;
      if (!whole && (row.kitchenStatus !== 'NEW' || row.productionOrderId)) {
        throw new Error('لا يمكن تقسيم كمية صنف بدأ تحضيره — انقل الصنف كاملاً.');
      }
      plan.push({ row, moveQty: qty, whole });
    }
    const remaining = rows.filter((r) => r.kitchenStatus !== 'VOID' && !r.billedInvoiceId).some((r) => {
      const p = plan.find((x) => x.row.id === r.id);
      return !p || !p.whole;
    });
    if (!remaining) throw new Error('لا يمكن نقل كل الأصناف — استخدم نقل الطاولة بدلاً من التقسيم.');

    const newId = `ro_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    const now = new Date().toISOString();
    let newNumber = '';
    this.db.executeTransaction((db) => {
      newNumber = db.nextNumber('RST');
      db.run(
        `INSERT INTO restaurant_orders
           (id, order_number, branch_id, table_id, service_mode, channel, guest_name, guest_phone, customer_id, warehouse_id,
            waiter_id, guest_count, notes, delivery_zone, delivery_address, delivery_phone, delivery_fee_minor,
            delivery_lat, delivery_lng, created_by, created_at, updated_at,
            scheduled_at, vehicle_info, room_number, event_guests, deposit_minor, packaging_notes, delivery_instructions)
         SELECT ?, ?, branch_id, ?, service_mode, channel, guest_name, guest_phone, customer_id, warehouse_id,
                waiter_id, 1, ?, delivery_zone, delivery_address, delivery_phone, 0,
                delivery_lat, delivery_lng, ?, ?, ?,
                scheduled_at, vehicle_info, room_number, event_guests, 0, packaging_notes, delivery_instructions
         FROM restaurant_orders WHERE id = ?`,
        [newId, newNumber, tableId, `مقسوم من ${order.orderNumber}`, actor.id, now, now, orderId]
      );
      const itemCols = (db.query<{ name: string }>(`PRAGMA table_info(restaurant_order_items)`))
        .map((c) => c.name)
        .filter((n) => !['id', 'order_id', 'quantity', 'created_at', 'updated_at', 'billed_invoice_id'].includes(n));
      for (const { row, moveQty, whole } of plan) {
        if (whole) {
          db.run(`UPDATE restaurant_order_items SET order_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [newId, row.id]);
          continue;
        }
        const copyId = `roi_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
        db.run(
          `INSERT INTO restaurant_order_items (id, order_id, quantity, created_at, updated_at, ${itemCols.join(', ')})
           SELECT ?, ?, ?, ?, ?, ${itemCols.join(', ')} FROM restaurant_order_items WHERE id = ?`,
          [copyId, newId, moveQty, now, now, row.id]
        );
        db.run(
          `INSERT INTO restaurant_order_item_modifiers (id, order_item_id, modifier_id, name, price_minor)
           SELECT 'rom_' || substr(lower(hex(randomblob(6))), 1, 12), ?, modifier_id, name, price_minor
           FROM restaurant_order_item_modifiers WHERE order_item_id = ?`,
          [copyId, row.id]
        );
        db.run(
          `INSERT INTO restaurant_order_item_exclusions (id, order_item_id, name, product_id)
           SELECT 'rox_' || substr(lower(hex(randomblob(6))), 1, 12), ?, name, product_id
           FROM restaurant_order_item_exclusions WHERE order_item_id = ?`,
          [copyId, row.id]
        );
        db.run(`UPDATE restaurant_order_items SET quantity = quantity - ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [moveQty, row.id]);
      }
      this.auditIn(db, actor.id, actor.fullName, 'تقسيم طلب مطعم', orderId, {
        source: order.orderNumber, created: newNumber, tableId,
        items: plan.map((p) => ({ itemId: p.row.id, quantity: p.moveQty })),
      });
    });
    return this.getOrder(newId)!;
  }

  /** Kitchen-side events that don't change data (help request, postpone, ticket print) — recorded in the audit log. */
  public logKitchenEvent(orderId: string, event: 'HELP' | 'POSTPONE' | 'PRINT', stationName?: string | null): void {
    const actor = this.requirePermission('restaurant.kitchen.manage');
    const order = this.getOrder(orderId);
    if (!order) throw new Error('طلب المطعم غير موجود.');
    const label = event === 'HELP' ? 'طلب مساعدة من المطبخ' : event === 'POSTPONE' ? 'تأجيل طلب في المطبخ' : 'طباعة تذكرة مطبخ';
    this.audit(actor.id, actor.fullName, label, orderId, { orderNumber: order.orderNumber, station: stationName ?? null });
  }

  /** Audit trail for an order and its line items (newest first). */
  public getOrderAuditLog(orderId: string): Array<{ id: string; userName: string; action: string; createdAt: string; details: string | null }> {
    this.requirePermission('restaurant.view');
    const order = this.getOrder(orderId);
    if (!order) return [];
    const ids = [orderId, ...order.items.map((i) => i.id)];
    return this.db.query<{ id: string; user_name: string; action: string; created_at: string; new_values: string | null }>(
      `SELECT id, user_name, action, created_at, new_values FROM audit_logs
       WHERE module = 'RESTAURANT' AND record_id IN (${ids.map(() => '?').join(',')})
       ORDER BY created_at DESC, rowid DESC LIMIT 200`,
      ids
    ).map((r) => ({ id: r.id, userName: r.user_name, action: r.action, createdAt: r.created_at, details: r.new_values }));
  }

  /** Append a note to an order. Allowed on any status; always audited. */
  public addOrderNote(orderId: string, note: string): RestaurantOrder {
    const actor = this.requirePermission('restaurant.orders.update');
    const order = this.getOrder(orderId);
    if (!order) throw new Error('طلب المطعم غير موجود.');
    const text = note.trim();
    if (!text) throw new Error('الملاحظة فارغة.');
    this.db.run(
      `UPDATE restaurant_orders SET notes = COALESCE(notes || ' | ', '') || ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [text, orderId]
    );
    this.audit(actor.id, actor.fullName, order.status === 'OPEN' ? 'إضافة ملاحظة لطلب مطعم' : 'إضافة ملاحظة لطلب مطعم بعد الإغلاق', orderId, { orderNumber: order.orderNumber, status: order.status, note: text });
    return this.getOrder(orderId)!;
  }

  /** Change the customer of an open order. Audited with old/new customer. */
  public changeOrderCustomer(orderId: string, customerId: string): RestaurantOrder {
    const actor = this.requirePermission('restaurant.orders.update');
    const order = this.getOrder(orderId);
    if (!order) throw new Error('طلب المطعم غير موجود.');
    if (order.status !== 'OPEN') throw new Error('لا يمكن تغيير عميل طلب مغلق.');
    const customer = this.db.query<{ id: string; name: string }>(`SELECT id, name FROM customers WHERE id = ?`, [customerId])[0];
    if (!customer) throw new Error('العميل غير موجود.');
    this.db.run(`UPDATE restaurant_orders SET customer_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [customerId, orderId]);
    this.audit(actor.id, actor.fullName, 'تغيير عميل طلب مطعم', orderId, {
      orderNumber: order.orderNumber, from: order.customerName, to: customer.name,
    });
    return this.getOrder(orderId)!;
  }

  /** Log a reprint (receipt/invoice) so post-payment actions are traceable. */
  /**
   * تسجيل فتح درج النقدية. الفتح اليدوي («بدون بيع») يتطلب سببًا، والفتح التلقائي
   * يحدث عند دفع نقدي. يُسجَّل في سجل التدقيق مع المستخدم والوردية.
   */
  public logCashDrawerOpen(kind: 'MANUAL' | 'AUTO', reason?: string, orderId?: string | null): void {
    const actor = this.requirePermission('restaurant.view');
    const note = reason?.trim() ?? '';
    if (kind === 'MANUAL' && !note) throw new Error('سبب فتح الدرج مطلوب.');
    const order = orderId ? this.getOrder(orderId) : null;
    this.audit(actor.id, actor.fullName, kind === 'MANUAL' ? 'فتح درج النقدية يدويًا (بدون بيع)' : 'فتح درج النقدية تلقائيًا عند دفع نقدي',
      orderId ?? 'cash-drawer', { kind, reason: note || null, orderNumber: order?.orderNumber ?? null });
  }

  public logOrderReprint(orderId: string, kind: 'ORDER' | 'INVOICE'): void {
    const actor = this.requirePermission('restaurant.view');
    const order = this.getOrder(orderId);
    if (!order) return;
    this.audit(actor.id, actor.fullName, kind === 'INVOICE' ? 'إعادة طباعة فاتورة طلب مطعم' : 'طباعة طلب مطعم', orderId, {
      orderNumber: order.orderNumber, status: order.status,
    });
  }

  private recordKitchenTransition(
    db: DatabaseManager,
    item: RestaurantOrderItem,
    fromStatus: string,
    toStatus: string,
    userId: string,
    reason: string | null = null,
  ): void {
    db.run(
      `INSERT INTO restaurant_kitchen_events
         (id, order_id, item_id, station_id, from_status, to_status, reason, changed_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [`rke_${uuidv4().replace(/-/g, '').slice(0, 12)}`, item.orderId, item.id,
        item.stationId, fromStatus, toStatus, reason, userId]
    );
  }

  private audit(userId: string, userName: string, action: string, recordId: string, values: object): void {
    writeAuditLog({
      userId,
      userName,
      action,
      module: 'RESTAURANT',
      recordId,
      newValues: JSON.stringify(values),
      source: 'RESTAURANT',
    });
  }

  private recordManualPriceChange(
    db: DatabaseManager,
    orderId: string,
    orderItemId: string,
    productId: string,
    menuItemId: string | null,
    change: { oldPriceMinor: number; newPriceMinor: number; reason: string; approvalId: string | null },
    actor: ReturnType<typeof AuthService.requireAuth>,
    source: string,
  ): void {
    const id = `rmp_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    db.run(
      `INSERT INTO restaurant_manual_price_changes
        (id, order_id, order_item_id, product_id, menu_item_id,
         old_price_minor, new_price_minor, reason, changed_by, changed_by_name, approval_id, source)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, orderId, orderItemId, productId, menuItemId,
        change.oldPriceMinor, change.newPriceMinor, change.reason,
        actor.id, actor.fullName, change.approvalId, source]
    );
    this.auditIn(db, actor.id, actor.fullName, 'تغيير سعر صنف مطعم يدوي', orderItemId, {
      orderId,
      productId,
      menuItemId,
      oldPriceMinor: change.oldPriceMinor,
      newPriceMinor: change.newPriceMinor,
      reason: change.reason,
      approvalId: change.approvalId,
      source,
    });
  }

  private auditIn(_db: DatabaseManager, userId: string, userName: string, action: string, recordId: string, values: object): void {
    writeAuditLog({
      userId,
      userName,
      action,
      module: 'RESTAURANT',
      recordId,
      newValues: JSON.stringify(values),
      source: 'RESTAURANT',
    });
  }
}
