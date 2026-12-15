import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { BranchAccessService } from '../auth/BranchAccessService';
import { ModuleRegistryService } from '../config/ModuleRegistryService';
import { PermissionService } from '../auth/PermissionService';

export interface RestaurantChefMetrics {
  userId: string;
  userName: string;
  completedItems: number;
  voidItems: number;
  avgPrepMinutes: number | null;
}

export interface RestaurantSlowestItem {
  productId: string;
  productName: string;
  completedItems: number;
  avgPrepMinutes: number;
}

export interface RestaurantStationMetrics {
  stationId: string;
  stationName: string;
  totalItems: number;
  completedItems: number;
  lateItems: number;
  voidItems: number;
  recordedErrorItems: number;
  recordedErrorRatePct: number;
  avgPrepMinutes: number | null;
}

export class RestaurantKitchenMetricsService {
  private db = DatabaseManager.getInstance();
  private branchAccess = new BranchAccessService();

  public getStationMetrics(dateFrom?: string, dateTo?: string): RestaurantStationMetrics[] {
    ModuleRegistryService.assertModuleEnabled('restaurant');
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'restaurant.kitchen.view');
    const scope = this.branchAccess.sqlScope('o.branch_id', undefined, actor);
    const stationScope = this.branchAccess.sqlScope('s.branch_id', undefined, actor);
    const clauses = [scope.clause];
    const params: unknown[] = [...scope.params];
    if (dateFrom) { clauses.push('date(o.created_at) >= date(?)'); params.push(dateFrom); }
    if (dateTo) { clauses.push('date(o.created_at) <= date(?)'); params.push(dateTo); }

    return this.db.query<any>(
      `WITH item_metrics AS (
         SELECT i.id, i.station_id AS stationId, i.kitchen_status AS kitchenStatus,
                o.created_at AS orderCreatedAt,
                MAX(CASE WHEN e.to_status = 'PREPARING' THEN e.changed_at END) AS prepStartedAt,
                MAX(CASE WHEN e.to_status = 'READY' THEN e.changed_at END) AS readyAt,
                MAX(CASE WHEN e.to_status = 'VOID' THEN e.reason END) AS voidReason
         FROM restaurant_order_items i
         JOIN restaurant_orders o ON o.id = i.order_id
         LEFT JOIN restaurant_kitchen_events e ON e.item_id = i.id
         WHERE ${clauses.join(' AND ')}
         GROUP BY i.id
       )
       SELECT s.id AS stationId, s.name AS stationName,
              COUNT(m.id) AS totalItems,
              SUM(CASE WHEN m.kitchenStatus IN ('READY','SERVED') THEN 1 ELSE 0 END) AS completedItems,
              SUM(CASE WHEN m.kitchenStatus IN ('NEW','PREPARING')
                        AND (julianday('now') - julianday(
                              CASE WHEN m.kitchenStatus = 'PREPARING' AND m.prepStartedAt IS NOT NULL
                                   THEN m.prepStartedAt ELSE m.orderCreatedAt END
                            )) * 1440 >= 20
                       THEN 1 ELSE 0 END) AS lateItems,
              SUM(CASE WHEN m.kitchenStatus = 'VOID' THEN 1 ELSE 0 END) AS voidItems,
              SUM(CASE WHEN m.kitchenStatus = 'VOID'
                        AND (lower(COALESCE(m.voidReason, '')) LIKE '%خطأ%'
                             OR lower(COALESCE(m.voidReason, '')) LIKE '%error%')
                       THEN 1 ELSE 0 END) AS recordedErrorItems,
              AVG(CASE WHEN m.prepStartedAt IS NOT NULL AND m.readyAt IS NOT NULL
                       THEN (julianday(m.readyAt) - julianday(m.prepStartedAt)) * 1440 END) AS avgPrepMinutes
       FROM restaurant_kitchen_stations s
       LEFT JOIN item_metrics m ON m.stationId = s.id
       WHERE s.is_active = 1 AND ${stationScope.clause}
       GROUP BY s.id, s.name
       ORDER BY s.sort_order, s.name`,
      [...params, ...stationScope.params]
    ).map((row): RestaurantStationMetrics => {
      const totalItems = Number(row.totalItems) || 0;
      const recordedErrorItems = Number(row.recordedErrorItems) || 0;
      return {
        stationId: row.stationId,
        stationName: row.stationName,
        totalItems,
        completedItems: Number(row.completedItems) || 0,
        lateItems: Number(row.lateItems) || 0,
        voidItems: Number(row.voidItems) || 0,
        recordedErrorItems,
        recordedErrorRatePct: totalItems ? Math.round((recordedErrorItems / totalItems) * 10000) / 100 : 0,
        avgPrepMinutes: row.avgPrepMinutes == null ? null : Math.round(Number(row.avgPrepMinutes) * 100) / 100,
      };
    });
  }

  private perItemPrepCte(dateFrom?: string, dateTo?: string): { sql: string; params: unknown[] } {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'restaurant.kitchen.view');
    const scope = this.branchAccess.sqlScope('o.branch_id', undefined, actor);
    const clauses = [scope.clause];
    const params: unknown[] = [...scope.params];
    if (dateFrom) { clauses.push('date(o.created_at) >= date(?)'); params.push(dateFrom); }
    if (dateTo) { clauses.push('date(o.created_at) <= date(?)'); params.push(dateTo); }
    return {
      sql: `WITH per_item AS (
         SELECT i.id, i.product_id AS productId, p.name AS productName,
                i.kitchen_status AS kitchenStatus,
                MIN(CASE WHEN e.to_status = 'PREPARING' THEN e.changed_at END) AS prepStartedAt,
                MAX(CASE WHEN e.to_status = 'READY' THEN e.changed_at END) AS readyAt,
                (SELECT e2.changed_by FROM restaurant_kitchen_events e2
                  WHERE e2.item_id = i.id AND e2.to_status = 'READY'
                  ORDER BY e2.changed_at DESC LIMIT 1) AS readyBy
         FROM restaurant_order_items i
         JOIN restaurant_orders o ON o.id = i.order_id
         JOIN products p ON p.id = i.product_id
         LEFT JOIN restaurant_kitchen_events e ON e.item_id = i.id
         WHERE ${clauses.join(' AND ')}
         GROUP BY i.id
       )`,
      params,
    };
  }

  /** Per-chef output: items each user marked READY, their voids, and average prep time. */
  public getChefMetrics(dateFrom?: string, dateTo?: string): RestaurantChefMetrics[] {
    ModuleRegistryService.assertModuleEnabled('restaurant');
    const { sql, params } = this.perItemPrepCte(dateFrom, dateTo);
    return this.db.query<any>(
      `${sql}
       SELECT m.readyBy AS userId, COALESCE(u.full_name, 'غير محدد') AS userName,
              COUNT(*) AS completedItems,
              SUM(CASE WHEN m.kitchenStatus = 'VOID' THEN 1 ELSE 0 END) AS voidItems,
              AVG(CASE WHEN m.prepStartedAt IS NOT NULL AND m.readyAt IS NOT NULL
                       THEN (julianday(m.readyAt) - julianday(m.prepStartedAt)) * 1440 END) AS avgPrepMinutes
       FROM per_item m
       LEFT JOIN users u ON u.id = m.readyBy
       WHERE m.readyBy IS NOT NULL
       GROUP BY m.readyBy, u.full_name
       ORDER BY completedItems DESC LIMIT 12`,
      params,
    ).map((r: any) => ({
      userId: r.userId, userName: r.userName,
      completedItems: Number(r.completedItems) || 0,
      voidItems: Number(r.voidItems) || 0,
      avgPrepMinutes: r.avgPrepMinutes == null ? null : Math.round(Number(r.avgPrepMinutes) * 100) / 100,
    }));
  }

  /** Slowest-preparing items (average PREPARING→READY), for menu/kitchen review. */
  public getSlowestItems(limit = 5, dateFrom?: string, dateTo?: string): RestaurantSlowestItem[] {
    ModuleRegistryService.assertModuleEnabled('restaurant');
    const { sql, params } = this.perItemPrepCte(dateFrom, dateTo);
    const take = Math.min(20, Math.max(1, Math.floor(limit) || 5));
    return this.db.query<any>(
      `${sql}
       SELECT m.productId, m.productName, COUNT(*) AS completedItems,
              AVG((julianday(m.readyAt) - julianday(m.prepStartedAt)) * 1440) AS avgPrepMinutes
       FROM per_item m
       WHERE m.prepStartedAt IS NOT NULL AND m.readyAt IS NOT NULL AND m.readyAt >= m.prepStartedAt
       GROUP BY m.productId, m.productName
       HAVING completedItems >= 2
       ORDER BY avgPrepMinutes DESC LIMIT ${take}`,
      params,
    ).map((r: any) => ({
      productId: r.productId, productName: r.productName,
      completedItems: Number(r.completedItems) || 0,
      avgPrepMinutes: Math.round((Number(r.avgPrepMinutes) || 0) * 100) / 100,
    }));
  }
}
