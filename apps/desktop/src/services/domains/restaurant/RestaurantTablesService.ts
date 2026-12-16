import { v4 as uuidv4 } from 'uuid';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { BranchAccessService } from '../auth/BranchAccessService';
import { ModuleRegistryService } from '../config/ModuleRegistryService';
import { PermissionService } from '../auth/PermissionService';
import { writeAuditLog } from '../security/auditWriter';
import { round2 } from '../finance/financials';
import { major, minor } from '@ceramisys/domain-restaurant';
import type { RestaurantOrder, RestaurantSection, RestaurantTable, RestaurantTableBoardEntry, RestaurantTableBoardStatus, RestaurantTableHistory, RestaurantTableHistoryEntry, RestaurantTableShape } from './types';

/**
 * Floor plan: sections, tables, cleaning/assistance states, QR tokens and
 * per-table history. Extracted from RestaurantService (delegated, API unchanged).
 * Open-order access for the board view comes through an injected provider to
 * avoid a circular import with the orders side of RestaurantService.
 */
export interface RestaurantTablesDeps {
  getOpenOrders: () => RestaurantOrder[];
}

export class RestaurantTablesService {
  private db = DatabaseManager.getInstance();
  private branchAccess = new BranchAccessService();
  constructor(private deps: RestaurantTablesDeps) {}

  private requirePermission(permission: string) {
    ModuleRegistryService.assertModuleEnabled('restaurant');
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, permission);
    return actor;
  }

  private audit(userId: string, userName: string, action: string, recordId: string, values: object): void {
    writeAuditLog({ userId, userName, action, module: 'RESTAURANT', recordId, newValues: JSON.stringify(values), source: 'RESTAURANT' });
  }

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
    const actor = this.requirePermission('restaurant.view');
    const inv = this.db.query<{ branchId: string | null }>(
      `SELECT COALESCE(si.branch_id, o.branch_id) AS branchId
       FROM sales_invoices si
       LEFT JOIN restaurant_orders o ON o.id = si.restaurant_order_id OR o.invoice_id = si.id
       WHERE si.id = ? LIMIT 1`, [invoiceId]
    )[0];
    if (!inv) throw new Error('الفاتورة غير موجودة.');
    if (!inv.branchId) throw new Error('الفاتورة غير مرتبطة بفرع مطعم.');
    this.branchAccess.requireBranchAccess(inv.branchId, actor);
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
    const orders = this.deps.getOpenOrders().filter(o => o.tableId).map(o => {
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

}
