import { v4 as uuidv4 } from 'uuid';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { BranchAccessService } from '../auth/BranchAccessService';
import { ModuleRegistryService } from '../config/ModuleRegistryService';
import { PermissionService } from '../auth/PermissionService';

/** Persists kitchen-ticket print failures so a printer/station outage shows up in the alert center. */
export class RestaurantPrintFailureService {
  private db = DatabaseManager.getInstance();
  private branchAccess = new BranchAccessService();

  private requirePermission(permission: string) {
    ModuleRegistryService.assertModuleEnabled('restaurant');
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, permission);
    return actor;
  }

  /** Records one failed ticket; an already-open failure for the same station is not duplicated. */
  public record(stationName: string, error?: string | null): string {
    const actor = this.requirePermission('restaurant.orders.create');
    const branch = this.branchAccess.getCurrentBranchId(actor) ?? '';
    const station = (stationName || 'طابعة').trim().slice(0, 120);
    const open = this.db.query<{ id: string }>(
      `SELECT id FROM restaurant_print_failures WHERE branch_id = ? AND station_name = ? AND resolved_at IS NULL LIMIT 1`, [branch, station])[0];
    if (open) return open.id;
    const id = `rpf_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    this.db.run(`INSERT INTO restaurant_print_failures (id, branch_id, station_name, error, created_by) VALUES (?, ?, ?, ?, ?)`,
      [id, branch, station, (error ?? '').slice(0, 300) || null, actor.id]);
    return id;
  }

  /** Marks every open failure of the station resolved (successful reprint or manual dismissal). */
  public resolveStation(stationName: string): void {
    const actor = this.requirePermission('restaurant.orders.create');
    const branch = this.branchAccess.getCurrentBranchId(actor) ?? '';
    this.db.run(`UPDATE restaurant_print_failures SET resolved_at = CURRENT_TIMESTAMP WHERE branch_id = ? AND station_name = ? AND resolved_at IS NULL`,
      [branch, (stationName || 'طابعة').trim().slice(0, 120)]);
  }

  public getOpen(hours = 24): Array<{ id: string; stationName: string; error: string | null; createdAt: string }> {
    const actor = this.requirePermission('restaurant.view');
    const branch = this.branchAccess.getCurrentBranchId(actor) ?? '';
    return this.db.query(
      `SELECT id, station_name AS stationName, error, created_at AS createdAt FROM restaurant_print_failures
       WHERE branch_id = ? AND resolved_at IS NULL AND created_at >= datetime('now', ?) ORDER BY created_at DESC`, [branch, `-${Math.max(1, Math.round(hours))} hours`]);
  }
}
