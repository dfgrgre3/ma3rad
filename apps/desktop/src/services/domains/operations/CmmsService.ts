import { v4 as uuidv4 } from 'uuid';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { PermissionService } from '../auth/PermissionService';
import { BranchAccessService } from '../auth/BranchAccessService';

// ── Shared types ─────────────────────────────────────────────────────────────

export type AssetStatus = 'ACTIVE' | 'IDLE' | 'MAINTENANCE' | 'OUT_OF_SERVICE' | 'RETIRED';
export type BreakdownSeverity = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
export type BreakdownPriority = 'LOW' | 'NORMAL' | 'HIGH' | 'URGENT';
export type BreakdownStatus = 'OPEN' | 'ASSIGNED' | 'IN_PROGRESS' | 'CONVERTED' | 'CLOSED' | 'CANCELLED';
export type PmTrigger = 'INTERVAL_DAYS' | 'RUNTIME_HOURS' | 'BOTH';
export type PmStatus = 'ACTIVE' | 'SUSPENDED';
export type WoType = 'PREVENTIVE' | 'CORRECTIVE' | 'PREDICTIVE' | 'INSPECTION';
export type WoStatus = 'OPEN' | 'IN_PROGRESS' | 'ON_HOLD' | 'PENDING_TEST' | 'COMPLETED' | 'CLOSED' | 'CANCELLED';
export type PartMoveType = 'RECEIPT' | 'RESERVE' | 'RELEASE' | 'ISSUE' | 'ADJUST';
export type UtilityType = 'ELECTRICITY' | 'GAS' | 'WATER' | 'COMPRESSED_AIR' | 'FUEL' | 'OTHER';

export interface CmmsMachine {
  id: string;
  workCenterId: string | null;
  code: string;
  name: string;
  isWorkCenter: boolean;
}

export interface CmmsAsset {
  id: string;
  workCenterId: string | null;
  workCenterName: string | null;
  code: string;
  name: string;
  category: string | null;
  location: string | null;
  status: AssetStatus;
  model: string | null;
  serialNumber: string | null;
  manufacturer: string | null;
  capacityNote: string | null;
  powerKw: number | null;
  purchaseDate: string | null;
  supplier: string | null;
  purchasePrice: number;
  warrantyUntil: string | null;
  commissionDate: string | null;
  runtimeHours: number;
  notes: string | null;
  openBreakdowns: number;
  openWorkOrders: number;
}

export interface CmmsBreakdown {
  id: string;
  reportNumber: string;
  assetId: string | null;
  assetName: string | null;
  workCenterId: string | null;
  workCenterName: string | null;
  reportedAt: string;
  downtimeStart: string | null;
  faultType: string | null;
  description: string;
  severity: BreakdownSeverity;
  priority: BreakdownPriority;
  productionImpact: string | null;
  mediaPath: string | null;
  reporterName: string | null;
  assigneeName: string | null;
  status: BreakdownStatus;
  workOrderId: string | null;
  workOrderNumber: string | null;
  resolvedAt: string | null;
  resolutionNotes: string | null;
}

export interface CmmsPmTask {
  id: string;
  planId: string;
  description: string;
  sequence: number;
  estimatedMinutes: number | null;
}

export interface CmmsPmPlan {
  id: string;
  planNumber: string;
  assetId: string | null;
  assetName: string | null;
  workCenterId: string | null;
  workCenterName: string | null;
  name: string;
  pmType: string;
  triggerType: PmTrigger;
  intervalDays: number | null;
  intervalHours: number | null;
  estimatedDurationMin: number | null;
  technicianName: string | null;
  tools: string | null;
  expectedParts: string | null;
  safetyInstructions: string | null;
  status: PmStatus;
  nextDueDate: string | null;
  nextDueHours: number | null;
  lastPerformedAt: string | null;
  tasks: CmmsPmTask[];
}

export interface CmmsWoPart {
  id: string;
  workOrderId: string;
  sparePartId: string;
  partCode: string | null;
  partName: string | null;
  quantity: number;
  reserved: boolean;
  issued: boolean;
  issuedAt: string | null;
}

export interface CmmsWoTask {
  id: string;
  workOrderId: string;
  description: string;
  done: boolean;
  doneAt: string | null;
}

export interface CmmsWorkOrder {
  id: string;
  woNumber: string;
  assetId: string | null;
  assetName: string | null;
  workCenterId: string | null;
  workCenterName: string | null;
  orderType: WoType;
  breakdownId: string | null;
  breakdownNumber: string | null;
  pmPlanId: string | null;
  title: string;
  problem: string | null;
  priority: BreakdownPriority;
  technicianName: string | null;
  status: WoStatus;
  scheduledDate: string | null;
  startedAt: string | null;
  completedAt: string | null;
  closedAt: string | null;
  workHours: number;
  laborCost: number;
  partsCost: number;
  otherCost: number;
  totalCost: number;
  result: string | null;
  testResult: string | null;
  notes: string | null;
  createdAt: string | null;
  tasks: CmmsWoTask[];
  parts: CmmsWoPart[];
}

export interface CmmsSparePart {
  id: string;
  code: string;
  name: string;
  category: string | null;
  unit: string;
  minStock: number;
  unitPrice: number;
  supplier: string | null;
  productId: string | null;
  stockQty: number;
  stockStatus: 'OK' | 'LOW' | 'OUT';
  isActive: boolean;
  machineNames: string[];
}

export interface CmmsPartMovement {
  id: string;
  sparePartId: string;
  partCode: string | null;
  workOrderId: string | null;
  woNumber: string | null;
  type: PartMoveType;
  quantity: number;
  notes: string | null;
  createdAt: string;
}

export interface CmmsUtilityMeter {
  id: string;
  meterCode: string;
  name: string;
  utilityType: UtilityType;
  workCenterId: string | null;
  workCenterName: string | null;
  assetId: string | null;
  assetName: string | null;
  location: string | null;
  unit: string;
  unitCost: number;
  isActive: boolean;
  lastReading: number | null;
  lastReadingDate: string | null;
}

export interface CmmsUtilityReading {
  id: string;
  meterId: string;
  meterCode: string | null;
  meterName: string | null;
  utilityType: UtilityType | null;
  readingDate: string;
  readingValue: number;
  previousValue: number | null;
  consumption: number;
  unitCost: number | null;
  totalCost: number;
  notes: string | null;
}

export interface CmmsDashboard {
  machinesActive: number;
  machinesDown: number;
  openBreakdowns: number;
  criticalBreakdowns: number;
  newWorkOrders: number;
  pmDueSoon: number;
  pmOverdue: number;
  lowStockParts: number;
  maintenanceCost30d: number;
  mttrHours: number | null;
  mtbfHours: number | null;
}

export type FailureMethod = 'RCA' | 'FMEA' | '5WHY' | 'RCM';
export type FailureActionStatus = 'OPEN' | 'IN_PROGRESS' | 'DONE';

export interface FailureParetoRow {
  faultType: string;
  count: number;
  downtimeMinutes: number;
  cost: number;
  sharePct: number;
  cumulativePct: number;
}

export interface FailureAssetRow {
  assetId: string | null;
  assetName: string;
  count: number;
  downtimeMinutes: number;
  mttrMinutes: number;
  mtbfHours: number | null;
  cost: number;
  repeat: boolean;
}

export interface FailureAction {
  id: string;
  assetId: string | null;
  assetName: string | null;
  faultType: string | null;
  method: FailureMethod;
  rootCause: string | null;
  action: string;
  ownerName: string | null;
  dueDate: string | null;
  status: FailureActionStatus;
}

export interface FailureAnalysis {
  from: string;
  to: string;
  totalFailures: number;
  totalDowntimeMinutes: number;
  totalCost: number;
  pareto: FailureParetoRow[];
  assets: FailureAssetRow[];
}

// ── Service ──────────────────────────────────────────────────────────────────

export class CmmsService {
  private db = DatabaseManager.getInstance();

  private actor() {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'operations.view');
    return actor;
  }

  private requireManage() {
    const actor = this.actor();
    PermissionService.require(actor, 'operations.update');
    return actor;
  }

  private num(value: unknown): number {
    const n = Number(value);
    return Number.isFinite(n) ? n : 0;
  }

  private nextCode(prefix: string, table: string): string {
    const row = this.db.query<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM ${table}`)[0];
    return `${prefix}-${String((row?.cnt ?? 0) + 1).padStart(5, '0')}`;
  }

  private today(): string {
    return new Date().toISOString().slice(0, 10);
  }

  // ═══ Page 48 — Dashboard ═══════════════════════════════════════════════════

  public getDashboard(): CmmsDashboard {
    this.actor();
    const machinesActive = this.num(this.db.query<any>(
      `SELECT COUNT(*) AS c FROM work_centers WHERE is_active = 1`)[0]?.c);
    const machinesDown = this.num(this.db.query<any>(`
      SELECT COUNT(*) AS c FROM cmms_assets WHERE status IN ('MAINTENANCE','OUT_OF_SERVICE')`)[0]?.c)
      + this.num(this.db.query<any>(`
      SELECT COUNT(DISTINCT work_center_id) AS c FROM cmms_breakdowns
      WHERE status IN ('OPEN','ASSIGNED','IN_PROGRESS') AND work_center_id IS NOT NULL`)[0]?.c);
    const bd = this.db.query<any>(`
      SELECT COUNT(*) AS total,
        SUM(CASE WHEN severity = 'CRITICAL' THEN 1 ELSE 0 END) AS critical
      FROM cmms_breakdowns WHERE status IN ('OPEN','ASSIGNED','IN_PROGRESS')`)[0];
    const newWo = this.num(this.db.query<any>(
      `SELECT COUNT(*) AS c FROM cmms_work_orders WHERE status = 'OPEN'`)[0]?.c);
    const today = this.today();
    const soon = this.db.query<any>(`SELECT date(?, '+14 days') AS d`, [today])[0]?.d ?? today;
    const pmDue = this.db.query<any>(`
      SELECT
        SUM(CASE WHEN next_due_date IS NOT NULL AND next_due_date <= ? THEN 1 ELSE 0 END) AS overdue,
        SUM(CASE WHEN next_due_date IS NOT NULL AND next_due_date > ? AND next_due_date <= ? THEN 1 ELSE 0 END) AS soon
      FROM cmms_pm_plans WHERE status = 'ACTIVE'`, [today, today, soon])[0];
    const lowStock = this.num(this.db.query<any>(`
      SELECT COUNT(*) AS c FROM cmms_spare_parts WHERE is_active = 1 AND stock_qty <= min_stock`)[0]?.c);
    const cost30 = this.num(this.db.query<any>(`
      SELECT COALESCE(SUM(total_cost),0) AS c FROM cmms_work_orders
      WHERE created_at >= date('now','-30 days')`)[0]?.c);

    // MTTR: average hours from breakdown report to resolution
    const mttrRow = this.db.query<any>(`
      SELECT AVG((julianday(resolved_at) - julianday(reported_at)) * 24) AS h
      FROM cmms_breakdowns WHERE resolved_at IS NOT NULL AND reported_at IS NOT NULL`)[0];
    const mttr = mttrRow?.h != null ? this.num(mttrRow.h) : null;

    // MTBF: average hours between consecutive breakdowns per machine
    const intervals = this.db.query<any>(`
      SELECT asset_key, reported_at FROM (
        SELECT COALESCE(asset_id, work_center_id) AS asset_key, reported_at
        FROM cmms_breakdowns
        WHERE status != 'CANCELLED' AND reported_at IS NOT NULL
      ) ORDER BY asset_key, reported_at`);
    let mtbfSum = 0, mtbfCount = 0;
    const byAsset = new Map<string, string[]>();
    for (const r of intervals) {
      const key = String(r.asset_key ?? '');
      if (!key) continue;
      const list = byAsset.get(key) ?? [];
      list.push(String(r.reported_at));
      byAsset.set(key, list);
    }
    for (const list of byAsset.values()) {
      for (let i = 1; i < list.length; i++) {
        const h = (new Date(list[i]).getTime() - new Date(list[i - 1]).getTime()) / 3600000;
        if (h > 0 && h < 24 * 365) { mtbfSum += h; mtbfCount++; }
      }
    }
    const mtbf = mtbfCount > 0 ? mtbfSum / mtbfCount : null;

    return {
      machinesActive, machinesDown,
      openBreakdowns: this.num(bd?.total),
      criticalBreakdowns: this.num(bd?.critical),
      newWorkOrders: newWo,
      pmDueSoon: this.num(pmDue?.soon), pmOverdue: this.num(pmDue?.overdue),
      lowStockParts: lowStock,
      maintenanceCost30d: cost30,
      mttrHours: mttr, mtbfHours: mtbf,
    };
  }

  public getDashboardBreakdowns(limit = 8): CmmsBreakdown[] {
    this.actor();
    return this.queryBreakdowns(`WHERE b.status IN ('OPEN','ASSIGNED','IN_PROGRESS')
      ORDER BY CASE b.severity WHEN 'CRITICAL' THEN 0 WHEN 'HIGH' THEN 1 WHEN 'MEDIUM' THEN 2 ELSE 3 END,
               b.reported_at DESC LIMIT ?`, [limit]);
  }

  // ═══ Machines / Assets (page 49) ═══════════════════════════════════════════

  public getMachines(): CmmsMachine[] {
    this.actor();
    const rows = this.db.query<any>(`
      SELECT wc.id AS work_center_id, wc.code, wc.name FROM work_centers wc
      WHERE wc.is_active = 1 ORDER BY wc.code`);
    return rows.map((r) => ({
      id: String(r.work_center_id), workCenterId: String(r.work_center_id),
      code: String(r.code), name: String(r.name), isWorkCenter: true,
    }));
  }

  public listAssets(): CmmsAsset[] {
    this.actor();
    const assets = this.db.query<any>(`
      SELECT a.*, wc.name AS wc_name,
        (SELECT COUNT(*) FROM cmms_breakdowns b WHERE b.asset_id = a.id AND b.status IN ('OPEN','ASSIGNED','IN_PROGRESS')) AS open_bd,
        (SELECT COUNT(*) FROM cmms_work_orders w WHERE w.asset_id = a.id AND w.status NOT IN ('CLOSED','CANCELLED')) AS open_wo
      FROM cmms_assets a
      LEFT JOIN work_centers wc ON wc.id = a.work_center_id
      ORDER BY a.code`);
    const mapped = assets.map((r) => this.mapAsset(r));
    const orphanWc = this.db.query<any>(`
      SELECT wc.id, wc.code, wc.name FROM work_centers wc
      WHERE wc.is_active = 1 AND wc.id NOT IN (SELECT work_center_id FROM cmms_assets WHERE work_center_id IS NOT NULL)`);
    for (const r of orphanWc) {
      mapped.push({
        id: `wc-${r.id}`, workCenterId: String(r.id), workCenterName: String(r.name),
        code: String(r.code), name: String(r.name), category: 'MAACHINE', location: null,
        status: 'ACTIVE', model: null, serialNumber: null, manufacturer: null,
        capacityNote: null, powerKw: null, purchaseDate: null, supplier: null,
        purchasePrice: 0, warrantyUntil: null, commissionDate: null, runtimeHours: 0,
        notes: null, openBreakdowns: 0, openWorkOrders: 0,
      });
    }
    return mapped;
  }

  private mapAsset(r: any): CmmsAsset {
    return {
      id: String(r.id), workCenterId: r.work_center_id ?? null,
      workCenterName: r.wc_name ?? null,
      code: String(r.code), name: String(r.name),
      category: r.category ?? null, location: r.location ?? null,
      status: (r.status ?? 'ACTIVE') as AssetStatus,
      model: r.model ?? null, serialNumber: r.serial_number ?? null,
      manufacturer: r.manufacturer ?? null, capacityNote: r.capacity_note ?? null,
      powerKw: r.power_kw ?? null, purchaseDate: r.purchase_date ?? null,
      supplier: r.supplier ?? null, purchasePrice: this.num(r.purchase_price),
      warrantyUntil: r.warranty_until ?? null, commissionDate: r.commission_date ?? null,
      runtimeHours: this.num(r.runtime_hours), notes: r.notes ?? null,
      openBreakdowns: this.num(r.open_bd), openWorkOrders: this.num(r.open_wo),
    };
  }

  public getAssetDetail(assetRef: string): {
    asset: CmmsAsset | null;
    workOrders: CmmsWorkOrder[];
    breakdowns: CmmsBreakdown[];
    parts: { id: string; code: string; name: string; quantity: number; issuedAt: string | null }[];
    costSummary: { maintenance: number; breakdowns: number; total: number };
  } {
    this.actor();
    const assetRow = this.db.query<any>(`
      SELECT a.*, wc.name AS wc_name,
        (SELECT COUNT(*) FROM cmms_breakdowns b WHERE (b.asset_id = a.id OR (a.work_center_id IS NOT NULL AND b.work_center_id = a.work_center_id)) AND b.status IN ('OPEN','ASSIGNED','IN_PROGRESS')) AS open_bd,
        (SELECT COUNT(*) FROM cmms_work_orders w WHERE (w.asset_id = a.id OR (a.work_center_id IS NOT NULL AND w.work_center_id = a.work_center_id)) AND w.status NOT IN ('CLOSED','CANCELLED')) AS open_wo
      FROM cmms_assets a LEFT JOIN work_centers wc ON wc.id = a.work_center_id WHERE a.id = ?`, [assetRef])[0];
    const workCenterRow = assetRow ? null : this.db.query<any>(`
      SELECT wc.*, NULL AS id2 FROM work_centers wc WHERE wc.id = ?`, [assetRef])[0];

    let asset: CmmsAsset | null = null;
    if (assetRow) asset = this.mapAsset(assetRow);
    else if (workCenterRow) {
      asset = {
        id: `wc-${workCenterRow.id}`, workCenterId: String(workCenterRow.id),
        workCenterName: String(workCenterRow.name), code: String(workCenterRow.code),
        name: String(workCenterRow.name), category: null, location: null, status: 'ACTIVE',
        model: null, serialNumber: null, manufacturer: null, capacityNote: null,
        powerKw: null, purchaseDate: null, supplier: null, purchasePrice: 0,
        warrantyUntil: null, commissionDate: null, runtimeHours: 0, notes: null,
        openBreakdowns: 0, openWorkOrders: 0,
      };
    }
    if (!asset) return { asset: null, workOrders: [], breakdowns: [], parts: [], costSummary: { maintenance: 0, breakdowns: 0, total: 0 } };

    const wcId = asset.workCenterId;
    const assetId = assetRow ? assetRef : null;

    const workOrders = this.db.query<any>(`
      SELECT w.*, a.name AS asset_name, wc.name AS wc_name, b.report_number AS bd_number, u.full_name AS tech_name
      FROM cmms_work_orders w
      LEFT JOIN cmms_assets a ON a.id = w.asset_id
      LEFT JOIN work_centers wc ON wc.id = w.work_center_id
      LEFT JOIN cmms_breakdowns b ON b.id = w.breakdown_id
      LEFT JOIN users u ON u.id = w.technician_id
      WHERE w.asset_id = ? OR w.work_center_id = ?
      ORDER BY w.created_at DESC LIMIT 100`, [assetId ?? '', wcId ?? ''])
      .map((r) => this.mapWorkOrder(r));

    const breakdowns = this.queryBreakdowns(
      `WHERE (b.asset_id = ? OR b.work_center_id = ?) ORDER BY b.reported_at DESC LIMIT 100`,
      [assetId ?? '', wcId ?? '']);

    const parts = this.db.query<any>(`
      SELECT wp.id, sp.code, sp.name, wp.quantity, wp.issued_at
      FROM cmms_wo_parts wp JOIN cmms_spare_parts sp ON sp.id = wp.spare_part_id
      JOIN cmms_work_orders w ON w.id = wp.work_order_id
      WHERE w.asset_id = ? OR w.work_center_id = ?
      ORDER BY wp.issued_at DESC LIMIT 100`, [assetId ?? '', wcId ?? '']);

    const costRow = this.db.query<any>(`
      SELECT COALESCE(SUM(total_cost),0) AS c FROM cmms_work_orders
      WHERE asset_id = ? OR work_center_id = ?`, [assetId ?? '', wcId ?? ''])[0];

    return {
      asset, workOrders, breakdowns, parts,
      costSummary: {
        maintenance: this.num(costRow?.c), breakdowns: 0, total: this.num(costRow?.c),
      },
    };
  }

  public upsertAsset(input: {
    id?: string; workCenterId?: string | null; code: string; name: string;
    category?: string; location?: string; status?: AssetStatus; model?: string;
    serialNumber?: string; manufacturer?: string; capacityNote?: string; powerKw?: number;
    purchaseDate?: string; supplier?: string; purchasePrice?: number; warrantyUntil?: string;
    commissionDate?: string; runtimeHours?: number; notes?: string;
  }): string {
    const actor = this.requireManage();
    const now = new Date().toISOString();
    const fields = {
      work_center_id: input.workCenterId || null,
      code: input.code.trim(), name: input.name.trim(),
      category: input.category || null, location: input.location || null,
      status: input.status || 'ACTIVE', model: input.model || null,
      serial_number: input.serialNumber || null, manufacturer: input.manufacturer || null,
      capacity_note: input.capacityNote || null, power_kw: input.powerKw ?? null,
      purchase_date: input.purchaseDate || null, supplier: input.supplier || null,
      purchase_price: this.num(input.purchasePrice), warranty_until: input.warrantyUntil || null,
      commission_date: input.commissionDate || null, runtime_hours: this.num(input.runtimeHours),
      notes: input.notes || null,
    };
    if (input.id) {
      const existing = this.db.query<any>(`SELECT id FROM cmms_assets WHERE id = ?`, [input.id])[0];
      if (!existing) throw new Error('الأصل غير موجود.');
      const sets = Object.keys(fields).map((k) => `${k} = ?`).join(', ');
      this.db.run(`UPDATE cmms_assets SET ${sets}, updated_at = ? WHERE id = ?`,
        [...Object.values(fields), now, input.id]);
      return input.id;
    }
    const id = uuidv4();
    this.db.run(
      `INSERT INTO cmms_assets (id, ${Object.keys(fields).join(', ')}, created_by, created_at, updated_at)
       VALUES (?, ${Object.keys(fields).map(() => '?').join(', ')}, ?, ?, ?)`,
      [id, ...Object.values(fields), actor.id, now, now]);
    return id;
  }

  public setAssetStatus(id: string, status: AssetStatus, location?: string): void {
    this.requireManage();
    const sets = ['status = ?', 'updated_at = ?'];
    const params: any[] = [status, new Date().toISOString()];
    if (location !== undefined) { sets.push('location = ?'); params.push(location || null); }
    params.push(id);
    this.db.run(`UPDATE cmms_assets SET ${sets.join(', ')} WHERE id = ?`, params);
  }

  // ═══ Page 50 — Preventive maintenance plans ════════════════════════════════

  public listPmPlans(): CmmsPmPlan[] {
    this.actor();
    const plans = this.db.query<any>(`
      SELECT p.*, a.name AS asset_name, wc.name AS wc_name, u.full_name AS tech_name
      FROM cmms_pm_plans p
      LEFT JOIN cmms_assets a ON a.id = p.asset_id
      LEFT JOIN work_centers wc ON wc.id = p.work_center_id
      LEFT JOIN users u ON u.id = p.technician_id
      ORDER BY p.status, p.next_due_date`);
    const tasks = this.db.query<any>(`SELECT * FROM cmms_pm_tasks ORDER BY plan_id, sequence`);
    const byPlan = new Map<string, CmmsPmTask[]>();
    for (const t of tasks) {
      const list = byPlan.get(t.plan_id) ?? [];
      list.push({ id: t.id, planId: t.plan_id, description: t.description, sequence: this.num(t.sequence), estimatedMinutes: t.estimated_minutes ?? null });
      byPlan.set(t.plan_id, list);
    }
    return plans.map((r) => ({
      id: String(r.id), planNumber: String(r.plan_number),
      assetId: r.asset_id ?? null, assetName: r.asset_name ?? null,
      workCenterId: r.work_center_id ?? null, workCenterName: r.wc_name ?? null,
      name: String(r.name), pmType: String(r.pm_type), triggerType: r.trigger_type as PmTrigger,
      intervalDays: r.interval_days ?? null, intervalHours: r.interval_hours ?? null,
      estimatedDurationMin: r.estimated_duration_min ?? null,
      technicianName: r.tech_name ?? null, tools: r.tools ?? null,
      expectedParts: r.expected_parts ?? null, safetyInstructions: r.safety_instructions ?? null,
      status: r.status as PmStatus, nextDueDate: r.next_due_date ?? null,
      nextDueHours: r.next_due_hours ?? null, lastPerformedAt: r.last_performed_at ?? null,
      tasks: byPlan.get(r.id) ?? [],
    }));
  }

  public async createPmPlan(input: {
    assetId?: string | null; workCenterId?: string | null; name: string;
    pmType?: string; triggerType?: PmTrigger; intervalDays?: number; intervalHours?: number;
    estimatedDurationMin?: number; technicianId?: string; tools?: string; expectedParts?: string;
    safetyInstructions?: string; tasks?: string[]; nextDueDate?: string;
  }): Promise<string> {
    const actor = this.requireManage();
    const id = uuidv4();
    const planNumber = this.nextCode('PM', 'cmms_pm_plans');
    const now = new Date().toISOString();
    await this.db.executeDurableTransaction(async (db) => {
      db.run(
        `INSERT INTO cmms_pm_plans (id, plan_number, asset_id, work_center_id, name, pm_type, trigger_type,
          interval_days, interval_hours, estimated_duration_min, technician_id, tools, expected_parts,
          safety_instructions, status, next_due_date, branch_id, created_by, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,'ACTIVE',?,?,?, ?,?)`,
        [id, planNumber, input.assetId || null, input.workCenterId || null, input.name.trim(),
          input.pmType || 'PREVENTIVE', input.triggerType || 'INTERVAL_DAYS',
          input.intervalDays ?? null, input.intervalHours ?? null, input.estimatedDurationMin ?? null,
          input.technicianId || null, input.tools || null, input.expectedParts || null,
          input.safetyInstructions || null, input.nextDueDate || null,
          this.currentBranchId(), actor.id, now, now]);
      (input.tasks ?? []).forEach((desc, i) => {
        if (!desc.trim()) return;
        db.run(`INSERT INTO cmms_pm_tasks (id, plan_id, description, sequence) VALUES (?,?,?,?)`,
          [uuidv4(), id, desc.trim(), i + 1]);
      });
    });
    return id;
  }

  public updatePmPlan(id: string, input: Partial<{
    name: string; pmType: string; triggerType: PmTrigger; intervalDays: number; intervalHours: number;
    estimatedDurationMin: number; technicianId: string | null; tools: string; expectedParts: string;
    safetyInstructions: string; nextDueDate: string; status: PmStatus;
  }>): void {
    this.requireManage();
    const allowed: Record<string, string> = {
      name: 'name', pmType: 'pm_type', triggerType: 'trigger_type', intervalDays: 'interval_days',
      intervalHours: 'interval_hours', estimatedDurationMin: 'estimated_duration_min',
      technicianId: 'technician_id', tools: 'tools', expectedParts: 'expected_parts',
      safetyInstructions: 'safety_instructions', nextDueDate: 'next_due_date', status: 'status',
    };
    const sets: string[] = []; const params: any[] = [];
    for (const [key, col] of Object.entries(allowed)) {
      const v = (input as any)[key];
      if (v !== undefined) { sets.push(`${col} = ?`); params.push(v); }
    }
    if (!sets.length) return;
    sets.push(`updated_at = ?`); params.push(new Date().toISOString(), id);
    this.db.run(`UPDATE cmms_pm_plans SET ${sets.join(', ')} WHERE id = ?`, params);
  }

  public suspendPmPlan(id: string, suspend: boolean): void {
    this.updatePmPlan(id, { status: suspend ? 'SUSPENDED' : 'ACTIVE' });
  }

  public addPmTask(planId: string, description: string): void {
    this.requireManage();
    const seq = this.num(this.db.query<any>(
      `SELECT COALESCE(MAX(sequence),0)+1 AS s FROM cmms_pm_tasks WHERE plan_id = ?`, [planId])[0]?.s);
    this.db.run(`INSERT INTO cmms_pm_tasks (id, plan_id, description, sequence) VALUES (?,?,?,?)`,
      [uuidv4(), planId, description.trim(), seq]);
  }

  public deletePmTask(taskId: string): void {
    this.requireManage();
    this.db.run(`DELETE FROM cmms_pm_tasks WHERE id = ?`, [taskId]);
  }

  public async generateWorkOrderFromPlan(planId: string, technicianId?: string): Promise<string> {
    const actor = this.requireManage();
    const plan = (await this.db.queryAsync<any>(`SELECT * FROM cmms_pm_plans WHERE id = ?`, [planId]))[0];
    if (!plan) throw new Error('خطة الصيانة غير موجودة.');
    if (plan.status !== 'ACTIVE') throw new Error('الخطة موقوفة.');
    const tasks = await this.db.queryAsync<any>(`SELECT * FROM cmms_pm_tasks WHERE plan_id = ? ORDER BY sequence`, [planId]);
    return this.createWorkOrderInternal({
      assetId: plan.asset_id, workCenterId: plan.work_center_id,
      orderType: 'PREVENTIVE', pmPlanId: planId,
      title: plan.name,
      problem: plan.safety_instructions || null,
      priority: 'NORMAL', technicianId: technicianId || plan.technician_id || undefined,
      scheduledDate: plan.next_due_date || undefined,
      notes: [plan.tools ? `الأدوات: ${plan.tools}` : '', plan.expected_parts ? `قطع غيار متوقعة: ${plan.expected_parts}` : ''].filter(Boolean).join('\n') || undefined,
      tasks: tasks.map((t) => String(t.description)),
      actorId: actor.id,
    });
  }

  // ═══ Page 51 — Breakdown reports ═══════════════════════════════════════════

  private breakdownSelect(): string {
    return `SELECT b.*, a.name AS asset_name, wc.name AS wc_name,
        COALESCE(u.full_name, e.name) AS reporter_name,
        COALESCE(au.full_name, ae.name) AS assignee_name,
        w.wo_number AS wo_number
      FROM cmms_breakdowns b
      LEFT JOIN cmms_assets a ON a.id = b.asset_id
      LEFT JOIN work_centers wc ON wc.id = b.work_center_id
      LEFT JOIN users u ON u.id = b.reported_by
      LEFT JOIN employees e ON e.id = b.reported_by
      LEFT JOIN users au ON au.id = b.assigned_to
      LEFT JOIN employees ae ON ae.id = b.assigned_to
      LEFT JOIN cmms_work_orders w ON w.id = b.work_order_id`;
  }

  private queryBreakdowns(where: string, params: any[] = []): CmmsBreakdown[] {
    return this.db.query<any>(`${this.breakdownSelect()} ${where}`, params).map((r) => ({
      id: String(r.id), reportNumber: String(r.report_number),
      assetId: r.asset_id ?? null, assetName: r.asset_name ?? null,
      workCenterId: r.work_center_id ?? null, workCenterName: r.wc_name ?? null,
      reportedAt: String(r.reported_at ?? ''), downtimeStart: r.downtime_start ?? null,
      faultType: r.fault_type ?? null, description: String(r.description ?? ''),
      severity: (r.severity ?? 'MEDIUM') as BreakdownSeverity,
      priority: (r.priority ?? 'NORMAL') as BreakdownPriority,
      productionImpact: r.production_impact ?? null, mediaPath: r.media_path ?? null,
      reporterName: r.reporter_name ?? null, assigneeName: r.assignee_name ?? null,
      status: r.status as BreakdownStatus, workOrderId: r.work_order_id ?? null,
      workOrderNumber: r.wo_number ?? null, resolvedAt: r.resolved_at ?? null,
      resolutionNotes: r.resolution_notes ?? null,
    }));
  }

  public listBreakdowns(status?: string): CmmsBreakdown[] {
    this.actor();
    const where = status ? `WHERE b.status = ?` : `WHERE b.status != 'CANCELLED'`;
    const params = status ? [status] : [];
    return this.queryBreakdowns(`${where} ORDER BY b.reported_at DESC LIMIT 300`, params);
  }

  public createBreakdown(input: {
    assetId?: string | null; workCenterId?: string | null; downtimeStart?: string;
    faultType?: string; description: string; severity?: BreakdownSeverity;
    priority?: BreakdownPriority; productionImpact?: string; mediaPath?: string;
    assignedTo?: string;
  }): string {
    const actor = this.requireManage();
    const id = uuidv4();
    const reportNumber = this.nextCode('BD', 'cmms_breakdowns');
    const now = new Date().toISOString();
    this.db.run(
      `INSERT INTO cmms_breakdowns (id, report_number, asset_id, work_center_id, reported_at, downtime_start,
        fault_type, description, severity, priority, production_impact, media_path, reported_by, reporter_name,
        assigned_to, assignee_name, status, branch_id, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [id, reportNumber, input.assetId || null, input.workCenterId || null, now,
        input.downtimeStart || null, input.faultType || null, input.description.trim(),
        input.severity || 'MEDIUM', input.priority || 'NORMAL', input.productionImpact || null,
        input.mediaPath || null, actor.id, actor.fullName || null,
        input.assignedTo || null, null,
        input.assignedTo ? 'ASSIGNED' : 'OPEN', this.currentBranchId(), now, now]);
    return id;
  }

  public assignBreakdown(id: string, userId: string, userName?: string): void {
    this.requireManage();
    this.db.run(
      `UPDATE cmms_breakdowns SET assigned_to = ?, assignee_name = ?,
        status = CASE WHEN status = 'OPEN' THEN 'ASSIGNED' ELSE status END, updated_at = ? WHERE id = ?`,
      [userId, userName || null, new Date().toISOString(), id]);
  }

  public setBreakdownPriority(id: string, priority: BreakdownPriority): void {
    this.requireManage();
    this.db.run(`UPDATE cmms_breakdowns SET priority = ?, updated_at = ? WHERE id = ?`,
      [priority, new Date().toISOString(), id]);
  }

  public async convertBreakdownToWorkOrder(breakdownId: string): Promise<string> {
    const actor = this.requireManage();
    const bd = (await this.db.queryAsync<any>(`SELECT * FROM cmms_breakdowns WHERE id = ?`, [breakdownId]))[0];
    if (!bd) throw new Error('بلاغ العطل غير موجود.');
    if (bd.status === 'CONVERTED' || bd.status === 'CLOSED') throw new Error('البلاغ محوّل أو مغلق مسبقاً.');
    const woId = await this.createWorkOrderInternal({
      assetId: bd.asset_id, workCenterId: bd.work_center_id,
      orderType: 'CORRECTIVE', breakdownId, title: `عطل: ${bd.description.slice(0, 80)}`,
      problem: bd.description, priority: bd.priority === 'URGENT' ? 'URGENT' : bd.priority === 'HIGH' ? 'HIGH' : 'NORMAL',
      technicianId: bd.assigned_to || undefined,
      actorId: actor.id,
    });
    await this.db.runAsync(
      `UPDATE cmms_breakdowns SET status = 'CONVERTED', work_order_id = ?, updated_at = ? WHERE id = ?`,
      [woId, new Date().toISOString(), breakdownId]);
    return woId;
  }

  public closeBreakdown(id: string, resolutionNotes?: string): void {
    this.requireManage();
    this.db.run(
      `UPDATE cmms_breakdowns SET status = 'CLOSED', resolved_at = ?, resolution_notes = COALESCE(?, resolution_notes), updated_at = ? WHERE id = ?`,
      [new Date().toISOString(), resolutionNotes || null, new Date().toISOString(), id]);
  }

  // ═══ Page 52 — Work orders ═════════════════════════════════════════════════

  private woSelect(): string {
    return `SELECT w.*, a.name AS asset_name, wc.name AS wc_name,
        b.report_number AS bd_number, u.full_name AS tech_name
      FROM cmms_work_orders w
      LEFT JOIN cmms_assets a ON a.id = w.asset_id
      LEFT JOIN work_centers wc ON wc.id = w.work_center_id
      LEFT JOIN cmms_breakdowns b ON b.id = w.breakdown_id
      LEFT JOIN users u ON u.id = w.technician_id`;
  }

  private mapWorkOrder(r: any): CmmsWorkOrder {
    return {
      id: String(r.id), woNumber: String(r.wo_number),
      assetId: r.asset_id ?? null, assetName: r.asset_name ?? null,
      workCenterId: r.work_center_id ?? null, workCenterName: r.wc_name ?? null,
      orderType: r.order_type as WoType, breakdownId: r.breakdown_id ?? null,
      breakdownNumber: r.bd_number ?? null, pmPlanId: r.pm_plan_id ?? null,
      title: String(r.title), problem: r.problem ?? null,
      priority: (r.priority ?? 'NORMAL') as BreakdownPriority,
      technicianName: r.tech_name ?? null, status: r.status as WoStatus,
      scheduledDate: r.scheduled_date ?? null, startedAt: r.started_at ?? null,
      completedAt: r.completed_at ?? null, closedAt: r.closed_at ?? null,
      workHours: this.num(r.work_hours), laborCost: this.num(r.labor_cost),
      partsCost: this.num(r.parts_cost), otherCost: this.num(r.other_cost),
      totalCost: this.num(r.total_cost), result: r.result ?? null, testResult: r.test_result ?? null,
      notes: r.notes ?? null, createdAt: r.created_at ?? null,
      tasks: [], parts: [],
    };
  }

  private attachWoChildren(rows: CmmsWorkOrder[]): CmmsWorkOrder[] {
    if (!rows.length) return rows;
    const ids = rows.map((r) => r.id);
    const marks = ids.map(() => '?').join(',');
    const tasks = this.db.query<any>(
      `SELECT * FROM cmms_wo_tasks WHERE work_order_id IN (${marks})`, ids);
    const parts = this.db.query<any>(
      `SELECT wp.*, sp.code AS part_code, sp.name AS part_name
       FROM cmms_wo_parts wp JOIN cmms_spare_parts sp ON sp.id = wp.spare_part_id
       WHERE wp.work_order_id IN (${marks})`, ids);
    const taskMap = new Map<string, CmmsWoTask[]>();
    for (const t of tasks) {
      const list = taskMap.get(t.work_order_id) ?? [];
      list.push({ id: t.id, workOrderId: t.work_order_id, description: t.description, done: !!t.done, doneAt: t.done_at ?? null });
      taskMap.set(t.work_order_id, list);
    }
    const partMap = new Map<string, CmmsWoPart[]>();
    for (const p of parts) {
      const list = partMap.get(p.work_order_id) ?? [];
      list.push({
        id: p.id, workOrderId: p.work_order_id, sparePartId: p.spare_part_id,
        partCode: p.part_code ?? null, partName: p.part_name ?? null,
        quantity: this.num(p.quantity), reserved: !!p.reserved, issued: !!p.issued,
        issuedAt: p.issued_at ?? null,
      });
      partMap.set(p.work_order_id, list);
    }
    for (const wo of rows) {
      wo.tasks = taskMap.get(wo.id) ?? [];
      wo.parts = partMap.get(wo.id) ?? [];
    }
    return rows;
  }

  public listWorkOrders(status?: string): CmmsWorkOrder[] {
    this.actor();
    const where = status ? `WHERE w.status = ?` : `WHERE w.status != 'CANCELLED'`;
    const params = status ? [status] : [];
    const rows = this.db.query<any>(
      `${this.woSelect()} ${where} ORDER BY w.created_at DESC LIMIT 300`, params)
      .map((r) => this.mapWorkOrder(r));
    return this.attachWoChildren(rows);
  }

  public getWorkOrder(id: string): CmmsWorkOrder | null {
    this.actor();
    const row = this.db.query<any>(`${this.woSelect()} WHERE w.id = ?`, [id])[0];
    if (!row) return null;
    return this.attachWoChildren([this.mapWorkOrder(row)])[0];
  }

  private async createWorkOrderInternal(input: {
    assetId?: string | null; workCenterId?: string | null; orderType?: WoType;
    breakdownId?: string | null; pmPlanId?: string | null; title: string;
    problem?: string | null; priority?: BreakdownPriority; technicianId?: string;
    scheduledDate?: string; notes?: string; tasks?: string[]; actorId: string;
  }): Promise<string> {
    const id = uuidv4();
    const woNumber = this.nextCode('WO', 'cmms_work_orders');
    const now = new Date().toISOString();
    await this.db.executeDurableTransaction(async (db) => {
      db.run(
        `INSERT INTO cmms_work_orders (id, wo_number, asset_id, work_center_id, order_type, breakdown_id, pm_plan_id,
          title, problem, priority, technician_id, status, scheduled_date, notes, branch_id, created_by, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?, 'OPEN', ?,?,?,?,?,?,?)`,
        [id, woNumber, input.assetId || null, input.workCenterId || null,
          input.orderType || 'CORRECTIVE', input.breakdownId || null, input.pmPlanId || null,
          input.title.trim(), input.problem || null, input.priority || 'NORMAL',
          input.technicianId || null, input.scheduledDate || null, input.notes || null,
          this.currentBranchId(), input.actorId, now, now]);
      (input.tasks ?? []).forEach((desc) => {
        if (!desc.trim()) return;
        db.run(`INSERT INTO cmms_wo_tasks (id, work_order_id, description) VALUES (?,?,?)`,
          [uuidv4(), id, desc.trim()]);
      });
    });
    return id;
  }

  public async createWorkOrder(input: {
    assetId?: string | null; workCenterId?: string | null; orderType?: WoType;
    title: string; problem?: string; priority?: BreakdownPriority; technicianId?: string;
    scheduledDate?: string; notes?: string; tasks?: string[];
  }): Promise<string> {
    const actor = this.requireManage();
    return this.createWorkOrderInternal({ ...input, actorId: actor.id });
  }

  public updateWorkOrder(id: string, input: Partial<{
    title: string; problem: string; priority: BreakdownPriority; technicianId: string | null;
    scheduledDate: string; notes: string; workHours: number; laborCost: number;
    otherCost: number; result: string; testResult: string;
  }>): void {
    this.requireManage();
    const allowed: Record<string, string> = {
      title: 'title', problem: 'problem', priority: 'priority', technicianId: 'technician_id',
      scheduledDate: 'scheduled_date', notes: 'notes', workHours: 'work_hours',
      laborCost: 'labor_cost', otherCost: 'other_cost', result: 'result', testResult: 'test_result',
    };
    const sets: string[] = []; const params: any[] = [];
    for (const [key, col] of Object.entries(allowed)) {
      const v = (input as any)[key];
      if (v !== undefined) { sets.push(`${col} = ?`); params.push(v); }
    }
    if (!sets.length) return;
    sets.push('updated_at = ?'); params.push(new Date().toISOString(), id);
    this.db.run(`UPDATE cmms_work_orders SET ${sets.join(', ')} WHERE id = ?`, params);
    this.recalcWoCost(id);
  }

  private recalcWoCost(id: string): void {
    this.db.run(
      `UPDATE cmms_work_orders SET total_cost = COALESCE(labor_cost,0) + COALESCE(parts_cost,0) + COALESCE(other_cost,0)
       WHERE id = ?`, [id]);
  }

  public transitionWorkOrder(id: string, action: 'start' | 'hold' | 'resume' | 'complete' | 'test' | 'close' | 'cancel'): void {
    this.requireManage();
    const now = new Date().toISOString();
    const map: Record<string, string> = {
      start: 'IN_PROGRESS', hold: 'ON_HOLD', resume: 'IN_PROGRESS',
      complete: 'COMPLETED', test: 'PENDING_TEST', close: 'CLOSED', cancel: 'CANCELLED',
    };
    const status = map[action];
    const sets = [`status = ?`, `updated_at = ?`];
    const params: any[] = [status, now];
    if (action === 'start') { sets.push('started_at = COALESCE(started_at, ?)'); params.push(now); }
    if (action === 'complete') { sets.push('completed_at = ?'); params.push(now); }
    if (action === 'close') { sets.push('closed_at = ?'); params.push(now); }
    params.push(id);
    this.db.run(`UPDATE cmms_work_orders SET ${sets.join(', ')} WHERE id = ?`, params);
    // When a WO linked to a breakdown completes, close the breakdown too
    if (action === 'complete' || action === 'close') {
      this.db.run(
        `UPDATE cmms_breakdowns SET status = 'CLOSED', resolved_at = COALESCE(resolved_at, ?), updated_at = ?
         WHERE work_order_id = ? AND status IN ('CONVERTED','IN_PROGRESS','ASSIGNED','OPEN')`,
        [now, now, id]);
    }
    if (action === 'cancel') {
      this.db.run(`UPDATE cmms_breakdowns SET status = 'OPEN', work_order_id = NULL, updated_at = ? WHERE work_order_id = ?`, [now, id]);
    }
    // Complete a linked PM plan occurrence: schedule next due
    const planId = this.db.query<any>(`SELECT pm_plan_id FROM cmms_work_orders WHERE id = ?`, [id])[0]?.pm_plan_id;
    if (planId && (action === 'complete' || action === 'close')) {
      const plan = this.db.query<any>(`SELECT * FROM cmms_pm_plans WHERE id = ?`, [planId])[0];
      if (plan) {
        const updates: string[] = [`last_performed_at = ?`, `last_work_order_id = ?`, `updated_at = ?`];
        const p: any[] = [now, id, now];
        if (plan.interval_days) {
          updates.push(`next_due_date = date(?, '+' || ? || ' days')`);
          p.push(now.slice(0, 10), plan.interval_days);
        }
        if (plan.trigger_type === 'RUNTIME_HOURS' || plan.trigger_type === 'BOTH') {
          const base = this.num(plan.next_due_hours) || this.num(plan.interval_hours) || 0;
          updates.push(`next_due_hours = ?`); p.push(base + this.num(plan.interval_hours));
        }
        p.push(planId);
        this.db.run(`UPDATE cmms_pm_plans SET ${updates.join(', ')} WHERE id = ?`, p);
      }
    }
  }

  // ═══ Page 52 — WO tasks & parts ════════════════════════════════════════════

  public addWoTask(workOrderId: string, description: string): void {
    this.requireManage();
    this.db.run(`INSERT INTO cmms_wo_tasks (id, work_order_id, description) VALUES (?,?,?)`,
      [uuidv4(), workOrderId, description.trim()]);
  }

  public toggleWoTask(taskId: string): void {
    this.requireManage();
    this.db.run(`UPDATE cmms_wo_tasks SET done = 1 - done, done_at = CASE WHEN done = 0 THEN datetime('now') ELSE NULL END WHERE id = ?`, [taskId]);
  }

  public deleteWoTask(taskId: string): void {
    this.requireManage();
    this.db.run(`DELETE FROM cmms_wo_tasks WHERE id = ?`, [taskId]);
  }

  public addWoPart(workOrderId: string, sparePartId: string, quantity: number): string {
    this.requireManage();
    const id = uuidv4();
    this.db.run(
      `INSERT INTO cmms_wo_parts (id, work_order_id, spare_part_id, quantity) VALUES (?,?,?,?)`,
      [id, workOrderId, sparePartId, quantity]);
    return id;
  }

  public removeWoPart(partRowId: string): void {
    this.requireManage();
    this.db.run(`DELETE FROM cmms_wo_parts WHERE id = ?`, [partRowId]);
  }

  public async reserveWoPart(partRowId: string): Promise<void> {
    this.requireManage();
    const row = this.db.query<any>(`SELECT * FROM cmms_wo_parts WHERE id = ?`, [partRowId])[0];
    if (!row) throw new Error('البند غير موجود.');
    if (row.reserved) return;
    const part = this.db.query<any>(`SELECT * FROM cmms_spare_parts WHERE id = ?`, [row.spare_part_id])[0];
    if (!part) throw new Error('قطعة الغيار غير موجودة.');
    const available = this.num(part.stock_qty) - this.num(this.db.query<any>(`
      SELECT COALESCE(SUM(quantity),0) AS r FROM cmms_wo_parts WHERE spare_part_id = ? AND reserved = 1 AND issued = 0`,
      [row.spare_part_id])[0]?.r);
    if (available < this.num(row.quantity)) throw new Error('الكمية المتاحة غير كافية للحجز.');
    const now = new Date().toISOString();
    await this.db.executeDurableTransaction(async (db) => {
      db.run(`UPDATE cmms_wo_parts SET reserved = 1 WHERE id = ?`, [partRowId]);
      db.run(`INSERT INTO cmms_part_movements (id, spare_part_id, work_order_id, type, quantity, notes, created_by, created_at)
              VALUES (?,?,?,?,?,?,?,?)`,
        [uuidv4(), row.spare_part_id, row.work_order_id, 'RESERVE', row.quantity, 'حجز لأمر صيانة', this.actor().id, now]);
    });
  }

  public async releaseWoPart(partRowId: string): Promise<void> {
    this.requireManage();
    const row = this.db.query<any>(`SELECT * FROM cmms_wo_parts WHERE id = ? AND issued = 0`, [partRowId])[0];
    if (!row) return;
    const now = new Date().toISOString();
    await this.db.executeDurableTransaction(async (db) => {
      db.run(`UPDATE cmms_wo_parts SET reserved = 0 WHERE id = ?`, [partRowId]);
      db.run(`INSERT INTO cmms_part_movements (id, spare_part_id, work_order_id, type, quantity, notes, created_by, created_at)
              VALUES (?,?,?,?,?,?,?,?)`,
        [uuidv4(), row.spare_part_id, row.work_order_id, 'RELEASE', row.quantity, 'تحرير حجز', this.actor().id, now]);
    });
  }

  public async issueWoPart(partRowId: string): Promise<void> {
    const actor = this.requireManage();
    const row = this.db.query<any>(`SELECT * FROM cmms_wo_parts WHERE id = ?`, [partRowId])[0];
    if (!row) throw new Error('البند غير موجود.');
    if (row.issued) return;
    const now = new Date().toISOString();
    await this.db.executeDurableTransaction(async (db) => {
      const part = db.query<any>(`SELECT * FROM cmms_spare_parts WHERE id = ?`, [row.spare_part_id])[0];
      if (!part) throw new Error('قطعة الغيار غير موجودة.');
      const onHand = this.num(part.stock_qty);
      if (onHand < this.num(row.quantity)) throw new Error('رصيد قطعة الغيار غير كافٍ للصرف.');
      const cost = this.num(row.quantity) * this.num(part.unit_price);
      db.run(`UPDATE cmms_spare_parts SET stock_qty = stock_qty - ?, updated_at = ? WHERE id = ?`,
        [row.quantity, now, row.spare_part_id]);
      db.run(`UPDATE cmms_wo_parts SET issued = 1, issued_at = ?, reserved = 1 WHERE id = ?`, [now, partRowId]);
      db.run(`UPDATE cmms_work_orders SET parts_cost = parts_cost + ?, total_cost = total_cost + ? WHERE id = ?`,
        [cost, cost, row.work_order_id]);
      db.run(`INSERT INTO cmms_part_movements (id, spare_part_id, work_order_id, type, quantity, notes, created_by, created_at)
              VALUES (?,?,?,?,?,?,?,?)`,
        [uuidv4(), row.spare_part_id, row.work_order_id, 'ISSUE', row.quantity,
          `صرف لأمر صيانة ${row.work_order_id}`, actor.id, now]);
    });
  }

  // ═══ Page 53 — Spare parts ═════════════════════════════════════════════════

  public listSpareParts(): CmmsSparePart[] {
    this.actor();
    const parts = this.db.query<any>(`SELECT * FROM cmms_spare_parts ORDER BY code`);
    const links = this.db.query<any>(`
      SELECT m.spare_part_id, COALESCE(a.name, wc.name) AS machine_name
      FROM cmms_part_machines m
      LEFT JOIN cmms_assets a ON a.id = m.asset_id
      LEFT JOIN work_centers wc ON wc.id = m.work_center_id`);
    const byPart = new Map<string, string[]>();
    for (const l of links) {
      const list = byPart.get(l.spare_part_id) ?? [];
      if (l.machine_name) list.push(String(l.machine_name));
      byPart.set(l.spare_part_id, list);
    }
    return parts.map((r) => {
      const stockQty = this.num(r.stock_qty);
      const minStock = this.num(r.min_stock);
      return {
        id: String(r.id), code: String(r.code), name: String(r.name),
        category: r.category ?? null, unit: String(r.unit ?? 'PCS'),
        minStock, unitPrice: this.num(r.unit_price), supplier: r.supplier ?? null,
        productId: r.product_id ?? null, stockQty,
        stockStatus: stockQty <= 0 ? 'OUT' : stockQty <= minStock ? 'LOW' : 'OK',
        isActive: !!r.is_active, machineNames: byPart.get(r.id) ?? [],
      };
    });
  }

  public createSparePart(input: {
    code: string; name: string; category?: string; unit?: string; minStock?: number;
    unitPrice?: number; supplier?: string; productId?: string; stockQty?: number; notes?: string;
  }): string {
    const actor = this.requireManage();
    const id = uuidv4();
    const now = new Date().toISOString();
    this.db.run(
      `INSERT INTO cmms_spare_parts (id, code, name, category, unit, min_stock, unit_price, supplier,
        product_id, stock_qty, notes, branch_id, created_by, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [id, input.code.trim(), input.name.trim(), input.category || null, input.unit || 'PCS',
        this.num(input.minStock), this.num(input.unitPrice), input.supplier || null,
        input.productId || null, this.num(input.stockQty), input.notes || null,
        this.currentBranchId(), actor.id, now, now]);
    if (this.num(input.stockQty) > 0) {
      this.db.run(`INSERT INTO cmms_part_movements (id, spare_part_id, type, quantity, notes, created_by, created_at)
                   VALUES (?,?,?,?,?,?,?)`,
        [uuidv4(), id, 'RECEIPT', input.stockQty, 'رصيد افتتاحي', actor.id, now]);
    }
    return id;
  }

  public updateSparePart(id: string, input: Partial<{
    name: string; category: string; unit: string; minStock: number; unitPrice: number;
    supplier: string; productId: string | null; isActive: boolean; notes: string;
  }>): void {
    this.requireManage();
    const allowed: Record<string, string> = {
      name: 'name', category: 'category', unit: 'unit', minStock: 'min_stock',
      unitPrice: 'unit_price', supplier: 'supplier', productId: 'product_id',
      isActive: 'is_active', notes: 'notes',
    };
    const sets: string[] = []; const params: any[] = [];
    for (const [key, col] of Object.entries(allowed)) {
      const v = (input as any)[key];
      if (v !== undefined) { sets.push(`${col} = ?`); params.push(typeof v === 'boolean' ? (v ? 1 : 0) : v); }
    }
    if (!sets.length) return;
    sets.push('updated_at = ?'); params.push(new Date().toISOString(), id);
    this.db.run(`UPDATE cmms_spare_parts SET ${sets.join(', ')} WHERE id = ?`, params);
  }

  public async adjustSparePartStock(partId: string, quantity: number, notes?: string): Promise<void> {
    const actor = this.requireManage();
    const part = this.db.query<any>(`SELECT * FROM cmms_spare_parts WHERE id = ?`, [partId])[0];
    if (!part) throw new Error('قطعة الغيار غير موجودة.');
    const newQty = this.num(part.stock_qty) + quantity;
    if (newQty < 0) throw new Error('الكمية لا يمكن أن تصبح سالبة.');
    const type: PartMoveType = quantity >= 0 ? 'RECEIPT' : 'ADJUST';
    const now = new Date().toISOString();
    await this.db.executeDurableTransaction(async (db) => {
      db.run(`UPDATE cmms_spare_parts SET stock_qty = ?, updated_at = ? WHERE id = ?`, [newQty, now, partId]);
      db.run(`INSERT INTO cmms_part_movements (id, spare_part_id, type, quantity, notes, created_by, created_at)
              VALUES (?,?,?,?,?,?,?)`,
        [uuidv4(), partId, type, Math.abs(quantity), notes || null, actor.id, now]);
    });
  }

  public linkPartMachine(sparePartId: string, workCenterId?: string | null, assetId?: string | null): void {
    this.requireManage();
    if (!workCenterId && !assetId) return;
    const exists = this.db.query<any>(
      `SELECT id FROM cmms_part_machines WHERE spare_part_id = ? AND COALESCE(work_center_id,'') = COALESCE(?, '') AND COALESCE(asset_id,'') = COALESCE(?, '')`,
      [sparePartId, workCenterId || null, assetId || null])[0];
    if (exists) return;
    this.db.run(`INSERT INTO cmms_part_machines (id, spare_part_id, work_center_id, asset_id) VALUES (?,?,?,?)`,
      [uuidv4(), sparePartId, workCenterId || null, assetId || null]);
  }

  public unlinkPartMachine(linkId: string): void {
    this.requireManage();
    this.db.run(`DELETE FROM cmms_part_machines WHERE id = ?`, [linkId]);
  }

  public getPartMachineLinks(sparePartId: string): { id: string; machineName: string | null }[] {
    this.actor();
    return this.db.query<any>(`
      SELECT m.id, COALESCE(a.name, wc.name) AS machine_name
      FROM cmms_part_machines m
      LEFT JOIN cmms_assets a ON a.id = m.asset_id
      LEFT JOIN work_centers wc ON wc.id = m.work_center_id
      WHERE m.spare_part_id = ?`, [sparePartId]);
  }

  public getPartMovements(sparePartId: string, limit = 100): CmmsPartMovement[] {
    this.actor();
    return this.db.query<any>(`
      SELECT m.*, sp.code AS part_code, w.wo_number
      FROM cmms_part_movements m
      JOIN cmms_spare_parts sp ON sp.id = m.spare_part_id
      LEFT JOIN cmms_work_orders w ON w.id = m.work_order_id
      WHERE m.spare_part_id = ? ORDER BY m.created_at DESC LIMIT ?`, [sparePartId, limit])
      .map((r) => ({
        id: String(r.id), sparePartId: String(r.spare_part_id), partCode: r.part_code ?? null,
        workOrderId: r.work_order_id ?? null, woNumber: r.wo_number ?? null,
        type: r.type as PartMoveType, quantity: this.num(r.quantity),
        notes: r.notes ?? null, createdAt: String(r.created_at ?? ''),
      }));
  }

  // ═══ Page 54 — Utilities ═══════════════════════════════════════════════════

  public listUtilityMeters(): CmmsUtilityMeter[] {
    this.actor();
    return this.db.query<any>(`
      SELECT m.*, wc.name AS wc_name, a.name AS asset_name,
        (SELECT r.reading_value FROM cmms_utility_readings r WHERE r.meter_id = m.id ORDER BY r.reading_date DESC LIMIT 1) AS last_value,
        (SELECT r.reading_date FROM cmms_utility_readings r WHERE r.meter_id = m.id ORDER BY r.reading_date DESC LIMIT 1) AS last_date
      FROM cmms_utility_meters m
      LEFT JOIN work_centers wc ON wc.id = m.work_center_id
      LEFT JOIN cmms_assets a ON a.id = m.asset_id
      ORDER BY m.meter_code`).map((r) => ({
        id: String(r.id), meterCode: String(r.meter_code), name: String(r.name),
        utilityType: r.utility_type as UtilityType,
        workCenterId: r.work_center_id ?? null, workCenterName: r.wc_name ?? null,
        assetId: r.asset_id ?? null, assetName: r.asset_name ?? null,
        location: r.location ?? null, unit: String(r.unit ?? ''), unitCost: this.num(r.unit_cost),
        isActive: !!r.is_active, lastReading: r.last_value ?? null, lastReadingDate: r.last_date ?? null,
      }));
  }

  public createUtilityMeter(input: {
    meterCode: string; name: string; utilityType?: UtilityType; workCenterId?: string | null;
    assetId?: string | null; location?: string; unit?: string; unitCost?: number;
  }): string {
    const actor = this.requireManage();
    const id = uuidv4();
    const now = new Date().toISOString();
    this.db.run(
      `INSERT INTO cmms_utility_meters (id, meter_code, name, utility_type, work_center_id, asset_id,
        location, unit, unit_cost, branch_id, created_by, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [id, input.meterCode.trim(), input.name.trim(), input.utilityType || 'ELECTRICITY',
        input.workCenterId || null, input.assetId || null, input.location || null,
        input.unit || 'kWh', this.num(input.unitCost), this.currentBranchId(), actor.id, now, now]);
    return id;
  }

  public recordUtilityReading(input: {
    meterId: string; readingDate: string; readingValue: number; unitCost?: number; notes?: string;
  }): string {
    const actor = this.requireManage();
    const meter = this.db.query<any>(`SELECT * FROM cmms_utility_meters WHERE id = ?`, [input.meterId])[0];
    if (!meter) throw new Error('العداد غير موجود.');
    const prev = this.db.query<any>(
      `SELECT reading_value FROM cmms_utility_readings WHERE meter_id = ? AND reading_date < ?
       ORDER BY reading_date DESC LIMIT 1`, [input.meterId, input.readingDate])[0];
    const prevValue = prev ? this.num(prev.reading_value) : null;
    const consumption = prevValue != null ? Math.max(0, input.readingValue - prevValue) : 0;
    const unitCost = input.unitCost ?? this.num(meter.unit_cost);
    const totalCost = consumption * unitCost;
    const id = uuidv4();
    this.db.run(
      `INSERT INTO cmms_utility_readings (id, meter_id, reading_date, reading_value, previous_value,
        consumption, unit_cost, total_cost, recorded_by, notes)
       VALUES (?,?,?,?,?,?,?,?,?,?)
       ON CONFLICT(meter_id, reading_date) DO UPDATE SET
        reading_value = excluded.reading_value, previous_value = excluded.previous_value,
        consumption = excluded.consumption, unit_cost = excluded.unit_cost,
        total_cost = excluded.total_cost, notes = excluded.notes`,
      [id, input.meterId, input.readingDate, input.readingValue, prevValue,
        consumption, unitCost, totalCost, actor.id, input.notes || null]);
    return id;
  }

  public getUtilityReadings(meterId: string, limit = 60): CmmsUtilityReading[] {
    this.actor();
    return this.db.query<any>(`
      SELECT r.*, m.meter_code, m.name AS meter_name, m.utility_type
      FROM cmms_utility_readings r JOIN cmms_utility_meters m ON m.id = r.meter_id
      WHERE r.meter_id = ? ORDER BY r.reading_date DESC LIMIT ?`, [meterId, limit])
      .map((r) => this.mapReading(r));
  }

  public getUtilityConsumption(fromDate: string, toDate: string): {
    rows: (CmmsUtilityReading & { machineName: string | null })[];
    totalConsumption: number;
    totalCost: number;
    producedQty: number;
    costPerUnit: number | null;
    byType: { utilityType: string; consumption: number; cost: number }[];
  } {
    this.actor();
    const rows = this.db.query<any>(`
      SELECT r.*, m.meter_code, m.name AS meter_name, m.utility_type, m.unit,
        COALESCE(wc.name, a.name) AS machine_name
      FROM cmms_utility_readings r
      JOIN cmms_utility_meters m ON m.id = r.meter_id
      LEFT JOIN work_centers wc ON wc.id = m.work_center_id
      LEFT JOIN cmms_assets a ON a.id = m.asset_id
      WHERE r.reading_date BETWEEN ? AND ?
      ORDER BY r.reading_date DESC, m.meter_code`, [fromDate, toDate]);
    const mapped = rows.map((r) => ({ ...this.mapReading(r), machineName: r.machine_name ?? null }));
    const totalConsumption = mapped.reduce((s, r) => s + r.consumption, 0);
    const totalCost = mapped.reduce((s, r) => s + r.totalCost, 0);
    const byTypeMap = new Map<string, { utilityType: string; consumption: number; cost: number }>();
    for (const r of mapped) {
      const t = r.utilityType ?? 'OTHER';
      const e = byTypeMap.get(t) ?? { utilityType: t, consumption: 0, cost: 0 };
      e.consumption += r.consumption; e.cost += r.totalCost;
      byTypeMap.set(t, e);
    }
    const produced = this.db.query<any>(`
      SELECT COALESCE(SUM(produced_qty),0) AS q FROM production_orders
      WHERE status = 'COMPLETED' AND completed_at IS NOT NULL
        AND date(completed_at) BETWEEN ? AND ?`, [fromDate, toDate])[0];
    const producedQty = this.num(produced?.q);
    return {
      rows: mapped, totalConsumption, totalCost, producedQty,
      costPerUnit: producedQty > 0 ? totalCost / producedQty : null,
      byType: [...byTypeMap.values()],
    };
  }

  private mapReading(r: any): CmmsUtilityReading {
    return {
      id: String(r.id), meterId: String(r.meter_id), meterCode: r.meter_code ?? null,
      meterName: r.meter_name ?? null, utilityType: (r.utility_type ?? null) as UtilityType | null,
      readingDate: String(r.reading_date ?? ''), readingValue: this.num(r.reading_value),
      previousValue: r.previous_value ?? null, consumption: this.num(r.consumption),
      unitCost: r.unit_cost ?? null, totalCost: this.num(r.total_cost),
      notes: r.notes ?? null,
    };
  }

  // ═══ Helpers ═══════════════════════════════════════════════════════════════

  private currentBranchId(): string | null {
    try {
      return new BranchAccessService().getCurrentBranchId(AuthService.requireAuth());
    } catch { return null; }
  }

  public getUsers(): { id: string; name: string }[] {
    this.actor();
    return this.db.query<any>(
      `SELECT id, COALESCE(full_name, email) AS name FROM users WHERE is_active = 1 ORDER BY name`)
      .map((r) => ({ id: String(r.id), name: String(r.name ?? '') }));
  }

  public getEmployees(): { id: string; name: string }[] {
    this.actor();
    return this.db.query<any>(
      `SELECT id, name FROM employees WHERE status != 'SUSPENDED' ORDER BY name LIMIT 300`)
      .map((r) => ({ id: String(r.id), name: String(r.name ?? '') }));
  }

  public getProducts(): { id: string; name: string }[] {
    this.actor();
    return this.db.query<any>(`SELECT id, name FROM products ORDER BY name LIMIT 500`)
      .map((r) => ({ id: String(r.id), name: String(r.name ?? '') }));
  }

  // ═══ CMMS-09 — Failure analysis (Pareto, MTTR/MTBF, prevention actions) ═════

  public getFailureAnalysis(from?: string, to?: string): FailureAnalysis {
    this.actor();
    const end = to || this.today();
    const start = from || new Date(Date.now() - 180 * 86400000).toISOString().slice(0, 10);
    const rows = this.db.query<any>(
      `SELECT b.id, b.asset_id, COALESCE(a.name, 'غير محدد') AS assetName,
              COALESCE(NULLIF(TRIM(b.fault_type), ''), 'غير مصنف') AS faultType,
              COALESCE(b.downtime_start, b.reported_at) AS startAt, b.resolved_at,
              COALESCE((SELECT SUM(w.total_cost) FROM cmms_work_orders w
                        WHERE w.breakdown_id = b.id AND w.status <> 'CANCELLED'), 0) AS cost
       FROM cmms_breakdowns b LEFT JOIN cmms_assets a ON a.id = b.asset_id
       WHERE b.status <> 'CANCELLED' AND substr(b.reported_at, 1, 10) BETWEEN ? AND ?
       ORDER BY b.reported_at`, [start, end]);

    const minutes = (r: any): number => {
      if (!r.resolved_at || !r.startAt) return 0;
      const d = (new Date(r.resolved_at).getTime() - new Date(r.startAt).getTime()) / 60000;
      return Number.isFinite(d) && d > 0 ? Math.round(d) : 0;
    };

    const byFault = new Map<string, { count: number; down: number; cost: number }>();
    const byAsset = new Map<string, { id: string | null; name: string; times: number[]; down: number; cost: number; resolved: number }>();
    for (const r of rows) {
      const m = minutes(r);
      const cost = this.num(r.cost);
      const f = byFault.get(r.faultType) || { count: 0, down: 0, cost: 0 };
      f.count += 1; f.down += m; f.cost += cost;
      byFault.set(r.faultType, f);
      const key = r.asset_id || '__none__';
      const a = byAsset.get(key) || { id: r.asset_id || null, name: r.assetName, times: [] as number[], down: 0, cost: 0, resolved: 0 };
      a.times.push(new Date(r.startAt).getTime());
      a.down += m; a.cost += cost; if (m > 0) a.resolved += 1;
      byAsset.set(key, a);
    }

    const totalFailures = rows.length;
    let cumulative = 0;
    const pareto: FailureParetoRow[] = [...byFault.entries()]
      .sort((x, y) => y[1].count - x[1].count || y[1].down - x[1].down)
      .map(([faultType, v]) => {
        const sharePct = totalFailures ? (v.count / totalFailures) * 100 : 0;
        cumulative += sharePct;
        return {
          faultType, count: v.count, downtimeMinutes: v.down, cost: Math.round(v.cost * 100) / 100,
          sharePct: Math.round(sharePct * 10) / 10, cumulativePct: Math.round(Math.min(cumulative, 100) * 10) / 10,
        };
      });

    const assets: FailureAssetRow[] = [...byAsset.values()].map((a) => {
      const sorted = a.times.filter(Number.isFinite).sort((x, y) => x - y);
      let gapSum = 0;
      for (let i = 1; i < sorted.length; i += 1) gapSum += sorted[i] - sorted[i - 1];
      return {
        assetId: a.id, assetName: a.name, count: a.times.length, downtimeMinutes: a.down,
        mttrMinutes: a.resolved ? Math.round(a.down / a.resolved) : 0,
        mtbfHours: sorted.length > 1 ? Math.round((gapSum / (sorted.length - 1) / 3600000) * 10) / 10 : null,
        cost: Math.round(a.cost * 100) / 100,
        repeat: a.times.length >= 3,
      };
    }).sort((x, y) => y.count - x.count || y.downtimeMinutes - x.downtimeMinutes);

    return {
      from: start, to: end, totalFailures,
      totalDowntimeMinutes: pareto.reduce((sum, p) => sum + p.downtimeMinutes, 0),
      totalCost: Math.round(pareto.reduce((sum, p) => sum + p.cost, 0) * 100) / 100,
      pareto, assets,
    };
  }

  public getFailureActions(status?: FailureActionStatus): FailureAction[] {
    this.actor();
    return this.db.query<any>(
      `SELECT f.*, a.name AS assetName FROM cmms_failure_actions f
       LEFT JOIN cmms_assets a ON a.id = f.asset_id
       ${status ? 'WHERE f.status = ?' : ''} ORDER BY f.created_at DESC`, status ? [status] : [])
      .map((r) => ({
        id: r.id, assetId: r.asset_id ?? null, assetName: r.assetName ?? null,
        faultType: r.fault_type ?? null, method: r.method, rootCause: r.root_cause ?? null,
        action: r.action, ownerName: r.owner_name ?? null, dueDate: r.due_date ?? null, status: r.status,
      }));
  }

  public createFailureAction(input: {
    assetId?: string; faultType?: string; method?: FailureMethod; rootCause?: string;
    action: string; ownerName?: string; dueDate?: string;
  }): FailureAction {
    const actor = this.requireManage();
    if (!input.action?.trim()) throw new Error('الإجراء الوقائي مطلوب.');
    if (!input.assetId && !input.faultType?.trim()) throw new Error('حدد المعدة أو نوع العطل.');
    const method = input.method || 'RCA';
    if (!['RCA', 'FMEA', '5WHY', 'RCM'].includes(method)) throw new Error('منهج تحليل غير صالح.');
    const id = `cfa_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    this.db.run(
      `INSERT INTO cmms_failure_actions
        (id, asset_id, fault_type, method, root_cause, action, owner_name, due_date, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, input.assetId || null, input.faultType?.trim() || null, method,
       input.rootCause?.trim() || null, input.action.trim(), input.ownerName?.trim() || null,
       input.dueDate || null, actor.id]);
    return this.getFailureActions().find((x) => x.id === id)!;
  }

  public setFailureActionStatus(id: string, status: FailureActionStatus): void {
    this.requireManage();
    if (!['OPEN', 'IN_PROGRESS', 'DONE'].includes(status)) throw new Error('حالة غير صالحة.');
    const found = this.db.query<any>(`SELECT id FROM cmms_failure_actions WHERE id = ?`, [id])[0];
    if (!found) throw new Error('الإجراء غير موجود.');
    this.db.run(
      `UPDATE cmms_failure_actions SET status = ?, done_at = ? WHERE id = ?`,
      [status, status === 'DONE' ? new Date().toISOString() : null, id]);
  }

  public getFailureAssetOptions(): { id: string; name: string }[] {
    this.actor();
    return this.db.query<any>(`SELECT id, name FROM cmms_assets WHERE status <> 'RETIRED' ORDER BY name LIMIT 500`)
      .map((r) => ({ id: String(r.id), name: String(r.name ?? '') }));
  }
}
