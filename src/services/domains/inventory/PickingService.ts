import { v4 as uuidv4 } from 'uuid';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { PermissionService } from '../auth/PermissionService';
import { BranchAccessService } from '../auth/BranchAccessService';

/**
 * WMS-13 — outbound picking: waves, pick lists, scan verification, packing.
 *
 * Staging only: picking NEVER moves stock. Stock leaves the warehouse through
 * the existing delivery / issue flows, so this module cannot unbalance the
 * ledger. Lines are allocated from bin stock (product_location_stock),
 * oldest-first, without double-booking quantities already on open lists.
 */

export type PickListStatus = 'OPEN' | 'PICKING' | 'PICKED' | 'PACKED' | 'CLOSED' | 'CANCELLED';
export type PickWaveStatus = 'OPEN' | 'RELEASED' | 'COMPLETED' | 'CANCELLED';

export interface PickLine {
  id: string;
  orderItemId: string | null;
  productId: string;
  productName: string;
  productBarcode: string | null;
  locationId: string | null;
  locationBarcode: string | null;
  locationPath: string | null;
  qtyRequired: number;
  qtyPicked: number;
  done: boolean;
}

export interface PickList {
  id: string;
  code: string;
  waveId: string | null;
  waveCode: string | null;
  orderId: string;
  orderNumber: string;
  customerName: string | null;
  warehouseId: string;
  warehouseName: string | null;
  status: PickListStatus;
  assignedTo: string | null;
  packagesCount: number | null;
  totalWeightKg: number | null;
  shortReason: string | null;
  lines: PickLine[];
  /** Lines with no bin allocation (stock shortage / unlocated stock). */
  unallocatedLines: number;
  createdAt: string;
}

export interface PickWave {
  id: string;
  code: string;
  warehouseId: string | null;
  status: PickWaveStatus;
  notes: string | null;
  listsCount: number;
  createdAt: string;
}

export interface PickableOrder {
  orderId: string;
  orderNumber: string;
  customerName: string | null;
  warehouseId: string;
  expectedDeliveryDate: string | null;
  remainingQty: number;
}

const OPEN_STATES = `('OPEN','PICKING','PICKED','PACKED')`;
const EPS = 1e-6;

export class PickingService {
  private db = DatabaseManager.getInstance();
  private branchAccess = new BranchAccessService();

  private viewActor() {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'inventory.view');
    return actor;
  }

  private manageActor() {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'inventory.issue');
    return actor;
  }

  private num(v: unknown): number {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  }

  private nextCode(prefix: string, table: string): string {
    const n = this.num(this.db.query<any>(`SELECT COUNT(*) AS n FROM ${table}`)[0]?.n) + 1;
    return `${prefix}-${String(n).padStart(4, '0')}`;
  }

  // ── Source orders ──────────────────────────────────────────────────────────

  /** Remaining quantity per order item not yet delivered nor on an open pick list. */
  private remainingForOrder(orderId: string): Array<{ itemId: string; productId: string; remaining: number }> {
    const items = this.db.query<any>(
      `SELECT oi.id, oi.product_id, oi.quantity_m2, oi.delivered_m2,
              COALESCE((SELECT SUM(l.qty_required) FROM pick_list_lines l
                        JOIN pick_lists pl ON pl.id = l.pick_list_id
                        WHERE l.order_item_id = oi.id AND pl.status IN ${OPEN_STATES}), 0) AS onLists
       FROM order_items oi WHERE oi.order_id = ?`, [orderId]);
    return items
      .map((i) => ({
        itemId: i.id, productId: i.product_id,
        remaining: this.num(i.quantity_m2) - this.num(i.delivered_m2) - this.num(i.onLists),
      }))
      .filter((i) => i.remaining > EPS);
  }

  public getPickableOrders(): PickableOrder[] {
    const actor = this.viewActor();
    const scope = this.branchAccess.sqlScope('o.branch_id', undefined, actor);
    const orders = this.db.query<any>(
      `SELECT o.id, o.order_number, o.warehouse_id, o.expected_delivery_date, c.name AS customerName
       FROM orders o LEFT JOIN customers c ON c.id = o.customer_id
       WHERE o.status IN ('CONFIRMED','PROCESSING','PARTIAL','READY') AND ${scope.clause}
       ORDER BY o.expected_delivery_date IS NULL, o.expected_delivery_date, o.date LIMIT 300`, scope.params);
    return orders
      .map((o) => ({
        orderId: o.id, orderNumber: o.order_number, customerName: o.customerName ?? null,
        warehouseId: o.warehouse_id, expectedDeliveryDate: o.expected_delivery_date ?? null,
        remainingQty: this.remainingForOrder(o.id).reduce((s, i) => s + i.remaining, 0),
      }))
      .filter((o) => o.remainingQty > EPS);
  }

  // ── Creation ───────────────────────────────────────────────────────────────

  private createList(orderId: string, waveId: string | null, actorId: string): string {
    const order = this.db.query<any>(`SELECT id, warehouse_id, branch_id, status FROM orders WHERE id = ?`, [orderId])[0];
    if (!order) throw new Error('أمر البيع غير موجود.');
    this.branchAccess.requireWarehouseAccess(order.warehouse_id);
    if (!['CONFIRMED', 'PROCESSING', 'PARTIAL', 'READY'].includes(order.status)) {
      throw new Error('لا يمكن إنشاء قائمة التقاط إلا لأمر بيع مؤكد وغير مكتمل.');
    }
    const remaining = this.remainingForOrder(orderId);
    if (remaining.length === 0) throw new Error('لا توجد كميات متبقية للالتقاط في هذا الأمر.');

    const listId = `pkl_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    const code = this.nextCode('PK', 'pick_lists');
    const now = new Date().toISOString();
    this.db.run(
      `INSERT INTO pick_lists (id, code, wave_id, order_id, warehouse_id, status, branch_id, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'OPEN', ?, ?, ?, ?)`,
      [listId, code, waveId, orderId, order.warehouse_id, order.branch_id || null, actorId, now, now]);

    for (const item of remaining) {
      let need = item.remaining;
      const bins = this.db.query<any>(
        `SELECT s.location_id, s.quantity_m2,
                l.zone, l.aisle, l.shelf, l.bin,
                s.quantity_m2 - COALESCE((SELECT SUM(x.qty_required - x.qty_picked) FROM pick_list_lines x
                                          JOIN pick_lists px ON px.id = x.pick_list_id
                                          WHERE x.location_id = s.location_id AND x.product_id = s.product_id
                                            AND px.status IN ${OPEN_STATES}), 0) AS freeQty
         FROM product_location_stock s JOIN warehouse_locations l ON l.id = s.location_id
         WHERE s.product_id = ? AND l.warehouse_id = ? AND l.is_active = 1 AND s.quantity_m2 > 0
         ORDER BY s.last_moved_at ASC, l.barcode ASC`, [item.productId, order.warehouse_id]);
      for (const bin of bins) {
        if (need <= EPS) break;
        const free = this.num(bin.freeQty);
        if (free <= EPS) continue;
        const take = Math.min(need, free);
        this.insertLine(listId, item, bin.location_id, take, `${bin.zone}|${bin.aisle}|${bin.shelf}|${bin.bin}`);
        need -= take;
      }
      if (need > EPS) this.insertLine(listId, item, null, need, '~');
    }
    return listId;
  }

  private insertLine(listId: string, item: { itemId: string; productId: string }, locationId: string | null, qty: number, sortKey: string) {
    this.db.run(
      `INSERT INTO pick_list_lines (id, pick_list_id, order_item_id, product_id, location_id, qty_required, sort_key)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [`pkn_${uuidv4().replace(/-/g, '').slice(0, 12)}`, listId, item.itemId, item.productId, locationId,
       Math.round(qty * 1000) / 1000, sortKey]);
  }

  public createPickList(orderId: string): PickList {
    const actor = this.manageActor();
    return this.getPickList(this.createList(orderId, null, actor.id))!;
  }

  public createWave(orderIds: string[], notes?: string): PickWave {
    const actor = this.manageActor();
    const unique = [...new Set(orderIds)];
    if (unique.length === 0) throw new Error('اختر أمر بيع واحدًا على الأقل.');
    const orders = this.db.query<any>(
      `SELECT id, warehouse_id FROM orders WHERE id IN (${unique.map(() => '?').join(',')})`, unique);
    if (orders.length !== unique.length) throw new Error('أحد أوامر البيع غير موجود.');
    const warehouses = new Set(orders.map((o) => o.warehouse_id));
    if (warehouses.size > 1) throw new Error('كل أوامر الموجة يجب أن تكون من نفس المخزن.');
    const warehouseId = orders[0].warehouse_id;
    this.branchAccess.requireWarehouseAccess(warehouseId);

    const waveId = `pkw_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    const now = new Date().toISOString();
    this.db.run(
      `INSERT INTO pick_waves (id, code, warehouse_id, status, notes, created_by, created_at, updated_at)
       VALUES (?, ?, ?, 'OPEN', ?, ?, ?, ?)`,
      [waveId, this.nextCode('WV', 'pick_waves'), warehouseId, notes?.trim() || null, actor.id, now, now]);
    for (const id of unique) this.createList(id, waveId, actor.id);
    return this.getWaves().find((w) => w.id === waveId)!;
  }

  public releaseWave(waveId: string): PickWave {
    this.manageActor();
    const w = this.db.query<any>(`SELECT status FROM pick_waves WHERE id = ?`, [waveId])[0];
    if (!w) throw new Error('الموجة غير موجودة.');
    if (w.status !== 'OPEN') throw new Error('يمكن إصدار الموجات المفتوحة فقط.');
    this.db.run(`UPDATE pick_waves SET status = 'RELEASED', updated_at = datetime('now') WHERE id = ?`, [waveId]);
    return this.getWaves().find((x) => x.id === waveId)!;
  }

  public cancelWave(waveId: string): PickWave {
    this.manageActor();
    const w = this.db.query<any>(`SELECT status FROM pick_waves WHERE id = ?`, [waveId])[0];
    if (!w) throw new Error('الموجة غير موجودة.');
    if (w.status === 'COMPLETED' || w.status === 'CANCELLED') throw new Error('الموجة منتهية.');
    const busy = this.num(this.db.query<any>(
      `SELECT COUNT(*) AS n FROM pick_lists WHERE wave_id = ? AND status IN ('PICKING','PICKED','PACKED')`, [waveId])[0]?.n);
    if (busy > 0) throw new Error('لا يمكن إلغاء موجة بها قوائم بدأ التقاطها.');
    this.db.run(`UPDATE pick_lists SET status = 'CANCELLED', updated_at = datetime('now') WHERE wave_id = ? AND status = 'OPEN'`, [waveId]);
    this.db.run(`UPDATE pick_waves SET status = 'CANCELLED', updated_at = datetime('now') WHERE id = ?`, [waveId]);
    return this.getWaves().find((x) => x.id === waveId)!;
  }

  // ── Reads ──────────────────────────────────────────────────────────────────

  public getWaves(): PickWave[] {
    const actor = this.viewActor();
    const scope = this.branchAccess.sqlScope('wh.branch_id', undefined, actor);
    return this.db.query<any>(
      `SELECT w.*, (SELECT COUNT(*) FROM pick_lists p WHERE p.wave_id = w.id) AS listsCount
       FROM pick_waves w LEFT JOIN warehouses wh ON wh.id = w.warehouse_id
       WHERE ${scope.clause}
       ORDER BY w.created_at DESC, w.rowid DESC LIMIT 100`, scope.params)
      .map((r) => ({
        id: r.id, code: r.code, warehouseId: r.warehouse_id ?? null, status: r.status,
        notes: r.notes ?? null, listsCount: this.num(r.listsCount), createdAt: r.created_at,
      }));
  }

  private loadLists(rows: any[]): PickList[] {
    if (rows.length === 0) return [];
    const ids = rows.map((r) => r.id);
    const lines = this.db.query<any>(
      `SELECT l.*, p.name AS productName, p.barcode AS productBarcode,
              wl.barcode AS locationBarcode, wl.zone, wl.aisle, wl.shelf, wl.bin
       FROM pick_list_lines l
       JOIN products p ON p.id = l.product_id
       LEFT JOIN warehouse_locations wl ON wl.id = l.location_id
       WHERE l.pick_list_id IN (${ids.map(() => '?').join(',')})
       ORDER BY l.sort_key, l.rowid`, ids);
    return rows.map((r) => {
      const ls: PickLine[] = lines.filter((l) => l.pick_list_id === r.id).map((l) => ({
        id: l.id, orderItemId: l.order_item_id ?? null, productId: l.product_id,
        productName: l.productName, productBarcode: l.productBarcode ?? null,
        locationId: l.location_id ?? null, locationBarcode: l.locationBarcode ?? null,
        locationPath: l.location_id ? `${l.zone}-${l.aisle}-${l.shelf}-${l.bin}` : null,
        qtyRequired: this.num(l.qty_required), qtyPicked: this.num(l.qty_picked),
        done: this.num(l.qty_picked) >= this.num(l.qty_required) - EPS,
      }));
      return {
        id: r.id, code: r.code, waveId: r.wave_id ?? null, waveCode: r.waveCode ?? null,
        orderId: r.order_id, orderNumber: r.orderNumber, customerName: r.customerName ?? null,
        warehouseId: r.warehouse_id, warehouseName: r.warehouseName ?? null, status: r.status,
        assignedTo: r.assigned_to ?? null, packagesCount: r.packages_count ?? null,
        totalWeightKg: r.total_weight_kg ?? null, shortReason: r.short_reason ?? null,
        lines: ls, unallocatedLines: ls.filter((l) => !l.locationId).length, createdAt: r.created_at,
      };
    });
  }

  private listSelect(): string {
    return `SELECT pl.*, o.order_number AS orderNumber, c.name AS customerName, w.name AS warehouseName, pw.code AS waveCode
            FROM pick_lists pl
            JOIN orders o ON o.id = pl.order_id
            LEFT JOIN customers c ON c.id = o.customer_id
            LEFT JOIN warehouses w ON w.id = pl.warehouse_id
            LEFT JOIN pick_waves pw ON pw.id = pl.wave_id`;
  }

  public getPickLists(status?: PickListStatus): PickList[] {
    const actor = this.viewActor();
    const scope = this.branchAccess.sqlScope('o.branch_id', undefined, actor);
    const rows = this.db.query<any>(
      `${this.listSelect()} WHERE ${scope.clause} ${status ? 'AND pl.status = ?' : ''}
       ORDER BY pl.created_at DESC, pl.rowid DESC LIMIT 200`, [...scope.params, ...(status ? [status] : [])]);
    return this.loadLists(rows);
  }

  public getPickList(id: string): PickList | null {
    const actor = this.viewActor();
    const scope = this.branchAccess.sqlScope('o.branch_id', undefined, actor);
    return this.loadLists(this.db.query<any>(
      `${this.listSelect()} WHERE pl.id = ? AND ${scope.clause}`, [id, ...scope.params]))[0] || null;
  }

  // ── Execution ──────────────────────────────────────────────────────────────

  private mustGet(id: string): PickList {
    const list = this.getPickList(id);
    if (!list) throw new Error('قائمة الالتقاط غير موجودة.');
    return list;
  }

  public startPicking(id: string, assignedTo?: string): PickList {
    const actor = this.manageActor();
    const list = this.mustGet(id);
    if (list.status !== 'OPEN') throw new Error('يمكن بدء الالتقاط للقوائم المفتوحة فقط.');
    if (list.waveId) {
      const w = this.db.query<any>(`SELECT status FROM pick_waves WHERE id = ?`, [list.waveId])[0];
      if (w?.status !== 'RELEASED') throw new Error('أصدر الموجة أولًا قبل بدء الالتقاط.');
    }
    this.db.run(
      `UPDATE pick_lists SET status = 'PICKING', assigned_to = ?, updated_at = datetime('now') WHERE id = ?`,
      [assignedTo?.trim() || actor.fullName || actor.username, id]);
    return this.mustGet(id);
  }

  /**
   * Scan verification. Lines bound to a bin require the bin barcode, so
   * picking from the wrong shelf is rejected. Auto-advances to PICKED when
   * every line is complete.
   */
  public scan(id: string, input: { productBarcode: string; locationBarcode?: string; qty?: number }): PickList {
    this.manageActor();
    const list = this.mustGet(id);
    if (list.status !== 'PICKING') throw new Error('ابدأ الالتقاط أولًا.');
    const productBarcode = input.productBarcode?.trim();
    if (!productBarcode) throw new Error('امسح باركود الصنف.');
    const qty = input.qty === undefined ? 1 : Number(input.qty);
    if (!Number.isFinite(qty) || qty <= 0) throw new Error('الكمية يجب أن تكون أكبر من صفر.');

    const candidates = list.lines.filter((l) => l.productBarcode === productBarcode && !l.done);
    if (candidates.length === 0) {
      const known = list.lines.some((l) => l.productBarcode === productBarcode);
      throw new Error(known ? 'تم التقاط كامل الكمية المطلوبة لهذا الصنف.' : 'هذا الصنف غير موجود في قائمة الالتقاط.');
    }
    const locationBarcode = input.locationBarcode?.trim();
    let line = locationBarcode ? candidates.find((l) => l.locationBarcode === locationBarcode) : undefined;
    if (!line) {
      const needsBin = candidates.some((l) => l.locationId);
      if (needsBin && !locationBarcode) throw new Error('امسح باركود الموقع (الرف) قبل الالتقاط.');
      if (locationBarcode) throw new Error('موقع خاطئ: الصنف غير مطلوب من هذا الموقع.');
      line = candidates.find((l) => !l.locationId);
    }
    if (!line) throw new Error('لا يوجد سطر مطابق للالتقاط.');
    if (qty > line.qtyRequired - line.qtyPicked + EPS) {
      throw new Error(`الكمية تتجاوز المطلوب (المتبقي ${Math.round((line.qtyRequired - line.qtyPicked) * 1000) / 1000}).`);
    }
    this.db.run(`UPDATE pick_list_lines SET qty_picked = qty_picked + ? WHERE id = ?`, [qty, line.id]);
    const after = this.mustGet(id);
    if (after.lines.every((l) => l.done)) {
      this.db.run(`UPDATE pick_lists SET status = 'PICKED', updated_at = datetime('now') WHERE id = ?`, [id]);
      return this.mustGet(id);
    }
    return after;
  }

  /** Finish picking with shortages; a reason is mandatory. */
  public finishShort(id: string, reason: string): PickList {
    this.manageActor();
    const list = this.mustGet(id);
    if (list.status !== 'PICKING') throw new Error('الإنهاء بنقص متاح أثناء الالتقاط فقط.');
    if (!reason?.trim()) throw new Error('سبب النقص مطلوب.');
    if (!list.lines.some((l) => l.qtyPicked > EPS)) throw new Error('لم يتم التقاط أي كمية؛ ألغِ القائمة بدلًا من ذلك.');
    this.db.run(
      `UPDATE pick_lists SET status = 'PICKED', short_reason = ?, updated_at = datetime('now') WHERE id = ?`,
      [reason.trim(), id]);
    return this.mustGet(id);
  }

  public pack(id: string, input: { packagesCount: number; totalWeightKg?: number }): PickList {
    this.manageActor();
    const list = this.mustGet(id);
    if (list.status !== 'PICKED') throw new Error('التعبئة بعد اكتمال الالتقاط فقط.');
    const packages = Math.floor(Number(input.packagesCount));
    if (!Number.isFinite(packages) || packages < 1) throw new Error('عدد الطرود يجب ألا يقل عن 1.');
    const weight = input.totalWeightKg === undefined || input.totalWeightKg === null ? null : Number(input.totalWeightKg);
    if (weight !== null && (!Number.isFinite(weight) || weight < 0)) throw new Error('الوزن غير صالح.');
    this.db.run(
      `UPDATE pick_lists SET status = 'PACKED', packages_count = ?, total_weight_kg = ?, updated_at = datetime('now') WHERE id = ?`,
      [packages, weight, id]);
    return this.mustGet(id);
  }

  /** Close staging; completes the wave when all its lists are finished. */
  public close(id: string): PickList {
    this.manageActor();
    const list = this.mustGet(id);
    if (list.status !== 'PACKED') throw new Error('أغلق التجهيز بعد التعبئة فقط.');
    this.db.run(`UPDATE pick_lists SET status = 'CLOSED', updated_at = datetime('now') WHERE id = ?`, [id]);
    if (list.waveId) {
      const open = this.num(this.db.query<any>(
        `SELECT COUNT(*) AS n FROM pick_lists WHERE wave_id = ? AND status NOT IN ('CLOSED','CANCELLED')`, [list.waveId])[0]?.n);
      if (open === 0) this.db.run(`UPDATE pick_waves SET status = 'COMPLETED', updated_at = datetime('now') WHERE id = ?`, [list.waveId]);
    }
    return this.mustGet(id);
  }

  public cancel(id: string, reason: string): PickList {
    this.manageActor();
    const list = this.mustGet(id);
    if (list.status === 'CLOSED' || list.status === 'CANCELLED') throw new Error('القائمة منتهية.');
    if (!reason?.trim()) throw new Error('سبب الإلغاء مطلوب.');
    this.db.run(
      `UPDATE pick_lists SET status = 'CANCELLED', short_reason = ?, updated_at = datetime('now') WHERE id = ?`,
      [reason.trim(), id]);
    return this.mustGet(id);
  }
}
