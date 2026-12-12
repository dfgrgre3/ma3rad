import { v4 as uuidv4 } from 'uuid';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { BranchAccessService } from '../auth/BranchAccessService';
import { ModuleRegistryService } from '../config/ModuleRegistryService';
import { PermissionService } from '../auth/PermissionService';
import { writeAuditLog } from '../security/auditWriter';

const id = (prefix: string) => `${prefix}_${uuidv4().replace(/-/g, '').slice(0, 12)}`;

export interface SanitationLog {
  id: string; area: string; equipment: string | null; task: string; result: 'PASS' | 'FAIL';
  correctiveAction: string | null; notes: string | null; recordedAt: string;
}
export interface WaterQualityLog {
  id: string; source: string; sampleType: 'WATER' | 'ICE'; chlorine: number | null; ph: number | null;
  turbidity: number | null; passed: boolean; correctiveAction: string | null; notes: string | null; recordedAt: string;
}
export interface ReceivingLog {
  id: string; supplierName: string | null; itemName: string; lotNumber: string | null; quantity: number;
  temperature: number | null; condition: 'ACCEPTED' | 'REJECTED' | 'QUARANTINE'; rejectionReason: string | null;
  notes: string | null; recordedAt: string;
}
export interface FoodSafetyIncident {
  id: string; incidentType: string; severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL'; description: string;
  affectedLot: string | null; affectedItem: string | null; actionTaken: string | null;
  status: 'OPEN' | 'INVESTIGATING' | 'CLOSED'; closedAt: string | null; recordedAt: string;
}
export interface FoodSafetyReview {
  id: string; title: string; findings: string | null; recommendations: string | null; reviewerName: string | null;
  status: 'DRAFT' | 'COMPLETED'; completedAt: string | null; recordedAt: string;
}
export interface Equipment {
  id: string; name: string; equipmentType: string; location: string | null; serialNumber: string | null;
  model: string | null; status: 'ACTIVE' | 'INACTIVE' | 'REPAIR' | 'DISPOSED'; purchasedAt: string | null; notes: string | null;
}
export interface Calibration {
  id: string; equipmentId: string; dueDate: string | null; performedAt: string | null; result: 'PASS' | 'FAIL';
  nextDueDate: string | null; performedBy: string | null; notes: string | null; recordedAt: string;
}
export interface MaintenanceContract {
  id: string; vendorName: string; equipmentId: string | null; startDate: string; endDate: string;
  amount: number; currency: string; status: 'ACTIVE' | 'EXPIRED' | 'CANCELLED'; notes: string | null;
}
export interface SparePart {
  id: string; name: string; sku: string | null; quantity: number; minQuantity: number; unit: string;
  location: string | null; notes: string | null;
}

/** Extended food-safety and specialised restaurant equipment maintenance records. */
export class RestaurantFoodSafetyService {
  private db = DatabaseManager.getInstance();
  private branchAccess = new BranchAccessService();

  private requirePermission(permission: string) {
    ModuleRegistryService.assertModuleEnabled('restaurant');
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, permission);
    return actor;
  }

  private audit(actor: { id: string; fullName: string }, action: string, recordId: string, newValues: object): void {
    writeAuditLog({ userId: actor.id, userName: actor.fullName, action, module: 'RESTAURANT', recordId, newValues: JSON.stringify(newValues), source: 'RESTAURANT' });
  }

  private scope(alias = 'branch_id'): { clause: string; params: unknown[] } {
    return this.branchAccess.sqlScope(alias, undefined, this.requirePermission('restaurant.view'));
  }

  // ── Sanitation ─────────────────────────────────────────────────────────────
  public getSanitationLogs(limit = 100): SanitationLog[] {
    const s = this.scope();
    return this.db.query<any>(
      `SELECT id, area, equipment, task, result, corrective_action AS correctiveAction, notes, recorded_at AS recordedAt
       FROM restaurant_sanitation_logs WHERE ${s.clause} ORDER BY recorded_at DESC LIMIT ${Math.min(Math.max(limit, 1), 500)}`, s.params
    );
  }

  public addSanitationLog(input: { area: string; equipment?: string; task: string; result?: 'PASS' | 'FAIL'; correctiveAction?: string; notes?: string }): SanitationLog {
    const actor = this.requirePermission('restaurant.kitchen.manage');
    const area = input.area?.trim(); const task = input.task?.trim();
    if (!area || !task) throw new Error('المنطقة والمهمة مطلوبتان.');
    const result = input.result ?? 'PASS';
    if (result === 'FAIL' && !input.correctiveAction?.trim()) throw new Error('الإجراء التصحيحي مطلوب عند فشل التنظيف.');
    const logId = id('san');
    const branchId = this.branchAccess.getCurrentBranchId(actor);
    this.db.run(
      `INSERT INTO restaurant_sanitation_logs (id, branch_id, area, equipment, task, result, corrective_action, notes, recorded_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [logId, branchId, area, input.equipment?.trim() || null, task, result,
        input.correctiveAction?.trim() || null, input.notes?.trim() || null, actor.id]
    );
    this.audit(actor, 'تسجيل تنظيف/تعقيم', logId, { area, task, result });
    return this.getSanitationLogs(1)[0];
  }

  // ── Water & ice quality ────────────────────────────────────────────────────
  public getWaterQualityLogs(limit = 100): WaterQualityLog[] {
    const s = this.scope();
    return this.db.query<any>(
      `SELECT id, source, sample_type AS sampleType, chlorine, ph, turbidity, passed,
              corrective_action AS correctiveAction, notes, recorded_at AS recordedAt
       FROM restaurant_water_quality_logs WHERE ${s.clause} ORDER BY recorded_at DESC LIMIT ${Math.min(Math.max(limit, 1), 500)}`, s.params
    ).map((r) => ({ ...r, passed: r.passed === 1 }));
  }

  public addWaterQualityLog(input: { source: string; sampleType?: 'WATER' | 'ICE'; chlorine?: number; ph?: number; turbidity?: number; correctiveAction?: string; notes?: string }): WaterQualityLog {
    const actor = this.requirePermission('restaurant.kitchen.manage');
    if (!input.source?.trim()) throw new Error('مصدر العينة مطلوب.');
    const ph = input.ph ?? null;
    const turbidity = input.turbidity ?? null;
    const passed = !(ph != null && (ph < 6.5 || ph > 8.5))
      && !(input.chlorine != null && (input.chlorine < 0.2 || input.chlorine > 5))
      && !(turbidity != null && (turbidity < 0 || turbidity > 5));
    if (!passed && !input.correctiveAction?.trim()) throw new Error('الإجراء التصحيحي مطلوب عند عدم مطابقة العينة.');
    const logId = id('wql');
    this.db.run(
      `INSERT INTO restaurant_water_quality_logs (id, branch_id, source, sample_type, chlorine, ph, turbidity, passed, corrective_action, notes, recorded_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [logId, this.branchAccess.getCurrentBranchId(actor), input.source.trim(), input.sampleType ?? 'WATER',
        input.chlorine ?? null, ph, input.turbidity ?? null, passed ? 1 : 0,
        input.correctiveAction?.trim() || null, input.notes?.trim() || null, actor.id]
    );
    this.audit(actor, 'تسجيل جودة مياه/ثلج', logId, { source: input.source, passed });
    return this.getWaterQualityLogs(1)[0];
  }

  // ── Goods receiving ────────────────────────────────────────────────────────
  public getReceivingLogs(limit = 100): ReceivingLog[] {
    const s = this.scope();
    return this.db.query<any>(
      `SELECT id, supplier_name AS supplierName, item_name AS itemName, lot_number AS lotNumber, quantity,
              temperature, condition, rejection_reason AS rejectionReason, notes, recorded_at AS recordedAt
       FROM restaurant_goods_receiving_logs WHERE ${s.clause} ORDER BY recorded_at DESC LIMIT ${Math.min(Math.max(limit, 1), 500)}`, s.params
    );
  }

  public addReceivingLog(input: { supplierName?: string; itemName: string; lotNumber?: string; quantity?: number; temperature?: number; condition?: 'ACCEPTED' | 'REJECTED' | 'QUARANTINE'; rejectionReason?: string; notes?: string }): ReceivingLog {
    const actor = this.requirePermission('restaurant.kitchen.manage');
    if (!input.itemName?.trim()) throw new Error('اسم المادة مطلوب.');
    const condition = input.condition ?? 'ACCEPTED';
    if (condition !== 'ACCEPTED' && !input.rejectionReason?.trim()) throw new Error('سبب الرفض أو العزل مطلوب.');
    const logId = id('grl');
    this.db.run(
      `INSERT INTO restaurant_goods_receiving_logs (id, branch_id, supplier_name, item_name, lot_number, quantity, temperature, condition, rejection_reason, notes, recorded_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [logId, this.branchAccess.getCurrentBranchId(actor), input.supplierName?.trim() || null, input.itemName.trim(),
        input.lotNumber?.trim() || null, input.quantity ?? 0, input.temperature ?? null, condition,
        input.rejectionReason?.trim() || null, input.notes?.trim() || null, actor.id]
    );
    this.audit(actor, 'تسجيل استلام مواد', logId, { item: input.itemName, lot: input.lotNumber, condition });
    return this.getReceivingLogs(1)[0];
  }

  // ── Incidents ──────────────────────────────────────────────────────────────
  public getIncidents(limit = 100): FoodSafetyIncident[] {
    const s = this.scope();
    return this.db.query<any>(
      `SELECT id, incident_type AS incidentType, severity, description, affected_lot AS affectedLot,
              affected_item AS affectedItem, action_taken AS actionTaken, status, closed_at AS closedAt, recorded_at AS recordedAt
       FROM restaurant_food_safety_incidents WHERE ${s.clause} ORDER BY recorded_at DESC LIMIT ${Math.min(Math.max(limit, 1), 500)}`, s.params
    );
  }

  public addIncident(input: { incidentType: string; severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL'; description: string; affectedLot?: string; affectedItem?: string; actionTaken?: string }): FoodSafetyIncident {
    const actor = this.requirePermission('restaurant.kitchen.manage');
    if (!input.incidentType?.trim() || !input.description?.trim()) throw new Error('نوع الحادث والوصف مطلوبان.');
    const incidentId = id('fsi');
    this.db.run(
      `INSERT INTO restaurant_food_safety_incidents (id, branch_id, incident_type, severity, description, affected_lot, affected_item, action_taken, status, recorded_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'OPEN', ?)`,
      [incidentId, this.branchAccess.getCurrentBranchId(actor), input.incidentType.trim(), input.severity,
        input.description.trim(), input.affectedLot?.trim() || null, input.affectedItem?.trim() || null,
        input.actionTaken?.trim() || null, actor.id]
    );
    this.audit(actor, 'تسجيل حادث سلامة غذاء', incidentId, { type: input.incidentType, severity: input.severity });
    return this.getIncidents(1)[0];
  }

  public updateIncidentStatus(incidentId: string, status: 'OPEN' | 'INVESTIGATING' | 'CLOSED', actionTaken?: string): void {
    const actor = this.requirePermission('restaurant.kitchen.manage');
    const row = this.db.query<{ branchId: string }>(
      `SELECT branch_id AS branchId FROM restaurant_food_safety_incidents WHERE id = ?`, [incidentId])[0];
    if (!row) throw new Error('الحادث غير موجود.');
    this.branchAccess.requireBranchAccess(row.branchId, actor);
    this.db.run(
      `UPDATE restaurant_food_safety_incidents SET status = ?, action_taken = COALESCE(?, action_taken),
         closed_at = CASE WHEN ? = 'CLOSED' THEN CURRENT_TIMESTAMP ELSE NULL END,
         closed_by = CASE WHEN ? = 'CLOSED' THEN ? ELSE NULL END WHERE id = ?`,
      [status, actionTaken?.trim() || null, status, status, actor.id, incidentId]
    );
    this.audit(actor, 'تحديث حالة حادث سلامة غذاء', incidentId, { status });
  }

  // ── Safety reviews ─────────────────────────────────────────────────────────
  public getReviews(limit = 100): FoodSafetyReview[] {
    const s = this.scope();
    return this.db.query<any>(
      `SELECT id, title, findings, recommendations, reviewer_name AS reviewerName, status,
              completed_at AS completedAt, recorded_at AS recordedAt
       FROM restaurant_food_safety_reviews WHERE ${s.clause} ORDER BY recorded_at DESC LIMIT ${Math.min(Math.max(limit, 1), 500)}`, s.params
    );
  }

  public saveReview(input: { id?: string; title: string; findings?: string; recommendations?: string; reviewerName?: string; status?: 'DRAFT' | 'COMPLETED' }): FoodSafetyReview {
    const actor = this.requirePermission('restaurant.settings.manage');
    if (!input.title?.trim()) throw new Error('عنوان المراجعة مطلوب.');
    const reviewId = input.id ?? id('fsr');
    if (input.id) {
      const row = this.db.query<{ branchId: string }>(`SELECT branch_id AS branchId FROM restaurant_food_safety_reviews WHERE id = ?`, [input.id])[0];
      if (!row) throw new Error('المراجعة غير موجودة.');
      this.branchAccess.requireBranchAccess(row.branchId, actor);
      this.db.run(
        `UPDATE restaurant_food_safety_reviews SET title=?, findings=?, recommendations=?, reviewer_name=?, status=?,
           completed_at = CASE WHEN ? = 'COMPLETED' THEN CURRENT_TIMESTAMP ELSE NULL END WHERE id=?`,
        [input.title.trim(), input.findings?.trim() || null, input.recommendations?.trim() || null,
          input.reviewerName?.trim() || null, input.status ?? 'DRAFT', input.status ?? 'DRAFT', reviewId]
      );
    } else {
      this.db.run(
        `INSERT INTO restaurant_food_safety_reviews (id, branch_id, title, findings, recommendations, reviewer_name, status, recorded_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [reviewId, this.branchAccess.getCurrentBranchId(actor), input.title.trim(), input.findings?.trim() || null,
          input.recommendations?.trim() || null, input.reviewerName?.trim() || null, input.status ?? 'DRAFT', actor.id]
      );
    }
    this.audit(actor, 'حفظ مراجعة سلامة غذاء', reviewId, { title: input.title, status: input.status });
    return this.getReviews(1)[0];
  }

  /** Finds every lot-linked receiving record and the incidents that reference it. */
  public traceLot(lotNumber: string): {
    receiving: ReceivingLog[];
    incidents: FoodSafetyIncident[];
    inventoryBatches: Array<{ id: string; productId: string; productName: string; warehouseId: string; batchNumber: string; quantityRemaining: number }>;
  } {
    this.requirePermission('restaurant.view');
    const s = this.scope();
    const receiving = this.db.query<any>(
      `SELECT id, supplier_name AS supplierName, item_name AS itemName, lot_number AS lotNumber, quantity,
              temperature, condition, rejection_reason AS rejectionReason, notes, recorded_at AS recordedAt
       FROM restaurant_goods_receiving_logs WHERE ${s.clause} AND lot_number = ? ORDER BY recorded_at DESC`, [...s.params, lotNumber]
    );
    const incidents = this.db.query<any>(
      `SELECT id, incident_type AS incidentType, severity, description, affected_lot AS affectedLot,
              affected_item AS affectedItem, action_taken AS actionTaken, status, closed_at AS closedAt, recorded_at AS recordedAt
       FROM restaurant_food_safety_incidents WHERE ${s.clause} AND affected_lot = ? ORDER BY recorded_at DESC`, [...s.params, lotNumber]
    );
    const inventoryBatches = this.db.query<any>(
      `SELECT pb.id, pb.product_id AS productId, p.name AS productName,
              pb.warehouse_id AS warehouseId, pb.batch_number AS batchNumber,
              COALESCE(pb.quantity_remaining_m2, 0) AS quantityRemaining
       FROM product_batches pb
       LEFT JOIN products p ON p.id = pb.product_id
       WHERE pb.batch_number = ?`, [lotNumber]
    ).map((row: any) => ({
      id: row.id,
      productId: row.productId,
      productName: row.productName ?? '',
      warehouseId: row.warehouseId,
      batchNumber: row.batchNumber,
      quantityRemaining: Number(row.quantityRemaining) || 0,
    }));
    return { receiving, incidents, inventoryBatches };
  }
}
