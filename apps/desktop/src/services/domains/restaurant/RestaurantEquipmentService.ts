import { v4 as uuidv4 } from 'uuid';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { BranchAccessService } from '../auth/BranchAccessService';
import { ModuleRegistryService } from '../config/ModuleRegistryService';
import { PermissionService } from '../auth/PermissionService';
import { writeAuditLog } from '../security/auditWriter';

const id = (prefix: string) => `${prefix}_${uuidv4().replace(/-/g, '').slice(0, 12)}`;

export interface Equipment {
  id: string; name: string; equipmentType: string; location: string | null; serialNumber: string | null;
  model: string | null; brand: string | null; supplierId: string | null; supplierName: string | null;
  warrantyEnd: string | null; department: string | null; branchId: string; purchaseCost: number | null;
  status: 'ACTIVE' | 'INACTIVE' | 'REPAIR' | 'DISPOSED'; purchasedAt: string | null; notes: string | null;
}
export type PmCadence = 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'CUSTOM';
export interface PmPlan {
  id: string; equipmentId: string; title: string; cadence: PmCadence; intervalDays: number;
  nextDueDate: string | null; responsible: string | null; isActive: boolean;
}
export interface EquipmentReading {
  id: string; equipmentId: string; temperatureC: number | null; pressure: number | null;
  operatingHours: number | null; note: string | null; recordedBy: string | null; recordedAt: string;
}
export type WorkOrderType = 'EMERGENCY' | 'PREVENTIVE' | 'CORRECTIVE';
export interface MaintenanceWorkOrder {
  id: string; equipmentId: string; pmPlanId: string | null; type: WorkOrderType; title: string; description: string | null;
  priority: string; status: 'OPEN' | 'IN_PROGRESS' | 'CLOSED' | 'CANCELLED';
  technician: string | null; contractor: string | null; responsible: string | null;
  slaDueAt: string | null; reportedAt: string; startedAt: string | null; finishedAt: string | null;
  laborCost: number; otherCost: number; partsCost: number; totalCost: number;
  rootCause: string | null; productionDelayMinutes: number; productionImpactNote: string | null;
  downtimeMinutes: number | null; responseMinutes: number | null; resolutionMinutes: number | null; slaBreached: boolean;
  parts: { id: string; sparePartId: string | null; name: string; quantity: number; unitCost: number; totalCost: number }[];
}
export interface EquipmentAttachment {
  id: string; equipmentId: string; workOrderId: string | null; kind: 'FAULT_PHOTO' | 'REPAIR_PHOTO' | 'DOCUMENT';
  title: string; reference: string; createdAt: string;
}
export interface EquipmentAlert { equipmentId: string; equipmentName: string; kind: 'WARRANTY_EXPIRING' | 'WARRANTY_EXPIRED' | 'CALIBRATION_OVERDUE' | 'CALIBRATION_DUE' | 'PM_DUE'; detail: string; dueDate: string | null }
export interface EquipmentFile {
  equipment: Equipment | null;
  readings: EquipmentReading[]; calibrations: Calibration[]; pmPlans: PmPlan[];
  workOrders: MaintenanceWorkOrder[]; attachments: EquipmentAttachment[];
  totals: { totalCost: number; partsCost: number; laborCost: number; downtimeMinutes: number; productionDelayMinutes: number; workOrders: number; closedWorkOrders: number; emergencyWorkOrders: number; openSlaBreaches: number };
  failureAnalysis: { rootCause: string; count: number; avgDowntimeMinutes: number | null }[];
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

/** Specialised restaurant equipment register, calibration, contracts and spare parts. */
export class RestaurantEquipmentService {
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

  // ── Equipment register ─────────────────────────────────────────────────────
  public getEquipment(includeInactive = false): Equipment[] {
    const s = this.scope();
    return this.db.query<any>(
      `SELECT id, name, equipment_type AS equipmentType, location, serial_number AS serialNumber, model, brand,
              supplier_id AS supplierId, supplier_name AS supplierName, warranty_end AS warrantyEnd, department,
              branch_id AS branchId, CASE WHEN purchase_cost_minor IS NULL THEN NULL ELSE purchase_cost_minor/100.0 END AS purchaseCost,
              status, purchased_at AS purchasedAt, notes
       FROM restaurant_equipment WHERE ${s.clause}${includeInactive ? '' : " AND status = 'ACTIVE'"} ORDER BY name`, s.params
    ).map((e: any) => ({ ...e, purchaseCost: e.purchaseCost === null ? null : Number(e.purchaseCost) }));
  }

  public saveEquipment(input: { id?: string; name: string; equipmentType: string; location?: string; serialNumber?: string; model?: string; brand?: string; supplierId?: string; supplierName?: string; warrantyEnd?: string; department?: string; purchaseCost?: number; status?: Equipment['status']; purchasedAt?: string; notes?: string }): Equipment {
    const actor = this.requirePermission('restaurant.settings.manage');
    if (!input.name?.trim() || !input.equipmentType?.trim()) throw new Error('اسم المعدة ونوعها مطلوبان.');
    const equipmentId = input.id ?? id('req');
    if (input.id) {
      const row = this.db.query<{ branchId: string }>(`SELECT branch_id AS branchId FROM restaurant_equipment WHERE id = ?`, [input.id])[0];
      if (!row) throw new Error('المعدة غير موجودة.');
      this.branchAccess.requireBranchAccess(row.branchId, actor);
      this.db.run(
        `UPDATE restaurant_equipment SET name=?, equipment_type=?, location=?, serial_number=?, model=?, brand=?, supplier_id=?, supplier_name=?, warranty_end=?, department=?, purchase_cost_minor=?, status=?, purchased_at=?, notes=?, updated_at=CURRENT_TIMESTAMP WHERE id=?`,
        [input.name.trim(), input.equipmentType.trim(), input.location?.trim() || null, input.serialNumber?.trim() || null,
          input.model?.trim() || null, input.brand?.trim() || null, input.supplierId || null, input.supplierName?.trim() || null,
          input.warrantyEnd || null, input.department?.trim() || null, input.purchaseCost != null ? Math.round(input.purchaseCost * 100) : null,
          input.status ?? 'ACTIVE', input.purchasedAt || null, input.notes?.trim() || null, equipmentId]
      );
    } else {
      this.db.run(
        `INSERT INTO restaurant_equipment (id, branch_id, name, equipment_type, location, serial_number, model, brand, supplier_id, supplier_name, warranty_end, department, purchase_cost_minor, status, purchased_at, notes, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [equipmentId, this.branchAccess.getCurrentBranchId(actor), input.name.trim(), input.equipmentType.trim(),
          input.location?.trim() || null, input.serialNumber?.trim() || null, input.model?.trim() || null,
          input.brand?.trim() || null, input.supplierId || null, input.supplierName?.trim() || null, input.warrantyEnd || null,
          input.department?.trim() || null, input.purchaseCost != null ? Math.round(input.purchaseCost * 100) : null,
          input.status ?? 'ACTIVE', input.purchasedAt || null, input.notes?.trim() || null, actor.id]
      );
    }
    this.audit(actor, 'حفظ معدة مطعم', equipmentId, { name: input.name, type: input.equipmentType, status: input.status });
    return this.getEquipment(true).find((e) => e.id === equipmentId)!;
  }

  // ── Calibration ────────────────────────────────────────────────────────────
  public getCalibrations(limit = 100): Calibration[] {
    const s = this.scope();
    return this.db.query<any>(
      `SELECT id, equipment_id AS equipmentId, due_date AS dueDate, performed_at AS performedAt, result,
              next_due_date AS nextDueDate, performed_by AS performedBy, notes, recorded_at AS recordedAt
       FROM restaurant_equipment_calibrations WHERE ${s.clause} ORDER BY recorded_at DESC LIMIT ${Math.min(Math.max(limit, 1), 500)}`, s.params
    );
  }

  public addCalibration(input: { equipmentId: string; dueDate?: string; performedAt?: string; result?: 'PASS' | 'FAIL'; nextDueDate?: string; performedBy?: string; notes?: string }): Calibration {
    const actor = this.requirePermission('restaurant.kitchen.manage');
    const eq = this.db.query<{ branchId: string }>(`SELECT branch_id AS branchId FROM restaurant_equipment WHERE id = ?`, [input.equipmentId])[0];
    if (!eq) throw new Error('المعدة غير موجودة.');
    this.branchAccess.requireBranchAccess(eq.branchId, actor);
    const calId = id('cal');
    this.db.run(
      `INSERT INTO restaurant_equipment_calibrations (id, branch_id, equipment_id, due_date, performed_at, result, next_due_date, performed_by, notes, recorded_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [calId, eq.branchId, input.equipmentId, input.dueDate || null, input.performedAt || null,
        input.result ?? 'PASS', input.nextDueDate || null, input.performedBy?.trim() || null,
        input.notes?.trim() || null, actor.id]
    );
    this.audit(actor, 'تسجيل معايرة معدة', calId, { equipmentId: input.equipmentId, result: input.result });
    return this.getCalibrations(1)[0];
  }

  /** Calibrations whose next due date has passed. */
  public getOverdueCalibrations(): Calibration[] {
    const s = this.scope();
    return this.db.query<any>(
      `SELECT id, equipment_id AS equipmentId, due_date AS dueDate, performed_at AS performedAt, result,
              next_due_date AS nextDueDate, performed_by AS performedBy, notes, recorded_at AS recordedAt
       FROM restaurant_equipment_calibrations WHERE ${s.clause} AND next_due_date IS NOT NULL AND date(next_due_date) < date('now')
       ORDER BY next_due_date`, s.params
    );
  }

  // ── Contracts ──────────────────────────────────────────────────────────────
  public getContracts(): MaintenanceContract[] {
    const s = this.scope();
    return this.db.query<any>(
      `SELECT id, vendor_name AS vendorName, equipment_id AS equipmentId, start_date AS startDate, end_date AS endDate,
              amount, currency, status, notes
       FROM restaurant_maintenance_contracts WHERE ${s.clause} ORDER BY end_date DESC`, s.params
    );
  }

  public saveContract(input: { id?: string; vendorName: string; equipmentId?: string; startDate: string; endDate: string; amount?: number; currency?: string; status?: MaintenanceContract['status']; notes?: string }): MaintenanceContract {
    const actor = this.requirePermission('restaurant.settings.manage');
    if (!input.vendorName?.trim() || !input.startDate || !input.endDate) throw new Error('اسم المورد وتاريخا العقد مطلوبان.');
    if (input.endDate < input.startDate) throw new Error('تاريخ نهاية العقد قبل بدايته.');
    const contractId = input.id ?? id('mc');
    if (input.id) {
      const row = this.db.query<{ branchId: string }>(`SELECT branch_id AS branchId FROM restaurant_maintenance_contracts WHERE id = ?`, [input.id])[0];
      if (!row) throw new Error('العقد غير موجود.');
      this.branchAccess.requireBranchAccess(row.branchId, actor);
      this.db.run(
        `UPDATE restaurant_maintenance_contracts SET vendor_name=?, equipment_id=?, start_date=?, end_date=?, amount=?, currency=?, status=?, notes=? WHERE id=?`,
        [input.vendorName.trim(), input.equipmentId || null, input.startDate, input.endDate, input.amount ?? 0,
          input.currency ?? 'EGP', input.status ?? 'ACTIVE', input.notes?.trim() || null, contractId]
      );
    } else {
      this.db.run(
        `INSERT INTO restaurant_maintenance_contracts (id, branch_id, vendor_name, equipment_id, start_date, end_date, amount, currency, status, notes, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [contractId, this.branchAccess.getCurrentBranchId(actor), input.vendorName.trim(), input.equipmentId || null,
          input.startDate, input.endDate, input.amount ?? 0, input.currency ?? 'EGP',
          input.status ?? 'ACTIVE', input.notes?.trim() || null, actor.id]
      );
    }
    this.audit(actor, 'حفظ عقد صيانة', contractId, { vendor: input.vendorName, end: input.endDate });
    return this.getContracts().find((c) => c.id === contractId)!;
  }

  // ── Spare parts ────────────────────────────────────────────────────────────
  public getSpareParts(): SparePart[] {
    const s = this.scope();
    return this.db.query<any>(
      `SELECT id, name, sku, quantity, min_quantity AS minQuantity, unit, location, notes
       FROM restaurant_spare_parts WHERE ${s.clause} ORDER BY name`, s.params
    );
  }

  public saveSparePart(input: { id?: string; name: string; sku?: string; quantity?: number; minQuantity?: number; unit?: string; location?: string; notes?: string }): SparePart {
    const actor = this.requirePermission('restaurant.settings.manage');
    if (!input.name?.trim()) throw new Error('اسم قطعة الغيار مطلوب.');
    const partId = input.id ?? id('sp');
    const qty = input.quantity ?? 0; const minQty = input.minQuantity ?? 0;
    if (qty < 0 || minQty < 0) throw new Error('الكميات لا يمكن أن تكون سالبة.');
    if (input.id) {
      const row = this.db.query<{ branchId: string }>(`SELECT branch_id AS branchId FROM restaurant_spare_parts WHERE id = ?`, [input.id])[0];
      if (!row) throw new Error('قطعة الغيار غير موجودة.');
      this.branchAccess.requireBranchAccess(row.branchId, actor);
      this.db.run(
        `UPDATE restaurant_spare_parts SET name=?, sku=?, quantity=?, min_quantity=?, unit=?, location=?, notes=? WHERE id=?`,
        [input.name.trim(), input.sku?.trim() || null, qty, minQty, input.unit ?? 'قطعة',
          input.location?.trim() || null, input.notes?.trim() || null, partId]
      );
    } else {
      this.db.run(
        `INSERT INTO restaurant_spare_parts (id, branch_id, name, sku, quantity, min_quantity, unit, location, notes, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [partId, this.branchAccess.getCurrentBranchId(actor), input.name.trim(), input.sku?.trim() || null,
          qty, minQty, input.unit ?? 'قطعة', input.location?.trim() || null, input.notes?.trim() || null, actor.id]
      );
    }
    this.audit(actor, 'حفظ قطعة غيار', partId, { name: input.name, quantity: qty });
    return this.getSpareParts().find((p) => p.id === partId)!;
  }

  /** Low-stock spare parts that need replenishment. */
  public getLowStockSpareParts(): SparePart[] {
    return this.getSpareParts().filter((p) => p.quantity < p.minQuantity);
  }

  // ── Full maintenance cycle ─────────────────────────────────────────────────
  private equipmentRow(equipmentId: string, actor: { id: string }): { branchId: string } {
    const eq = this.db.query<{ branchId: string }>(`SELECT branch_id AS branchId FROM restaurant_equipment WHERE id = ?`, [equipmentId])[0];
    if (!eq) throw new Error('المعدة غير موجودة.');
    this.branchAccess.requireBranchAccess(eq.branchId, actor as any);
    return eq;
  }

  /** Warranty / calibration / PM alerts (expiring within `withinDays`, or already overdue). */
  public getEquipmentAlerts(withinDays = 30): EquipmentAlert[] {
    const s = this.scope();
    const alerts: EquipmentAlert[] = [];
    for (const e of this.db.query<any>(`SELECT id, name, warranty_end AS warrantyEnd FROM restaurant_equipment WHERE ${s.clause} AND warranty_end IS NOT NULL AND status != 'DISPOSED'`, s.params)) {
      const days = Math.round((new Date(e.warrantyEnd).getTime() - Date.now()) / 86400000);
      if (days < 0) alerts.push({ equipmentId: e.id, equipmentName: e.name, kind: 'WARRANTY_EXPIRED', detail: `انتهى ضمان ${e.name}`, dueDate: e.warrantyEnd });
      else if (days <= withinDays) alerts.push({ equipmentId: e.id, equipmentName: e.name, kind: 'WARRANTY_EXPIRING', detail: `ضمان ${e.name} ينتهي خلال ${days} يوم`, dueDate: e.warrantyEnd });
    }
    for (const c of this.getOverdueCalibrations()) alerts.push({ equipmentId: c.equipmentId, equipmentName: this.getEquipment(true).find((e) => e.id === c.equipmentId)?.name ?? c.equipmentId, kind: 'CALIBRATION_OVERDUE', detail: 'معايرة متأخرة', dueDate: c.nextDueDate });
    for (const p of this.getDuePmPlans(withinDays)) alerts.push({ equipmentId: p.equipmentId, equipmentName: this.getEquipment(true).find((e) => e.id === p.equipmentId)?.name ?? p.equipmentId, kind: 'PM_DUE', detail: `صيانة وقائية مستحقة: ${p.title}`, dueDate: p.nextDueDate });
    return alerts;
  }

  public savePmPlan(input: { id?: string; equipmentId: string; title: string; cadence?: PmCadence; intervalDays?: number; nextDueDate?: string; responsible?: string; isActive?: boolean }): PmPlan {
    const actor = this.requirePermission('restaurant.settings.manage');
    const eq = this.equipmentRow(input.equipmentId, actor);
    if (!input.title?.trim()) throw new Error('عنوان خطة الصيانة الوقائية مطلوب.');
    const cadence = input.cadence ?? 'MONTHLY';
    const intervalDays = input.intervalDays ?? (cadence === 'DAILY' ? 1 : cadence === 'WEEKLY' ? 7 : 30);
    if (!(intervalDays > 0)) throw new Error('فاصل الصيانة يجب أن يكون أكبر من صفر.');
    const planId = input.id ?? id('pm');
    if (input.id) {
      this.db.run(`UPDATE restaurant_equipment_pm_plans SET title=?, cadence=?, interval_days=?, next_due_date=?, responsible=?, is_active=? WHERE id=?`,
        [input.title.trim(), cadence, intervalDays, input.nextDueDate || null, input.responsible?.trim() || null, input.isActive === false ? 0 : 1, planId]);
    } else {
      this.db.run(`INSERT INTO restaurant_equipment_pm_plans (id, branch_id, equipment_id, title, cadence, interval_days, next_due_date, responsible, is_active, created_by) VALUES (?,?,?,?,?,?,?,?,?,?)`,
        [planId, eq.branchId, input.equipmentId, input.title.trim(), cadence, intervalDays, input.nextDueDate || null, input.responsible?.trim() || null, input.isActive === false ? 0 : 1, actor.id]);
    }
    this.audit(actor, 'حفظ خطة صيانة وقائية', planId, { equipmentId: input.equipmentId, cadence, intervalDays });
    return this.getPmPlans().find((p) => p.id === planId)!;
  }

  public getPmPlans(equipmentId?: string): PmPlan[] {
    const s = this.scope();
    return this.db.query<any>(`SELECT id, equipment_id AS equipmentId, title, cadence, interval_days AS intervalDays, next_due_date AS nextDueDate, responsible, is_active AS active
      FROM restaurant_equipment_pm_plans WHERE ${s.clause}${equipmentId ? ' AND equipment_id = ?' : ''} ORDER BY next_due_date`, [...s.params, ...(equipmentId ? [equipmentId] : [])])
      .map((p: any) => ({ ...p, intervalDays: Number(p.intervalDays), isActive: Number(p.active) === 1 }));
  }

  /** Active PM plans due within `withinDays` (or overdue). */
  public getDuePmPlans(withinDays = 0): PmPlan[] {
    return this.getPmPlans().filter((p) => p.isActive && p.nextDueDate && new Date(p.nextDueDate).getTime() <= Date.now() + withinDays * 86400000);
  }

  /** Record a preventive completion: creates a preventive work order and advances the plan's next due date. */
  public completePmPlan(planId: string, input: { technician?: string; contractor?: string; responsible?: string; laborCost?: number; otherCost?: number; note?: string } = {}): MaintenanceWorkOrder {
    const actor = this.requirePermission('restaurant.kitchen.manage');
    const plan = this.getPmPlans().find((p) => p.id === planId);
    if (!plan) throw new Error('خطة الصيانة الوقائية غير موجودة.');
    const wo = this.createWorkOrderInternal(plan.equipmentId, {
      type: 'PREVENTIVE', title: plan.title, description: input.note, technician: input.technician, contractor: input.contractor,
      responsible: input.responsible ?? plan.responsible ?? undefined, pmPlanId: planId, actorId: actor.id,
    });
    this.startWorkOrder(wo.id);
    this.closeWorkOrder(wo.id, { laborCost: input.laborCost, otherCost: input.otherCost, rootCause: 'صيانة وقائية مجدولة' });
    const next = new Date(); next.setDate(next.getDate() + plan.intervalDays);
    this.db.run(`UPDATE restaurant_equipment_pm_plans SET next_due_date=? WHERE id=?`, [next.toISOString().slice(0, 10), planId]);
    return this.getWorkOrders().find((w) => w.id === wo.id)!;
  }

  public addReading(input: { equipmentId: string; temperatureC?: number; pressure?: number; operatingHours?: number; note?: string }): EquipmentReading {
    const actor = this.requirePermission('restaurant.kitchen.manage');
    const eq = this.equipmentRow(input.equipmentId, actor);
    if (input.temperatureC == null && input.pressure == null && input.operatingHours == null) throw new Error('سجّل قراءة واحدة على الأقل (حرارة أو ضغط أو ساعات تشغيل).');
    const rid = id('rd');
    this.db.run(`INSERT INTO restaurant_equipment_readings (id, branch_id, equipment_id, temperature_c, pressure, operating_hours, note, recorded_by) VALUES (?,?,?,?,?,?,?,?)`,
      [rid, eq.branchId, input.equipmentId, input.temperatureC ?? null, input.pressure ?? null, input.operatingHours ?? null, input.note?.trim() || null, actor.id]);
    this.audit(actor, 'تسجيل قراءة معدة', rid, { equipmentId: input.equipmentId });
    return this.getReadings(input.equipmentId)[0];
  }

  public getReadings(equipmentId: string): EquipmentReading[] {
    const s = this.scope();
    return this.db.query<any>(`SELECT id, equipment_id AS equipmentId, temperature_c AS temperatureC, pressure, operating_hours AS operatingHours, note, recorded_by AS recordedBy, recorded_at AS recordedAt
      FROM restaurant_equipment_readings WHERE ${s.clause} AND equipment_id=? ORDER BY recorded_at DESC LIMIT 200`, [...s.params, equipmentId])
      .map((r: any) => ({ ...r, temperatureC: r.temperatureC === null ? null : Number(r.temperatureC), pressure: r.pressure === null ? null : Number(r.pressure), operatingHours: r.operatingHours === null ? null : Number(r.operatingHours) }));
  }

  private createWorkOrderInternal(equipmentId: string, input: { type?: WorkOrderType; title: string; description?: string; priority?: string; technician?: string; contractor?: string; responsible?: string; pmPlanId?: string; slaDueAt?: string; responseSlaHours?: number; resolveSlaHours?: number; actorId: string }): { id: string } {
    const eq = this.db.query<{ branchId: string }>(`SELECT branch_id AS branchId FROM restaurant_equipment WHERE id=?`, [equipmentId])[0];
    if (!eq) throw new Error('المعدة غير موجودة.');
    const wid = id('rwo');
    let slaDueAt = input.slaDueAt || null;
    if (!slaDueAt && input.resolveSlaHours) { const d = new Date(Date.now() + input.resolveSlaHours * 3600000); slaDueAt = d.toISOString(); }
    this.db.run(`INSERT INTO restaurant_equipment_work_orders (id, branch_id, equipment_id, pm_plan_id, type, title, description, priority, technician, contractor, responsible, sla_due_at, response_sla_hours, resolve_sla_hours, created_by)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [wid, eq.branchId, equipmentId, input.pmPlanId || null, input.type ?? 'CORRECTIVE', input.title.trim(), input.description?.trim() || null, input.priority ?? 'MEDIUM',
        input.technician?.trim() || null, input.contractor?.trim() || null, input.responsible?.trim() || null, slaDueAt, input.responseSlaHours ?? null, input.resolveSlaHours ?? null, input.actorId]);
    if ((input.type ?? 'CORRECTIVE') === 'EMERGENCY') this.db.run(`UPDATE restaurant_equipment SET status='REPAIR', updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='ACTIVE'`, [equipmentId]);
    return { id: wid };
  }

  public createWorkOrder(input: { equipmentId: string; type?: WorkOrderType; title: string; description?: string; priority?: string; technician?: string; contractor?: string; responsible?: string; pmPlanId?: string; slaDueAt?: string; responseSlaHours?: number; resolveSlaHours?: number }): MaintenanceWorkOrder {
    const actor = this.requirePermission('restaurant.kitchen.manage');
    this.equipmentRow(input.equipmentId, actor);
    if (!input.title?.trim()) throw new Error('عنوان أمر الصيانة مطلوب.');
    const { id: wid } = this.createWorkOrderInternal(input.equipmentId, { ...input, actorId: actor.id });
    this.audit(actor, 'إنشاء أمر صيانة معدة', wid, { equipmentId: input.equipmentId, type: input.type });
    return this.getWorkOrders().find((w) => w.id === wid)!;
  }

  private mapWorkOrder(r: any): MaintenanceWorkOrder {
    const minutes = (a: string | null, b: string | null) => a && b ? Math.max(0, Math.round((new Date(b).getTime() - new Date(a).getTime()) / 60000)) : null;
    const parts = this.db.query<any>(`SELECT id, spare_part_id AS sparePartId, name, quantity, unit_cost_minor AS unitMinor FROM restaurant_equipment_wo_parts WHERE work_order_id=? ORDER BY created_at`, [r.id])
      .map((p: any) => ({ id: p.id, sparePartId: p.sparePartId, name: p.name, quantity: Number(p.quantity), unitCost: Number(p.unitMinor) / 100, totalCost: Math.round(Number(p.quantity) * Number(p.unitMinor)) / 100 }));
    const partsCost = Math.round(parts.reduce((a: number, p: any) => a + p.totalCost, 0) * 100) / 100;
    const laborCost = Number(r.laborCostMinor) / 100, otherCost = Number(r.otherCostMinor) / 100;
    const endRef = r.finishedAt || new Date().toISOString();
    return {
      ...r, laborCost, otherCost, partsCost, totalCost: Math.round((laborCost + otherCost + partsCost) * 100) / 100,
      description: r.description ?? null, technician: r.technician ?? null, contractor: r.contractor ?? null, responsible: r.responsible ?? null,
      productionDelayMinutes: Number(r.productionDelayMinutes || 0),
      downtimeMinutes: minutes(r.reportedAt, r.finishedAt), responseMinutes: minutes(r.reportedAt, r.startedAt), resolutionMinutes: minutes(r.reportedAt, r.finishedAt),
      slaBreached: !!r.slaDueAt && (r.status === 'CLOSED' ? new Date(r.finishedAt).getTime() > new Date(r.slaDueAt).getTime() : (r.status === 'OPEN' || r.status === 'IN_PROGRESS') && Date.now() > new Date(r.slaDueAt).getTime()),
      parts,
    };
  }

  public getWorkOrders(equipmentId?: string): MaintenanceWorkOrder[] {
    const s = this.scope();
    return this.db.query<any>(`SELECT id, equipment_id AS equipmentId, pm_plan_id AS pmPlanId, type, title, description, priority, status, technician, contractor, responsible,
      sla_due_at AS slaDueAt, reported_at AS reportedAt, started_at AS startedAt, finished_at AS finishedAt,
      labor_cost_minor AS laborCostMinor, other_cost_minor AS otherCostMinor, root_cause AS rootCause,
      production_delay_minutes AS productionDelayMinutes, production_impact_note AS productionImpactNote
      FROM restaurant_equipment_work_orders WHERE ${s.clause}${equipmentId ? ' AND equipment_id=?' : ''} ORDER BY reported_at DESC LIMIT 500`, [...s.params, ...(equipmentId ? [equipmentId] : [])])
      .map((r: any) => this.mapWorkOrder(r));
  }

  public startWorkOrder(id: string): void {
    const actor = this.requirePermission('restaurant.kitchen.manage');
    this.db.run(`UPDATE restaurant_equipment_work_orders SET status='IN_PROGRESS', started_at=COALESCE(started_at, CURRENT_TIMESTAMP) WHERE id=? AND status='OPEN'`, [id]);
    this.audit(actor, 'بدء تنفيذ أمر صيانة', id, {});
  }

  /** Add a used spare part to a work order; deducts stock when linked to a spare-parts record. */
  public addWorkOrderPart(input: { workOrderId: string; sparePartId?: string; name: string; quantity?: number; unitCost?: number }): void {
    const actor = this.requirePermission('restaurant.kitchen.manage');
    if (!input.name?.trim()) throw new Error('اسم قطعة الغيار مطلوب.');
    const qty = input.quantity ?? 1;
    if (!(qty > 0)) throw new Error('الكمية يجب أن تكون أكبر من صفر.');
    const wo = this.db.query<any>(`SELECT equipment_id AS equipmentId, status FROM restaurant_equipment_work_orders WHERE id=?`, [input.workOrderId])[0];
    if (!wo) throw new Error('أمر الصيانة غير موجود.');
    if (wo.status === 'CLOSED' || wo.status === 'CANCELLED') throw new Error('لا يمكن إضافة قطع غيار لأمر مغلق.');
    let unitCost = input.unitCost ?? 0;
    this.db.executeTransaction((tx: any) => {
      tx.run(`INSERT INTO restaurant_equipment_wo_parts (id, work_order_id, spare_part_id, name, quantity, unit_cost_minor) VALUES (?,?,?,?,?,ROUND(?*100))`,
        [id('wop'), input.workOrderId, input.sparePartId || null, input.name.trim(), qty, unitCost]);
      if (input.sparePartId) tx.run(`UPDATE restaurant_spare_parts SET quantity=quantity-? WHERE id=?`, [qty, input.sparePartId]);
    });
    this.audit(actor, 'إضافة قطعة غيار لأمر صيانة', input.workOrderId, { name: input.name, quantity: qty });
  }

  /** Close a work order: finishes it, records costs/downtime/production delay/root cause, frees the equipment and advances any PM plan. */
  public closeWorkOrder(id: string, input: { laborCost?: number; otherCost?: number; rootCause?: string; productionDelayMinutes?: number; productionImpactNote?: string } = {}): MaintenanceWorkOrder {
    const actor = this.requirePermission('restaurant.kitchen.manage');
    const wo = this.db.query<any>(`SELECT equipment_id AS equipmentId, pm_plan_id AS pmPlanId, status FROM restaurant_equipment_work_orders WHERE id=?`, [id])[0];
    if (!wo) throw new Error('أمر الصيانة غير موجود.');
    if (wo.status === 'CLOSED') throw new Error('أمر الصيانة مغلق بالفعل.');
    this.db.executeTransaction((tx: any) => {
      tx.run(`UPDATE restaurant_equipment_work_orders SET status='CLOSED', finished_at=CURRENT_TIMESTAMP, closed_by=?, closed_at=CURRENT_TIMESTAMP,
        labor_cost_minor=ROUND(?*100), other_cost_minor=ROUND(?*100), root_cause=?, production_delay_minutes=?, production_impact_note=?
        WHERE id=?`,
        [actor.id, input.laborCost ?? 0, input.otherCost ?? 0, input.rootCause?.trim() || null, input.productionDelayMinutes ?? 0, input.productionImpactNote?.trim() || null, id]);
      if (wo.pmPlanId) {
        const plan = tx.query(`SELECT interval_days AS d FROM restaurant_equipment_pm_plans WHERE id=?`, [wo.pmPlanId])[0];
        if (plan) { const d = new Date(); d.setDate(d.getDate() + Number(plan.d)); tx.run(`UPDATE restaurant_equipment_pm_plans SET next_due_date=? WHERE id=?`, [d.toISOString().slice(0, 10), wo.pmPlanId]); }
      }
    });
    const stillOpen = this.db.query(`SELECT id FROM restaurant_equipment_work_orders WHERE equipment_id=? AND status IN ('OPEN','IN_PROGRESS')`, [wo.equipmentId]).length;
    if (!stillOpen) this.db.run(`UPDATE restaurant_equipment SET status='ACTIVE', updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='REPAIR'`, [wo.equipmentId]);
    this.audit(actor, 'إغلاق أمر صيانة', id, { laborCost: input.laborCost, rootCause: input.rootCause });
    return this.getWorkOrders().find((w) => w.id === id)!;
  }

  public cancelWorkOrder(id: string): void {
    const actor = this.requirePermission('restaurant.kitchen.manage');
    const wo = this.db.query<any>(`SELECT equipment_id AS equipmentId FROM restaurant_equipment_work_orders WHERE id=?`, [id])[0];
    if (!wo) throw new Error('أمر الصيانة غير موجود.');
    this.db.run(`UPDATE restaurant_equipment_work_orders SET status='CANCELLED' WHERE id=?`, [id]);
    const stillOpen = this.db.query(`SELECT id FROM restaurant_equipment_work_orders WHERE equipment_id=? AND status IN ('OPEN','IN_PROGRESS')`, [wo.equipmentId]).length;
    if (!stillOpen) this.db.run(`UPDATE restaurant_equipment SET status='ACTIVE', updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='REPAIR'`, [wo.equipmentId]);
    this.audit(actor, 'إلغاء أمر صيانة', id, {});
  }

  public addAttachment(input: { equipmentId: string; workOrderId?: string; kind: 'FAULT_PHOTO' | 'REPAIR_PHOTO' | 'DOCUMENT'; title: string; reference: string }): string {
    const actor = this.requirePermission('restaurant.kitchen.manage');
    const eq = this.equipmentRow(input.equipmentId, actor);
    if (!input.title.trim() || !input.reference.trim()) throw new Error('عنوان المرفق ومرجعه مطلوبان.');
    const aid = id('att');
    this.db.run(`INSERT INTO restaurant_equipment_attachments (id, branch_id, equipment_id, work_order_id, kind, title, reference, created_by) VALUES (?,?,?,?,?,?,?,?)`,
      [aid, eq.branchId, input.equipmentId, input.workOrderId || null, input.kind, input.title.trim(), input.reference.trim(), actor.id]);
    this.audit(actor, 'توثيق صورة/مرفق معدة', aid, { equipmentId: input.equipmentId, kind: input.kind });
    return aid;
  }

  public getAttachments(equipmentId: string): EquipmentAttachment[] {
    const s = this.scope();
    return this.db.query<any>(`SELECT id, equipment_id AS equipmentId, work_order_id AS workOrderId, kind, title, reference, created_at AS createdAt
      FROM restaurant_equipment_attachments WHERE ${s.clause} AND equipment_id=? ORDER BY created_at DESC`, [...s.params, equipmentId]);
  }

  /** Complete technical + financial file per equipment: readings, calibrations, PM, work orders (parts/costs/SLA/downtime/production delay), photos, recurring-failure analysis. */
  public getEquipmentFile(equipmentId: string): EquipmentFile {
    this.requirePermission('restaurant.view');
    const equipment = this.getEquipment(true).find((e) => e.id === equipmentId) ?? null;
    const workOrders = this.getWorkOrders(equipmentId);
    const rootMap = new Map<string, { count: number; downtime: number; n: number }>();
    for (const w of workOrders.filter((x) => x.status === 'CLOSED')) {
      const key = w.rootCause?.trim() || 'بدون سبب مسجل';
      const cur = rootMap.get(key) ?? { count: 0, downtime: 0, n: 0 };
      cur.count += 1; cur.downtime += w.downtimeMinutes ?? 0; cur.n += 1;
      rootMap.set(key, cur);
    }
    const r2 = (v: number) => Math.round(v * 100) / 100;
    return {
      equipment,
      readings: this.getReadings(equipmentId),
      calibrations: this.getCalibrations().filter((c) => c.equipmentId === equipmentId),
      pmPlans: this.getPmPlans(equipmentId),
      workOrders,
      attachments: this.getAttachments(equipmentId),
      totals: {
        totalCost: r2(workOrders.reduce((a, w) => a + w.totalCost, 0)),
        partsCost: r2(workOrders.reduce((a, w) => a + w.partsCost, 0)),
        laborCost: r2(workOrders.reduce((a, w) => a + w.laborCost, 0)),
        downtimeMinutes: workOrders.reduce((a, w) => a + (w.downtimeMinutes ?? 0), 0),
        productionDelayMinutes: workOrders.reduce((a, w) => a + w.productionDelayMinutes, 0),
        workOrders: workOrders.length,
        closedWorkOrders: workOrders.filter((w) => w.status === 'CLOSED').length,
        emergencyWorkOrders: workOrders.filter((w) => w.type === 'EMERGENCY').length,
        openSlaBreaches: workOrders.filter((w) => w.slaBreached && w.status !== 'CLOSED').length,
      },
      failureAnalysis: [...rootMap.entries()].map(([rootCause, v]) => ({ rootCause, count: v.count, avgDowntimeMinutes: v.n ? Math.round(v.downtime / v.n) : null })).sort((a, b) => b.count - a.count),
    };
  }

  /** Recurring failures across all equipment: count per equipment and per root cause. */
  public getFailureAnalysis(): { equipmentId: string; equipmentName: string; failures: number; emergency: number; avgDowntimeMinutes: number | null; totalCost: number; byRootCause: { rootCause: string; count: number }[] }[] {
    this.requirePermission('restaurant.view');
    const wos = this.getWorkOrders();
    const names = new Map(this.getEquipment(true).map((e) => [e.id, e.name]));
    const byEq = new Map<string, MaintenanceWorkOrder[]>();
    for (const w of wos) { const l = byEq.get(w.equipmentId) ?? []; l.push(w); byEq.set(w.equipmentId, l); }
    return [...byEq.entries()].map(([equipmentId, list]) => {
      const closed = list.filter((w) => w.status === 'CLOSED');
      const causes = new Map<string, number>();
      for (const w of closed) causes.set(w.rootCause?.trim() || 'بدون سبب مسجل', (causes.get(w.rootCause?.trim() || 'بدون سبب مسجل') ?? 0) + 1);
      return {
        equipmentId, equipmentName: names.get(equipmentId) ?? equipmentId,
        failures: closed.length, emergency: list.filter((w) => w.type === 'EMERGENCY').length,
        avgDowntimeMinutes: closed.length ? Math.round(closed.reduce((a, w) => a + (w.downtimeMinutes ?? 0), 0) / closed.length) : null,
        totalCost: Math.round(list.reduce((a, w) => a + w.totalCost, 0) * 100) / 100,
        byRootCause: [...causes.entries()].map(([rootCause, count]) => ({ rootCause, count })).sort((a, b) => b.count - a.count),
      };
    }).filter((x) => x.failures > 0).sort((a, b) => b.failures - a.failures);
  }
}
