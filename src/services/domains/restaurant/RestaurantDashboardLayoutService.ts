import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { ModuleRegistryService } from '../config/ModuleRegistryService';
import { PermissionService } from '../auth/PermissionService';
import { RestaurantAuditIntegrityService } from './RestaurantAuditIntegrityService';

const MAX_LAYOUT_BYTES = 32_000;

/**
 * Server-side storage for the restaurant dashboard builder. The payload is an
 * opaque JSON document; the page validates and normalises it on read, this
 * service only enforces ownership, size and who may publish a role template.
 */
export class RestaurantDashboardLayoutService {
  private db = DatabaseManager.getInstance();
  private audit = new RestaurantAuditIntegrityService();

  private actor() {
    ModuleRegistryService.assertModuleEnabled('restaurant');
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'restaurant.view');
    return actor;
  }

  private validate(json: string): string {
    if (typeof json !== 'string' || json.length > MAX_LAYOUT_BYTES) throw new Error('تخطيط لوحة التحكم كبير جدًا.');
    const parsed = JSON.parse(json);
    if (!parsed || !Array.isArray(parsed.layouts) || parsed.layouts.length === 0) throw new Error('تخطيط لوحة التحكم غير صالح.');
    return json;
  }

  private read(type: 'USER' | 'ROLE', key: string): string | null {
    return this.db.query<{ layouts_json: string }>(
      'SELECT layouts_json FROM restaurant_dashboard_layouts WHERE scope_type = ? AND scope_key = ?',
      [type, key],
    )[0]?.layouts_json ?? null;
  }

  private write(type: 'USER' | 'ROLE', key: string, json: string, userId: string): void {
    this.db.run(
      `INSERT INTO restaurant_dashboard_layouts (scope_type, scope_key, layouts_json, updated_by, updated_at)
       VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
       ON CONFLICT(scope_type, scope_key) DO UPDATE SET
         layouts_json = excluded.layouts_json, updated_by = excluded.updated_by, updated_at = CURRENT_TIMESTAMP`,
      [type, key, json, userId],
    );
  }

  /** The caller's own layouts and the template of the caller's role (either may be absent). */
  public getLayouts(): { user: string | null; role: string | null } {
    const actor = this.actor();
    return { user: this.read('USER', actor.id), role: this.read('ROLE', String(actor.role)) };
  }

  public saveUserLayouts(json: string): void {
    const actor = this.actor();
    this.write('USER', actor.id, this.validate(json), actor.id);
  }

  /** Publishes the layouts as the starting point for every user of the caller's role. */
  public saveRoleLayouts(json: string): void {
    const actor = this.actor();
    PermissionService.require(actor, 'restaurant.settings.manage');
    this.write('ROLE', String(actor.role), this.validate(json), actor.id);
    this.audit.record({
      actor: { id: actor.id, fullName: actor.fullName },
      action: 'DASHBOARD_ROLE_LAYOUT_SAVE',
      recordId: 'restaurant-dashboard',
      newValues: { role: String(actor.role) },
    });
  }
}
