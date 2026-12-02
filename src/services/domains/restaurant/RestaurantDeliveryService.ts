import { v4 as uuidv4 } from 'uuid';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { BranchAccessService } from '../auth/BranchAccessService';
import { ModuleRegistryService } from '../config/ModuleRegistryService';
import { PermissionService } from '../auth/PermissionService';
import type {
  RestaurantDeliveryOrder,
  RestaurantDeliveryStatus,
  RestaurantDeliveryZone,
  RestaurantDriver,
  RestaurantDriverStatus,
  RestaurantDriverVehicle,
  RestaurantDriverSettlement,
  RestaurantExternalOrder,
  RestaurantExternalStatus,
} from './types';

const minor = (value: number) => Math.round(value * 100);
const major = (value: number | null | undefined) => Number(value || 0) / 100;

const DELIVERY_TRANSITIONS: Record<RestaurantDeliveryStatus, RestaurantDeliveryStatus[]> = {
  NEW: ['ACCEPTED', 'CANCELLED'],
  ACCEPTED: ['PREPARING', 'CANCELLED'],
  PREPARING: ['READY', 'OUT_FOR_DELIVERY', 'CANCELLED'],
  READY: ['OUT_FOR_DELIVERY', 'CANCELLED'],
  OUT_FOR_DELIVERY: ['DELIVERED', 'FAILED', 'CANCELLED'],
  FAILED: ['NEW', 'CANCELLED'], // إعادة الطلب للمطعم
  DELIVERED: [],
  CANCELLED: [],
};

export class RestaurantDeliveryService {
  private db = DatabaseManager.getInstance();
  private branchAccess = new BranchAccessService();

  private requirePermission(permission: string) {
    ModuleRegistryService.assertModuleEnabled('restaurant');
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, permission);
    return actor;
  }

  // ── Zones ───────────────────────────────────────────────────────────────

  public getZones(): RestaurantDeliveryZone[] {
    const actor = this.requirePermission('restaurant.view');
    const scope = this.branchAccess.sqlScope('z.branch_id', undefined, actor);
    return this.db.query<any>(
      `SELECT z.id, z.branch_id AS branchId, z.name, z.fee_minor AS feeMinor,
              z.is_active AS isActiveFlag, z.boundaries, z.min_order_minor AS minOrderMinor,
              z.eta_minutes AS etaMinutes, z.branch_ids AS branchIds
       FROM restaurant_delivery_zones z
       WHERE ${scope.clause}
       ORDER BY z.name`,
      scope.params
    ).map((row: any) => ({
      id: row.id, branchId: row.branchId, name: row.name,
      fee: major(row.feeMinor), isActive: row.isActiveFlag === 1,
      boundaries: row.boundaries ?? null,
      minOrder: major(row.minOrderMinor),
      etaMinutes: Number(row.etaMinutes ?? 45),
      branchIds: this.parseIds(row.branchIds, row.branchId),
    }));
  }

  private parseIds(raw: string | null, fallback: string): string[] {
    try {
      const v = raw ? JSON.parse(raw) : null;
      if (Array.isArray(v) && v.length) return v.map(String);
    } catch { /* ignore malformed */ }
    return [fallback];
  }

  public saveZone(input: {
    id?: string; name: string; fee?: number; isActive?: boolean;
    boundaries?: string; minOrder?: number; etaMinutes?: number; branchIds?: string[];
  }): RestaurantDeliveryZone {
    const actor = this.requirePermission('restaurant.delivery.manage');
    const name = input.name.trim();
    if (!name) throw new Error('اسم المنطقة مطلوب.');
    if ((input.fee ?? 0) < 0 || (input.minOrder ?? 0) < 0) throw new Error('القيم المالية لا يمكن أن تكون سالبة.');
    const eta = Math.max(1, Math.round(input.etaMinutes ?? 45));
    const branchId = this.branchAccess.getDefaultAccessibleBranchId(actor);
    const branchIds = JSON.stringify(input.branchIds?.length ? input.branchIds : [branchId]);
    const now = new Date().toISOString();
    let resultId = input.id;
    if (input.id) {
      const existing = this.db.query<{ branchId: string }>(
        `SELECT branch_id AS branchId FROM restaurant_delivery_zones WHERE id = ?`, [input.id])[0];
      if (!existing) throw new Error('المنطقة غير موجودة.');
      this.branchAccess.requireBranchAccess(existing.branchId, actor);
      this.db.run(
        `UPDATE restaurant_delivery_zones SET name = ?, fee_minor = ?, is_active = ?, boundaries = ?,
           min_order_minor = ?, eta_minutes = ?, branch_ids = ?, updated_at = ? WHERE id = ?`,
        [name, minor(input.fee ?? 0), input.isActive === false ? 0 : 1, input.boundaries?.trim() || null,
          minor(input.minOrder ?? 0), eta, branchIds, now, input.id]
      );
    } else {
      const id = `rdz_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
      this.db.run(
        `INSERT INTO restaurant_delivery_zones (id, branch_id, name, fee_minor, boundaries, min_order_minor, eta_minutes, branch_ids)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, branchId, name, minor(input.fee ?? 0), input.boundaries?.trim() || null, minor(input.minOrder ?? 0), eta, branchIds]
      );
      resultId = id;
    }
    return this.getZones().find((z) => z.id === resultId)!;
  }

  public deleteZone(id: string): void {
    const actor = this.requirePermission('restaurant.delivery.manage');
    const row = this.db.query<{ id: string; branchId: string }>(
      `SELECT id, branch_id AS branchId FROM restaurant_delivery_zones WHERE id = ?`, [id]
    )[0];
    if (!row) throw new Error('المنطقة غير موجودة.');
    this.branchAccess.requireBranchAccess(row.branchId, actor);
    this.db.run(`DELETE FROM restaurant_delivery_zones WHERE id = ?`, [id]);
  }

  /** يرفض الطلب إن كان إجمالي الأصناف أقل من الحد الأدنى لمنطقة التوصيل (لا يتطلب صلاحية — يُستدعى من إنشاء الطلب). */
  public assertMinimumOrder(zoneName: string | null | undefined, branchId: string, subtotalMinor: number): void {
    const name = zoneName?.trim();
    if (!name) return;
    const zone = this.db.query<{ minMinor: number }>(
      `SELECT min_order_minor AS minMinor FROM restaurant_delivery_zones
       WHERE name = ? AND is_active = 1 AND (branch_id = ? OR branch_ids LIKE ?) LIMIT 1`,
      [name, branchId, `%"${branchId}"%`]
    )[0];
    if (zone && zone.minMinor > 0 && subtotalMinor < zone.minMinor) {
      throw new Error(`الحد الأدنى للطلب في منطقة «${name}» هو ${major(zone.minMinor)}، وإجمالي الأصناف ${major(subtotalMinor)}.`);
    }
  }

  // ── Delivery orders ─────────────────────────────────────────────────────

  private DELIVERY_SELECT = `
    SELECT d.id, d.order_id AS orderId, o.order_number AS orderNumber,
           c.name AS customerName, o.delivery_phone AS phone, o.delivery_address AS address,
           dz.name AS zoneName, o.delivery_fee_minor AS deliveryFeeMinor,
           d.driver_name AS driverName, d.driver_phone AS driverPhone,
           d.status, d.proof_note AS proofNote, d.created_at AS createdAt,
           d.driver_id AS driverId, d.eta_at AS etaAt, d.failure_reason AS failureReason,
           COALESCE(d.location_lat, o.delivery_lat) AS locationLat, COALESCE(d.location_lng, o.delivery_lng) AS locationLng,
           (SELECT COALESCE(SUM(ii.quantity * ii.unit_price_minor), 0)
            FROM restaurant_order_items ii WHERE ii.order_id = o.id AND ii.kitchen_status != 'VOID')
           - o.discount_minor + o.service_charge_minor + o.tax_minor + o.delivery_fee_minor AS totalMinor
    FROM restaurant_delivery_orders d
    JOIN restaurant_orders o ON o.id = d.order_id
    JOIN customers c ON c.id = o.customer_id
    LEFT JOIN restaurant_delivery_zones dz ON dz.id = d.zone_id
  `;

  public getDeliveryOrders(status?: RestaurantDeliveryStatus | 'ALL'): RestaurantDeliveryOrder[] {
    const actor = this.requirePermission('restaurant.view');
    const scope = this.branchAccess.sqlScope('o.branch_id', undefined, actor);
    const clauses = [scope.clause];
    const params: unknown[] = [...scope.params];
    if (status && status !== 'ALL') {
      clauses.push('d.status = ?');
      params.push(status);
    }
    return this.db.query<any>(
      `${this.DELIVERY_SELECT} WHERE ${clauses.join(' AND ')}
       ORDER BY CASE d.status WHEN 'NEW' THEN 0 WHEN 'ACCEPTED' THEN 1 WHEN 'PREPARING' THEN 2
         WHEN 'READY' THEN 3 WHEN 'OUT_FOR_DELIVERY' THEN 4 WHEN 'FAILED' THEN 5 ELSE 6 END, d.created_at DESC`,
      params
    ).map((row: any) => ({
      id: row.id, orderId: row.orderId, orderNumber: row.orderNumber,
      customerName: row.customerName, phone: row.phone, address: row.address,
      zoneName: row.zoneName, deliveryFee: major(row.deliveryFeeMinor),
      driverName: row.driverName, driverPhone: row.driverPhone,
      status: row.status, proofNote: row.proofNote, createdAt: row.createdAt,
      total: major(row.totalMinor),
      driverId: row.driverId ?? null, etaAt: row.etaAt ?? null, failureReason: row.failureReason ?? null,
      locationLat: row.locationLat ?? null, locationLng: row.locationLng ?? null,
      items: this.getDeliveryItems(row.orderId),
    }));
  }

  private getDeliveryItems(orderId: string): Array<{ name: string; quantity: number }> {
    return this.db.query<any>(
      `SELECT COALESCE(p.name, i.product_id) AS name, i.quantity AS quantity
       FROM restaurant_order_items i LEFT JOIN products p ON p.id = i.product_id
       WHERE i.order_id = ? AND i.kitchen_status != 'VOID'`, [orderId]
    ).map((r: any) => ({ name: String(r.name), quantity: Number(r.quantity) }));
  }

  public assignDriver(deliveryId: string, driverName: string, driverPhone?: string): void {
    const actor = this.requirePermission('restaurant.delivery.manage');
    const row = this.db.query<{ id: string; status: string; branchId: string }>(
      `SELECT d.id, d.status, o.branch_id AS branchId
       FROM restaurant_delivery_orders d JOIN restaurant_orders o ON o.id = d.order_id
       WHERE d.id = ?`, [deliveryId]
    )[0];
    if (!row) throw new Error('طلب التوصيل غير موجود.');
    this.branchAccess.requireBranchAccess(row.branchId, actor);
    if (!['NEW', 'ACCEPTED', 'PREPARING', 'READY'].includes(row.status)) throw new Error('لا يمكن تعيين سائق لطلب في هذه الحالة.');
    this.db.run(
      `UPDATE restaurant_delivery_orders SET driver_name = ?, driver_phone = ?,
         status = CASE WHEN status = 'NEW' THEN 'ACCEPTED' ELSE status END,
         assigned_at = COALESCE(assigned_at, CURRENT_TIMESTAMP), updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [driverName.trim(), driverPhone?.trim() || null, deliveryId]
    );
  }

  public updateDeliveryStatus(deliveryId: string, status: RestaurantDeliveryStatus, proofNote?: string): void {
    const actor = this.requirePermission('restaurant.delivery.manage');
    const row = this.db.query<{ id: string; status: string; branchId: string }>(
      `SELECT d.id, d.status, o.branch_id AS branchId
       FROM restaurant_delivery_orders d JOIN restaurant_orders o ON o.id = d.order_id
       WHERE d.id = ?`, [deliveryId]
    )[0];
    if (!row) throw new Error('طلب التوصيل غير موجود.');
    this.branchAccess.requireBranchAccess(row.branchId, actor);
    const allowed = DELIVERY_TRANSITIONS[row.status as RestaurantDeliveryStatus] ?? [];
    if (!allowed.includes(status)) {
      throw new Error(`لا يمكن نقل حالة التوصيل من ${row.status} إلى ${status}.`);
    }
    const cur = this.db.query<{ driverId: string | null; driverName: string | null }>(
      `SELECT driver_id AS driverId, driver_name AS driverName FROM restaurant_delivery_orders WHERE id = ?`, [deliveryId])[0];
    if (status === 'OUT_FOR_DELIVERY' && !cur?.driverName) throw new Error('عيّن مندوبًا قبل تسليم الطلب للمندوب.');
    if ((status === 'FAILED' || status === 'CANCELLED') && !proofNote?.trim()) {
      throw new Error(status === 'FAILED' ? 'سبب فشل التسليم مطلوب.' : 'سبب الإلغاء مطلوب.');
    }
    const returning = row.status === 'FAILED' && status === 'NEW'; // إعادة الطلب للمطعم
    this.db.run(
      `UPDATE restaurant_delivery_orders SET status = ?,
         proof_note = CASE WHEN ? IN ('FAILED','CANCELLED') THEN proof_note ELSE COALESCE(?, proof_note) END,
         failure_reason = CASE WHEN ? IN ('FAILED','CANCELLED') THEN ? WHEN ? THEN NULL ELSE failure_reason END,
         driver_id = CASE WHEN ? THEN NULL ELSE driver_id END,
         driver_name = CASE WHEN ? THEN NULL ELSE driver_name END,
         driver_phone = CASE WHEN ? THEN NULL ELSE driver_phone END,
         delivered_at = CASE WHEN ? = 'DELIVERED' THEN CURRENT_TIMESTAMP ELSE delivered_at END,
         updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [status, status, proofNote?.trim() || null, status, proofNote?.trim() || null, returning ? 1 : 0,
        returning ? 1 : 0, returning ? 1 : 0, returning ? 1 : 0, status, deliveryId]
    );
    if (cur?.driverId) this.refreshDriverStatus(cur.driverId);
    // Keep the parent order's kitchen flow in sync for DELIVERY-mode orders.
    if (status === 'PREPARING') {
      this.db.run(
        `UPDATE restaurant_order_items SET kitchen_status = 'PREPARING', updated_at = CURRENT_TIMESTAMP
         WHERE order_id = (SELECT order_id FROM restaurant_delivery_orders WHERE id = ?)
           AND kitchen_status = 'NEW'`,
        [deliveryId]
      );
    }
  }

  /** Create the delivery row when a DELIVERY-mode order is placed. */
  public ensureDeliveryOrder(orderId: string): void {
    const order = this.db.query<{ id: string; serviceMode: string; deliveryZone: string | null }>(
      `SELECT id, service_mode AS serviceMode, delivery_zone AS deliveryZone
       FROM restaurant_orders WHERE id = ?`, [orderId]
    )[0];
    if (!order || order.serviceMode !== 'DELIVERY') return;
    const zone = order.deliveryZone
      ? this.db.query<{ id: string }>(
          `SELECT id FROM restaurant_delivery_zones WHERE name = ? AND is_active = 1 LIMIT 1`,
          [order.deliveryZone]
        )[0]
      : undefined;
    const eta = zone
      ? this.db.query<{ m: number }>(`SELECT eta_minutes AS m FROM restaurant_delivery_zones WHERE id = ?`, [zone.id])[0]?.m
      : undefined;
    const etaAt = new Date(Date.now() + (eta ?? 45) * 60000).toISOString();
    this.db.run(
      `INSERT OR IGNORE INTO restaurant_delivery_orders (id, order_id, zone_id, eta_at)
       VALUES (?, ?, ?, ?)`,
      [`rdo_${uuidv4().replace(/-/g, '').slice(0, 12)}`, orderId, zone?.id ?? null, etaAt]
    );
  }

  // ── Drivers ─────────────────────────────────────────────────────────────

  public getDrivers(): RestaurantDriver[] {
    const actor = this.requirePermission('restaurant.view');
    const scope = this.branchAccess.sqlScope('dr.branch_id', undefined, actor);
    return this.db.query<any>(
      `SELECT dr.id, dr.branch_id AS branchId, dr.name, dr.phone, dr.vehicle, dr.status,
              dr.is_active AS isActive, dr.shift_started_at AS shiftStartedAt,
        (SELECT COUNT(*) FROM restaurant_delivery_orders d
           WHERE (d.driver_id = dr.id OR (d.driver_id IS NULL AND d.driver_name = dr.name))
             AND d.status IN ('ACCEPTED','PREPARING','READY','OUT_FOR_DELIVERY')) AS currentOrders,
        (SELECT COUNT(*) FROM restaurant_delivery_orders d
           WHERE (d.driver_id = dr.id OR (d.driver_id IS NULL AND d.driver_name = dr.name))
             AND d.status = 'DELIVERED') AS completedOrders,
        (SELECT COALESCE(SUM(
            (SELECT COALESCE(SUM(ii.quantity * ii.unit_price_minor), 0) FROM restaurant_order_items ii
              WHERE ii.order_id = o.id AND ii.kitchen_status != 'VOID')
            - o.discount_minor + o.service_charge_minor + o.tax_minor + o.delivery_fee_minor), 0)
           FROM restaurant_delivery_orders d JOIN restaurant_orders o ON o.id = d.order_id
           WHERE (d.driver_id = dr.id OR (d.driver_id IS NULL AND d.driver_name = dr.name))
             AND d.status = 'DELIVERED') AS collectedMinor,
        (SELECT COALESCE(SUM(amount_minor), 0) FROM restaurant_driver_ledger l
           WHERE l.driver_id = dr.id AND l.entry_type = 'CUSTODY') AS custodyMinor,
        (SELECT COALESCE(SUM(amount_minor), 0) FROM restaurant_driver_ledger l
           WHERE l.driver_id = dr.id AND l.entry_type = 'COLLECTION_SETTLEMENT') AS settledMinor
       FROM restaurant_drivers dr
       WHERE ${scope.clause}
       ORDER BY dr.is_active DESC, dr.name`,
      scope.params
    ).map((r: any) => {
      const cashCollected = major(r.collectedMinor);
      const custody = major(r.custodyMinor);
      const cashSettled = major(r.settledMinor);
      return {
        id: r.id, branchId: r.branchId, name: r.name, phone: r.phone ?? null,
        vehicle: r.vehicle, status: r.status, isActive: r.isActive === 1,
        shiftStartedAt: r.shiftStartedAt ?? null,
        currentOrders: Number(r.currentOrders), completedOrders: Number(r.completedOrders),
        cashCollected, custody, cashSettled,
        balance: Math.round((cashCollected + custody - cashSettled) * 100) / 100,
      };
    });
  }

  public saveDriver(input: {
    id?: string; name: string; phone?: string; vehicle?: RestaurantDriverVehicle; isActive?: boolean;
  }): RestaurantDriver {
    const actor = this.requirePermission('restaurant.delivery.manage');
    const name = input.name.trim();
    if (!name) throw new Error('اسم المندوب مطلوب.');
    const vehicle = input.vehicle ?? 'MOTORCYCLE';
    let id = input.id;
    if (id) {
      const row = this.requireDriver(id, actor);
      this.db.run(
        `UPDATE restaurant_drivers SET name = ?, phone = ?, vehicle = ?, is_active = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
        [name, input.phone?.trim() || null, vehicle, input.isActive === false ? 0 : 1, row.id]
      );
    } else {
      id = `rdr_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
      this.db.run(
        `INSERT INTO restaurant_drivers (id, branch_id, name, phone, vehicle) VALUES (?, ?, ?, ?, ?)`,
        [id, this.branchAccess.getDefaultAccessibleBranchId(actor), name, input.phone?.trim() || null, vehicle]
      );
    }
    return this.getDrivers().find((d) => d.id === id)!;
  }

  private requireDriver(id: string, actor: ReturnType<typeof AuthService.requireAuth>) {
    const row = this.db.query<{ id: string; branchId: string; name: string; phone: string | null; status: string }>(
      `SELECT id, branch_id AS branchId, name, phone, status FROM restaurant_drivers WHERE id = ?`, [id])[0];
    if (!row) throw new Error('المندوب غير موجود.');
    this.branchAccess.requireBranchAccess(row.branchId, actor);
    return row;
  }

  /** يبدأ الوردية (متاح) أو ينهيها؛ لا تُنهى الوردية مع وجود طلبات جارية. */
  public setDriverShift(id: string, onShift: boolean): void {
    const actor = this.requirePermission('restaurant.delivery.manage');
    const row = this.requireDriver(id, actor);
    if (!onShift) {
      const active = this.db.query<{ c: number }>(
        `SELECT COUNT(*) AS c FROM restaurant_delivery_orders
         WHERE driver_id = ? AND status IN ('ACCEPTED','PREPARING','READY','OUT_FOR_DELIVERY')`, [row.id])[0]?.c ?? 0;
      if (active > 0) throw new Error('لا يمكن إنهاء الوردية مع وجود طلبات جارية للمندوب.');
    }
    this.db.run(
      `UPDATE restaurant_drivers SET status = ?, shift_started_at = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [onShift ? 'AVAILABLE' : 'OFF_SHIFT', onShift ? new Date().toISOString() : null, row.id]
    );
  }

  /** عهدة نقدية للمندوب، أو تسوية (توريد) للتحصيل النقدي. */
  public addDriverLedgerEntry(id: string, type: 'CUSTODY' | 'COLLECTION_SETTLEMENT', amount: number, notes?: string): void {
    const actor = this.requirePermission('restaurant.delivery.manage');
    const row = this.requireDriver(id, actor);
    if (!(amount > 0)) throw new Error('المبلغ يجب أن يكون أكبر من صفر.');
    if (type === 'COLLECTION_SETTLEMENT') {
      const d = this.getDrivers().find((x) => x.id === row.id);
      if (d && amount > d.balance + 0.001) throw new Error('مبلغ التسوية أكبر من الرصيد في ذمة المندوب.');
    }
    this.db.run(
      `INSERT INTO restaurant_driver_ledger (id, driver_id, entry_type, amount_minor, notes, created_by)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [`rdl_${uuidv4().replace(/-/g, '').slice(0, 12)}`, row.id, type, minor(amount), notes?.trim() || null, actor.id]
    );
  }

  /** تعيين أو تغيير مندوب (قبل التسليم) من قائمة المناديب المسجلين. */
  public assignDriverById(deliveryId: string, driverId: string): void {
    const actor = this.requirePermission('restaurant.delivery.manage');
    const driver = this.requireDriver(driverId, actor);
    const dr = this.db.query<{ isActive: number }>(`SELECT is_active AS isActive FROM restaurant_drivers WHERE id = ?`, [driverId])[0];
    if (!dr?.isActive) throw new Error('المندوب غير نشط.');
    if (driver.status === 'OFF_SHIFT') throw new Error('المندوب خارج الوردية؛ ابدأ ورديته أولًا.');
    const row = this.db.query<{ status: string; branchId: string; prevDriverId: string | null }>(
      `SELECT d.status, o.branch_id AS branchId, d.driver_id AS prevDriverId
       FROM restaurant_delivery_orders d JOIN restaurant_orders o ON o.id = d.order_id WHERE d.id = ?`, [deliveryId])[0];
    if (!row) throw new Error('طلب التوصيل غير موجود.');
    this.branchAccess.requireBranchAccess(row.branchId, actor);
    if (!['NEW', 'ACCEPTED', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY'].includes(row.status)) {
      throw new Error('لا يمكن تعيين أو تغيير المندوب في هذه الحالة.');
    }
    this.db.run(
      `UPDATE restaurant_delivery_orders SET driver_id = ?, driver_name = ?, driver_phone = ?,
         status = CASE WHEN status = 'NEW' THEN 'ACCEPTED' ELSE status END,
         assigned_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [driver.id, driver.name, driver.phone, deliveryId]
    );
    this.refreshDriverStatus(driver.id);
    if (row.prevDriverId && row.prevDriverId !== driver.id) this.refreshDriverStatus(row.prevDriverId);
  }

  private refreshDriverStatus(driverId: string): void {
    const cur = this.db.query<{ status: string }>(`SELECT status FROM restaurant_drivers WHERE id = ?`, [driverId])[0];
    if (!cur || cur.status === 'OFF_SHIFT') return;
    const busy = this.db.query<{ c: number }>(
      `SELECT COUNT(*) AS c FROM restaurant_delivery_orders WHERE driver_id = ? AND status = 'OUT_FOR_DELIVERY'`, [driverId])[0]?.c ?? 0;
    this.db.run(`UPDATE restaurant_drivers SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [busy > 0 ? 'BUSY' : 'AVAILABLE', driverId]);
  }

  // ── Driver settlements ──────────────────────────────────────────────────

  public getDriverSettlements(): RestaurantDriverSettlement[] {
    const actor = this.requirePermission('restaurant.view');
    const scope = this.branchAccess.sqlScope('s.branch_id', undefined, actor);
    return this.db.query<any>(
      `SELECT s.id, s.branch_id AS branchId, s.driver_name AS driverName,
              s.period_from AS periodFrom, s.period_to AS periodTo,
              s.order_count AS orderCount, s.amount_minor AS amountMinor,
              s.method, s.status, s.settled_at AS settledAt, s.notes
       FROM restaurant_driver_settlements s
       WHERE ${scope.clause}
       ORDER BY s.created_at DESC`,
      scope.params
    ).map((row: any) => ({
      id: row.id, branchId: row.branchId, driverName: row.driverName,
      periodFrom: row.periodFrom, periodTo: row.periodTo,
      orderCount: row.orderCount, amount: major(row.amountMinor),
      method: row.method, status: row.status, settledAt: row.settledAt, notes: row.notes,
    }));
  }

  public createDriverSettlement(input: {
    driverName: string; periodFrom: string; periodTo: string;
    method?: 'CASH' | 'TRANSFER'; notes?: string;
  }): RestaurantDriverSettlement {
    const actor = this.requirePermission('restaurant.delivery.manage');
    const branchId = this.branchAccess.getDefaultAccessibleBranchId(actor);
    const scope = this.branchAccess.sqlScope('o.branch_id', branchId, actor);
    const delivered = this.db.query<{ c: number; total: number }>(
      `SELECT COUNT(*) AS c, COALESCE(SUM(o.delivery_fee_minor), 0) AS total
       FROM restaurant_delivery_orders d
       JOIN restaurant_orders o ON o.id = d.order_id
       WHERE d.status = 'DELIVERED' AND d.driver_name = ?
         AND date(d.delivered_at) BETWEEN date(?) AND date(?)
         AND ${scope.clause.replace(/o\.branch_id/g, 'o.branch_id')}`,
      [input.driverName, input.periodFrom, input.periodTo, ...scope.params]
    )[0];
    const id = `rds_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    this.db.run(
      `INSERT INTO restaurant_driver_settlements
        (id, branch_id, driver_name, period_from, period_to, order_count, amount_minor, method, notes, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, branchId, input.driverName.trim(), input.periodFrom, input.periodTo,
        delivered?.c ?? 0, delivered?.total ?? 0, input.method ?? 'CASH',
        input.notes?.trim() || null, actor.id]
    );
    return this.getDriverSettlements().find((s) => s.id === id)!;
  }

  public settleDriverSettlement(id: string): void {
    const actor = this.requirePermission('restaurant.delivery.manage');
    const row = this.db.query<{ id: string; branchId: string; status: string }>(
      `SELECT id, branch_id AS branchId, status FROM restaurant_driver_settlements WHERE id = ?`, [id]
    )[0];
    if (!row) throw new Error('التسوية غير موجودة.');
    this.branchAccess.requireBranchAccess(row.branchId, actor);
    if (row.status === 'SETTLED') throw new Error('التسوية مسددة بالفعل.');
    this.db.run(
      `UPDATE restaurant_driver_settlements SET status = 'SETTLED', settled_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [id]
    );
  }

  // ── External delivery platforms ─────────────────────────────────────────

  public getExternalOrders(status?: RestaurantExternalStatus | 'ALL'): RestaurantExternalOrder[] {
    const actor = this.requirePermission('restaurant.view');
    const scope = this.branchAccess.sqlScope('e.branch_id', undefined, actor);
    const clauses = ['(e.branch_id IS NULL OR ' + scope.clause + ')'];
    const params: unknown[] = scope.params;
    if (status && status !== 'ALL') {
      clauses.push('e.status = ?');
      params.push(status);
    }
    return this.db.query<any>(
      `SELECT e.id, e.platform, e.external_ref AS externalRef, e.branch_id AS branchId,
              e.customer_name AS customerName, e.phone, e.address,
              e.items_json AS itemsJson, e.status, e.restaurant_order_id AS restaurantOrderId,
              e.created_at AS createdAt
       FROM restaurant_external_delivery_orders e
       WHERE ${clauses.join(' AND ')}
       ORDER BY e.created_at DESC LIMIT 300`,
      params
    ).map((row: any) => {
      let itemsSummary: string | null = null;
      try {
        const items = row.itemsJson ? JSON.parse(row.itemsJson) : null;
        if (Array.isArray(items)) {
          itemsSummary = items.map((i: any) => `${i.name ?? i.productName ?? ''} ×${i.quantity ?? i.qty ?? 1}`).join('، ');
        }
      } catch { /* keep null */ }
      return {
        id: row.id, platform: row.platform, externalRef: row.externalRef,
        branchId: row.branchId, customerName: row.customerName, phone: row.phone,
        address: row.address, itemsSummary, status: row.status,
        restaurantOrderId: row.restaurantOrderId, createdAt: row.createdAt,
      };
    });
  }

  public importExternalOrder(input: {
    platform: string; externalRef: string; customerName?: string; phone?: string;
    address?: string; itemsJson?: string; branchId?: string;
  }): RestaurantExternalOrder {
    const actor = this.requirePermission('restaurant.delivery.manage');
    if (!input.platform.trim() || !input.externalRef.trim()) throw new Error('المنصة والمرجع مطلوبان.');
    const branchId = input.branchId ?? this.branchAccess.getDefaultAccessibleBranchId(actor);
    this.branchAccess.requireBranchAccess(branchId, actor);
    const id = `rex_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    this.db.run(
      `INSERT INTO restaurant_external_delivery_orders
        (id, platform, external_ref, branch_id, customer_name, phone, address, items_json, raw_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(platform, external_ref) DO UPDATE SET
         customer_name = excluded.customer_name, phone = excluded.phone,
         address = excluded.address, items_json = excluded.items_json,
         updated_at = CURRENT_TIMESTAMP`,
      [id, input.platform.trim(), input.externalRef.trim(), branchId,
        input.customerName?.trim() || null, input.phone?.trim() || null,
        input.address?.trim() || null, input.itemsJson || null,
        JSON.stringify(input)]
    );
    const row = this.db.query<{ id: string }>(
      `SELECT id FROM restaurant_external_delivery_orders WHERE platform = ? AND external_ref = ?`,
      [input.platform.trim(), input.externalRef.trim()]
    )[0];
    return this.getExternalOrders().find((o) => o.id === row?.id)!;
  }

  public updateExternalStatus(id: string, status: RestaurantExternalStatus, restaurantOrderId?: string): void {
    const actor = this.requirePermission('restaurant.delivery.manage');
    const row = this.db.query<{ id: string; branchId: string | null }>(
      `SELECT id, branch_id AS branchId FROM restaurant_external_delivery_orders WHERE id = ?`, [id]
    )[0];
    if (!row) throw new Error('الطلب الخارجي غير موجود.');
    if (row.branchId) this.branchAccess.requireBranchAccess(row.branchId, actor);
    this.db.run(
      `UPDATE restaurant_external_delivery_orders SET status = ?,
         restaurant_order_id = COALESCE(?, restaurant_order_id), updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [status, restaurantOrderId || null, id]
    );
  }
}
