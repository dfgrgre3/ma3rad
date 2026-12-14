import { v4 as uuidv4 } from 'uuid';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { localDateString } from '../../../utils/shared/date';
import { AuthService } from '../auth/AuthService';
import { BranchAccessService } from '../auth/BranchAccessService';
import { ModuleRegistryService } from '../config/ModuleRegistryService';
import { PermissionService } from '../auth/PermissionService';
import { writeAuditLog } from '../security/auditWriter';
import { InventoryService } from '../inventory/InventoryService';
import { RestaurantWasteService } from './RestaurantWasteService';
import { round2 } from './restaurantMoney';

export type CountType = 'FULL' | 'PARTIAL' | 'DAILY_SENSITIVE' | 'SURPRISE';
export type CountStatus = 'DRAFT' | 'SUBMITTED' | 'APPROVED' | 'REJECTED';
export type QuarantineStatus = 'HELD' | 'RELEASED' | 'DISPOSAL_PENDING' | 'DISPOSED';

export const COUNT_TYPE_LABEL: Record<CountType, string> = {
  FULL: 'جرد كامل', PARTIAL: 'جرد جزئي', DAILY_SENSITIVE: 'جرد يومي للمواد الحساسة', SURPRISE: 'جرد مفاجئ',
};

export interface ExpiryLotRow {
  lotId: string; productId: string; productName: string; warehouseId: string | null; warehouseName: string | null;
  lotNumber: string | null; expiryDate: string; quantityRemaining: number; unitCost: number; value: number;
  daysToExpiry: number; isExpired: boolean; isNearExpiry: boolean;
  /** 1 = must be consumed first for this product + warehouse (First-Expired-First-Out). */
  fefoRank: number; fefoAlert: boolean;
  quarantineId: string | null; quarantineStatus: QuarantineStatus | null; quarantineReason: string | null; wasteId: string | null;
}

export interface ExpiryOverview {
  alertDays: number;
  lots: ExpiryLotRow[];
  expiredCount: number; expiredValue: number; nearCount: number; nearValue: number; heldCount: number; fefoAlertCount: number;
}

export interface StockCountLine {
  id: string; productId: string; productName: string; sku: string | null; bookQty: number; countedQty: number | null;
  differenceQty: number; unitCost: number; differenceValue: number; adjustmentId: string | null;
}

export interface StockCount {
  id: string; countNumber: string; countType: CountType; warehouseId: string; warehouseName: string; date: string; status: CountStatus;
  notes: string | null; rejectionReason: string | null; createdByName: string | null; approvedByName: string | null;
  lineCount: number; differenceValue: number; lines?: StockCountLine[];
}

const major = (v: number | null | undefined) => Number(v || 0) / 100;

/**
 * Restaurant stock control: expiry / FEFO / quarantine / disposal and physical counts.
 * Disposal never touches stock directly — it goes through a restaurant waste record, so the lot is only
 * written off once the waste is approved and the stock movement posted. Count differences are posted through
 * the standard stock-adjustment workflow (policy + approval), and every operation carries a reference number.
 */
export class RestaurantStockControlService {
  private db = DatabaseManager.getInstance();
  private branchAccess = new BranchAccessService();

  private requirePermission(permission: string) {
    ModuleRegistryService.assertModuleEnabled('restaurant');
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, permission);
    return actor;
  }

  private audit(actor: { id: string; fullName: string }, action: string, recordId: string, oldValues: object | null, newValues: object | null) {
    writeAuditLog({
      userId: actor.id, userName: actor.fullName, action, module: 'RESTAURANT', recordId,
      oldValues: oldValues ? JSON.stringify(oldValues) : undefined,
      newValues: newValues ? JSON.stringify(newValues) : undefined, source: 'RESTAURANT',
    });
  }

  // ── Expiry / FEFO / quarantine ───────────────────────────────────────────

  public getExpiryOverview(alertDays = 7): ExpiryOverview {
    const actor = this.requirePermission('restaurant.view');
    const scope = this.branchAccess.warehouseBranchScope('w', undefined, actor);
    const today = localDateString();
    const rows = this.db.query<any>(
      `SELECT l.id AS lotId, l.product_id AS productId, p.name AS productName, l.warehouse_id AS warehouseId, w.name AS warehouseName,
              l.lot_number AS lotNumber, l.expiry_date AS expiryDate, l.quantity_remaining AS qty, l.cost_price AS cost,
              CAST(julianday(l.expiry_date) - julianday(?) AS INTEGER) AS days,
              q.id AS quarantineId, q.status AS quarantineStatus, q.reason AS quarantineReason, q.waste_id AS wasteId
       FROM product_expiry_lots l
       JOIN products p ON p.id = l.product_id
       JOIN warehouses w ON w.id = l.warehouse_id
       LEFT JOIN restaurant_lot_quarantine q ON q.lot_id = l.id AND q.status IN ('HELD','DISPOSAL_PENDING')
       WHERE l.quantity_remaining > 0 AND ${scope.clause}
       ORDER BY l.product_id, l.warehouse_id, l.expiry_date, l.received_date`,
      [today, ...scope.params]
    );
    const rankKey = new Map<string, number>();
    const groupSize = new Map<string, number>();
    for (const r of rows) groupSize.set(`${r.productId}|${r.warehouseId}`, (groupSize.get(`${r.productId}|${r.warehouseId}`) ?? 0) + 1);
    const lots = rows.map((r: any): ExpiryLotRow => {
      const key = `${r.productId}|${r.warehouseId}`;
      const rank = (rankKey.get(key) ?? 0) + 1;
      rankKey.set(key, rank);
      const unitCost = major(r.cost);
      const isExpired = r.days < 0;
      const isNear = !isExpired && r.days <= alertDays;
      return {
        lotId: r.lotId, productId: r.productId, productName: r.productName, warehouseId: r.warehouseId, warehouseName: r.warehouseName,
        lotNumber: r.lotNumber, expiryDate: r.expiryDate, quantityRemaining: Number(r.qty), unitCost, value: round2(Number(r.qty) * unitCost),
        daysToExpiry: r.days, isExpired, isNearExpiry: isNear, fefoRank: rank,
        fefoAlert: rank === 1 && (isNear || isExpired) && (groupSize.get(key) ?? 0) > 1 && !r.quarantineStatus,
        quarantineId: r.quarantineId ?? null, quarantineStatus: r.quarantineStatus ?? null,
        quarantineReason: r.quarantineReason ?? null, wasteId: r.wasteId ?? null,
      };
    });
    const sum = (list: ExpiryLotRow[]) => round2(list.reduce((s, l) => s + l.value, 0));
    const expired = lots.filter((l) => l.isExpired);
    const near = lots.filter((l) => l.isNearExpiry);
    return {
      alertDays, lots, expiredCount: expired.length, expiredValue: sum(expired), nearCount: near.length, nearValue: sum(near),
      heldCount: lots.filter((l) => l.quarantineStatus).length, fefoAlertCount: lots.filter((l) => l.fefoAlert).length,
    };
  }

  private getLot(lotId: string) {
    const lot = this.db.query<any>(
      `SELECT l.id, l.product_id AS productId, l.warehouse_id AS warehouseId, l.lot_number AS lotNumber, l.expiry_date AS expiryDate,
              l.quantity_remaining AS qty, p.name AS productName
       FROM product_expiry_lots l JOIN products p ON p.id = l.product_id WHERE l.id = ?`, [lotId]
    )[0];
    if (!lot) throw new Error('التشغيلة غير موجودة.');
    if (!lot.warehouseId) throw new Error('التشغيلة غير مرتبطة بمخزن.');
    return lot as { id: string; productId: string; warehouseId: string; lotNumber: string | null; expiryDate: string; qty: number; productName: string };
  }

  /** Quarantine a lot: it is held back from FEFO consumption until released or disposed. */
  public holdLot(lotId: string, reason: string): string {
    const actor = this.requirePermission('restaurant.waste.manage');
    const lot = this.getLot(lotId);
    this.branchAccess.requireWarehouseAuthorization(lot.warehouseId, actor);
    if (!reason.trim()) throw new Error('اكتب سبب الحجر.');
    if (this.db.query(`SELECT 1 FROM restaurant_lot_quarantine WHERE lot_id = ? AND status IN ('HELD','DISPOSAL_PENDING')`, [lotId])[0]) {
      throw new Error('التشغيلة محجورة بالفعل.');
    }
    const id = `rlq_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    this.db.run(
      `INSERT INTO restaurant_lot_quarantine (id, lot_id, status, reason, quantity, created_by) VALUES (?, ?, 'HELD', ?, ?, ?)`,
      [id, lotId, reason.trim(), lot.qty, actor.id]
    );
    this.audit(actor, 'حجر تشغيلة', id, null, { lotId, lotNumber: lot.lotNumber, product: lot.productName, quantity: lot.qty, reason: reason.trim() });
    return id;
  }

  public releaseLot(quarantineId: string, reason?: string): void {
    const actor = this.requirePermission('restaurant.waste.approve');
    if (!reason?.trim()) throw new Error('سبب الإفراج عن التشغيلة مطلوب.');
    const row = this.db.query<any>(`SELECT id, lot_id AS lotId, status FROM restaurant_lot_quarantine WHERE id = ?`, [quarantineId])[0];
    if (!row) throw new Error('سجل الحجر غير موجود.');
    if (row.status !== 'HELD') throw new Error('لا يمكن الإفراج إلا عن تشغيلة محجورة.');
    const lot = this.getLot(row.lotId);
    this.branchAccess.requireWarehouseAuthorization(lot.warehouseId, actor);
    if (lot.expiryDate < localDateString()) throw new Error('لا يمكن الإفراج عن تشغيلة منتهية الصلاحية — يجب التخلص منها.');
    this.db.run(
      `UPDATE restaurant_lot_quarantine
       SET status = 'RELEASED', release_reason = ?, resolved_by = ?, resolved_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [reason.trim(), actor.id, quarantineId]
    );
    this.audit(actor, 'الإفراج عن تشغيلة محجورة', quarantineId, { status: row.status }, { status: 'RELEASED', reason: reason.trim() });
  }

  /**
   * Dispose of a lot: creates a waste record for the remaining quantity and sends it for approval.
   * The lot is written off only when that waste is approved (see RestaurantWasteService.approve).
   */
  public disposeLot(lotId: string, reason?: string): { wasteId: string; wasteNumber: string } {
    const actor = this.requirePermission('restaurant.waste.manage');
    const lot = this.getLot(lotId);
    this.branchAccess.requireWarehouseAuthorization(lot.warehouseId, actor);
    if (lot.qty <= 0) throw new Error('لا توجد كمية متبقية في التشغيلة.');
    const existing = this.db.query<{ id: string; status: string }>(
      `SELECT id, status FROM restaurant_lot_quarantine WHERE lot_id = ? AND status = 'DISPOSAL_PENDING'`, [lotId])[0];
    if (existing) throw new Error('التخلص من هذه التشغيلة قيد الاعتماد بالفعل.');
    const expired = lot.expiryDate < localDateString();
    const reasonId = expired ? 'rwr_expired' : 'rwr_quarantine_disposal';
    const waste = new RestaurantWasteService();
    const note = `تشغيلة ${lot.lotNumber ?? lot.id} (تنتهي ${lot.expiryDate})${reason?.trim() ? ` — ${reason.trim()}` : ''}`;
    const draft = waste.saveDraft({ warehouseId: lot.warehouseId, productId: lot.productId, quantity: lot.qty, reasonId, notes: note });
    waste.submitForApproval(draft.id);
    const held = this.db.query<{ id: string }>(`SELECT id FROM restaurant_lot_quarantine WHERE lot_id = ? AND status = 'HELD'`, [lotId])[0];
    if (held) {
      this.db.run(`UPDATE restaurant_lot_quarantine SET status = 'DISPOSAL_PENDING', waste_id = ?, quantity = ? WHERE id = ?`, [draft.id, lot.qty, held.id]);
    } else {
      this.db.run(
        `INSERT INTO restaurant_lot_quarantine (id, lot_id, status, reason, quantity, waste_id, created_by) VALUES (?, ?, 'DISPOSAL_PENDING', ?, ?, ?, ?)`,
        [`rlq_${uuidv4().replace(/-/g, '').slice(0, 12)}`, lotId, reason?.trim() || (expired ? 'منتهي الصلاحية' : 'تخلص'), lot.qty, draft.id, actor.id]
      );
    }
    this.audit(actor, 'طلب التخلص من تشغيلة', draft.id, null, { lotId, wasteNumber: draft.wasteNumber, quantity: lot.qty });
    return { wasteId: draft.id, wasteNumber: draft.wasteNumber };
  }

  // ── Counts ───────────────────────────────────────────────────────────────

  private mapCount(r: any): StockCount {
    return {
      id: r.id, countNumber: r.countNumber, countType: r.countType, warehouseId: r.warehouseId, warehouseName: r.warehouseName, date: r.date,
      status: r.status, notes: r.notes ?? null, rejectionReason: r.rejectionReason ?? null, createdByName: r.createdByName ?? null,
      approvedByName: r.approvedByName ?? null, lineCount: Number(r.lineCount || 0), differenceValue: round2(major(r.diffMinor)),
    };
  }

  public getCounts(status?: CountStatus): StockCount[] {
    const actor = this.requirePermission('restaurant.view');
    const scope = this.branchAccess.warehouseBranchScope('w', undefined, actor);
    return this.db.query<any>(
      `SELECT c.id, c.count_number AS countNumber, c.count_type AS countType, c.warehouse_id AS warehouseId, w.name AS warehouseName, c.date,
              c.status, c.notes, c.rejection_reason AS rejectionReason, cu.full_name AS createdByName, au.full_name AS approvedByName,
              (SELECT COUNT(*) FROM restaurant_stock_count_lines l WHERE l.count_id = c.id) AS lineCount,
              (SELECT COALESCE(SUM((COALESCE(l.counted_qty, l.book_qty) - l.book_qty) * l.unit_cost), 0)
                 FROM restaurant_stock_count_lines l WHERE l.count_id = c.id) AS diffMinor
       FROM restaurant_stock_counts c JOIN warehouses w ON w.id = c.warehouse_id
       LEFT JOIN users cu ON cu.id = c.created_by LEFT JOIN users au ON au.id = c.approved_by
       WHERE ${scope.clause} ${status ? 'AND c.status = ?' : ''}
       ORDER BY c.date DESC, c.created_at DESC LIMIT 200`,
      status ? [...scope.params, status] : scope.params
    ).map((r) => this.mapCount(r));
  }

  public getCount(id: string): StockCount {
    const count = this.getCounts().find((c) => c.id === id);
    if (!count) throw new Error('عملية الجرد غير موجودة.');
    count.lines = this.db.query<any>(
      `SELECT l.id, l.product_id AS productId, p.name AS productName, p.sku, l.book_qty AS bookQty, l.counted_qty AS countedQty,
              l.unit_cost AS unitCost, l.adjustment_id AS adjustmentId
       FROM restaurant_stock_count_lines l JOIN products p ON p.id = l.product_id WHERE l.count_id = ? ORDER BY p.name`, [id]
    ).map((l: any): StockCountLine => {
      const counted = l.countedQty == null ? null : Number(l.countedQty);
      const diff = counted == null ? 0 : round2(counted - Number(l.bookQty));
      const unitCost = major(l.unitCost);
      return { id: l.id, productId: l.productId, productName: l.productName, sku: l.sku ?? null, bookQty: Number(l.bookQty), countedQty: counted,
        differenceQty: diff, unitCost, differenceValue: round2(diff * unitCost), adjustmentId: l.adjustmentId ?? null };
    });
    return count;
  }

  /** Open a count: book quantities are frozen at this moment. PARTIAL needs productIds; SURPRISE samples products at random. */
  public createCount(input: { countType: CountType; warehouseId: string; productIds?: string[]; notes?: string; sampleSize?: number }): StockCount {
    const actor = this.requirePermission('restaurant.waste.manage');
    if (!(input.countType in COUNT_TYPE_LABEL)) throw new Error('نوع الجرد غير صالح.');
    if (!input.warehouseId) throw new Error('اختر المخزن.');
    this.branchAccess.requireWarehouseAuthorization(input.warehouseId, actor);
    const stock = this.db.query<any>(
      `SELECT ws.product_id AS productId, ws.quantity_m2 AS qty, p.cost_price AS cost, COALESCE(p.track_expiry, 0) AS sensitive
       FROM warehouse_stock ws JOIN products p ON p.id = ws.product_id WHERE ws.warehouse_id = ? AND p.is_active = 1`, [input.warehouseId]
    );
    let picked = stock;
    if (input.countType === 'PARTIAL') {
      const ids = new Set(input.productIds ?? []);
      if (ids.size === 0) throw new Error('اختر الأصناف المراد جردها.');
      picked = stock.filter((s: any) => ids.has(s.productId));
    } else if (input.countType === 'DAILY_SENSITIVE') {
      picked = stock.filter((s: any) => Number(s.sensitive) === 1);
    } else if (input.countType === 'SURPRISE') {
      const n = Math.max(1, Math.min(input.sampleSize ?? 10, stock.length));
      picked = [...stock].sort(() => Math.random() - 0.5).slice(0, n);
    }
    if (picked.length === 0) throw new Error('لا توجد أصناف مطابقة لهذا النوع من الجرد في المخزن.');
    const id = `rsc_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    const branchId = this.db.query<{ b: string | null }>(`SELECT branch_id AS b FROM warehouses WHERE id = ?`, [input.warehouseId])[0]?.b ?? null;
    this.db.executeTransaction((tx) => {
      const number = tx.nextNumber('RSC');
      tx.run(
        `INSERT INTO restaurant_stock_counts (id, count_number, count_type, warehouse_id, branch_id, date, status, notes, created_by)
         VALUES (?, ?, ?, ?, ?, ?, 'DRAFT', ?, ?)`,
        [id, number, input.countType, input.warehouseId, branchId, localDateString(), input.notes?.trim() || null, actor.id]
      );
      for (const s of picked) {
        tx.run(
          `INSERT INTO restaurant_stock_count_lines (id, count_id, product_id, book_qty, unit_cost) VALUES (?, ?, ?, ?, ?)`,
          [`rscl_${uuidv4().replace(/-/g, '').slice(0, 12)}`, id, s.productId, Number(s.qty), Number(s.cost || 0)]
        );
      }
    });
    const created = this.getCount(id);
    this.audit(actor, 'فتح عملية جرد', id, null, { countNumber: created.countNumber, type: input.countType, lines: created.lineCount });
    return created;
  }

  public saveCountLines(countId: string, lines: Array<{ lineId: string; countedQty: number | null }>): StockCount {
    const actor = this.requirePermission('restaurant.waste.manage');
    const count = this.getCount(countId);
    if (count.status !== 'DRAFT' && count.status !== 'REJECTED') throw new Error('لا يمكن تعديل جرد قيد الاعتماد أو معتمد.');
    for (const l of lines) {
      if (l.countedQty != null && (!Number.isFinite(l.countedQty) || l.countedQty < 0)) throw new Error('الكمية المعدودة غير صالحة.');
      this.db.run(`UPDATE restaurant_stock_count_lines SET counted_qty = ? WHERE id = ? AND count_id = ?`, [l.countedQty, l.lineId, countId]);
    }
    if (count.status === 'REJECTED') this.db.run(`UPDATE restaurant_stock_counts SET status = 'DRAFT', rejection_reason = NULL WHERE id = ?`, [countId]);
    this.audit(actor, 'تسجيل كميات الجرد', countId, null, { countNumber: count.countNumber, lines: lines.length });
    return this.getCount(countId);
  }

  public submitCount(countId: string): StockCount {
    const actor = this.requirePermission('restaurant.waste.manage');
    const count = this.getCount(countId);
    if (count.status !== 'DRAFT') throw new Error('الجرد ليس مسودة.');
    if (count.lines!.some((l) => l.countedQty == null)) throw new Error('أدخل الكمية الفعلية لكل الأصناف قبل الإرسال.');
    this.db.run(`UPDATE restaurant_stock_counts SET status = 'SUBMITTED', submitted_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [countId]);
    this.audit(actor, 'إرسال الجرد للاعتماد', countId, { status: count.status }, { status: 'SUBMITTED', differenceValue: count.differenceValue });
    return this.getCount(countId);
  }

  /** Approve differences: each non-zero difference is posted as a stock adjustment (subject to the adjustment policy). */
  public async approveCount(countId: string): Promise<StockCount> {
    const actor = this.requirePermission('restaurant.waste.approve');
    const count = this.getCount(countId);
    if (count.status !== 'SUBMITTED') throw new Error('الجرد ليس بانتظار الاعتماد.');
    const inventory = new InventoryService();
    const posted: string[] = [];
    for (const l of count.lines!) {
      if (!l.differenceQty || l.adjustmentId) continue;
      const adjustmentId = await inventory.createAdjustment({
        warehouseId: count.warehouseId, productId: l.productId, type: l.differenceQty > 0 ? 'ADD' : 'SUBTRACT',
        quantity: Math.abs(l.differenceQty), reason: `فرق جرد ${count.countNumber}`, notes: COUNT_TYPE_LABEL[count.countType],
      });
      this.db.run(`UPDATE restaurant_stock_count_lines SET adjustment_id = ? WHERE id = ?`, [adjustmentId, l.id]);
      posted.push(adjustmentId);
    }
    this.db.run(
      `UPDATE restaurant_stock_counts SET status = 'APPROVED', approved_by = ?, approved_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [actor.id, countId]
    );
    this.audit(actor, 'اعتماد فروقات الجرد', countId, { status: count.status }, { status: 'APPROVED', adjustments: posted, differenceValue: count.differenceValue });
    return this.getCount(countId);
  }

  public rejectCount(countId: string, reason: string): StockCount {
    const actor = this.requirePermission('restaurant.waste.approve');
    const count = this.getCount(countId);
    if (count.status !== 'SUBMITTED') throw new Error('الرفض متاح للجرد المرسل للاعتماد فقط.');
    if (!reason.trim()) throw new Error('اكتب سبب الرفض.');
    this.db.run(`UPDATE restaurant_stock_counts SET status = 'REJECTED', rejection_reason = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [reason.trim(), countId]);
    this.audit(actor, 'رفض الجرد', countId, { status: count.status }, { status: 'REJECTED', reason: reason.trim() });
    return this.getCount(countId);
  }
}
