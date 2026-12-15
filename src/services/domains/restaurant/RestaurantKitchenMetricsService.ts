import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { BranchAccessService } from '../auth/BranchAccessService';
import { ModuleRegistryService } from '../config/ModuleRegistryService';
import { PermissionService } from '../auth/PermissionService';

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
}
