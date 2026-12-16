import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { BranchAccessService } from '../auth/BranchAccessService';
import { ModuleRegistryService } from '../config/ModuleRegistryService';
import { PermissionService } from '../auth/PermissionService';
import { writeAuditLog } from '../security/auditWriter';
import { ORDER_SELECT, mapOrderRow, type OrderRow } from './orderMapping';
import { major, minor } from '@ceramisys/domain-restaurant';
import { round2 } from '../finance/financials';
import type { CreateRestaurantOrderInput, RestaurantOrder, RestaurantOrderFinancials, RestaurantOrderItem, RestaurantServiceMode, RestaurantStuckOrder } from './types';
import type { RestaurantOrderItemModifier, RestaurantExclusion } from './types';

/**
 * Order reads & financials: hydration (sync/async), open-order lists,
 * order lookup/getOrders filters, stuck orders, returned amounts and
 * per-order financials. Extracted from RestaurantService (delegated,
 * API unchanged); hydrateOrder/getOrderInternalAsync stay reachable for
 * order-mutation code through thin wrappers in RestaurantService.
 */
export class RestaurantOrdersQueryService {
  private db = DatabaseManager.getInstance();
  private branchAccess = new BranchAccessService();

  private requirePermission(permission: string) {
    ModuleRegistryService.assertModuleEnabled('restaurant');
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, permission);
    return actor;
  }

  private auditIn(_db: DatabaseManager, userId: string, userName: string, action: string, recordId: string, values: object): void {
    writeAuditLog({ userId, userName, action, module: 'RESTAURANT', recordId, newValues: JSON.stringify(values), source: 'RESTAURANT' });
  }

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

  public hydrateOrder(row: OrderRow): RestaurantOrder {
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
  public async getOrderInternalAsync(orderId: string, actor: ReturnType<typeof AuthService.requireAuth>): Promise<RestaurantOrder | null> {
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

}
