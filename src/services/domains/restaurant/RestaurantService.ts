import { v4 as uuidv4 } from 'uuid';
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
import { roundingAdjustment } from './billAdjustments';
import { OperationApprovalGate } from '../approvals/OperationApprovalGate';
import { ApprovalPolicyService } from '../approvals/ApprovalPolicyService';
import { writeAuditLog } from '../security/auditWriter';
import { isServiceProduct } from '../../../utils/products/productUnits';
import type { PaymentType, SalesInvoice } from '../../../types';
import type {
  CreateRestaurantOrderInput,
  RestaurantDashboardKpis,
  RestaurantOrder,
  RestaurantOrderItem,
  RestaurantOrderItemInput,
  RestaurantOrderItemModifier,
  RestaurantReservation,
  RestaurantSection,
  RestaurantServiceMode,
  RestaurantTable,
  RestaurantTableShape,
  RestaurantWaitlistEntry,
} from './types';
import type { RestaurantKitchenStatus, RestaurantReservationStatus, RestaurantWaitlistStatus } from './types';

export { SERVICE_MODE_LABELS };

import { KITCHEN_TRANSITIONS, SERVICE_MODE_LABELS } from './restaurantConstants';
import { major, minor } from './restaurantMoney';
import { ORDER_SELECT, mapOrderRow, type OrderRow } from './orderMapping';

export class RestaurantService {
  private db = DatabaseManager.getInstance();
  private branchAccess = new BranchAccessService();
  private manufacturing = new ManufacturingService();
  private sales = new SalesService();
  private recipes = new RestaurantRecipeService();
  private engagement = new RestaurantEngagementService();

  private requirePermission(permission: string) {
    ModuleRegistryService.assertModuleEnabled('restaurant');
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, permission);
    return actor;
  }

  // ── Sections ────────────────────────────────────────────────────────────

  public getSections(): RestaurantSection[] {
    const actor = this.requirePermission('restaurant.view');
    const scope = this.branchAccess.sqlScope('s.branch_id', undefined, actor);
    return this.db.query<RestaurantSection>(
      `SELECT s.id, s.branch_id AS branchId, s.name, s.color, s.sort_order AS sortOrder,
              CASE WHEN s.is_active = 1 THEN 1 ELSE 0 END AS isActiveFlag
       FROM restaurant_sections s
       WHERE ${scope.clause}
       ORDER BY s.sort_order, s.name`,
      scope.params
    ).map((row: any) => ({ ...row, isActive: row.isActiveFlag === 1 }));
  }

  public saveSection(input: { id?: string; name: string; color?: string; sortOrder?: number; isActive?: boolean }): RestaurantSection {
    const actor = this.requirePermission('restaurant.manage');
    const name = input.name.trim();
    if (!name) throw new Error('اسم القسم مطلوب.');
    const branchId = this.branchAccess.getDefaultAccessibleBranchId(actor);
    const now = new Date().toISOString();
    let resultId = input.id;
    if (input.id) {
      const existing = this.db.query<{ id: string; branchId: string }>(
        `SELECT id, branch_id AS branchId FROM restaurant_sections WHERE id = ?`, [input.id]
      )[0];
      if (!existing) throw new Error('القسم غير موجود.');
      this.branchAccess.requireBranchAccess(existing.branchId, actor);
      this.db.run(
        `UPDATE restaurant_sections SET name = ?, color = ?, sort_order = ?, is_active = ?, updated_at = ? WHERE id = ?`,
        [name, input.color ?? null, input.sortOrder ?? 0, input.isActive === false ? 0 : 1, now, input.id]
      );
    } else {
      const id = `rs_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
      this.db.run(
        `INSERT INTO restaurant_sections (id, branch_id, name, color, sort_order) VALUES (?, ?, ?, ?, ?)`,
        [id, branchId, name, input.color ?? null, input.sortOrder ?? 0]
      );
      this.audit(actor.id, actor.fullName, 'إضافة قسم صالة', id, { name });
      resultId = id;
    }
    return this.getSections().find((s) => s.id === resultId)!;
  }

  public deleteSection(id: string): void {
    const actor = this.requirePermission('restaurant.manage');
    const section = this.db.query<{ id: string; branchId: string }>(
      `SELECT id, branch_id AS branchId FROM restaurant_sections WHERE id = ?`, [id]
    )[0];
    if (!section) throw new Error('القسم غير موجود.');
    this.branchAccess.requireBranchAccess(section.branchId, actor);
    const used = this.db.query<{ c: number }>(
      `SELECT COUNT(*) AS c FROM restaurant_tables WHERE section_id = ? AND is_active = 1`, [id]
    )[0]?.c ?? 0;
    if (used > 0) throw new Error('لا يمكن حذف قسم مرتبط بطاولات نشطة.');
    this.db.run(`DELETE FROM restaurant_sections WHERE id = ?`, [id]);
  }

  // ── Tables ──────────────────────────────────────────────────────────────

  public getTables(): RestaurantTable[] {
    const actor = this.requirePermission('restaurant.view');
    const scope = this.branchAccess.sqlScope('t.branch_id', undefined, actor);
    const rows = this.db.query<any>(
      `SELECT t.id, t.branch_id AS branchId, t.section_id AS sectionId,
              sec.name AS sectionName, t.table_number AS tableNumber, t.label,
              t.capacity, t.shape, t.pos_x AS posX, t.pos_y AS posY,
              t.waiter_name AS waiterName,
              t.needs_cleaning AS needsCleaningFlag, t.is_active AS isActiveFlag,
              CASE WHEN EXISTS (
                SELECT 1 FROM restaurant_orders o
                WHERE o.table_id = t.id AND o.status = 'OPEN'
              ) THEN 1 ELSE 0 END AS occupiedFlag,
              CASE WHEN EXISTS (
                SELECT 1 FROM restaurant_orders o
                WHERE o.table_id = t.id AND o.status = 'OPEN' AND o.bill_requested = 1
              ) THEN 1 ELSE 0 END AS billRequestedFlag,
              t.qr_token AS qrToken, t.table_state AS tableState,
              t.state_reason AS stateReason, t.parent_table_id AS parentTableId
       FROM restaurant_tables t
       LEFT JOIN restaurant_sections sec ON sec.id = t.section_id
       WHERE ${scope.clause}
       ORDER BY t.branch_id, t.table_number`,
      scope.params
    );
    return rows.map((row: any) => ({
      ...row,
      needsCleaning: row.needsCleaningFlag === 1,
      isActive: row.isActiveFlag === 1,
      occupied: row.occupiedFlag === 1,
      billRequested: row.billRequestedFlag === 1,
      qrToken: row.qrToken ?? null,
      tableState: row.tableState === 'CLOSED' || row.tableState === 'MANAGER' ? row.tableState : 'NORMAL',
      stateReason: row.stateReason ?? null,
      parentTableId: row.parentTableId ?? null,
    }));
  }

  /** Set the table state (NORMAL / CLOSED / MANAGER). A table with an open order cannot be CLOSED. */
  public setTableState(tableId: string, state: 'NORMAL' | 'CLOSED' | 'MANAGER', reason?: string): void {
    const actor = this.requirePermission('restaurant.orders.update');
    const table = this.db.query<{ id: string; branchId: string; tableNumber: number; tableState: string }>(
      `SELECT id, branch_id AS branchId, table_number AS tableNumber, table_state AS tableState FROM restaurant_tables WHERE id = ?`, [tableId]
    )[0];
    if (!table) throw new Error('الطاولة غير موجودة.');
    this.branchAccess.requireBranchAccess(table.branchId, actor);
    if (state === 'CLOSED') {
      const open = this.db.query<{ id: string }>(`SELECT id FROM restaurant_orders WHERE table_id = ? AND status = 'OPEN' LIMIT 1`, [tableId])[0];
      if (open) throw new Error('لا يمكن إغلاق طاولة عليها طلب مفتوح.');
    }
    this.db.run(
      `UPDATE restaurant_tables SET table_state = ?, state_reason = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [state, state === 'NORMAL' ? null : (reason?.trim() || null), tableId]
    );
    this.audit(actor.id, actor.fullName, 'تغيير حالة طاولة مطعم', tableId, {
      tableNumber: table.tableNumber, from: table.tableState, to: state, reason: reason ?? null,
    });
  }

  /** Split a table into an extra linked table (e.g. 5 → 5-ب) so a second party gets its own bill. */
  public splitTable(tableId: string): RestaurantTable {
    const actor = this.requirePermission('restaurant.manage');
    const src = this.db.query<{ id: string; branchId: string; sectionId: string | null; tableNumber: number; label: string | null; capacity: number; shape: string; parentTableId: string | null; tableState: string }>(
      `SELECT id, branch_id AS branchId, section_id AS sectionId, table_number AS tableNumber, label, capacity, shape,
              parent_table_id AS parentTableId, table_state AS tableState FROM restaurant_tables WHERE id = ?`, [tableId]
    )[0];
    if (!src) throw new Error('الطاولة غير موجودة.');
    if (src.tableState === 'CLOSED') throw new Error('الطاولة مغلقة.');
    this.branchAccess.requireBranchAccess(src.branchId, actor);
    const rootId = src.parentTableId ?? src.id;
    const root = this.db.query<{ tableNumber: number; label: string | null }>(
      `SELECT table_number AS tableNumber, label FROM restaurant_tables WHERE id = ?`, [rootId]
    )[0] ?? src;
    const siblings = this.db.query<{ c: number }>(`SELECT COUNT(*) AS c FROM restaurant_tables WHERE parent_table_id = ?`, [rootId])[0]?.c ?? 0;
    const letters = ['ب', 'ج', 'د', 'هـ', 'و'];
    if (siblings >= letters.length) throw new Error('بلغت الطاولة الحد الأقصى من التقسيم.');
    const maxNo = this.db.query<{ m: number | null }>(
      `SELECT MAX(table_number) AS m FROM restaurant_tables WHERE branch_id = ?`, [src.branchId]
    )[0]?.m ?? src.tableNumber;
    const id = `rt_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    const base = root.label ?? `طاولة ${root.tableNumber}`;
    this.db.run(
      `INSERT INTO restaurant_tables (id, branch_id, section_id, table_number, label, capacity, shape, qr_token, parent_table_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, src.branchId, src.sectionId, maxNo + 1, `${base}-${letters[siblings]}`, Math.max(1, Math.ceil(src.capacity / 2)),
        src.shape, uuidv4().replace(/-/g, ''), rootId]
    );
    this.audit(actor.id, actor.fullName, 'تقسيم طاولة مطعم', id, { from: src.tableNumber, newTable: maxNo + 1 });
    return this.getTables().find((t) => t.id === id)!;
  }

  /** Remove a split table once it has no open order (soft: deactivates it). */
  public mergeSplitTableBack(tableId: string): void {
    const actor = this.requirePermission('restaurant.manage');
    const t = this.db.query<{ id: string; parentTableId: string | null; branchId: string }>(
      `SELECT id, parent_table_id AS parentTableId, branch_id AS branchId FROM restaurant_tables WHERE id = ?`, [tableId]
    )[0];
    if (!t?.parentTableId) throw new Error('هذه ليست طاولة مقسومة.');
    this.branchAccess.requireBranchAccess(t.branchId, actor);
    const open = this.db.query<{ id: string }>(`SELECT id FROM restaurant_orders WHERE table_id = ? AND status = 'OPEN' LIMIT 1`, [tableId])[0];
    if (open) throw new Error('على الطاولة طلب مفتوح — حصّله أو انقله أولًا.');
    this.db.run(`UPDATE restaurant_tables SET is_active = 0, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [tableId]);
    this.audit(actor.id, actor.fullName, 'إلغاء تقسيم طاولة مطعم', tableId, {});
  }

  public saveTable(input: {
    id?: string; tableNumber: number; label?: string; capacity?: number;
    sectionId?: string | null; shape?: RestaurantTableShape;
    posX?: number | null; posY?: number | null; isActive?: boolean;
  }): RestaurantTable {
    const actor = this.requirePermission('restaurant.manage');
    if (!Number.isInteger(input.tableNumber) || input.tableNumber < 1) {
      throw new Error('رقم الطاولة يجب أن يكون رقماً موجباً.');
    }
    const capacity = input.capacity ?? 2;
    if (!Number.isInteger(capacity) || capacity < 1) throw new Error('سعة الطاولة غير صالحة.');
    const shape = input.shape ?? 'SQUARE';
    const branchId = input.id
      ? this.db.query<{ branchId: string }>(
          `SELECT branch_id AS branchId FROM restaurant_tables WHERE id = ?`, [input.id]
        )[0]?.branchId
      : this.branchAccess.getDefaultAccessibleBranchId(actor);
    if (!branchId) throw new Error('الطاولة غير موجودة.');
    this.branchAccess.requireBranchAccess(branchId, actor);
    const now = new Date().toISOString();
    let resultId = input.id;
    if (input.id) {
      this.db.run(
        `UPDATE restaurant_tables SET table_number = ?, label = ?, capacity = ?, section_id = ?,
           shape = ?, pos_x = ?, pos_y = ?, is_active = ?, updated_at = ? WHERE id = ?`,
        [input.tableNumber, input.label?.trim() || null, capacity, input.sectionId || null,
          shape, input.posX ?? null, input.posY ?? null, input.isActive === false ? 0 : 1, now, input.id]
      );
    } else {
      const id = `rt_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
      const duplicate = this.db.query<{ id: string }>(
        `SELECT id FROM restaurant_tables WHERE branch_id = ? AND table_number = ?`, [branchId, input.tableNumber]
      )[0];
      if (duplicate) throw new Error('رقم الطاولة مستخدم بالفعل في هذا الفرع.');
      this.db.run(
        `INSERT INTO restaurant_tables
          (id, branch_id, section_id, table_number, label, capacity, shape, pos_x, pos_y, qr_token)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, branchId, input.sectionId || null, input.tableNumber, input.label?.trim() || null,
          capacity, shape, input.posX ?? null, input.posY ?? null, uuidv4().replace(/-/g, '')]
      );
      this.audit(actor.id, actor.fullName, 'إضافة طاولة مطعم', id, { tableNumber: input.tableNumber });
      resultId = id;
    }
    return this.getTables().find((t) => t.id === resultId)!;
  }

  /** Persists a table's position on the floor plan. Coordinates are percentages (0-100) of the section canvas. */
  public updateTablePosition(tableId: string, posX: number, posY: number): void {
    const actor = this.requirePermission('restaurant.manage');
    if (!Number.isFinite(posX) || !Number.isFinite(posY)) throw new Error('إحداثيات الطاولة غير صالحة.');
    const table = this.db.query<{ id: string; branchId: string }>(
      `SELECT id, branch_id AS branchId FROM restaurant_tables WHERE id = ?`, [tableId]
    )[0];
    if (!table) throw new Error('الطاولة غير موجودة.');
    this.branchAccess.requireBranchAccess(table.branchId, actor);
    const clamp = (v: number) => Math.min(100, Math.max(0, Math.round(v * 100) / 100));
    this.db.run(
      `UPDATE restaurant_tables SET pos_x = ?, pos_y = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [clamp(posX), clamp(posY), tableId]
    );
    this.audit(actor.id, actor.fullName, 'تحريك طاولة في خريطة الصالة', tableId, { posX, posY });
  }

  public setTableActive(tableId: string, isActive: boolean): void {
    const actor = this.requirePermission('restaurant.manage');
    const table = this.db.query<{ id: string; branchId: string }>(
      `SELECT id, branch_id AS branchId FROM restaurant_tables WHERE id = ?`, [tableId]
    )[0];
    if (!table) throw new Error('الطاولة غير موجودة.');
    this.branchAccess.requireBranchAccess(table.branchId, actor);
    if (!isActive) {
      const open = this.db.query<{ id: string }>(
        `SELECT id FROM restaurant_orders WHERE table_id = ? AND status = 'OPEN' LIMIT 1`, [tableId]
      )[0];
      if (open) throw new Error('لا يمكن إيقاف طاولة عليها طلب مفتوح.');
    }
    this.db.run(
      `UPDATE restaurant_tables SET is_active = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [isActive ? 1 : 0, tableId]
    );
  }

  public setTableCleaning(tableId: string, needsCleaning: boolean): void {
    const actor = this.requirePermission('restaurant.orders.update');
    const table = this.db.query<{ id: string; branchId: string }>(
      `SELECT id, branch_id AS branchId FROM restaurant_tables WHERE id = ?`, [tableId]
    )[0];
    if (!table) throw new Error('الطاولة غير موجودة.');
    this.branchAccess.requireBranchAccess(table.branchId, actor);
    this.db.run(
      `UPDATE restaurant_tables SET needs_cleaning = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [needsCleaning ? 1 : 0, tableId]
    );
  }

  public setTableWaiter(tableId: string, waiterName: string | null): void {
    const actor = this.requirePermission('restaurant.orders.update');
    const table = this.db.query<{ id: string; branchId: string }>(
      `SELECT id, branch_id AS branchId FROM restaurant_tables WHERE id = ?`, [tableId]
    )[0];
    if (!table) throw new Error('الطاولة غير موجودة.');
    this.branchAccess.requireBranchAccess(table.branchId, actor);
    this.db.run(
      `UPDATE restaurant_tables SET waiter_name = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [waiterName?.trim() || null, tableId]
    );
  }

  // ── QR self-ordering ────────────────────────────────────────────────────

  /** Returns the table's QR token, generating one for legacy rows if needed. */
  public ensureTableQrToken(tableId: string): string {
    const actor = this.requirePermission('restaurant.view');
    const table = this.db.query<{ id: string; branchId: string; qrToken: string | null }>(
      `SELECT id, branch_id AS branchId, qr_token AS qrToken FROM restaurant_tables WHERE id = ?`,
      [tableId]
    )[0];
    if (!table) throw new Error('الطاولة غير موجودة.');
    this.branchAccess.requireBranchAccess(table.branchId, actor);
    if (table.qrToken) return table.qrToken;
    const token = uuidv4().replace(/-/g, '');
    this.db.run(
      `UPDATE restaurant_tables SET qr_token = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [token, tableId]
    );
    return token;
  }

  /** Rotates the QR token — old printed codes stop working immediately. */
  public regenerateTableQrToken(tableId: string): string {
    const actor = this.requirePermission('restaurant.manage');
    const table = this.db.query<{ id: string; branchId: string }>(
      `SELECT id, branch_id AS branchId FROM restaurant_tables WHERE id = ?`, [tableId]
    )[0];
    if (!table) throw new Error('الطاولة غير موجودة.');
    this.branchAccess.requireBranchAccess(table.branchId, actor);
    const token = uuidv4().replace(/-/g, '');
    this.db.run(
      `UPDATE restaurant_tables SET qr_token = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [token, tableId]
    );
    this.audit(actor.id, actor.fullName, 'تجديد رمز QR للطاولة', tableId, {});
    return token;
  }

  // ── Orders ──────────────────────────────────────────────────────────────

  private getOrderItems(orderId: string): RestaurantOrderItem[] {
    const rows = this.db.query<any>(
      `SELECT i.id, i.order_id AS orderId, i.product_id AS productId,
              p.name AS productName, i.menu_item_id AS menuItemId,
              p.base_unit AS baseUnit, i.quantity,
              i.unit_price_minor AS unitPriceMinor, i.discount_minor AS discountMinor,
              i.notes, i.seat_no AS seatNo, i.station_id AS stationId,
              st.name AS stationName,
              i.kitchen_status AS kitchenStatus,
              i.production_order_id AS productionOrderId,
              i.billed_invoice_id AS billedInvoiceId
       FROM restaurant_order_items i
       JOIN products p ON p.id = i.product_id
       JOIN restaurant_orders o ON o.id = i.order_id
       LEFT JOIN restaurant_kitchen_stations st ON st.id = i.station_id
       WHERE i.order_id = ? AND (o.status != 'OPEN' OR i.billed_invoice_id IS NULL)
       ORDER BY i.seat_no, i.created_at, i.id`,
      [orderId]
    );
    const modifiersByItem = new Map<string, RestaurantOrderItemModifier[]>();
    const mods = this.db.query<RestaurantOrderItemModifier>(
      `SELECT m.id, m.order_item_id AS orderItemId, m.modifier_id AS modifierId,
              m.name, m.price_minor AS priceMinor
       FROM restaurant_order_item_modifiers m
       JOIN restaurant_order_items i ON i.id = m.order_item_id
       WHERE i.order_id = ?`,
      [orderId]
    );
    for (const mod of mods) {
      const list = modifiersByItem.get(mod.orderItemId) ?? [];
      list.push(mod);
      modifiersByItem.set(mod.orderItemId, list);
    }
    return rows.map((row: any) => {
      const modifiers = modifiersByItem.get(row.id) ?? [];
      const modifierTotal = modifiers.reduce((sum, m) => sum + m.priceMinor, 0);
      const lineTotal = round2(
        (major(row.unitPriceMinor) + major(modifierTotal)) * row.quantity - major(row.discountMinor)
      );
      return {
        id: row.id,
        orderId: row.orderId,
        productId: row.productId,
        productName: row.productName,
        menuItemId: row.menuItemId,
        baseUnit: row.baseUnit,
        quantity: row.quantity,
        unitPrice: major(row.unitPriceMinor),
        discountMinor: row.discountMinor,
        notes: row.notes,
        seatNo: row.seatNo,
        stationId: row.stationId,
        stationName: row.stationName,
        kitchenStatus: row.kitchenStatus,
        productionOrderId: row.productionOrderId,
        billedInvoiceId: row.billedInvoiceId ?? null,
        modifiers,
        lineTotal,
      };
    });
  }

  private hydrateOrder(row: OrderRow): RestaurantOrder {
    return mapOrderRow(row, this.getOrderItems(row.id));
  }

  public getOpenOrders(): RestaurantOrder[] {
    const actor = this.requirePermission('restaurant.view');
    const scope = this.branchAccess.sqlScope('o.branch_id', undefined, actor);
    const rows = this.db.query<OrderRow>(
      `${ORDER_SELECT} WHERE o.status = 'OPEN' AND ${scope.clause}
       ORDER BY o.created_at, o.order_number LIMIT 500`,
      scope.params
    );
    return rows.map((row) => this.hydrateOrder(row));
  }

  public getOrder(orderId: string): RestaurantOrder | null {
    const actor = this.requirePermission('restaurant.view');
    const scope = this.branchAccess.sqlScope('o.branch_id', undefined, actor);
    const row = this.db.query<OrderRow>(
      `${ORDER_SELECT} WHERE o.id = ? AND ${scope.clause}`,
      [orderId, ...scope.params]
    )[0];
    return row ? this.hydrateOrder(row) : null;
  }

  public getOrders(filters: {
    status?: 'OPEN' | 'BILLED' | 'CANCELLED' | 'ALL';
    serviceMode?: RestaurantServiceMode;
    tableId?: string;
    dateFrom?: string;
    dateTo?: string;
    search?: string;
    limit?: number;
  } = {}): RestaurantOrder[] {
    const actor = this.requirePermission('restaurant.view');
    const scope = this.branchAccess.sqlScope('o.branch_id', undefined, actor);
    const clauses = [scope.clause];
    const params: unknown[] = [...scope.params];
    if (filters.status && filters.status !== 'ALL') {
      clauses.push('o.status = ?');
      params.push(filters.status);
    }
    if (filters.serviceMode) {
      clauses.push('o.service_mode = ?');
      params.push(filters.serviceMode);
    }
    if (filters.tableId) {
      clauses.push('o.table_id = ?');
      params.push(filters.tableId);
    }
    if (filters.dateFrom) {
      clauses.push("date(o.created_at) >= date(?)");
      params.push(filters.dateFrom);
    }
    if (filters.dateTo) {
      clauses.push("date(o.created_at) <= date(?)");
      params.push(filters.dateTo);
    }
    if (filters.search) {
      clauses.push('(o.order_number LIKE ? OR c.name LIKE ? OR c.phone LIKE ?)');
      const like = `%${filters.search}%`;
      params.push(like, like, like);
    }
    const rows = this.db.query<OrderRow>(
      `${ORDER_SELECT} WHERE ${clauses.join(' AND ')}
       ORDER BY o.created_at DESC LIMIT ?`,
      [...params, filters.limit ?? 300]
    );
    return rows.map((row) => this.hydrateOrder(row));
  }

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

  private buildOrderItem(
    input: RestaurantOrderItemInput,
    branchId: string,
    actor: ReturnType<typeof AuthService.requireAuth>,
  ): {
    productId: string; productName: string; baseUnit: string; menuItemId: string | null;
    stationId: string | null; quantity: number; unitPriceMinor: number; discountMinor: number;
    notes: string | null; seatNo: number | null;
    modifiers: Array<{ modifierId: string | null; name: string; priceMinor: number }>;
  } {
    const quantity = Number(input.quantity);
    if (!Number.isFinite(quantity) || quantity <= 0) throw new Error('كمية أحد الأصناف غير صالحة.');
    const company = this.branchAccess.companyScope('p.company_id', actor);
    const menuItem = input.menuItemId
      ? this.db.query<any>(
          `SELECT m.id, m.product_id AS productId, m.station_id AS stationId,
                  COALESCE((SELECT bp.price_minor FROM restaurant_menu_branch_prices bp
                            WHERE bp.menu_item_id = m.id AND bp.size_id = '' AND bp.branch_id = ?), m.unit_price_minor) AS unitPriceMinor,
                  m.is_available AS isAvailable,
                  m.is_hidden AS isHidden, p.name AS productName, p.base_unit AS baseUnit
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
    const unitPriceMinor = input.unitPrice != null
      ? minor(input.unitPrice)
      : (product.unitPriceMinor != null ? product.unitPriceMinor : minor(Number(this.db.query<{ price: number }>(
          `SELECT selling_price_m2 / 100.0 AS price FROM products WHERE id = ?`, [productId]
        )[0]?.price ?? 0)));
    if (!Number.isFinite(unitPriceMinor) || unitPriceMinor < 0) {
      throw new Error(`سعر الصنف «${product.productName}» غير صالح.`);
    }
    const modifiers = (input.modifiers ?? []).map((mod) => ({
      modifierId: mod.modifierId ?? null,
      name: mod.name,
      priceMinor: mod.priceMinor ?? 0,
    }));
    const discountMinor = Math.min(
      minor(Math.max(0, Number(input.discount) || 0)),
      Math.max(0, unitPriceMinor * quantity + modifiers.reduce((s, m) => s + m.priceMinor, 0) * quantity)
    );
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
    };
  }

  private assertCoordinates(lat?: number | null, lng?: number | null): void {
    if (lat == null && lng == null) return;
    if (lat == null || lng == null || !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
      throw new Error('إحداثيات موقع العميل غير صالحة.');
    }
  }

  public createOrder(input: CreateRestaurantOrderInput): RestaurantOrder {
    const actor = this.requirePermission('restaurant.orders.create');
    PermissionService.require(actor, 'restaurant.view');
    const branchId = this.resolveOrderBranch(input, actor);
    const customer = this.db.query<{ id: string }>(
      `SELECT c.id FROM customers c
       WHERE c.id = ?
         AND (c.company_id IS NULL OR c.company_id = (
           SELECT b.company_id FROM branches b WHERE b.id = ?
         ))`,
      [input.customerId, branchId]
    )[0];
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
    const items = input.items.map((item) => this.buildOrderItem(item, branchId, actor));

    if (input.serviceMode === 'DELIVERY') {
      const subtotalMinor = items.reduce((sum, it) =>
        sum + Math.round((it.unitPriceMinor + it.modifiers.reduce((m, x) => m + x.priceMinor, 0)) * it.quantity) - it.discountMinor, 0);
      new RestaurantDeliveryService().assertMinimumOrder(input.deliveryZone, branchId, subtotalMinor);
    }
    this.assertCoordinates(input.deliveryLat, input.deliveryLng);

    const channel = input.channel ?? 'POS';
    if (channel !== 'POS' && channel !== 'QR' && channel !== 'EXTERNAL') {
      throw new Error('قناة الطلب غير صالحة.');
    }
    const id = `ro_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    const now = new Date().toISOString();
    this.db.executeTransaction((db) => {
      const orderNumber = db.nextNumber('RST');
      db.run(
        `INSERT INTO restaurant_orders
          (id, order_number, branch_id, table_id, service_mode, channel, guest_name, guest_phone,
           customer_id, warehouse_id,
           waiter_id, guest_count, notes, delivery_zone, delivery_address, delivery_phone,
           delivery_fee_minor, delivery_lat, delivery_lng, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, orderNumber, branchId, input.tableId || null, input.serviceMode, channel,
          input.guestName?.trim() || null, input.guestPhone?.trim() || null,
          input.customerId,
          input.warehouseId, input.waiterId || actor.id, input.guestCount ?? 1,
          input.notes?.trim() || null, input.deliveryZone?.trim() || null,
          input.deliveryAddress?.trim() || null, input.deliveryPhone?.trim() || null,
          Math.round(input.deliveryFeeMinor ?? 0), input.deliveryLat ?? null, input.deliveryLng ?? null, actor.id, now, now]
      );
      for (const item of items) {
        const itemId = `roi_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
        db.run(
          `INSERT INTO restaurant_order_items
            (id, order_id, product_id, menu_item_id, quantity, unit_price_minor, discount_minor, notes, seat_no, station_id, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [itemId, id, item.productId, item.menuItemId, item.quantity, item.unitPriceMinor,
            item.discountMinor, item.notes, item.seatNo, item.stationId, now, now]
        );
        for (const mod of item.modifiers) {
          db.run(
            `INSERT INTO restaurant_order_item_modifiers (id, order_item_id, modifier_id, name, price_minor)
             VALUES (?, ?, ?, ?, ?)`,
            [`rom_${uuidv4().replace(/-/g, '').slice(0, 12)}`, itemId, mod.modifierId, mod.name, mod.priceMinor]
          );
        }
      }
      this.auditIn(db, actor.id, actor.fullName, 'إنشاء طلب مطعم', id, {
        orderNumber, serviceMode: input.serviceMode, channel, tableId: input.tableId || null, items: items.length,
      });
    });
    return this.getOrder(id)!;
  }

  /**
   * Converts an imported external delivery-platform order into an internal
   * restaurant order so it flows through the kitchen and dispatch pipeline.
   *
   * `items_json` accepts either a bare array or `{ items: [...] }`; each entry
   * may carry `productId` / `menuItemId`, or a `name` matched against the
   * branch menu. The external row is linked to the new order on success.
   */
  public acceptExternalOrder(
    externalOrderId: string,
    input: { customerId?: string; warehouseId?: string; deliveryFeeMinor?: number; notes?: string } = {}
  ): RestaurantOrder {
    const actor = this.requirePermission('restaurant.orders.create');
    PermissionService.require(actor, 'restaurant.view');
    const row = this.db.query<{
      platform: string; externalRef: string; branchId: string | null; customerName: string | null;
      phone: string | null; address: string | null; itemsJson: string | null;
      status: string; linkedOrderId: string | null;
    }>(
      `SELECT platform, external_ref AS externalRef, branch_id AS branchId,
              customer_name AS customerName, phone, address, items_json AS itemsJson,
              status, restaurant_order_id AS linkedOrderId
       FROM restaurant_external_delivery_orders WHERE id = ?`,
      [externalOrderId]
    )[0];
    if (!row) throw new Error('الطلب الخارجي غير موجود.');
    if (row.linkedOrderId) throw new Error('هذا الطلب الخارجي مرتبط بطلب داخلي بالفعل.');
    if (row.status === 'CANCELLED' || row.status === 'REJECTED') {
      throw new Error('لا يمكن تحويل طلب خارجي ملغي أو مرفوض.');
    }
    if (!row.branchId) throw new Error('الطلب الخارجي غير مرتبط بفرع.');
    this.branchAccess.requireBranchAccess(row.branchId, actor);

    let payload: unknown = null;
    try { payload = row.itemsJson ? JSON.parse(row.itemsJson) : null; }
    catch { throw new Error('أصناف الطلب الخارجي غير صالحة (JSON).'); }
    const rawItems: any[] = Array.isArray(payload)
      ? payload as any[]
      : Array.isArray((payload as any)?.items) ? (payload as any).items : [];
    if (!rawItems.length) {
      throw new Error('لا توجد أصناف في الطلب الخارجي — أضف الأصناف (itemsJson) أولاً.');
    }

    const items: RestaurantOrderItemInput[] = rawItems.map((raw, index) => {
      const quantity = Number(raw?.quantity ?? raw?.qty ?? 1);
      if (!Number.isFinite(quantity) || quantity <= 0) {
        throw new Error(`كمية غير صالحة في الصنف رقم ${index + 1}.`);
      }
      let productId: string | undefined = raw?.productId ?? raw?.product_id ?? undefined;
      let menuItemId: string | undefined = raw?.menuItemId ?? raw?.menu_item_id ?? undefined;
      if (menuItemId && !productId) {
        productId = this.db.query<{ productId: string }>(
          `SELECT product_id AS productId FROM restaurant_menu_items
           WHERE id = ? AND branch_id = ?`, [menuItemId, row.branchId]
        )[0]?.productId;
      }
      if (!productId && typeof raw?.name === 'string' && raw.name.trim()) {
        const name = raw.name.trim();
        // Explicit platform→internal mapping wins over fuzzy name matching.
        const mappedItemId = new RestaurantDeliveryService()
          .resolveExternalMenuItem(row.platform, name, row.branchId ?? undefined);
        if (mappedItemId) {
          menuItemId = mappedItemId;
          productId = this.db.query<{ productId: string }>(
            `SELECT product_id AS productId FROM restaurant_menu_items WHERE id = ?`,
            [mappedItemId]
          )[0]?.productId;
        }
        if (!productId) {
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
      }
      if (!productId) {
        throw new Error(`تعذر مطابقة الصنف «${raw?.name ?? index + 1}» بمنتجات الفرع — أضف productId.`);
      }
      const unitPrice = Number(raw?.unitPrice ?? raw?.price);
      return {
        productId,
        menuItemId,
        quantity,
        unitPrice: Number.isFinite(unitPrice) && unitPrice >= 0 ? unitPrice : undefined,
        notes: typeof raw?.notes === 'string' ? raw.notes : undefined,
      };
    });

    const customerId = input.customerId ?? 'cust_cash';
    if (!this.db.query<{ id: string }>(`SELECT id FROM customers WHERE id = ? AND is_active = 1`, [customerId])[0]) {
      throw new Error('عميل الفاتورة غير موجود أو غير نشط.');
    }
    const warehouseId = input.warehouseId ?? this.db.query<{ id: string }>(
      `SELECT id FROM warehouses WHERE branch_id = ? ORDER BY id LIMIT 1`, [row.branchId]
    )[0]?.id;
    if (!warehouseId) throw new Error('لا يوجد مستودع متاح في فرع الطلب الخارجي.');

    const order = this.createOrder({
      serviceMode: 'DELIVERY',
      channel: 'EXTERNAL',
      customerId,
      warehouseId,
      guestName: row.customerName ?? undefined,
      guestPhone: row.phone ?? undefined,
      deliveryAddress: row.address ?? undefined,
      deliveryPhone: row.phone ?? undefined,
      deliveryFeeMinor: input.deliveryFeeMinor,
      notes: input.notes?.trim() || `طلب ${row.platform} — ${row.externalRef}`,
      items,
    });

    const deliveryService = new RestaurantDeliveryService();
    deliveryService.ensureDeliveryOrder(order.id);
    this.db.run(
      `UPDATE restaurant_external_delivery_orders
       SET status = 'ACCEPTED', restaurant_order_id = ?, accepted_at = COALESCE(accepted_at, CURRENT_TIMESTAMP),
           updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [order.id, externalOrderId]
    );
    try {
       deliveryService.queueExternalStatusUpdate(externalOrderId, 'ACCEPTED');
    } catch { /* outbound status push is retried from the sync log */ }
    this.audit(actor.id, actor.fullName, 'تحويل طلب توصيل خارجي إلى طلب مطعم', order.id, {
      platform: row.platform, externalRef: row.externalRef, externalOrderId,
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
    const built = items.map((item) => this.buildOrderItem(item, order.branchId, actor));
    const now = new Date().toISOString();
    this.db.executeTransaction((db) => {
      for (const item of built) {
        const itemId = `roi_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
        db.run(
          `INSERT INTO restaurant_order_items
            (id, order_id, product_id, menu_item_id, quantity, unit_price_minor, discount_minor, notes, seat_no, station_id, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [itemId, orderId, item.productId, item.menuItemId, item.quantity, item.unitPriceMinor,
            item.discountMinor, item.notes, item.seatNo, item.stationId, now, now]
        );
        for (const mod of item.modifiers) {
          db.run(
            `INSERT INTO restaurant_order_item_modifiers (id, order_item_id, modifier_id, name, price_minor)
             VALUES (?, ?, ?, ?, ?)`,
            [`rom_${uuidv4().replace(/-/g, '').slice(0, 12)}`, itemId, mod.modifierId, mod.name, mod.priceMinor]
          );
        }
      }
      db.run(`UPDATE restaurant_orders SET updated_at = ? WHERE id = ?`, [now, orderId]);
      this.auditIn(db, actor.id, actor.fullName, 'إضافة أصناف لطلب مطعم', orderId, { count: built.length });
    });
    return this.getOrder(orderId)!;
  }

  public updateItemQuantity(itemId: string, quantity: number): RestaurantOrder {
    const actor = this.requirePermission('restaurant.orders.update');
    const item = this.getItemForUpdate(itemId, actor);
    if (!Number.isFinite(quantity) || quantity <= 0) throw new Error('الكمية غير صالحة.');
    this.db.run(
      `UPDATE restaurant_order_items SET quantity = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [quantity, itemId]
    );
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
    this.db.run(`DELETE FROM restaurant_order_items WHERE id = ?`, [itemId]);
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
    this.requirePermission('restaurant.orders.update');
    const orderId = this.db.query<{ orderId: string }>(
      `SELECT order_id AS orderId FROM restaurant_order_items WHERE id = ?`, [itemId]
    )[0]?.orderId;
    if (!orderId) throw new Error('صنف الطلب غير موجود.');
    return this.db.executeTransaction(() => {
      this.addItemsToOrder(orderId, input);
      this.removeOrderItem(itemId);
      return this.getOrder(orderId)!;
    });
  }

  /** Edit unit price, line discount, notes or seat of an order line from the POS. */
  public updateOrderItem(
    itemId: string,
    patch: { unitPrice?: number; discount?: number; notes?: string; seatNo?: number | null }
  ): RestaurantOrder {
    const actor = this.requirePermission('restaurant.orders.update');
    const item = this.getItemForUpdate(itemId, actor);
    const row = this.db.query<{
      quantity: number; unitPriceMinor: number; discountMinor: number;
      modifierTotalMinor: number; kitchenStatus: RestaurantKitchenStatus;
    }>(
      `SELECT i.quantity, i.unit_price_minor AS unitPriceMinor, i.discount_minor AS discountMinor,
              i.kitchen_status AS kitchenStatus,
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
      sets.push('unit_price_minor = ?');
      params.push(minor(price));
    }
    if (patch.discount !== undefined) {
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
    sets.push('updated_at = CURRENT_TIMESTAMP');
    params.push(itemId);
    this.db.run(`UPDATE restaurant_order_items SET ${sets.join(', ')} WHERE id = ?`, params);
    this.audit(actor.id, actor.fullName, 'تعديل صنف طلب مطعم', itemId, {
      orderId: item.orderId, patch: { unitPrice: patch.unitPrice, discount: patch.discount, notes: patch.notes, seatNo: patch.seatNo },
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
    });
    return this.getOrder(orderId)!;
  }

  /** Update order-level fields: notes, guest count, service mode, delivery details. */
  public updateOrderDetails(
    orderId: string,
    patch: {
      notes?: string; guestCount?: number; serviceMode?: RestaurantServiceMode;
      deliveryZone?: string; deliveryAddress?: string; deliveryPhone?: string;
      deliveryFee?: number; guestName?: string; guestPhone?: string;
      deliveryLat?: number | null; deliveryLng?: number | null;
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
      if (!['DINE_IN', 'TAKEAWAY', 'DELIVERY', 'COUNTER'].includes(patch.serviceMode)) {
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
    let approvalId = input.approvalId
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

  public updateKitchenStatus(itemId: string, nextStatus: RestaurantKitchenStatus): RestaurantOrder {
    const actor = this.requirePermission('restaurant.kitchen.manage');
    PermissionService.require(actor, 'restaurant.view');
    const item = this.getItemForUpdate(itemId, actor);
    if (!KITCHEN_TRANSITIONS[item.kitchenStatus]?.includes(nextStatus)) {
      throw new Error(`لا يمكن نقل الصنف من حالة ${item.kitchenStatus} إلى ${nextStatus}.`);
    }
    if (nextStatus === 'PREPARING') this.startRecipeProduction(item, actor);
    if (nextStatus === 'READY' && item.productionOrderId) this.completeRecipeProduction(item.productionOrderId);
    this.db.executeTransaction((db) => {
      db.run(
        `UPDATE restaurant_order_items SET kitchen_status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
        [nextStatus, itemId]
      );
      this.recordKitchenTransition(db, item, item.kitchenStatus, nextStatus, actor.id);
    });
    this.audit(actor.id, actor.fullName, 'تحديث حالة صنف مطعم', itemId, { from: item.kitchenStatus, to: nextStatus });
    return this.getOrder(item.orderId)!;
  }

  public voidOrderItem(itemId: string, reason?: string): RestaurantOrder {
    const actor = this.requirePermission('restaurant.kitchen.manage');
    const item = this.getItemForUpdate(itemId, actor);
    if (item.kitchenStatus === 'SERVED' || item.kitchenStatus === 'VOID') {
      throw new Error('لا يمكن إلغاء صنف مُسلَّم أو ملغى بالفعل.');
    }
    this.db.executeTransaction((db) => {
      db.run(
        `UPDATE restaurant_order_items SET kitchen_status = 'VOID', notes = COALESCE(notes || ' | ', '') || ?,
           updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
        [reason ? `ملغى: ${reason}` : 'ملغى', itemId]
      );
      this.recordKitchenTransition(db, item, item.kitchenStatus, 'VOID', actor.id, reason ?? null);
    });
    this.audit(actor.id, actor.fullName, 'إلغاء صنف طلب مطعم', itemId, { from: item.kitchenStatus, reason: reason ?? null });
    return this.getOrder(item.orderId)!;
  }

  private getItemForUpdate(itemId: string, actor: ReturnType<typeof AuthService.requireAuth>) {
    const scope = this.branchAccess.sqlScope('o.branch_id', undefined, actor);
    const item = this.db.query<RestaurantOrderItem & { orderStatus: string; warehouseId: string; branchId: string; productType: string; baseUnit: string }>(
      `SELECT i.id, i.order_id AS orderId, i.product_id AS productId,
              p.name AS productName, p.base_unit AS baseUnit, p.product_type AS productType,
              i.quantity, i.unit_price_minor AS unitPriceMinor, i.notes,
              i.station_id AS stationId, st.name AS stationName,
              i.kitchen_status AS kitchenStatus, i.production_order_id AS productionOrderId,
              i.billed_invoice_id AS billedInvoiceId,
              o.status AS orderStatus, o.warehouse_id AS warehouseId, o.branch_id AS branchId,
              p.base_unit AS baseUnit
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

  private startRecipeProduction(
    item: RestaurantOrderItem & { warehouseId: string; branchId: string; productType: string; baseUnit: string },
    _actor: ReturnType<typeof AuthService.requireAuth>
  ): void {
    const bom = this.db.query<{ id: string }>(
      `SELECT id FROM bills_of_materials
       WHERE product_id = ? AND status = 'ACTIVE'
       ORDER BY created_at DESC LIMIT 1`,
      [item.productId]
    )[0];
    if (!bom) return;
    if (isServiceProduct({ productType: item.productType, baseUnit: item.baseUnit } as any)) {
      throw new Error('أصناف الوصفات يجب أن تتبع مخزون المنتجات، ولا يمكن تصنيع صنف خدمة.');
    }
    ModuleRegistryService.assertModuleEnabled('manufacturing');
    let productionOrderId = item.productionOrderId;
    if (!productionOrderId) {
      const production = this.manufacturing.createProductionOrder({
        productId: item.productId,
        bomId: bom.id,
        quantity: item.quantity,
        warehouseId: item.warehouseId,
        branchId: item.branchId,
      });
      productionOrderId = production.id;
      this.db.run(
        `UPDATE restaurant_order_items SET production_order_id = ?, updated_at = CURRENT_TIMESTAMP
         WHERE id = ? AND production_order_id IS NULL`,
        [productionOrderId, item.id]
      );
      const linked = this.db.query<{ productionOrderId: string }>(
        `SELECT production_order_id AS productionOrderId FROM restaurant_order_items WHERE id = ?`,
        [item.id]
      )[0]?.productionOrderId;
      if (linked !== productionOrderId) {
        this.manufacturing.cancelOrder(productionOrderId);
        productionOrderId = linked;
      }
    }
    if (!productionOrderId) throw new Error('تعذر ربط أمر التحضير بتذكرة المطبخ.');
    let production = this.manufacturing.getProductionOrder(productionOrderId);
    if (production.status === 'PLANNED') production = this.manufacturing.releaseOrder(productionOrderId);
    if (production.status === 'RELEASED') this.manufacturing.startOrder(productionOrderId);
  }

  private completeRecipeProduction(productionOrderId: string): ProductionOrder {
    ModuleRegistryService.assertModuleEnabled('manufacturing');
    const production = this.manufacturing.getProductionOrder(productionOrderId);
    if (production.status === 'COMPLETED') return production;
    if (production.status !== 'IN_PROGRESS') throw new Error('أمر تحضير الوصفة ليس قيد التنفيذ.');
    return this.manufacturing.completeOrder(productionOrderId);
  }

  // ── Billing ─────────────────────────────────────────────────────────────

  public billOrder(
    orderId: string,
    paymentType: PaymentType = 'CASH',
    options: {
      discountMinor?: number; serviceChargeMinor?: number; taxPercentage?: number; couponCode?: string;
      /** Cashier shift to book the invoice against; defaults to the current user's open shift. */
      shiftId?: string;
      /** Tip in major units (requires the tips setting). Booked with the service charge as an extra fee. */
      tipAmount?: number;
      /** Split tender breakdown. CREDIT legs are not tender — they become the invoice balance. */
      payments?: { method: PaymentType; amount: number; reference?: string; bankAccountId?: string }[];
      /** Bill only these order-item ids (split billing); billed items leave the order. */
      itemIds?: string[];
      /** Redeem loyalty points as a discount on this bill. */
      loyaltyRedemption?: { points: number; discountAmount?: number };
      /** Approval id for a manual discount above the configured threshold. */
      approvalId?: string;
    } = {},
  ): SalesInvoice {
    const actor = this.requirePermission('sales.create');
    PermissionService.require(actor, 'restaurant.invoices.create');
    PermissionService.require(actor, 'restaurant.orders.update');
    PermissionService.require(actor, 'sales.view');
    if (!['CASH', 'CARD', 'BANK_TRANSFER', 'CHEQUE', 'WALLET', 'ONLINE', 'MIXED', 'CREDIT'].includes(paymentType)) {
      throw new Error('وسيلة التحصيل غير صالحة.');
    }
    const order = this.getOrder(orderId);
    if (!order) throw new Error('طلب المطعم غير موجود.');
    if (order.status === 'CANCELLED') throw new Error('لا يمكن فوترة طلب ملغى.');

    const existing = this.db.query<{ id: string }>(
      `SELECT id FROM restaurant_orders WHERE id = ? AND invoice_id IS NOT NULL`, [orderId]
    )[0];
    if (existing && !options.itemIds?.length) {
      const inv = this.db.query<{ invoiceId: string }>(
        `SELECT invoice_id AS invoiceId FROM restaurant_orders WHERE id = ?`, [orderId]
      )[0];
      return this.sales.getInvoiceById(inv.invoiceId)!;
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
    const discountApprovalId = manualDiscount > 0
      ? this.resolveOperationApproval({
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
      const validated = this.engagement.validateCoupon(couponCode, itemsTotal, order.branchId, {
        channel: order.channel === 'EXTERNAL' ? 'DELIVERY' : order.channel,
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
      const redeemedValue = this.engagement.redeemPointsForOrder(
        order.customerId, Math.floor(loyaltyRedemption.points), orderId, redeemValue,
      );
      loyaltyDiscountMinor = Math.round(redeemedValue * 100);
    }
    const discountMinor = Math.min(
      Math.round(itemsTotal * 100),
      manualDiscountMinor + couponDiscountMinor + loyaltyDiscountMinor,
    );
    const discount = major(discountMinor);
    const serviceCharge = major(serviceChargeMinor);
    const taxPercentage = options.taxPercentage ?? SettingsService.getSettings().defaultTaxPercentage;
    const tax = round2(Math.max(0, itemsTotal - discount) * taxPercentage / 100);
    // Delivery fee belongs to the whole order — charge it only on a full bill.
    const deliveryFee = isFullBill ? order.deliveryFee : 0;
    const policy = restaurantSettingsService.getOperationalSettings();
    const requestedTip = Number(options.tipAmount ?? 0);
    if (!Number.isFinite(requestedTip) || requestedTip < 0) throw new Error('قيمة الإكرامية غير صالحة.');
    if (requestedTip > 0 && !policy.tipsEnabled) throw new Error('الإكرامية غير مفعّلة في إعدادات المطعم.');
    const tip = round2(requestedTip);
    const beforeRounding = round2(itemsTotal - discount + serviceCharge + tax + deliveryFee + tip);
    // Rounding is upward only (booked as an extra fee, which must be non-negative).
    const rounding = roundingAdjustment(beforeRounding, policy.roundingMode);
    const total = round2(beforeRounding + rounding);
    if (total < 0) throw new Error('إجمالي الفاتورة لا يمكن أن يكون سالباً.');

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

    let invoice: SalesInvoice;
    try {
      invoice = this.sales.createSale({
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
        taxAmount: tax,
        taxPercentage,
        shippingCost: deliveryFee,
        extraFees: round2(serviceCharge + tip + rounding),
        paidAmount,
        paymentType: invoicePaymentType,
        payments: paymentsDto,
        notes: `طلب مطعم ${order.orderNumber}${order.tableNumber ? ` — طاولة ${order.tableNumber}` : ''}${tip > 0 ? ` — إكرامية ${tip}` : ''}${rounding > 0 ? ` — تقريب ${rounding}` : ''}`,
        performedBy: actor.id,
      });
    } catch (error) {
      const committed = this.db.query<{ invoiceId: string }>(
        `SELECT invoice_id AS invoiceId FROM restaurant_orders WHERE id = ? AND invoice_id IS NOT NULL`,
        [orderId]
      )[0];
      if (!committed) throw error;
      return this.sales.getInvoiceById(committed.invoiceId)!;
    }

    const invoiceTaxMinor = minor(invoice.taxAmount);
    this.db.executeTransaction((db) => {
      if (isFullBill) {
        db.run(
          `UPDATE restaurant_orders SET status = 'BILLED', invoice_id = ?,
             discount_minor = ?, service_charge_minor = ?, tax_minor = ?,
             coupon_code = ?, updated_at = CURRENT_TIMESTAMP
           WHERE id = ?`,
          [invoice.id, discountMinor, serviceChargeMinor, invoiceTaxMinor,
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
          [invoice.id, item.id]
        );
      }
      db.run(
        `UPDATE sales_invoices SET restaurant_order_id = ? WHERE id = ?`,
        [orderId, invoice.id]
      );
      if (discountApprovalId) {
        new OperationApprovalGate(db).consume(discountApprovalId, 'RESTAURANT_INVOICE', invoice.id, db);
      }
      this.auditIn(db, actor.id, actor.fullName, 'تحصيل طلب مطعم', orderId, {
        orderNumber: order.orderNumber, invoiceNumber: invoice.invoiceNumber, total,
        partial: !isFullBill, itemCount: billableItems.length,
        discountMinor, couponCode: couponCode || null, couponDiscountMinor, loyaltyDiscountMinor,
        discountApprovalId: discountApprovalId ?? null,
      });
    });
    // The coupon is consumed once the bill is committed; a redemption failure must
    // never surface as a failed payment after the invoice was already issued.
    if (couponId) {
      try {
        this.engagement.redeemCoupon(couponId, orderId, couponDiscountMinor, {
          customerId: order.customerId,
          channel: order.channel,
        });
      } catch (error) {
        console.error(`Failed to redeem restaurant coupon ${couponId} after billing order ${orderId}`, error);
      }
    }
    // Deduct recipe ingredients (opt-in per recipe). Never blocks or undoes a paid bill: failures are stored for retry.
    const consumption = this.recipes.consumeForBilledItems({
      orderId, orderNumber: order.orderNumber, invoiceId: invoice.id, warehouseId: order.warehouseId,
      items: billableItems.map((i) => ({
        id: i.id, menuItemId: i.menuItemId, productId: i.productId, quantity: i.quantity,
        modifierNames: i.modifiers.map((m) => m.name),
        modifierIds: i.modifiers.flatMap((m) => m.modifierId ? [m.modifierId] : []),
      })),
    });
    if (consumption.failed > 0) {
      this.audit(actor.id, actor.fullName, 'تعذر خصم مكونات الوصفات عند الفوترة', orderId, {
        orderNumber: order.orderNumber, failedLines: consumption.failed, error: consumption.error ?? null,
      });
    }
    if (isFullBill) this.awardLoyaltyPoints(order.customerId, orderId, total);
    return invoice;
  }

  /**
   * Best-effort loyalty earning after a full bill. Only customers already enrolled
   * in the loyalty programme earn automatically (avoids pooling points on a generic
   * walk-in customer); a failure here must never fail the bill itself.
   */
  private awardLoyaltyPoints(customerId: string, orderId: string, total: number): void {
    try {
      const enrolled = this.db.query<{ id: string }>(
        `SELECT id FROM restaurant_loyalty_accounts WHERE customer_id = ?`, [customerId]
      )[0];
      if (!enrolled) return;
      const already = this.db.query<{ id: string }>(
        `SELECT id FROM restaurant_loyalty_transactions WHERE order_id = ? AND type = 'EARN' LIMIT 1`, [orderId]
      )[0];
      if (already) return;
      const { loyaltyPointsPerCurrency } = restaurantSettingsService.getPolicySettings();
      new RestaurantEngagementService().earnForOrder(customerId, orderId, total, loyaltyPointsPerCurrency);
    } catch {
      /* loyalty is optional — never block billing */
    }
  }

  // ── Reservations ────────────────────────────────────────────────────────

  public getReservations(date?: string): RestaurantReservation[] {
    const actor = this.requirePermission('restaurant.view');
    const scope = this.branchAccess.sqlScope('r.branch_id', undefined, actor);
    const clauses = [scope.clause];
    const params: unknown[] = [...scope.params];
    if (date) {
      clauses.push('r.reservation_date = ?');
      params.push(date);
    }
    return this.db.query<any>(
      `SELECT r.id, r.branch_id AS branchId, r.customer_name AS customerName, r.phone,
              r.guests_count AS guestsCount, r.reservation_date AS reservationDate,
              r.reservation_time AS reservationTime, r.table_id AS tableId,
              t.table_number AS tableNumber, r.status, r.occasion,
              r.deposit_minor AS depositMinor, r.notes, r.created_at AS createdAt
       FROM restaurant_reservations r
       LEFT JOIN restaurant_tables t ON t.id = r.table_id
       WHERE ${clauses.join(' AND ')}
       ORDER BY r.reservation_date, r.reservation_time, r.created_at`,
      params
    ).map((row: any) => ({
      ...row,
      depositMinor: row.depositMinor,
    }));
  }

  public saveReservation(input: {
    id?: string; customerName: string; phone?: string; guestsCount?: number;
    reservationDate: string; reservationTime?: string; tableId?: string | null;
    status?: RestaurantReservationStatus; occasion?: string; depositMinor?: number; notes?: string;
  }): RestaurantReservation {
    const actor = this.requirePermission('restaurant.reservations.manage');
    const name = input.customerName.trim();
    if (!name) throw new Error('اسم الضيف مطلوب.');
    if (!input.reservationDate) throw new Error('تاريخ الحجز مطلوب.');
    const branchId = this.branchAccess.getDefaultAccessibleBranchId(actor);
    const now = new Date().toISOString();
    let resultId = input.id;
    if (input.id) {
      const existing = this.db.query<{ id: string; branchId: string }>(
        `SELECT id, branch_id AS branchId FROM restaurant_reservations WHERE id = ?`, [input.id]
      )[0];
      if (!existing) throw new Error('الحجز غير موجود.');
      this.branchAccess.requireBranchAccess(existing.branchId, actor);
      this.db.run(
        `UPDATE restaurant_reservations SET customer_name = ?, phone = ?, guests_count = ?,
           reservation_date = ?, reservation_time = ?, table_id = ?, status = ?, occasion = ?,
           deposit_minor = ?, notes = ?, updated_at = ? WHERE id = ?`,
        [name, input.phone?.trim() || null, input.guestsCount ?? 2, input.reservationDate,
          input.reservationTime || null, input.tableId || null, input.status ?? 'PENDING',
          input.occasion?.trim() || null, input.depositMinor ?? 0, input.notes?.trim() || null,
          now, input.id]
      );
    } else {
      const id = `rr_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
      this.db.run(
        `INSERT INTO restaurant_reservations
          (id, branch_id, customer_name, phone, guests_count, reservation_date, reservation_time,
           table_id, status, occasion, deposit_minor, notes, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, branchId, name, input.phone?.trim() || null, input.guestsCount ?? 2,
          input.reservationDate, input.reservationTime || null, input.tableId || null,
          input.status ?? 'PENDING', input.occasion?.trim() || null, input.depositMinor ?? 0,
          input.notes?.trim() || null, actor.id]
      );
      this.audit(actor.id, actor.fullName, 'إضافة حجز مطعم', id, { customerName: name });
      resultId = id;
    }
    return this.getReservations().find((r) => r.id === resultId)!;
  }

  public updateReservationStatus(id: string, status: RestaurantReservationStatus): void {
    const actor = this.requirePermission('restaurant.reservations.manage');
    const row = this.db.query<{ id: string; branchId: string }>(
      `SELECT id, branch_id AS branchId FROM restaurant_reservations WHERE id = ?`, [id]
    )[0];
    if (!row) throw new Error('الحجز غير موجود.');
    this.branchAccess.requireBranchAccess(row.branchId, actor);
    this.db.run(
      `UPDATE restaurant_reservations SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [status, id]
    );
  }

  // ── Waitlist ────────────────────────────────────────────────────────────

  public getWaitlist(): RestaurantWaitlistEntry[] {
    const actor = this.requirePermission('restaurant.view');
    const scope = this.branchAccess.sqlScope('w.branch_id', undefined, actor);
    return this.db.query<RestaurantWaitlistEntry>(
      `SELECT w.id, w.branch_id AS branchId, w.customer_name AS customerName, w.phone,
              w.guests_count AS guestsCount, w.notes, w.status, w.created_at AS createdAt
       FROM restaurant_waitlist w
       WHERE ${scope.clause} AND w.status IN ('WAITING','NOTIFIED')
       ORDER BY w.created_at`,
      scope.params
    );
  }

  public addToWaitlist(input: { customerName: string; phone?: string; guestsCount?: number; notes?: string }): RestaurantWaitlistEntry {
    const actor = this.requirePermission('restaurant.reservations.manage');
    const name = input.customerName.trim();
    if (!name) throw new Error('اسم الضيف مطلوب.');
    const branchId = this.branchAccess.getDefaultAccessibleBranchId(actor);
    const id = `rw_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    this.db.run(
      `INSERT INTO restaurant_waitlist (id, branch_id, customer_name, phone, guests_count, notes)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [id, branchId, name, input.phone?.trim() || null, input.guestsCount ?? 2, input.notes?.trim() || null]
    );
    return this.getWaitlist().find((w) => w.id === id)!;
  }

  public updateWaitlistStatus(id: string, status: RestaurantWaitlistStatus): void {
    const actor = this.requirePermission('restaurant.reservations.manage');
    const row = this.db.query<{ id: string; branchId: string }>(
      `SELECT id, branch_id AS branchId FROM restaurant_waitlist WHERE id = ?`, [id]
    )[0];
    if (!row) throw new Error('الانتظار غير موجود.');
    this.branchAccess.requireBranchAccess(row.branchId, actor);
    this.db.run(
      `UPDATE restaurant_waitlist SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [status, id]
    );
  }

  // ── Dashboard KPIs ──────────────────────────────────────────────────────

  public getDashboardKpis(): RestaurantDashboardKpis {
    const actor = this.requirePermission('restaurant.view');
    const scope = this.branchAccess.sqlScope('o.branch_id', undefined, actor);
    const today = new Date().toISOString().slice(0, 10);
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
    this.db.run(
      `UPDATE restaurant_order_items SET order_id = ?, updated_at = CURRENT_TIMESTAMP
       WHERE order_id = ? AND billed_invoice_id IS NULL`,
      [targetId, sourceId]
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
