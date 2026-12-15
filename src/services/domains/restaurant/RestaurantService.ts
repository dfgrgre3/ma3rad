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
import { RestaurantGiftCardService, GIFT_CARD_REFERENCE_PREFIX, type IssueGiftCardInput, type GiftCardStatus } from './RestaurantGiftCardService';
import { RestaurantWaiterPayService, type TipsDistributionInput } from './RestaurantWaiterPayService';
import { RestaurantWasteService } from './RestaurantWasteService';
import { computeTax } from './restaurantTax';
import { roundingAdjustment } from './billAdjustments';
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
import { major, minor } from './restaurantMoney';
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

export class RestaurantService {
  private db = DatabaseManager.getInstance();
  private branchAccess = new BranchAccessService();
  private manufacturing = new ManufacturingService();
  private sales = new SalesService();
  private recipes = new RestaurantRecipeService();
  private engagement = new RestaurantEngagementService();
  private waiterPay = new RestaurantWaiterPayService();
  private giftCards = new RestaurantGiftCardService();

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
              t.cleaning_started_at AS cleaningStartedAt, t.cleaning_assignee AS cleaningAssignee,
              t.cleaning_finished_at AS cleaningFinishedAt, t.assistance_requested_at AS assistanceRequestedAt,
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
      cleaningStartedAt: row.cleaningStartedAt ?? null,
      cleaningAssignee: row.cleaningAssignee ?? null,
      cleaningFinishedAt: row.cleaningFinishedAt ?? null,
      assistanceRequestedAt: row.assistanceRequestedAt ?? null,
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
    if (!Number.isInteger(capacity) || capacity < 1 || capacity > 100) throw new Error('سعة الطاولة غير صالحة.');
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
      // Identity guard: table numbers stay unique per branch also after edits.
      const clash = this.db.query<{ id: string }>(
        `SELECT id FROM restaurant_tables WHERE branch_id = ? AND table_number = ? AND id != ?`,
        [branchId, input.tableNumber, input.id],
      )[0];
      if (clash) throw new Error('رقم الطاولة مستخدم بالفعل في هذا الفرع.');
      if (input.isActive === false) {
        const open = this.db.query<{ id: string }>(
          `SELECT id FROM restaurant_orders WHERE table_id = ? AND status = 'OPEN' LIMIT 1`, [input.id],
        )[0];
        if (open) throw new Error('لا يمكن إيقاف طاولة عليها طلب مفتوح.');
      }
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

  /** Tax breakdown stored with a restaurant invoice (VAT first, then extra taxes in rule order). */
  public getInvoiceTaxLines(invoiceId: string): Array<{ id: string; name: string; pct: number; base: number; amount: number }> {
    this.requirePermission('restaurant.view');
    return this.db.query<any>(
      `SELECT tax_code AS id, name, pct, base_minor AS baseMinor, amount_minor AS amountMinor
       FROM restaurant_invoice_taxes WHERE invoice_id = ? ORDER BY sort_order`, [invoiceId]
    ).map((r: any) => ({ id: r.id, name: r.name, pct: r.pct, base: major(r.baseMinor), amount: major(r.amountMinor) }));
  }

  public setTableCleaning(tableId: string, needsCleaning: boolean): void {
    const actor = this.requirePermission('restaurant.orders.update');
    const table = this.db.query<{ id: string; branchId: string }>(
      `SELECT id, branch_id AS branchId FROM restaurant_tables WHERE id = ?`, [tableId]
    )[0];
    if (!table) throw new Error('الطاولة غير موجودة.');
    this.branchAccess.requireBranchAccess(table.branchId, actor);
    if (needsCleaning) {
      // A new cleaning cycle: waiting state, no assignee/start/finish yet.
      this.db.run(
        `UPDATE restaurant_tables SET needs_cleaning = 1, cleaning_started_at = NULL, cleaning_assignee = NULL,
           cleaning_finished_at = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
        [tableId]
      );
    } else {
      // Finished: stamp the finish time and clear the in-progress start (the
      // board derives WAITING_CLEANING vs CLEANING from cleaning_started_at).
      this.db.run(
        `UPDATE restaurant_tables SET needs_cleaning = 0, cleaning_started_at = NULL, cleaning_finished_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
        [tableId]
      );
    }
  }

  /** Cleaner started working on the table: «بانتظار التنظيف» → «جارٍ التنظيف», with the responsible person. */
  public startTableCleaning(tableId: string, assigneeName?: string): void {
    const actor = this.requirePermission('restaurant.orders.update');
    const table = this.db.query<{ id: string; branchId: string; tableNumber: number }>(
      `SELECT id, branch_id AS branchId, table_number AS tableNumber FROM restaurant_tables WHERE id = ?`, [tableId]
    )[0];
    if (!table) throw new Error('الطاولة غير موجودة.');
    this.branchAccess.requireBranchAccess(table.branchId, actor);
    const assignee = assigneeName?.trim() || actor.fullName;
    this.db.run(
      `UPDATE restaurant_tables SET needs_cleaning = 1, cleaning_started_at = CURRENT_TIMESTAMP, cleaning_assignee = ?,
         cleaning_finished_at = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [assignee, tableId]
    );
    this.audit(actor.id, actor.fullName, 'بدء تنظيف طاولة مطعم', tableId, { tableNumber: table.tableNumber, assignee });
  }

  /** Cleaning finished: table becomes available and the finish time/duration are recorded. */
  public finishTableCleaning(tableId: string): void {
    const actor = this.requirePermission('restaurant.orders.update');
    const table = this.db.query<{ id: string; branchId: string; tableNumber: number; assignee: string | null; startedAt: string | null }>(
      `SELECT id, branch_id AS branchId, table_number AS tableNumber, cleaning_assignee AS assignee, cleaning_started_at AS startedAt FROM restaurant_tables WHERE id = ?`, [tableId]
    )[0];
    if (!table) throw new Error('الطاولة غير موجودة.');
    this.branchAccess.requireBranchAccess(table.branchId, actor);
    this.db.run(
      `UPDATE restaurant_tables SET needs_cleaning = 0, cleaning_started_at = NULL, cleaning_finished_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [tableId]
    );
    this.audit(actor.id, actor.fullName, 'إنهاء تنظيف طاولة مطعم', tableId, {
      tableNumber: table.tableNumber, assignee: table.assignee, startedAt: table.startedAt,
    });
  }

  /** Waiter raised a help call from this table (shown on the floor until cleared). */
  public requestTableAssistance(tableId: string): void {
    const actor = this.requirePermission('restaurant.orders.update');
    const table = this.db.query<{ id: string; branchId: string; tableNumber: number }>(
      `SELECT id, branch_id AS branchId, table_number AS tableNumber FROM restaurant_tables WHERE id = ?`, [tableId]
    )[0];
    if (!table) throw new Error('الطاولة غير موجودة.');
    this.branchAccess.requireBranchAccess(table.branchId, actor);
    this.db.run(
      `UPDATE restaurant_tables SET assistance_requested_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [tableId]
    );
    this.audit(actor.id, actor.fullName, 'طلب مساعدة من طاولة مطعم', tableId, { tableNumber: table.tableNumber });
  }

  /** Help call acknowledged/cleared. */
  public clearTableAssistance(tableId: string): void {
    const actor = this.requirePermission('restaurant.orders.update');
    const table = this.db.query<{ id: string; branchId: string; tableNumber: number }>(
      `SELECT id, branch_id AS branchId, table_number AS tableNumber FROM restaurant_tables WHERE id = ?`, [tableId]
    )[0];
    if (!table) throw new Error('الطاولة غير موجودة.');
    this.branchAccess.requireBranchAccess(table.branchId, actor);
    this.db.run(
      `UPDATE restaurant_tables SET assistance_requested_at = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [tableId]
    );
    this.audit(actor.id, actor.fullName, 'تأكيد طلب مساعدة طاولة مطعم', tableId, { tableNumber: table.tableNumber });
  }

  /** Live floor board for the POS: derived status, seated order and next reservation per table (inactive tables included). */
  public getTablesBoard(now: Date = new Date()): RestaurantTableBoardEntry[] {
    const tables = this.getTables();
    const pad = (n: number) => String(n).padStart(2, '0');
    const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    const nowMin = now.getHours() * 60 + now.getMinutes();
    const cleaning = new Map(this.db.query<{ id: string; at: string | null }>(
      `SELECT id, cleaning_started_at AS at FROM restaurant_tables`
    ).map(r => [r.id, r.at]));
    const orders = this.getOpenOrders().filter(o => o.tableId).map(o => {
      const live = o.items.filter(i => i.kitchenStatus !== 'VOID');
      return {
        id: o.id, orderNumber: o.orderNumber, tableId: o.tableId, seatedAt: o.createdAt,
        totalMinor: Math.round(live.reduce((sum, i) => sum + (Number(i.lineTotal) || 0), 0) * 100),
        waiterName: o.waiterName ?? null, itemsCount: live.length,
      };
    });
    const reservations = this.db.query<any>(
      `SELECT id, table_id AS tableId, customer_name AS customerName, guests_count AS guestsCount,
              reservation_time AS time, phone
       FROM restaurant_reservations
       WHERE reservation_date = ? AND table_id IS NOT NULL AND status IN ('PENDING','CONFIRMED')
       ORDER BY reservation_time`, [today]
    );
    const toMin = (t: string) => { const [h, m] = String(t).split(':'); return Number(h) * 60 + Number(m || 0); };
    return tables.map(t => {
      const order = orders.find((o: any) => o.tableId === t.id) ?? null;
      const res = reservations.find((r: any) => r.tableId === t.id && toMin(r.time) >= nowMin - 15 && toMin(r.time) <= nowMin + 90) ?? null;
      const startedAt = cleaning.get(t.id) ?? null;
      let status: RestaurantTableBoardStatus = 'AVAILABLE';
      if (!t.isActive) status = 'OUT_OF_SERVICE';
      else if (t.tableState !== 'NORMAL') status = 'BLOCKED';
      else if (t.occupied) status = 'OCCUPIED';
      else if (t.needsCleaning) status = startedAt ? 'CLEANING' : 'WAITING_CLEANING';
      else if (res) status = 'RESERVED';
      return {
        ...t,
        status,
        cleaningStartedAt: startedAt,
        order: order ? { id: order.id, orderNumber: order.orderNumber, totalMinor: Number(order.totalMinor) || 0, seatedAt: order.seatedAt, waiterName: order.waiterName ?? null, itemsCount: Number(order.itemsCount) || 0 } : null,
        nextReservation: res ? { id: res.id, customerName: res.customerName, guestsCount: res.guestsCount, time: res.time, phone: res.phone ?? null } : null,
      };
    });
  }

  /**
   * Today's floor timing for the floor map header: how long billed tables
   * stayed occupied (creation → billing, the table-turnaround time) and how
   * long guests waited for their first ready item (creation → first READY).
   */
  public getFloorTodayStats(date?: string): {
    completedToday: number;
    avgDwellMinutes: number | null;
    avgFirstReadyMinutes: number | null;
    ordersWithTiming: number;
  } {
    const actor = this.requirePermission('restaurant.view');
    const scope = this.branchAccess.sqlScope('o.branch_id', undefined, actor);
    const day = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null;
    const dayClause = day ? 'date(o.created_at) = date(?)' : "date(o.created_at) = date('now')";
    const dayParams = day ? [day] : [];
    const round1 = (v: number) => Math.round(v * 10) / 10;
    const dwell = this.db.query<any>(
      `SELECT COUNT(*) AS n, AVG((julianday(o.updated_at) - julianday(o.created_at)) * 1440) AS avgMin
       FROM restaurant_orders o
       WHERE o.status = 'BILLED' AND ${dayClause} AND ${scope.clause}
         AND o.updated_at >= o.created_at`,
      [...dayParams, ...scope.params],
    )[0] ?? {};
    const timing = this.db.query<any>(
      `SELECT AVG((julianday(t.readyAt) - julianday(t.createdAt)) * 1440) AS avgMin, COUNT(*) AS n
       FROM (
         SELECT o.id, o.created_at AS createdAt, MIN(e.changed_at) AS readyAt
         FROM restaurant_orders o
         JOIN restaurant_kitchen_events e ON e.order_id = o.id AND e.to_status = 'READY'
         WHERE o.status != 'CANCELLED' AND ${dayClause} AND ${scope.clause}
         GROUP BY o.id
       ) t WHERE t.readyAt >= t.createdAt`,
      [...dayParams, ...scope.params],
    )[0] ?? {};
    return {
      completedToday: dwell.n ?? 0,
      avgDwellMinutes: dwell.avgMin == null || !Number.isFinite(Number(dwell.avgMin)) ? null : round1(Number(dwell.avgMin)),
      avgFirstReadyMinutes: timing.avgMin == null || !Number.isFinite(Number(timing.avgMin)) ? null : round1(Number(timing.avgMin)),
      ordersWithTiming: timing.n ?? 0,
    };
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

  /** Revokes the table's QR token (printed codes stop working until a manager re-issues one). */
  public revokeTableQrToken(tableId: string): void {
    const actor = this.requirePermission('restaurant.manage');
    const table = this.db.query<{ id: string; branchId: string; tableNumber: number }>(
      `SELECT id, branch_id AS branchId, table_number AS tableNumber FROM restaurant_tables WHERE id = ?`, [tableId]
    )[0];
    if (!table) throw new Error('الطاولة غير موجودة.');
    this.branchAccess.requireBranchAccess(table.branchId, actor);
    this.db.run(
      `UPDATE restaurant_tables SET qr_token = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [tableId]
    );
    this.audit(actor.id, actor.fullName, 'إلغاء رمز QR للطاولة', tableId, { tableNumber: table.tableNumber });
  }

  /**
   * Occupancy history of one table: every order seated there with its dwell
   * time, plus summary counters (turnover, QR usage) used by the tables page.
   */
  public getTableHistory(tableId: string, limit = 50): RestaurantTableHistory {
    const actor = this.requirePermission('restaurant.view');
    const table = this.db.query<{ id: string; branchId: string }>(
      `SELECT id, branch_id AS branchId FROM restaurant_tables WHERE id = ?`, [tableId]
    )[0];
    if (!table) throw new Error('الطاولة غير موجودة.');
    this.branchAccess.requireBranchAccess(table.branchId, actor);
    const take = Math.min(200, Math.max(1, Math.floor(limit) || 50));
    const rows = this.db.query<any>(
      `SELECT o.id, o.order_number AS orderNumber, o.channel, o.status,
              o.created_at AS seatedAt, o.updated_at AS endedAt,
              o.guest_count AS guestCount, o.discount_minor AS discountMinor,
              u.full_name AS waiterName,
              COALESCE((SELECT SUM(si.total_amount - COALESCE(si.returned_amount, 0)) FROM sales_invoices si
                         WHERE si.restaurant_order_id = o.id AND si.invoice_status != 'VOID'), 0) AS billedMinor,
              COALESCE(SUM(i.quantity * i.unit_price_minor - COALESCE(i.discount_minor, 0)), 0) AS itemsMinor
       FROM restaurant_orders o
       LEFT JOIN users u ON u.id = o.waiter_id
       LEFT JOIN restaurant_order_items i ON i.order_id = o.id AND i.kitchen_status != 'VOID'
       WHERE o.table_id = ?
       GROUP BY o.id
       ORDER BY o.created_at DESC LIMIT ?`,
      [tableId, take],
    );
    const parseTs = (iso: string) => {
      const ts = Date.parse(iso.includes('T') ? iso : `${iso.replace(' ', 'T')}Z`);
      return Number.isFinite(ts) ? ts : NaN;
    };
    const now = Date.now();
    const orders: RestaurantTableHistoryEntry[] = rows.map((r: any) => {
      const seated = parseTs(r.seatedAt);
      const ended = r.status === 'OPEN' ? now : parseTs(r.endedAt);
      const totalMinor = Number(r.billedMinor) > 0 ? Number(r.billedMinor) : Number(r.itemsMinor) || 0;
      return {
        orderId: r.id, orderNumber: r.orderNumber, channel: r.channel ?? 'POS', status: r.status,
        seatedAt: r.seatedAt, endedAt: r.status === 'OPEN' ? new Date(now).toISOString() : r.endedAt,
        dwellMin: Number.isFinite(seated) && Number.isFinite(ended) ? Math.max(0, Math.round((ended - seated) / 60000)) : 0,
        total: round2(major(totalMinor)), guestCount: Number(r.guestCount) || 0, waiterName: r.waiterName ?? null,
      };
    });
    const billed = orders.filter((o) => o.status === 'BILLED');
    const qrOrders = orders.filter((o) => o.channel === 'QR' || o.channel === 'EXTERNAL');
    const todayStr = new Date().toISOString().slice(0, 10);
    return {
      summary: {
        totalOrders: orders.length,
        billedCount: billed.length,
        cancelledCount: orders.filter((o) => o.status === 'CANCELLED').length,
        qrOrders: qrOrders.length,
        lastQrOrderAt: qrOrders[0]?.seatedAt ?? null,
        avgDwellMin: billed.length ? Math.round((billed.reduce((s, o) => s + o.dwellMin, 0) / billed.length) * 10) / 10 : null,
        todayOrders: orders.filter((o) => String(o.seatedAt).slice(0, 10) === todayStr).length,
      },
      orders,
    };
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
              i.billed_invoice_id AS billedInvoiceId, i.priority AS priority, i.course AS course, i.group_label AS groupLabel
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
    const exclusionsByItem = new Map<string, RestaurantExclusion[]>();
    for (const ex of this.db.query<{ id: string; orderItemId: string; name: string; productId: string | null }>(
      `SELECT x.id, x.order_item_id AS orderItemId, x.name, x.product_id AS productId
       FROM restaurant_order_item_exclusions x JOIN restaurant_order_items i ON i.id = x.order_item_id
       WHERE i.order_id = ?`, [orderId]
    )) {
      const list = exclusionsByItem.get(ex.orderItemId) ?? [];
      list.push({ id: ex.id, name: ex.name, productId: ex.productId });
      exclusionsByItem.set(ex.orderItemId, list);
    }
    for (const mod of mods) {
      const list = modifiersByItem.get(mod.orderItemId) ?? [];
      list.push(mod);
      modifiersByItem.set(mod.orderItemId, list);
    }
    return this.mapOrderItemRows(rows, modifiersByItem, exclusionsByItem);
  }

  private mapOrderItemRows(
    rows: any[],
    modifiersByItem: Map<string, RestaurantOrderItemModifier[]>,
    exclusionsByItem: Map<string, RestaurantExclusion[]>,
  ): RestaurantOrderItem[] {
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
        priority: row.priority ?? 0,
        course: row.course ?? null,
        groupLabel: row.groupLabel ?? null,
        modifiers,
        exclusions: exclusionsByItem.get(row.id) ?? [],
        lineTotal,
      };
    });
  }

  private hydrateOrder(row: OrderRow): RestaurantOrder {
    return mapOrderRow(row, this.getOrderItems(row.id));
  }

  /** Async twin of getOrderItems (same queries + shared mapping) for pre-transaction reads. */
  private async getOrderItemsAsync(orderId: string): Promise<RestaurantOrderItem[]> {
    const [rows, mods, exclusions] = await Promise.all([
      this.db.queryAsync<any>(
        `SELECT i.id, i.order_id AS orderId, i.product_id AS productId,
                p.name AS productName, i.menu_item_id AS menuItemId,
                p.base_unit AS baseUnit, i.quantity,
                i.unit_price_minor AS unitPriceMinor, i.discount_minor AS discountMinor,
                i.notes, i.seat_no AS seatNo, i.station_id AS stationId,
                st.name AS stationName,
                i.kitchen_status AS kitchenStatus,
                i.production_order_id AS productionOrderId,
                i.billed_invoice_id AS billedInvoiceId, i.priority AS priority, i.course AS course, i.group_label AS groupLabel
         FROM restaurant_order_items i
         JOIN products p ON p.id = i.product_id
         JOIN restaurant_orders o ON o.id = i.order_id
         LEFT JOIN restaurant_kitchen_stations st ON st.id = i.station_id
         WHERE i.order_id = ? AND (o.status != 'OPEN' OR i.billed_invoice_id IS NULL)
         ORDER BY i.seat_no, i.created_at, i.id`,
        [orderId]
      ),
      this.db.queryAsync<RestaurantOrderItemModifier>(
        `SELECT m.id, m.order_item_id AS orderItemId, m.modifier_id AS modifierId,
                m.name, m.price_minor AS priceMinor
         FROM restaurant_order_item_modifiers m
         JOIN restaurant_order_items i ON i.id = m.order_item_id
         WHERE i.order_id = ?`,
        [orderId]
      ),
      this.db.queryAsync<{ id: string; orderItemId: string; name: string; productId: string | null }>(
        `SELECT x.id, x.order_item_id AS orderItemId, x.name, x.product_id AS productId
         FROM restaurant_order_item_exclusions x JOIN restaurant_order_items i ON i.id = x.order_item_id
         WHERE i.order_id = ?`, [orderId]
      ),
    ]);
    const modifiersByItem = new Map<string, RestaurantOrderItemModifier[]>();
    for (const mod of mods) {
      const list = modifiersByItem.get(mod.orderItemId) ?? [];
      list.push(mod);
      modifiersByItem.set(mod.orderItemId, list);
    }
    const exclusionsByItem = new Map<string, RestaurantExclusion[]>();
    for (const ex of exclusions) {
      const list = exclusionsByItem.get(ex.orderItemId) ?? [];
      list.push({ id: ex.id, name: ex.name, productId: ex.productId });
      exclusionsByItem.set(ex.orderItemId, list);
    }
    return this.mapOrderItemRows(rows, modifiersByItem, exclusionsByItem);
  }

  private async hydrateOrderAsync(row: OrderRow): Promise<RestaurantOrder> {
    return mapOrderRow(row, await this.getOrderItemsAsync(row.id));
  }

  /** Internal async twin of getOrder without the view-permission gate (mutations check their own permissions). */
  private async getOrderInternalAsync(orderId: string, actor: ReturnType<typeof AuthService.requireAuth>): Promise<RestaurantOrder | null> {
    const scope = this.branchAccess.sqlScope('o.branch_id', undefined, actor);
    const rows = await this.db.queryAsync<OrderRow>(
      `${ORDER_SELECT} WHERE o.id = ? AND ${scope.clause}`,
      [orderId, ...scope.params]
    );
    const row = rows[0];
    return row ? this.hydrateOrderAsync(row) : null;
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

  /** Amount already paid (major units) on earlier partial bills of each open order. */
  public getOpenOrderPaid(): Record<string, number> {
    const actor = this.requirePermission('restaurant.view');
    const scope = this.branchAccess.sqlScope('o.branch_id', undefined, actor);
    const rows = this.db.query<{ orderId: string; paidMinor: number }>(
      `SELECT o.id AS orderId, COALESCE(SUM(si.paid_amount), 0) AS paidMinor
       FROM restaurant_orders o
       JOIN sales_invoices si ON si.restaurant_order_id = o.id AND si.invoice_status != 'VOID'
       WHERE o.status = 'OPEN' AND ${scope.clause}
       GROUP BY o.id`,
      scope.params
    );
    return Object.fromEntries(rows.map((r) => [r.orderId, major(r.paidMinor)]));
  }

  /**
   * Re-opens a CANCELLED order (manager permission, reason required, audited). Billed orders cannot be
   * re-opened here: their invoice must be voided / returned instead.
   */
  public reopenOrder(orderId: string, reason: string): RestaurantOrder {
    const actor = this.requirePermission('restaurant.orders.cancel');
    const order = this.getOrder(orderId);
    if (!order) throw new Error('طلب المطعم غير موجود.');
    if (order.status === 'BILLED') throw new Error('الطلب مفوتر؛ استخدم إبطال الفاتورة أو المرتجع بدل إعادة الفتح.');
    if (order.status !== 'CANCELLED') throw new Error('الطلب مفتوح بالفعل.');
    if (!reason?.trim()) throw new Error('سبب إعادة الفتح مطلوب.');
    PermissionService.require(actor, 'restaurant.orders.cancel', undefined, { recordStatus: order.status });
    if (order.tableId) {
      const clash = this.db.query<{ n: string }>(
        `SELECT order_number AS n FROM restaurant_orders WHERE table_id = ? AND status = 'OPEN' AND id != ? LIMIT 1`, [order.tableId, orderId]
      )[0];
      if (clash) throw new Error(`الطاولة مشغولة بالطلب ${clash.n}؛ انقل الطلب لطاولة أخرى أو أغلق ذلك الطلب أولاً.`);
    }
    this.db.executeTransaction((db) => {
      db.run(`UPDATE restaurant_orders SET status = 'OPEN', updated_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'CANCELLED'`, [orderId]);
      this.auditIn(db, actor.id, actor.fullName, 'إعادة فتح طلب مطعم', orderId, { reason: reason.trim(), orderNumber: order.orderNumber });
    });
    return this.getOrder(orderId)!;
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
    /** POS = cashier orders; QR includes legacy EXTERNAL online orders. */
    channel?: 'POS' | 'QR';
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
    if (filters.channel === 'QR') {
      clauses.push(`(o.channel = 'QR' OR o.channel = 'EXTERNAL')`);
    } else if (filters.channel === 'POS') {
      clauses.push(`(o.channel IS NULL OR o.channel NOT IN ('QR','EXTERNAL'))`);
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
      const term = filters.search.trim();
      const like = `%${term}%`;
      clauses.push(`(o.order_number LIKE ? OR c.name LIKE ? OR c.phone LIKE ? OR o.guest_phone LIKE ?
        OR o.delivery_phone LIKE ? OR o.notes LIKE ? OR t.label LIKE ? OR CAST(t.table_number AS TEXT) = ?)`);
      params.push(like, like, like, like, like, like, like, term);
    }
    const rows = this.db.query<OrderRow>(
      `${ORDER_SELECT} WHERE ${clauses.join(' AND ')}
       ORDER BY o.created_at DESC LIMIT ?`,
      [...params, filters.limit ?? 300]
    );
    return rows.map((row) => this.hydrateOrder(row));
  }

  /**
   * OPEN orders whose current kitchen stage has not advanced beyond the
   * threshold (default 30 minutes at their stage), each with the derived
   * reason it is stuck and any delay reason staff already recorded.
   */
  public getStuckOrders(stuckAfterMin = 30): RestaurantStuckOrder[] {
    const actor = this.requirePermission('restaurant.view');
    const threshold = Math.min(480, Math.max(5, Math.floor(stuckAfterMin) || 30));
    const scope = this.branchAccess.sqlScope('o.branch_id', undefined, actor);
    const orders = this.getOpenOrders();
    const parseTs = (iso: string) => {
      const ts = Date.parse(iso.includes('T') ? iso : `${iso.replace(' ', 'T')}Z`);
      return Number.isFinite(ts) ? ts : NaN;
    };
    // Earliest entry time per order + kitchen target status, for stage ages.
    const stageSince = new Map<string, Map<string, number>>();
    for (const r of this.db.query<{ orderId: string; toStatus: string; sinceAt: string | null }>(
      `SELECT e.order_id AS orderId, e.to_status AS toStatus, MIN(e.changed_at) AS sinceAt
       FROM restaurant_kitchen_events e
       JOIN restaurant_orders o ON o.id = e.order_id
       WHERE ${scope.clause}
       GROUP BY e.order_id, e.to_status`,
      scope.params,
    )) {
      if (!r.sinceAt) continue;
      const ts = parseTs(r.sinceAt);
      if (!Number.isFinite(ts)) continue;
      if (!stageSince.has(r.orderId)) stageSince.set(r.orderId, new Map());
      stageSince.get(r.orderId)!.set(r.toStatus, ts);
    }
    // Latest recorded delay reason per order from the audit trail.
    const delayByOrder = new Map<string, string>();
    if (orders.length) {
      for (const r of this.db.query<{ recordId: string; details: string | null }>(
        `SELECT record_id AS recordId, new_values AS details FROM audit_logs
         WHERE module = 'RESTAURANT' AND action = 'سبب تأخير' AND record_id IN (${orders.map(() => '?').join(',')})
         ORDER BY created_at DESC`,
        orders.map((o) => o.id),
      )) {
        if (delayByOrder.has(r.recordId)) continue;
        try {
          const parsed = r.details ? JSON.parse(r.details) as { reason?: unknown } : {};
          if (typeof parsed.reason === 'string' && parsed.reason.trim()) delayByOrder.set(r.recordId, parsed.reason.trim());
        } catch { /* malformed audit payload */ }
      }
    }

    const now = Date.now();
    const out: RestaurantStuckOrder[] = [];
    for (const o of orders) {
      const live = o.items.filter((i) => i.kitchenStatus !== 'VOID');
      if (!live.length) continue;
      let stage: RestaurantStuckOrder['stage'];
      let reason: string;
      let source: string;
      if (live.every((i) => i.kitchenStatus === 'SERVED')) {
        stage = 'SERVED'; reason = 'كل الأصناف مُقدَّمة والطلب لم يُحصَّل بعد'; source = 'الكاشير';
      } else if (live.some((i) => i.kitchenStatus === 'PREPARING')) {
        stage = 'PREPARING'; reason = 'التحضير لم يكتمل في المطبخ'; source = 'المطبخ';
      } else if (live.some((i) => i.kitchenStatus === 'READY')) {
        stage = 'READY'; reason = 'أصناف جاهزة بانتظار التقديم أو التسليم'; source = 'الصالة';
      } else {
        stage = 'NEW'; reason = 'لم تبدأ أي محطة تحضير الأصناف بعد'; source = 'المطبخ';
      }
      const createdTs = parseTs(o.createdAt);
      let sinceTs = Number.isFinite(createdTs) ? createdTs : now;
      if (stage !== 'NEW') {
        const statusTs = stageSince.get(o.id)?.get(stage);
        if (statusTs != null && statusTs >= sinceTs) sinceTs = statusTs;
      }
      const ageMin = Math.max(0, Math.floor((now - sinceTs) / 60000));
      if (ageMin <= threshold) continue;
      out.push({
        orderId: o.id, orderNumber: o.orderNumber, stage, ageMin,
        reason: stage === 'PREPARING' ? `${reason} منذ ${ageMin} دقيقة` : reason,
        source, delayReason: delayByOrder.get(o.id) ?? null,
        waiterName: o.waiterName ?? null, tableNumber: o.tableNumber ?? null,
        customerName: o.customerName || o.guestName || '—', total: o.total, createdAt: o.createdAt,
      });
    }
    return out.sort((a, b) => b.ageMin - a.ageMin).slice(0, 50);
  }

  /** Returned (refunded) major amount per restaurant order, for list badges. */
  public getReturnedAmountsByOrder(): Record<string, number> {
    const actor = this.requirePermission('restaurant.view');
    const scope = this.branchAccess.sqlScope('si.branch_id', undefined, actor);
    const rows = this.db.query<{ orderId: string; returnedMinor: number }>(
      `SELECT si.restaurant_order_id AS orderId, COALESCE(SUM(si.returned_amount), 0) AS returnedMinor
       FROM sales_invoices si
       WHERE si.restaurant_order_id IS NOT NULL AND si.invoice_status != 'VOID' AND ${scope.clause}
       GROUP BY si.restaurant_order_id HAVING returnedMinor > 0`,
      scope.params,
    );
    return Object.fromEntries(rows.map((r) => [r.orderId, round2(major(r.returnedMinor))]));
  }

  /** Invoice, payment, recipe-consumption and approval linkage behind one order. */
  public getOrderFinancials(orderId: string): RestaurantOrderFinancials {
    const actor = this.requirePermission('restaurant.view');
    const order = this.getOrder(orderId);
    if (!order) throw new Error('طلب المطعم غير موجود.');
    const scope = this.branchAccess.sqlScope('si.branch_id', undefined, actor);
    const invoices = this.db.query<any>(
      `SELECT si.id, si.invoice_number AS invoiceNumber, si.date,
              si.total_amount AS totalMinor, si.paid_amount AS paidMinor,
              si.remaining_amount AS remainingMinor, si.returned_amount AS returnedMinor,
              si.payment_type AS paymentType, si.payment_status AS paymentStatus
       FROM sales_invoices si
       WHERE si.restaurant_order_id = ? AND si.invoice_status != 'VOID' AND ${scope.clause}
       ORDER BY si.date, si.created_at`,
      [orderId, ...scope.params],
    ).map((r: any) => ({
      id: r.id, invoiceNumber: r.invoiceNumber, date: r.date,
      total: round2(major(r.totalMinor)), paid: round2(major(r.paidMinor)),
      remaining: round2(major(r.remainingMinor)), returned: round2(major(r.returnedMinor)),
      paymentType: r.paymentType ?? '', paymentStatus: r.paymentStatus ?? '',
    }));
    const payments = invoices.length ? this.db.query<any>(
      `SELECT si.invoice_number AS invoiceNumber, p.method, p.amount, p.reference, p.created_at AS createdAt
       FROM sales_invoice_payments p JOIN sales_invoices si ON si.id = p.invoice_id
       WHERE si.restaurant_order_id = ? ORDER BY p.created_at`,
      [orderId],
    ).map((r: any) => ({
      invoiceNumber: r.invoiceNumber, method: r.method, amount: round2(Number(r.amount) || 0),
      reference: r.reference ?? null, createdAt: r.createdAt ?? null,
    })) : [];
    const consumptions = this.db.query<{ status: string; count: number; error: string | null }>(
      `SELECT status, COUNT(*) AS count, MAX(error) AS error
       FROM restaurant_recipe_consumptions WHERE order_id = ? GROUP BY status`,
      [orderId],
    ).map((r) => ({ status: r.status, count: r.count, error: r.error ?? null }));
    const approvals = this.db.query<any>(
      `SELECT a.id, a.title, a.status, a.created_at AS createdAt,
              u1.full_name AS requesterName, u2.full_name AS decidedByName
       FROM approval_requests a
       LEFT JOIN users u1 ON u1.id = a.requested_by
       LEFT JOIN users u2 ON u2.id = a.decided_by
       WHERE a.payload LIKE ? OR a.reference_id = ?
       ORDER BY a.created_at DESC LIMIT 20`,
      [`%"orderId":"${orderId}"%`, orderId],
    ).map((r: any) => ({
      id: r.id, title: r.title, status: r.status,
      requesterName: r.requesterName ?? null, decidedByName: r.decidedByName ?? null, createdAt: r.createdAt,
    }));
    return { invoices, payments, consumptions, approvals };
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

  public async updateKitchenStatus(itemId: string, nextStatus: RestaurantKitchenStatus): Promise<RestaurantOrder> {
    const actor = this.requirePermission('restaurant.kitchen.manage');
    PermissionService.require(actor, 'restaurant.view');
    const item = this.getItemForUpdate(itemId, actor);
    if (!KITCHEN_TRANSITIONS[item.kitchenStatus]?.includes(nextStatus)) {
      throw new Error(`لا يمكن نقل الصنف من حالة ${item.kitchenStatus} إلى ${nextStatus}.`);
    }
    if (nextStatus === 'PREPARING') await this.startRecipeProduction(item, actor);
    if (nextStatus === 'READY' && item.productionOrderId) await this.completeRecipeProduction(item.productionOrderId);
    this.db.executeTransaction((db) => {
      db.run(
        `UPDATE restaurant_order_items SET kitchen_status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
        [nextStatus, itemId]
      );
      this.recordKitchenTransition(db, item, item.kitchenStatus, nextStatus, actor.id);
      this.syncOrderReadiness(db, item.orderId);
    });
    this.audit(actor.id, actor.fullName, 'تحديث حالة صنف مطعم', itemId, { from: item.kitchenStatus, to: nextStatus });
    // Alert the responsible waiter (and unaddressed screens) once the last live
    // line completes: the order is fully ready for serving/handover.
    if (nextStatus === 'READY') {
      try {
        const fresh = this.getOrder(item.orderId);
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
    return this.getOrder(item.orderId)!;
  }

  /**
   * Keeps the order-level readiness (pickup / curbside / drive-thru…) in step with its lines:
   * all live lines READY or SERVED → READY; any line back in NEW/PREPARING → PREPARING.
   * A HANDED_OVER order is never touched.
   */
  private syncOrderReadiness(db: DatabaseManager, orderId: string): void {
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
  private assertReadyStatusTransition(order: RestaurantOrder, status: RestaurantOrderTypeDetails['readyStatus']): void {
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
    const order = this.getOrder(orderId);
    if (!order) throw new Error('طلب المطعم غير موجود.');
    if (order.status !== 'OPEN') throw new Error('الطلب مغلق.');
    this.branchAccess.requireBranchAccess(order.branchId, actor);
    this.assertReadyStatusTransition(order, status);
    this.db.run(`UPDATE restaurant_orders SET ready_status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [status, orderId]);
    this.audit(actor.id, actor.fullName, 'تحديث جاهزية طلب مطعم', orderId, {
      orderNumber: order.orderNumber, from: order.typeDetails.readyStatus, to: status,
    });
    return this.getOrder(orderId)!;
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
    const order = this.getOrder(orderId);
    if (!order) throw new Error('طلب المطعم غير موجود.');
    // A closed (e.g. prepaid/billed) delivery order has no NEW lines to start: a paid
    // bill already required every line to be SERVED. Skip silently instead of failing
    // a delivery transition the dispatcher is allowed to make.
    if (order.status !== 'OPEN') return;
    this.branchAccess.requireBranchAccess(order.branchId, actor);
    let started = 0;
    for (const item of order.items) {
      if (item.kitchenStatus !== 'NEW') continue;
      const detail = this.getItemForUpdate(item.id, actor);
      if (!KITCHEN_TRANSITIONS[detail.kitchenStatus]?.includes('PREPARING')) continue;
      await this.startRecipeProduction(detail, actor);
      this.db.executeTransaction((db) => {
        db.run(
          `UPDATE restaurant_order_items SET kitchen_status = 'PREPARING', updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
          [item.id]
        );
        this.recordKitchenTransition(db, detail, detail.kitchenStatus, 'PREPARING', actor.id);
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
    const item = this.getItemForUpdate(itemId, actor);
    if (item.kitchenStatus === 'SERVED' || item.kitchenStatus === 'VOID') {
      throw new Error('لا يمكن إلغاء صنف مُسلَّم أو ملغى بالفعل.');
    }
    const codeLabel = options.reasonCode ? RESTAURANT_VOID_REASONS[options.reasonCode] : undefined;
    if (options.reasonCode && !codeLabel) throw new Error('كود سبب الإلغاء غير معروف.');
    const note = reason?.trim() ?? '';
    if (!codeLabel && !note) throw new Error('سبب إلغاء الصنف مطلوب.');
    const fullReason = [codeLabel, note].filter(Boolean).join(' — ');
    const order = this.getOrder(item.orderId);
    const approvalId = this.resolveOperationApproval({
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
        `UPDATE restaurant_order_items SET kitchen_status = 'VOID', notes = COALESCE(notes || ' | ', '') || ?,
           updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
        [`ملغى: ${fullReason}`, itemId]
      );
      this.recordKitchenTransition(db, item, item.kitchenStatus, 'VOID', actor.id, fullReason);
      this.resyncLineReservation(db, item.orderId, itemId);
      if (approvalId) new OperationApprovalGate(db).consume(approvalId, 'RESTAURANT_ORDER', item.orderId, db);
      this.auditIn(db, actor.id, actor.fullName, 'إلغاء صنف طلب مطعم', itemId, {
        from: item.kitchenStatus, reasonCode: options.reasonCode ?? null, reason: fullReason, approvalId: approvalId ?? null,
      });
    });
    await this.closeVoidedProduction(item, fullReason);
    return this.getOrder(item.orderId)!;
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

  private getItemForUpdate(itemId: string, actor: ReturnType<typeof AuthService.requireAuth>) {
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
  public async billOrder(
    orderId: string,
    paymentType: PaymentType = 'CASH',
    options: Parameters<RestaurantService['billOrderCore']>[2] = {},
  ): Promise<SalesInvoice> {
    const state: { redeemed: { customerId: string; points: number } | null; saleCreated: boolean; giftTxnId?: string; giftBranchId?: string; giftActorId?: string } = { redeemed: null, saleCreated: false };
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
      /** Pay part of the bill with a gift card; `payments` must carry a WALLET leg referenced GC:<code> for the same amount. */
      giftCard?: { code: string; amount: number };
      /** Redeem loyalty points as a discount on this bill. */
      loyaltyRedemption?: { points: number; discountAmount?: number };
      /** Approval id for a manual discount above the configured threshold. */
      approvalId?: string;
      /** Why the manual discount was granted (asked by the POS discount window). */
      discountReason?: string;
    } = {},
    state: { redeemed: { customerId: string; points: number } | null; saleCreated: boolean; giftTxnId?: string; giftBranchId?: string; giftActorId?: string } = { redeemed: null, saleCreated: false },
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
    if (!['CASH', 'CARD', 'BANK_TRANSFER', 'CHEQUE', 'WALLET', 'MIXED', 'CREDIT'].includes(paymentType)) {
      throw new Error('وسيلة التحصيل غير صالحة.');
    }
    const order = await this.getOrderInternalAsync(orderId, actor);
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

  public async saveReservation(input: {
    id?: string; customerName: string; phone?: string; guestsCount?: number;
    reservationDate: string; reservationTime?: string; tableId?: string | null;
    status?: RestaurantReservationStatus; occasion?: string; depositMinor?: number; notes?: string;
    extraTableIds?: string[]; isEvent?: boolean; depositMethod?: 'CASH' | 'CARD' | 'BANK_TRANSFER';
    childrenCount?: number; sourceChannel?: 'WALKIN' | 'PHONE' | 'WEBSITE' | 'APP'; customerId?: string | null;
  }): Promise<RestaurantReservation> {
    const actor = this.requirePermission('restaurant.reservations.manage');
    const name = input.customerName.trim();
    if (!name) throw new Error('اسم الضيف مطلوب.');
    if (!input.reservationDate) throw new Error('تاريخ الحجز مطلوب.');
    const branchId = this.branchAccess.getDefaultAccessibleBranchId(actor);
    const now = new Date().toISOString();
    let resultId = input.id;
    let oldDeposit = 0;
    const status = input.status ?? 'PENDING';
    if (status !== 'CANCELLED' && status !== 'NO_SHOW') {
      this.assertReservationAllowed(input, branchId);
    }
    {
      const prev = input.id
        ? this.db.query<{ deposit: number }>(`SELECT deposit_minor AS deposit FROM restaurant_reservations WHERE id = ?`, [input.id])[0]
        : undefined;
      const m = input.id ? loadReservationMeta()[input.id] : undefined;
      const legacy = !!prev && prev.deposit > 0 && m?.depositPostedMinor === undefined;
      const held = (m?.depositState ?? 'HELD') === 'HELD';
      const target = Math.round(input.depositMinor ?? 0);
      const changes = held && !legacy && target !== (m?.depositPostedMinor ?? 0) && status !== 'CANCELLED' && status !== 'NO_SHOW';
      this.assertCashShiftIfNeeded(input.depositMethod ?? m?.depositMethod, changes);
    }
    if (input.id) {
      const existing = this.db.query<{ id: string; branchId: string; deposit: number }>(
        `SELECT id, branch_id AS branchId, deposit_minor AS deposit FROM restaurant_reservations WHERE id = ?`, [input.id]
      )[0];
      if (!existing) throw new Error('الحجز غير موجود.');
      oldDeposit = existing.deposit;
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
    if (input.id) this.audit(actor.id, actor.fullName, 'تعديل حجز مطعم', input.id, { customerName: name });
    if (resultId && (input.extraTableIds !== undefined || input.isEvent !== undefined)) {
      patchReservationMetaLocal(resultId, {
        extraTableIds: (input.extraTableIds ?? []).filter((t) => t && t !== input.tableId),
        isEvent: !!input.isEvent,
        ...(!input.id && (input.depositMinor ?? 0) > 0 ? { depositState: 'HELD' as const } : {}),
      });
    } else if (resultId && !input.id && (input.depositMinor ?? 0) > 0) {
      patchReservationMetaLocal(resultId, { depositState: 'HELD' });
    }
    if (resultId && (input.childrenCount !== undefined || input.sourceChannel !== undefined || input.customerId !== undefined)) {
      patchReservationMetaLocal(resultId, {
        childrenCount: Math.max(0, Math.round(input.childrenCount ?? 0)),
        sourceChannel: input.sourceChannel ?? 'WALKIN',
        customerId: input.customerId ?? null,
      });
    }
    if (resultId && input.depositMethod && ['CASH', 'CARD', 'BANK_TRANSFER'].includes(input.depositMethod)
        && (loadReservationMeta()[resultId]?.depositPostedMinor ?? 0) === 0) {
      patchReservationMetaLocal(resultId, { depositMethod: input.depositMethod });
    }
    if (resultId && status !== 'CANCELLED' && status !== 'NO_SHOW') {
      await this.syncDepositReceipt(resultId, branchId, actor.id, oldDeposit, input.depositMinor ?? 0, name);
    }
    return this.getReservations().find((r) => r.id === resultId)!;
  }

  /**
   * Booking rules: table conflicts (primary + extra tables) inside the occupancy window,
   * per-slot cap, table capacity (flexible max), events-only tables and service hours.
   */
  private assertReservationAllowed(input: {
    id?: string; guestsCount?: number; reservationDate: string; reservationTime?: string;
    tableId?: string | null; extraTableIds?: string[]; isEvent?: boolean;
  }, branchId: string): void {
    const rules = loadReservationRules();
    const tableRules = loadTableRules();
    const meta = loadReservationMeta();
    const time = input.reservationTime || '';
    const tableIds = [input.tableId, ...(input.extraTableIds ?? [])].filter((t): t is string => !!t);
    if (tableIds.length && !time) throw new Error('حدد وقت الحجز عند اختيار طاولة.');

    if (tableIds.length) {
      const caps = this.db.query<{ id: string; label: string | null; tableNumber: number; capacity: number; isActive: number }>(
        `SELECT id, label, table_number AS tableNumber, capacity, is_active AS isActive FROM restaurant_tables WHERE id IN (${tableIds.map(() => '?').join(',')})`,
        tableIds
      );
      const nameOf = (id: string) => { const t = caps.find((c) => c.id === id); return t ? (t.label ?? `طاولة ${t.tableNumber}`) : id; };
      for (const t of caps) {
        if (!t.isActive) throw new Error(`${nameOf(t.id)} معطّلة.`);
        const r = tableRules[t.id] ?? {};
        if (r.eventsOnly && !input.isEvent) throw new Error(`${nameOf(t.id)} محجوزة للمناسبات فقط.`);
        if (!withinWindow(time, r.serviceFrom, r.serviceTo)) throw new Error(`${nameOf(t.id)} خارج وقت خدمتها (${r.serviceFrom} – ${r.serviceTo}).`);
      }
      const guests = input.guestsCount ?? 2;
      const seats = caps.reduce((sum, t) => sum + Math.max(t.capacity, tableRules[t.id]?.maxCapacity ?? 0), 0);
      if (!input.isEvent && guests > seats) throw new Error(`عدد الضيوف (${guests}) أكبر من سعة الطاولات المختارة (${seats}). أضف طاولة أو علّمه كحجز جماعي/مناسبة.`);
      if (caps.length === 1) {
        const min = tableRules[caps[0].id]?.minCapacity;
        if (min && guests < min && !input.isEvent) throw new Error(`${nameOf(caps[0].id)} تتطلب ${min} أفراد على الأقل.`);
      }

      const start = toMinutes(time);
      const others = this.db.query<{ id: string; tableId: string | null; time: string | null; customerName: string }>(
        `SELECT id, table_id AS tableId, reservation_time AS time, customer_name AS customerName FROM restaurant_reservations
         WHERE branch_id = ? AND reservation_date = ? AND status IN ('PENDING','CONFIRMED','SEATED')`,
        [branchId, input.reservationDate]
      );
      for (const o of others) {
        if (o.id === input.id || !o.time) continue;
        const oTables = [o.tableId, ...(meta[o.id]?.extraTableIds ?? [])].filter((t): t is string => !!t);
        const clash = tableIds.find((t) => oTables.includes(t));
        if (!clash) continue;
        if (Math.abs(toMinutes(o.time) - start) < rules.durationMinutes) {
          throw new Error(`${nameOf(clash)} محجوزة بالفعل للضيف ${o.customerName} الساعة ${o.time} (مدة الحجز ${rules.durationMinutes} د).`);
        }
      }
    }

    if (rules.maxPerSlot > 0 && time) {
      const slot = Math.floor(toMinutes(time) / rules.slotMinutes);
      const same = this.db.query<{ id: string; time: string | null }>(
        `SELECT id, reservation_time AS time FROM restaurant_reservations
         WHERE branch_id = ? AND reservation_date = ? AND status IN ('PENDING','CONFIRMED','SEATED')`,
        [branchId, input.reservationDate]
      ).filter((o) => o.id !== input.id && o.time && Math.floor(toMinutes(o.time) / rules.slotMinutes) === slot);
      if (same.length >= rules.maxPerSlot) throw new Error(`اكتمل الحد الأقصى للحجوزات في هذه الفترة (${rules.maxPerSlot}).`);
    }
  }

  /** Ledger posting for reservation deposits: receipt (DR cash / CR 2109), forfeiture (DR 2109 / CR 4195), refund. */
  private async postDepositEntry(
    reservationId: string, branchId: string, userId: string, kind: 'RECEIVE' | 'FORFEIT' | 'REFUND' | 'REFUND_FORFEITED',
    amountMinor: number, description: string, refSuffix: string
  ): Promise<void> {
    if (amountMinor <= 0) return;
    const amount = amountMinor / 100;
    const method = loadReservationMeta()[reservationId]?.depositMethod ?? 'CASH';
    const asset = paymentAccountCode(method);
    // Cash deposits/refunds go through the drawer of the actor's open shift (counted in expected cash).
    if (method === 'CASH' && kind !== 'FORFEIT') {
      await new CashierService().recordReservationDepositMovement(kind === 'RECEIVE' ? 'IN' : 'OUT', amount, description);
    }
    const lines = kind === 'RECEIVE'
      ? [{ accountCode: asset, debit: amount, credit: 0 }, { accountCode: '2109', debit: 0, credit: amount }]
      : kind === 'FORFEIT'
        ? [{ accountCode: '2109', debit: amount, credit: 0 }, { accountCode: '4195', debit: 0, credit: amount }]
        : kind === 'REFUND'
          ? [{ accountCode: '2109', debit: amount, credit: 0 }, { accountCode: asset, debit: 0, credit: amount }]
          : [{ accountCode: '4195', debit: amount, credit: 0 }, { accountCode: asset, debit: 0, credit: amount }];
    await this.db.executeDurableTransaction(async (db) => {
      postLedgerEntry(db.getDatabase(), {
        date: localDateString(), description, referenceType: 'RESERVATION_DEPOSIT',
        referenceId: `${reservationId}:${refSuffix}`, createdBy: userId, branchId, lines,
      });
    });
  }

  /** Cash deposits need an open shift: fail before anything is written. */
  private assertCashShiftIfNeeded(method: string | undefined, willMoveCash: boolean): void {
    if (willMoveCash && (method ?? 'CASH') === 'CASH') new CashierService().requireOwnOpenShift();
  }

  /** Keeps the deposit liability in step with the reservation's deposit amount while it is still held. */
  private async syncDepositReceipt(id: string, branchId: string, userId: string, oldMinor: number, newMinor: number, name: string): Promise<void> {
    const meta = loadReservationMeta()[id];
    const state = meta?.depositState ?? 'HELD';
    if (state !== 'HELD') return;
    const posted = meta?.depositPostedMinor;
    if (posted === undefined && oldMinor > 0) return; // legacy deposit collected before ledger tracking
    const target = Math.max(0, Math.round(newMinor));
    const current = posted ?? 0;
    if (target === current) return;
    const delta = target - current;
    const stamp = Date.now().toString(36);
    if (delta > 0) await this.postDepositEntry(id, branchId, userId, 'RECEIVE', delta, `استلام عربون حجز — ${name}`, `rcv:${stamp}`);
    else await this.postDepositEntry(id, branchId, userId, 'REFUND', -delta, `تخفيض عربون حجز — ${name}`, `adj:${stamp}`);
    patchReservationMetaLocal(id, { depositPostedMinor: target });
  }

  public async updateReservationStatus(id: string, status: RestaurantReservationStatus, opts?: { reason?: string }): Promise<void> {
    const actor = this.requirePermission('restaurant.reservations.manage');
    const row = this.db.query<{ id: string; branchId: string; date: string; time: string | null; deposit: number; status: string }>(
      `SELECT id, branch_id AS branchId, reservation_date AS date, reservation_time AS time, deposit_minor AS deposit, status
       FROM restaurant_reservations WHERE id = ?`, [id]
    )[0];
    if (!row) throw new Error('الحجز غير موجود.');
    this.branchAccess.requireBranchAccess(row.branchId, actor);
    this.db.run(
      `UPDATE restaurant_reservations SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [status, id]
    );
    const values: Record<string, unknown> = { from: row.status, to: status, reason: opts?.reason ?? null };
    // Deposit policy: late cancellation / no-show forfeits it, an early cancellation leaves it refundable.
    if ((status === 'CANCELLED' || status === 'NO_SHOW') && row.deposit > 0 && (loadReservationMeta()[id]?.depositState ?? 'HELD') === 'HELD') {
      const rules = loadReservationRules();
      const at = row.time ? new Date(`${row.date}T${row.time}`).getTime() : NaN;
      const late = Number.isFinite(at) && at - Date.now() < rules.lateCancelHours * 3600000;
      const forfeit = status === 'NO_SHOW' ? rules.forfeitDepositOnNoShow : late;
      patchReservationMetaLocal(id, { depositState: forfeit ? 'FORFEITED' : 'HELD', cancelReason: opts?.reason });
      const posted = loadReservationMeta()[id]?.depositPostedMinor ?? 0;
      if (forfeit && posted > 0) {
        await this.postDepositEntry(id, row.branchId, actor.id, 'FORFEIT', posted, 'مصادرة عربون حجز', 'forfeit');
      }
      values.deposit = forfeit ? 'FORFEITED' : 'REFUNDABLE';
    } else if (opts?.reason) {
      patchReservationMetaLocal(id, { cancelReason: opts.reason });
    }
    this.audit(actor.id, actor.fullName, `حجز مطعم: ${status}`, id, values);
  }

  /** Marks a deposit as refunded (audited) and reverses its liability / forfeited revenue when it was posted to the ledger. */
  public async refundReservationDeposit(id: string, reason?: string): Promise<void> {
    const actor = this.requirePermission('restaurant.reservations.manage');
    const row = this.db.query<{ id: string; branchId: string; deposit: number }>(
      `SELECT id, branch_id AS branchId, deposit_minor AS deposit FROM restaurant_reservations WHERE id = ?`, [id]
    )[0];
    if (!row) throw new Error('الحجز غير موجود.');
    this.branchAccess.requireBranchAccess(row.branchId, actor);
    if (row.deposit <= 0) throw new Error('لا يوجد عربون على هذا الحجز.');
    const state = loadReservationMeta()[id]?.depositState ?? 'HELD';
    if (state === 'REFUNDED') throw new Error('العربون مُسترد بالفعل.');
    const posted = loadReservationMeta()[id]?.depositPostedMinor ?? 0;
    this.assertCashShiftIfNeeded(loadReservationMeta()[id]?.depositMethod, posted > 0);
    if (posted > 0) {
      await this.postDepositEntry(id, row.branchId, actor.id, state === 'FORFEITED' ? 'REFUND_FORFEITED' : 'REFUND', posted, 'استرداد عربون حجز', 'refund');
    }
    patchReservationMetaLocal(id, { depositState: 'REFUNDED', depositNote: reason?.trim() || undefined });
    this.audit(actor.id, actor.fullName, 'استرداد عربون حجز', id, { amountMinor: row.deposit, reason: reason ?? null, wasForfeited: state === 'FORFEITED', ledgerPosted: posted > 0 });
  }

  /** Records why an order is late (shown in the order timeline). */
  public logOrderDelayReason(orderId: string, reason: string): void {
    const actor = this.requirePermission('restaurant.orders.update');
    const order = this.getOrder(orderId);
    if (!order) throw new Error('طلب المطعم غير موجود.');
    const text = reason.trim();
    if (!text) throw new Error('سبب التأخير مطلوب.');
    this.audit(actor.id, actor.fullName, 'سبب تأخير', orderId, { orderNumber: order.orderNumber, reason: text });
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
