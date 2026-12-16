import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { v4 as uuidv4 } from 'uuid';
import { AuthService } from '../auth/AuthService';
import { PermissionService } from '../auth/PermissionService';
import { localDateString } from '../../../utils/shared/date';
import { BranchAccessService } from '../auth/BranchAccessService';
import { ModuleRegistryService } from '../config/ModuleRegistryService';

export type ShipmentStatus = 'DRAFT' | 'LOADING' | 'IN_TRANSIT' | 'ARRIVED' | 'CLOSED' | 'CANCELLED';

export interface LogisticsShipment {
  id: string;
  shipmentNumber: string;
  status: ShipmentStatus;
  vehicleId?: string | null;
  vehiclePlate?: string | null;
  driverId?: string | null;
  driverName?: string | null;
  plannedDepartureAt?: string | null;
  plannedArrivalAt?: string | null;
  departedAt?: string | null;
  arrivedAt?: string | null;
  closedAt?: string | null;
  loadingPermitNumber?: string | null;
  loadingPermitIssuedAt?: string | null;
  notes?: string | null;
  deliveriesCount: number;
  totalFee: number;
  createdAt: string;
}

export interface ShipmentDelivery {
  linkId: string;
  deliveryId: string;
  deliveryNumber: string;
  customerName: string;
  address: string;
  status: string;
  sequenceNo: number;
}

export interface PodRecord {
  id: string;
  deliveryId: string;
  deliveryNumber: string;
  receiverName?: string | null;
  receiverPhone?: string | null;
  deliveredAt: string;
  hasDiscrepancy: boolean;
  returnCaseNote?: string | null;
  recordedByName?: string | null;
  createdAt: string;
}

export interface LogisticsSummary {
  readyToShip: number;
  shipmentsInTransit: number;
  overdueShipments: number;
  deliveredToday: number;
  transportCost30d: number;
  vehiclesAvailable: number;
  loadingPending: number;
}

const SHIPMENT_LABEL: Record<ShipmentStatus, string> = {
  DRAFT: 'مسودة', LOADING: 'تحميل', IN_TRANSIT: 'في الطريق',
  ARRIVED: 'وصلت', CLOSED: 'مغلقة', CANCELLED: 'ملغاة',
};
export const SHIPMENT_STATUS_LABEL = SHIPMENT_LABEL;

export class LogisticsService {
  private db = DatabaseManager.getInstance();
  private branchAccess = new BranchAccessService();

  private requireView(): void {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'operations.view');
    PermissionService.requireAny(actor, ['deliveries.view', 'operations.fleet.view', 'vehicles.view', 'drivers.view']);
  }

  private requireManage(): void {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'deliveries.manage');
    PermissionService.require(actor, 'operations.update');
    ModuleRegistryService.assertModuleEnabled('operations');
  }

  // ── Page 72: dashboard ──────────────────────────────────────────────────

  public getSummary(): LogisticsSummary {
    this.requireView();
    const today = localDateString();
    const since = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
    const one = (sql: string, params: any[] = []) =>
      Number(this.db.query<{ c: number }>(sql, params)[0]?.c || 0);
    return {
      readyToShip: one(
        `SELECT COUNT(*) c FROM deliveries WHERE status IN ('PENDING','SCHEDULED')
         AND NOT EXISTS (SELECT 1 FROM logistics_shipment_deliveries lsd
           JOIN logistics_shipments s ON s.id = lsd.shipment_id
           WHERE lsd.delivery_id = deliveries.id AND s.status NOT IN ('CLOSED','CANCELLED'))`),
      shipmentsInTransit: one(`SELECT COUNT(*) c FROM logistics_shipments WHERE status IN ('LOADING','IN_TRANSIT','ARRIVED')`),
      overdueShipments: one(
        `SELECT COUNT(*) c FROM logistics_shipments
         WHERE status IN ('LOADING','IN_TRANSIT') AND planned_arrival_at IS NOT NULL
           AND substr(planned_arrival_at,1,10) < ?`, [today]),
      deliveredToday: one(`SELECT COUNT(*) c FROM deliveries WHERE status = 'DELIVERED' AND substr(delivered_at,1,10) = ?`, [today]),
      transportCost30d: Number(this.db.query<{ s: number }>(
        `SELECT COALESCE(SUM(delivery_fee),0) s FROM deliveries WHERE status = 'DELIVERED' AND date >= ?`, [since])[0]?.s || 0),
      vehiclesAvailable: one(`SELECT COUNT(*) c FROM vehicles WHERE is_active = 1 AND status = 'AVAILABLE'`),
      loadingPending: one(`SELECT COUNT(*) c FROM logistics_shipments WHERE status IN ('DRAFT','LOADING')`),
    };
  }

  // ── Page 74: shipments ───────────────────────────────────────────────────

  public getShipments(status = 'ALL', search = ''): LogisticsShipment[] {
    this.requireView();
    let sql = `
      SELECT s.*,
        v.plate_number AS vehicle_plate, d.full_name AS driver_name,
        (SELECT COUNT(*) FROM logistics_shipment_deliveries lsd WHERE lsd.shipment_id = s.id) AS deliveries_count,
        (SELECT COALESCE(SUM(dl.delivery_fee),0) FROM logistics_shipment_deliveries lsd
           JOIN deliveries dl ON dl.id = lsd.delivery_id WHERE lsd.shipment_id = s.id) AS total_fee
      FROM logistics_shipments s
      LEFT JOIN vehicles v ON v.id = s.vehicle_id
      LEFT JOIN drivers d ON d.id = s.driver_id
      WHERE 1 = 1`;
    const params: any[] = [];
    if (status !== 'ALL') { sql += ` AND s.status = ?`; params.push(status); }
    if (search.trim()) {
      sql += ` AND (s.shipment_number LIKE ? OR v.plate_number LIKE ? OR d.full_name LIKE ?)`;
      const t = `%${search.trim()}%`;
      params.push(t, t, t);
    }
    sql += ` ORDER BY s.created_at DESC`;
    return this.db.query<any>(sql, params).map((r) => ({
      id: r.id,
      shipmentNumber: r.shipment_number,
      status: r.status,
      vehicleId: r.vehicle_id,
      vehiclePlate: r.vehicle_plate,
      driverId: r.driver_id,
      driverName: r.driver_name,
      plannedDepartureAt: r.planned_departure_at,
      plannedArrivalAt: r.planned_arrival_at,
      departedAt: r.departed_at,
      arrivedAt: r.arrived_at,
      closedAt: r.closed_at,
      loadingPermitNumber: r.loading_permit_number,
      loadingPermitIssuedAt: r.loading_permit_issued_at,
      notes: r.notes,
      deliveriesCount: r.deliveries_count,
      totalFee: r.total_fee,
      createdAt: r.created_at,
    }));
  }

  public getShipmentDeliveries(shipmentId: string): ShipmentDelivery[] {
    this.requireView();
    return this.db.query<any>(
      `SELECT lsd.id AS linkId, lsd.delivery_id AS deliveryId, dl.delivery_number AS deliveryNumber,
              c.name AS customerName, dl.address, dl.status, lsd.sequence_no AS sequenceNo
       FROM logistics_shipment_deliveries lsd
       JOIN deliveries dl ON dl.id = lsd.delivery_id
       JOIN customers c ON c.id = dl.customer_id
       WHERE lsd.shipment_id = ? ORDER BY lsd.sequence_no`, [shipmentId]
    );
  }

  public getAvailableDeliveries(): Array<{ id: string; deliveryNumber: string; customerName: string; address: string; status: string; scheduledAt?: string | null }> {
    this.requireView();
    return this.db.query<any>(
      `SELECT dl.id, dl.delivery_number AS deliveryNumber, c.name AS customerName, dl.address, dl.status, dl.scheduled_at AS scheduledAt
       FROM deliveries dl JOIN customers c ON c.id = dl.customer_id
       WHERE dl.status IN ('PENDING','SCHEDULED')
         AND NOT EXISTS (SELECT 1 FROM logistics_shipment_deliveries lsd
           JOIN logistics_shipments s ON s.id = lsd.shipment_id
           WHERE lsd.delivery_id = dl.id AND s.status NOT IN ('CLOSED','CANCELLED'))
       ORDER BY dl.scheduled_at IS NULL, dl.scheduled_at, dl.created_at DESC`
    );
  }

  public createShipment(input: { plannedDepartureAt?: string; plannedArrivalAt?: string; notes?: string }): LogisticsShipment {
    this.requireManage();
    const actor = AuthService.requireAuth();
    const id = `shp_${uuidv4().substring(0, 8)}`;
    return this.db.executeTransaction((db) => {
      const num = db.nextNumber('SHP');
      db.run(
        `INSERT INTO logistics_shipments (id, shipment_number, planned_departure_at, planned_arrival_at, notes, branch_id, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [id, num, input.plannedDepartureAt || null, input.plannedArrivalAt || null, input.notes || null,
         this.branchAccess.getCurrentBranchId(actor), actor.id]
      );
      return this.getShipments().find((s) => s.id === id)!;
    });
  }

  public addDeliveryToShipment(shipmentId: string, deliveryId: string): void {
    this.requireManage();
    const shipment = this.db.query<{ status: string }>(`SELECT status FROM logistics_shipments WHERE id = ?`, [shipmentId])[0];
    if (!shipment) throw new Error('الشحنة غير موجودة.');
    if (!['DRAFT', 'LOADING'].includes(shipment.status)) throw new Error('لا يمكن إضافة أوامر تسليم لشحنة ليست في مرحلة التجهيز.');
    const delivery = this.db.query<{ status: string }>(`SELECT status FROM deliveries WHERE id = ?`, [deliveryId])[0];
    if (!delivery) throw new Error('أمر التسليم غير موجود.');
    if (!['PENDING', 'SCHEDULED'].includes(delivery.status)) throw new Error('أمر التسليم ليس في حالة قابلة للشحن.');
    const exists = this.db.query<{ id: string }>(
      `SELECT lsd.id FROM logistics_shipment_deliveries lsd JOIN logistics_shipments s ON s.id = lsd.shipment_id
       WHERE lsd.delivery_id = ? AND s.status NOT IN ('CLOSED','CANCELLED')`, [deliveryId])[0];
    if (exists) throw new Error('أمر التسليم مربوط بشحنة نشطة أخرى.');
    const seq = (this.db.query<{ m: number | null }>(
      `SELECT MAX(sequence_no) m FROM logistics_shipment_deliveries WHERE shipment_id = ?`, [shipmentId])[0]?.m || 0) + 1;
    this.db.run(
      `INSERT INTO logistics_shipment_deliveries (id, shipment_id, delivery_id, sequence_no) VALUES (?, ?, ?, ?)`,
      [`lsd_${uuidv4().substring(0, 8)}`, shipmentId, deliveryId, seq]
    );
  }

  public removeDeliveryFromShipment(shipmentId: string, deliveryId: string): void {
    this.requireManage();
    const shipment = this.db.query<{ status: string }>(`SELECT status FROM logistics_shipments WHERE id = ?`, [shipmentId])[0];
    if (!shipment || !['DRAFT', 'LOADING'].includes(shipment.status)) throw new Error('لا يمكن التعديل في هذه المرحلة.');
    this.db.run(`DELETE FROM logistics_shipment_deliveries WHERE shipment_id = ? AND delivery_id = ?`, [shipmentId, deliveryId]);
  }

  public assignVehicleDriver(shipmentId: string, vehicleId?: string, driverId?: string): void {
    this.requireManage();
    const shipment = this.db.query<{ status: string }>(`SELECT status FROM logistics_shipments WHERE id = ?`, [shipmentId])[0];
    if (!shipment) throw new Error('الشحنة غير موجودة.');
    if (!['DRAFT', 'LOADING'].includes(shipment.status)) throw new Error('لا يمكن تغيير المركبة/السائق بعد بدء الرحلة.');
    this.db.executeTransaction((db) => {
      db.run(`UPDATE logistics_shipments SET vehicle_id = ?, driver_id = ?, updated_at = ? WHERE id = ?`,
        [vehicleId || null, driverId || null, new Date().toISOString(), shipmentId]);
      // propagate to linked deliveries still awaiting dispatch
      db.run(
        `UPDATE deliveries SET vehicle_id = ?, driver_id = ?, updated_at = ?
         WHERE id IN (SELECT delivery_id FROM logistics_shipment_deliveries WHERE shipment_id = ?)
           AND status IN ('PENDING','SCHEDULED')`,
        [vehicleId || null, driverId || null, new Date().toISOString(), shipmentId]
      );
    });
  }

  public issueLoadingPermit(shipmentId: string, permitNumber: string): void {
    this.requireManage();
    const shipment = this.db.query<{ status: string; cnt: number }>(
      `SELECT s.status, (SELECT COUNT(*) FROM logistics_shipment_deliveries lsd WHERE lsd.shipment_id = s.id) cnt
       FROM logistics_shipments s WHERE s.id = ?`, [shipmentId])[0];
    if (!shipment) throw new Error('الشحنة غير موجودة.');
    if (shipment.status !== 'DRAFT' && shipment.status !== 'LOADING') throw new Error('إذن التحميل يُصدر قبل بدء الرحلة فقط.');
    if (shipment.cnt === 0) throw new Error('أضف أمر تسليم واحداً على الأقل قبل إصدار الإذن.');
    const actor = AuthService.requireAuth();
    this.db.run(
      `UPDATE logistics_shipments SET status = 'LOADING', loading_permit_number = ?, loading_permit_issued_at = ?,
        loading_permit_issued_by = ?, updated_at = ? WHERE id = ?`,
      [permitNumber.trim(), new Date().toISOString(), actor.id, new Date().toISOString(), shipmentId]
    );
  }

  public startTrip(shipmentId: string): void {
    this.requireManage();
    const shipment = this.db.query<{ status: string; vehicle_id: string | null; cnt: number }>(
      `SELECT s.status, s.vehicle_id,
        (SELECT COUNT(*) FROM logistics_shipment_deliveries lsd WHERE lsd.shipment_id = s.id) cnt
       FROM logistics_shipments s WHERE s.id = ?`, [shipmentId])[0];
    if (!shipment) throw new Error('الشحنة غير موجودة.');
    if (!['LOADING', 'DRAFT'].includes(shipment.status)) throw new Error('لا يمكن بدء رحلة في هذه الحالة.');
    if (shipment.cnt === 0) throw new Error('لا توجد أوامر تسليم مرتبطة بالشحنة.');
    this.db.executeTransaction((db) => {
      db.run(`UPDATE logistics_shipments SET status = 'IN_TRANSIT', departed_at = ?, updated_at = ? WHERE id = ?`,
        [new Date().toISOString(), new Date().toISOString(), shipmentId]);
      db.run(
        `UPDATE deliveries SET status = 'IN_TRANSIT', dispatched_at = COALESCE(dispatched_at, ?), updated_at = ?
         WHERE id IN (SELECT delivery_id FROM logistics_shipment_deliveries WHERE shipment_id = ?)
           AND status IN ('PENDING','SCHEDULED')`,
        [new Date().toISOString(), new Date().toISOString(), shipmentId]
      );
      if (shipment.vehicle_id) {
        db.run(`UPDATE vehicles SET status = 'ON_DELIVERY', updated_at = ? WHERE id = ?`, [new Date().toISOString(), shipment.vehicle_id]);
      }
    });
  }

  public recordArrival(shipmentId: string): void {
    this.requireManage();
    this.db.run(
      `UPDATE logistics_shipments SET status = 'ARRIVED', arrived_at = ?, updated_at = ? WHERE id = ? AND status = 'IN_TRANSIT'`,
      [new Date().toISOString(), new Date().toISOString(), shipmentId]
    );
  }

  public closeShipment(shipmentId: string): void {
    this.requireManage();
    const shipment = this.db.query<{ status: string; vehicle_id: string | null }>(
      `SELECT status, vehicle_id FROM logistics_shipments WHERE id = ?`, [shipmentId])[0];
    if (!shipment) throw new Error('الشحنة غير موجودة.');
    if (!['ARRIVED', 'IN_TRANSIT'].includes(shipment.status)) throw new Error('لا يمكن إغلاق شحنة لم تصل بعد.');
    const open = this.db.query<{ c: number }>(
      `SELECT COUNT(*) c FROM logistics_shipment_deliveries lsd JOIN deliveries dl ON dl.id = lsd.delivery_id
       WHERE lsd.shipment_id = ? AND dl.status NOT IN ('DELIVERED','FAILED','CANCELLED')`, [shipmentId])[0];
    if ((open?.c || 0) > 0) throw new Error('لا يمكن إغلاق الشحنة — توجد أوامر تسليم لم تُؤكد أو تفشل.');
    this.db.executeTransaction((db) => {
      db.run(`UPDATE logistics_shipments SET status = 'CLOSED', closed_at = ?, updated_at = ? WHERE id = ?`,
        [new Date().toISOString(), new Date().toISOString(), shipmentId]);
      if (shipment.vehicle_id) {
        const stillBusy = db.query<{ c: number }>(
          `SELECT COUNT(*) c FROM logistics_shipments s
           WHERE s.vehicle_id = ? AND s.status IN ('LOADING','IN_TRANSIT','ARRIVED') AND s.id != ?`,
          [shipment.vehicle_id, shipmentId])[0];
        if ((stillBusy?.c || 0) === 0) {
          db.run(`UPDATE vehicles SET status = 'AVAILABLE', updated_at = ? WHERE id = ?`, [new Date().toISOString(), shipment.vehicle_id]);
        }
      }
    });
  }

  public cancelShipment(shipmentId: string): void {
    this.requireManage();
    const shipment = this.db.query<{ status: string; vehicle_id: string | null }>(
      `SELECT status, vehicle_id FROM logistics_shipments WHERE id = ?`, [shipmentId])[0];
    if (!shipment) throw new Error('الشحنة غير موجودة.');
    if (!['DRAFT', 'LOADING'].includes(shipment.status)) throw new Error('لا يمكن إلغاء شحنة بدأت رحلتها.');
    this.db.executeTransaction((db) => {
      db.run(`UPDATE logistics_shipments SET status = 'CANCELLED', updated_at = ? WHERE id = ?`, [new Date().toISOString(), shipmentId]);
      // release deliveries back to shippable pool (they keep PENDING/SCHEDULED)
      if (shipment.vehicle_id) {
        db.run(`UPDATE vehicles SET status = 'AVAILABLE' WHERE id = ? AND status != 'ON_DELIVERY'`, [shipment.vehicle_id]);
      }
    });
  }

  // ── Page 76: proof of delivery ───────────────────────────────────────────

  public getPodPending(): Array<{ id: string; deliveryNumber: string; customerName: string; status: string; scheduledAt?: string | null; shipmentNumber?: string | null }> {
    this.requireView();
    return this.db.query<any>(
      `SELECT dl.id, dl.delivery_number AS deliveryNumber, c.name AS customerName, dl.status, dl.scheduled_at AS scheduledAt,
              (SELECT s.shipment_number FROM logistics_shipment_deliveries lsd
                 JOIN logistics_shipments s ON s.id = lsd.shipment_id
                 WHERE lsd.delivery_id = dl.id AND s.status NOT IN ('CLOSED','CANCELLED') LIMIT 1) AS shipmentNumber
       FROM deliveries dl JOIN customers c ON c.id = dl.customer_id
       WHERE dl.status IN ('IN_TRANSIT','SCHEDULED','PENDING')
         AND (dl.pod_confirmed_at IS NULL)
       ORDER BY dl.scheduled_at IS NULL, dl.scheduled_at`
    );
  }

  public getPodRecords(deliveryId: string): PodRecord[] {
    this.requireView();
    return this.db.query<any>(
      `SELECT p.*, dl.delivery_number AS deliveryNumber, u.full_name AS recordedByName
       FROM delivery_pod_records p
       JOIN deliveries dl ON dl.id = p.delivery_id
       LEFT JOIN users u ON u.id = p.recorded_by
       WHERE p.delivery_id = ? ORDER BY p.created_at DESC`, [deliveryId]
    ).map((r) => ({
      id: r.id, deliveryId: r.delivery_id, deliveryNumber: r.deliveryNumber,
      receiverName: r.receiver_name, receiverPhone: r.receiver_phone,
      deliveredAt: r.delivered_at, hasDiscrepancy: !!r.has_discrepancy,
      returnCaseNote: r.return_case_note, recordedByName: r.recordedByName, createdAt: r.created_at,
    }));
  }

  public getDeliveryItemsWithRejection(deliveryId: string): Array<{ id: string; productName: string; quantityM2: number; deliveredM2: number; rejectedM2: number; rejectionReason?: string | null; boxesCount: number }> {
    this.requireView();
    return this.db.query<any>(
      `SELECT id, product_name AS productName, quantity_m2 AS quantityM2, delivered_m2 AS deliveredM2,
              COALESCE(rejected_m2,0) AS rejectedM2, rejection_reason AS rejectionReason, boxes_count AS boxesCount
       FROM delivery_items WHERE delivery_id = ? ORDER BY id`, [deliveryId]
    );
  }

  public recordPod(deliveryId: string, input: {
    receiverName?: string; receiverPhone?: string;
    signatureData?: string; proofImageData?: string;
    notes?: string; returnCaseNote?: string;
    items?: Array<{ itemId: string; deliveredM2: number; rejectedM2?: number; rejectionReason?: string }>;
  }): PodRecord {
    this.requireManage();
    const delivery = this.db.query<any>(`SELECT * FROM deliveries WHERE id = ?`, [deliveryId])[0];
    if (!delivery) throw new Error('أمر التسليم غير موجود.');
    if (['DELIVERED', 'CANCELLED', 'FAILED'].includes(delivery.status) && delivery.pod_confirmed_at) {
      throw new Error('تم تأكيد التسليم لهذا الأمر مسبقاً.');
    }
    const actor = AuthService.requireAuth();
    const now = new Date().toISOString();
    const podId = `pod_${uuidv4().substring(0, 8)}`;

    return this.db.executeTransaction((db) => {
      let hasDiscrepancy = 0;
      const itemRows = input.items || [];
      for (const it of itemRows) {
        const row = db.query<any>(`SELECT * FROM delivery_items WHERE id = ? AND delivery_id = ?`, [it.itemId, deliveryId])[0];
        if (!row) continue;
        const shipped = Number(row.quantity_m2);
        const delivered = Math.min(Math.max(Number(it.deliveredM2) || 0, 0), shipped);
        const rejected = Math.min(Math.max(Number(it.rejectedM2) || 0, 0), shipped - delivered);
        if (delivered + rejected > shipped + 0.0001) {
          throw new Error(`الكميات تتجاوز المشحون للصنف «${row.product_name}».`);
        }
        if (rejected > 0.0001 || (delivered + rejected) < shipped - 0.0001) hasDiscrepancy = 1;
        db.run(`UPDATE delivery_items SET delivered_m2 = ?, rejected_m2 = ?, rejection_reason = ? WHERE id = ?`,
          [delivered, rejected, it.rejectionReason || null, it.itemId]);
      }
      if (itemRows.length === 0) {
        // no per-item detail → mark all fully delivered
        db.run(`UPDATE delivery_items SET delivered_m2 = quantity_m2 WHERE delivery_id = ?`, [deliveryId]);
      }
      db.run(
        `INSERT INTO delivery_pod_records (id, delivery_id, receiver_name, receiver_phone, delivered_at,
          signature_data, proof_image_data, notes, has_discrepancy, return_case_note, recorded_by, recorded_by_name)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [podId, deliveryId, input.receiverName || null, input.receiverPhone || null, now,
         input.signatureData || null, input.proofImageData || null, input.notes || null,
         hasDiscrepancy, input.returnCaseNote || null, actor.id, actor.fullName || null]
      );
      db.run(
        `UPDATE deliveries SET status = 'DELIVERED', delivered_at = COALESCE(delivered_at, ?), pod_confirmed_at = ?,
          received_by_name = ?, recipient_name = COALESCE(?, recipient_name),
          recipient_phone = COALESCE(?, recipient_phone),
          signature_path = COALESCE(?, signature_path), proof_image_path = COALESCE(?, proof_image_path),
          updated_at = ? WHERE id = ?`,
        [now, now, input.receiverName || null, input.receiverName || null, input.receiverPhone || null,
         input.signatureData || null, input.proofImageData || null, now, deliveryId]
      );
      // release vehicle if no other active deliveries use it
      if (delivery.vehicle_id) {
        const busy = db.query<{ c: number }>(
          `SELECT COUNT(*) c FROM deliveries WHERE vehicle_id = ? AND status IN ('IN_TRANSIT','SCHEDULED','PENDING')`,
          [delivery.vehicle_id])[0];
        if ((busy?.c || 0) === 0) {
          db.run(`UPDATE vehicles SET status = 'AVAILABLE', updated_at = ? WHERE id = ?`, [now, delivery.vehicle_id]);
        }
      }
      return {
        id: podId, deliveryId, deliveryNumber: delivery.delivery_number,
        receiverName: input.receiverName || null, receiverPhone: input.receiverPhone || null,
        deliveredAt: now, hasDiscrepancy: !!hasDiscrepancy,
        returnCaseNote: input.returnCaseNote || null,
        recordedByName: actor.fullName || null, createdAt: now,
      };
    });
  }

  public getDriversVehicles(): { drivers: Array<{ id: string; fullName: string; isActive: boolean }>; vehicles: Array<{ id: string; plateNumber: string; status: string; isActive: boolean }> } {
    this.requireView();
    return {
      drivers: this.db.query<any>(`SELECT id, full_name AS fullName, is_active AS isActive FROM drivers WHERE is_active = 1 ORDER BY full_name`),
      vehicles: this.db.query<any>(`SELECT id, plate_number AS plateNumber, status, is_active AS isActive FROM vehicles WHERE is_active = 1 ORDER BY plate_number`),
    };
  }
}

export { SHIPMENT_LABEL };
