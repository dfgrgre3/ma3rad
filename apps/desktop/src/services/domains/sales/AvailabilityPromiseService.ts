import { v4 as uuidv4 } from 'uuid';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { PermissionService } from '../auth/PermissionService';
import { BranchAccessService } from '../auth/BranchAccessService';
import { ReservationService } from './ReservationService';
import type { User } from '../../../types/auth/identity';

/**
 * SAL-06 — available / capable to promise.
 *
 * ATP = (on-hand − reserved) now + scheduled receipts (open purchase orders,
 * open production orders) by date. Reservations are treated as the committed
 * demand; open sales orders are not subtracted again.
 *
 * CTP covers the shortfall ATP cannot: materials (BOM components, shortage
 * waits for the component lead time), then routing time against work-center
 * capacity (hours/day) after the existing queue.
 *
 * Every answer is an ESTIMATE until a production schedule is confirmed.
 */

export interface AtpEvent { date: string; qty: number; kind: 'ON_HAND' | 'PURCHASE' | 'PRODUCTION'; ref: string | null }

export interface CtpDetail {
  hasBom: boolean;
  shortfall: number;
  materialsReadyDate: string | null;
  materialShortages: Array<{ productId: string; productName: string; missing: number; leadTimeDays: number | null }>;
  productionDays: number | null;
  queueDays: number | null;
  readyDate: string | null;
  bottleneck: string | null;
  notes: string[];
}

export interface PromiseResult {
  productId: string;
  productName: string;
  quantity: number;
  requestedDate: string | null;
  availableNow: number;
  atpTimeline: AtpEvent[];
  /** Quantity covered by stock + scheduled receipts by the answer date. */
  atpQty: number;
  atpDate: string | null;
  ctp: CtpDetail | null;
  basis: 'ATP' | 'CTP' | 'MIXED' | 'NONE';
  promiseDate: string | null;
  meetsRequestedDate: boolean | null;
  estimate: true;
  notes: string[];
}

export interface AvailabilityCheck {
  id: string;
  productId: string;
  productName: string;
  quantity: number;
  warehouseId: string | null;
  requestedDate: string | null;
  promiseDate: string | null;
  basis: string;
  status: 'ESTIMATE' | 'HOLD' | 'RELEASED';
  reservationId: string | null;
  createdAt: string;
}

const DAY = 86400000;
const addDays = (date: string, n: number): string => new Date(new Date(`${date}T00:00:00Z`).getTime() + n * DAY).toISOString().slice(0, 10);
const todayStr = () => new Date().toISOString().slice(0, 10);
const round3 = (n: number) => Math.round(n * 1000) / 1000;
const HOLD_DAYS = 3;

export class AvailabilityPromiseService {
  private db = DatabaseManager.getInstance();
  private branchAccess = new BranchAccessService();

  private viewActor() {
    const actor = AuthService.requireAuth();
    try {
      PermissionService.require(actor, 'inventory.view');
    } catch {
      PermissionService.require(actor, 'sales.view');
    }
    return actor;
  }

  private warehouseIds(actor: User, warehouseId?: string): string[] {
    if (warehouseId) {
      this.branchAccess.requireWarehouseAccess(warehouseId, actor);
      return [warehouseId];
    }
    const scope = this.branchAccess.sqlScope('branch_id', undefined, actor);
    return this.db.query<any>(`SELECT id FROM warehouses WHERE is_active = 1 AND ${scope.clause}`, scope.params).map((r) => r.id);
  }

  /** Warehouses a user can pick from for a promise check. */
  public getWarehouses(): Array<{ id: string; name: string }> {
    const actor = this.viewActor();
    const scope = this.branchAccess.sqlScope('branch_id', undefined, actor);
    return this.db.query<any>(`SELECT id, name FROM warehouses WHERE is_active = 1 AND ${scope.clause} ORDER BY name`, scope.params)
      .map((r) => ({ id: r.id, name: r.name }));
  }

  private stock(productId: string, warehouses: string[]): number {
    if (warehouses.length === 0) return 0;
    const row = this.db.query<any>(
      `SELECT COALESCE(SUM(quantity_m2 - reserved_m2), 0) AS q FROM warehouse_stock
       WHERE product_id = ? AND warehouse_id IN (${warehouses.map(() => '?').join(',')})`, [productId, ...warehouses])[0];
    return Math.max(0, Number(row?.q) || 0);
  }

  private buildAtp(productId: string, warehouses: string[], leadDays: number): AtpEvent[] {
    const today = todayStr();
    const events: AtpEvent[] = [];
    const now = this.stock(productId, warehouses);
    if (now > 0) events.push({ date: today, qty: round3(now), kind: 'ON_HAND', ref: null });
    if (warehouses.length === 0) return events;
    const ph = warehouses.map(() => '?').join(',');
    const pos = this.db.query<any>(
      `SELECT po.order_number, po.expected_date, po.date, poi.quantity_m2 - poi.received_m2 AS remaining
       FROM purchase_order_items poi JOIN purchase_orders po ON po.id = poi.purchase_order_id
       WHERE poi.product_id = ? AND po.status IN ('SENT','CONFIRMED','PARTIAL') AND po.warehouse_id IN (${ph})
         AND poi.quantity_m2 - poi.received_m2 > 0`, [productId, ...warehouses]);
    for (const p of pos) {
      const d = p.expected_date || addDays(p.date || today, leadDays);
      events.push({ date: d < today ? today : d, qty: round3(Number(p.remaining)), kind: 'PURCHASE', ref: p.order_number });
    }
    const wos = this.db.query<any>(
      `SELECT order_number, due_date, quantity - produced_qty AS remaining FROM production_orders
       WHERE product_id = ? AND status IN ('PLANNED','RELEASED','IN_PROGRESS') AND quantity - produced_qty > 0
         AND (warehouse_id IS NULL OR warehouse_id IN (${ph}))`, [productId, ...warehouses]);
    for (const w of wos) {
      const d = w.due_date || addDays(today, 7);
      events.push({ date: d < today ? today : d, qty: round3(Number(w.remaining)), kind: 'PRODUCTION', ref: w.order_number });
    }
    return events.sort((a, b) => a.date.localeCompare(b.date));
  }

  private buildCtp(productId: string, shortfall: number, warehouses: string[]): CtpDetail {
    const today = todayStr();
    const detail: CtpDetail = {
      hasBom: false, shortfall: round3(shortfall), materialsReadyDate: null, materialShortages: [],
      productionDays: null, queueDays: null, readyDate: null, bottleneck: null, notes: [],
    };
    const bom = this.db.query<any>(
      `SELECT id FROM bills_of_materials WHERE product_id = ? AND status = 'ACTIVE' ORDER BY updated_at DESC LIMIT 1`, [productId])[0];
    if (!bom) { detail.notes.push('لا توجد قائمة مواد فعّالة للصنف؛ لا يمكن حساب قدرة التصنيع.'); return detail; }
    detail.hasBom = true;

    // Materials.
    const comps = this.db.query<any>(
      `SELECT bi.component_product_id AS id, bi.quantity, p.name, p.lead_time_days AS lead
       FROM bom_items bi JOIN products p ON p.id = bi.component_product_id WHERE bi.bom_id = ?`, [bom.id]);
    let materialsDelay = 0;
    for (const c of comps) {
      const need = Number(c.quantity) * shortfall;
      const have = this.stock(c.id, warehouses);
      if (have + 1e-9 >= need) continue;
      const lead = c.lead === null || c.lead === undefined ? null : Number(c.lead);
      detail.materialShortages.push({ productId: c.id, productName: c.name, missing: round3(need - have), leadTimeDays: lead });
      if (lead === null) detail.notes.push(`مدة توريد الخامة "${c.name}" غير محددة؛ التاريخ أدنى تقدير.`);
      materialsDelay = Math.max(materialsDelay, lead ?? 0);
    }
    detail.materialsReadyDate = addDays(today, materialsDelay);

    // Routing time vs capacity (sequential operations) and existing queue.
    const ops = this.db.query<any>(
      `SELECT bo.work_center_id AS wc, bo.minutes_per_unit AS mpu, w.name, w.capacity_per_day AS cap
       FROM bom_operations bo JOIN work_centers w ON w.id = bo.work_center_id WHERE bo.bom_id = ? ORDER BY bo.sequence`, [bom.id]);
    if (ops.length === 0) {
      detail.notes.push('قائمة المواد بلا عمليات تشغيل؛ لم تُحسب مدة التصنيع.');
      detail.readyDate = detail.materialsReadyDate;
      return detail;
    }
    let days = 0; let queue = 0; let worst = 0;
    for (const o of ops) {
      const cap = Number(o.cap) || 0;
      if (cap <= 0) { detail.notes.push(`طاقة مركز العمل "${o.name}" غير محددة؛ لم تُحتسب مدته.`); continue; }
      const daily = cap * 60;
      const opDays = (Number(o.mpu) * shortfall) / daily;
      days += opDays;
      if (opDays > worst) { worst = opDays; detail.bottleneck = o.name; }
      const queued = Number(this.db.query<any>(
        `SELECT COALESCE(SUM(MAX(planned_minutes - actual_minutes, 0)), 0) AS m FROM production_order_operations
         WHERE work_center_id = ? AND status IN ('PENDING','IN_PROGRESS')`, [o.wc])[0]?.m) || 0;
      queue = Math.max(queue, queued / daily);
    }
    detail.productionDays = Math.round(days * 10) / 10;
    detail.queueDays = Math.round(queue * 10) / 10;
    detail.readyDate = addDays(detail.materialsReadyDate, Math.ceil(days + queue));
    return detail;
  }

  /** Estimate when `quantity` can be promised, from stock/receipts first, then production. */
  public check(input: { productId: string; quantity: number; requestedDate?: string; warehouseId?: string }): PromiseResult {
    const actor = this.viewActor();
    const quantity = Number(input.quantity);
    if (!Number.isFinite(quantity) || quantity <= 0) throw new Error('الكمية يجب أن تكون أكبر من صفر.');
    if (input.requestedDate && !/^\d{4}-\d{2}-\d{2}$/.test(input.requestedDate)) throw new Error('تاريخ الطلب غير صالح.');
    const product = this.db.query<any>(`SELECT id, name, lead_time_days AS lead FROM products WHERE id = ?`, [input.productId])[0];
    if (!product) throw new Error('الصنف غير موجود.');
    const warehouses = this.warehouseIds(actor, input.warehouseId);
    if (warehouses.length === 0) throw new Error('لا توجد مخازن ضمن نطاق صلاحياتك.');

    const timeline = this.buildAtp(input.productId, warehouses, Number(product.lead) || 7);
    const availableNow = round3(timeline.filter((e) => e.kind === 'ON_HAND').reduce((s, e) => s + e.qty, 0));
    const notes: string[] = ['النتيجة تقديرية حتى تأكيد جدول الإنتاج والتوريد.'];

    let cum = 0; let atpDate: string | null = null;
    for (const e of timeline) {
      cum += e.qty;
      if (cum + 1e-9 >= quantity) { atpDate = e.date; break; }
    }
    const covered = round3(Math.min(cum, quantity));
    const requested = input.requestedDate || null;
    const atpByRequested = requested
      ? round3(timeline.filter((e) => e.date <= requested).reduce((s, e) => s + e.qty, 0)) : null;

    let basis: PromiseResult['basis'] = 'NONE';
    let promise: string | null = null;
    let ctp: CtpDetail | null = null;
    if (atpDate) {
      basis = 'ATP'; promise = atpDate;
    } else {
      const shortfall = quantity - cum;
      ctp = this.buildCtp(input.productId, shortfall, warehouses);
      if (ctp.readyDate) {
        basis = cum > 0 ? 'MIXED' : 'CTP';
        // Full quantity needs the later of the stock side and the production side.
        const lastAtp = timeline.length ? timeline[timeline.length - 1].date : todayStr();
        promise = cum > 0 && lastAtp > ctp.readyDate ? lastAtp : ctp.readyDate;
      } else {
        notes.push('لا يمكن تقدير تاريخ: الكمية تتجاوز المتاح ولا توجد قدرة تصنيع محسوبة.');
      }
    }
    return {
      productId: product.id, productName: product.name, quantity: round3(quantity), requestedDate: requested,
      availableNow, atpTimeline: timeline, atpQty: covered, atpDate, ctp, basis, promiseDate: promise,
      meetsRequestedDate: requested && promise ? promise <= requested : (requested ? false : null),
      estimate: true,
      notes: atpByRequested !== null && !atpDate
        ? [...notes, `المتاح بحلول ${requested}: ${atpByRequested}.`] : notes,
    };
  }

  /** Persist an answer; optionally place a tentative hold on the stock-backed part. */
  public async save(input: { productId: string; quantity: number; requestedDate?: string; warehouseId?: string; customerId?: string; hold?: boolean; notes?: string }): Promise<AvailabilityCheck> {
    const actor = this.viewActor();
    const result = this.check(input);
    const id = `sac_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    let reservationId: string | null = null;
    let status: AvailabilityCheck['status'] = 'ESTIMATE';
    if (input.hold) {
      if (!input.warehouseId) throw new Error('اختر المخزن لتنفيذ الحجز المبدئي.');
      const qty = Math.min(result.availableNow, result.quantity);
      if (qty <= 0) throw new Error('لا يوجد رصيد متاح حاليًا للحجز المبدئي.');
      const reservation = await new ReservationService().createReservation({
        productId: input.productId, warehouseId: input.warehouseId, quantityM2: qty, referenceType: 'MANUAL',
        referenceId: id, expiresAt: addDays(todayStr(), HOLD_DAYS), notes: `حجز مبدئي لوعد تسليم (${HOLD_DAYS} أيام)`,
      });
      reservationId = reservation.id;
      status = 'HOLD';
    }
    await this.db.runAsync(
      `INSERT INTO sales_availability_checks
        (id, product_id, quantity, warehouse_id, requested_date, promise_date, basis, result_json, status,
         reservation_id, customer_id, notes, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, input.productId, result.quantity, input.warehouseId || null, result.requestedDate, result.promiseDate,
       result.basis, JSON.stringify(result), status, reservationId, input.customerId || null,
       input.notes?.trim() || null, actor.id]);
    return this.getChecks().find((c) => c.id === id)!;
  }

  public getChecks(limit = 50): AvailabilityCheck[] {
    const actor = this.viewActor();
    const scope = this.branchAccess.sqlScope('w.branch_id', undefined, actor);
    return this.db.query<any>(
      `SELECT c.*, p.name AS productName FROM sales_availability_checks c
       JOIN products p ON p.id = c.product_id
       LEFT JOIN warehouses w ON w.id = c.warehouse_id
       WHERE (c.warehouse_id IS NULL AND c.created_by = ?) OR (c.warehouse_id IS NOT NULL AND ${scope.clause})
       ORDER BY c.created_at DESC, c.rowid DESC LIMIT ?`, [actor.id, ...scope.params, limit])
      .map((r) => ({
        id: r.id, productId: r.product_id, productName: r.productName, quantity: Number(r.quantity),
        warehouseId: r.warehouse_id ?? null, requestedDate: r.requested_date ?? null, promiseDate: r.promise_date ?? null,
        basis: r.basis, status: r.status, reservationId: r.reservation_id ?? null, createdAt: r.created_at,
      }));
  }

  /** Release the tentative hold (frees the reservation). */
  public async releaseHold(checkId: string): Promise<AvailabilityCheck> {
    this.viewActor();
    const row = (await this.db.queryAsync<any>(`SELECT id, status, reservation_id FROM sales_availability_checks WHERE id = ?`, [checkId]))[0];
    if (!row) throw new Error('الوعد غير موجود.');
    if (row.status !== 'HOLD' || !row.reservation_id) throw new Error('لا يوجد حجز مبدئي نشط.');
    try { await new ReservationService().releaseReservation(row.reservation_id); } catch (e: any) {
      if (!/غير نشط/.test(e?.message || '')) throw e;
    }
    await this.db.runAsync(`UPDATE sales_availability_checks SET status = 'RELEASED' WHERE id = ?`, [checkId]);
    return this.getChecks().find((c) => c.id === checkId)!;
  }

  /** Recompute a stored check with today's data (إعادة حساب). */
  public recalc(checkId: string): PromiseResult {
    this.viewActor();
    const row = this.db.query<any>(`SELECT product_id, quantity, requested_date, warehouse_id FROM sales_availability_checks WHERE id = ?`, [checkId])[0];
    if (!row) throw new Error('الوعد غير موجود.');
    return this.check({ productId: row.product_id, quantity: row.quantity, requestedDate: row.requested_date || undefined, warehouseId: row.warehouse_id || undefined });
  }
}
