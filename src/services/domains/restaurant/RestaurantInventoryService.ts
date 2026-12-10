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
}

export interface RestaurantStockOverview {
  rows: RestaurantStockRow[];
  totals: Record<RestaurantStockGroup, { count: number; value: number }>;
  low: number; out: number; over: number; expiring: number; expired: number;
}

export const STOCK_GROUPS: RestaurantStockGroup[] = ['RAW', 'SEMI_FINISHED', 'FINISHED', 'PACKAGING'];
const n = (v: unknown) => Number(v) || 0;

/** Pure status rule so it can be unit-tested: expired > out > expiring > low > over > ok. */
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

    const totals = Object.fromEntries(STOCK_GROUPS.map((g) => [g, { count: 0, value: 0 }])) as RestaurantStockOverview['totals'];
    const rows: RestaurantStockRow[] = products.map((p) => {
      const lot = lotBy.get(p.id);
      const onHand = n(p.onHand);
      const avgCost = n(p.cost) / 100;
      const group = p.cls as RestaurantStockGroup;
      const row: RestaurantStockRow = {
        productId: p.id, name: p.name, sku: p.sku ?? null, group, unit: p.unit ?? null, onHand, minLevel: n(p.minLevel), maxLevel: n(p.maxLevel),
        suggestedOrderQty: n(p.maxLevel) > 0 && onHand <= n(p.minLevel) ? Math.round((n(p.maxLevel) - onHand) * 1000) / 1000 : 0,
        avgCost, value: Math.round(onHand * avgCost * 100) / 100,
        nearestExpiry: lot?.nearest ?? null, expiredQty: n(lot?.expired), expiringQty: n(lot?.expiring),
        status: stockStatus(onHand, n(p.minLevel), n(lot?.expired), n(lot?.expiring), n(p.maxLevel)),
      };
      totals[group].count += 1; totals[group].value += row.value;
      return row;
    });
    const c = (s: RestaurantStockStatus) => rows.filter((r) => r.status === s).length;
    return { rows, totals, low: c('LOW'), out: c('OUT'), over: c('OVER'), expiring: c('EXPIRING'), expired: c('EXPIRED') };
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
