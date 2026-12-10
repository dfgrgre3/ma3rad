import { v4 as uuidv4 } from 'uuid';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { BranchAccessService } from '../auth/BranchAccessService';
import { ModuleRegistryService } from '../config/ModuleRegistryService';
import { PermissionService } from '../auth/PermissionService';
import { writeAuditLog } from '../security/auditWriter';

export type HaccpCheckType = 'TEMPERATURE' | 'CHECKLIST';

export interface HaccpCheckpoint {
  id: string;
  name: string;
  checkType: HaccpCheckType;
  location: string | null;
  minValue: number | null;
  maxValue: number | null;
  unit: string | null;
  frequencyHours: number;
  isActive: boolean;
  lastLogAt: string | null;
  lastPassed: boolean | null;
  /** True when never logged or the last log is older than frequencyHours. */
  overdue: boolean;
}

export interface HaccpLog {
  id: string;
  checkpointId: string;
  checkpointName: string;
  value: number | null;
  passed: boolean;
  notes: string | null;
  correctiveAction: string | null;
  recordedByName: string | null;
  recordedAt: string;
}

/** Pure rule: a temperature reading passes only inside [min, max]; a checklist passes when ticked. */
export function evaluateHaccpReading(
  cp: { checkType: HaccpCheckType; minValue: number | null; maxValue: number | null },
  value: number | null | undefined,
  checklistOk?: boolean,
): boolean {
  if (cp.checkType === 'CHECKLIST') return checklistOk === true;
  if (value == null || !Number.isFinite(value)) throw new Error('قيمة القياس مطلوبة.');
  if (cp.minValue != null && value < cp.minValue) return false;
  if (cp.maxValue != null && value > cp.maxValue) return false;
  return true;
}

/** HACCP / food-safety monitoring: critical control points and their logged checks. */
export class RestaurantHaccpService {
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

  public getCheckpoints(includeInactive = false): HaccpCheckpoint[] {
    const actor = this.requirePermission('restaurant.view');
    const scope = this.branchAccess.sqlScope('c.branch_id', undefined, actor);
    const rows = this.db.query<any>(
      `SELECT c.id, c.name, c.check_type AS checkType, c.location, c.min_value AS minValue, c.max_value AS maxValue,
              c.unit, c.frequency_hours AS frequencyHours, c.is_active AS isActive,
              (SELECT l.recorded_at FROM restaurant_haccp_logs l WHERE l.checkpoint_id = c.id ORDER BY l.recorded_at DESC, l.rowid DESC LIMIT 1) AS lastLogAt,
              (SELECT l.passed FROM restaurant_haccp_logs l WHERE l.checkpoint_id = c.id ORDER BY l.recorded_at DESC, l.rowid DESC LIMIT 1) AS lastPassed
       FROM restaurant_haccp_checkpoints c
       WHERE ${scope.clause}${includeInactive ? '' : ' AND c.is_active = 1'} ORDER BY c.name`,
      scope.params
    );
    const now = Date.now();
    return rows.map((r) => {
      const last = r.lastLogAt ? new Date(String(r.lastLogAt).replace(' ', 'T') + (String(r.lastLogAt).includes('Z') ? '' : 'Z')).getTime() : null;
      return {
        id: r.id, name: r.name, checkType: r.checkType, location: r.location,
        minValue: r.minValue, maxValue: r.maxValue, unit: r.unit, frequencyHours: r.frequencyHours,
        isActive: r.isActive === 1, lastLogAt: r.lastLogAt ?? null,
        lastPassed: r.lastPassed == null ? null : r.lastPassed === 1,
        overdue: r.isActive === 1 && (last == null || now - last > r.frequencyHours * 3600_000),
      };
    });
  }

  public saveCheckpoint(input: {
    id?: string; name: string; checkType: HaccpCheckType; location?: string;
    minValue?: number | null; maxValue?: number | null; unit?: string; frequencyHours?: number; isActive?: boolean;
  }): string {
    const actor = this.requirePermission('restaurant.settings.manage');
    const name = input.name?.trim();
    if (!name) throw new Error('اسم نقطة المراقبة مطلوب.');
    if (input.checkType !== 'TEMPERATURE' && input.checkType !== 'CHECKLIST') throw new Error('نوع الفحص غير صالح.');
    const min = input.minValue ?? null; const max = input.maxValue ?? null;
    if (input.checkType === 'TEMPERATURE') {
      if (min == null && max == null) throw new Error('حدّد حدًا أدنى أو أعلى لدرجة الحرارة.');
      if (min != null && max != null && min > max) throw new Error('الحد الأدنى أكبر من الحد الأعلى.');
    }
    const freq = Math.max(1, Math.round(input.frequencyHours ?? 4));
    const branchId = this.branchAccess.getCurrentBranchId(actor);
    if (input.id) {
      const existing = this.db.query<{ branchId: string | null }>(`SELECT branch_id AS branchId FROM restaurant_haccp_checkpoints WHERE id = ?`, [input.id])[0];
      if (!existing) throw new Error('نقطة المراقبة غير موجودة.');
      if (existing.branchId) this.branchAccess.requireBranchAccess(existing.branchId, actor);
      this.db.run(
        `UPDATE restaurant_haccp_checkpoints SET name=?, check_type=?, location=?, min_value=?, max_value=?, unit=?, frequency_hours=?, is_active=?, updated_at=CURRENT_TIMESTAMP WHERE id=?`,
        [name, input.checkType, input.location?.trim() || null, min, max, input.unit ?? '°C', freq, input.isActive === false ? 0 : 1, input.id]
      );
      this.audit(actor, 'تعديل نقطة مراقبة HACCP', input.id, { name, min, max, freq });
      return input.id;
    }
    const id = `hcp_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    this.db.run(
      `INSERT INTO restaurant_haccp_checkpoints (id, branch_id, name, check_type, location, min_value, max_value, unit, frequency_hours, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
      [id, branchId, name, input.checkType, input.location?.trim() || null, min, max, input.unit ?? '°C', freq]
    );
    this.audit(actor, 'إنشاء نقطة مراقبة HACCP', id, { name, min, max, freq });
    return id;
  }

  /** Records a check. A failed check requires a corrective action and raises an audit entry. */
  public recordCheck(input: { checkpointId: string; value?: number | null; checklistOk?: boolean; notes?: string; correctiveAction?: string }): HaccpLog {
    const actor = this.requirePermission('restaurant.kitchen.manage');
    const cp = this.db.query<any>(
      `SELECT id, name, branch_id AS branchId, check_type AS checkType, min_value AS minValue, max_value AS maxValue, is_active AS isActive
       FROM restaurant_haccp_checkpoints WHERE id = ?`, [input.checkpointId])[0];
    if (!cp || cp.isActive !== 1) throw new Error('نقطة المراقبة غير موجودة أو غير نشطة.');
    if (cp.branchId) this.branchAccess.requireBranchAccess(cp.branchId, actor);
    const passed = evaluateHaccpReading(cp, input.value, input.checklistOk);
    const corrective = input.correctiveAction?.trim() || null;
    if (!passed && !corrective) throw new Error('الفحص غير مطابق: سجّل الإجراء التصحيحي.');
    const id = `hlg_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    const value = cp.checkType === 'TEMPERATURE' ? Number(input.value) : null;
    this.db.run(
      `INSERT INTO restaurant_haccp_logs (id, checkpoint_id, branch_id, value, passed, notes, corrective_action, recorded_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, cp.id, cp.branchId, value, passed ? 1 : 0, input.notes?.trim() || null, corrective, actor.id]
    );
    if (!passed) this.audit(actor, 'فحص HACCP غير مطابق', id, { checkpoint: cp.name, value, corrective });
    return this.getLogs({ checkpointId: cp.id, limit: 1 })[0];
  }

  public getLogs(filters: { checkpointId?: string; onlyFailed?: boolean; limit?: number } = {}): HaccpLog[] {
    const actor = this.requirePermission('restaurant.view');
    const scope = this.branchAccess.sqlScope('l.branch_id', undefined, actor);
    const clauses = [scope.clause]; const params: unknown[] = [...scope.params];
    if (filters.checkpointId) { clauses.push('l.checkpoint_id = ?'); params.push(filters.checkpointId); }
    if (filters.onlyFailed) clauses.push('l.passed = 0');
    const limit = Math.min(Math.max(filters.limit ?? 100, 1), 500);
    return this.db.query<any>(
      `SELECT l.id, l.checkpoint_id AS checkpointId, c.name AS checkpointName, l.value, l.passed, l.notes,
              l.corrective_action AS correctiveAction, u.full_name AS recordedByName, l.recorded_at AS recordedAt
       FROM restaurant_haccp_logs l JOIN restaurant_haccp_checkpoints c ON c.id = l.checkpoint_id
       LEFT JOIN users u ON u.id = l.recorded_by
       WHERE ${clauses.join(' AND ')} ORDER BY l.recorded_at DESC, l.rowid DESC LIMIT ${limit}`, params
    ).map((r) => ({ ...r, passed: r.passed === 1 }));
  }
}
