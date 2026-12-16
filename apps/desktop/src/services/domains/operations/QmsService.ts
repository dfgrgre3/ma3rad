import { SodEngine, SEVERITY_RANK } from '../security/SodEngine';
import { v4 as uuidv4 } from 'uuid';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { BusinessRecordSyncService } from '../../../sync/BusinessRecordSyncService';

// ── Shared types ─────────────────────────────────────────────────────────────

export type QmsStage = 'INCOMING' | 'IN_PROCESS' | 'FINAL' | 'DELIVERY';
export type PlanStatus = 'DRAFT' | 'ACTIVE' | 'RETIRED';
export type NcSeverity = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
export type NcStatus = 'OPEN' | 'CONTAINED' | 'UNDER_REVIEW' | 'CLOSED';
export type CapaStatus = 'OPEN' | 'IN_PROGRESS' | 'VERIFYING' | 'CLOSED' | 'CANCELLED';
export type InstrumentStatus = 'ACTIVE' | 'BLOCKED' | 'RETIRED';
export type HoldStatus = 'HELD' | 'RELEASED' | 'SCRAPPED' | 'RECALLED';
export type IncomingDecision = 'PENDING' | 'PASS' | 'CONDITIONAL' | 'REJECT';

export interface PlanCharacteristic {
  id: string;
  planId: string;
  name: string;
  specMin: number | null;
  specMax: number | null;
  unit: string | null;
  measurementToolId: string | null;
  measurementToolName: string | null;
  method: string | null;
  required: boolean;
  sortOrder: number;
}

export interface InspectionPlan {
  id: string;
  code: string;
  productId: string | null;
  productName: string | null;
  itemName: string;
  stage: QmsStage;
  method: string | null;
  frequency: string | null;
  sampleSize: number | null;
  acceptCriteria: string | null;
  rejectCriteria: string | null;
  version: number;
  status: PlanStatus;
  notes: string | null;
  characteristics: PlanCharacteristic[];
  createdAt: string;
}

export interface QmsInstrument {
  id: string;
  code: string;
  name: string;
  category: string;
  location: string | null;
  certificateRef: string | null;
  approvedBody: string | null;
  lastCalibrationDate: string | null;
  nextDueDate: string | null;
  calibrationResults: string | null;
  attachmentRef: string | null;
  status: InstrumentStatus;
  blockReason: string | null;
  notes: string | null;
  calibrationStatus: 'VALID' | 'DUE_SOON' | 'EXPIRED' | 'NEVER';
  createdAt: string;
}

export interface IncomingQueueItem {
  grnId: string;
  grnNumber: string;
  date: string;
  supplierName: string;
  purchaseOrderNumber: string | null;
  warehouseName: string | null;
  status: string;
  totalReceived: number;
  itemCount: number;
  inspectionId: string | null;
  inspectionCode: string | null;
  inspectionStatus: string | null;
  decision: string | null;
}

export interface IncomingInspectionItem {
  id: string;
  grnItemId: string | null;
  productId: string | null;
  productName: string;
  batchNumber: string | null;
  quantity: number;
  sampleSize: number | null;
  result: 'PENDING' | 'PASS' | 'FAIL';
  decision: 'PENDING' | 'ACCEPT' | 'CONDITIONAL' | 'REJECT';
  notes: string | null;
}

export interface IncomingInspection {
  id: string;
  code: string;
  grnId: string;
  grnNumber: string;
  supplierName: string;
  purchaseOrderNumber: string | null;
  status: 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';
  decision: IncomingDecision;
  sampleSpecs: string | null;
  results: string | null;
  certificateRef: string | null;
  conditionalExpiry: string | null;
  conditionalApprovedBy: string | null;
  resampleOf: string | null;
  notes: string | null;
  items: IncomingInspectionItem[];
  createdAt: string;
}

export interface QmsReading {
  id: string;
  refType: 'MFG_CHECK' | 'INCOMING' | 'FINAL';
  refId: string;
  characteristic: string;
  measuredValue: number | null;
  unit: string | null;
  pass: boolean | null;
  instrumentId: string | null;
  instrumentCode: string | null;
  imageRef: string | null;
  notes: string | null;
  createdAt: string;
}

export interface Nonconformance {
  id: string;
  code: string;
  productId: string | null;
  productName: string | null;
  itemName: string;
  productionOrderId: string | null;
  orderNumber: string | null;
  batchRef: string | null;
  detectionPoint: string;
  description: string;
  severity: NcSeverity;
  affectedQty: number;
  ownerId: string | null;
  ownerName: string | null;
  decision: string | null;
  status: NcStatus;
  sourceType: string | null;
  sourceId: string | null;
  createdAt: string;
  closedAt: string | null;
}

export interface CapaTask {
  id: string;
  capaId: string;
  title: string;
  assignee: string | null;
  dueDate: string | null;
  done: boolean;
  doneAt: string | null;
}

export interface Capa {
  id: string;
  code: string;
  ncId: string | null;
  ncCode: string | null;
  problem: string;
  rootCause: string | null;
  correctiveAction: string | null;
  preventiveAction: string | null;
  ownerId: string | null;
  ownerName: string | null;
  dueDate: string | null;
  evidence: string | null;
  effectiveness: string | null;
  effectivenessResult: string | null;
  status: CapaStatus;
  tasks: CapaTask[];
  createdAt: string;
  closedAt: string | null;
}

export interface BatchHold {
  id: string;
  batchId: string | null;
  batchNumber: string | null;
  productId: string | null;
  productName: string | null;
  warehouseId: string | null;
  quantity: number;
  reason: string;
  ncId: string | null;
  status: HoldStatus;
  createdAt: string;
  resolvedAt: string | null;
}

export interface QmsDashboard {
  totalChecks: number;
  acceptedCount: number;
  rejectedCount: number;
  acceptanceRate: number | null;
  rejectionRate: number | null;
  openNcCount: number;
  topDefects: Array<{ code: string; name: string; quantity: number }>;
  supplierResults: Array<{ supplier: string; total: number; passed: number; failed: number; conditional: number }>;
  pendingInspections: number;
  heldBatches: number;
  openCapas: number;
  calibrationAlerts: number;
}

export interface TraceResult {
  query: string;
  queryType: 'BATCH' | 'ORDER' | 'INVOICE' | 'GRN' | 'SUPPLIER_LOT';
  found: boolean;
  batches: any[];
  productionOrders: any[];
  operations: any[];
  qualityChecks: any[];
  materialLots: any[];
  sales: any[];
  holds: BatchHold[];
  matchedGrnId?: string | null;
  matchedOrderId?: string | null;
  matchedBatchIds?: string[];
}

// ── Service ──────────────────────────────────────────────────────────────────

export class QmsService {
  private db = DatabaseManager.getInstance();

  private actor() {
    return AuthService.requireAuth();
  }

  private num(value: unknown): number {
    const n = Number(value);
    return Number.isFinite(n) ? n : 0;
  }

  private nextCode(prefix: string, table: string): string {
    const row = this.db.query<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM ${table}`)[0];
    return `${prefix}-${String((row?.cnt ?? 0) + 1).padStart(4, '0')}`;
  }

  // ═══ Page 39 — Dashboard ═══════════════════════════════════════════════════

  public getDashboard(): QmsDashboard {
    this.actor();
    const checks = this.db.query<any>(`
      SELECT result, COUNT(*) AS cnt FROM manufacturing_quality_checks GROUP BY result`);
    const totalChecks = checks.reduce((s, r) => s + this.num(r.cnt), 0);
    const passRow = checks.find((r) => r.result === 'PASS');
    const failRow = checks.find((r) => r.result === 'FAIL');
    const acceptedCount = this.num(passRow?.cnt);
    const rejectedCount = this.num(failRow?.cnt);
    const decided = acceptedCount + rejectedCount;

    const topDefects = this.db.query<any>(`
      SELECT dc.code, dc.name, SUM(d.quantity) AS quantity
      FROM manufacturing_quality_check_defects d
      JOIN manufacturing_defect_codes dc ON dc.id = d.defect_code_id
      GROUP BY dc.code ORDER BY quantity DESC LIMIT 5`);

    const supplierRows = this.db.query<any>(`
      SELECT COALESCE(s.name, 'غير محدد') AS supplier, i.decision,
             COUNT(*) AS cnt
      FROM qms_incoming_inspections i
      LEFT JOIN suppliers s ON s.id = i.supplier_id
      WHERE i.status = 'COMPLETED'
      GROUP BY i.supplier_id, i.decision`);
    const supplierMap = new Map<string, { supplier: string; total: number; passed: number; failed: number; conditional: number }>();
    for (const r of supplierRows) {
      const key = r.supplier;
      const entry = supplierMap.get(key) || { supplier: key, total: 0, passed: 0, failed: 0, conditional: 0 };
      const cnt = this.num(r.cnt);
      entry.total += cnt;
      if (r.decision === 'PASS') entry.passed += cnt;
      else if (r.decision === 'REJECT') entry.failed += cnt;
      else if (r.decision === 'CONDITIONAL') entry.conditional += cnt;
      supplierMap.set(key, entry);
    }

    const pendingRow = this.db.query<any>(`
      SELECT
        (SELECT COUNT(*) FROM manufacturing_quality_checks WHERE result = 'PENDING') +
        (SELECT COUNT(*) FROM qms_incoming_inspections WHERE status = 'IN_PROGRESS') AS pending,
        (SELECT COUNT(*) FROM production_qc_holds WHERE status = 'HELD') +
        (SELECT COUNT(*) FROM qms_batch_holds WHERE status = 'HELD') AS held,
        (SELECT COUNT(*) FROM qms_nonconformances WHERE status != 'CLOSED') AS openNc,
        (SELECT COUNT(*) FROM qms_capas WHERE status NOT IN ('CLOSED','CANCELLED')) AS openCapa`)[0];

    const calibRow = this.db.query<any>(`
      SELECT COUNT(*) AS cnt FROM qms_instruments
      WHERE status = 'ACTIVE' AND next_due_date IS NOT NULL
        AND next_due_date <= date('now', '+30 days')`)[0];

    return {
      totalChecks,
      acceptedCount,
      rejectedCount,
      acceptanceRate: decided > 0 ? Math.round((acceptedCount / decided) * 1000) / 10 : null,
      rejectionRate: decided > 0 ? Math.round((rejectedCount / decided) * 1000) / 10 : null,
      openNcCount: this.num(pendingRow?.openNc),
      topDefects: topDefects.map((r) => ({ code: r.code, name: r.name, quantity: this.num(r.quantity) })),
      supplierResults: [...supplierMap.values()].sort((a, b) => b.total - a.total),
      pendingInspections: this.num(pendingRow?.pending),
      heldBatches: this.num(pendingRow?.held),
      openCapas: this.num(pendingRow?.openCapa),
      calibrationAlerts: this.num(calibRow?.cnt),
    };
  }

  // ═══ Page 40 — Inspection Plans ════════════════════════════════════════════

  private mapPlan(row: any): InspectionPlan {
    return {
      id: row.id,
      code: row.code,
      productId: row.productId ?? null,
      productName: row.productName ?? null,
      itemName: row.itemName,
      stage: row.stage,
      method: row.method ?? null,
      frequency: row.frequency ?? null,
      sampleSize: row.sampleSize === null || row.sampleSize === undefined ? null : this.num(row.sampleSize),
      acceptCriteria: row.acceptCriteria ?? null,
      rejectCriteria: row.rejectCriteria ?? null,
      version: this.num(row.version) || 1,
      status: row.status,
      notes: row.notes ?? null,
      characteristics: [],
      createdAt: row.createdAt,
    };
  }

  private loadCharacteristics(planIds: string[]): Map<string, PlanCharacteristic[]> {
    const map = new Map<string, PlanCharacteristic[]>();
    if (!planIds.length) return map;
    const rows = this.db.query<any>(`
      SELECT c.*, i.name AS toolName
      FROM qms_plan_characteristics c
      LEFT JOIN qms_instruments i ON i.id = c.measurement_tool_id
      WHERE c.plan_id IN (${planIds.map(() => '?').join(',')})
      ORDER BY c.sort_order, c.name`, planIds);
    for (const r of rows) {
      const list = map.get(r.planId) || [];
      list.push({
        id: r.id, planId: r.planId, name: r.name,
        specMin: r.specMin ?? null, specMax: r.specMax ?? null,
        unit: r.unit ?? null, measurementToolId: r.measurementToolId ?? null,
        measurementToolName: r.toolName ?? null,
        method: r.method ?? null, required: this.num(r.required) === 1,
        sortOrder: this.num(r.sortOrder),
      });
      map.set(r.planId, list);
    }
    return map;
  }

  public getPlans(stage?: QmsStage, status?: PlanStatus): InspectionPlan[] {
    this.actor();
    const conditions: string[] = [];
    const params: any[] = [];
    if (stage) { conditions.push('p.stage = ?'); params.push(stage); }
    if (status) { conditions.push('p.status = ?'); params.push(status); }
    const rows = this.db.query<any>(`
      SELECT p.*, pr.name AS productName
      FROM qms_inspection_plans p
      LEFT JOIN products pr ON pr.id = p.product_id
      ${conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''}
      ORDER BY p.created_at DESC`, params);
    const chars = this.loadCharacteristics(rows.map((r) => r.id));
    return rows.map((r) => ({ ...this.mapPlan(r), characteristics: chars.get(r.id) || [] }));
  }

  public getPlan(id: string): InspectionPlan | null {
    this.actor();
    const row = this.db.query<any>(`
      SELECT p.*, pr.name AS productName
      FROM qms_inspection_plans p LEFT JOIN products pr ON pr.id = p.product_id
      WHERE p.id = ?`, [id])[0];
    if (!row) return null;
    const chars = this.loadCharacteristics([id]);
    return { ...this.mapPlan(row), characteristics: chars.get(id) || [] };
  }

  public createPlan(input: {
    productId?: string; itemName: string; stage: QmsStage; method?: string;
    frequency?: string; sampleSize?: number; acceptCriteria?: string;
    rejectCriteria?: string; notes?: string;
  }): InspectionPlan {
    this.actor();
    if (!input.itemName?.trim()) throw new Error('اسم الصنف مطلوب.');
    if (!['INCOMING', 'IN_PROCESS', 'FINAL', 'DELIVERY'].includes(input.stage)) throw new Error('مرحلة الفحص غير صالحة.');
    const id = `qip_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    const code = this.nextCode('QIP', 'qms_inspection_plans');
    this.db.run(
      `INSERT INTO qms_inspection_plans
        (id, code, product_id, item_name, stage, method, frequency, sample_size,
         accept_criteria, reject_criteria, version, status, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'DRAFT', ?)`,
      [id, code, input.productId || null, input.itemName.trim(), input.stage,
       input.method?.trim() || null, input.frequency?.trim() || null,
       input.sampleSize ?? null, input.acceptCriteria?.trim() || null,
       input.rejectCriteria?.trim() || null, input.notes?.trim() || null]
    );
    return this.getPlan(id)!;
  }

  public updatePlan(id: string, input: Partial<{
    productId: string | null; itemName: string; stage: QmsStage; method: string;
    frequency: string; sampleSize: number | null; acceptCriteria: string;
    rejectCriteria: string; notes: string;
  }>): InspectionPlan {
    this.actor();
    const existing = this.db.query<any>(`SELECT id, status FROM qms_inspection_plans WHERE id = ?`, [id])[0];
    if (!existing) throw new Error('خطة الفحص غير موجودة.');
    if (existing.status === 'RETIRED') throw new Error('لا يمكن تعديل خطة متقاعدة — أنشئ نسخة جديدة.');
    const sets: string[] = [];
    const params: any[] = [];
    const map: Record<string, string> = {
      productId: 'product_id', itemName: 'item_name', stage: 'stage', method: 'method',
      frequency: 'frequency', sampleSize: 'sample_size', acceptCriteria: 'accept_criteria',
      rejectCriteria: 'reject_criteria', notes: 'notes',
    };
    for (const [key, col] of Object.entries(map)) {
      const value = (input as any)[key];
      if (value === undefined) continue;
      sets.push(`${col} = ?`);
      params.push(typeof value === 'string' ? (value.trim() || null) : value);
    }
    if (sets.length) {
      sets.push(`updated_at = datetime('now')`);
      params.push(id);
      this.db.run(`UPDATE qms_inspection_plans SET ${sets.join(', ')} WHERE id = ?`, params);
    }
    return this.getPlan(id)!;
  }

  public setPlanStatus(id: string, status: PlanStatus): InspectionPlan {
    this.actor();
    this.db.run(`UPDATE qms_inspection_plans SET status = ?, updated_at = datetime('now') WHERE id = ?`, [status, id]);
    return this.getPlan(id)!;
  }

  public addCharacteristic(planId: string, input: {
    name: string; specMin?: number | null; specMax?: number | null; unit?: string;
    measurementToolId?: string | null; method?: string; required?: boolean;
  }): PlanCharacteristic {
    this.actor();
    if (!input.name?.trim()) throw new Error('اسم الخاصية مطلوب.');
    if (input.specMin != null && input.specMax != null && input.specMin > input.specMax) {
      throw new Error('الحد الأدنى يجب أن يكون أصغر من الأقصى.');
    }
    const plan = this.db.query<any>(`SELECT status FROM qms_inspection_plans WHERE id = ?`, [planId])[0];
    if (!plan) throw new Error('خطة الفحص غير موجودة.');
    if (plan.status === 'RETIRED') throw new Error('لا يمكن إضافة خاصية لخطة متقاعدة.');
    const id = `qpc_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    const orderRow = this.db.query<any>(`SELECT COALESCE(MAX(sort_order),0)+1 AS next FROM qms_plan_characteristics WHERE plan_id = ?`, [planId])[0];
    this.db.run(
      `INSERT INTO qms_plan_characteristics
        (id, plan_id, name, spec_min, spec_max, unit, measurement_tool_id, method, required, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, planId, input.name.trim(), input.specMin ?? null, input.specMax ?? null,
       input.unit?.trim() || null, input.measurementToolId || null,
       input.method?.trim() || null, input.required === false ? 0 : 1, this.num(orderRow?.next)]
    );
    return this.getPlan(planId)!.characteristics.find((c) => c.id === id)!;
  }

  public updateCharacteristic(charId: string, input: Partial<{
    name: string; specMin: number | null; specMax: number | null; unit: string;
    measurementToolId: string | null; method: string; required: boolean;
  }>): void {
    this.actor();
    const sets: string[] = [];
    const params: any[] = [];
    const map: Record<string, string> = {
      name: 'name', specMin: 'spec_min', specMax: 'spec_max', unit: 'unit',
      measurementToolId: 'measurement_tool_id', method: 'method', required: 'required',
    };
    for (const [key, col] of Object.entries(map)) {
      const value = (input as any)[key];
      if (value === undefined) continue;
      sets.push(`${col} = ?`);
      params.push(key === 'required' ? (value ? 1 : 0) : (typeof value === 'string' ? (value.trim() || null) : value));
    }
    if (!sets.length) return;
    params.push(charId);
    this.db.run(`UPDATE qms_plan_characteristics SET ${sets.join(', ')} WHERE id = ?`, params);
  }

  public removeCharacteristic(charId: string): void {
    this.actor();
    this.db.run(`DELETE FROM qms_plan_characteristics WHERE id = ?`, [charId]);
  }

  /** Issue a new version: retires the current plan and clones it as DRAFT v+1. */
  public async newPlanVersion(planId: string): Promise<InspectionPlan> {
    this.actor();
    const plan = this.getPlan(planId);
    if (!plan) throw new Error('خطة الفحص غير موجودة.');
    if (plan.status === 'RETIRED') throw new Error('الخطة متقاعدة بالفعل.');
    const newId = `qip_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    const code = this.nextCode('QIP', 'qms_inspection_plans');
    await this.db.executeDurableTransaction(async (db) => {
      db.run(
        `UPDATE qms_inspection_plans SET status = 'RETIRED', updated_at = datetime('now') WHERE id = ?`,
        [planId]
      );
      db.run(
        `INSERT INTO qms_inspection_plans
          (id, code, product_id, item_name, stage, method, frequency, sample_size,
           accept_criteria, reject_criteria, version, status, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'DRAFT', ?)`,
        [newId, code, plan.productId, plan.itemName, plan.stage, plan.method, plan.frequency,
         plan.sampleSize, plan.acceptCriteria, plan.rejectCriteria, plan.version + 1, plan.notes]
      );
      for (const c of plan.characteristics) {
        db.run(
          `INSERT INTO qms_plan_characteristics
            (id, plan_id, name, spec_min, spec_max, unit, measurement_tool_id, method, required, sort_order)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [`qpc_${uuidv4().replace(/-/g, '').slice(0, 12)}`, newId, c.name, c.specMin, c.specMax,
           c.unit, c.measurementToolId, c.method, c.required ? 1 : 0, c.sortOrder]
        );
      }
    });
    return this.getPlan(newId)!;
  }

  // ═══ Page 46 — Instruments & Calibration ═══════════════════════════════════

  private calibrationStatus(nextDue: string | null): QmsInstrument['calibrationStatus'] {
    if (!nextDue) return 'NEVER';
    const today = new Date().toISOString().slice(0, 10);
    if (nextDue < today) return 'EXPIRED';
    if (new Date(nextDue).getTime() - new Date(today).getTime() <= 30 * 86400000) return 'DUE_SOON';
    return 'VALID';
  }

  private mapInstrument(row: any): QmsInstrument {
    return {
      id: row.id, code: row.code, name: row.name, category: row.category,
      location: row.location ?? null, certificateRef: row.certificateRef ?? null,
      approvedBody: row.approvedBody ?? null,
      lastCalibrationDate: row.lastCalibrationDate ?? null,
      nextDueDate: row.nextDueDate ?? null,
      calibrationResults: row.calibrationResults ?? null,
      attachmentRef: row.attachmentRef ?? null,
      status: row.status || 'ACTIVE',
      blockReason: row.blockReason ?? null,
      notes: row.notes ?? null,
      calibrationStatus: this.calibrationStatus(row.nextDueDate ?? null),
      createdAt: row.createdAt,
    };
  }

  /** Copy legacy quality_lab_instruments rows into qms_instruments once. */
  private migrateLegacyInstruments(): void {
    const exists = this.db.query<any>(
      `SELECT name FROM sqlite_master WHERE type='table' AND name='quality_lab_instruments'`)[0];
    if (!exists) return;
    const rows = this.db.query<any>(`SELECT * FROM quality_lab_instruments`);
    for (const r of rows) {
      const id = `qmi_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
      this.db.run(
        `INSERT OR IGNORE INTO qms_instruments
          (id, code, name, category, location, certificate_ref, last_calibration_date,
           next_due_date, notes, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE')`,
        [id, r.code, r.name, r.category || 'GENERAL', r.location, r.certificate_ref,
         r.last_calibration_date, r.next_due_date, r.notes]
      );
    }
  }

  public getInstruments(status?: InstrumentStatus): QmsInstrument[] {
    this.actor();
    this.migrateLegacyInstruments();
    const rows = this.db.query<any>(`
      SELECT * FROM qms_instruments
      ${status ? 'WHERE status = ?' : ''}
      ORDER BY name`, status ? [status] : []);
    return rows.map((r) => this.mapInstrument(r));
  }

  public addInstrument(input: {
    name: string; category?: string; location?: string; approvedBody?: string;
    certificateRef?: string; notes?: string;
  }): QmsInstrument {
    this.actor();
    if (!input.name?.trim()) throw new Error('اسم الجهاز مطلوب.');
    const id = `qmi_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    const code = `INS-${String(this.db.query<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM qms_instruments`)[0]?.cnt + 1).padStart(4, '0')}`;
    this.db.run(
      `INSERT INTO qms_instruments (id, code, name, category, location, approved_body, certificate_ref, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, code, input.name.trim(), input.category?.trim() || 'GENERAL',
       input.location?.trim() || null, input.approvedBody?.trim() || null,
       input.certificateRef?.trim() || null, input.notes?.trim() || null]
    );
    return this.getInstruments().find((i) => i.id === id)!;
  }

  public recordCalibration(id: string, input: {
    calibrationDate: string; nextDueDate?: string; certificateRef?: string;
    approvedBody?: string; results?: string; attachmentRef?: string; notes?: string;
  }): QmsInstrument {
    this.actor();
    if (!input.calibrationDate) throw new Error('تاريخ المعايرة مطلوب.');
    const existing = this.db.query<any>(`SELECT id, status FROM qms_instruments WHERE id = ?`, [id])[0];
    if (!existing) throw new Error('الجهاز غير موجود.');
    this.db.run(
      `UPDATE qms_instruments SET
         last_calibration_date = ?, next_due_date = ?,
         certificate_ref = COALESCE(?, certificate_ref),
         approved_body = COALESCE(?, approved_body),
         calibration_results = COALESCE(?, calibration_results),
         attachment_ref = COALESCE(?, attachment_ref),
         notes = COALESCE(?, notes),
         updated_at = datetime('now')
       WHERE id = ?`,
      [input.calibrationDate, input.nextDueDate || null, input.certificateRef?.trim() || null,
       input.approvedBody?.trim() || null, input.results?.trim() || null,
       input.attachmentRef?.trim() || null, input.notes?.trim() || null, id]
    );
    return this.getInstruments().find((i) => i.id === id)!;
  }

  public setInstrumentStatus(id: string, status: InstrumentStatus, blockReason?: string): void {
    this.actor();
    this.db.run(
      `UPDATE qms_instruments SET status = ?, block_reason = ?, updated_at = datetime('now') WHERE id = ?`,
      [status, status === 'BLOCKED' ? (blockReason?.trim() || 'محظور') : null, id]
    );
  }

  // ═══ Page 41 — Incoming Inspection ═════════════════════════════════════════

  public getIncomingQueue(): IncomingQueueItem[] {
    this.actor();
    const rows = this.db.query<any>(`
      SELECT g.id AS grnId, g.grn_number AS grnNumber, g.date,
             COALESCE(s.name, 'غير محدد') AS supplierName,
             po.order_number AS purchaseOrderNumber,
             w.name AS warehouseName, g.status,
             g.total_received_m2 AS totalReceived,
             (SELECT COUNT(*) FROM goods_receipt_note_items gi WHERE gi.grn_id = g.id) AS itemCount,
             i.id AS inspectionId, i.code AS inspectionCode,
             i.status AS inspectionStatus, i.decision
      FROM goods_receipt_notes g
      LEFT JOIN suppliers s ON s.id = g.supplier_id
      LEFT JOIN purchase_orders po ON po.id = g.purchase_order_id
      LEFT JOIN warehouses w ON w.id = g.warehouse_id
      LEFT JOIN qms_incoming_inspections i ON i.grn_id = g.id
        AND i.status != 'CANCELLED'
        AND i.id = (SELECT i2.id FROM qms_incoming_inspections i2
                    WHERE i2.grn_id = g.id AND i2.status != 'CANCELLED'
                    ORDER BY i2.created_at DESC LIMIT 1)
      ORDER BY g.created_at DESC LIMIT 200`);
    return rows.map((r) => ({
      grnId: r.grnId, grnNumber: r.grnNumber, date: String(r.date || '').slice(0, 10),
      supplierName: r.supplierName, purchaseOrderNumber: r.purchaseOrderNumber ?? null,
      warehouseName: r.warehouseName ?? null, status: r.status,
      totalReceived: this.num(r.totalReceived), itemCount: this.num(r.itemCount),
      inspectionId: r.inspectionId ?? null, inspectionCode: r.inspectionCode ?? null,
      inspectionStatus: r.inspectionStatus ?? null, decision: r.decision ?? null,
    }));
  }

  private mapIncoming(row: any, items: IncomingInspectionItem[]): IncomingInspection {
    return {
      id: row.id, code: row.code, grnId: row.grnId, grnNumber: row.grnNumber ?? '',
      supplierName: row.supplierName ?? 'غير محدد',
      purchaseOrderNumber: row.purchaseOrderNumber ?? null,
      status: row.status, decision: row.decision,
      sampleSpecs: row.sampleSpecs ?? null, results: row.results ?? null,
      certificateRef: row.certificateRef ?? null,
      conditionalExpiry: row.conditionalExpiry ?? null,
      conditionalApprovedBy: row.conditionalApprovedBy ?? null,
      resampleOf: row.resampleOf ?? null, notes: row.notes ?? null,
      items, createdAt: row.createdAt,
    };
  }

  private loadIncomingItems(inspectionIds: string[]): Map<string, IncomingInspectionItem[]> {
    const map = new Map<string, IncomingInspectionItem[]>();
    if (!inspectionIds.length) return map;
    const rows = this.db.query<any>(`
      SELECT * FROM qms_incoming_items
      WHERE inspection_id IN (${inspectionIds.map(() => '?').join(',')})
      ORDER BY created_at`, inspectionIds);
    for (const r of rows) {
      const list = map.get(r.inspectionId) || [];
      list.push({
        id: r.id, grnItemId: r.grnItemId ?? null, productId: r.productId ?? null,
        productName: r.productName, batchNumber: r.batchNumber ?? null,
        quantity: this.num(r.quantity), sampleSize: r.sampleSize ?? null,
        result: r.result, decision: r.decision, notes: r.notes ?? null,
      });
      map.set(r.inspectionId, list);
    }
    return map;
  }

  private incomingSelect() {
    return `
      SELECT i.*, g.grn_number AS grnNumber,
             COALESCE(s.name, 'غير محدد') AS supplierName,
             po.order_number AS purchaseOrderNumber
      FROM qms_incoming_inspections i
      JOIN goods_receipt_notes g ON g.id = i.grn_id
      LEFT JOIN suppliers s ON s.id = i.supplier_id
      LEFT JOIN purchase_orders po ON po.id = i.purchase_order_id`;
  }

  public getIncomingInspection(id: string): IncomingInspection | null {
    this.actor();
    const row = this.db.query<any>(`${this.incomingSelect()} WHERE i.id = ?`, [id])[0];
    if (!row) return null;
    const items = this.loadIncomingItems([id]);
    return this.mapIncoming(row, items.get(id) || []);
  }

  public getIncomingInspections(grnId?: string): IncomingInspection[] {
    this.actor();
    const rows = this.db.query<any>(
      `${this.incomingSelect()} ${grnId ? 'WHERE i.grn_id = ?' : ''} ORDER BY i.created_at DESC`,
      grnId ? [grnId] : []);
    const items = this.loadIncomingItems(rows.map((r) => r.id));
    return rows.map((r) => this.mapIncoming(r, items.get(r.id) || []));
  }

  /** Start an inspection for a GRN: copies its items into pending qms items. */
  public async startIncomingInspection(grnId: string): Promise<IncomingInspection> {
    this.actor();
    const grn = this.db.query<any>(`
      SELECT g.*, COALESCE(s.name,'') AS supplierName, po.order_number AS poNumber
      FROM goods_receipt_notes g
      LEFT JOIN suppliers s ON s.id = g.supplier_id
      LEFT JOIN purchase_orders po ON po.id = g.purchase_order_id
      WHERE g.id = ?`, [grnId])[0];
    if (!grn) throw new Error('إذن الاستلام غير موجود.');
    const open = this.db.query<any>(
      `SELECT id FROM qms_incoming_inspections WHERE grn_id = ? AND status = 'IN_PROGRESS'`, [grnId])[0];
    if (open) throw new Error('يوجد فحص وارد جارٍ لهذا الإذن بالفعل.');

    const id = `qii_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    const code = this.nextCode('IQC', 'qms_incoming_inspections');
    const items = this.db.query<any>(
      `SELECT * FROM goods_receipt_note_items WHERE grn_id = ?`, [grnId]);
    await this.db.executeDurableTransaction(async (db) => {
      db.run(
        `INSERT INTO qms_incoming_inspections
          (id, code, grn_id, purchase_order_id, supplier_id, warehouse_id, status, decision)
         VALUES (?, ?, ?, ?, ?, ?, 'IN_PROGRESS', 'PENDING')`,
        [id, code, grnId, grn.purchase_order_id ?? grn.purchaseOrderId ?? null,
         grn.supplier_id ?? grn.supplierId, grn.warehouse_id ?? grn.warehouseId]
      );
      for (const it of items) {
        db.run(
          `INSERT INTO qms_incoming_items
            (id, inspection_id, grn_item_id, product_id, product_name, batch_number, quantity)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [`qiii_${uuidv4().replace(/-/g, '').slice(0, 12)}`, id, it.id,
           it.product_id ?? it.productId, it.product_name ?? it.productName,
           it.batch_number ?? it.batchNumber, this.num(it.accepted_quantity_m2 ?? it.acceptedQuantityM2)]
        );
      }
      // Mark the receipt as under inspection.
      db.run(`UPDATE goods_receipt_notes SET status = 'PENDING_INSPECTION' WHERE id = ? AND status != 'REJECTED'`, [grnId]);
    });
    return this.getIncomingInspection(id)!;
  }

  public setIncomingItemResult(itemId: string, result: 'PASS' | 'FAIL', notes?: string): void {
    this.actor();
    const item = this.db.query<any>(`
      SELECT i.id, i.inspection_id AS inspId, i.decision
      FROM qms_incoming_items i
      JOIN qms_incoming_inspections insp ON insp.id = i.inspection_id
      WHERE i.id = ? AND insp.status = 'IN_PROGRESS'`, [itemId])[0];
    if (!item) throw new Error('بند الفحص غير موجود أو الفحص مغلق.');
    this.db.run(
      `UPDATE qms_incoming_items SET result = ?, notes = COALESCE(?, notes) WHERE id = ?`,
      [result, notes?.trim() || null, itemId]
    );
  }

  public setIncomingItemDecision(itemId: string, decision: 'ACCEPT' | 'CONDITIONAL' | 'REJECT'): void {
    this.actor();
    const item = this.db.query<any>(`
      SELECT i.id FROM qms_incoming_items i
      JOIN qms_incoming_inspections insp ON insp.id = i.inspection_id
      WHERE i.id = ? AND insp.status = 'IN_PROGRESS'`, [itemId])[0];
    if (!item) throw new Error('بند الفحص غير موجود أو الفحص مغلق.');
    this.db.run(`UPDATE qms_incoming_items SET decision = ? WHERE id = ?`, [decision, itemId]);
  }

  public updateIncomingMeta(id: string, input: {
    sampleSpecs?: string; results?: string; certificateRef?: string;
    conditionalExpiry?: string; conditionalApprovedBy?: string; notes?: string;
  }): void {
    this.actor();
    const insp = this.db.query<any>(
      `SELECT status FROM qms_incoming_inspections WHERE id = ?`, [id])[0];
    if (!insp) throw new Error('الفحص غير موجود.');
    if (insp.status !== 'IN_PROGRESS') throw new Error('الفحص مغلق بالفعل.');
    const sets: string[] = [];
    const params: any[] = [];
    const map: Record<string, string> = {
      sampleSpecs: 'sample_specs', results: 'results', certificateRef: 'certificate_ref',
      conditionalExpiry: 'conditional_expiry', conditionalApprovedBy: 'conditional_approved_by',
      notes: 'notes',
    };
    for (const [k, col] of Object.entries(map)) {
      const v = (input as any)[k];
      if (v === undefined) continue;
      sets.push(`${col} = ?`);
      params.push(typeof v === 'string' ? (v.trim() || null) : v);
    }
    if (sets.length) {
      sets.push(`updated_at = datetime('now')`);
      params.push(id);
      this.db.run(`UPDATE qms_incoming_inspections SET ${sets.join(', ')} WHERE id = ?`, params);
    }
  }

  /**
   * Complete an incoming inspection and push the verdict back to the GRN:
   * updates item verdicts, header status, removes rejected stock and opens
   * batch holds for rejected quantities.
   */
  public async completeIncomingInspection(id: string, decision: IncomingDecision, opts?: {
    certificateRef?: string; conditionalExpiry?: string; conditionalApprovedBy?: string;
    notes?: string; createNc?: boolean;
  }): Promise<IncomingInspection> {
    this.actor();
    const insp = this.getIncomingInspection(id);
    if (!insp) throw new Error('الفحص غير موجود.');
    if (insp.status !== 'IN_PROGRESS') throw new Error('الفحص مغلق بالفعل.');
    if (decision === 'PENDING') throw new Error('حدد قرار الفحص (قبول/قبول مشروط/رفض).');

    const pendingItems = insp.items.filter((i) => i.decision === 'PENDING');
    if (pendingItems.length > 0) {
      // Default undecided items follow the header decision.
      for (const it of pendingItems) {
        this.db.run(`UPDATE qms_incoming_items SET decision = ? WHERE id = ?`, [decision === 'PASS' ? 'ACCEPT' : decision === 'CONDITIONAL' ? 'CONDITIONAL' : 'REJECT', it.id]);
      }
      insp.items.forEach((i) => { if (i.decision === 'PENDING') i.decision = decision === 'PASS' ? 'ACCEPT' : decision === 'CONDITIONAL' ? 'CONDITIONAL' : 'REJECT'; });
    }

    const actor = this.actor();
    const now = new Date().toISOString();
    await this.db.executeDurableTransaction(async (db) => {
      db.run(
        `UPDATE qms_incoming_inspections SET status = 'COMPLETED', decision = ?,
           certificate_ref = COALESCE(?, certificate_ref),
           conditional_expiry = COALESCE(?, conditional_expiry),
           conditional_approved_by = COALESCE(?, conditional_approved_by),
           notes = COALESCE(?, notes), updated_at = datetime('now')
         WHERE id = ?`,
        [decision, opts?.certificateRef?.trim() || null, opts?.conditionalExpiry || null,
         opts?.conditionalApprovedBy?.trim() || null, opts?.notes?.trim() || null, id]
      );

      const grnItems = db.query<any>(
        `SELECT * FROM goods_receipt_note_items WHERE grn_id = ?`, [insp.grnId]);
      const grnItemById = new Map(grnItems.map((g) => [g.id, g]));

      let anyAccepted = false;
      let anyRejected = false;
      for (const qi of insp.items) {
        const grnItem = qi.grnItemId ? grnItemById.get(qi.grnItemId) : null;
        if (!grnItem) continue;
        const verdict = qi.decision === 'REJECT' ? 'REJECT' : 'PASS';
        db.run(
          `UPDATE goods_receipt_note_items SET quality_verdict = ?, inspection_notes = COALESCE(?, inspection_notes) WHERE id = ?`,
          [verdict, qi.notes || null, grnItem.id]
        );
        if (qi.decision === 'REJECT') {
          anyRejected = true;
          const acceptedQty = this.num(grnItem.accepted_quantity_m2 ?? grnItem.acceptedQuantityM2);
          const warehouseId = insp.grnId ? this.grnWarehouseId(db, insp.grnId) : null;
          const productId = grnItem.product_id ?? grnItem.productId;
          if (acceptedQty > 0 && warehouseId && productId) {
            // Pull the rejected quantity back out of sellable stock.
            db.run(
              `UPDATE warehouse_stock SET quantity_m2 = MAX(0, quantity_m2 - ?), last_updated = CURRENT_TIMESTAMP
               WHERE warehouse_id = ? AND product_id = ?`,
              [acceptedQty, warehouseId, productId]
            );
            const txId = `itx_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
            const unitCost = this.num(grnItem.unit_cost ?? grnItem.unitCost) / 100;
            db.run(
              `INSERT INTO inventory_transactions
                (id, transaction_number, type, product_id, warehouse_id, quantity_m2,
                 boxes_count, unit_cost, total_cost, reference_type, reference_id, notes, performed_by, created_at)
               VALUES (?, ?, 'ADJUSTMENT_SUB', ?, ?, ?, 0, ROUND(?*100), ROUND(?*100), 'QMS_REJECT', ?, ?, ?, ?)`,
              [txId, db.nextNumber('INV'), productId, warehouseId, -acceptedQty,
               unitCost, acceptedQty * unitCost, id,
               `رفض جودة وارد — ${insp.code} (${qi.productName})`, actor.id, now]
            );
            new BusinessRecordSyncService(db).capture(db, 'inventory_transaction', txId, 'CREATE');
            // Hold the batch so it cannot be issued to production/sales.
            const batchNumber = qi.batchNumber || grnItem.batch_number || grnItem.batchNumber;
            const batch = batchNumber
              ? db.query<any>(
                  `SELECT id FROM product_batches
                   WHERE batch_number = ? AND product_id = ?${warehouseId ? ' AND warehouse_id = ?' : ''}
                   ORDER BY created_at DESC LIMIT 1`,
                  warehouseId ? [batchNumber, productId, warehouseId] : [batchNumber, productId])[0]
              : null;
            db.run(
              `INSERT INTO qms_batch_holds (id, batch_id, product_id, warehouse_id, quantity, reason, status, created_by, created_at)
               VALUES (?, ?, ?, ?, ?, ?, 'HELD', ?, ?)`,
              [`qbh_${uuidv4().replace(/-/g, '').slice(0, 12)}`, batch?.id || null, productId,
               warehouseId, acceptedQty, `رفض فحص وارد ${insp.code}`, actor.id, now]
            );
            // Remove the rejected quantity from the batch's sellable remainder
            // too — the hold alone blocks sales, but reports and FIFO math read
            // quantity_remaining_m2 directly.
            if (batch?.id) {
              db.run(
                `UPDATE product_batches
                 SET quantity_remaining_m2 = MAX(0, quantity_remaining_m2 - ?)
                 WHERE id = ?`,
                [acceptedQty, batch.id]
              );
            }
          }
        } else {
          anyAccepted = true;
        }
      }

      const newStatus = anyRejected && !anyAccepted ? 'REJECTED' : anyRejected ? 'ACCEPTED_WITH_REMARKS' : 'ACCEPTED';
      db.run(`UPDATE goods_receipt_notes SET status = ? WHERE id = ?`, [newStatus, insp.grnId]);

      if (opts?.createNc) {
        const rejectedItems = insp.items.filter((i) => i.decision === 'REJECT');
        for (const qi of rejectedItems) {
          const ncId = `qnc_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
          const ncCode = `NC-${String(db.query<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM qms_nonconformances`)[0]?.cnt + 1).padStart(4, '0')}`;
          db.run(
            `INSERT INTO qms_nonconformances
              (id, code, product_id, item_name, batch_ref, detection_point, description,
               severity, affected_qty, status, source_type, source_id, created_by, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, 'INCOMING', ?, 'HIGH', ?, 'OPEN', 'INCOMING_INSPECTION', ?, ?, ?, ?)`,
            [ncId, ncCode, qi.productId, qi.productName, qi.batchNumber,
             `رفض بند ${qi.productName} في فحص الوارد ${insp.code}`,
             qi.quantity, id, actor.id, now, now]
          );
        }
      }
    });
    return this.getIncomingInspection(id)!;
  }

  private grnWarehouseId(db: DatabaseManager, grnId: string): string | null {
    const row = db.query<any>(`SELECT warehouse_id AS wid FROM goods_receipt_notes WHERE id = ?`, [grnId])[0];
    return row?.wid ?? null;
  }

  /** Start a resample round: clones items as PENDING under a new inspection. */
  public async resampleIncomingInspection(inspectionId: string): Promise<IncomingInspection> {
    this.actor();
    const insp = this.getIncomingInspection(inspectionId);
    if (!insp) throw new Error('الفحص غير موجود.');
    const grn = this.db.query<any>(
      `SELECT purchase_order_id AS po, supplier_id AS sup, warehouse_id AS wh FROM goods_receipt_notes WHERE id = ?`,
      [insp.grnId])[0];
    const newId = `qii_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    const code = this.nextCode('IQC', 'qms_incoming_inspections');
    await this.db.executeDurableTransaction(async (db) => {
      db.run(
        `INSERT INTO qms_incoming_inspections
          (id, code, grn_id, purchase_order_id, supplier_id, warehouse_id, status, decision, resample_of, notes)
         VALUES (?, ?, ?, ?, ?, ?, 'IN_PROGRESS', 'PENDING', ?, ?)`,
        [newId, code, insp.grnId, grn?.po ?? null, grn?.sup ?? null, grn?.wh ?? null,
         inspectionId, `إعادة أخذ عينة لـ ${insp.code}`]
      );
      for (const it of insp.items) {
        db.run(
          `INSERT INTO qms_incoming_items
            (id, inspection_id, grn_item_id, product_id, product_name, batch_number, quantity, sample_size)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [`qiii_${uuidv4().replace(/-/g, '').slice(0, 12)}`, newId, it.grnItemId, it.productId,
           it.productName, it.batchNumber, it.quantity, it.sampleSize]
        );
      }
    });
    return this.getIncomingInspection(newId)!;
  }

  // ═══ Readings (pages 42/43) ════════════════════════════════════════════════

  public addReading(input: {
    refType: 'MFG_CHECK' | 'INCOMING' | 'FINAL'; refId: string;
    characteristic: string; measuredValue?: number | null; unit?: string;
    pass?: boolean | null; instrumentId?: string | null; planCharacteristicId?: string | null;
    imageRef?: string; notes?: string;
  }): QmsReading {
    this.actor();
    if (!input.characteristic?.trim()) throw new Error('اسم الخاصية المقاسة مطلوب.');
    const id = `qrd_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    this.db.run(
      `INSERT INTO qms_readings
        (id, ref_type, ref_id, characteristic, measured_value, unit, pass,
         instrument_id, plan_characteristic_id, image_ref, notes, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, input.refType, input.refId, input.characteristic.trim(),
       input.measuredValue ?? null, input.unit?.trim() || null,
       input.pass === null || input.pass === undefined ? null : (input.pass ? 1 : 0),
       input.instrumentId || null, input.planCharacteristicId || null,
       input.imageRef?.trim() || null, input.notes?.trim() || null,
       this.actor().id, new Date().toISOString()]
    );
    return this.getReadings(input.refType, input.refId).find((r) => r.id === id)!;
  }

  public getReadings(refType: 'MFG_CHECK' | 'INCOMING' | 'FINAL', refId: string): QmsReading[] {
    this.actor();
    const rows = this.db.query<any>(`
      SELECT r.*, i.code AS instrumentCode
      FROM qms_readings r LEFT JOIN qms_instruments i ON i.id = r.instrument_id
      WHERE r.ref_type = ? AND r.ref_id = ? ORDER BY r.created_at`, [refType, refId]);
    return rows.map((r) => ({
      id: r.id, refType: r.refType, refId: r.refId, characteristic: r.characteristic,
      measuredValue: r.measuredValue ?? null, unit: r.unit ?? null,
      pass: r.pass === null || r.pass === undefined ? null : this.num(r.pass) === 1,
      instrumentId: r.instrumentId ?? null, instrumentCode: r.instrumentCode ?? null,
      imageRef: r.imageRef ?? null, notes: r.notes ?? null, createdAt: r.createdAt,
    }));
  }

  /** Read-only: measured values of one plan characteristic (by id, or legacy rows matched by name), oldest first. */
  public getCharacteristicReadings(planCharacteristicId: string, from?: string, to?: string): Array<{ id: string; value: number; createdAt: string; refType: string; refId: string }> {
    this.actor();
    const ch = this.db.query<any>(`SELECT name FROM qms_plan_characteristics WHERE id = ?`, [planCharacteristicId])[0];
    if (!ch) return [];
    const params: any[] = [planCharacteristicId, ch.name];
    let where = `r.measured_value IS NOT NULL AND (r.plan_characteristic_id = ? OR (r.plan_characteristic_id IS NULL AND r.characteristic = ?))`;
    if (from) { where += ` AND r.created_at >= ?`; params.push(from); }
    if (to) { where += ` AND r.created_at <= ?`; params.push(to.length <= 10 ? `${to}T23:59:59.999Z` : to); }
    const rows = this.db.query<any>(
      `SELECT r.id, r.measured_value, r.created_at, r.ref_type, r.ref_id FROM qms_readings r WHERE ${where} ORDER BY r.created_at, r.id`, params);
    return rows.map((r) => ({ id: r.id, value: Number(r.measuredValue), createdAt: r.createdAt, refType: r.refType, refId: r.refId }));
  }

  // ═══ Page 43 — Final inspection helpers ════════════════════════════════════

  public getFinalQueue(): { holds: any[]; pendingChecks: any[] } {
    this.actor();
    // QC-held production awaiting final disposition + pending FINAL checks.
    const holds = this.db.query<any>(`
      SELECT h.id AS holdId, h.production_order_id AS orderId, o.order_number AS orderNumber,
             p.name AS productName, h.quantity_m2 AS quantity, h.created_at AS heldAt,
             h.product_batch_id AS batchId
      FROM production_qc_holds h
      JOIN production_orders o ON o.id = h.production_order_id
      JOIN products p ON p.id = h.product_id
      WHERE h.status = 'HELD' ORDER BY h.created_at DESC`);
    const pendingChecks = this.db.query<any>(`
      SELECT q.id, q.production_order_id AS orderId, o.order_number AS orderNumber,
             p.name AS productName, q.quantity_inspected AS inspected,
             q.quantity_accepted AS accepted, q.quantity_rejected AS rejected,
             q.created_at AS createdAt
      FROM manufacturing_quality_checks q
      JOIN production_orders o ON o.id = q.production_order_id
      JOIN products p ON p.id = o.product_id
      WHERE q.inspection_type = 'FINAL' AND q.result = 'PENDING'
      ORDER BY q.created_at DESC`);
    return { holds, pendingChecks };
  }

  /** quality_certificates is created lazily by QualityHubService — mirror it here. */
  private ensureCertificatesTable(): void {
    this.db.run(`
      CREATE TABLE IF NOT EXISTS quality_certificates (
        id TEXT PRIMARY KEY,
        cert_number TEXT NOT NULL UNIQUE,
        product_name TEXT NOT NULL,
        batch_ref TEXT,
        inspection_id TEXT,
        parameters TEXT NOT NULL DEFAULT '[]',
        result TEXT NOT NULL DEFAULT 'PASS',
        issued_date TEXT NOT NULL,
        valid_until TEXT,
        notes TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      )
    `);
  }

  /** Issue a certificate of analysis into quality_certificates (COA-XXXX). */
  public issueCertificate(input: {
    productName: string; batchRef?: string; inspectionId?: string;
    parameters?: Array<{ name: string; method?: string; spec?: string; result?: string; unit?: string }>;
    result?: 'PASS' | 'FAIL' | 'CONDITIONAL'; validUntil?: string; notes?: string;
  }): any {
    this.actor();
    this.ensureCertificatesTable();
    if (!input.productName?.trim()) throw new Error('اسم المنتج مطلوب.');
    const countRow = this.db.query<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM quality_certificates`)[0];
    const certNumber = `COA-${String((countRow?.cnt ?? 0) + 1).padStart(4, '0')}`;
    const id = `qco_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    const issuedDate = new Date().toISOString().slice(0, 10);
    this.db.run(
      `INSERT INTO quality_certificates
        (id, cert_number, product_name, batch_ref, inspection_id, parameters, result, issued_date, valid_until, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, certNumber, input.productName.trim(), input.batchRef?.trim() || null,
       input.inspectionId || null, JSON.stringify(input.parameters || []),
       input.result || 'PASS', issuedDate, input.validUntil || null, input.notes?.trim() || null]
    );
    return this.db.query<any>(`SELECT * FROM quality_certificates WHERE id = ?`, [id])[0];
  }

  public getCertificates(): any[] {
    this.actor();
    this.ensureCertificatesTable();
    const rows = this.db.query<any>(`
      SELECT id, cert_number AS certNumber, product_name AS productName,
             COALESCE(batch_ref,'') AS batchRef, inspection_id AS inspectionId,
             parameters, result, issued_date AS issuedDate, valid_until AS validUntil,
             notes, created_at AS createdAt
      FROM quality_certificates ORDER BY created_at DESC`);
    return rows.map((r) => ({ ...r, parameters: this.parseJson(r.parameters) }));
  }

  private parseJson(raw: string | null): any[] {
    try { const p = JSON.parse(raw || '[]'); return Array.isArray(p) ? p : []; } catch { return []; }
  }

  /** Hold finished quantity: writes a qms_batch_hold (and QC hold if batch known). */
  public holdQuantity(input: {
    productId: string; batchId?: string; batchNumber?: string; warehouseId?: string;
    quantity: number; reason: string; ncId?: string;
  }): BatchHold {
    this.actor();
    if (!input.reason?.trim()) throw new Error('سبب الحجز مطلوب.');
    const id = `qbh_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    this.db.run(
      `INSERT INTO qms_batch_holds (id, batch_id, product_id, warehouse_id, quantity, reason, nc_id, status, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'HELD', ?, ?)`,
      [id, input.batchId || null, input.productId, input.warehouseId || null,
       this.num(input.quantity), input.reason.trim(), input.ncId || null,
       this.actor().id, new Date().toISOString()]
    );
    new SodEngine().recordDuty('QUALITY_HOLD', id, 'PLACE_HOLD', this.actor());
    return this.getHolds().find((h) => h.id === id)!;
  }

  /** Releasing a hold tied to a HIGH/CRITICAL non-conformance needs someone other than who placed it (when the SoD rule is on). */
  public resolveHold(holdId: string, status: 'RELEASED' | 'SCRAPPED' | 'RECALLED', options: { sodOverrideReason?: string } = {}): void {
    const actor = this.actor();
    if (!['RELEASED', 'SCRAPPED', 'RECALLED'].includes(status)) throw new Error('حالة غير صالحة.');
    if (status === 'RELEASED') {
      const hold = this.db.query<any>(
        `SELECT h.created_by AS createdBy, n.severity AS severity FROM qms_batch_holds h LEFT JOIN qms_nonconformances n ON n.id = h.nc_id WHERE h.id = ?`, [holdId])[0];
      if (hold) {
        new SodEngine().evaluate({
          recordType: 'QUALITY_HOLD', recordId: holdId, duty: 'RELEASE_HOLD', actor,
          magnitude: hold.severity ? (SEVERITY_RANK[String(hold.severity)] ?? 2) : 2,
          priors: [{ duty: 'PLACE_HOLD', userId: hold.createdBy }], overrideReason: options.sodOverrideReason,
        });
      }
    }
    this.db.run(
      `UPDATE qms_batch_holds SET status = ?, resolved_at = ? WHERE id = ? AND status = 'HELD'`,
      [status, new Date().toISOString(), holdId]
    );
  }

  public getHolds(status?: HoldStatus): BatchHold[] {
    this.actor();
    const rows = this.db.query<any>(`
      SELECT h.*, pb.batch_number AS batchNumber, p.name AS productName
      FROM qms_batch_holds h
      LEFT JOIN product_batches pb ON pb.id = h.batch_id
      LEFT JOIN products p ON p.id = h.product_id
      ${status ? 'WHERE h.status = ?' : ''}
      ORDER BY h.created_at DESC`, status ? [status] : []);
    return rows.map((r) => ({
      id: r.id, batchId: r.batchId ?? null, batchNumber: r.batchNumber ?? null,
      productId: r.productId ?? null, productName: r.productName ?? null,
      warehouseId: r.warehouseId ?? null, quantity: this.num(r.quantity),
      reason: r.reason, ncId: r.ncId ?? null, status: r.status,
      createdAt: r.createdAt, resolvedAt: r.resolvedAt ?? null,
    }));
  }

  // ═══ Page 44 — Nonconformances ═════════════════════════════════════════════

  private mapNc(row: any): Nonconformance {
    return {
      id: row.id, code: row.code,
      productId: row.productId ?? null, productName: row.productName ?? null,
      itemName: row.itemName, productionOrderId: row.productionOrderId ?? null,
      orderNumber: row.orderNumber ?? null, batchRef: row.batchRef ?? null,
      detectionPoint: row.detectionPoint, description: row.description,
      severity: row.severity, affectedQty: this.num(row.affectedQty),
      ownerId: row.ownerId ?? null, ownerName: row.ownerName ?? null,
      decision: row.decision ?? null, status: row.status,
      sourceType: row.sourceType ?? null, sourceId: row.sourceId ?? null,
      createdAt: row.createdAt, closedAt: row.closedAt ?? null,
    };
  }

  private ncSelect() {
    return `
      SELECT n.*, p.name AS productName, o.order_number AS orderNumber
      FROM qms_nonconformances n
      LEFT JOIN products p ON p.id = n.product_id
      LEFT JOIN production_orders o ON o.id = n.production_order_id`;
  }

  public getNonconformances(status?: NcStatus): Nonconformance[] {
    this.actor();
    const rows = this.db.query<any>(
      `${this.ncSelect()} ${status ? 'WHERE n.status = ?' : ''} ORDER BY n.created_at DESC`,
      status ? [status] : []);
    return rows.map((r) => this.mapNc(r));
  }

  public openNonconformance(input: {
    productId?: string; itemName: string; productionOrderId?: string; batchRef?: string;
    detectionPoint?: string; description: string; severity?: NcSeverity;
    affectedQty?: number; ownerName?: string; sourceType?: string; sourceId?: string;
  }): Nonconformance {
    this.actor();
    if (!input.itemName?.trim()) throw new Error('اسم الصنف مطلوب.');
    if (!input.description?.trim()) throw new Error('وصف المشكلة مطلوب.');
    const id = `qnc_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    const code = `NC-${String(this.db.query<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM qms_nonconformances`)[0]?.cnt + 1).padStart(4, '0')}`;
    const actor = this.actor();
    this.db.run(
      `INSERT INTO qms_nonconformances
        (id, code, product_id, item_name, production_order_id, batch_ref, detection_point,
         description, severity, affected_qty, owner_name, status, source_type, source_id,
         created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'OPEN', ?, ?, ?, ?, ?)`,
      [id, code, input.productId || null, input.itemName.trim(), input.productionOrderId || null,
       input.batchRef?.trim() || null, input.detectionPoint || 'IN_PROCESS',
       input.description.trim(), input.severity || 'MEDIUM', this.num(input.affectedQty),
       input.ownerName?.trim() || null, input.sourceType || null, input.sourceId || null,
       actor.id, new Date().toISOString(), new Date().toISOString()]
    );
    return this.getNonconformances().find((n) => n.id === id)!;
  }

  public updateNc(id: string, input: {
    status?: NcStatus; ownerName?: string; decision?: string; severity?: NcSeverity;
    affectedQty?: number; description?: string;
  }): Nonconformance {
    this.actor();
    const nc = this.db.query<any>(`SELECT id, status FROM qms_nonconformances WHERE id = ?`, [id])[0];
    if (!nc) throw new Error('حالة عدم المطابقة غير موجودة.');
    const sets: string[] = [];
    const params: any[] = [];
    if (input.status) {
      if (!['OPEN', 'CONTAINED', 'UNDER_REVIEW', 'CLOSED'].includes(input.status)) throw new Error('حالة غير صالحة.');
      sets.push('status = ?');
      params.push(input.status);
      if (input.status === 'CLOSED') { sets.push('closed_at = ?'); params.push(new Date().toISOString()); }
    }
    if (input.ownerName !== undefined) { sets.push('owner_name = ?'); params.push(input.ownerName?.trim() || null); }
    if (input.decision !== undefined) { sets.push('decision = ?'); params.push(input.decision?.trim() || null); }
    if (input.severity) { sets.push('severity = ?'); params.push(input.severity); }
    if (input.affectedQty !== undefined) { sets.push('affected_qty = ?'); params.push(this.num(input.affectedQty)); }
    if (input.description !== undefined) { sets.push('description = ?'); params.push(input.description.trim()); }
    if (sets.length) {
      sets.push(`updated_at = datetime('now')`);
      params.push(id);
      this.db.run(`UPDATE qms_nonconformances SET ${sets.join(', ')} WHERE id = ?`, params);
    }
    return this.getNonconformances().find((n) => n.id === id)!;
  }

  /** Open an NC directly from a failed manufacturing quality check. */
  public openNcFromCheck(checkId: string, severity: NcSeverity = 'MEDIUM'): Nonconformance | null {
    this.actor();
    const check = this.db.query<any>(`
      SELECT q.*, o.order_number AS orderNumber, p.name AS productName, p.id AS productId
      FROM manufacturing_quality_checks q
      JOIN production_orders o ON o.id = q.production_order_id
      JOIN products p ON p.id = o.product_id
      WHERE q.id = ?`, [checkId])[0];
    if (!check) return null;
    return this.openNonconformance({
      productId: check.productId, itemName: check.productName,
      productionOrderId: check.productionOrderId, batchRef: check.orderNumber,
      detectionPoint: check.inspectionType === 'INCOMING' ? 'INCOMING' : check.inspectionType === 'FINAL' ? 'FINAL' : 'IN_PROCESS',
      description: `فحص جودة ${check.result === 'FAIL' ? 'راسب' : check.result} — ${check.notes || 'بدون ملاحظات'}`,
      severity, affectedQty: this.num(check.quantityRejected) || this.num(check.quantityInspected),
      sourceType: 'MFG_CHECK', sourceId: checkId,
    });
  }

  // ═══ Page 45 — CAPA ════════════════════════════════════════════════════════

  private mapCapa(row: any, tasks: CapaTask[]): Capa {
    return {
      id: row.id, code: row.code, ncId: row.ncId ?? null, ncCode: row.ncCode ?? null,
      problem: row.problem, rootCause: row.rootCause ?? null,
      correctiveAction: row.correctiveAction ?? null,
      preventiveAction: row.preventiveAction ?? null,
      ownerId: row.ownerId ?? null, ownerName: row.ownerName ?? null,
      dueDate: row.dueDate ?? null, evidence: row.evidence ?? null,
      effectiveness: row.effectiveness ?? null,
      effectivenessResult: row.effectivenessResult ?? null,
      status: row.status, tasks,
      createdAt: row.createdAt, closedAt: row.closedAt ?? null,
    };
  }

  private loadCapaTasks(capaIds: string[]): Map<string, CapaTask[]> {
    const map = new Map<string, CapaTask[]>();
    if (!capaIds.length) return map;
    const rows = this.db.query<any>(
      `SELECT * FROM qms_capa_tasks WHERE capa_id IN (${capaIds.map(() => '?').join(',')}) ORDER BY created_at`,
      capaIds);
    for (const r of rows) {
      const list = map.get(r.capaId) || [];
      list.push({
        id: r.id, capaId: r.capaId, title: r.title, assignee: r.assignee ?? null,
        dueDate: r.dueDate ?? null, done: this.num(r.done) === 1, doneAt: r.doneAt ?? null,
      });
      map.set(r.capaId, list);
    }
    return map;
  }

  private capaSelect() {
    return `
      SELECT c.*, n.code AS ncCode
      FROM qms_capas c LEFT JOIN qms_nonconformances n ON n.id = c.nc_id`;
  }

  public getCapas(status?: CapaStatus): Capa[] {
    this.actor();
    const rows = this.db.query<any>(
      `${this.capaSelect()} ${status ? 'WHERE c.status = ?' : ''} ORDER BY c.created_at DESC`,
      status ? [status] : []);
    const tasks = this.loadCapaTasks(rows.map((r) => r.id));
    return rows.map((r) => this.mapCapa(r, tasks.get(r.id) || []));
  }

  public getCapa(id: string): Capa | null {
    this.actor();
    const row = this.db.query<any>(`${this.capaSelect()} WHERE c.id = ?`, [id])[0];
    if (!row) return null;
    const tasks = this.loadCapaTasks([id]);
    return this.mapCapa(row, tasks.get(id) || []);
  }

  public createCapa(input: {
    ncId?: string; problem: string; rootCause?: string; correctiveAction?: string;
    preventiveAction?: string; ownerName?: string; dueDate?: string;
  }): Capa {
    this.actor();
    if (!input.problem?.trim()) throw new Error('وصف المشكلة مطلوب.');
    const id = `qcp_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    const code = `CAPA-${String(this.db.query<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM qms_capas`)[0]?.cnt + 1).padStart(4, '0')}`;
    const actor = this.actor();
    this.db.run(
      `INSERT INTO qms_capas
        (id, code, nc_id, problem, root_cause, corrective_action, preventive_action,
         owner_name, due_date, status, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'OPEN', ?, ?, ?)`,
      [id, code, input.ncId || null, input.problem.trim(), input.rootCause?.trim() || null,
       input.correctiveAction?.trim() || null, input.preventiveAction?.trim() || null,
       input.ownerName?.trim() || null, input.dueDate || null,
       actor.id, new Date().toISOString(), new Date().toISOString()]
    );
    return this.getCapa(id)!;
  }

  public updateCapa(id: string, input: Partial<{
    problem: string; rootCause: string; correctiveAction: string; preventiveAction: string;
    ownerName: string; dueDate: string; evidence: string; effectiveness: string;
    effectivenessResult: string; status: CapaStatus;
  }>): Capa {
    this.actor();
    const capa = this.db.query<any>(`SELECT id FROM qms_capas WHERE id = ?`, [id])[0];
    if (!capa) throw new Error('CAPA غير موجودة.');
    const sets: string[] = [];
    const params: any[] = [];
    const map: Record<string, string> = {
      problem: 'problem', rootCause: 'root_cause', correctiveAction: 'corrective_action',
      preventiveAction: 'preventive_action', ownerName: 'owner_name', dueDate: 'due_date',
      evidence: 'evidence', effectiveness: 'effectiveness',
      effectivenessResult: 'effectiveness_result',
    };
    for (const [k, col] of Object.entries(map)) {
      const v = (input as any)[k];
      if (v === undefined) continue;
      sets.push(`${col} = ?`);
      params.push(typeof v === 'string' ? (v.trim() || null) : v);
    }
    if (input.status) {
      if (!['OPEN', 'IN_PROGRESS', 'VERIFYING', 'CLOSED', 'CANCELLED'].includes(input.status)) throw new Error('حالة غير صالحة.');
      sets.push('status = ?');
      params.push(input.status);
      if (input.status === 'CLOSED') { sets.push('closed_at = ?'); params.push(new Date().toISOString()); }
    }
    if (sets.length) {
      sets.push(`updated_at = datetime('now')`);
      params.push(id);
      this.db.run(`UPDATE qms_capas SET ${sets.join(', ')} WHERE id = ?`, params);
    }
    return this.getCapa(id)!;
  }

  public addCapaTask(capaId: string, title: string, assignee?: string, dueDate?: string): CapaTask {
    this.actor();
    if (!title?.trim()) throw new Error('عنوان المهمة مطلوب.');
    const capa = this.db.query<any>(`SELECT id FROM qms_capas WHERE id = ?`, [capaId])[0];
    if (!capa) throw new Error('CAPA غير موجودة.');
    const id = `qct_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    this.db.run(
      `INSERT INTO qms_capa_tasks (id, capa_id, title, assignee, due_date) VALUES (?, ?, ?, ?, ?)`,
      [id, capaId, title.trim(), assignee?.trim() || null, dueDate || null]
    );
    return this.getCapa(capaId)!.tasks.find((t) => t.id === id)!;
  }

  public toggleCapaTask(taskId: string): void {
    this.actor();
    this.db.run(
      `UPDATE qms_capa_tasks SET done = 1 - done, done_at = CASE WHEN done = 0 THEN ? ELSE NULL END WHERE id = ?`,
      [new Date().toISOString(), taskId]
    );
  }

  public removeCapaTask(taskId: string): void {
    this.actor();
    this.db.run(`DELETE FROM qms_capa_tasks WHERE id = ?`, [taskId]);
  }

  // ═══ Page 47 — Traceability ════════════════════════════════════════════════

  /**
   * Full-chain trace: raw material lots → production order → machines/operators
   * → quality checks → finished batch → stock → sales → customer.
   * Search keys: batch number, production order number, sales invoice number,
   * GRN number, or supplier lot reference.
   */
  public trace(query: string): TraceResult {
    this.actor();
    const q = (query || '').trim();
    const result: TraceResult = {
      query: q, queryType: 'BATCH', found: false,
      batches: [], productionOrders: [], operations: [], qualityChecks: [],
      materialLots: [], sales: [], holds: [],
    };
    if (!q) return result;

    // Resolve the finished-goods batches involved.
    let batchIds: string[] = [];
    const byBatch = this.db.query<any>(
      `SELECT * FROM product_batches WHERE batch_number = ? OR id = ?`, [q, q]);
    if (byBatch.length) {
      result.queryType = 'BATCH';
      batchIds = byBatch.map((b) => b.id);
    } else {
      // Production order number → its produced batches.
      const order = this.db.query<any>(
        `SELECT id, order_number FROM production_orders WHERE order_number = ? OR id = ?`, [q, q])[0];
      if (order) {
        result.queryType = 'ORDER';
        result.matchedOrderId = order.id;
        const b = this.db.query<any>(
          `SELECT id FROM product_batches WHERE notes LIKE ? OR batch_number LIKE ?`,
          [`%${order.order_number}%`, `%${order.order_number}%`]);
        batchIds = b.map((x) => x.id);
        result.productionOrders = [order];
      } else {
        // Sales invoice → batch allocations.
        const alloc = this.db.query<any>(
          `SELECT DISTINCT a.batch_id AS batchId FROM sales_invoice_batch_allocations a
           JOIN sales_invoice_items si ON si.id = a.invoice_item_id
           JOIN sales_invoices inv ON inv.id = si.invoice_id
           WHERE inv.invoice_number = ? OR inv.id = ?`, [q, q]);
        if (alloc.length) {
          result.queryType = 'INVOICE';
          batchIds = alloc.map((a) => a.batchId);
        } else {
          // GRN number → material lots consumed from it.
          const grn = this.db.query<any>(
            `SELECT id FROM goods_receipt_notes WHERE grn_number = ? OR id = ?`, [q, q])[0];
          if (grn) {
            result.queryType = 'GRN';
            result.matchedGrnId = grn.id;
            const lots = this.db.query<any>(
              `SELECT DISTINCT produced_batch_id AS batchId FROM material_issue_lots
               WHERE goods_receipt_id = ? AND produced_batch_id IS NOT NULL`, [grn.id]);
            batchIds = lots.map((l) => l.batchId);
          }
        }
      }
    }

    if (!batchIds.length && result.productionOrders.length === 0) {
      // Fallback: search material lots directly by supplier lot / GRN.
      const lots = this.db.query<any>(
        `SELECT * FROM material_issue_lots WHERE goods_receipt_id = ? OR purchase_id = ? OR supplier_id = ?`,
        [q, q, q]);
      if (lots.length) {
        result.queryType = 'SUPPLIER_LOT';
        result.materialLots = lots;
        batchIds = [...new Set(lots.map((l) => l.produced_batch_id ?? l.producedBatchId).filter(Boolean))];
      }
    }

    if (batchIds.length) {
      result.found = true;
      const ph = batchIds.map(() => '?').join(',');
      result.batches = this.db.query<any>(
        `SELECT pb.*, p.name AS productName, p.sku, w.name AS warehouseName
         FROM product_batches pb
         JOIN products p ON p.id = pb.product_id
         LEFT JOIN warehouses w ON w.id = pb.warehouse_id
         WHERE pb.id IN (${ph})`, batchIds);

      // Material genealogy: which component lots produced these batches.
      result.materialLots = this.db.query<any>(
        `SELECT mil.*, cp.name AS componentName, s.name AS supplierName,
                grn.grn_number AS grnNumber, po.order_number AS poNumber
         FROM material_issue_lots mil
         LEFT JOIN products cp ON cp.id = mil.component_product_id
         LEFT JOIN suppliers s ON s.id = mil.supplier_id
         LEFT JOIN goods_receipt_notes grn ON grn.id = mil.goods_receipt_id
         LEFT JOIN purchase_orders po ON po.id = mil.purchase_id
         WHERE mil.produced_batch_id IN (${ph})
         ORDER BY mil.created_at`, batchIds);

      const knownOrderIds = result.productionOrders.map((o) => o.id);
      const orderIds = [...new Set([...knownOrderIds, ...result.materialLots.map((l) => l.production_order_id ?? l.productionOrderId).filter(Boolean)])];
      if (orderIds.length) {
        const oph = orderIds.map(() => '?').join(',');
        const fetchedOrders = this.db.query<any>(
          `SELECT o.*, p.name AS productName FROM production_orders o
           JOIN products p ON p.id = o.product_id WHERE o.id IN (${oph})`, orderIds);
        const byId = new Map(fetchedOrders.map((o) => [o.id, o]));
        result.productionOrders = orderIds.map((id) => byId.get(id)).filter(Boolean);
        result.operations = this.db.query<any>(
          `SELECT op.*, wc.name AS workCenterName, wc.code AS workCenterCode,
                  u.full_name AS operatorName
           FROM production_order_operations op
           LEFT JOIN work_centers wc ON wc.id = op.work_center_id
           LEFT JOIN users u ON u.id = op.operator_id
           WHERE op.order_id IN (${oph}) ORDER BY op.sequence`, orderIds);
        result.qualityChecks = this.db.query<any>(
          `SELECT q.*, op.operation_name AS operationName
           FROM manufacturing_quality_checks q
           LEFT JOIN production_order_operations op ON op.id = q.operation_id
           WHERE q.production_order_id IN (${oph}) ORDER BY q.created_at`, orderIds);
      }

      // Downstream: sales allocations for these batches.
      result.sales = this.db.query<any>(
        `SELECT a.id AS allocationId, a.quantity_m2 AS quantity, a.returned_m2 AS returned,
                si.id AS itemId, inv.invoice_number AS invoiceNumber, inv.date AS invoiceDate,
                c.name AS customerName, br.name AS branchName
         FROM sales_invoice_batch_allocations a
         JOIN sales_invoice_items si ON si.id = a.invoice_item_id
         JOIN sales_invoices inv ON inv.id = si.invoice_id
         LEFT JOIN customers c ON c.id = inv.customer_id
         LEFT JOIN branches br ON br.id = inv.branch_id
         WHERE a.batch_id IN (${ph}) ORDER BY inv.date DESC`, batchIds);

      result.holds = this.getHolds().filter((h) => h.batchId && batchIds.includes(h.batchId));
    } else if (result.productionOrders.length) {
      result.found = true;
      const ids = result.productionOrders.map((o) => o.id);
      const ph = ids.map(() => '?').join(',');
      result.operations = this.db.query<any>(
        `SELECT op.*, wc.name AS workCenterName, u.full_name AS operatorName
         FROM production_order_operations op
         LEFT JOIN work_centers wc ON wc.id = op.work_center_id
         LEFT JOIN users u ON u.id = op.operator_id
         WHERE op.order_id IN (${ph}) ORDER BY op.sequence`, ids);
      result.qualityChecks = this.db.query<any>(
        `SELECT q.* FROM manufacturing_quality_checks q WHERE q.production_order_id IN (${ph}) ORDER BY q.created_at`, ids);
      const lots = this.db.query<any>(
        `SELECT mil.*, cp.name AS componentName, s.name AS supplierName, grn.grn_number AS grnNumber
         FROM material_issue_lots mil
         LEFT JOIN products cp ON cp.id = mil.component_product_id
         LEFT JOIN suppliers s ON s.id = mil.supplier_id
         LEFT JOIN goods_receipt_notes grn ON grn.id = mil.goods_receipt_id
         WHERE mil.production_order_id IN (${ph})`, ids);
      result.materialLots = lots;
      batchIds = [...new Set(lots.map((l) => l.produced_batch_id ?? l.producedBatchId).filter(Boolean))];
      if (batchIds.length) {
        const bph = batchIds.map(() => '?').join(',');
        result.batches = this.db.query<any>(
          `SELECT pb.*, p.name AS productName FROM product_batches pb JOIN products p ON p.id = pb.product_id WHERE pb.id IN (${bph})`, batchIds);
        result.sales = this.db.query<any>(
          `SELECT a.quantity_m2 AS quantity, inv.invoice_number AS invoiceNumber, c.name AS customerName
           FROM sales_invoice_batch_allocations a
           JOIN sales_invoice_items si ON si.id = a.invoice_item_id
           JOIN sales_invoices inv ON inv.id = si.invoice_id
           LEFT JOIN customers c ON c.id = inv.customer_id
           WHERE a.batch_id IN (${bph})`, batchIds);
      }
    }
    result.matchedBatchIds = batchIds;
    result.found = result.found || result.batches.length > 0 || result.productionOrders.length > 0 || result.materialLots.length > 0;
    return result;
  }

  /** Recall: hold every batch affected by a scope (order / product / GRN). */
  public startRecall(input: { scope: 'ORDER' | 'PRODUCT' | 'GRN'; refId: string; reason: string }): { holds: BatchHold[]; affectedBatches: number } {
    this.actor();
    if (!input.reason?.trim()) throw new Error('سبب السحب مطلوب.');
    let batchIds: string[] = [];
    if (input.scope === 'ORDER') {
      const lots = this.db.query<any>(
        `SELECT DISTINCT produced_batch_id AS b FROM material_issue_lots WHERE production_order_id = ? AND produced_batch_id IS NOT NULL`,
        [input.refId]);
      batchIds = lots.map((l) => l.b);
    } else if (input.scope === 'GRN') {
      const lots = this.db.query<any>(
        `SELECT DISTINCT produced_batch_id AS b FROM material_issue_lots WHERE goods_receipt_id = ? AND produced_batch_id IS NOT NULL`,
        [input.refId]);
      batchIds = lots.map((l) => l.b);
    } else {
      // PRODUCT scope accepts a product id, an order id, or a batch id.
      const rows = this.db.query<any>(
        `SELECT pb.id FROM product_batches pb
         LEFT JOIN production_orders o ON o.product_id = pb.product_id
         WHERE pb.product_id = ? OR o.id = ? OR pb.id = ?`,
        [input.refId, input.refId, input.refId]);
      batchIds = rows.map((r) => r.id);
    }
    const holds: BatchHold[] = [];
    const actor = this.actor();
    const now = new Date().toISOString();
    for (const batchId of batchIds) {
      const batch = this.db.query<any>(
        `SELECT pb.id, pb.product_id AS productId, pb.warehouse_id AS warehouseId, pb.quantity_m2 AS qty
         FROM product_batches pb WHERE pb.id = ?`, [batchId])[0];
      if (!batch) continue;
      const id = `qbh_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
      this.db.run(
        `INSERT INTO qms_batch_holds (id, batch_id, product_id, warehouse_id, quantity, reason, status, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'HELD', ?, ?)`,
        [id, batch.id, batch.productId, batch.warehouseId, this.num(batch.qty),
         `سحب منتج: ${input.reason.trim()}`, actor.id, now]
      );
      holds.push(this.getHolds().find((h) => h.id === id)!);
    }
    return { holds, affectedBatches: batchIds.length };
  }
}
