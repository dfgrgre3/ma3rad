import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { PermissionService } from '../auth/PermissionService';
import { BranchAccessService } from '../auth/BranchAccessService';
import { RestaurantRecipeService } from './RestaurantRecipeService';
import { writeAuditLog } from '../security/auditWriter';
import { RestaurantPrepPlanService } from './RestaurantPrepPlanService';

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

export type OverrideLevel = 'NONE' | 'SUPERVISOR' | 'MANAGER';
export interface ResolvedStockPolicy extends StockPolicySettings {
  scopeBranchId: string; scopeChannel: string; overrideLevel: OverrideLevel; criticalBlock: boolean;
}
export interface PolicyCheckResult {
  action: 'ALLOW' | 'WARN' | 'BLOCK' | 'NEEDS_OVERRIDE';
  policy: ResolvedStockPolicy;
  shortages: Array<{ productId: string; productName: string; required: number; available: number; reserveQty: number; critical: boolean }>;
  substitutions: Array<{ originalProductId: string; substituteProductId: string; substituteName: string; quantity: number }>;
  message: string;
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
    writeAuditLog({ userId: user.id, userName: user.fullName, action: 'تعديل سياسة مخزون مطعم', module: 'RESTAURANT', recordId: SETTINGS_KEY, newValues: JSON.stringify(toSave), source: 'RESTAURANT' });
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

  // ── Scoped policies (branch × channel), reserves, criticality, substitutes ──
  public resolvePolicy(branchId?: string, channel?: string): ResolvedStockPolicy {
    let branch = branchId ?? '';
    if (!branch) {
      try { branch = new BranchAccessService().getCurrentBranchId(this.actor()) ?? ''; } catch { branch = ''; }
    }
    const ch = channel === 'QR' || channel === 'EXTERNAL' ? 'QR' : channel === 'POS' ? 'POS' : '';
    const find = (b: string, c: string) => {
      try { return this.db.query<any>(`SELECT * FROM restaurant_stock_policies WHERE branch_id=? AND channel=?`, [b, c])[0]; } catch { return null; }
    };
    const row = (branch && ch && find(branch, ch)) || (branch && find(branch, '')) || (ch && find('', ch)) || find('', '');
    const legacy = this.getSettings();
    if (!row) return { ...legacy, scopeBranchId: branch, scopeChannel: ch, overrideLevel: 'MANAGER', criticalBlock: true };
    return {
      policy: row.policy, enabled: Number(row.enabled) === 1, warningThreshold: Number(row.warning_threshold ?? legacy.warningThreshold),
      scopeBranchId: branch, scopeChannel: ch, overrideLevel: (row.override_level ?? 'MANAGER') as OverrideLevel, criticalBlock: Number(row.critical_block ?? 1) === 1,
    };
  }

  public saveResolvedPolicy(input: { branchId?: string; channel?: string; policy: StockShortagePolicy; enabled?: boolean; warningThreshold?: number; overrideLevel?: OverrideLevel; criticalBlock?: boolean }): void {
    const user = this.actor();
    PermissionService.require(user, 'restaurant.settings.manage');
    const branch = input.branchId ?? '';
    if (branch) new BranchAccessService().requireBranchAccess(branch, user);
    const ch = input.channel === 'QR' || input.channel === 'EXTERNAL' ? 'QR' : input.channel === 'POS' ? 'POS' : '';
    this.db.run(
      `INSERT INTO restaurant_stock_policies (branch_id, channel, policy, enabled, warning_threshold, override_level, critical_block, updated_by, updated_at)
       VALUES (?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP)
       ON CONFLICT(branch_id, channel) DO UPDATE SET policy=excluded.policy, enabled=excluded.enabled, warning_threshold=excluded.warning_threshold, override_level=excluded.override_level, critical_block=excluded.critical_block, updated_by=excluded.updated_by, updated_at=CURRENT_TIMESTAMP`,
      [branch, ch, input.policy, input.enabled === false ? 0 : 1, Math.max(0, Math.min(100, input.warningThreshold ?? 10)), input.overrideLevel ?? 'MANAGER', input.criticalBlock === false ? 0 : 1, user.id]);
    writeAuditLog({ userId: user.id, userName: user.fullName, action: 'تعديل سياسة مخزون حسب الفرع/القناة', module: 'RESTAURANT', recordId: `${branch}:${ch}`, newValues: JSON.stringify(input), source: 'RESTAURANT' });
  }

  public getReserveLevel(productId: string, branchId = ''): { reserveQty: number; isCritical: boolean } {
    try {
      const row = this.db.query<any>(`SELECT reserve_qty AS q, is_critical AS c FROM restaurant_stock_reserve_levels WHERE product_id=? AND branch_id IN (?, '') ORDER BY branch_id DESC LIMIT 1`, [productId, branchId])[0];
      return { reserveQty: Number(row?.q) || 0, isCritical: Number(row?.c) === 1 };
    } catch { return { reserveQty: 0, isCritical: false }; }
  }
  public saveReserveLevel(input: { productId: string; branchId?: string; reserveQty: number; isCritical?: boolean }): void {
    const user = this.actor();
    PermissionService.require(user, 'restaurant.settings.manage');
    if (!(input.reserveQty >= 0)) throw new Error('الكمية الاحتياطية غير صالحة.');
    const branch = input.branchId ?? '';
    if (branch) new BranchAccessService().requireBranchAccess(branch, user);
    this.db.run(`INSERT INTO restaurant_stock_reserve_levels (product_id, branch_id, reserve_qty, is_critical, updated_by, updated_at) VALUES (?,?,?,?,?,CURRENT_TIMESTAMP)
      ON CONFLICT(product_id, branch_id) DO UPDATE SET reserve_qty=excluded.reserve_qty, is_critical=excluded.is_critical, updated_by=excluded.updated_by, updated_at=CURRENT_TIMESTAMP`,
      [input.productId, branch, input.reserveQty, input.isCritical ? 1 : 0, user.id]);
    writeAuditLog({ userId: user.id, userName: user.fullName, action: 'تعديل احتياطي/حرجية مكوّن', module: 'RESTAURANT', recordId: input.productId, newValues: JSON.stringify(input), source: 'RESTAURANT' });
  }

  public saveSubstitute(input: { originalProductId: string; substituteProductId: string; conversionFactor?: number; requiresApproval?: boolean }): void {
    const user = this.actor();
    PermissionService.require(user, 'restaurant.settings.manage');
    if (input.originalProductId === input.substituteProductId) throw new Error('المكوّن البديل يجب أن يختلف عن الأصلي.');
    this.db.run(`INSERT INTO restaurant_ingredient_substitutes (id, original_product_id, substitute_product_id, conversion_factor, requires_approval, approved_by, created_by)
      VALUES (?,?,?,?,?,?,?) ON CONFLICT(original_product_id, substitute_product_id) DO UPDATE SET conversion_factor=excluded.conversion_factor, requires_approval=excluded.requires_approval, is_active=1, approved_by=excluded.approved_by`,
      [`sub_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`, input.originalProductId, input.substituteProductId, input.conversionFactor ?? 1, input.requiresApproval === false ? 0 : 1, user.id, user.id]);
    writeAuditLog({ userId: user.id, userName: user.fullName, action: 'اعتماد بديل مكوّن', module: 'RESTAURANT', recordId: input.originalProductId, newValues: JSON.stringify(input), source: 'RESTAURANT' });
  }

  public canOverrideAtLevel(level: OverrideLevel, user?: ReturnType<typeof AuthService.requireAuth>): boolean {
    const u = user ?? this.actor();
    if (level === 'NONE') return false;
    if (level === 'SUPERVISOR') return PermissionService.can(u, 'restaurant.manage') || PermissionService.can(u, 'restaurant.settings.manage');
    return PermissionService.can(u, 'restaurant.settings.manage') || PermissionService.can(u, 'restaurant.manage');
  }

  /** Fresh re-check at sale/completion time applying reserve, criticality and approved substitutes. Never uses stale POS cart snapshots. */
  public checkWithPolicy(input: { menuItemId: string; sizeId?: string | null; quantity: number; warehouseId?: string; branchId?: string; channel?: string; modifierIds?: string[]; excludedProductIds?: string[]; actor?: ReturnType<typeof AuthService.requireAuth> }): PolicyCheckResult {
    const policy = this.resolvePolicy(input.branchId, input.channel);
    if (!policy.enabled) return { action: 'ALLOW', policy, shortages: [], substitutions: [], message: 'فحص المخزون معطّل.' };
    let raw: ReturnType<RestaurantRecipeService['checkIngredientStock']>;
    try {
      raw = new RestaurantRecipeService().checkIngredientStock(input.menuItemId, input.sizeId ?? null, input.quantity, input.warehouseId, input.modifierIds, input.excludedProductIds);
    } catch {
      return { action: policy.policy === 'BLOCK' ? 'BLOCK' : 'NEEDS_OVERRIDE', policy, shortages: [], substitutions: [], message: 'تعذر التحقق الآمن من المخزون (بيانات غير صالحة أو وحدات غير متوافقة).' };
    }
    const actor = input.actor ?? (() => { try { return this.actor(); } catch { return null; } })();
    const shortages: PolicyCheckResult['shortages'] = [];
    const substitutions: PolicyCheckResult['substitutions'] = [];
    // Start from raw shortages, then apply reserve levels (available − reserve) and substitutes.
    const shortageMap = new Map(raw.shortages.map((s) => [s.productId, { ...s }]));
    // Re-derive required per ingredient is not exposed for ok lines; reserve check uses raw shortages only (available already net of reservations).
    for (const [productId, sh] of shortageMap) {
      const reserve = this.getReserveLevel(productId, input.branchId ?? policy.scopeBranchId);
      const effectiveAvailable = Math.max(0, sh.available - reserve.reserveQty);
      let coveredBySubstitute = false;
      try {
        const subs = this.db.query<any>(`SELECT substitute_product_id AS substituteProductId, conversion_factor AS factor, requires_approval AS reqApproval FROM restaurant_ingredient_substitutes WHERE original_product_id=? AND is_active=1`, [productId]);
        for (const sub of subs) {
          if (Number(sub.reqApproval) === 1 && !(actor && this.canOverrideAtLevel(policy.overrideLevel, actor as any))) continue;
          const subStock = this.db.query<any>(`SELECT COALESCE(SUM(quantity_m2 - COALESCE(reserved_m2,0)),0) AS q FROM warehouse_stock WHERE product_id=? ${input.warehouseId ? 'AND warehouse_id=?' : ''}`, input.warehouseId ? [sub.substituteProductId, input.warehouseId] : [sub.substituteProductId])[0];
          const subAvailable = Math.max(0, Number(subStock?.q) || 0) * Number(sub.factor || 1);
          const needed = sh.required - sh.available;
          if (subAvailable + 1e-9 >= needed) {
            coveredBySubstitute = true;
            const nm = this.db.query<any>(`SELECT name FROM products WHERE id=?`, [sub.substituteProductId])[0]?.name ?? sub.substituteProductId;
            substitutions.push({ originalProductId: productId, substituteProductId: sub.substituteProductId, substituteName: nm, quantity: Math.round((needed / Math.max(0.0001, Number(sub.factor || 1))) * 1000) / 1000 });
            break;
          }
        }
      } catch { /* substitutes optional */ }
      if (!coveredBySubstitute) shortages.push({ productId, productName: sh.productName, required: sh.required, available: effectiveAvailable, reserveQty: reserve.reserveQty, critical: reserve.isCritical });
    }
    if (!shortages.length) return { action: 'ALLOW', policy, shortages: [], substitutions, message: substitutions.length ? 'يُغطى النقص بمكوّنات بديلة معتمدة.' : 'المخزون كافٍ.' };
    const criticalShort = shortages.some((s) => s.critical);
    if (policy.criticalBlock && criticalShort) return { action: 'BLOCK', policy, shortages, substitutions, message: 'نقص مكوّن حرج — ممنوع البيع.' };
    if (policy.policy === 'BLOCK') return { action: 'BLOCK', policy, shortages, substitutions, message: 'مخزون المكونات غير كافٍ وفق سياسة المنع لهذا الفرع/القناة.' };
    if (policy.policy === 'MANAGER_OVERRIDE') return { action: 'NEEDS_OVERRIDE', policy, shortages, substitutions, message: 'يتطلب تجاوزًا موثقًا بصلاحية المستوى المحدد.' };
    return { action: 'WARN', policy, shortages, substitutions, message: 'تحذير: نقص مخزون — البيع مسموح مع التنبيه.' };
  }

  /** Frequent overrides (>threshold/day) and items repeatedly stopping sales — for alerts and reports. */
  public getOverrideStats(dateFrom?: string, dateTo?: string): { total: number; byItem: { menuItemId: string; menuItemName: string; count: number }[]; byUser: { userId: string; name: string; count: number }[]; frequentAlert: boolean } {
    const user = this.actor();
    const scope = new BranchAccessService().sqlScope('o.branch_id', undefined, user);
    const clauses = [scope.clause]; const params: unknown[] = [...scope.params];
    if (dateFrom) { clauses.push('date(s.timestamp) >= date(?)'); params.push(dateFrom); }
    if (dateTo) { clauses.push('date(s.timestamp) <= date(?)'); params.push(dateTo); }
    const where = `WHERE ${clauses.join(' AND ')}`;
    const total = Number(this.db.query<any>(`SELECT COUNT(*) AS n FROM stock_override_records s JOIN restaurant_orders o ON o.id=s.order_id ${where}`, params)[0]?.n ?? 0);
    const byItem = this.db.query<any>(`SELECT s.menu_item_id AS menuItemId, s.menu_item_name AS menuItemName, COUNT(*) AS count FROM stock_override_records s JOIN restaurant_orders o ON o.id=s.order_id ${where} GROUP BY s.menu_item_id ORDER BY count DESC LIMIT 20`, params)
      .map((r: any) => ({ menuItemId: r.menuItemId, menuItemName: r.menuItemName, count: Number(r.count) }));
    const byUser = this.db.query<any>(`SELECT s.overridden_by AS userId, s.overridden_by_name AS name, COUNT(*) AS count FROM stock_override_records s JOIN restaurant_orders o ON o.id=s.order_id ${where} GROUP BY s.overridden_by ORDER BY count DESC LIMIT 20`, params)
      .map((r: any) => ({ userId: r.userId, name: r.name, count: Number(r.count) }));
    return { total, byItem, byUser, frequentAlert: byItem.some((i) => i.count >= 5) || byUser.some((u) => u.count >= 10) };
  }

  /** Link to prep-plan shortfalls so stock policy and purchasing share one shortage picture. */
  public getPrepLinkedShortfalls(planDate: string) {
    return new RestaurantPrepPlanService().getShortfalls(planDate);
  }
}

export const stockPolicyService = new StockPolicyService();
