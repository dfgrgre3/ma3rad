import { AuthService } from '../auth/AuthService';
import { PermissionService } from '../auth/PermissionService';
import { BranchAccessService } from '../auth/BranchAccessService';
import { v4 as uuidv4 } from 'uuid';
import { DatabaseManager } from '../../../database/repositories/databaseManager';

export type PutawayMatchKind = 'SKU' | 'CATEGORY';
export type CycleCountFrequency = 'WEEKLY' | 'MONTHLY' | 'QUARTERLY';
export type CycleCountScope = 'A' | 'B' | 'C' | 'ALL';

export interface PutawayRule {
  id: string;
  warehouseId: string;
  warehouseName: string;
  matchKind: PutawayMatchKind;
  matchValue: string;
  targetZone: string;
  targetBin: string;
  priority: number;
  maxCapacity: number;
  isActive: boolean;
  notes: string | null;
  createdAt: string;
}

export interface CycleCountPlan {
  id: string;
  name: string;
  warehouseId: string;
  warehouseName: string;
  abcScope: CycleCountScope;
  frequency: CycleCountFrequency;
  nextRunDate: string;
  lastRunDate: string | null;
  lastCountId: string | null;
  status: 'ACTIVE' | 'PAUSED';
  notes: string | null;
  createdAt: string;
}

function todayISO(): string {
  return new Date().toISOString().slice(0, 10);
}

function addFrequency(dateISO: string, frequency: CycleCountFrequency): string {
  const date = new Date(`${dateISO}T00:00:00`);
  if (frequency === 'WEEKLY') date.setDate(date.getDate() + 7);
  else if (frequency === 'MONTHLY') date.setMonth(date.getMonth() + 1);
  else date.setMonth(date.getMonth() + 3);
  return date.toISOString().slice(0, 10);
}

/**
 * Persistence + permission-checked access for warehouse putaway rules and
 * recurring cycle-count plans (tables added in migration 320). Replaces the
 * previous localStorage-only implementation so plans survive reinstalls,
 * sync across devices and respect branch/company scoping.
 */
export class WarehouseOpsService {
  private get db(): DatabaseManager {
    return DatabaseManager.getInstance();
  }
  private branchAccess = new BranchAccessService();

  private requireView() {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'ui.inventory.hub.view');
    return actor;
  }

  private requireAdjust() {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'ui.inventory.hub.adjust');
    return actor;
  }

  /** Branch + company scope for queries that join `warehouses w`. */
  private warehouseScope(actor: NonNullable<ReturnType<typeof AuthService.requireAuth>>): { clause: string; params: unknown[] } {
    const branch = this.branchAccess.warehouseBranchScope('w', undefined, actor);
    const company = this.branchAccess.companyScope('w.company_id', actor);
    return { clause: `${branch.clause} AND ${company.clause}`, params: [...branch.params, ...company.params] };
  }

  /** Write guard: warehouse must be in an accessible branch and company. */
  private requireWarehouseWrite(warehouseId: string, actor: NonNullable<ReturnType<typeof AuthService.requireAuth>>): void {
    this.branchAccess.requireWarehouseAuthorization(warehouseId, actor);
    const wh = this.db.query<{ companyId: string | null }>(
      `SELECT company_id AS companyId FROM warehouses WHERE id = ?`,
      [warehouseId]
    )[0];
    if (wh?.companyId) this.branchAccess.requireCompanyAccess(wh.companyId, actor);
  }

  // ---------- Putaway rules ----------

  public getPutawayRules(warehouseId?: string): PutawayRule[] {
    const actor = this.requireView();
    const scope = this.warehouseScope(actor);
    const rows = this.db.query<any>(`
      SELECT r.*, w.name AS warehouseName
      FROM warehouse_putaway_rules r
      JOIN warehouses w ON w.id = r.warehouse_id
      WHERE ${scope.clause}${warehouseId ? ' AND r.warehouse_id = ?' : ''}
      ORDER BY r.priority ASC, r.created_at ASC
    `, [...scope.params, ...(warehouseId ? [warehouseId] : [])]);
    return rows.map(mapPutawayRule);
  }

  public createPutawayRule(input: {
    warehouseId: string;
    matchKind: PutawayMatchKind;
    matchValue: string;
    targetZone: string;
    targetBin: string;
    priority?: number;
    maxCapacity?: number;
    notes?: string;
  }): PutawayRule {
    const actor = this.requireAdjust();
    const matchValue = input.matchValue.trim();
    const targetZone = input.targetZone.trim().toUpperCase();
    const targetBin = input.targetBin.trim().toUpperCase();
    if (!input.warehouseId) throw new Error('اختر المستودع.');
    if (!matchValue) throw new Error('أدخل قيمة المطابقة (كود الصنف أو التصنيف).');
    if (!targetZone || !targetBin) throw new Error('أدخل المنطقة والرف المستهدفين.');
    const maxCapacity = Number(input.maxCapacity ?? 0);
    if (!Number.isFinite(maxCapacity) || maxCapacity < 0) throw new Error('السعة يجب أن تكون رقماً غير سالب.');
    const priority = Number.isFinite(Number(input.priority)) ? Math.trunc(Number(input.priority)) : 1;
    this.requireWarehouseWrite(input.warehouseId, actor);

    const id = `prule_${uuidv4().substring(0, 8)}`;
    this.db.run(`
      INSERT INTO warehouse_putaway_rules (
        id, warehouse_id, match_kind, match_value, target_zone, target_bin,
        priority, max_capacity, is_active, notes, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
    `, [
      id, input.warehouseId, input.matchKind, matchValue, targetZone, targetBin,
      priority, maxCapacity, input.notes?.trim() || null, actor.id,
    ]);
    return this.getPutawayRules(input.warehouseId).find((r) => r.id === id)!;
  }

  public deletePutawayRule(id: string): void {
    const actor = this.requireAdjust();
    const rule = this.db.query<{ warehouseId: string }>(
      `SELECT warehouse_id AS warehouseId FROM warehouse_putaway_rules WHERE id = ?`, [id]
    )[0];
    if (!rule) return;
    this.requireWarehouseWrite(rule.warehouseId, actor);
    this.db.run(`UPDATE warehouse_putaway_rules SET is_active = 0, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [id]);
  }

  /**
   * Suggests the target zone/bin for a product inside a warehouse by matching
   * SKU first, then category, honouring rule priority. Returns null when no
   * rule matches — the caller should then fall back to manual selection.
   */
  public suggestPutawayLocation(warehouseId: string, productId: string): {
    targetZone: string;
    targetBin: string;
    ruleId: string;
  } | null {
    this.requireView();
    const product = this.db.query<any>(`
      SELECT p.id, p.sku, p.name, c.name AS categoryName
      FROM products p
      LEFT JOIN categories c ON c.id = p.category_id
      WHERE p.id = ?
    `, [productId])[0];
    if (!product) return null;
    const rules = this.getPutawayRules(warehouseId).filter((r) => r.isActive);
    const sku = String(product.sku || '').trim();
    const category = String(product.categoryName || '').trim();
    const skuRule = rules.find((r) => r.matchKind === 'SKU' && r.matchValue.toLowerCase() === sku.toLowerCase());
    const categoryRule = rules.find((r) => r.matchKind === 'CATEGORY' && category
      && r.matchValue.toLowerCase() === category.toLowerCase());
    const rule = skuRule || categoryRule;
    return rule ? { targetZone: rule.targetZone, targetBin: rule.targetBin, ruleId: rule.id } : null;
  }

  /**
   * Aggregates powering the ABC/velocity analytics page: product catalog rows,
   * on-hand balances and movement timestamps — all stock-side data restricted
   * to warehouses inside the actor's branch/company scope.
   */
  public getInventoryAnalytics(): {
    products: any[];
    balances: Array<{ productId: string; quantityM2: number }>;
    movements: Array<{ productId: string; createdAt: string }>;
  } {
    const actor = this.requireView();
    const scope = this.warehouseScope(actor);
    const [products, balances, movements] = [
      this.db.query<any>(`
        SELECT p.*, c.name AS category_name
        FROM products p
        LEFT JOIN categories c ON c.id = p.category_id
      `),
      this.db.query<any>(`
        SELECT ws.product_id AS productId, SUM(ws.quantity_m2) AS quantityM2
        FROM warehouse_stock ws
        JOIN warehouses w ON w.id = ws.warehouse_id
        WHERE ${scope.clause}
        GROUP BY ws.product_id
      `, scope.params),
      this.db.query<any>(`
        SELECT it.product_id AS productId, it.created_at AS createdAt
        FROM inventory_transactions it
        JOIN warehouses w ON w.id = it.warehouse_id
        WHERE ${scope.clause}
      `, scope.params),
    ];
    void actor;
    return { products, balances, movements };
  }

  /** Bin-level stock rows for one product inside one warehouse (branch/company scoped). */
  public getBinStockRows(warehouseId: string, productId: string): Array<{ locationId: string; quantity: number }> {
    const actor = this.requireView();
    const scope = this.warehouseScope(actor);
    const rows = this.db.query<any>(`
      SELECT pls.location_id AS locationId, pls.quantity_m2 AS quantity
      FROM product_location_stock pls
      JOIN warehouse_locations wl ON wl.id = pls.location_id
      JOIN warehouses w ON w.id = wl.warehouse_id
      WHERE wl.warehouse_id = ? AND pls.product_id = ? AND pls.quantity_m2 > 0
        AND ${scope.clause}
    `, [warehouseId, productId, ...scope.params]);
    return rows.map((r) => ({ locationId: String(r.locationId), quantity: Number(r.quantity) }));
  }

  /** Recent bin-to-bin movements, restricted to warehouses in the actor's scope. */
  public getLocationMovements(limit = 50): any[] {
    const actor = this.requireView();
    const scope = this.warehouseScope(actor);
    return this.db.query<any>(`
      SELECT m.id, p.name AS productName,
        fl.zone || '-' || fl.aisle || '-' || fl.shelf || '-' || fl.bin AS fromCode,
        tl.zone || '-' || tl.aisle || '-' || tl.shelf || '-' || tl.bin AS toCode,
        m.quantity_m2 AS quantity, m.reason, m.performed_by AS performedBy, m.created_at AS createdAt
      FROM warehouse_location_movements m
      LEFT JOIN products p ON p.id = m.product_id
      LEFT JOIN warehouse_locations fl ON fl.id = m.from_location_id
      LEFT JOIN warehouse_locations tl ON tl.id = m.to_location_id
      JOIN warehouse_locations wl ON wl.id = COALESCE(m.to_location_id, m.from_location_id)
      JOIN warehouses w ON w.id = wl.warehouse_id
      WHERE ${scope.clause}
      ORDER BY m.created_at DESC
      LIMIT ?
    `, [...scope.params, limit]);
  }

  // ---------- Cycle count plans ----------

  public getCycleCountPlans(warehouseId?: string): CycleCountPlan[] {
    const actor = this.requireView();
    const scope = this.warehouseScope(actor);
    const rows = this.db.query<any>(`
      SELECT p.*, w.name AS warehouseName
      FROM inventory_cycle_count_plans p
      JOIN warehouses w ON w.id = p.warehouse_id
      WHERE ${scope.clause}${warehouseId ? ' AND p.warehouse_id = ?' : ''}
      ORDER BY p.next_run_date ASC, p.created_at ASC
    `, [...scope.params, ...(warehouseId ? [warehouseId] : [])]);
    return rows.map(mapCyclePlan);
  }

  public getDueCycleCountPlans(): CycleCountPlan[] {
    const actor = this.requireView();
    const scope = this.warehouseScope(actor);
    const rows = this.db.query<any>(`
      SELECT p.*, w.name AS warehouseName
      FROM inventory_cycle_count_plans p
      JOIN warehouses w ON w.id = p.warehouse_id
      WHERE p.status = 'ACTIVE' AND p.next_run_date <= ? AND ${scope.clause}
      ORDER BY p.next_run_date ASC
    `, [todayISO(), ...scope.params]);
    return rows.map(mapCyclePlan);
  }

  public createCycleCountPlan(input: {
    name: string;
    warehouseId: string;
    abcScope: CycleCountScope;
    frequency: CycleCountFrequency;
    nextRunDate: string;
    notes?: string;
  }): CycleCountPlan {
    const actor = this.requireAdjust();
    const name = input.name.trim();
    if (!name) throw new Error('أدخل اسم الخطة.');
    if (!input.warehouseId) throw new Error('اختر المستودع.');
    if (!input.nextRunDate) throw new Error('حدد تاريخ أول جرد.');
    if (!['A', 'B', 'C', 'ALL'].includes(input.abcScope)) throw new Error('نطاق ABC غير صالح.');
    if (!['WEEKLY', 'MONTHLY', 'QUARTERLY'].includes(input.frequency)) throw new Error('دورية الجرد غير صالحة.');
    this.requireWarehouseWrite(input.warehouseId, actor);

    const id = `ccplan_${uuidv4().substring(0, 8)}`;
    this.db.run(`
      INSERT INTO inventory_cycle_count_plans (
        id, name, warehouse_id, abc_scope, frequency, next_run_date, status, notes, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?)
    `, [
      id, name, input.warehouseId, input.abcScope, input.frequency,
      input.nextRunDate, input.notes?.trim() || null, actor.id,
    ]);
    return this.getCycleCountPlans(input.warehouseId).find((p) => p.id === id)!;
  }

  /**
   * Records that a plan was executed: stamps last_run_date/last_count_id and
   * advances next_run_date by the plan frequency. The actual counting still
   * happens through the regular count-session workflow.
   */
  public markCycleCountExecuted(planId: string, countId?: string): CycleCountPlan {
    const actor = this.requireAdjust();
    const plan = this.db.query<any>(`SELECT * FROM inventory_cycle_count_plans WHERE id = ?`, [planId])[0];
    if (!plan) throw new Error('خطة الجرد غير موجودة.');
    this.requireWarehouseWrite(plan.warehouse_id, actor);
    const nextRun = addFrequency(todayISO(), plan.frequency as CycleCountFrequency);
    this.db.run(`
      UPDATE inventory_cycle_count_plans
      SET last_run_date = ?, last_count_id = COALESCE(?, last_count_id),
          next_run_date = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `, [todayISO(), countId || null, nextRun, planId]);
    void actor;
    return this.getCycleCountPlans(plan.warehouse_id).find((p) => p.id === planId)!;
  }

  public setCycleCountPlanStatus(planId: string, status: 'ACTIVE' | 'PAUSED'): CycleCountPlan {
    const actor = this.requireAdjust();
    if (!['ACTIVE', 'PAUSED'].includes(status)) throw new Error('حالة الخطة غير صالحة.');
    const plan = this.db.query<any>(`SELECT * FROM inventory_cycle_count_plans WHERE id = ?`, [planId])[0];
    if (!plan) throw new Error('خطة الجرد غير موجودة.');
    this.requireWarehouseWrite(plan.warehouse_id, actor);
    this.db.run(`UPDATE inventory_cycle_count_plans SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [status, planId]);
    return this.getCycleCountPlans(plan.warehouse_id).find((p) => p.id === planId)!;
  }

  public deleteCycleCountPlan(planId: string): void {
    const actor = this.requireAdjust();
    const plan = this.db.query<any>(`SELECT warehouse_id AS warehouseId FROM inventory_cycle_count_plans WHERE id = ?`, [planId])[0];
    if (!plan) return;
    this.requireWarehouseWrite(plan.warehouseId, actor);
    this.db.run(`DELETE FROM inventory_cycle_count_plans WHERE id = ?`, [planId]);
  }
}

function mapPutawayRule(row: any): PutawayRule {
  return {
    id: String(row.id),
    warehouseId: String(row.warehouse_id ?? row.warehouseId),
    warehouseName: String(row.warehouseName ?? ''),
    matchKind: (row.match_kind ?? row.matchKind) === 'CATEGORY' ? 'CATEGORY' : 'SKU',
    matchValue: String(row.match_value ?? row.matchValue ?? ''),
    targetZone: String(row.target_zone ?? row.targetZone ?? ''),
    targetBin: String(row.target_bin ?? row.targetBin ?? ''),
    priority: Number(row.priority ?? 1),
    maxCapacity: Number(row.max_capacity ?? row.maxCapacity ?? 0),
    isActive: Number(row.is_active ?? row.isActive ?? 1) === 1,
    notes: row.notes ?? null,
    createdAt: String(row.created_at ?? row.createdAt ?? ''),
  };
}

function mapCyclePlan(row: any): CycleCountPlan {
  return {
    id: String(row.id),
    name: String(row.name ?? ''),
    warehouseId: String(row.warehouse_id ?? row.warehouseId),
    warehouseName: String(row.warehouseName ?? ''),
    abcScope: (row.abc_scope ?? row.abcScope) as CycleCountScope,
    frequency: (row.frequency ?? 'MONTHLY') as CycleCountFrequency,
    nextRunDate: String(row.next_run_date ?? row.nextRunDate ?? ''),
    lastRunDate: row.last_run_date ?? row.lastRunDate ?? null,
    lastCountId: row.last_count_id ?? row.lastCountId ?? null,
    status: (row.status ?? 'ACTIVE') as 'ACTIVE' | 'PAUSED',
    notes: row.notes ?? null,
    createdAt: String(row.created_at ?? row.createdAt ?? ''),
  };
}

export const warehouseOpsService = new WarehouseOpsService();
