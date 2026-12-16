import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { BranchAccessService } from '../auth/BranchAccessService';
import { ModuleRegistryService } from '../config/ModuleRegistryService';
import { PermissionService } from '../auth/PermissionService';
import { writeAuditLog } from '../security/auditWriter';

export type RestaurantStockGroup = 'RAW' | 'SEMI_FINISHED' | 'FINISHED' | 'PACKAGING';
export type RestaurantStockStatus = 'OK' | 'LOW' | 'OUT' | 'EXPIRING' | 'EXPIRED' | 'OVER';

export interface RestaurantStockRow {
  productId: string;
  name: string;
  sku: string | null;
  group: RestaurantStockGroup;
  unit: string | null;
  onHand: number;
  minLevel: number;
  maxLevel: number;
  /** Quantity to reorder to reach the maximum level (0 unless at/below minimum and a maximum is set). */
  suggestedOrderQty: number;
  avgCost: number;
  value: number;
  nearestExpiry: string | null;
  expiredQty: number;
  expiringQty: number;
  status: RestaurantStockStatus;
  reservedQty: number;
  qcHeldQty: number;
  /** onHand − reserved − QC-held − expired: sellable/reservable across channels. */
  availableQty: number;
  warehouses: Array<{ warehouseId: string; warehouseName: string | null; branchId: string | null; branchName: string | null; qty: number; reserved: number; available: number }>;
  unitsInfo: string | null;
  leadTimeDays: number;
  outflow30: number;
  inflow30: number;
  dailyUsage: number;
  daysCover: number | null;
  /** Computed reorder point = avg daily usage × lead time (never below manual min when usage is 0). */
  reorderPointCalc: number;
  suggestedOrderQtyCalc: number;
  turnover30: number;
  lastMovementAt: string | null;
  oldestReceivedDate: string | null;
  ageDays: number | null;
  agingBucket: string;
  isDeadStock: boolean;
  ledgerBalance: number;
  balanceDiff: number;
  hasDiscrepancy: boolean;
}

export interface RestaurantLedgerEntry {
  id: string; transactionNumber: string; type: string; warehouseName: string | null; branchName: string | null;
  quantity: number; unitCost: number; totalCost: number; referenceType: string | null; referenceId: string | null;
  notes: string | null; performedBy: string | null; createdAt: string | null;
}

export interface RestaurantStockOverview {
  rows: RestaurantStockRow[];
  totals: Record<RestaurantStockGroup, { count: number; value: number }>;
  low: number; out: number; over: number; expiring: number; expired: number;
}

export const STOCK_GROUPS: RestaurantStockGroup[] = ['RAW', 'SEMI_FINISHED', 'FINISHED', 'PACKAGING'];
const n = (v: unknown) => Number(v) || 0;

/** Pure status rule so it can be unit-tested: expired > out > expiring > low > over > ok. */
const r3 = (v: number) => Math.round(v * 1000) / 1000;
/** Reorder point = average daily outflow (30d) × lead time; falls back to manual minimum. */
export function computeReorderPoint(outflow30: number, leadTimeDays: number, manualMin: number): number {
  const daily = outflow30 > 0 ? outflow30 / 30 : 0;
  return r3(daily > 0 ? Math.max(manualMin, daily * Math.max(1, leadTimeDays)) : manualMin);
}
export function agingBucket(ageDays: number | null): string {
  if (ageDays == null) return 'unknown';
  if (ageDays <= 30) return '0-30';
  if (ageDays <= 90) return '31-90';
  if (ageDays <= 180) return '91-180';
  return '>180';
}

export function stockStatus(onHand: number, minLevel: number, expiredQty: number, expiringQty: number, maxLevel = 0): RestaurantStockStatus {
  if (expiredQty > 0) return 'EXPIRED';
  if (onHand <= 0) return 'OUT';
  if (expiringQty > 0) return 'EXPIRING';
  if (minLevel > 0 && onHand <= minLevel) return 'LOW';
  if (maxLevel > 0 && onHand > maxLevel) return 'OVER';
  return 'OK';
}

/**
 * Restaurant view over the shared inventory (no second stock system): groups items the way a kitchen thinks
 * (raw / semi-finished / ready & beverages / packaging) with branch on-hand, average cost, minimum level and expiry lots.
 * Receiving, issuing, transfers, counts and the stock ledger stay in the inventory module.
 */
export class RestaurantInventoryService {
  private db = DatabaseManager.getInstance();
  private branchAccess = new BranchAccessService();

  public getOverview(expiringDays = 3): RestaurantStockOverview {
    ModuleRegistryService.assertModuleEnabled('restaurant');
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'restaurant.view');
    const scope = this.branchAccess.sqlScope('w.branch_id', undefined, actor);
    const today = new Date().toISOString().slice(0, 10);
    const soon = new Date(Date.now() + expiringDays * 86400000).toISOString().slice(0, 10);

    const products = this.db.query<any>(
      `SELECT p.id, p.name, p.sku, COALESCE(p.item_class, 'FINISHED') AS cls, p.base_unit AS unit,
              COALESCE(p.reorder_point, 0) AS minLevel, COALESCE(p.max_stock_level, 0) AS maxLevel, COALESCE(p.cost_price, 0) AS cost,
              COALESCE(p.lead_time_days, 7) AS leadTimeDays, p.sell_unit AS sellUnit, p.pieces_per_box AS piecesPerBox, p.meters_per_box AS metersPerBox,
              COALESCE((SELECT SUM(ws.quantity_m2) FROM warehouse_stock ws JOIN warehouses w ON w.id = ws.warehouse_id
                        WHERE ws.product_id = p.id AND ${scope.clause}), 0) AS onHand
       FROM products p
       WHERE p.is_active = 1 AND COALESCE(p.item_class, 'FINISHED') IN ('RAW','SEMI_FINISHED','FINISHED','PACKAGING')
       ORDER BY p.name LIMIT 2000`, scope.params);

    const lots = this.db.query<any>(
      `SELECT l.product_id AS pid, MIN(l.expiry_date) AS nearest,
              SUM(CASE WHEN l.expiry_date < ? THEN l.quantity_remaining ELSE 0 END) AS expired,
              SUM(CASE WHEN l.expiry_date >= ? AND l.expiry_date <= ? THEN l.quantity_remaining ELSE 0 END) AS expiring
       FROM product_expiry_lots l LEFT JOIN warehouses w ON w.id = l.warehouse_id
       WHERE l.quantity_remaining > 0 AND (l.warehouse_id IS NULL OR ${scope.clause})
       GROUP BY l.product_id`, [today, today, soon, ...scope.params]);
    const lotBy = new Map<string, any>(lots.map((l) => [l.pid, l]));

    // Per-warehouse breakdown (branch/warehouse independent balances) + reserved.
    const whRows = this.db.query<any>(
      `SELECT ws.product_id AS pid, ws.warehouse_id AS warehouseId, w.name AS warehouseName, w.branch_id AS branchId, b.name AS branchName,
              ws.quantity_m2 AS qty, COALESCE(ws.reserved_m2, 0) AS reserved
       FROM warehouse_stock ws JOIN warehouses w ON w.id = ws.warehouse_id LEFT JOIN branches b ON b.id = w.branch_id
       WHERE ${scope.clause.replaceAll('w.branch_id', 'w.branch_id')}`, scope.params);
    const whBy = new Map<string, any[]>(); for (const r of whRows) { const a = whBy.get(r.pid) ?? []; a.push(r); whBy.set(r.pid, a); }

    // QC-held (تحت الفحص): quarantined expiry lots.
    const qcBy = new Map<string, number>();
    try { for (const r of this.db.query<any>(`SELECT l.product_id AS pid, COALESCE(SUM(q.quantity),0) AS q FROM restaurant_lot_quarantine q JOIN product_expiry_lots l ON l.id = q.lot_id WHERE q.status IN ('HELD','DISPOSAL_PENDING') GROUP BY l.product_id`)) qcBy.set(r.pid, n(r.q)); } catch { /* quarantine table optional */ }

    // Ledger movements last 30d (turnover/usage) + ledger balance + last movement/oldest receipt.
    const since30 = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 19).replace('T', ' ');
    const movBy = new Map<string, any>();
    try {
      for (const r of this.db.query<any>(`SELECT product_id AS pid,
              SUM(CASE WHEN created_at >= ? AND quantity_m2 < 0 THEN -quantity_m2 ELSE 0 END) AS outflow30,
              SUM(CASE WHEN created_at >= ? AND quantity_m2 > 0 THEN quantity_m2 ELSE 0 END) AS inflow30,
              SUM(quantity_m2) AS ledgerBalance, MAX(created_at) AS lastMovementAt,
              MIN(CASE WHEN quantity_m2 > 0 THEN created_at END) AS firstInAt
            FROM inventory_transactions WHERE type != 'VOID' GROUP BY product_id`, [since30, since30])) movBy.set(r.pid, r);
    } catch { /* ledger optional in minimal dbs */ }
    const ageBy = new Map<string, any>();
    try { for (const r of this.db.query<any>(`SELECT product_id AS pid, MIN(received_date) AS oldest FROM product_expiry_lots WHERE quantity_remaining > 0 GROUP BY product_id`)) ageBy.set(r.pid, r); } catch { /* optional */ }

    const totals = Object.fromEntries(STOCK_GROUPS.map((g) => [g, { count: 0, value: 0 }])) as RestaurantStockOverview['totals'];
    const rows: RestaurantStockRow[] = products.map((p) => {
      const lot = lotBy.get(p.id);
      const onHand = n(p.onHand);
      const avgCost = n(p.cost) / 100;
      const group = p.cls as RestaurantStockGroup;
      const mov = movBy.get(p.id); const outflow30 = r3(n(mov?.outflow30)); const inflow30 = r3(n(mov?.inflow30));
      const reservedQty = r3((whBy.get(p.id) ?? []).reduce((s, w) => s + n(w.reserved), 0));
      const qcHeldQty = r3(qcBy.get(p.id) ?? 0);
      const expiredQty = n(lot?.expired);
      const availableQty = r3(Math.max(0, onHand - reservedQty - qcHeldQty - expiredQty));
      const leadDays = Math.max(1, Math.round(n(p.leadTimeDays) || 7));
      const reorderPointCalc = computeReorderPoint(outflow30, leadDays, n(p.minLevel));
      const dailyUsage = r3(outflow30 / 30);
      const oldest = ageBy.get(p.id)?.oldest ?? (mov?.firstInAt ? String(mov.firstInAt).slice(0, 10) : null);
      const ageDays = oldest ? Math.floor((Date.now() - Date.parse(oldest)) / 86400000) : null;
      const ledgerBalance = r3(n(mov?.ledgerBalance));
      const balanceDiff = r3(onHand - ledgerBalance);
      const row: RestaurantStockRow = {
        productId: p.id, name: p.name, sku: p.sku ?? null, group, unit: p.unit ?? null, onHand, minLevel: n(p.minLevel), maxLevel: n(p.maxLevel),
        suggestedOrderQty: n(p.maxLevel) > 0 && onHand <= n(p.minLevel) ? Math.round((n(p.maxLevel) - onHand) * 1000) / 1000 : 0,
        avgCost, value: Math.round(onHand * avgCost * 100) / 100,
        nearestExpiry: lot?.nearest ?? null, expiredQty, expiringQty: n(lot?.expiring),
        status: stockStatus(onHand, n(p.minLevel), expiredQty, n(lot?.expiring), n(p.maxLevel)),
        reservedQty, qcHeldQty, availableQty,
        warehouses: (whBy.get(p.id) ?? []).map((w) => ({ warehouseId: w.warehouseId, warehouseName: w.warehouseName ?? null, branchId: w.branchId ?? null, branchName: w.branchName ?? null, qty: n(w.qty), reserved: n(w.reserved), available: r3(Math.max(0, n(w.qty) - n(w.reserved))) })),
        unitsInfo: [p.unit, p.sellUnit && p.sellUnit !== p.unit ? `بيع: ${p.sellUnit}` : null, n(p.piecesPerBox) > 0 ? `${n(p.piecesPerBox)} قطعة/كرتونة` : null, n(p.metersPerBox) > 0 ? `${n(p.metersPerBox)} م²/كرتونة` : null].filter(Boolean).join(' • ') || null,
        leadTimeDays: leadDays, outflow30, inflow30, dailyUsage,
        daysCover: dailyUsage > 0 ? r3(availableQty / dailyUsage) : null,
        reorderPointCalc, suggestedOrderQtyCalc: r3(Math.max(0, reorderPointCalc - availableQty)),
        turnover30: r3(onHand > 0 ? outflow30 / onHand : 0),
        lastMovementAt: mov?.lastMovementAt ?? null, oldestReceivedDate: oldest, ageDays,
        agingBucket: agingBucket(ageDays), isDeadStock: onHand > 0 && outflow30 <= 0,
        ledgerBalance, balanceDiff, hasDiscrepancy: Math.abs(balanceDiff) > 0.001 && mov != null,
      };
      totals[group].count += 1; totals[group].value += row.value;
      return row;
    });
    const c = (s: RestaurantStockStatus) => rows.filter((r) => r.status === s).length;
    return { rows, totals, low: c('LOW'), out: c('OUT'), over: c('OVER'), expiring: c('EXPIRING'), expired: c('EXPIRED') };
  }

  /** Full stock ledger for one item: every quantity change is a documented movement (never a bare balance edit). */
  public getProductLedger(productId: string, limit = 200): RestaurantLedgerEntry[] {
    ModuleRegistryService.assertModuleEnabled('restaurant');
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'restaurant.view');
    const scope = this.branchAccess.sqlScope('w.branch_id', undefined, actor);
    return this.db.query<any>(
      `SELECT t.id, t.transaction_number AS transactionNumber, t.type, w.name AS warehouseName, b.name AS branchName,
              t.quantity_m2 AS quantity, t.unit_cost AS unitCost, t.total_cost AS totalCost,
              t.reference_type AS referenceType, t.reference_id AS referenceId, t.notes, u.full_name AS performedBy, t.created_at AS createdAt
       FROM inventory_transactions t JOIN warehouses w ON w.id = t.warehouse_id LEFT JOIN branches b ON b.id = w.branch_id
       LEFT JOIN users u ON u.id = t.performed_by
       WHERE t.product_id = ? AND ${scope.clause} ORDER BY t.created_at DESC, t.transaction_number DESC LIMIT ?`,
      [productId, ...scope.params, Math.min(500, Math.max(1, Math.round(limit)))],
    ).map((r) => ({ ...r, quantity: n(r.quantity), unitCost: n(r.unitCost), totalCost: n(r.totalCost) }));
  }

  /** Sets the minimum (reorder point) and maximum stock level of an item. 0 = not set; max must be above min. */
  public setLevels(productId: string, minLevel: number, maxLevel: number): void {
    ModuleRegistryService.assertModuleEnabled('restaurant');
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'restaurant.manage');
    const min = Number(minLevel); const max = Number(maxLevel);
    if (!Number.isFinite(min) || !Number.isFinite(max) || min < 0 || max < 0) throw new Error('الحدان يجب أن يكونا أرقامًا غير سالبة.');
    if (max > 0 && max < min) throw new Error('الحد الأقصى يجب ألا يقل عن الحد الأدنى.');
    const before = this.db.query<{ name: string; min: number | null; max: number | null }>(
      `SELECT name, reorder_point AS min, max_stock_level AS max FROM products WHERE id = ? AND is_active = 1`, [productId])[0];
    if (!before) throw new Error('الصنف غير موجود.');
    this.db.run(`UPDATE products SET reorder_point = ?, max_stock_level = ? WHERE id = ?`, [min, max, productId]);
    writeAuditLog({
      userId: actor.id, userName: actor.fullName, action: 'تعديل حدود المخزون', module: 'RESTAURANT', recordId: productId,
      oldValues: JSON.stringify({ min: before.min, max: before.max }), newValues: JSON.stringify({ min, max }), source: 'RESTAURANT',
    });
  }
}
