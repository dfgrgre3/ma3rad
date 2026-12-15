import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { PermissionService } from '../auth/PermissionService';
import { BranchAccessService } from '../auth/BranchAccessService';

/**
 * Stock shortage policy for restaurant POS.
 *
 * Defines how the system behaves when recipe ingredients are insufficient:
 * - WARN: Allow sale with warning (default, current behavior)
 * - BLOCK: Prevent sale when stock is insufficient
 * - MANAGER_OVERRIDE: Allow sale only after manager approval with reason
 */

export type StockShortagePolicy = 'WARN' | 'BLOCK' | 'MANAGER_OVERRIDE';

export interface StockPolicySettings {
  /** Current policy for stock shortages */
  policy: StockShortagePolicy;
  /** Whether to check stock at all (can be disabled for non-inventory restaurants) */
  enabled: boolean;
  /** Minimum stock threshold as percentage (e.g., 10 = warn when below 10%) */
  warningThreshold: number;
}

export interface StockOverrideRecord {
  id: string;
  orderId: string;
  menuItemId: string;
  menuItemName: string;
  sizeId: string | null;
  quantity: number;
  requiredStock: string;
  availableStock: string;
  overriddenBy: string;
  overriddenByName: string;
  reason: string;
  timestamp: string;
}

const DEFAULT_SETTINGS: StockPolicySettings = {
  policy: 'MANAGER_OVERRIDE',
  enabled: true,
  warningThreshold: 10,
};

const SETTINGS_KEY = 'restaurant.stock_policy';

export class StockPolicyService {
  private db = DatabaseManager.getInstance();

  private actor() {
    return AuthService.requireAuth();
  }

  /**
   * Get current stock policy settings.
   */
  public getSettings(): StockPolicySettings {
    let branchKey = '';
    try {
      const user = AuthService.getCurrentUser();
      if (user) {
        const branchId = new BranchAccessService().getCurrentBranchId(user);
        if (branchId) branchKey = `.${branchId}`;
      }
    } catch { /* use legacy global setting */ }
    try {
      const row = this.db.query<{ value: string }>(
        `SELECT value FROM system_settings WHERE key = ?`,
        [`${SETTINGS_KEY}${branchKey}`]
      )[0];
      if (!row && branchKey) {
        const legacy = this.db.query<{ value: string }>(
          `SELECT value FROM system_settings WHERE key = ?`,
          [SETTINGS_KEY]
        )[0];
        if (legacy) {
          const parsed = JSON.parse(legacy.value) as Partial<StockPolicySettings>;
          return { ...DEFAULT_SETTINGS, ...parsed };
        }
      }

      if (row) {
        const parsed = JSON.parse(row.value) as Partial<StockPolicySettings>;
        return { ...DEFAULT_SETTINGS, ...parsed };
      }
    } catch {
      // Fall through to defaults
    }

    return DEFAULT_SETTINGS;
  }

  /**
   * Save stock policy settings.
   */
  public saveSettings(settings: StockPolicySettings): void {
    const user = this.actor();
    PermissionService.require(user, 'restaurant.settings.manage');
    const branchId = new BranchAccessService().getCurrentBranchId(user);

    if (settings.warningThreshold < 0 || settings.warningThreshold > 100) {
      throw new Error('نسبة التحذير يجب أن تكون بين 0 و 100');
    }

    const toSave: StockPolicySettings = {
      ...settings,
      warningThreshold: Math.max(0, Math.min(100, settings.warningThreshold)),
    };

    this.db.run(
      `INSERT OR REPLACE INTO system_settings (key, value) VALUES (?, ?)`,
      [`${SETTINGS_KEY}${branchId ? `.${branchId}` : ''}`, JSON.stringify(toSave)]
    );
  }

  /**
   * Check if user can override stock shortage.
   */
  public canOverrideStock(): boolean {
    const user = this.actor();
    return this.canOverrideStockFor(user);
  }

  public canOverrideStockFor(user: ReturnType<typeof AuthService.requireAuth>): boolean {
    return PermissionService.can(user, 'restaurant.manage') ||
           PermissionService.can(user, 'restaurant.settings.manage');
  }

  /**
   * Record a stock override with reason.
   */
  public recordOverride(input: {
    orderId: string;
    menuItemId: string;
    menuItemName: string;
    sizeId: string | null;
    quantity: number;
    requiredStock: Record<string, number>;
    availableStock: Record<string, number>;
    reason: string;
  }): void {
    const user = this.actor();
    this.recordOverrideInDb(this.db, user, input);
  }

  public recordOverrideInDb(
    db: DatabaseManager,
    user: ReturnType<typeof AuthService.requireAuth>,
    input: {
      orderId: string;
      menuItemId: string;
      menuItemName: string;
      sizeId: string | null;
      quantity: number;
      requiredStock: Record<string, number>;
      availableStock: Record<string, number>;
      reason: string;
    }
  ): void {
    if (!this.canOverrideStockFor(user)) {
      throw new Error('ليس لديك صلاحية تجاوز نقص المخزون');
    }
    if (!input.reason?.trim()) {
      throw new Error('سبب تجاوز نقص المخزون مطلوب.');
    }

    const id = `override_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`;

    db.run(
      `INSERT INTO stock_override_records
        (id, order_id, menu_item_id, menu_item_name, size_id, quantity,
         required_stock, available_stock, overridden_by, overridden_by_name, reason, timestamp)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)`,
      [
        id,
        input.orderId,
        input.menuItemId,
        input.menuItemName,
        input.sizeId,
        input.quantity,
        JSON.stringify(input.requiredStock),
        JSON.stringify(input.availableStock),
        user.id,
        user.fullName || 'Unknown',
        input.reason,
      ]
    );
  }

  /**
   * Get override records for an order.
   */
  public getOverrideRecords(orderId: string): StockOverrideRecord[] {
    const user = this.actor();
    const scope = new BranchAccessService().sqlScope('o.branch_id', undefined, user);
    const rows = this.db.query<StockOverrideRecord>(
      `SELECT s.id, s.order_id AS orderId, s.menu_item_id AS menuItemId, s.menu_item_name AS menuItemName,
              s.size_id AS sizeId, s.quantity, s.required_stock AS requiredStock, s.available_stock AS availableStock,
              s.overridden_by AS overriddenBy, s.overridden_by_name AS overriddenByName, s.reason, s.timestamp
       FROM stock_override_records s
       JOIN restaurant_orders o ON o.id = s.order_id
       WHERE s.order_id = ? AND ${scope.clause}
       ORDER BY s.timestamp DESC`,
      [orderId, ...scope.params]
    );

    return rows.map((row) => ({
      ...row,
      requiredStock: JSON.parse(row.requiredStock),
      availableStock: JSON.parse(row.availableStock),
    }));
  }

  /**
   * Get all override records with optional filtering.
   */
  public getAllOverrides(filters?: {
    fromDate?: string;
    toDate?: string;
    userId?: string;
  }): StockOverrideRecord[] {
    const user = this.actor();
    const scope = new BranchAccessService().sqlScope('o.branch_id', undefined, user);
    const conditions: string[] = [];
    const params: unknown[] = [...scope.params];
    conditions.push(scope.clause);

    if (filters?.fromDate) {
      conditions.push('date(s.timestamp) >= ?');
      params.push(filters.fromDate);
    }

    if (filters?.toDate) {
      conditions.push('date(s.timestamp) <= ?');
      params.push(filters.toDate);
    }

    if (filters?.userId) {
      conditions.push('s.overridden_by = ?');
      params.push(filters.userId);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const rows = this.db.query<StockOverrideRecord>(
      `SELECT s.id, s.order_id AS orderId, s.menu_item_id AS menuItemId, s.menu_item_name AS menuItemName,
              s.size_id AS sizeId, s.quantity, s.required_stock AS requiredStock, s.available_stock AS availableStock,
              s.overridden_by AS overriddenBy, s.overridden_by_name AS overriddenByName, s.reason, s.timestamp
       FROM stock_override_records s
       JOIN restaurant_orders o ON o.id = s.order_id
       ${whereClause}
       ORDER BY s.timestamp DESC
       LIMIT 100`,
      params
    );

    return rows.map((row) => ({
      ...row,
      requiredStock: JSON.parse(row.requiredStock),
      availableStock: JSON.parse(row.availableStock),
    }));
  }
}

export const stockPolicyService = new StockPolicyService();
