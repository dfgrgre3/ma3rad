import { v4 as uuidv4 } from 'uuid';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { BranchAccessService } from '../auth/BranchAccessService';
import { ModuleRegistryService } from '../config/ModuleRegistryService';
import { PermissionService } from '../auth/PermissionService';
import { writeAuditLog } from '../security/auditWriter';
// RestaurantService imports this module at module scope; this side only uses it inside
// method bodies, so the cycle is safe at evaluation time.
import { RestaurantService } from './RestaurantService';
import type {
  RestaurantDeliveryOrder,
  RestaurantDeliveryStatus,
  RestaurantDeliveryZone,
  RestaurantDriver,
  RestaurantDriverStatus,
  RestaurantDriverVehicle,
  RestaurantDriverSettlement,
  RestaurantOnlineOrder,
  RestaurantOnlineOrderStatus,
  RestaurantOnlineOrderItem,
} from './types';

/** Great-circle distance in km between two lat/lng points (null-safe via caller). */
export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const r = 6371; const dLat = (lat2 - lat1) * Math.PI / 180; const dLng = (lng2 - lng1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLng / 2) ** 2;
  return Math.round(r * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * 100) / 100;
}
/** Distance-based fee: base fee + per-km beyond the included km. */
export function estimateFee(baseFee: number, feePerKm: number, includedKm: number, distanceKm: number): number {
  return Math.round((baseFee + Math.max(0, distanceKm - Math.max(0, includedKm)) * Math.max(0, feePerKm)) * 100) / 100;
}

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

  private audit(actor: { id: string; fullName?: string }, action: string, recordId: string, values: object = {}) {
    writeAuditLog({
      userId: actor.id,
      userName: actor.fullName,
      action,
      module: 'RESTAURANT',
      recordId,
      newValues: JSON.stringify(values),
      source: 'RESTAURANT',
    });
  }

  private requirePermission(permission: string) {
    ModuleRegistryService.assertModuleEnabled('restaurant');
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, permission);
    return actor;
  }

  /** Accepts any one of the listed permissions; otherwise raises the first one. */
  private requireAny(permissions: string[]) {
    ModuleRegistryService.assertModuleEnabled('restaurant');
    const actor = AuthService.requireAuth();
    if (!permissions.some((p) => PermissionService.can(actor, p))) {
      PermissionService.require(actor, permissions[0]);
    }
    return actor;
  }

  // ── Zones ───────────────────────────────────────────────────────────────

  public getZones(): RestaurantDeliveryZone[] {
    const actor = this.requirePermission('restaurant.view');
    const scope = this.branchAccess.sqlScope('z.branch_id', undefined, actor);
    return this.db.query<any>(
      `SELECT z.id, z.branch_id AS branchId, z.name, z.fee_minor AS feeMinor,
              z.is_active AS isActiveFlag, z.boundaries, z.min_order_minor AS minOrderMinor,
              z.eta_minutes AS etaMinutes, z.branch_ids AS branchIds,
              COALESCE(z.included_km, 0) AS includedKm, COALESCE(z.fee_per_km_minor, 0) AS feePerKmMinor, COALESCE(z.service_radius_km, 0) AS serviceRadiusKm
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
      includedKm: Number(row.includedKm ?? 0), feePerKm: major(row.feePerKmMinor), serviceRadiusKm: Number(row.serviceRadiusKm ?? 0),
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
    includedKm?: number; feePerKm?: number; serviceRadiusKm?: number;
  }): RestaurantDeliveryZone {
    const actor = this.requireAny(['restaurant.delivery.zones.manage', 'restaurant.delivery.manage']);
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
           min_order_minor = ?, eta_minutes = ?, branch_ids = ?, included_km = ?, fee_per_km_minor = ?, service_radius_km = ?, updated_at = ? WHERE id = ?`,
        [name, minor(input.fee ?? 0), input.isActive === false ? 0 : 1, input.boundaries?.trim() || null,
          minor(input.minOrder ?? 0), eta, branchIds, Math.max(0, Number(input.includedKm ?? 0)), minor(Math.max(0, Number(input.feePerKm ?? 0))), Math.max(0, Number(input.serviceRadiusKm ?? 0)), now, input.id]
      );
    } else {
      const id = `rdz_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
      this.db.run(
        `INSERT INTO restaurant_delivery_zones (id, branch_id, name, fee_minor, boundaries, min_order_minor, eta_minutes, branch_ids, included_km, fee_per_km_minor, service_radius_km)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, branchId, name, minor(input.fee ?? 0), input.boundaries?.trim() || null, minor(input.minOrder ?? 0), eta, branchIds, Math.max(0, Number(input.includedKm ?? 0)), minor(Math.max(0, Number(input.feePerKm ?? 0))), Math.max(0, Number(input.serviceRadiusKm ?? 0))]
      );
      resultId = id;
    }
    return this.getZones().find((z) => z.id === resultId)!;
  }

  public deleteZone(id: string): void {
    const actor = this.requireAny(['restaurant.delivery.zones.manage', 'restaurant.delivery.manage']);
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
           d.distance_km AS distanceKm, d.proof_type AS proofType, d.proof_ref AS proofRef, d.tracking_token AS trackingToken, d.platform_name AS platformName, d.driver_location_at AS driverLocationAt,
           d.pickup_code AS pickupCode, d.accepted_at AS acceptedAt, d.out_at AS outAt, d.pickup_verified_at AS pickupVerifiedAt, d.updated_at AS updatedAt,
           (SELECT COALESCE(SUM(ii.quantity * ii.unit_price_minor), 0)
            FROM restaurant_order_items ii WHERE ii.order_id = o.id AND ii.kitchen_status != 'VOID')
           - o.discount_minor + o.service_charge_minor + o.tax_minor + o.delivery_fee_minor AS totalMinor
    FROM restaurant_delivery_orders d
    JOIN restaurant_orders o ON o.id = d.order_id
    JOIN customers c ON c.id = o.customer_id
    LEFT JOIN restaurant_delivery_zones dz ON dz.id = d.zone_id
  `;

  /** Driver record linked to the acting user by its stable account id. */
  private driverForActor(actor: ReturnType<typeof AuthService.requireAuth>): { id: string; name: string } | null {
    const branchId = this.branchAccess.getDefaultAccessibleBranchId(actor);
    return this.db.query<{ id: string; name: string }>(
      `SELECT id, name FROM restaurant_drivers WHERE branch_id = ? AND user_id = ? LIMIT 1`,
      [branchId, actor.id]
    )[0] ?? null;
  }

  public getDeliveryOrders(status?: RestaurantDeliveryStatus | 'ALL'): RestaurantDeliveryOrder[] {
    const actor = this.requireAny(['restaurant.view', 'restaurant.driver.own_orders.view']);
    const scope = this.branchAccess.sqlScope('o.branch_id', undefined, actor);
    const clauses = [scope.clause];
    const params: unknown[] = [...scope.params];
    // A driver whose only grant is own_orders.view sees strictly their own orders.
    // Managers (delivery.manage) keep the full branch scope.
    if (!PermissionService.can(actor, 'restaurant.delivery.manage') && PermissionService.can(actor, 'restaurant.driver.own_orders.view')) {
      const driver = this.driverForActor(actor);
      if (!driver) return [];
      clauses.push('d.driver_id = ?');
      params.push(driver.id);
    }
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
      distanceKm: row.distanceKm == null ? null : Number(row.distanceKm),
      proofType: row.proofType ?? null, proofRef: row.proofRef ?? null, trackingToken: row.trackingToken ?? null,
      platformName: row.platformName ?? null, driverLocationAt: row.driverLocationAt ?? null,
      pickupCode: row.pickupCode ?? null, acceptedAt: row.acceptedAt ?? null, outAt: row.outAt ?? null, pickupVerifiedAt: row.pickupVerifiedAt ?? null, updatedAt: row.updatedAt ?? null,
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
    const actor = this.requireAny(['restaurant.delivery.assign', 'restaurant.delivery.manage']);
    const row = this.db.query<{ id: string; status: string; branchId: string }>(
      `SELECT d.id, d.status, o.branch_id AS branchId
       FROM restaurant_delivery_orders d JOIN restaurant_orders o ON o.id = d.order_id
       WHERE d.id = ?`, [deliveryId]
    )[0];
    if (!row) throw new Error('طلب التوصيل غير موجود.');
    this.branchAccess.requireBranchAccess(row.branchId, actor);
    if (!['NEW', 'ACCEPTED', 'PREPARING', 'READY'].includes(row.status)) throw new Error('لا يمكن تعيين سائق لطلب في هذه الحالة.');
    const driver = this.db.query<{ id: string; name: string }>(
      driverName.trim().startsWith('rdr_')
        ? `SELECT id, name FROM restaurant_drivers WHERE id = ? AND branch_id = ? AND is_active = 1 LIMIT 1`
        : `SELECT id, name FROM restaurant_drivers WHERE branch_id = ? AND name = ? AND is_active = 1
           AND (SELECT COUNT(*) FROM restaurant_drivers duplicate
                WHERE duplicate.branch_id = restaurant_drivers.branch_id
                  AND duplicate.name = restaurant_drivers.name
                  AND duplicate.is_active = 1) = 1
           LIMIT 1`,
      driverName.trim().startsWith('rdr_')
        ? [driverName.trim(), row.branchId]
        : [row.branchId, driverName.trim()]
    )[0];
    if (!driver) throw new Error('المندوب غير موجود أو غير نشط.');
    if (!driverName.trim().startsWith('rdr_') && driverName.trim() !== driver.name) {
      throw new Error('تعذر تحديد مندوب واحد بالاسم؛ استخدم معرف المندوب.');
    }
    this.db.run(
      `UPDATE restaurant_delivery_orders SET driver_id = ?, driver_name = ?, driver_phone = ?,
         status = CASE WHEN status = 'NEW' THEN 'ACCEPTED' ELSE status END,
         assigned_at = COALESCE(assigned_at, CURRENT_TIMESTAMP), updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [driver.id, driver.name, driverPhone?.trim() || null, deliveryId]
    );
    this.audit(actor, 'تعيين مندوب لطلب توصيل', deliveryId, { driverId: driver.id, driverName: driver.name });
  }

  public async updateDeliveryStatus(deliveryId: string, status: RestaurantDeliveryStatus, proofNote?: string, proof?: { type?: string; ref?: string }): Promise<void> {
    ModuleRegistryService.assertModuleEnabled('restaurant');
    const actor = AuthService.requireAuth();
    const isManager = PermissionService.can(actor, 'restaurant.delivery.manage');
    const isDriver = !isManager && PermissionService.can(actor, 'restaurant.driver.own_orders.update');
    if (!isManager && !isDriver) {
      PermissionService.require(actor, 'restaurant.delivery.manage');
    }
    const row = (await this.db.queryAsync<{ id: string; status: string; branchId: string; driverId: string | null; driverName: string | null }>(
      `SELECT d.id, d.status, o.branch_id AS branchId, d.driver_id AS driverId, d.driver_name AS driverName
       FROM restaurant_delivery_orders d JOIN restaurant_orders o ON o.id = d.order_id
       WHERE d.id = ?`, [deliveryId]
    ))[0];
    if (!row) throw new Error('طلب التوصيل غير موجود.');
    this.branchAccess.requireBranchAccess(row.branchId, actor);
    if (isDriver) {
      const driver = (await this.db.queryAsync<{ id: string; name: string }>(
        `SELECT id, name FROM restaurant_drivers WHERE branch_id = ? AND user_id = ?`,
        [row.branchId, actor.id]
      ))[0];
      if (!driver || row.driverId !== driver.id) {
        throw new Error('يمكن للسائق تحديث حالة طلباته المسندة إليه فقط.');
      }
      if ((status === 'DELIVERED' || status === 'FAILED') && !PermissionService.can(actor, 'restaurant.driver.own_orders.proof')) {
        throw new Error('صلاحية إثبات التسليم مطلوبة لتسجيل التسليم أو الفشل.');
      }
    }
    const allowed = DELIVERY_TRANSITIONS[row.status as RestaurantDeliveryStatus] ?? [];
    if (!allowed.includes(status)) {
      throw new Error(`لا يمكن نقل حالة التوصيل من ${row.status} إلى ${status}.`);
    }
    const cur = (await this.db.queryAsync<{ driverId: string | null; driverName: string | null }>(
      `SELECT driver_id AS driverId, driver_name AS driverName FROM restaurant_delivery_orders WHERE id = ?`, [deliveryId]))[0];
    if (status === 'OUT_FOR_DELIVERY' && !cur?.driverName) throw new Error('عيّن مندوبًا قبل تسليم الطلب للمندوب.');
    if ((status === 'FAILED' || status === 'CANCELLED') && !proofNote?.trim()) {
      throw new Error(status === 'FAILED' ? 'سبب فشل التسليم مطلوب.' : 'سبب الإلغاء مطلوب.');
    }
    if (status === 'DELIVERED' && !proofNote?.trim() && !proof?.ref?.trim()) {
      throw new Error('إثبات التسليم مطلوب (اسم المستلم/توقيع/صورة/رمز تحقق).');
    }
    const returning = row.status === 'FAILED' && status === 'NEW'; // إعادة الطلب للمطعم
    const fromStatus = row.status;
    // Atomic CAS: re-read, transition-check and write (status + immutable event) in ONE transaction.
    // WHERE id=? AND status=<previous> makes a concurrent dispatcher/driver update lose safely.
    await this.db.executeDurableTransaction((tx) => {
      const curRow = tx.query<{ status: string; driverName: string | null }>(
        `SELECT status, driver_name AS driverName FROM restaurant_delivery_orders WHERE id = ?`, [deliveryId])[0];
      if (!curRow) throw new Error('طلب التوصيل غير موجود.');
      if (curRow.status !== fromStatus) {
        throw new Error(`تعارض في تحديث حالة التوصيل: تغيّرت الحالة من ${fromStatus} إلى ${curRow.status} أثناء التنفيذ. أعد المحاولة.`);
      }
      if (!(DELIVERY_TRANSITIONS[curRow.status as RestaurantDeliveryStatus] ?? []).includes(status)) {
        throw new Error(`لا يمكن نقل حالة التوصيل من ${curRow.status} إلى ${status}.`);
      }
      if (status === 'OUT_FOR_DELIVERY' && !curRow.driverName) throw new Error('عيّن مندوبًا قبل تسليم الطلب للمندوب.');
      tx.run(
        `UPDATE restaurant_delivery_orders SET status = ?,
           proof_note = CASE WHEN ? IN ('FAILED','CANCELLED') THEN proof_note ELSE COALESCE(?, proof_note) END,
           failure_reason = CASE WHEN ? IN ('FAILED','CANCELLED') THEN ? WHEN ? THEN NULL ELSE failure_reason END,
           driver_id = CASE WHEN ? THEN NULL ELSE driver_id END,
           driver_name = CASE WHEN ? THEN NULL ELSE driver_name END,
           driver_phone = CASE WHEN ? THEN NULL ELSE driver_phone END,
           delivered_at = CASE WHEN ? = 'DELIVERED' THEN CURRENT_TIMESTAMP ELSE delivered_at END,
           proof_type = CASE WHEN ? = 'DELIVERED' THEN COALESCE(?, proof_type) ELSE proof_type END,
           proof_ref = CASE WHEN ? = 'DELIVERED' THEN COALESCE(?, proof_note) ELSE proof_ref END,
           accepted_at = CASE WHEN ? = 'ACCEPTED' THEN CURRENT_TIMESTAMP ELSE accepted_at END,
           preparing_at = CASE WHEN ? = 'PREPARING' THEN CURRENT_TIMESTAMP ELSE preparing_at END,
           ready_at = CASE WHEN ? = 'READY' THEN CURRENT_TIMESTAMP ELSE ready_at END,
           out_at = CASE WHEN ? = 'OUT_FOR_DELIVERY' THEN CURRENT_TIMESTAMP ELSE out_at END,
           failed_at = CASE WHEN ? = 'FAILED' THEN CURRENT_TIMESTAMP ELSE failed_at END,
           cancelled_at = CASE WHEN ? = 'CANCELLED' THEN CURRENT_TIMESTAMP ELSE cancelled_at END,
           updated_at = CURRENT_TIMESTAMP
         WHERE id = ? AND status = ?`,
        [status, status, proofNote?.trim() || null, status, proofNote?.trim() || null, returning ? 1 : 0,
          returning ? 1 : 0, returning ? 1 : 0, returning ? 1 : 0, status, status, proof?.type?.trim() || null, status, proof?.ref?.trim() || null, status, status, status, status, status, status, deliveryId, fromStatus]
      );
      const after = tx.query<{ status: string }>(`SELECT status FROM restaurant_delivery_orders WHERE id = ?`, [deliveryId])[0];
      if (!after || after.status !== status) {
        throw new Error('تعارض في تحديث حالة التوصيل (CAS لم يطابق الحالة السابقة). أعد المحاولة.');
      }
      tx.run(
        `INSERT INTO restaurant_delivery_status_events (id, delivery_id, from_status, to_status, actor_id, actor_name, reason, proof_type, proof_ref)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [`rde_${uuidv4().replace(/-/g, '').slice(0, 12)}`, deliveryId, fromStatus, status, actor.id, (actor as any).fullName ?? null,
          proofNote?.trim() || null, proof?.type?.trim() || null, proof?.ref?.trim() || proofNote?.trim() || null]
      );
    });
    if (cur?.driverId) this.refreshDriverStatus(cur.driverId);
    // Keep the parent order's kitchen flow in sync for DELIVERY-mode orders: the
    // transition, its history and the recipe/production link run inside
    // startDeliveryOrderPreparation instead of a raw status write.
    if (status === 'PREPARING') {
      const orderId = (await this.db.queryAsync<{ orderId: string }>(
        `SELECT order_id AS orderId FROM restaurant_delivery_orders WHERE id = ?`, [deliveryId]
      ))[0]?.orderId;
      if (orderId && (isManager || PermissionService.can(actor, 'restaurant.kitchen.manage'))) {
        await new RestaurantService().startDeliveryOrderPreparation(orderId);
      }
    }
    this.audit(actor, 'تغيير حالة طلب توصيل', deliveryId, {
      from: row.status,
      to: status,
      proofType: proof?.type ?? null,
      proofNote: proofNote?.trim() || null,
    });
  }

  /** Create the delivery row when a DELIVERY-mode order is placed. */
  public ensureDeliveryOrder(orderId: string): void {
    const order = this.db.query<{ id: string; serviceMode: string; deliveryZone: string | null; deliveryAddress: string | null }>(
      `SELECT id, service_mode AS serviceMode, delivery_zone AS deliveryZone, delivery_address AS deliveryAddress
       FROM restaurant_orders WHERE id = ?`, [orderId]
    )[0];
    if (!order) return;
    // Catering orders only enter dispatch when they carry a delivery address.
    if (order.serviceMode !== 'DELIVERY' && !(order.serviceMode === 'CATERING' && order.deliveryAddress?.trim())) return;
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
    const deliveryId = `rdo_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    this.db.executeTransaction((tx) => {
      tx.run(
        `INSERT OR IGNORE INTO restaurant_delivery_orders (id, order_id, zone_id, eta_at, tracking_token, pickup_code)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [deliveryId, orderId, zone?.id ?? null, etaAt, uuidv4().replace(/-/g, '').slice(0, 10), uuidv4().replace(/-/g, '').slice(0, 6).toUpperCase()]
      );
      const exists = tx.query<{ id: string }>(`SELECT id FROM restaurant_delivery_orders WHERE id = ?`, [deliveryId])[0];
      if (exists) {
        tx.run(`INSERT OR IGNORE INTO restaurant_delivery_status_events (id, delivery_id, from_status, to_status) VALUES (?, ?, NULL, 'NEW')`,
          [`rde_${uuidv4().replace(/-/g, '').slice(0, 12)}`, deliveryId]);
      }
    });
    // Record branch→customer distance when coordinates exist (for fee audit & tracking).
    try {
      const coords = this.db.query<{ blat: number | null; blng: number | null; clat: number | null; clng: number | null }>(
        `SELECT b.lat AS blat, b.lng AS blng, o.delivery_lat AS clat, o.delivery_lng AS clng
         FROM restaurant_orders o LEFT JOIN branches b ON b.id = o.branch_id WHERE o.id = ?`, [orderId])[0];
      if (coords?.blat != null && coords?.clat != null && coords?.blng != null && coords?.clng != null) {
        const dist = haversineKm(Number(coords.blat), Number(coords.blng), Number(coords.clat), Number(coords.clng));
        this.db.run(`UPDATE restaurant_delivery_orders SET distance_km = ? WHERE order_id = ? AND distance_km IS NULL`, [dist, orderId]);
      }
    } catch { /* coords optional */ }
  }

  /** Fee/ETA estimate for a customer location in a zone; enforces the zone service radius. */
  public estimateForLocation(zoneId: string, branchId: string, lat: number, lng: number): { distanceKm: number | null; fee: number; etaMinutes: number; withinRadius: boolean } {
    this.requirePermission('restaurant.view');
    const zone = this.getZones().find((z) => z.id === zoneId);
    if (!zone) throw new Error('المنطقة غير موجودة.');
    let distanceKm: number | null = null; let withinRadius = true;
    try {
      const b = this.db.query<{ lat: number | null; lng: number | null }>(`SELECT lat, lng FROM branches WHERE id = ?`, [branchId])[0];
      if (b?.lat != null && b?.lng != null && Number.isFinite(lat) && Number.isFinite(lng)) distanceKm = haversineKm(Number(b.lat), Number(b.lng), lat, lng);
    } catch { /* coords optional */ }
    if (distanceKm != null && zone.serviceRadiusKm > 0) withinRadius = distanceKm <= zone.serviceRadiusKm;
    return { distanceKm, fee: distanceKm == null ? zone.fee : estimateFee(zone.fee, zone.feePerKm, zone.includedKm, distanceKm), etaMinutes: zone.etaMinutes, withinRadius };
  }

  /** Branches sorted by distance to a location (nearest suitable branch first). */
  public suggestNearestBranch(lat: number, lng: number): Array<{ branchId: string; branchName: string; distanceKm: number }> {
    this.requirePermission('restaurant.view');
    try {
      return this.db.query<{ id: string; name: string; lat: number; lng: number }>(`SELECT id, name, lat, lng FROM branches WHERE lat IS NOT NULL AND lng IS NOT NULL AND id IN (SELECT DISTINCT branch_id FROM restaurant_delivery_zones WHERE is_active = 1)`)
        .map((b) => ({ branchId: b.id, branchName: b.name, distanceKm: haversineKm(Number(b.lat), Number(b.lng), lat, lng) }))
        .sort((a, b2) => a.distanceKm - b2.distanceKm);
    } catch { return []; }
  }

  /** Driver reports live GPS position on an order assigned to them. */
  public updateDriverLocation(deliveryId: string, lat: number, lng: number): void {
    const actor = AuthService.requireAuth();
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) throw new Error('إحداثيات غير صالحة.');
    const row = this.db.query<{ branchId: string; driverId: string | null }>(`SELECT o.branch_id AS branchId, d.driver_id AS driverId FROM restaurant_delivery_orders d JOIN restaurant_orders o ON o.id = d.order_id WHERE d.id = ?`, [deliveryId])[0];
    if (!row) throw new Error('طلب التوصيل غير موجود.');
    this.branchAccess.requireBranchAccess(row.branchId, actor);
    const isManager = PermissionService.can(actor, 'restaurant.delivery.manage');
    if (!isManager) {
      const driver = this.driverForActor(actor);
      if (!driver || row.driverId !== driver.id) throw new Error('يمكن للسائق تحديث موقعه على طلباته المسندة إليه فقط.');
    }
    this.db.run(`UPDATE restaurant_delivery_orders SET location_lat = ?, location_lng = ?, driver_location_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [lat, lng, deliveryId]);
  }

  /** Customer tracking view (by opaque token or delivery id): status journey, ETA, driver, proof, distance. */
  public getTrackingInfo(tokenOrId: string): { orderNumber: string; status: string; etaAt: string | null; driverName: string | null; distanceKm: number | null; customerLat: number | null; customerLng: number | null; driverLat: number | null; driverLng: number | null; proofType: string | null; failureReason: string | null; journey: Array<{ status: string; at: string | null }> } | null {
    const actor = this.requirePermission('restaurant.view');
    const row = this.db.query<any>(`SELECT d.*, o.order_number AS orderNumber, o.delivery_lat AS custLat, o.delivery_lng AS custLng, o.branch_id AS branchId FROM restaurant_delivery_orders d JOIN restaurant_orders o ON o.id = d.order_id WHERE d.tracking_token = ? OR d.id = ? OR o.order_number = ?`, [tokenOrId, tokenOrId, tokenOrId])[0];
    if (!row) return null;
    if (row.branchId) this.branchAccess.requireBranchAccess(row.branchId, actor);
    else if (this.branchAccess.getAccessibleBranchIds(actor) !== null) throw new Error('طلب التوصيل غير مرتبط بفرع.');
    const events = this.getStatusEventsInternal(row.id);
    const firstAt = (s: string) => events.filter((e) => e.toStatus === s && e.at).sort((a, b) => String(a.at).localeCompare(String(b.at)))[0]?.at ?? null;
    const fallbackAt: Record<string, string | null> = {
      NEW: row.created_at ?? null, ACCEPTED: row.accepted_at ?? null, PREPARING: row.preparing_at ?? null,
      READY: row.ready_at ?? null, OUT_FOR_DELIVERY: row.out_at ?? null, DELIVERED: row.delivered_at ?? null,
      FAILED: row.failed_at ?? null, CANCELLED: row.cancelled_at ?? null,
    };
    const order: RestaurantDeliveryStatus[] = ['NEW', 'ACCEPTED', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY', 'DELIVERED'];
    const journey: Array<{ status: string; at: string | null }> = order.map((s) => ({ status: s as string, at: fallbackAt[s] ?? firstAt(s) ?? null }));
    for (const e of events) {
      if (!journey.some((j) => j.status === e.toStatus)) journey.push({ status: e.toStatus, at: e.at });
    }
    if (!journey.some((j) => j.status === row.status)) journey.push({ status: row.status, at: row.updated_at ?? null });
    return {
      orderNumber: row.orderNumber, status: row.status, etaAt: row.eta_at ?? null, driverName: row.driver_name ?? null,
      distanceKm: row.distance_km == null ? null : Number(row.distance_km),
      customerLat: row.custLat ?? null, customerLng: row.custLng ?? null,
      driverLat: row.location_lat ?? null, driverLng: row.location_lng ?? null,
      proofType: row.proof_type ?? null, failureReason: row.failure_reason ?? null, journey,
    };
  }

  /** Delivery cost/profitability: fees collected vs external platform name breakdown + failure rate. */
  public getDeliveryProfitability(): { orders: number; delivered: number; failed: number; failureRatePct: number; feesCollected: number; byPlatform: Array<{ platform: string; orders: number; fees: number }> } {
    const actor = this.requirePermission('restaurant.view');
    const scope = this.branchAccess.getAccessibleBranchIds(actor) === null
      ? { clause: '1 = 1', params: [] as string[] }
      : this.branchAccess.sqlScope('o.branch_id', undefined, actor);
    const rows = this.db.query<any>(`SELECT d.status, COALESCE(d.platform_name, 'داخلي') AS platform, COUNT(*) AS n, COALESCE(SUM(o.delivery_fee_minor), 0) AS feeMinor FROM restaurant_delivery_orders d JOIN restaurant_orders o ON o.id = d.order_id WHERE ${scope.clause} GROUP BY d.status, platform`, [...scope.params]);
    let orders = 0, delivered = 0, failed = 0, feesCollected = 0;
    const byPlatform = new Map<string, { platform: string; orders: number; fees: number }>();
    for (const r of rows) {
      const n = Number(r.n) || 0; orders += n;
      if (r.status === 'DELIVERED') delivered += n;
      if (r.status === 'FAILED') failed += n;
      const fees = major(r.feeMinor); feesCollected += fees;
      const cur = byPlatform.get(r.platform) ?? { platform: r.platform, orders: 0, fees: 0 };
      cur.orders += n; cur.fees = Math.round((cur.fees + fees) * 100) / 100; byPlatform.set(r.platform, cur);
    }
    return { orders, delivered, failed, failureRatePct: orders ? Math.round((failed / orders) * 10000) / 100 : 0, feesCollected: Math.round(feesCollected * 100) / 100, byPlatform: [...byPlatform.values()] };
  }

  /** Live operational analytics snapshot for delivery and dispatch dashboards. */
  public getDeliveryOperationsSnapshot(): {
    score: number;
    total: number;
    delivered: number;
    failed: number;
    failureRatePct: number;
    feesCollected: number;
  } {
    const report = this.getDeliveryProfitability();
    const score = report.orders
      ? Math.round((report.delivered / report.orders) * 1000) / 10
      : 100;
    return {
      score,
      total: report.orders,
      delivered: report.delivered,
      failed: report.failed,
      failureRatePct: report.failureRatePct,
      feesCollected: report.feesCollected,
    };
  }

  /** Best available driver for an order: on shift, under capacity, least loaded (nearest last-known location breaks ties). */
  public suggestBestDriver(deliveryId: string): RestaurantDriver | null {
    this.requireAny(['restaurant.delivery.assign', 'restaurant.delivery.manage']);
    const order = this.getDeliveryOrders('ALL').find((o) => o.id === deliveryId);
    if (!order) throw new Error('طلب التوصيل غير موجود.');
    const candidates = this.getDrivers().filter((d) => d.isActive && d.status !== 'OFF_SHIFT' && (d.maxOrdersPerShift <= 0 || d.currentOrders < d.maxOrdersPerShift));
    if (!candidates.length) return null;
    const lastLoc = new Map<string, { lat: number; lng: number }>();
    for (const o of this.getDeliveryOrders('OUT_FOR_DELIVERY')) if (o.driverId && o.locationLat != null && o.locationLng != null) lastLoc.set(o.driverId, { lat: o.locationLat, lng: o.locationLng });
    const dist = (d: RestaurantDriver) => {
      const loc = lastLoc.get(d.id);
      return loc && order.locationLat != null && order.locationLng != null ? haversineKm(loc.lat, loc.lng, order.locationLat, order.locationLng) : 9999;
    };
    return [...candidates].sort((a, b) => (a.currentOrders - b.currentOrders) || (dist(a) - dist(b)))[0] ?? null;
  }

  /** Automatic assignment to the best available driver (respects capacity). */
  public autoAssign(deliveryId: string): RestaurantDriver {
    const best = this.suggestBestDriver(deliveryId);
    if (!best) throw new Error('لا يوجد مندوب متاح ضمن سعته الحالية في الوردية.');
    this.assignDriverById(deliveryId, best.id);
    return best;
  }

  /** Nearest-neighbour route suggestion for a driver's active orders (by customer coordinates). */
  public suggestRoute(driverId: string): Array<{ deliveryId: string; orderNumber: string; legKm: number | null }> {
    this.requireAny(['restaurant.delivery.assign', 'restaurant.delivery.manage', 'restaurant.drivers.manage']);
    const mine = this.getDeliveryOrders('ALL').filter((o) => o.driverId === driverId && ['ACCEPTED', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY'].includes(o.status) && o.locationLat != null && o.locationLng != null);
    const remaining = [...mine]; const out: Array<{ deliveryId: string; orderNumber: string; legKm: number | null }> = [];
    let from: { lat: number; lng: number } | null = null;
    const start = this.getDeliveryOrders('OUT_FOR_DELIVERY').find((o) => o.driverId === driverId && o.locationLat != null);
    if (start) from = { lat: start.locationLat!, lng: start.locationLng! };
    while (remaining.length) {
      let bestIdx = 0; let bestDist = Infinity;
      remaining.forEach((o, i) => {
        const d = from ? haversineKm(from.lat, from.lng, o.locationLat!, o.locationLng!) : (o.distanceKm ?? 0);
        if (d < bestDist) { bestDist = d; bestIdx = i; }
      });
      const [pick] = remaining.splice(bestIdx, 1);
      out.push({ deliveryId: pick.id, orderNumber: pick.orderNumber, legKm: from ? Math.round(bestDist * 100) / 100 : pick.distanceKm });
      from = { lat: pick.locationLat!, lng: pick.locationLng! };
    }
    return out;
  }

  private getStatusEventsInternal(deliveryId: string): Array<{ fromStatus: string | null; toStatus: string; actorId: string | null; actorName: string | null; reason: string | null; at: string }> {
    try {
      return this.db.query<any>(
        `SELECT from_status AS fromStatus, to_status AS toStatus, actor_id AS actorId, actor_name AS actorName, reason, created_at AS at
         FROM restaurant_delivery_status_events WHERE delivery_id = ? ORDER BY rowid ASC`, [deliveryId]
      );
    } catch { return []; }
  }

  /** Immutable transition ledger for one delivery (who moved it, from→to, when, why). */
  public getStatusEvents(deliveryId: string): Array<{ fromStatus: string | null; toStatus: string; actorId: string | null; actorName: string | null; reason: string | null; at: string }> {
    const actor = this.requireAny(['restaurant.view', 'restaurant.delivery.manage', 'restaurant.driver.own_orders.view']);
    const row = this.db.query<{ branchId: string; driverId: string | null }>(
      `SELECT o.branch_id AS branchId, d.driver_id AS driverId FROM restaurant_delivery_orders d JOIN restaurant_orders o ON o.id = d.order_id WHERE d.id = ?`, [deliveryId])[0];
    if (!row) throw new Error('طلب التوصيل غير موجود.');
    this.branchAccess.requireBranchAccess(row.branchId, actor);
    if (!PermissionService.can(actor, 'restaurant.delivery.manage') && PermissionService.can(actor, 'restaurant.driver.own_orders.view')) {
      const driver = this.driverForActor(actor);
      if (!driver || row.driverId !== driver.id) throw new Error('يمكن للسائق عرض أحداث طلباته المسندة إليه فقط.');
    }
    return this.getStatusEventsInternal(deliveryId);
  }

  /** Driver confirms order pickup by code (entered or scanned QR payload = pickup code). Only READY orders can be picked up. */
  public confirmPickup(deliveryId: string, code: string): void {
    const actor = AuthService.requireAuth();
    const row = this.db.query<{ pickupCode: string | null; driverId: string | null; branchId: string; status: string }>(
      `SELECT d.pickup_code AS pickupCode, d.driver_id AS driverId, o.branch_id AS branchId, d.status FROM restaurant_delivery_orders d JOIN restaurant_orders o ON o.id = d.order_id WHERE d.id = ?`, [deliveryId])[0];
    if (!row) throw new Error('طلب التوصيل غير موجود.');
    this.branchAccess.requireBranchAccess(row.branchId, actor);
    if (!PermissionService.can(actor, 'restaurant.delivery.manage')) {
      const driver = this.driverForActor(actor);
      if (!driver || row.driverId !== driver.id) throw new Error('يمكن تأكيد الاستلام لسائق الطلب فقط.');
    }
    if (!row.pickupCode || row.pickupCode.toUpperCase() !== code.trim().toUpperCase()) throw new Error('رمز الاستلام غير صحيح.');
    if (row.status !== 'READY') throw new Error('لا يمكن تأكيد الاستلام إلا عندما يكون الطلب جاهزًا (READY).');
    this.db.executeTransaction((tx) => {
      const cur = tx.query<{ status: string }>(`SELECT status FROM restaurant_delivery_orders WHERE id = ?`, [deliveryId])[0];
      if (!cur || cur.status !== 'READY') throw new Error('لا يمكن تأكيد الاستلام إلا عندما يكون الطلب جاهزًا (READY).');
      tx.run(`UPDATE restaurant_delivery_orders SET pickup_verified_at = CURRENT_TIMESTAMP, pickup_verified_by = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'READY'`, [actor.id, deliveryId]);
      const after = tx.query<{ status: string }>(`SELECT status FROM restaurant_delivery_orders WHERE id = ?`, [deliveryId])[0];
      if (!after || after.status !== 'READY') throw new Error('تعارض في تأكيد الاستلام. أعد المحاولة.');
    });
    this.audit(actor, 'تأكيد استلام طلب التوصيل بالرمز', deliveryId, { status: row.status });
  }

  /** Driver performance: deliveries, failures, on-time rate, avg cycle minutes, fees & commission due. */
  public getDriverPerformance(driverId: string, from?: string, to?: string): { delivered: number; failed: number; onTimePct: number | null; avgCycleMinutes: number | null; feesCollected: number; commissionDue: number; failureReasons: Array<{ reason: string; count: number }> } {
    this.requireAny(['restaurant.delivery.manage', 'restaurant.drivers.manage', 'restaurant.delivery.settle']);
    const driver = this.getDrivers().find((d) => d.id === driverId);
    if (!driver) throw new Error('المندوب غير موجود.');
    const rows = this.db.query<any>(`SELECT d.status, d.failure_reason AS failureReason, d.eta_at AS etaAt, d.delivered_at AS deliveredAt, d.created_at AS createdAt,
        (SELECT delivery_fee_minor FROM restaurant_orders o WHERE o.id = d.order_id) AS feeMinor
      FROM restaurant_delivery_orders d WHERE d.driver_id = ? ${from ? 'AND date(d.created_at) >= date(?)' : ''} ${to ? 'AND date(d.created_at) <= date(?)' : ''}`, [driverId, ...(from ? [from] : []), ...(to ? [to] : [])]);
    const deliveredRows = rows.filter((r: any) => r.status === 'DELIVERED');
    const onTime = deliveredRows.filter((r: any) => r.etaAt && r.deliveredAt && new Date(r.deliveredAt) <= new Date(r.etaAt)).length;
    const cycles = deliveredRows.map((r: any) => (new Date(r.deliveredAt).getTime() - new Date(r.createdAt).getTime()) / 60000).filter((v: number) => Number.isFinite(v));
    const reasons = new Map<string, number>();
    for (const r of rows.filter((x: any) => x.status === 'FAILED')) reasons.set(r.failureReason || 'بدون سبب', (reasons.get(r.failureReason || 'بدون سبب') ?? 0) + 1);
    const feesCollected = Math.round(deliveredRows.reduce((s: number, r: any) => s + major(r.feeMinor), 0) * 100) / 100;
    return {
      delivered: deliveredRows.length, failed: rows.filter((r: any) => r.status === 'FAILED').length,
      onTimePct: deliveredRows.length ? Math.round((onTime / deliveredRows.length) * 10000) / 100 : null,
      avgCycleMinutes: cycles.length ? Math.round((cycles.reduce((a: number, b: number) => a + b, 0) / cycles.length) * 10) / 10 : null,
      feesCollected, commissionDue: Math.round(deliveredRows.length * driver.commissionPerDelivery * 100) / 100,
      failureReasons: [...reasons.entries()].map(([reason, count]) => ({ reason, count })),
    };
  }

  // ── Drivers ─────────────────────────────────────────────────────────────

  public getDrivers(): RestaurantDriver[] {
    const actor = this.requireAny([
      'restaurant.drivers.manage', 'restaurant.delivery.assign',
      'restaurant.delivery.settle', 'restaurant.delivery.manage',
    ]);
    const scope = this.branchAccess.sqlScope('dr.branch_id', undefined, actor);
    return this.db.query<any>(
      `SELECT dr.id, dr.branch_id AS branchId, dr.user_id AS userId, dr.name, dr.phone, dr.vehicle, dr.status,
              dr.is_active AS isActive, dr.shift_started_at AS shiftStartedAt,
              COALESCE(dr.max_orders_per_shift, 0) AS maxOrdersPerShift, COALESCE(dr.commission_per_delivery_minor, 0) AS commissionMinor,
        (SELECT COUNT(*) FROM restaurant_delivery_orders d
           WHERE d.driver_id = dr.id
             AND d.status IN ('ACCEPTED','PREPARING','READY','OUT_FOR_DELIVERY')) AS currentOrders,
        (SELECT COUNT(*) FROM restaurant_delivery_orders d
           WHERE d.driver_id = dr.id
             AND d.status = 'DELIVERED') AS completedOrders,
        (SELECT COALESCE(SUM(
            (SELECT COALESCE(SUM(ii.quantity * ii.unit_price_minor), 0) FROM restaurant_order_items ii
              WHERE ii.order_id = o.id AND ii.kitchen_status != 'VOID')
            - o.discount_minor + o.service_charge_minor + o.tax_minor + o.delivery_fee_minor), 0)
           FROM restaurant_delivery_orders d JOIN restaurant_orders o ON o.id = d.order_id
           WHERE d.driver_id = dr.id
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
        id: r.id, branchId: r.branchId, userId: r.userId ?? null, name: r.name, phone: r.phone ?? null,
        vehicle: r.vehicle, status: r.status, isActive: r.isActive === 1,
        shiftStartedAt: r.shiftStartedAt ?? null,
        currentOrders: Number(r.currentOrders), completedOrders: Number(r.completedOrders),
        cashCollected, custody, cashSettled,
        balance: Math.round((cashCollected + custody - cashSettled) * 100) / 100,
        maxOrdersPerShift: Number(r.maxOrdersPerShift ?? 0), commissionPerDelivery: major(r.commissionMinor),
      };
    });
  }

  public saveDriver(input: {
    id?: string; name: string; phone?: string; userId?: string | null; vehicle?: RestaurantDriverVehicle; isActive?: boolean;
    maxOrdersPerShift?: number; commissionPerDelivery?: number;
  }): RestaurantDriver {
    const actor = this.requireAny(['restaurant.drivers.manage', 'restaurant.delivery.manage']);
    const name = input.name.trim();
    if (!name) throw new Error('اسم المندوب مطلوب.');
    let existingUserId: string | null = null;
    if (input.id) {
      const existing = this.requireDriver(input.id, actor);
      existingUserId = (existing as { userId?: string | null }).userId ?? null;
    }
    const userId = input.id && (input.userId === undefined || input.userId === null)
      ? existingUserId
      : (input.userId?.trim() || null);
    if (userId) {
      const user = this.db.query<{ id: string }>(
        `SELECT id FROM users WHERE id = ? AND is_active = 1`, [userId]
      )[0];
      if (!user) throw new Error('حساب المستخدم المرتبط بالمندوب غير موجود أو غير نشط.');
      const used = this.db.query<{ id: string }>(
        `SELECT id FROM restaurant_drivers WHERE user_id = ? AND id != ? LIMIT 1`,
        [userId, input.id ?? '']
      )[0];
      if (used) throw new Error('حساب المستخدم مرتبط بمندوب آخر بالفعل.');
    }
    const vehicle = input.vehicle ?? 'MOTORCYCLE';
    let id = input.id;
    if (id) {
      const row = this.requireDriver(id, actor);
      this.db.run(
        `UPDATE restaurant_drivers SET name = ?, phone = ?, user_id = ?, vehicle = ?, is_active = ?, max_orders_per_shift = ?, commission_per_delivery_minor = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
        [name, input.phone?.trim() || null, userId, vehicle, input.isActive === false ? 0 : 1, Math.max(0, Math.round(Number(input.maxOrdersPerShift ?? 0))), minor(Math.max(0, Number(input.commissionPerDelivery ?? 0))), row.id]
      );
    } else {
      if (!userId) throw new Error('ربط السائق بحساب مستخدم نشط مطلوب عند إنشاء السائق.');
      id = `rdr_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
      this.db.run(
        `INSERT INTO restaurant_drivers (id, branch_id, name, phone, user_id, vehicle, max_orders_per_shift, commission_per_delivery_minor) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, this.branchAccess.getDefaultAccessibleBranchId(actor), name, input.phone?.trim() || null, userId, vehicle, Math.max(0, Math.round(Number(input.maxOrdersPerShift ?? 0))), minor(Math.max(0, Number(input.commissionPerDelivery ?? 0)))]
      );
    }
    return this.getDrivers().find((d) => d.id === id)!;
  }

  private requireDriver(id: string, actor: ReturnType<typeof AuthService.requireAuth>) {
    const row = this.db.query<{ id: string; branchId: string; name: string; phone: string | null; status: string; userId: string | null }>(
      `SELECT id, branch_id AS branchId, name, phone, status, user_id AS userId FROM restaurant_drivers WHERE id = ?`, [id])[0];
    if (!row) throw new Error('المندوب غير موجود.');
    this.branchAccess.requireBranchAccess(row.branchId, actor);
    return row;
  }

  /** يبدأ الوردية (متاح) أو ينهيها؛ لا تُنهى الوردية مع وجود طلبات جارية. */
  public setDriverShift(id: string, onShift: boolean): void {
    const actor = this.requireAny(['restaurant.drivers.manage', 'restaurant.delivery.manage']);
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
    const actor = this.requireAny(['restaurant.drivers.manage', 'restaurant.delivery.settle', 'restaurant.delivery.manage']);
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
    const actor = this.requireAny(['restaurant.delivery.assign', 'restaurant.delivery.manage']);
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
    const cap = this.getDrivers().find((d) => d.id === driverId);
    if (cap && cap.maxOrdersPerShift > 0 && cap.currentOrders >= cap.maxOrdersPerShift) {
      throw new Error(`المندوب ${cap.name} بلغ حمولته القصوى (${cap.maxOrdersPerShift} طلبات/وردية).`);
    }
    this.db.executeTransaction((tx) => {
      const cur = tx.query<{ status: string }>(`SELECT status FROM restaurant_delivery_orders WHERE id = ?`, [deliveryId])[0];
      if (!cur) throw new Error('طلب التوصيل غير موجود.');
      if (cur.status !== row.status) throw new Error('تعارض في تعيين مندوب التوصيل. أعد المحاولة.');
      tx.run(
        `UPDATE restaurant_delivery_orders SET driver_id = ?, driver_name = ?, driver_phone = ?,
           status = CASE WHEN status = 'NEW' THEN 'ACCEPTED' ELSE status END,
           assigned_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND status = ?`,
        [driver.id, driver.name, driver.phone, deliveryId, row.status]
      );
      const after = tx.query<{ status: string }>(`SELECT status FROM restaurant_delivery_orders WHERE id = ?`, [deliveryId])[0];
      if (!after || (row.status === 'NEW' && after.status !== 'ACCEPTED') || (row.status !== 'NEW' && after.status !== row.status)) {
        throw new Error('تعارض في تعيين مندوب التوصيل (CAS). أعد المحاولة.');
      }
      if (row.status === 'NEW') {
        tx.run(`INSERT INTO restaurant_delivery_status_events (id, delivery_id, from_status, to_status, actor_id, actor_name, reason) VALUES (?, ?, 'NEW', 'ACCEPTED', ?, ?, ?)`,
          [`rde_${uuidv4().replace(/-/g, '').slice(0, 12)}`, deliveryId, actor.id, (actor as any).fullName ?? null, `تعيين مندوب: ${driver.name}`]);
      }
    });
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
    const actor = this.requireAny(['restaurant.delivery.settle', 'restaurant.delivery.manage']);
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
    const actor = this.requireAny(['restaurant.delivery.settle', 'restaurant.delivery.manage']);
    const branchId = this.branchAccess.getDefaultAccessibleBranchId(actor);
    const scope = this.branchAccess.sqlScope('o.branch_id', undefined, actor);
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
    const actor = this.requireAny(['restaurant.delivery.settle', 'restaurant.delivery.manage']);
    const row = this.db.query<{ id: string; branchId: string; status: string; driverName: string; periodFrom: string; periodTo: string; notes: string | null }>(
      `SELECT id, branch_id AS branchId, status, driver_name AS driverName, period_from AS periodFrom, period_to AS periodTo, notes FROM restaurant_driver_settlements WHERE id = ?`, [id]
    )[0];
    if (!row) throw new Error('التسوية غير موجودة.');
    this.branchAccess.requireBranchAccess(row.branchId, actor);
    if (row.status === 'SETTLED') throw new Error('التسوية مسددة بالفعل.');
    const driver = this.getDrivers().find((d) => d.name === row.driverName);
    if (driver && driver.balance > 0.005) throw new Error(`لا يمكن إغلاق التسوية: في ذمة المندوب ${driver.balance} غير مسوّاة (تحصيل/عهدة).`);
    const failed = Number(this.db.query<{ c: number }>(`SELECT COUNT(*) AS c FROM restaurant_delivery_orders d JOIN restaurant_orders o ON o.id = d.order_id WHERE d.driver_name = ? AND d.status = 'FAILED' AND date(d.created_at) BETWEEN date(?) AND date(?)`, [row.driverName, row.periodFrom, row.periodTo])[0]?.c ?? 0);
    if (failed > 0 && !row.notes?.trim()) throw new Error(`توجد ${failed} تسليمات فاشلة في الفترة بلا تبرير موثق في ملاحظات التسوية.`);
    this.db.run(
      `UPDATE restaurant_driver_settlements SET status = 'SETTLED', settled_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [id]
    );
  }

  // ── Local QR orders ─────────────────────────────────────────────────────

  public getOnlineOrders(status?: RestaurantOnlineOrderStatus | 'ALL'): RestaurantOnlineOrder[] {
    const actor = this.requirePermission('restaurant.view');
    const scope = this.branchAccess.sqlScope('e.branch_id', undefined, actor);
    const clauses = ["e.platform = 'ONLINE'", scope.clause];
    const params: unknown[] = scope.params;
    if (status && status !== 'ALL') {
      clauses.push('e.status = ?');
      params.push(status);
    }
    return this.db.query<any>(
      `SELECT e.id, e.external_ref AS externalRef, e.branch_id AS branchId,
              e.customer_name AS customerName, e.phone, e.address,
              e.items_json AS itemsJson, e.status, e.restaurant_order_id AS restaurantOrderId,
              e.total_minor AS totalMinor, e.created_at AS createdAt
       FROM restaurant_external_delivery_orders e
       WHERE ${clauses.join(' AND ')}
       ORDER BY e.created_at DESC LIMIT 300`,
      params
    ).map((row: any) => {
      let itemsSummary: string | null = null;
      let items: RestaurantOnlineOrderItem[] | undefined;
      try {
        const parsed = row.itemsJson ? JSON.parse(row.itemsJson) : null;
        if (Array.isArray(parsed)) {
          items = parsed.map((i: any) => ({
            name: String(i.name ?? i.productName ?? ''),
            quantity: Number(i.quantity ?? i.qty ?? 1),
            unitPrice: i.unitPrice == null ? undefined : Number(i.unitPrice),
            modifiers: Array.isArray(i.modifiers) ? i.modifiers.map(String) : undefined,
            notes: i.notes == null ? undefined : String(i.notes),
          }));
          itemsSummary = items!.map((i) => `${i.name} ×${i.quantity}`).join('، ');
        }
      } catch { /* keep null */ }
      return {
        id: row.id, externalRef: row.externalRef,
        branchId: row.branchId, customerName: row.customerName, phone: row.phone,
        address: row.address, itemsSummary, items, status: row.status,
        restaurantOrderId: row.restaurantOrderId,
        total: major(row.totalMinor), createdAt: row.createdAt,
      };
    });
  }

  public rejectOnlineOrder(id: string): void {
    const actor = this.requirePermission('restaurant.delivery.manage');
    const row = this.db.query<{ branchId: string | null; platform: string; status: string }>(
      `SELECT branch_id AS branchId, platform, status
       FROM restaurant_external_delivery_orders WHERE id = ?`, [id]
    )[0];
    if (!row || row.platform !== 'ONLINE') throw new Error('طلب QR غير موجود.');
    if (row.branchId) this.branchAccess.requireBranchAccess(row.branchId, actor);
    if (row.status !== 'NEW') throw new Error('لا يمكن رفض إلا طلب QR جديد.');
    this.db.run(
      `UPDATE restaurant_external_delivery_orders
       SET status = 'REJECTED', updated_at = CURRENT_TIMESTAMP WHERE id = ? AND platform = 'ONLINE' AND status = 'NEW'`,
      [id]
    );
  }
}
