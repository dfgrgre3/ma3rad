import { v4 as uuidv4 } from 'uuid';
import { localDateString } from '../../../../utils/shared/date';
import { postLedgerEntry } from '../../../../database/repositories/ledger';
import { InventoryLocationStockService } from '../../inventory/InventoryLocationStockService';
import { InventoryCostingService } from '../../inventory/InventoryCostingService';
import { BusinessRecordSyncService } from '../../../../sync/BusinessRecordSyncService';
import type { ManufacturingContext } from './context';
import type { ProductionOrdersModule } from './productionOrders';
import { MANUFACTURING_ACTION_PERMISSIONS as MFG_PERM, MANUFACTURING_SOD as MFG_SOD } from './manufacturingPermissions';
import type {
  CalibrationRecord,
  Capa,
  CapaStatus,
  ControlPlan,
  CostOfPoorQuality,
  CreateCapaDTO,
  CreateNcrDTO,
  CreateQualityCheckDTO,
  Ncr,
  NcrStatus,
  QualityCertificate,
  QualityCheck,
  QualityDefectCode,
  QualityCheckDefectInput,
  QualityPerformanceRow,
  QualityReading,
  QualitySpec,
  RecordQualityReadingDTO,
  ReworkFollowup,
  SamplingPlan,
  SaveReworkFollowupDTO,
  SaveScrapThresholdDTO,
  ScrapEarlyWarning,
  ScrapParetoRow,
  ScrapRateRow,
  ScrapThreshold,
  SaveCalibrationDTO,
  SaveControlPlanDTO,
  SaveQualitySpecDTO,
  SaveSamplingPlanDTO,
  ScrapReworkEntry,
  ScrapReworkReport,
  SpcAnalysis,
  SupplierQualityScore,
  UpdateCapaDTO,
  UpdateNcrDTO,
  UpdateQualityCheckDTO,
} from './types';
import { imr, mean, sampleStdDev } from './spc';

const newId = (prefix: string) => `${prefix}_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
const round2 = (n: number) => Math.round(n * 100) / 100;
const parseWhys = (value: string | null | undefined): string[] => {
  if (!value) return [];
  try { const parsed = JSON.parse(value); return Array.isArray(parsed) ? parsed.map(String) : []; } catch { return []; }
};

/** Manufacturing quality-check queries. Extracted verbatim from ManufacturingService. */
export class QualityModule {
  private readonly ctx: ManufacturingContext;
  private readonly orders: ProductionOrdersModule;
  constructor(ctx: ManufacturingContext, orders: ProductionOrdersModule) { this.ctx = ctx; this.orders = orders; }

  public async createQualityCheck(input: CreateQualityCheckDTO): Promise<QualityCheck> {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(['manufacturing.manage', 'manufacturing.quality.manage']);
    const prior = this.ctx.idempotentPrior('QUALITY_CHECK_CREATE', input.idempotencyKey);
    if (prior) return this.getQualityCheck(prior);
    if (!input?.productionOrderId) throw new Error('أمر الإنتاج مطلوب.');
    const order = this.orders.getOrderInternal(input.productionOrderId);
    if (!order) throw new Error('أمر الإنتاج غير موجود.');
    this.ctx.branchAccess.requireBranchAccess(order.branchId, actor);

    const inspectionType = input.inspectionType || 'FINAL';
    if (!['INCOMING', 'IN_PROCESS', 'FINAL'].includes(inspectionType)) {
      throw new Error('نوع الفحص غير صالح.');
    }
    const result = input.result || 'PENDING';
    if (!['PASS', 'FAIL', 'PENDING', 'CONDITIONAL'].includes(result)) {
      throw new Error('نتيجة الفحص غير صالحة.');
    }
    const inspected = Number(input.quantityInspected ?? 0);
    const accepted = Number(input.quantityAccepted ?? 0);
    const rejected = Number(input.quantityRejected ?? 0);
    if (!Number.isFinite(inspected) || inspected < 0) throw new Error('الكمية المفحوصة غير صالحة.');
    if (!Number.isFinite(accepted) || accepted < 0) throw new Error('الكمية المقبولة غير صالحة.');
    if (!Number.isFinite(rejected) || rejected < 0) throw new Error('الكمية المرفوضة غير صالحة.');

    const id = `mqc_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    const now = new Date().toISOString();
    const notes = input.notes === undefined ? null : (input.notes?.trim() || null);
    // Optional routing link: the operation must belong to this production order.
    let operationId: string | null = null;
    if (input.operationId) {
      const op = this.ctx.db.query<{ id: string }>(
        `SELECT id FROM production_order_operations WHERE id = ? AND order_id = ?`,
        [input.operationId, input.productionOrderId]
      )[0];
      if (!op) throw new Error('العملية المحددة لا تتبع أمر الإنتاج.');
      operationId = op.id;
    }
    const optionalQty = (value: number | undefined) => {
      if (value === undefined || value === null) return null;
      const v = Number(value);
      if (!Number.isFinite(v) || v < 0) throw new Error('قيمة خطة المعاينة غير صالحة.');
      return v;
    };
    const checkSiteId = order.siteId || this.ctx.siteIdForBranch(order.branchId);
    const inspectionStage = input.inspectionStage ?? 'ROUTINE';
    if (!['ROUTINE', 'FIRST_ARTICLE'].includes(inspectionStage)) throw new Error('مرحلة الفحص غير صالحة.');
    const checkMode = input.checkMode ?? 'MANUAL';
    if (!['MANUAL', 'AUTO'].includes(checkMode)) throw new Error('طريقة الفحص غير صالحة.');
    if (input.machineId) {
      const machine = this.ctx.db.query<{ id: string }>('SELECT id FROM work_centers WHERE id = ?', [input.machineId])[0];
      if (!machine) throw new Error('الماكينة المحددة غير موجودة.');
    }
    if (input.operatorId) {
      const operator = this.ctx.db.query<{ id: string }>('SELECT id FROM employees WHERE id = ?', [input.operatorId])[0];
      if (!operator) throw new Error('المشغل المحدد غير موجود.');
    }
    if (input.productBatchId) {
      const batch = this.ctx.db.query<{ id: string }>('SELECT id FROM product_batches WHERE id = ?', [input.productBatchId])[0];
      if (!batch) throw new Error('دفعة المنتج المحددة غير موجودة.');
    }
    if (input.controlPlanId) {
      const plan = this.ctx.db.query<{ id: string }>('SELECT id FROM manufacturing_control_plans WHERE id = ?', [input.controlPlanId])[0];
      if (!plan) throw new Error('خطة التحكم المحددة غير موجودة.');
    }
    if (input.specId) {
      const spec = this.ctx.db.query<{ id: string }>('SELECT id FROM manufacturing_quality_specs WHERE id = ?', [input.specId])[0];
      if (!spec) throw new Error('المواصفة الفنية المحددة غير موجودة.');
    }
    if (input.repairability && !['REPAIRABLE', 'UNREPAIRABLE', 'RETURNABLE'].includes(input.repairability)) throw new Error('قابلية الإصلاح غير صالحة.');
    for (const [label, value] of [['تكلفة الهالك', input.scrapCost], ['تكلفة إعادة التشغيل', input.reworkCost], ['كمية Use-as-is', input.useAsIsQty]] as const) {
      if (value != null && (!Number.isFinite(Number(value)) || Number(value) < 0)) throw new Error(`${label} غير صالحة.`);
    }
    if (input.capaId && !this.ctx.db.query<any>('SELECT id FROM manufacturing_capas WHERE id = ?', [input.capaId])[0]) throw new Error('CAPA المرتبط غير موجود.');
    await this.ctx.db.executeDurableTransaction(async (db) => {
      db.run(
        `INSERT INTO manufacturing_quality_checks
          (id, production_order_id, inspection_type, result, quantity_inspected, quantity_accepted, quantity_rejected,
           sample_size, accept_number, reject_number, notes, inspector_id, branch_id, site_id, operation_id,
           inspection_stage, check_mode, machine_id, operator_id, product_batch_id, control_plan_id, sampling_plan_id, spec_id,
           shift_name, scrap_cost, rework_cost, repairability, use_as_is_qty, capa_id,
           created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, input.productionOrderId, inspectionType, result, inspected, accepted, rejected,
          optionalQty(input.sampleSize), optionalQty(input.acceptNumber), optionalQty(input.rejectNumber),
          notes, actor.id, order.branchId, checkSiteId, operationId,
          inspectionStage, checkMode, input.machineId || null, input.operatorId || null, input.productBatchId || null,
          input.controlPlanId || null, input.samplingPlanId || null, input.specId || null,
          input.shiftName?.trim() || null, input.scrapCost ?? null, input.reworkCost ?? null,
          input.repairability || null, input.useAsIsQty ?? null, input.capaId || null, now, now]
      );
      this.insertCheckDefects(db, id, input.defects);
      this.ctx.rememberIdempotent('QUALITY_CHECK_CREATE', input.idempotencyKey, id);
    });
    this.ctx.audit('إضافة فحص جودة', id, { productionOrderId: input.productionOrderId, result });
    return this.getQualityCheck(id);
  }

  private insertCheckDefects(
    db: { run: (sql: string, params?: any[]) => void },
    checkId: string,
    defects?: QualityCheckDefectInput[]
  ): void {
    if (!defects?.length) return;
    const seen = new Set<string>();
    for (const defect of defects) {
      const qty = Number(defect.quantity);
      if (!defect.defectCodeId || seen.has(defect.defectCodeId)) continue;
      if (!Number.isFinite(qty) || qty <= 0) throw new Error('كمية العيب غير صالحة.');
      const code = this.ctx.db.query<{ id: string }>(
        `SELECT id FROM manufacturing_defect_codes WHERE id = ? AND is_active = 1`,
        [defect.defectCodeId]
      )[0];
      if (!code) throw new Error('كود العيب غير موجود أو غير نشط.');
      seen.add(defect.defectCodeId);
      db.run(
        `INSERT INTO manufacturing_quality_check_defects (id, quality_check_id, defect_code_id, quantity, created_at)
         VALUES (?, ?, ?, ?, ?)`,
        [`mqcd_${uuidv4().replace(/-/g, '').slice(0, 12)}`, checkId, defect.defectCodeId, qty, new Date().toISOString()]
      );
    }
  }

  private loadCheckDefects(checkIds: string[]): Map<string, QualityCheck['defects']> {
    const map = new Map<string, QualityCheck['defects']>();
    if (checkIds.length === 0) return map;
    const placeholders = checkIds.map(() => '?').join(',');
    const rows = this.ctx.db.query<any>(
      `SELECT d.quality_check_id AS checkId, d.defect_code_id AS defectCodeId, d.quantity,
              dc.code AS defectCode, dc.name AS defectName
       FROM manufacturing_quality_check_defects d
       JOIN manufacturing_defect_codes dc ON dc.id = d.defect_code_id
       WHERE d.quality_check_id IN (${placeholders})
       ORDER BY dc.code`,
      checkIds
    );
    for (const row of rows) {
      const list = map.get(row.checkId) || [];
      list.push({
        defectCodeId: row.defectCodeId,
        defectCode: row.defectCode,
        defectName: row.defectName,
        quantity: Number(row.quantity) || 0,
      });
      map.set(row.checkId, list);
    }
    return map;
  }

  /** Defect-code catalog for quality inspections (branch-scoped). */
  public getDefectCodes(includeInactive = false): QualityDefectCode[] {
    const actor = this.ctx.requireAny(['manufacturing.view', 'manufacturing.quality.view']);
    const scope = this.ctx.branchAccess.sqlScope('d.branch_id', undefined, actor);
    const rows = this.ctx.db.query<any>(
      `SELECT d.* FROM manufacturing_defect_codes d
       WHERE ${scope.clause} ${includeInactive ? '' : 'AND d.is_active = 1'}
       ORDER BY d.code`,
      scope.params
    );
    return rows.map((row) => ({
      id: row.id,
      code: row.code,
      name: row.name,
      branchId: row.branchId ?? null,
      isActive: Number(row.isActive ?? 1) === 1,
      createdAt: row.createdAt,
    }));
  }

  public createDefectCode(input: { code: string; name: string; branchId?: string }): QualityDefectCode {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(['manufacturing.manage', 'manufacturing.quality.manage']);
    const code = (input.code || '').trim();
    const name = (input.name || '').trim();
    if (!code || !name) throw new Error('رمز العيب واسمها مطلوبان.');
    const branchId = input.branchId || this.ctx.branchAccess.getDefaultAccessibleBranchId(actor);
    this.ctx.branchAccess.requireBranchAccess(branchId, actor);
    const id = `mqdc_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    this.ctx.db.run(
      `INSERT INTO manufacturing_defect_codes (id, code, name, branch_id, is_active, created_at)
       VALUES (?, ?, ?, ?, 1, ?)`,
      [id, code, name, branchId, new Date().toISOString()]
    );
    this.ctx.audit('إضافة كود عيب جودة', id, { code, name });
    return this.getDefectCodes(true).find((row) => row.id === id)!;
  }

  public deactivateDefectCode(id: string): void {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(['manufacturing.manage', 'manufacturing.quality.manage']);
    const row = this.ctx.db.query<any>(`SELECT branch_id AS branchId FROM manufacturing_defect_codes WHERE id = ?`, [id])[0];
    if (!row) throw new Error('كود العيب غير موجود.');
    if (row.branchId) this.ctx.branchAccess.requireBranchAccess(row.branchId, actor);
    this.ctx.db.run(`UPDATE manufacturing_defect_codes SET is_active = 0 WHERE id = ?`, [id]);
    this.ctx.audit('إيقاف كود عيب جودة', id, null);
  }

  public getQualityCheck(id: string): QualityCheck {
    const actor = this.ctx.requireAny(['manufacturing.view', 'manufacturing.quality.view']);
    const row = this.ctx.db.query<any>(
      `SELECT * FROM manufacturing_quality_checks WHERE id = ?`,
      [id]
    )[0];
    if (!row) throw new Error('سجل فحص الجودة غير موجود.');
    if (row.branchId) this.ctx.branchAccess.requireBranchAccess(row.branchId, actor);
    const check = this.mapQualityCheck(row);
    check.defects = this.loadCheckDefects([id]).get(id) || [];
    return check;
  }

  public getQualityChecks(productionOrderId?: string, siteId?: string): QualityCheck[] {
    const actor = this.ctx.requireAny(['manufacturing.view', 'manufacturing.quality.view']);
    const conditions: string[] = [];
    const params: Array<string> = [];
    if (productionOrderId) {
      const order = this.orders.getOrderInternal(productionOrderId);
      if (!order) throw new Error('أمر الإنتاج غير موجود.');
      this.ctx.branchAccess.requireBranchAccess(order.branchId, actor);
      conditions.push('q.production_order_id = ?');
      params.push(productionOrderId);
    }
    const scope = this.ctx.branchAccess.sqlScope('q.branch_id', undefined, actor);
    conditions.push(scope.clause);
    params.push(...scope.params);
    const site = this.ctx.siteScope(siteId, 'q');
    if (site) {
      conditions.push(site.clause);
      params.push(...site.params);
    }
    const rows = this.ctx.db.query<any>(
      `SELECT q.*, op.operation_name AS operationName, m.name AS machineName, emp.full_name AS operatorName
       FROM manufacturing_quality_checks q
       LEFT JOIN production_order_operations op ON op.id = q.operation_id
       LEFT JOIN work_centers m ON m.id = q.machine_id
       LEFT JOIN employees emp ON emp.id = q.operator_id
       ${conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''}
       ORDER BY q.created_at DESC`,
      params
    );
    const defects = this.loadCheckDefects(rows.map((row) => row.id));
    return rows.map((row) => {
      const check = this.mapQualityCheck(row);
      check.defects = defects.get(row.id) || [];
      return check;
    });
  }

  public async updateQualityCheck(id: string, input: UpdateQualityCheckDTO): Promise<QualityCheck> {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(['manufacturing.manage', 'manufacturing.quality.manage']);
    const existing = this.ctx.db.query<any>(
      `SELECT * FROM manufacturing_quality_checks WHERE id = ?`,
      [id]
    )[0];
    if (!existing) throw new Error('سجل فحص الجودة غير موجود.');
    if (existing.branchId) this.ctx.branchAccess.requireBranchAccess(existing.branchId, actor);

    const updates: string[] = [];
    const params: Array<any> = [];
    if (input.inspectionType !== undefined) {
      if (!['INCOMING', 'IN_PROCESS', 'FINAL'].includes(input.inspectionType)) throw new Error('نوع الفحص غير صالح.');
      updates.push('inspection_type = ?'); params.push(input.inspectionType);
    }
    if (input.result !== undefined) {
      if (!['PASS', 'FAIL', 'PENDING', 'CONDITIONAL'].includes(input.result)) throw new Error('نتيجة الفحص غير صالحة.');
      updates.push('result = ?'); params.push(input.result);
    }
    if (input.quantityInspected !== undefined) {
      const v = Number(input.quantityInspected);
      if (!Number.isFinite(v) || v < 0) throw new Error('الكمية المفحوصة غير صالحة.');
      updates.push('quantity_inspected = ?'); params.push(v);
    }
    if (input.quantityAccepted !== undefined) {
      const v = Number(input.quantityAccepted);
      if (!Number.isFinite(v) || v < 0) throw new Error('الكمية المقبولة غير صالحة.');
      updates.push('quantity_accepted = ?'); params.push(v);
    }
    if (input.quantityRejected !== undefined) {
      const v = Number(input.quantityRejected);
      if (!Number.isFinite(v) || v < 0) throw new Error('الكمية المرفوضة غير صالحة.');
      updates.push('quantity_rejected = ?'); params.push(v);
    }
    for (const [field, column] of [
      ['sampleSize', 'sample_size'],
      ['acceptNumber', 'accept_number'],
      ['rejectNumber', 'reject_number'],
    ] as const) {
      const value = input[field];
      if (value === undefined) continue;
      if (value === null) { updates.push(`${column} = ?`); params.push(null); continue; }
      const v = Number(value);
      if (!Number.isFinite(v) || v < 0) throw new Error('قيمة خطة المعاينة غير صالحة.');
      updates.push(`${column} = ?`); params.push(v);
    }
    if (input.notes !== undefined) {
      updates.push('notes = ?');
      params.push(input.notes === null ? null : (input.notes?.trim() || null));
    }
    const hasDefectUpdate = input.defects !== undefined;
    if (updates.length === 0 && !hasDefectUpdate) return this.getQualityCheck(id);
    if (updates.length > 0) {
      updates.push('updated_at = ?');
      params.push(new Date().toISOString());
      params.push(id);
      this.ctx.db.run(`UPDATE manufacturing_quality_checks SET ${updates.join(', ')} WHERE id = ?`, params);
    }
    if (hasDefectUpdate) {
      await this.ctx.db.executeDurableTransaction(async (db) => {
        db.run(`DELETE FROM manufacturing_quality_check_defects WHERE quality_check_id = ?`, [id]);
        this.insertCheckDefects(db, id, input.defects);
      });
    }
    this.ctx.audit('تحديث فحص جودة', id, { result: input.result });
    return this.getQualityCheck(id);
  }

  private mapQualityCheck(row: any): QualityCheck {
    const pick = (camel: string, snake: string) => row[camel] ?? row[snake];
    return {
      id: row.id,
      productionOrderId: pick('productionOrderId', 'production_order_id'),
      inspectionType: pick('inspectionType', 'inspection_type'),
      result: row.result,
      quantityInspected: Number(pick('quantityInspected', 'quantity_inspected') || 0),
      quantityAccepted: Number(pick('quantityAccepted', 'quantity_accepted') || 0),
      quantityRejected: Number(pick('quantityRejected', 'quantity_rejected') || 0),
      sampleSize: pick('sampleSize', 'sample_size') == null ? null : Number(pick('sampleSize', 'sample_size')),
      acceptNumber: pick('acceptNumber', 'accept_number') == null ? null : Number(pick('acceptNumber', 'accept_number')),
      rejectNumber: pick('rejectNumber', 'reject_number') == null ? null : Number(pick('rejectNumber', 'reject_number')),
      disposition: row.disposition || 'NONE',
      dispositionQty: Number(pick('dispositionQty', 'disposition_qty') || 0),
      dispositionAt: pick('dispositionAt', 'disposition_at') ?? null,
      operationId: row.operationId ?? row.operation_id ?? null,
      operationName: row.operationName ?? null,
      notes: row.notes ?? null,
      inspectorId: row.inspectorId ?? row.inspector_id ?? null,
      branchId: row.branchId ?? row.branch_id ?? null,
      inspectionStage: row.inspection_stage ?? 'ROUTINE',
      checkMode: row.check_mode ?? 'MANUAL',
      machineId: row.machine_id ?? null, machineName: row.machineName ?? row.machine_name ?? null,
      operatorId: row.operator_id ?? null, operatorName: row.operatorName ?? row.operator_name ?? null,
      productBatchId: row.product_batch_id ?? null, controlPlanId: row.control_plan_id ?? null,
      samplingPlanId: row.sampling_plan_id ?? null, specId: row.spec_id ?? null,
      ncrId: row.ncr_id ?? null, certificateId: row.certificate_id ?? null, spcStatus: row.spc_status ?? null,
      scrapCost: Number(row.scrap_cost || 0), reworkCost: Number(row.rework_cost || 0),
      repairability: row.repairability ?? null, useAsIsQty: Number(row.use_as_is_qty || 0),
      scrapApprovedBy: row.scrap_approved_by ?? null, scrapApprovedAt: row.scrap_approved_at ?? null,
      shiftName: row.shift_name ?? null, capaId: row.capa_id ?? null,
      reworkFollowupStatus: row.rework_followup_status ?? null, reworkFollowupNotes: row.rework_followup_notes ?? null,
      defects: [],
      createdAt: pick('createdAt', 'created_at'),
      updatedAt: pick('updatedAt', 'updated_at'),
    };
  }

  public async recordQualityDisposition(id: string, disposition: 'ACCEPT' | 'SCRAP' | 'REWORK' | 'RETURN', quantity: number, _notes?: string): Promise<QualityCheck> {
    this.ctx.guardWrites();
    const actor = disposition === 'ACCEPT'
      ? this.ctx.requireAction(MFG_PERM.releaseQcHold)
      : this.ctx.requireAny(['manufacturing.manage', 'manufacturing.quality.manage']);
    const existing = this.ctx.db.query<any>(`SELECT * FROM manufacturing_quality_checks WHERE id = ?`, [id])[0];
    if (!existing) throw new Error('سجل فحص الجودة غير موجود.');
    if (existing.branchId) this.ctx.branchAccess.requireBranchAccess(existing.branchId, actor);
    if (disposition === 'ACCEPT') {
      const holdCreators = this.ctx.db.query<{ createdBy: string | null }>(
        `SELECT DISTINCT created_by AS createdBy FROM production_qc_holds
         WHERE production_order_id = ? AND status = 'HELD'`,
        [existing.productionOrderId],
      );
      this.ctx.enforceSod({
        recordType: MFG_SOD.qcHoldRelease.recordType,
        recordId: existing.productionOrderId,
        duty: MFG_SOD.qcHoldRelease.duty,
        priors: holdCreators.map((hold) => ({ duty: MFG_SOD.qcHoldPlace.duty, userId: hold.createdBy })),
      });
    }
    if (!['ACCEPT', 'SCRAP', 'REWORK', 'RETURN'].includes(disposition)) throw new Error('قرار المعالجة غير صالح.');
    const qty = Number(quantity);
    if (!Number.isFinite(qty) || qty < 0) throw new Error('الكمية غير صالحة.');
    const alreadyDispositioned = Number(existing.dispositionQty || 0);
    const rejectedQty = Number(existing.quantityRejected || 0);
    // ACCEPT may release a QC-held quantity even when the inspection did not
    // mark it rejected (the hold, not a rejection, is what kept it from sale).
    const heldQty = disposition === 'ACCEPT'
      ? Number(this.ctx.db.query<any>(
        `SELECT COALESCE(SUM(quantity_m2), 0) AS qty FROM production_qc_holds
         WHERE production_order_id = ? AND status = 'HELD'`, [existing.productionOrderId])[0]?.qty) || 0
      : 0;
    const allowedQty = Math.max(rejectedQty, heldQty);
    if (alreadyDispositioned > 0 && existing.disposition !== disposition) {
      throw new Error('لا يمكن تغيير قرار المعالجة بعد تسجيل كمية له.');
    }
    if (alreadyDispositioned + qty - allowedQty > 1e-6) {
      throw new Error('كمية المعالجة تتجاوز الكمية المرفوضة/المحجوزة في الفحص.');
    }

    const order = this.orders.getOrderInternal(existing.productionOrderId);
    const warehouseId = order?.warehouseId || null;
    const productId = order?.productId || null;
    const now = new Date().toISOString();

    await this.ctx.db.executeDurableTransaction(async (db) => {
      // QC-gated receipts sit in production_qc_holds, not in sellable stock.
      // ACCEPT releases them back; SCRAP/REWORK consume the hold first and
      // only touch warehouse_stock for any quantity that was never held.
      const holds = (qty > 0 && warehouseId && productId && order)
        ? db.query<any>(
          `SELECT * FROM production_qc_holds WHERE production_order_id = ? AND status = 'HELD' ORDER BY created_at, id`,
          [order.id]
        )
        : [];

      const releaseHoldToStock = (hold: any, take: number): void => {
        db.run(
          `INSERT INTO warehouse_stock (id, warehouse_id, product_id, quantity_m2, last_updated)
           VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(warehouse_id, product_id) DO UPDATE SET quantity_m2 = quantity_m2 + ?, last_updated = ?`,
          [`ws_${uuidv4().replace(/-/g, '').slice(0, 12)}`, warehouseId, order!.productId, take, now, take, now]
        );
        InventoryLocationStockService.receive(db, {
          warehouseId: warehouseId!,
          productId: order!.productId,
          quantity: take,
          actorId: actor.id,
          reason: `قبول جودة — إفراج من الحجر (${id})`,
        });
        const unitCost = Number(hold.unitCost || 0) / 100;
        const txId = `itx_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
        db.run(
          `INSERT INTO inventory_transactions (id, transaction_number, type, product_id, warehouse_id, quantity_m2, boxes_count, unit_cost, total_cost, reference_type, reference_id, notes, performed_by, created_at)
           VALUES (?, ?, 'ADJUSTMENT_ADD', ?, ?, ?, 0, ROUND(?*100), ROUND(?*100), 'QUALITY_ACCEPT', ?, 'قبول جودة — إفراج من الحجر', ?, ?)`,
          [txId, db.nextNumber('INV'), order!.productId, warehouseId, take, unitCost, take * unitCost, hold.id, actor.id, now]
        );
        new BusinessRecordSyncService(db).capture(db, 'inventory_transaction', txId, 'CREATE');
        if (InventoryCostingService.costingMethod(db) === 'FIFO') {
          InventoryCostingService.addLayer(db, {
            productId: order!.productId,
            warehouseId: warehouseId!,
            sourceTransactionId: txId,
            sourceType: 'QUALITY_ACCEPT',
            sourceId: hold.id,
            batchId: hold.productBatchId || undefined,
            date: localDateString(),
            quantity: take,
            unitCost,
          });
        }
        if (hold.productBatchId) {
          db.run(
            `UPDATE product_batches SET quantity_remaining_m2 = MIN(quantity_m2, quantity_remaining_m2 + ?) WHERE id = ?`,
            [take, hold.productBatchId]
          );
        }
      };

      const consumeHold = (hold: any, take: number, status: 'ACCEPTED' | 'SCRAPPED' | 'REWORKED'): number => {
        const remaining = Math.round((Number(hold.quantityM2) - take) * 1e6) / 1e6;
        db.run(
          `UPDATE production_qc_holds SET quantity_m2 = ?, total_cost = ROUND(?*100), status = ?, resolved_at = ? WHERE id = ?`,
          [Math.max(0, remaining), take * Number(hold.unitCost || 0), remaining <= 1e-6 ? status : 'HELD', remaining <= 1e-6 ? now : null, hold.id]
        );
        return take * (Number(hold.unitCost || 0) / 100);
      };

      /** Draw up to `amount` from HELD rows; returns { consumed, value }. */
      const drawFromHolds = (amount: number, onTake: (hold: any, take: number) => number): { consumed: number; value: number } => {
        let remaining = amount;
        let value = 0;
        for (const hold of holds) {
          if (remaining <= 1e-6) break;
          const take = Math.min(Number(hold.quantityM2), remaining);
          if (take <= 0) continue;
          value += onTake(hold, take);
          remaining = Math.round((remaining - take) * 1e6) / 1e6;
        }
        return { consumed: Math.round((amount - remaining) * 1e6) / 1e6, value: Math.round(value * 100) / 100 };
      };

      if (disposition === 'ACCEPT' && qty > 0 && order) {
        drawFromHolds(qty, (hold, take) => {
          releaseHoldToStock(hold, take);
          return consumeHold(hold, take, 'ACCEPTED');
        });
      }

      // SCRAP reduces finished-goods stock and posts the write-off value to
      // the ledger: Dr 5201 (Damage Loss) / Cr 1104 (Inventory).
      if (disposition === 'SCRAP' && qty > 0 && warehouseId && productId) {
        const held = drawFromHolds(qty, (hold, take) => consumeHold(hold, take, 'SCRAPPED'));
        const remainder = Math.round((qty - held.consumed) * 1e6) / 1e6;
        if (remainder > 1e-6) {
          const stock = db.query<{ quantityM2: number }>(
            `SELECT quantity_m2 AS quantityM2 FROM warehouse_stock WHERE warehouse_id = ? AND product_id = ?`,
            [warehouseId, productId]
          )[0];
          const current = Number(stock?.quantityM2 || 0);
          if (current < remainder) throw new Error('الرصيد المتاح غير كافٍ للإتلاف.');
          db.run(
            `UPDATE warehouse_stock SET quantity_m2 = quantity_m2 - ?, last_updated = ? WHERE warehouse_id = ? AND product_id = ?`,
            [remainder, now, warehouseId, productId]
          );
          InventoryLocationStockService.release(db, {
            warehouseId,
            productId,
            quantity: remainder,
            actorId: actor.id,
            reason: 'إتلاف (Scrap)',
          });
          const txNumber = db.nextNumber('INV');
          const scrapTxId = `itx_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
          db.run(
            `INSERT INTO inventory_transactions (id, transaction_number, type, product_id, warehouse_id, quantity_m2, boxes_count, unit_cost, total_cost, reference_type, reference_id, notes, performed_by, created_at)
             VALUES (?, ?, 'ADJUSTMENT_SUB', ?, ?, ?, 0, 0, 0, 'QUALITY_DISPOSITION', ?, 'إتلاف (Scrap)', ?, ?)`,
            [scrapTxId, txNumber, productId, warehouseId, remainder, id, actor.id, now]
          );
          new BusinessRecordSyncService(db).capture(db, 'inventory_transaction', scrapTxId, 'CREATE');
          const unitCost = Number(
            db.query<{ costPrice: number }>(`SELECT cost_price AS costPrice FROM products WHERE id = ?`, [productId])[0]?.costPrice || 0
          ) / 100;
          held.value += remainder * unitCost;
        }
        const scrapValue = Math.round(held.value * 100) / 100;
        if (scrapValue > 0) {
          postLedgerEntry(db.getDatabase(), {
            date: localDateString(),
            description: `إتلاف جودة - فحص ${id}: ${qty} وحدة`,
            referenceType: 'QUALITY_SCRAP',
            referenceId: id,
            createdBy: actor.id,
            branchId: order?.branchId || null,
            accountMappingScope: order
              ? this.ctx.db.query<{ siteId: string | null; productCategoryId: string | null }>(
                `SELECT po.site_id AS siteId, p.category_id AS productCategoryId
                 FROM production_orders po JOIN products p ON p.id = po.product_id WHERE po.id = ?`,
                [order.id]
              )[0]
              : undefined,
            lines: [
              { accountCode: '5201', debit: scrapValue, credit: 0 },
              { accountCode: '1104', debit: 0, credit: scrapValue },
            ],
          });
        }
      }

      // REWORK pulls the rejected quantity off the finished-goods shelf (or
      // consumes the QC hold) and spawns a linked rework production order —
      // the rejected units are NOT written off and the source order keeps its
      // produced_qty. Unlike SCRAP there is no loss posting.
      // QC-held quantities are consumed from the hold instead of the shelf.
      if (disposition === 'REWORK' && qty > 0 && warehouseId && productId && order) {
        const held = drawFromHolds(qty, (hold, take) => consumeHold(hold, take, 'REWORKED'));
        const remainder = Math.round((qty - held.consumed) * 1e6) / 1e6;
        if (remainder > 1e-6) {
          const stock = db.query<{ quantityM2: number }>(
            `SELECT quantity_m2 AS quantityM2 FROM warehouse_stock WHERE warehouse_id = ? AND product_id = ?`,
            [warehouseId, productId]
          )[0];
          const current = Number(stock?.quantityM2 || 0);
          if (current < remainder) throw new Error('الرصيد المتاح غير كافٍ لسحب كمية إعادة العمل.');
          db.run(
            `UPDATE warehouse_stock SET quantity_m2 = quantity_m2 - ?, last_updated = ? WHERE warehouse_id = ? AND product_id = ?`,
            [remainder, now, warehouseId, productId]
          );
          InventoryLocationStockService.release(db, {
            warehouseId,
            productId,
            quantity: remainder,
            actorId: actor.id,
            reason: 'إعادة عمل (Rework)',
          });
          const txNumber = db.nextNumber('INV');
          const reworkTxId = `itx_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
          db.run(
            `INSERT INTO inventory_transactions (id, transaction_number, type, product_id, warehouse_id, quantity_m2, boxes_count, unit_cost, total_cost, reference_type, reference_id, notes, performed_by, created_at)
             VALUES (?, ?, 'ADJUSTMENT_SUB', ?, ?, ?, 0, 0, 0, 'QUALITY_REWORK', ?, 'إعادة عمل (Rework)', ?, ?)`,
            [reworkTxId, txNumber, productId, warehouseId, remainder, id, actor.id, now]
          );
          new BusinessRecordSyncService(db).capture(db, 'inventory_transaction', reworkTxId, 'CREATE');
          const reworkUnitCost = Number(
            db.query<{ costPrice: number }>(`SELECT cost_price AS costPrice FROM products WHERE id = ?`, [productId])[0]?.costPrice || 0
          ) / 100;
          held.value += remainder * reworkUnitCost;
        }
        // Reworked units return to work-in-process at their frozen hold cost:
        // Dr 1205 (WIP) / Cr 1104 (inventory) — the linked rework order will
        // re-issue materials and post its own receipt transfer.
        const reworkValue = Math.round(held.value * 100) / 100;
        if (reworkValue > 0.004) {
          postLedgerEntry(db.getDatabase(), {
            date: localDateString(),
            description: `إعادة عمل جودة - فحص ${id}: ${qty} وحدة تعود للتشغيل`,
            referenceType: 'QUALITY_REWORK',
            referenceId: `${id}:REWORK`,
            createdBy: actor.id,
            branchId: order?.branchId || existing.branchId || null,
            accountMappingScope: order
              ? this.ctx.db.query<{ siteId: string | null; productCategoryId: string | null }>(
                `SELECT po.site_id AS siteId, p.category_id AS productCategoryId
                 FROM production_orders po JOIN products p ON p.id = po.product_id WHERE po.id = ?`,
                [order.id]
              )[0]
              : undefined,
            lines: [
              { accountCode: '1205', debit: reworkValue, credit: 0 },
              { accountCode: '1104', debit: 0, credit: reworkValue },
            ],
          });
        }
        // The rework order is the production vehicle for the rejected qty —
        // created inside this transaction (savepoint) so disposition and
        // re-order stay atomic. The source order is not reopened.
        await this.orders.createReworkOrder(order.id, qty, { qualityCheckId: id });
      }

      db.run(
        `UPDATE manufacturing_quality_checks SET disposition = ?, disposition_qty = ?, disposition_at = ?, updated_at = ? WHERE id = ?`,
        [disposition, alreadyDispositioned + qty, now, now, id]
      );
    });
    this.ctx.audit('قرار معالجة جودة', id, { disposition, quantity: qty });
    const updated = this.getQualityCheck(id);
    if (updated.productionOrderId && disposition === 'REWORK') {
      const linked = this.orders.getOrderInternal(updated.productionOrderId);
      if (linked?.salesOrderId) this.orders.syncSalesOrderStatus(linked.salesOrderId);
    }
    return updated;
  }

  /**
   * Scrap & rework registry: every quality check that recorded rejected
   * quantity or received a disposition, enriched with the posted ledger
   * value (scrap loss / WIP return), linked rework orders, defect reasons
   * and a root-cause aggregation. Read-only.
   */
  public getScrapReworkReport(siteId?: string): ScrapReworkReport {
    const actor = this.ctx.requireAny(['manufacturing.view', 'manufacturing.quality.view', 'manufacturing.orders.view']);
    const scope = this.ctx.branchAccess.sqlScope('q.branch_id', 'po.branch_id', actor);
    const site = this.ctx.siteScope(siteId, 'q');
    const siteClause = site ? ` AND ${site.clause}` : '';
    const siteParams = site?.params ?? [];
    const rows = this.ctx.db.query<any>(
      `SELECT q.id AS checkId, q.production_order_id AS productionOrderId,
              q.inspection_type AS inspectionType, q.result,
              q.quantity_inspected AS quantityInspected, q.quantity_accepted AS quantityAccepted,
              q.quantity_rejected AS quantityRejected,
              q.disposition, q.disposition_qty AS dispositionQty, q.disposition_at AS dispositionAt,
              q.notes, q.created_at AS createdAt,
              po.order_number AS orderNumber, po.status AS orderStatus,
              po.product_id AS productId, p.name AS productName,
              COALESCE(q.branch_id, po.branch_id) AS branchId, br.name AS branchName
       FROM manufacturing_quality_checks q
       JOIN production_orders po ON po.id = q.production_order_id
       JOIN products p ON p.id = po.product_id
       LEFT JOIN branches br ON br.id = COALESCE(q.branch_id, po.branch_id)
       WHERE ${scope.clause}${siteClause}
         AND (q.disposition != 'NONE' OR COALESCE(q.quantity_rejected, 0) > 0)
       ORDER BY COALESCE(q.disposition_at, q.created_at) DESC`,
      [...scope.params, ...siteParams]
    );
    if (rows.length === 0) {
      return { entries: [], pending: [], causeAnalysis: [], totals: { scrapQty: 0, scrapCost: 0, reworkQty: 0, reworkValue: 0, returnQty: 0, pendingQty: 0, pendingChecks: 0 } };
    }
    const checkIds = rows.map((row) => row.checkId);
    const placeholders = checkIds.map(() => '?').join(',');

    const defects = this.loadCheckDefects(checkIds);

    // Posted values: QUALITY_SCRAP debits 5201 (loss) per check id;
    // QUALITY_REWORK debits 1205 (WIP) per `${checkId}:REWORK`.
    const scrapCost = new Map<string, number>();
    const reworkValue = new Map<string, number>();
    for (const row of this.ctx.db.query<{ refType: string; refId: string; amount: number }>(
      `SELECT je.reference_type AS refType, je.reference_id AS refId,
              SUM(jel.debit) / 100.0 AS amount
       FROM journal_entries je
       JOIN journal_entry_lines jel ON jel.entry_id = je.id
       WHERE je.is_posted = 1 AND je.reference_type IN ('QUALITY_SCRAP', 'QUALITY_REWORK')
       GROUP BY je.reference_type, je.reference_id`
    )) {
      const amount = Number(row.amount) || 0;
      if (row.refType === 'QUALITY_SCRAP') {
        if (checkIds.includes(row.refId)) scrapCost.set(row.refId, (scrapCost.get(row.refId) || 0) + amount);
      } else {
        const checkId = String(row.refId).replace(/:REWORK$/, '');
        if (checkIds.includes(checkId)) reworkValue.set(checkId, (reworkValue.get(checkId) || 0) + amount);
      }
    }

    const reworkOrders = new Map<string, { id: string; orderNumber: string; status: string }>();
    for (const row of this.ctx.db.query<any>(
      `SELECT id, order_number AS orderNumber, status, source_quality_check_id AS checkId
       FROM production_orders WHERE source_quality_check_id IN (${placeholders})`,
      checkIds
    )) {
      reworkOrders.set(row.checkId, { id: row.id, orderNumber: row.orderNumber, status: row.status });
    }

    const entries: ScrapReworkEntry[] = rows.map((row) => {
      const rejected = Number(row.quantityRejected) || 0;
      const dispositionQty = Number(row.dispositionQty) || 0;
      const rework = reworkOrders.get(row.checkId) || null;
      return {
        checkId: row.checkId,
        productionOrderId: row.productionOrderId,
        orderNumber: row.orderNumber,
        orderStatus: row.orderStatus,
        productId: row.productId,
        productName: row.productName,
        branchId: row.branchId ?? null,
        branchName: row.branchName ?? null,
        inspectionType: row.inspectionType,
        result: row.result,
        quantityInspected: Number(row.quantityInspected) || 0,
        quantityAccepted: Number(row.quantityAccepted) || 0,
        quantityRejected: rejected,
        pendingQty: Math.max(0, Math.round((rejected - dispositionQty) * 1e6) / 1e6),
        disposition: row.disposition || 'NONE',
        dispositionQty,
        dispositionAt: row.dispositionAt ?? null,
        notes: row.notes ?? null,
        defects: defects.get(row.checkId) || [],
        scrapCost: scrapCost.get(row.checkId) || 0,
        reworkValue: reworkValue.get(row.checkId) || 0,
        reworkOrderId: rework?.id || null,
        reworkOrderNumber: rework?.orderNumber || null,
        reworkOrderStatus: (rework?.status as ScrapReworkEntry['reworkOrderStatus']) || null,
        createdAt: row.createdAt,
      };
    });

    const pending = entries.filter((entry) => entry.pendingQty > 0 && entry.disposition !== 'SCRAP' && entry.disposition !== 'REWORK' && entry.disposition !== 'RETURN');

    // Root-cause analysis: defect quantities on scrapped/reworked checks.
    const causeRows = this.ctx.db.query<any>(
      `SELECT d.defect_code_id AS defectCodeId, dc.code AS defectCode, dc.name AS defectName,
              SUM(CASE WHEN q.disposition = 'SCRAP' THEN d.quantity ELSE 0 END) AS scrapQty,
              SUM(CASE WHEN q.disposition = 'REWORK' THEN d.quantity ELSE 0 END) AS reworkQty,
              SUM(d.quantity) AS totalQty,
              COUNT(DISTINCT CASE WHEN q.disposition IN ('SCRAP','REWORK') THEN d.quality_check_id END) AS checksCount
       FROM manufacturing_quality_check_defects d
       JOIN manufacturing_quality_checks q ON q.id = d.quality_check_id
       JOIN production_orders po ON po.id = q.production_order_id
       JOIN manufacturing_defect_codes dc ON dc.id = d.defect_code_id
       WHERE ${scope.clause}${siteClause} AND q.disposition IN ('SCRAP', 'REWORK')
       GROUP BY d.defect_code_id
       ORDER BY totalQty DESC`,
      [...scope.params, ...siteParams]
    );

    const round2 = (value: number) => Math.round(value * 100) / 100;
    const totals = entries.reduce((acc, entry) => {
      if (entry.disposition === 'SCRAP') {
        acc.scrapQty += entry.dispositionQty;
        acc.scrapCost += entry.scrapCost;
      } else if (entry.disposition === 'REWORK') {
        acc.reworkQty += entry.dispositionQty;
        acc.reworkValue += entry.reworkValue;
      } else if (entry.disposition === 'RETURN') {
        acc.returnQty += entry.dispositionQty;
      }
      return acc;
    }, { scrapQty: 0, scrapCost: 0, reworkQty: 0, reworkValue: 0, returnQty: 0, pendingQty: 0, pendingChecks: 0 });
    totals.scrapQty = round2(totals.scrapQty);
    totals.scrapCost = round2(totals.scrapCost);
    totals.reworkQty = round2(totals.reworkQty);
    totals.reworkValue = round2(totals.reworkValue);
    totals.returnQty = round2(totals.returnQty);
    totals.pendingQty = round2(pending.reduce((sum, entry) => sum + entry.pendingQty, 0));
    totals.pendingChecks = pending.length;

    return {
      entries,
      pending,
      causeAnalysis: causeRows.map((row) => ({
        defectCodeId: row.defectCodeId,
        defectCode: row.defectCode,
        defectName: row.defectName,
        scrapQty: Number(row.scrapQty) || 0,
        reworkQty: Number(row.reworkQty) || 0,
        totalQty: Number(row.totalQty) || 0,
        checksCount: Number(row.checksCount) || 0,
      })),
      totals,
    };
  }

  // ── Specifications / sampling / control plans ───────────────────────────

  private mapSpec(row: any): QualitySpec {
    return {
      id: row.id, productId: row.product_id, operationId: row.operation_id, workCenterId: row.work_center_id,
      parameterName: row.parameter_name, specType: row.spec_type, targetValue: row.target_value == null ? null : Number(row.target_value),
      upperLimit: row.upper_limit == null ? null : Number(row.upper_limit), lowerLimit: row.lower_limit == null ? null : Number(row.lower_limit),
      unit: row.unit, isCritical: Number(row.is_critical) === 1, isActive: Number(row.is_active) === 1,
      notes: row.notes, branchId: row.branch_id, createdBy: row.created_by, createdAt: row.created_at, updatedAt: row.updated_at,
    };
  }

  public getQualitySpecs(productId?: string, operationId?: string): QualitySpec[] {
    const actor = this.ctx.requireAny(['manufacturing.view', 'manufacturing.quality.view']);
    const scope = this.ctx.branchAccess.sqlScope('s.branch_id', undefined, actor);
    const conditions = [`(s.branch_id IS NULL OR ${scope.clause})`, 's.is_active = 1'];
    const params: any[] = [...scope.params];
    if (productId) { conditions.push('s.product_id = ?'); params.push(productId); }
    if (operationId) { conditions.push('(s.operation_id = ? OR s.operation_id IS NULL)'); params.push(operationId); }
    return this.ctx.db.query<any>(
      `SELECT * FROM manufacturing_quality_specs s WHERE ${conditions.join(' AND ')} ORDER BY s.parameter_name`, params
    ).map((r) => this.mapSpec(r));
  }

  public saveQualitySpec(input: SaveQualitySpecDTO): QualitySpec {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(['manufacturing.manage', 'manufacturing.quality.manage']);
    if (!input.parameterName?.trim()) throw new Error('اسم المعيار الفني مطلوب.');
    for (const [label, value] of [['الهدف', input.targetValue], ['الحد الأعلى', input.upperLimit], ['الحد الأدنى', input.lowerLimit]] as const) {
      if (value != null && !Number.isFinite(Number(value))) throw new Error(`${label} غير صالح.`);
    }
    if (input.upperLimit != null && input.lowerLimit != null && Number(input.lowerLimit) > Number(input.upperLimit)) throw new Error('الحد الأدنى أكبر من الحد الأعلى.');
    if (input.targetValue != null && input.upperLimit != null && Number(input.targetValue) > Number(input.upperLimit)) throw new Error('القيمة المستهدفة أعلى من الحد الأعلى.');
    if (input.targetValue != null && input.lowerLimit != null && Number(input.targetValue) < Number(input.lowerLimit)) throw new Error('القيمة المستهدفة أقل من الحد الأدنى.');
    if (input.productId && !this.ctx.db.query<any>('SELECT id FROM products WHERE id = ?', [input.productId])[0]) throw new Error('المنتج غير موجود.');
    if (input.operationId && !this.ctx.db.query<any>('SELECT id FROM production_order_operations WHERE id = ?', [input.operationId])[0]) throw new Error('العملية غير موجودة.');
    const branchId = this.ctx.branchAccess.getCurrentBranchId(actor) || this.ctx.branchAccess.getDefaultAccessibleBranchId(actor);
    const existing = input.id ? this.ctx.db.query<any>('SELECT * FROM manufacturing_quality_specs WHERE id = ?', [input.id])[0] : null;
    if (input.id && !existing) throw new Error('المواصفة غير موجودة.');
    const id = input.id || newId('mqs');
    const now = new Date().toISOString();
    if (existing) {
      this.ctx.db.run(
        `UPDATE manufacturing_quality_specs SET product_id=?, operation_id=?, work_center_id=?, parameter_name=?, spec_type=?,
           target_value=?, upper_limit=?, lower_limit=?, unit=?, is_critical=?, is_active=?, notes=?, updated_at=? WHERE id=?`,
        [input.productId || null, input.operationId || null, input.workCenterId || null, input.parameterName.trim(),
         input.specType || 'DIMENSIONAL', input.targetValue ?? null, input.upperLimit ?? null, input.lowerLimit ?? null,
         input.unit?.trim() || null, input.isCritical ? 1 : 0, input.isActive === false ? 0 : 1,
         input.notes?.trim() || null, now, id]);
    } else {
      this.ctx.db.run(
        `INSERT INTO manufacturing_quality_specs
          (id, product_id, operation_id, work_center_id, parameter_name, spec_type, target_value, upper_limit, lower_limit,
           unit, is_critical, is_active, notes, branch_id, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, input.productId || null, input.operationId || null, input.workCenterId || null, input.parameterName.trim(),
         input.specType || 'DIMENSIONAL', input.targetValue ?? null, input.upperLimit ?? null, input.lowerLimit ?? null,
         input.unit?.trim() || null, input.isCritical ? 1 : 0, input.isActive === false ? 0 : 1,
         input.notes?.trim() || null, branchId, actor.id, now, now]);
    }
    this.ctx.audit('حفظ مواصفة جودة', id, { parameterName: input.parameterName });
    return this.getQualitySpecs(input.productId).find((s) => s.id === id)!;
  }

  public deleteQualitySpec(id: string): void {
    this.ctx.guardWrites();
    this.ctx.requireAny(['manufacturing.manage', 'manufacturing.quality.manage']);
    const row = this.ctx.db.query<any>('SELECT * FROM manufacturing_quality_specs WHERE id = ?', [id])[0];
    if (!row) throw new Error('المواصفة غير موجودة.');
    this.ctx.db.run('UPDATE manufacturing_quality_specs SET is_active = 0, updated_at = ? WHERE id = ?', [new Date().toISOString(), id]);
  }

  public getSamplingPlans(): SamplingPlan[] {
    this.ctx.requireAny(['manufacturing.view', 'manufacturing.quality.view']);
    return this.ctx.db.query<any>('SELECT * FROM manufacturing_sampling_plans ORDER BY lot_min, aql').map((r) => ({
      id: r.id, code: r.code, lotMin: Number(r.lot_min) || 0, lotMax: r.lot_max == null ? null : Number(r.lot_max),
      sampleSize: Number(r.sample_size) || 0, acceptNumber: Number(r.accept_number) || 0, rejectNumber: Number(r.reject_number) || 0,
      aql: r.aql == null ? null : Number(r.aql), severity: r.severity, inspectionLevel: r.inspection_level,
      isActive: Number(r.is_active) === 1, notes: r.notes, branchId: r.branch_id, createdAt: r.created_at,
    }));
  }

  public saveSamplingPlan(input: SaveSamplingPlanDTO): SamplingPlan {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(['manufacturing.manage', 'manufacturing.quality.manage']);
    if (!input.code?.trim()) throw new Error('كود خطة المعاينة مطلوب.');
    if (!Number.isFinite(Number(input.sampleSize)) || Number(input.sampleSize) < 1) throw new Error('حجم العينة يجب أن يكون 1 على الأقل.');
    const accept = Number(input.acceptNumber ?? 0);
    const reject = Number(input.rejectNumber ?? accept + 1);
    if (!Number.isFinite(accept) || !Number.isFinite(reject) || reject <= accept) throw new Error('رقم الرفض يجب أن يكون أكبر من رقم القبول.');
    if (input.lotMax != null && Number(input.lotMax) < Number(input.lotMin ?? 0)) throw new Error('نطاق حجم الدفعة غير صالح.');
    if (input.aql != null && (!Number.isFinite(Number(input.aql)) || Number(input.aql) < 0)) throw new Error('AQL غير صالح.');
    const existing = input.id ? this.ctx.db.query<any>('SELECT * FROM manufacturing_sampling_plans WHERE id = ?', [input.id])[0] : null;
    if (input.id && !existing) throw new Error('خطة المعاينة غير موجودة.');
    const dup = this.ctx.db.query<any>('SELECT id FROM manufacturing_sampling_plans WHERE code = ? AND id != ?', [input.code.trim(), input.id || ''])[0];
    if (dup) throw new Error('كود خطة المعاينة مستخدم بالفعل.');
    const id = input.id || newId('msp');
    if (existing) {
      this.ctx.db.run(
        `UPDATE manufacturing_sampling_plans SET code=?, lot_min=?, lot_max=?, sample_size=?, accept_number=?, reject_number=?,
           aql=?, severity=?, inspection_level=?, is_active=?, notes=? WHERE id=?`,
        [input.code.trim(), Number(input.lotMin ?? 0), input.lotMax ?? null, Number(input.sampleSize), accept, reject,
         input.aql ?? null, input.severity || 'NORMAL', input.inspectionLevel || 'II', input.isActive === false ? 0 : 1,
         input.notes?.trim() || null, id]);
    } else {
      const branchId = this.ctx.branchAccess.getCurrentBranchId(actor) || this.ctx.branchAccess.getDefaultAccessibleBranchId(actor);
      this.ctx.db.run(
        `INSERT INTO manufacturing_sampling_plans
          (id, code, lot_min, lot_max, sample_size, accept_number, reject_number, aql, severity, inspection_level, is_active, notes, branch_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, input.code.trim(), Number(input.lotMin ?? 0), input.lotMax ?? null, Number(input.sampleSize), accept, reject,
         input.aql ?? null, input.severity || 'NORMAL', input.inspectionLevel || 'II', input.isActive === false ? 0 : 1,
         input.notes?.trim() || null, branchId, new Date().toISOString()]);
    }
    this.ctx.audit('حفظ خطة معاينة', id, { code: input.code, sampleSize: input.sampleSize });
    return this.getSamplingPlans().find((p) => p.id === id)!;
  }

  /** Chooses the active sampling plan covering the lot size (optionally the closest AQL). */
  public resolveSamplingPlan(lotSize: number, aql?: number): SamplingPlan | null {
    if (!Number.isFinite(lotSize) || lotSize <= 0) throw new Error('حجم الدفعة غير صالح.');
    const plans = this.getSamplingPlans().filter((p) => p.isActive
      && p.lotMin <= lotSize && (p.lotMax == null || lotSize <= p.lotMax));
    if (plans.length === 0) return null;
    if (aql == null) return plans.sort((a, b) => (a.aql ?? 0) - (b.aql ?? 0))[0];
    return plans.sort((a, b) => Math.abs((a.aql ?? 0) - aql) - Math.abs((b.aql ?? 0) - aql))[0];
  }

  public getControlPlans(productId?: string): ControlPlan[] {
    const actor = this.ctx.requireAny(['manufacturing.view', 'manufacturing.quality.view']);
    const scope = this.ctx.branchAccess.sqlScope('c.branch_id', undefined, actor);
    const conditions = [`(c.branch_id IS NULL OR ${scope.clause})`];
    const params: any[] = [...scope.params];
    if (productId) { conditions.push('c.product_id = ?'); params.push(productId); }
    return this.ctx.db.query<any>(
      `SELECT * FROM manufacturing_control_plans c WHERE ${conditions.join(' AND ')} ORDER BY c.process_name`, params
    ).map((r) => ({
      id: r.id, code: r.code, productId: r.product_id, bomId: r.bom_id, operationId: r.operation_id,
      workCenterId: r.work_center_id, processName: r.process_name, controlItem: r.control_item, specId: r.spec_id,
      sampleSize: r.sample_size == null ? null : Number(r.sample_size), frequency: r.frequency,
      controlMethod: r.control_method, reactionPlan: r.reaction_plan, isMandatory: Number(r.is_mandatory) === 1,
      status: r.status, approvedBy: r.approved_by, approvedAt: r.approved_at, branchId: r.branch_id,
      siteId: r.site_id, createdBy: r.created_by, createdAt: r.created_at, updatedAt: r.updated_at,
    }));
  }

  public saveControlPlan(input: SaveControlPlanDTO): ControlPlan {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(['manufacturing.manage', 'manufacturing.quality.manage']);
    if (!input.processName?.trim() || !input.controlItem?.trim()) throw new Error('اسم العملية وعنصر التحكم مطلوبان.');
    if (input.sampleSize != null && (!Number.isFinite(input.sampleSize) || input.sampleSize < 1)) throw new Error('حجم العينة غير صالح.');
    if (input.specId && !this.ctx.db.query<any>('SELECT id FROM manufacturing_quality_specs WHERE id = ?', [input.specId])[0]) throw new Error('المواصفة المرتبطة غير موجودة.');
    const existing = input.id ? this.ctx.db.query<any>('SELECT * FROM manufacturing_control_plans WHERE id = ?', [input.id])[0] : null;
    if (input.id && !existing) throw new Error('خطة التحكم غير موجودة.');
    const id = input.id || newId('mcp');
    const branchId = existing?.branch_id ?? (this.ctx.branchAccess.getCurrentBranchId(actor) || this.ctx.branchAccess.getDefaultAccessibleBranchId(actor));
    const siteId = existing?.site_id ?? this.ctx.siteIdForBranch(branchId);
    const code = input.code?.trim() || existing?.code || `CP-${String(this.ctx.db.query<any>('SELECT COUNT(*) AS n FROM manufacturing_control_plans')[0]?.n + 1).padStart(4, '0')}`;
    const now = new Date().toISOString();
    if (existing) {
      this.ctx.db.run(
        `UPDATE manufacturing_control_plans SET code=?, product_id=?, bom_id=?, operation_id=?, work_center_id=?, process_name=?,
           control_item=?, spec_id=?, sample_size=?, frequency=?, control_method=?, reaction_plan=?, is_mandatory=?, updated_at=? WHERE id=?`,
        [code, input.productId || null, input.bomId || null, input.operationId || null, input.workCenterId || null,
         input.processName.trim(), input.controlItem.trim(), input.specId || null, input.sampleSize ?? null,
         input.frequency?.trim() || null, input.controlMethod || 'MANUAL', input.reactionPlan?.trim() || null,
         input.isMandatory === false ? 0 : 1, now, id]);
    } else {
      this.ctx.db.run(
        `INSERT INTO manufacturing_control_plans
          (id, code, product_id, bom_id, operation_id, work_center_id, process_name, control_item, spec_id, sample_size,
           frequency, control_method, reaction_plan, is_mandatory, status, branch_id, site_id, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'DRAFT', ?, ?, ?, ?, ?)`,
        [id, code, input.productId || null, input.bomId || null, input.operationId || null, input.workCenterId || null,
         input.processName.trim(), input.controlItem.trim(), input.specId || null, input.sampleSize ?? null,
         input.frequency?.trim() || null, input.controlMethod || 'MANUAL', input.reactionPlan?.trim() || null,
         input.isMandatory === false ? 0 : 1, branchId, siteId, actor.id, now, now]);
    }
    this.ctx.audit('حفظ خطة تحكم جودة', id, { code, processName: input.processName });
    return this.getControlPlans(input.productId).find((p) => p.id === id)!;
  }

  public approveControlPlan(id: string): ControlPlan {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(['manufacturing.manage', 'manufacturing.quality.manage']);
    const row = this.ctx.db.query<any>('SELECT * FROM manufacturing_control_plans WHERE id = ?', [id])[0];
    if (!row) throw new Error('خطة التحكم غير موجودة.');
    if (row.status === 'APPROVED') throw new Error('خطة التحكم معتمدة بالفعل.');
    this.ctx.db.run(
      `UPDATE manufacturing_control_plans SET status = 'APPROVED', approved_by = ?, approved_at = ?, updated_at = ? WHERE id = ?`,
      [actor.id, new Date().toISOString(), new Date().toISOString(), id]);
    this.ctx.audit('اعتماد خطة تحكم جودة', id, { code: row.code });
    return this.getControlPlans().find((p) => p.id === id)!;
  }

  // ── Readings & SPC ──────────────────────────────────────────────────────

  public getQualityReadings(qualityCheckId: string): QualityReading[] {
    this.ctx.requireAny(['manufacturing.view', 'manufacturing.quality.view']);
    return this.ctx.db.query<any>(
      `SELECT * FROM manufacturing_quality_readings WHERE quality_check_id = ? ORDER BY sample_no, measured_at`, [qualityCheckId]
    ).map((r) => ({
      id: r.id, qualityCheckId: r.quality_check_id, specId: r.spec_id, parameterName: r.parameter_name,
      readingValue: r.reading_value == null ? null : Number(r.reading_value), readingText: r.reading_text,
      unit: r.unit, sampleNo: r.sample_no == null ? null : Number(r.sample_no), machineId: r.machine_id,
      operatorId: r.operator_id, measuredAt: r.measured_at, measuredBy: r.measured_by,
      status: r.status, notes: r.notes,
    }));
  }

  public recordQualityReadings(qualityCheckId: string, readings: RecordQualityReadingDTO[]): QualityReading[] {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(['manufacturing.manage', 'manufacturing.quality.manage']);
    const check = this.ctx.db.query<any>('SELECT * FROM manufacturing_quality_checks WHERE id = ?', [qualityCheckId])[0];
    if (!check) throw new Error('سجل فحص الجودة غير موجود.');
    if (check.branch_id) this.ctx.branchAccess.requireBranchAccess(check.branch_id, actor);
    if (!Array.isArray(readings) || readings.length === 0) throw new Error('أدخل قراءة واحدة على الأقل.');
    const now = new Date().toISOString();
    this.ctx.db.executeTransaction(() => {
      for (const reading of readings) {
        if (!reading.parameterName?.trim()) throw new Error('اسم المعيار في القراءة مطلوب.');
        if (reading.readingValue != null && !Number.isFinite(Number(reading.readingValue))) throw new Error('قيمة القراءة غير صالحة.');
        const spec = reading.specId
          ? this.ctx.db.query<any>('SELECT * FROM manufacturing_quality_specs WHERE id = ?', [reading.specId])[0]
          : null;
        const value = reading.readingValue == null ? null : Number(reading.readingValue);
        const outOfSpec = value != null && spec && (
          (spec.upper_limit != null && value > Number(spec.upper_limit)) ||
          (spec.lower_limit != null && value < Number(spec.lower_limit)));
        this.ctx.db.run(
          `INSERT INTO manufacturing_quality_readings
            (id, quality_check_id, spec_id, parameter_name, reading_value, reading_text, unit, sample_no, machine_id, operator_id, measured_at, measured_by, status, notes)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [newId('mqr'), qualityCheckId, reading.specId || null, reading.parameterName.trim(), value,
           reading.readingText?.trim() || null, reading.unit?.trim() || null, reading.sampleNo ?? null,
           reading.machineId || check.machine_id || null, reading.operatorId || check.operator_id || null,
           now, actor.id, outOfSpec ? 'OUT_OF_SPEC' : 'OK', reading.notes?.trim() || null]);
      }
      const outCount = Number(this.ctx.db.query<any>(
        `SELECT COUNT(*) AS n FROM manufacturing_quality_readings WHERE quality_check_id = ? AND status = 'OUT_OF_SPEC'`,
        [qualityCheckId])[0]?.n) || 0;
      this.ctx.db.run('UPDATE manufacturing_quality_checks SET spc_status = ? WHERE id = ?',
        [outCount > 0 ? 'OUT_OF_SPEC' : 'IN_CONTROL', qualityCheckId]);
    });
    this.ctx.audit('تسجيل قراءات جودة', qualityCheckId, { readings: readings.length });
    return this.getQualityReadings(qualityCheckId);
  }

  /** SPC chart + Cp/Cpk for one check or one specification across checks. */
  public getSpcAnalysis(filter: { qualityCheckId?: string; specId?: string }): SpcAnalysis {
    this.ctx.requireAny(['manufacturing.view', 'manufacturing.quality.view']);
    const conditions: string[] = ['r.reading_value IS NOT NULL'];
    const params: any[] = [];
    if (filter.qualityCheckId) { conditions.push('r.quality_check_id = ?'); params.push(filter.qualityCheckId); }
    if (filter.specId) { conditions.push('r.spec_id = ?'); params.push(filter.specId); }
    if (!filter.qualityCheckId && !filter.specId) throw new Error('حدد فحصًا أو مواصفة للتحليل.');
    const rows = this.ctx.db.query<any>(
      `SELECT r.reading_value AS value, r.parameter_name AS parameterName, r.spec_id AS specId, s.target_value AS target,
              s.upper_limit AS upperLimit, s.lower_limit AS lowerLimit
       FROM manufacturing_quality_readings r
       LEFT JOIN manufacturing_quality_specs s ON s.id = r.spec_id
       WHERE ${conditions.join(' AND ')} ORDER BY r.measured_at, r.id`, params);
    const spec = rows.find((r) => r.upperLimit != null || r.lowerLimit != null) || rows[0] || null;
    const values = rows.map((r) => Number(r.value)).filter(Number.isFinite);
    const upperLimit = spec?.upperLimit == null ? null : Number(spec.upperLimit);
    const lowerLimit = spec?.lowerLimit == null ? null : Number(spec.lowerLimit);
    const reasons: string[] = [];
    if (values.length < 5) reasons.push('عدد القراءات أقل من 5 — Cp/Cpk غير موثوق.');
    if (upperLimit == null || lowerLimit == null) reasons.push('حدود المواصفة (USL/LSL) غير محددة.');
    const std = values.length >= 2 ? sampleStdDev(values) : NaN;
    if (!Number.isFinite(std) || std === 0) reasons.push('التشتت صفر أو غير محسوب.');
    const avg = values.length ? mean(values) : NaN;
    const enoughData = reasons.length === 0;
    const cp = enoughData ? round2((upperLimit! - lowerLimit!) / (6 * std)) : null;
    const cpk = enoughData ? round2(Math.min((upperLimit! - avg) / (3 * std), (avg - lowerLimit!) / (3 * std))) : null;
    let chart: SpcAnalysis['chart'] = { centerLine: null, ucl: null, lcl: null, points: [], violations: [] };
    if (values.length >= 2) {
      const result = imr(values);
      const violations: string[] = [];
      values.forEach((value, i) => {
        if (value > result.iLimits.ucl || value < result.iLimits.lcl) violations.push(`نقطة ${i + 1} خارج حدود التحكم (${value}).`);
        if (i >= 1 && Math.abs(value - result.iLimits.cl) > 2 * result.sigmaWithin) {
          violations.push(`نقطة ${i + 1} تتجاوز 2 سيغما.`);
        }
      });
      chart = {
        centerLine: round2(result.iLimits.cl), ucl: round2(result.iLimits.ucl), lcl: round2(result.iLimits.lcl),
        points: values.map((value, index) => ({
          index, value,
          outOfControl: value > result.iLimits.ucl || value < result.iLimits.lcl,
        })),
        violations,
      };
    }
    return {
      specId: spec?.specId ?? filter.specId ?? null, parameterName: spec?.parameterName || '—',
      readings: values, upperLimit, lowerLimit, target: spec?.target == null ? null : Number(spec.target),
      enoughData, reasons: [...new Set(reasons)], mean: Number.isFinite(avg) ? round2(avg) : null,
      stdDev: Number.isFinite(std) ? round2(std) : null,
      cp, cpk, pp: cp, ppk: cpk,
      chartType: values.length >= 2 ? 'I-MR' : 'NONE', chart,
    };
  }

  // ── NCR / CAPA ──────────────────────────────────────────────────────────

  private mapNcr(row: any): Ncr {
    return {
      id: row.id, ncrNumber: row.ncr_number, sourceType: row.source_type, sourceCheckId: row.source_check_id,
      productionOrderId: row.production_order_id, productId: row.product_id, productBatchId: row.product_batch_id,
      machineId: row.machine_id, operationId: row.operation_id, quantity: Number(row.quantity) || 0,
      description: row.description, severity: row.severity, status: row.status, rootCause: row.root_cause,
      fiveWhys: parseWhys(row.five_whys_json), containment: row.containment, disposition: row.disposition,
      capaId: row.capa_id, createdBy: row.created_by, createdAt: row.created_at, updatedAt: row.updated_at,
      closedBy: row.closed_by, closedAt: row.closed_at,
    };
  }

  public getNcrs(filter?: { status?: NcrStatus; productionOrderId?: string }): Ncr[] {
    this.ctx.requireAny(['manufacturing.view', 'manufacturing.quality.view']);
    const conditions: string[] = [];
    const params: string[] = [];
    if (filter?.status) { conditions.push('status = ?'); params.push(filter.status); }
    if (filter?.productionOrderId) { conditions.push('production_order_id = ?'); params.push(filter.productionOrderId); }
    return this.ctx.db.query<any>(
      `SELECT * FROM manufacturing_ncrs ${conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''} ORDER BY created_at DESC`,
      params).map((r) => this.mapNcr(r));
  }

  public createNcr(input: CreateNcrDTO): Ncr {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(['manufacturing.manage', 'manufacturing.quality.manage']);
    if (!input.description?.trim()) throw new Error('وصف عدم المطابقة مطلوب.');
    if (!Number.isFinite(Number(input.quantity)) || Number(input.quantity) < 0) throw new Error('الكمية غير المتطابقة غير صالحة.');
    if (input.sourceCheckId) {
      const check = this.ctx.db.query<any>('SELECT * FROM manufacturing_quality_checks WHERE id = ?', [input.sourceCheckId])[0];
      if (!check) throw new Error('فحص الجودة المصدر غير موجود.');
      if (check.branch_id) this.ctx.branchAccess.requireBranchAccess(check.branch_id, actor);
    }
    const year = new Date().getFullYear();
    const count = Number(this.ctx.db.query<any>('SELECT COUNT(*) AS n FROM manufacturing_ncrs WHERE ncr_number LIKE ?', [`NCR-${year}-%`])[0]?.n) || 0;
    const id = newId('ncr');
    const number = `NCR-${year}-${String(count + 1).padStart(4, '0')}`;
    const now = new Date().toISOString();
    this.ctx.db.executeTransaction(() => {
      this.ctx.db.run(
        `INSERT INTO manufacturing_ncrs
          (id, ncr_number, source_type, source_check_id, production_order_id, product_id, product_batch_id, machine_id,
           operation_id, quantity, description, severity, status, containment, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'OPEN', ?, ?, ?, ?)`,
        [id, number, input.sourceType || 'QUALITY_CHECK', input.sourceCheckId || null, input.productionOrderId || null,
         input.productId || null, input.productBatchId || null, input.machineId || null, input.operationId || null,
         Number(input.quantity), input.description.trim(), input.severity || 'MEDIUM', input.containment?.trim() || null,
         actor.id, now, now]);
      if (input.sourceCheckId) this.ctx.db.run('UPDATE manufacturing_quality_checks SET ncr_id = ? WHERE id = ?', [id, input.sourceCheckId]);
    });
    this.ctx.audit('إنشاء عدم مطابقة NCR', id, { number, quantity: input.quantity });
    return this.getNcrs().find((n) => n.id === id)!;
  }

  public updateNcr(id: string, input: UpdateNcrDTO): Ncr {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(['manufacturing.manage', 'manufacturing.quality.manage']);
    const row = this.ctx.db.query<any>('SELECT * FROM manufacturing_ncrs WHERE id = ?', [id])[0];
    if (!row) throw new Error('NCR غير موجود.');
    if (input.status && !['OPEN', 'INVESTIGATING', 'ACTION_PENDING', 'CLOSED', 'REJECTED'].includes(input.status)) throw new Error('حالة NCR غير صالحة.');
    if (input.status === 'CLOSED' && !input.rootCause?.trim() && !row.root_cause) throw new Error('السبب الجذري مطلوب قبل إغلاق NCR.');
    const now = new Date().toISOString();
    this.ctx.db.run(
      `UPDATE manufacturing_ncrs SET status = COALESCE(?, status), root_cause = COALESCE(?, root_cause),
         five_whys_json = COALESCE(?, five_whys_json), containment = COALESCE(?, containment),
         disposition = COALESCE(?, disposition), capa_id = COALESCE(?, capa_id),
         closed_by = CASE WHEN ? = 'CLOSED' THEN ? ELSE closed_by END,
         closed_at = CASE WHEN ? = 'CLOSED' THEN ? ELSE closed_at END, updated_at = ? WHERE id = ?`,
      [input.status ?? null, input.rootCause?.trim() || null, input.fiveWhys ? JSON.stringify(input.fiveWhys) : null,
       input.containment?.trim() || null, input.disposition?.trim() || null, input.capaId || null,
       input.status ?? null, actor.id, input.status ?? null, now, now, id]);
    this.ctx.audit('تحديث NCR', id, { status: input.status ?? null });
    return this.getNcrs().find((n) => n.id === id)!;
  }

  private mapCapa(row: any): Capa {
    return {
      id: row.id, capaNumber: row.capa_number, ncrId: row.ncr_id, title: row.title, problem: row.problem,
      rootCause: row.root_cause, fiveWhys: parseWhys(row.five_whys_json), actionType: row.action_type,
      ownerUserId: row.owner_user_id, ownerName: row.owner_name, dueDate: row.due_date, status: row.status,
      correctiveAction: row.corrective_action, preventiveAction: row.preventive_action,
      effectivenessCheck: row.effectiveness_check, verifiedBy: row.verified_by, verifiedAt: row.verified_at,
      createdBy: row.created_by, createdAt: row.created_at, updatedAt: row.updated_at,
    };
  }

  public getCapas(status?: CapaStatus): Capa[] {
    this.ctx.requireAny(['manufacturing.view', 'manufacturing.quality.view']);
    return this.ctx.db.query<any>(
      `SELECT * FROM manufacturing_capas ${status ? 'WHERE status = ?' : ''} ORDER BY created_at DESC`,
      status ? [status] : []).map((r) => this.mapCapa(r));
  }

  public createCapa(input: CreateCapaDTO): Capa {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(['manufacturing.manage', 'manufacturing.quality.manage']);
    if (!input.title?.trim()) throw new Error('عنوان CAPA مطلوب.');
    if (input.ncrId && !this.ctx.db.query<any>('SELECT id FROM manufacturing_ncrs WHERE id = ?', [input.ncrId])[0]) throw new Error('NCR المرتبط غير موجود.');
    if (input.dueDate && !/^\d{4}-\d{2}-\d{2}$/.test(input.dueDate)) throw new Error('تاريخ الاستحقاق غير صالح.');
    const year = new Date().getFullYear();
    const count = Number(this.ctx.db.query<any>('SELECT COUNT(*) AS n FROM manufacturing_capas WHERE capa_number LIKE ?', [`CAPA-${year}-%`])[0]?.n) || 0;
    const id = newId('capa');
    const number = `CAPA-${year}-${String(count + 1).padStart(4, '0')}`;
    const now = new Date().toISOString();
    this.ctx.db.executeTransaction(() => {
      this.ctx.db.run(
        `INSERT INTO manufacturing_capas
          (id, capa_number, ncr_id, title, problem, root_cause, five_whys_json, action_type, owner_user_id, owner_name,
           due_date, status, corrective_action, preventive_action, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'OPEN', ?, ?, ?, ?, ?)`,
        [id, number, input.ncrId || null, input.title.trim(), input.problem?.trim() || null, input.rootCause?.trim() || null,
         input.fiveWhys ? JSON.stringify(input.fiveWhys) : null, input.actionType || 'CORRECTIVE',
         input.ownerUserId || null, input.ownerName?.trim() || null, input.dueDate || null,
         input.correctiveAction?.trim() || null, input.preventiveAction?.trim() || null, actor.id, now, now]);
      if (input.ncrId) this.ctx.db.run('UPDATE manufacturing_ncrs SET capa_id = ?, status = ? WHERE id = ?', [id, 'ACTION_PENDING', input.ncrId]);
    });
    this.ctx.audit('إنشاء CAPA', id, { number, ncrId: input.ncrId || null });
    return this.getCapas().find((c) => c.id === id)!;
  }

  public updateCapa(id: string, input: UpdateCapaDTO): Capa {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(['manufacturing.manage', 'manufacturing.quality.manage']);
    const row = this.ctx.db.query<any>('SELECT * FROM manufacturing_capas WHERE id = ?', [id])[0];
    if (!row) throw new Error('CAPA غير موجود.');
    if (input.status && !['OPEN', 'IN_PROGRESS', 'DONE', 'VERIFIED', 'CANCELLED'].includes(input.status)) throw new Error('حالة CAPA غير صالحة.');
    if (input.status === 'VERIFIED' && row.status !== 'DONE') throw new Error('لا يمكن توثيق CAPA قبل إنجازها.');
    const now = new Date().toISOString();
    this.ctx.db.run(
      `UPDATE manufacturing_capas SET status = COALESCE(?, status), root_cause = COALESCE(?, root_cause),
         five_whys_json = COALESCE(?, five_whys_json), corrective_action = COALESCE(?, corrective_action),
         preventive_action = COALESCE(?, preventive_action), effectiveness_check = COALESCE(?, effectiveness_check),
         due_date = COALESCE(?, due_date), owner_name = COALESCE(?, owner_name),
         verified_by = CASE WHEN ? = 'VERIFIED' THEN ? ELSE verified_by END,
         verified_at = CASE WHEN ? = 'VERIFIED' THEN ? ELSE verified_at END, updated_at = ? WHERE id = ?`,
      [input.status ?? null, input.rootCause?.trim() || null, input.fiveWhys ? JSON.stringify(input.fiveWhys) : null,
       input.correctiveAction?.trim() || null, input.preventiveAction?.trim() || null,
       input.effectivenessCheck?.trim() || null, input.dueDate || null, input.ownerName?.trim() || null,
       input.status ?? null, actor.id, input.status ?? null, now, now, id]);
    this.ctx.audit('تحديث CAPA', id, { status: input.status ?? null });
    return this.getCapas().find((c) => c.id === id)!;
  }

  // ── Certificates / calibration ──────────────────────────────────────────

  public issueCertificate(productionOrderId: string, notes?: string): QualityCertificate {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(['manufacturing.manage', 'manufacturing.quality.manage']);
    const order = this.orders.getOrderInternal(productionOrderId);
    if (!order) throw new Error('أمر الإنتاج غير موجود.');
    this.ctx.branchAccess.requireBranchAccess(order.branchId, actor);
    const release = this.canReleaseOrderToStock(productionOrderId);
    if (!release.allowed) throw new Error(`لا يمكن إصدار شهادة مطابقة: ${release.reasons.join(' ')}`);
    const year = new Date().getFullYear();
    const count = Number(this.ctx.db.query<any>('SELECT COUNT(*) AS n FROM manufacturing_quality_certificates WHERE certificate_number LIKE ?', [`COC-${year}-%`])[0]?.n) || 0;
    const id = newId('coc');
    const number = `COC-${year}-${String(count + 1).padStart(4, '0')}`;
    const batch = this.ctx.db.query<any>('SELECT id FROM product_batches WHERE production_order_id = ? ORDER BY created_at LIMIT 1', [productionOrderId])[0];
    this.ctx.db.run(
      `INSERT INTO manufacturing_quality_certificates
        (id, certificate_number, production_order_id, product_id, product_batch_id, conformity_statement, status, issued_by, issued_at, notes)
       VALUES (?, ?, ?, ?, ?, ?, 'ISSUED', ?, ?, ?)`,
      [id, number, productionOrderId, order.productId, batch?.id || null,
       'نشهد أن المنتج مطابق للمواصفات الفنية المعتمدة ومتطلبات الجودة المحددة.',
       actor.id, new Date().toISOString(), notes?.trim() || null]);
    this.ctx.audit('إصدار شهادة مطابقة', id, { number, productionOrderId });
    return this.getCertificates(productionOrderId).find((c) => c.id === id)!;
  }

  public getCertificates(productionOrderId?: string): QualityCertificate[] {
    this.ctx.requireAny(['manufacturing.view', 'manufacturing.quality.view']);
    return this.ctx.db.query<any>(
      `SELECT * FROM manufacturing_quality_certificates ${productionOrderId ? 'WHERE production_order_id = ?' : ''} ORDER BY issued_at DESC`,
      productionOrderId ? [productionOrderId] : []
    ).map((r) => ({
      id: r.id, certificateNumber: r.certificate_number, productionOrderId: r.production_order_id,
      productId: r.product_id, productBatchId: r.product_batch_id, conformityStatement: r.conformity_statement,
      status: r.status, issuedBy: r.issued_by, issuedAt: r.issued_at, fileUrl: r.file_url, notes: r.notes,
      revokedBy: r.revoked_by, revokedAt: r.revoked_at, revokeReason: r.revoke_reason,
    }));
  }

  public revokeCertificate(id: string, reason: string): QualityCertificate {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(['manufacturing.manage', 'manufacturing.quality.manage']);
    if (!reason?.trim()) throw new Error('سبب الإلغاء مطلوب.');
    const row = this.ctx.db.query<any>('SELECT * FROM manufacturing_quality_certificates WHERE id = ?', [id])[0];
    if (!row) throw new Error('الشهادة غير موجودة.');
    if (row.status === 'REVOKED') throw new Error('الشهادة ملغاة بالفعل.');
    this.ctx.db.run(
      `UPDATE manufacturing_quality_certificates SET status='REVOKED', revoked_by=?, revoked_at=?, revoke_reason=? WHERE id=?`,
      [actor.id, new Date().toISOString(), reason.trim(), id]);
    this.ctx.audit('إلغاء شهادة مطابقة', id, { reason: reason.trim() });
    return this.getCertificates(row.production_order_id).find((c) => c.id === id)!;
  }

  public getCalibrationRecords(dueWithinDays?: number): CalibrationRecord[] {
    this.ctx.requireAny(['manufacturing.view', 'manufacturing.quality.view']);
    const params: any[] = [];
    let clause = '';
    if (dueWithinDays != null) {
      const limit = new Date(Date.now() + dueWithinDays * 86400000).toISOString().slice(0, 10);
      clause = 'WHERE next_due_at IS NOT NULL AND next_due_at <= ?';
      params.push(limit);
    }
    return this.ctx.db.query<any>(
      `SELECT * FROM manufacturing_calibration_records ${clause} ORDER BY next_due_at, instrument_code`, params
    ).map((r) => ({
      id: r.id, instrumentCode: r.instrument_code, instrumentName: r.instrument_name, serialNumber: r.serial_number,
      workCenterId: r.work_center_id, lastCalibrationAt: r.last_calibration_at, nextDueAt: r.next_due_at,
      result: r.result, certificateRef: r.certificate_ref, performedBy: r.performed_by, status: r.status,
      notes: r.notes, branchId: r.branch_id, createdBy: r.created_by, createdAt: r.created_at,
    }));
  }

  public saveCalibrationRecord(input: SaveCalibrationDTO): CalibrationRecord {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(['manufacturing.manage', 'manufacturing.quality.manage']);
    if (!input.instrumentCode?.trim() || !input.instrumentName?.trim()) throw new Error('كود واسم جهاز القياس مطلوبان.');
    if (input.nextDueAt && input.lastCalibrationAt && input.nextDueAt < input.lastCalibrationAt) throw new Error('تاريخ الاستحقاق قبل تاريخ المعايرة.');
    if (input.result && !['PASS', 'FAIL', 'CONDITIONAL'].includes(input.result)) throw new Error('نتيجة المعايرة غير صالحة.');
    const existing = input.id ? this.ctx.db.query<any>('SELECT * FROM manufacturing_calibration_records WHERE id = ?', [input.id])[0] : null;
    if (input.id && !existing) throw new Error('سجل المعايرة غير موجود.');
    const id = input.id || newId('mcal');
    if (existing) {
      this.ctx.db.run(
        `UPDATE manufacturing_calibration_records SET instrument_code=?, instrument_name=?, serial_number=?, work_center_id=?,
           last_calibration_at=?, next_due_at=?, result=?, certificate_ref=?, performed_by=?, status=?, notes=? WHERE id=?`,
        [input.instrumentCode.trim(), input.instrumentName.trim(), input.serialNumber?.trim() || null, input.workCenterId || null,
         input.lastCalibrationAt || null, input.nextDueAt || null, input.result || 'PASS', input.certificateRef?.trim() || null,
         input.performedBy?.trim() || null, input.status || 'ACTIVE', input.notes?.trim() || null, id]);
    } else {
      const branchId = this.ctx.branchAccess.getCurrentBranchId(actor) || this.ctx.branchAccess.getDefaultAccessibleBranchId(actor);
      this.ctx.db.run(
        `INSERT INTO manufacturing_calibration_records
          (id, instrument_code, instrument_name, serial_number, work_center_id, last_calibration_at, next_due_at, result,
           certificate_ref, performed_by, status, notes, branch_id, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, input.instrumentCode.trim(), input.instrumentName.trim(), input.serialNumber?.trim() || null, input.workCenterId || null,
         input.lastCalibrationAt || null, input.nextDueAt || null, input.result || 'PASS', input.certificateRef?.trim() || null,
         input.performedBy?.trim() || null, input.status || 'ACTIVE', input.notes?.trim() || null, branchId, actor.id, new Date().toISOString()]);
    }
    this.ctx.audit('حفظ معايرة جهاز قياس', id, { instrumentCode: input.instrumentCode, result: input.result });
    return this.getCalibrationRecords().find((r) => r.id === id)!;
  }

  // ── Supplier quality / COPQ / performance / holds ──────────────────────

  public getSupplierQualityScorecard(supplierId?: string): SupplierQualityScore[] {
    this.ctx.requireAny(['manufacturing.view', 'manufacturing.quality.view']);
    const suppliers = this.ctx.db.query<any>(
      `SELECT id, name FROM suppliers ${supplierId ? 'WHERE id = ?' : ''} ORDER BY name`, supplierId ? [supplierId] : []);
    return suppliers.map((supplier) => {
      const lots = this.ctx.db.query<any>(
        `SELECT COUNT(*) AS received,
                SUM(CASE WHEN i.quality_verdict IN ('DEFECT','REJECT') THEN 1 ELSE 0 END) AS rejected
         FROM goods_receipt_note_items i JOIN goods_receipt_notes g ON g.id = i.grn_id
         WHERE g.supplier_id = ?`, [supplier.id])[0];
      const received = Number(lots?.received) || 0;
      const rejected = Number(lots?.rejected) || 0;
      const ncrs = Number(this.ctx.db.query<any>(
        `SELECT COUNT(*) AS n FROM manufacturing_ncrs n
         JOIN production_orders o ON o.id = n.production_order_id
         WHERE o.branch_id IN (SELECT branch_id FROM suppliers WHERE id = ?)`, [supplier.id])[0]?.n) || 0;
      const openNcrs = Number(this.ctx.db.query<any>(
        `SELECT COUNT(*) AS n FROM manufacturing_ncrs WHERE status NOT IN ('CLOSED','REJECTED')`)[0]?.n) || 0;
      const incomingQualityRate = received > 0 ? round2(((received - rejected) / received) * 100) : null;
      const score = Math.max(0, Math.min(100, round2((incomingQualityRate ?? 70) - ncrs * 5)));
      return {
        supplierId: supplier.id, supplierName: supplier.name, lotsReceived: received, lotsRejected: rejected,
        incomingQualityRate, ncrs, openNcrs, score,
        rating: score >= 85 ? 'APPROVED' : score >= 60 ? 'CONDITIONAL' : 'BLOCKED',
      };
    });
  }

  public getCostOfPoorQuality(siteId?: string): CostOfPoorQuality {
    this.ctx.requireAny(['manufacturing.view', 'manufacturing.quality.view']);
    const scrap = this.getScrapReworkReport(siteId);
    const ncrCount = Number(this.ctx.db.query<any>('SELECT COUNT(*) AS n FROM manufacturing_ncrs')[0]?.n) || 0;
    const openNcrCount = Number(this.ctx.db.query<any>(`SELECT COUNT(*) AS n FROM manufacturing_ncrs WHERE status NOT IN ('CLOSED','REJECTED')`)[0]?.n) || 0;
    const capaOpen = Number(this.ctx.db.query<any>(`SELECT COUNT(*) AS n FROM manufacturing_capas WHERE status NOT IN ('VERIFIED','CANCELLED')`)[0]?.n) || 0;
    const calibrationOverdue = Number(this.ctx.db.query<any>(
      `SELECT COUNT(*) AS n FROM manufacturing_calibration_records WHERE status = 'ACTIVE' AND next_due_at IS NOT NULL AND next_due_at < ?`,
      [new Date().toISOString().slice(0, 10)])[0]?.n) || 0;
    const direct = this.ctx.db.query<any>(
      `SELECT COALESCE(SUM(scrap_cost), 0) AS scrapCost, COALESCE(SUM(rework_cost), 0) AS reworkCost
       FROM manufacturing_quality_checks`)[0];
    const directScrap = Number(direct?.scrapCost) || 0;
    const directRework = Number(direct?.reworkCost) || 0;
    return {
      scrapQty: scrap.totals.scrapQty, scrapCost: round2(scrap.totals.scrapCost + directScrap),
      reworkQty: scrap.totals.reworkQty, reworkValue: round2(scrap.totals.reworkValue + directRework),
      returnQty: scrap.totals.returnQty, ncrCount, openNcrCount, capaOpen, calibrationOverdue,
      totalCost: round2(scrap.totals.scrapCost + scrap.totals.reworkValue + directScrap + directRework),
    };
  }

  public getQualityPerformance(siteId?: string): QualityPerformanceRow[] {
    const actor = this.ctx.requireAny(['manufacturing.view', 'manufacturing.quality.view']);
    const scope = this.ctx.branchAccess.sqlScope('q.branch_id', undefined, actor);
    const site = this.ctx.siteScope(siteId, 'q');
    const rows = this.ctx.db.query<any>(
      `SELECT q.id, q.result, COALESCE(q.quantity_rejected, 0) AS rejected, q.disposition, q.disposition_qty AS dispositionQty,
              po.product_id AS productId, p.name AS productName, po.site_id AS siteId, s.name AS siteName,
              wc.production_line_id AS lineId, pl.name AS lineName
       FROM manufacturing_quality_checks q
       JOIN production_orders po ON po.id = q.production_order_id
       JOIN products p ON p.id = po.product_id
       LEFT JOIN sites s ON s.id = po.site_id
       LEFT JOIN work_centers wc ON wc.id = (SELECT work_center_id FROM production_order_operations WHERE order_id = po.id LIMIT 1)
       LEFT JOIN production_lines pl ON pl.id = wc.production_line_id
       WHERE ${scope.clause}${site ? ` AND ${site.clause}` : ''}`,
      [...scope.params, ...(site?.params ?? [])]);
    const groups = new Map<string, QualityPerformanceRow>();
    const add = (scopeKey: 'SITE' | 'LINE' | 'PRODUCT', id: string | null, name: string, row: any) => {
      const key = `${scopeKey}|${id || ''}`;
      const current = groups.get(key) || { scope: scopeKey, id, name, checks: 0, passed: 0, failed: 0, pending: 0, rejectionQty: 0, passRate: null, scrapCost: 0 };
      current.checks += 1;
      if (row.result === 'PASS') current.passed += 1;
      else if (row.result === 'FAIL') current.failed += 1;
      else if (row.result === 'PENDING') current.pending += 1;
      current.rejectionQty = round2(current.rejectionQty + (Number(row.rejected) || 0));
      if (row.disposition === 'SCRAP') current.scrapCost = round2(current.scrapCost + (Number(row.dispositionQty) || 0));
      groups.set(key, current);
    };
    for (const row of rows) {
      add('SITE', row.siteId, row.siteName || 'غير محدد', row);
      add('LINE', row.lineId, row.lineName || 'غير محدد', row);
      add('PRODUCT', row.productId, row.productName, row);
    }
    return [...groups.values()].map((row) => ({
      ...row,
      passRate: row.passed + row.failed > 0 ? round2((row.passed / (row.passed + row.failed)) * 100) : null,
    })).sort((a, b) => a.scope.localeCompare(b.scope) || (b.checks - a.checks));
  }

  public getQcHolds(productionOrderId?: string): Array<{
    id: string; productionOrderId: string; productId: string; productName: string; quantityM2: number;
    status: string; createdAt: string;
  }> {
    this.ctx.requireAny(['manufacturing.view', 'manufacturing.quality.view']);
    const conditions = ['h.status = ?'];
    const params: any[] = ['HELD'];
    if (productionOrderId) { conditions.push('h.production_order_id = ?'); params.push(productionOrderId); }
    return this.ctx.db.query<any>(
      `SELECT h.id, h.production_order_id AS productionOrderId, h.product_id AS productId,
              p.name AS productName, h.quantity_m2 AS quantityM2, h.status, h.created_at AS createdAt
       FROM production_qc_holds h LEFT JOIN products p ON p.id = h.product_id
       WHERE ${conditions.join(' AND ')} ORDER BY h.created_at DESC`, params);
  }

  /**
   * Gate used before finished goods may become sellable: an open mandatory
   * inspection, an unreleased QC hold, or an open NCR blocks release.
   */
  public canReleaseOrderToStock(productionOrderId: string): { allowed: boolean; reasons: string[] } {
    const reasons: string[] = [];
    const openChecks = Number(this.ctx.db.query<any>(
      `SELECT COUNT(*) AS n FROM manufacturing_quality_checks
       WHERE production_order_id = ? AND result = 'PENDING'`, [productionOrderId])[0]?.n) || 0;
    if (openChecks > 0) reasons.push(`${openChecks} فحص جودة إلزامي مفتوح.`);
    const held = Number(this.ctx.db.query<any>(
      `SELECT COUNT(*) AS n FROM production_qc_holds WHERE production_order_id = ? AND status = 'HELD'`,
      [productionOrderId])[0]?.n) || 0;
    if (held > 0) reasons.push(`${held} حجز جودة غير مصرح بتحريره.`);
    const openNcr = Number(this.ctx.db.query<any>(
      `SELECT COUNT(*) AS n FROM manufacturing_ncrs WHERE production_order_id = ? AND status NOT IN ('CLOSED','REJECTED')`,
      [productionOrderId])[0]?.n) || 0;
    if (openNcr > 0) reasons.push(`${openNcr} عدم مطابقة (NCR) مفتوحة.`);
    const failed = Number(this.ctx.db.query<any>(
      `SELECT COUNT(*) AS n FROM manufacturing_quality_checks WHERE production_order_id = ? AND result = 'FAIL' AND disposition = 'NONE'`,
      [productionOrderId])[0]?.n) || 0;
    if (failed > 0) reasons.push(`${failed} فحص فاشل بلا قرار معالجة.`);
    return { allowed: reasons.length === 0, reasons };
  }

  // ── Scrap approval / Pareto / rates / early warnings / rework follow-up ──

  /** Dual-control approval of a scrap (إعدام) decision; the approver must differ from the inspector. */
  public approveScrapDisposition(qualityCheckId: string, notes?: string): QualityCheck {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAction(MFG_PERM.approveScrap);
    const row = this.ctx.db.query<any>('SELECT * FROM manufacturing_quality_checks WHERE id = ?', [qualityCheckId])[0];
    if (!row) throw new Error('سجل فحص الجودة غير موجود.');
    if (row.branch_id) this.ctx.branchAccess.requireBranchAccess(row.branch_id, actor);
    if (row.disposition !== 'SCRAP') throw new Error('الاعتماد المزدوج مطلوب لقرار الإتلاف فقط.');
    if (row.scrap_approved_at) throw new Error('قرار الإتلاف معتمد بالفعل.');
    if (row.inspector_id && row.inspector_id === actor.id) {
      throw new Error('لا يمكن أن يعتمد الإتلاف نفس من سجّل الفحص/القرار (فصل المهام).');
    }
    this.ctx.enforceSod({
      recordType: MFG_SOD.scrapApprove.recordType,
      recordId: qualityCheckId,
      duty: MFG_SOD.scrapApprove.duty,
      priors: [{ duty: MFG_SOD.scrapRecord.duty, userId: row.inspector_id }],
      overrideReason: notes?.trim() || undefined,
    });
    const now = new Date().toISOString();
    this.ctx.db.run(
      `UPDATE manufacturing_quality_checks SET scrap_approved_by = ?, scrap_approved_at = ?,
         notes = CASE WHEN ? IS NULL THEN notes ELSE COALESCE(notes, '') || ? END WHERE id = ?`,
      [actor.id, now, notes?.trim() || null, notes?.trim() ? ` | اعتماد إتلاف: ${notes.trim()}` : '', qualityCheckId]);
    this.ctx.audit('اعتماد قرار إتلاف', qualityCheckId, { notes: notes?.trim() || null }, {
      entityType: 'QUALITY_CHECK',
      siteId: row.site_id ?? null,
      before: { disposition: row.disposition, scrapApprovedAt: row.scrap_approved_at ?? null },
      after: { disposition: row.disposition, scrapApprovedBy: actor.id, scrapApprovedAt: now },
      reason: notes?.trim() || undefined,
    });
    return this.getQualityCheck(qualityCheckId);
  }

  /** Defect-reason Pareto for scrap/rework quantities and their allocated cost. */
  public getScrapPareto(siteId?: string): ScrapParetoRow[] {
    const actor = this.ctx.requireAny(['manufacturing.view', 'manufacturing.quality.view', 'manufacturing.orders.view']);
    const scope = this.ctx.branchAccess.sqlScope('q.branch_id', undefined, actor);
    const site = this.ctx.siteScope(siteId, 'q');
    const rows = this.ctx.db.query<any>(
      `SELECT q.id AS checkId, q.disposition, COALESCE(q.scrap_cost, 0) AS scrapCost, COALESCE(q.rework_cost, 0) AS reworkCost,
              d.defect_code_id AS defectCodeId, dc.code AS defectCode, dc.name AS defectName, d.quantity
       FROM manufacturing_quality_checks q
       JOIN manufacturing_quality_check_defects d ON d.quality_check_id = q.id
       LEFT JOIN manufacturing_defect_codes dc ON dc.id = d.defect_code_id
       WHERE ${scope.clause}${site ? ` AND ${site.clause}` : ''}`,
      [...scope.params, ...(site?.params ?? [])]);
    const checkTotals = new Map<string, number>();
    for (const row of rows) checkTotals.set(row.checkId, (checkTotals.get(row.checkId) || 0) + (Number(row.quantity) || 0));
    const groups = new Map<string, ScrapParetoRow & { checkIds: Set<string> }>();
    for (const row of rows) {
      const key = row.defectCodeId || row.defectName || 'unknown';
      const current = groups.get(key) || {
        defectCodeId: row.defectCodeId ?? null, defectCode: row.defectCode ?? null, defectName: row.defectName || 'بدون سبب',
        scrapQty: 0, reworkQty: 0, totalQty: 0, scrapCost: 0, events: 0, percent: 0, cumulativePercent: 0, checkIds: new Set<string>(),
      };
      const qty = Number(row.quantity) || 0;
      const share = checkTotals.get(row.checkId) ? qty / checkTotals.get(row.checkId)! : 0;
      if (row.disposition === 'SCRAP') current.scrapQty += qty;
      if (row.disposition === 'REWORK') current.reworkQty += qty;
      current.totalQty += qty;
      current.scrapCost += share * (Number(row.scrapCost) + Number(row.reworkCost));
      current.checkIds.add(row.checkId);
      groups.set(key, current);
    }
    const list = [...groups.values()].map((g) => ({ ...g, events: g.checkIds.size, scrapQty: round2(g.scrapQty), reworkQty: round2(g.reworkQty), totalQty: round2(g.totalQty), scrapCost: round2(g.scrapCost) }));
    const total = list.reduce((sum, r) => sum + r.totalQty, 0) || 1;
    let cumulative = 0;
    return list.sort((a, b) => b.totalQty - a.totalQty).map((row) => {
      cumulative += row.totalQty;
      return { ...row, percent: round2((row.totalQty / total) * 100), cumulativePercent: round2((cumulative / total) * 100) };
    });
  }

  /** Scrap/rework rate and cost per site, line, product and operation. */
  public getScrapRateByScope(siteId?: string): ScrapRateRow[] {
    const actor = this.ctx.requireAny(['manufacturing.view', 'manufacturing.quality.view', 'manufacturing.orders.view']);
    const scope = this.ctx.branchAccess.sqlScope('q.branch_id', undefined, actor);
    const site = this.ctx.siteScope(siteId, 'q');
    const rows = this.ctx.db.query<any>(
      `SELECT q.quantity_inspected AS inspected, q.quantity_rejected AS rejected, q.disposition, q.disposition_qty AS dispositionQty,
              COALESCE(q.scrap_cost, 0) AS scrapCost, COALESCE(q.rework_cost, 0) AS reworkCost,
              po.site_id AS siteId, s.name AS siteName, po.product_id AS productId, p.name AS productName,
              wc.production_line_id AS lineId, pl.name AS lineName, q.operation_id AS operationId, op.operation_name AS operationName
       FROM manufacturing_quality_checks q
       JOIN production_orders po ON po.id = q.production_order_id
       JOIN products p ON p.id = po.product_id
       LEFT JOIN sites s ON s.id = po.site_id
       LEFT JOIN production_order_operations op ON op.id = q.operation_id
       LEFT JOIN work_centers wc ON wc.id = op.work_center_id
       LEFT JOIN production_lines pl ON pl.id = wc.production_line_id
       WHERE ${scope.clause}${site ? ` AND ${site.clause}` : ''}`,
      [...scope.params, ...(site?.params ?? [])]);
    const groups = new Map<string, ScrapRateRow>();
    const add = (scopeKey: ScrapRateRow['scope'], id: string | null, name: string, row: any) => {
      const key = `${scopeKey}|${id || ''}`;
      const current = groups.get(key) || { scope: scopeKey, id, name, inspectedQty: 0, rejectedQty: 0, scrapQty: 0, reworkQty: 0, scrapPercent: 0, scrapCost: 0, reworkCost: 0 };
      current.inspectedQty += Number(row.inspected) || 0;
      current.rejectedQty += Number(row.rejected) || 0;
      current.scrapCost += Number(row.scrapCost) || 0;
      current.reworkCost += Number(row.reworkCost) || 0;
      if (row.disposition === 'SCRAP') current.scrapQty += Number(row.dispositionQty) || 0;
      if (row.disposition === 'REWORK') current.reworkQty += Number(row.dispositionQty) || 0;
      groups.set(key, current);
    };
    for (const row of rows) {
      add('SITE', row.siteId, row.siteName || 'غير محدد', row);
      add('LINE', row.lineId, row.lineName || 'غير محدد', row);
      add('PRODUCT', row.productId, row.productName, row);
      add('OPERATION', row.operationId, row.operationName || 'غير محددة', row);
    }
    return [...groups.values()].map((row) => {
      const denom = row.inspectedQty > 0 ? row.inspectedQty : row.rejectedQty;
      return {
        ...row,
        inspectedQty: round2(row.inspectedQty), rejectedQty: round2(row.rejectedQty),
        scrapQty: round2(row.scrapQty), reworkQty: round2(row.reworkQty),
        scrapCost: round2(row.scrapCost), reworkCost: round2(row.reworkCost),
        scrapPercent: denom > 0 ? round2((row.scrapQty / denom) * 100) : 0,
      };
    }).sort((a, b) => b.scrapPercent - a.scrapPercent);
  }

  public getRecurringScrapCauses(minEvents = 3, siteId?: string): ScrapParetoRow[] {
    return this.getScrapPareto(siteId).filter((row) => row.events >= Math.max(2, minEvents));
  }

  public getScrapThresholds(): ScrapThreshold[] {
    const actor = this.ctx.requireAny(['manufacturing.view', 'manufacturing.quality.view']);
    const scope = this.ctx.branchAccess.sqlScope('t.branch_id', undefined, actor);
    return this.ctx.db.query<any>(
      `SELECT * FROM manufacturing_scrap_thresholds t WHERE (t.branch_id IS NULL OR ${scope.clause}) ORDER BY t.scope_type, t.created_at DESC`,
      scope.params
    ).map((r) => ({
      id: r.id, scopeType: r.scope_type, scopeId: r.scope_id,
      maxScrapPercent: r.max_scrap_percent == null ? null : Number(r.max_scrap_percent),
      maxCost: r.max_cost == null ? null : Number(r.max_cost), periodDays: Number(r.period_days) || 30,
      isActive: Number(r.is_active) === 1, notes: r.notes, branchId: r.branch_id,
      createdBy: r.created_by, createdAt: r.created_at, updatedAt: r.updated_at,
    }));
  }

  public saveScrapThreshold(input: SaveScrapThresholdDTO): ScrapThreshold {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(['manufacturing.manage', 'manufacturing.quality.manage']);
    if (!['PRODUCT', 'OPERATION', 'LINE'].includes(input.scopeType)) throw new Error('نطاق حد الهالك غير صالح.');
    if (input.maxScrapPercent != null && (!Number.isFinite(input.maxScrapPercent) || input.maxScrapPercent < 0)) throw new Error('حد نسبة الهالك غير صالح.');
    if (input.maxCost != null && (!Number.isFinite(input.maxCost) || input.maxCost < 0)) throw new Error('حد تكلفة الهالك غير صالح.');
    if (input.maxScrapPercent == null && input.maxCost == null) throw new Error('حدد نسبة أو تكلفة للإنذار.');
    if (input.scopeId) {
      const table = input.scopeType === 'PRODUCT' ? 'products' : input.scopeType === 'LINE' ? 'production_lines' : 'production_order_operations';
      if (!this.ctx.db.query<any>(`SELECT id FROM ${table} WHERE id = ?`, [input.scopeId])[0]) throw new Error('النطاق المحدد للإنذار غير موجود.');
    }
    const existing = input.id
      ? this.ctx.db.query<any>('SELECT * FROM manufacturing_scrap_thresholds WHERE id = ?', [input.id])[0]
      : this.ctx.db.query<any>('SELECT * FROM manufacturing_scrap_thresholds WHERE scope_type = ? AND COALESCE(scope_id, \'\') = ?', [input.scopeType, input.scopeId || ''])[0];
    const id = existing?.id || input.id || newId('mst');
    const branchId = existing?.branch_id ?? (this.ctx.branchAccess.getCurrentBranchId(actor) || this.ctx.branchAccess.getDefaultAccessibleBranchId(actor));
    const now = new Date().toISOString();
    if (existing) {
      this.ctx.db.run(
        `UPDATE manufacturing_scrap_thresholds SET max_scrap_percent = ?, max_cost = ?, period_days = ?, is_active = ?, notes = ?, updated_at = ? WHERE id = ?`,
        [input.maxScrapPercent ?? null, input.maxCost ?? null, input.periodDays ?? 30, input.isActive === false ? 0 : 1, input.notes?.trim() || null, now, id]);
    } else {
      this.ctx.db.run(
        `INSERT INTO manufacturing_scrap_thresholds
          (id, scope_type, scope_id, max_scrap_percent, max_cost, period_days, is_active, notes, branch_id, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, input.scopeType, input.scopeId || null, input.maxScrapPercent ?? null, input.maxCost ?? null,
         input.periodDays ?? 30, input.isActive === false ? 0 : 1, input.notes?.trim() || null, branchId, actor.id, now, now]);
    }
    this.ctx.audit('حفظ حد إنذار الهالك', id, { scopeType: input.scopeType, scopeId: input.scopeId || null });
    return this.getScrapThresholds().find((t) => t.id === id)!;
  }

  public deleteScrapThreshold(id: string): void {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(['manufacturing.manage', 'manufacturing.quality.manage']);
    const row = this.ctx.db.query<any>('SELECT * FROM manufacturing_scrap_thresholds WHERE id = ?', [id])[0];
    if (!row) throw new Error('حد الإنذار غير موجود.');
    if (row.branch_id) this.ctx.branchAccess.requireBranchAccess(row.branch_id, actor);
    this.ctx.db.run('DELETE FROM manufacturing_scrap_thresholds WHERE id = ?', [id]);
    this.ctx.audit('حذف حد إنذار الهالك', id, null);
  }

  /** Early warning when a product/operation/line exceeds its configured scrap rate or cost. */
  public getScrapEarlyWarnings(siteId?: string): ScrapEarlyWarning[] {
    const thresholds = this.getScrapThresholds().filter((t) => t.isActive);
    if (thresholds.length === 0) return [];
    const rates = this.getScrapRateByScope(siteId);
    const warnings: ScrapEarlyWarning[] = [];
    for (const threshold of thresholds) {
      const row = rates.find((r) => r.scope === threshold.scopeType && (r.id || '') === (threshold.scopeId || ''));
      if (!row) continue;
      const overPercent = threshold.maxScrapPercent != null && row.scrapPercent > threshold.maxScrapPercent;
      const overCost = threshold.maxCost != null && row.scrapCost + row.reworkCost > threshold.maxCost;
      if (!overPercent && !overCost) continue;
      const critical = (threshold.maxScrapPercent != null && row.scrapPercent >= threshold.maxScrapPercent * 1.5)
        || (threshold.maxCost != null && row.scrapCost + row.reworkCost >= threshold.maxCost * 1.5);
      warnings.push({
        scopeType: threshold.scopeType, scopeId: threshold.scopeId, scopeName: row.name,
        scrapPercent: row.scrapPercent, thresholdPercent: threshold.maxScrapPercent,
        cost: round2(row.scrapCost + row.reworkCost), thresholdCost: threshold.maxCost,
        severity: critical ? 'CRITICAL' : 'WARNING',
        message: `تجاوز حد الهالك في ${row.name}: ${row.scrapPercent}% (الحد ${threshold.maxScrapPercent ?? '—'}%) وتكلفة ${round2(row.scrapCost + row.reworkCost)} (الحد ${threshold.maxCost ?? '—'}).`,
      });
    }
    return warnings.sort((a, b) => (a.severity === b.severity ? b.scrapPercent - a.scrapPercent : a.severity === 'CRITICAL' ? -1 : 1));
  }

  public linkScrapToCapa(qualityCheckId: string, capaId: string | null): QualityCheck {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(['manufacturing.manage', 'manufacturing.quality.manage']);
    const row = this.ctx.db.query<any>('SELECT * FROM manufacturing_quality_checks WHERE id = ?', [qualityCheckId])[0];
    if (!row) throw new Error('سجل فحص الجودة غير موجود.');
    if (row.branch_id) this.ctx.branchAccess.requireBranchAccess(row.branch_id, actor);
    if (capaId && !this.ctx.db.query<any>('SELECT id FROM manufacturing_capas WHERE id = ?', [capaId])[0]) throw new Error('CAPA غير موجود.');
    this.ctx.db.run('UPDATE manufacturing_quality_checks SET capa_id = ? WHERE id = ?', [capaId, qualityCheckId]);
    this.ctx.audit('ربط هالك بـCAPA', qualityCheckId, { capaId });
    return this.getQualityCheck(qualityCheckId);
  }

  public getReworkFollowups(qualityCheckId?: string): ReworkFollowup[] {
    const actor = this.ctx.requireAny(['manufacturing.view', 'manufacturing.quality.view']);
    const scope = this.ctx.branchAccess.sqlScope('q.branch_id', undefined, actor);
    const conditions = [scope.clause];
    const params: any[] = [...scope.params];
    if (qualityCheckId) { conditions.push('f.quality_check_id = ?'); params.push(qualityCheckId); }
    return this.ctx.db.query<any>(
      `SELECT f.id, f.quality_check_id AS qualityCheckId, f.rework_order_id AS reworkOrderId,
              f.status, f.result_qty AS resultQty, f.notes, f.verified_by AS verifiedBy, f.verified_at AS verifiedAt,
              f.created_by AS createdBy, f.created_at AS createdAt
       FROM manufacturing_rework_followups f
       JOIN manufacturing_quality_checks q ON q.id = f.quality_check_id
       WHERE ${conditions.join(' AND ')} ORDER BY f.created_at DESC`, params
    ).map((r) => ({ ...r, resultQty: r.resultQty == null ? null : Number(r.resultQty) }));
  }

  public saveReworkFollowup(input: SaveReworkFollowupDTO): ReworkFollowup {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(['manufacturing.manage', 'manufacturing.quality.manage']);
    const checkId = input.qualityCheckId || (input.id ? this.ctx.db.query<any>('SELECT quality_check_id AS checkId FROM manufacturing_rework_followups WHERE id = ?', [input.id])[0]?.checkId : null);
    if (!checkId) throw new Error('فحص الجودة المرتبط مطلوب.');
    const check = this.ctx.db.query<any>('SELECT * FROM manufacturing_quality_checks WHERE id = ?', [checkId])[0];
    if (!check) throw new Error('سجل فحص الجودة غير موجود.');
    if (check.branch_id) this.ctx.branchAccess.requireBranchAccess(check.branch_id, actor);
    const status = input.status ?? 'PENDING';
    if (!['PENDING', 'PASSED', 'FAILED', 'SCRAPPED', 'CANCELLED'].includes(status)) throw new Error('حالة متابعة إعادة التشغيل غير صالحة.');
    if (input.resultQty != null && (!Number.isFinite(input.resultQty) || input.resultQty < 0)) throw new Error('كمية النتيجة غير صالحة.');
    if (input.reworkOrderId && !this.ctx.db.query<any>('SELECT id FROM production_orders WHERE id = ?', [input.reworkOrderId])[0]) throw new Error('أمر إعادة التشغيل غير موجود.');
    const id = input.id || newId('rwf');
    const now = new Date().toISOString();
    this.ctx.db.executeTransaction(() => {
      if (input.id) {
        this.ctx.db.run(
          `UPDATE manufacturing_rework_followups SET status = ?, result_qty = ?, notes = ?,
             verified_by = CASE WHEN ? = 'PASSED' THEN ? ELSE verified_by END,
             verified_at = CASE WHEN ? = 'PASSED' THEN ? ELSE verified_at END WHERE id = ?`,
          [status, input.resultQty ?? null, input.notes?.trim() || null, status, actor.id, status, now, id]);
      } else {
        this.ctx.db.run(
          `INSERT INTO manufacturing_rework_followups
            (id, quality_check_id, rework_order_id, status, result_qty, notes, created_by, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [id, checkId, input.reworkOrderId || null, status, input.resultQty ?? null, input.notes?.trim() || null, actor.id, now]);
      }
      this.ctx.db.run('UPDATE manufacturing_quality_checks SET rework_followup_status = ?, rework_followup_notes = ? WHERE id = ?',
        [status, input.notes?.trim() || null, checkId]);
    });
    this.ctx.audit('حفظ متابعة إعادة تشغيل', id, { checkId, status });
    return this.getReworkFollowups(checkId).find((r) => r.id === id)!;
  }
}
