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
      `SELECT id, name, equipment_type AS equipmentType, location, serial_number AS serialNumber, model, status,
              purchased_at AS purchasedAt, notes
       FROM restaurant_equipment WHERE ${s.clause}${includeInactive ? '' : " AND status = 'ACTIVE'"} ORDER BY name`, s.params
    );
  }

  public saveEquipment(input: { id?: string; name: string; equipmentType: string; location?: string; serialNumber?: string; model?: string; status?: Equipment['status']; purchasedAt?: string; notes?: string }): Equipment {
    const actor = this.requirePermission('restaurant.settings.manage');
    if (!input.name?.trim() || !input.equipmentType?.trim()) throw new Error('اسم المعدة ونوعها مطلوبان.');
    const equipmentId = input.id ?? id('req');
    if (input.id) {
      const row = this.db.query<{ branchId: string }>(`SELECT branch_id AS branchId FROM restaurant_equipment WHERE id = ?`, [input.id])[0];
      if (!row) throw new Error('المعدة غير موجودة.');
      this.branchAccess.requireBranchAccess(row.branchId, actor);
      this.db.run(
        `UPDATE restaurant_equipment SET name=?, equipment_type=?, location=?, serial_number=?, model=?, status=?, purchased_at=?, notes=?, updated_at=CURRENT_TIMESTAMP WHERE id=?`,
        [input.name.trim(), input.equipmentType.trim(), input.location?.trim() || null, input.serialNumber?.trim() || null,
          input.model?.trim() || null, input.status ?? 'ACTIVE', input.purchasedAt || null, input.notes?.trim() || null, equipmentId]
      );
    } else {
      this.db.run(
        `INSERT INTO restaurant_equipment (id, branch_id, name, equipment_type, location, serial_number, model, status, purchased_at, notes, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [equipmentId, this.branchAccess.getCurrentBranchId(actor), input.name.trim(), input.equipmentType.trim(),
          input.location?.trim() || null, input.serialNumber?.trim() || null, input.model?.trim() || null,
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
}
