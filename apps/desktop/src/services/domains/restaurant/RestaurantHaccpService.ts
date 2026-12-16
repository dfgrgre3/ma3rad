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
  isCcp: boolean;
  category: string;
  regulatoryRef: string | null;
}

export type HaccpCategory = 'FRIDGE' | 'FREEZER' | 'COOKING' | 'COOLING' | 'RECEIVING' | 'SANITATION' | 'STORAGE' | 'GENERAL';
export const HACCP_CATEGORIES: HaccpCategory[] = ['FRIDGE', 'FREEZER', 'COOKING', 'COOLING', 'RECEIVING', 'SANITATION', 'STORAGE', 'GENERAL'];

export interface HaccpDevice {
  id: string; name: string; deviceType: string | null; serialNumber: string | null;
  lastCalibrationAt: string | null; calibrationDueAt: string | null; calibrationValid: boolean;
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
  deviceId: string | null;
  supplierName: string | null;
  lotNumber: string | null;
  warehouseId: string | null;
  correctiveOwner: string | null;
  correctiveDueAt: string | null;
  correctiveCompletedAt: string | null;
  correctiveCompletedBy: string | null;
  approvedBy: string | null;
  approvedAt: string | null;
  evidenceRef: string | null;
  /** Open violation: failed, not yet approved (closure requires documented correction + approval). */
  isOpenViolation: boolean;
  isCorrectiveOverdue: boolean;
}

export interface HaccpComplianceReport {
  totalChecks: number; passed: number; failed: number; passRate: number;
  openViolations: number; overdueCorrective: number; overdueCheckpoints: number;
  ccpCount: number; ccpFailed: number; devicesDueCalibration: number;
  chainValid: boolean; brokenAtLogId: string | null;
}

/** cyrb53-based chain hash (pure JS, no node crypto dependency). */
export function haccpHash(input: string): string {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < input.length; i++) { const ch = input.charCodeAt(i); h1 = Math.imul(h1 ^ ch, 2654435761); h2 = Math.imul(h2 ^ ch, 1597334677); }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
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

const n0 = (v: unknown) => Number(v) || 0;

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
              COALESCE(c.is_ccp, 0) AS isCcp, COALESCE(c.category, 'GENERAL') AS category, c.regulatory_ref AS regulatoryRef,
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
        isCcp: r.isCcp === 1, category: r.category ?? 'GENERAL', regulatoryRef: r.regulatoryRef ?? null,
      };
    });
  }

  public saveCheckpoint(input: {
    id?: string; name: string; checkType: HaccpCheckType; location?: string;
    minValue?: number | null; maxValue?: number | null; unit?: string; frequencyHours?: number; isActive?: boolean;
    isCcp?: boolean; category?: string; regulatoryRef?: string;
  }): string {
    const category = (input.category ?? 'GENERAL').toUpperCase();
    if (!(HACCP_CATEGORIES as string[]).includes(category)) throw new Error('فئة الفحص غير صالحة.');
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
        `UPDATE restaurant_haccp_checkpoints SET name=?, check_type=?, location=?, min_value=?, max_value=?, unit=?, frequency_hours=?, is_active=?, is_ccp=?, category=?, regulatory_ref=?, updated_at=CURRENT_TIMESTAMP WHERE id=?`,
        [name, input.checkType, input.location?.trim() || null, min, max, input.unit ?? '°C', freq, input.isActive === false ? 0 : 1, input.isCcp ? 1 : 0, category, input.regulatoryRef?.trim() || null, input.id]
      );
      this.audit(actor, 'تعديل نقطة مراقبة HACCP', input.id, { name, min, max, freq });
      return input.id;
    }
    const id = `hcp_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    this.db.run(
      `INSERT INTO restaurant_haccp_checkpoints (id, branch_id, name, check_type, location, min_value, max_value, unit, frequency_hours, is_active, is_ccp, category, regulatory_ref)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
      [id, branchId, name, input.checkType, input.location?.trim() || null, min, max, input.unit ?? '°C', freq, input.isCcp ? 1 : 0, category, input.regulatoryRef?.trim() || null]
    );
    this.audit(actor, 'إنشاء نقطة مراقبة HACCP', id, { name, min, max, freq });
    return id;
  }

  private deviceCalibrationValid(deviceId: string): boolean {
    try {
      const cal = this.db.query<{ dueAt: string; result: string }>(`SELECT due_at AS dueAt, result FROM restaurant_haccp_calibrations WHERE device_id = ? ORDER BY calibrated_at DESC LIMIT 1`, [deviceId])[0];
      return !!cal && cal.result === 'PASS' && Date.parse(cal.dueAt) >= Date.now();
    } catch { return false; }
  }

  /** Records a check (employee + server time + optional device/supplier/lot/warehouse). Failed = corrective action + owner mandatory; hash-chained, immutable. */
  public recordCheck(input: {
    checkpointId: string; value?: number | null; checklistOk?: boolean; notes?: string; correctiveAction?: string;
    correctiveOwner?: string; correctiveDueAt?: string | null; deviceId?: string | null;
    supplierName?: string; lotNumber?: string; warehouseId?: string | null; evidenceRef?: string;
  }): HaccpLog {
    const actor = this.requirePermission('restaurant.kitchen.manage');
    const cp = this.db.query<any>(
      `SELECT id, name, branch_id AS branchId, check_type AS checkType, min_value AS minValue, max_value AS maxValue, is_active AS isActive
       FROM restaurant_haccp_checkpoints WHERE id = ?`, [input.checkpointId])[0];
    if (!cp || cp.isActive !== 1) throw new Error('نقطة المراقبة غير موجودة أو غير نشطة.');
    if (cp.branchId) this.branchAccess.requireBranchAccess(cp.branchId, actor);
    if (input.deviceId) {
      const dev2 = this.db.query<{ branchId: string | null }>(`SELECT branch_id AS branchId FROM restaurant_haccp_devices WHERE id = ?`, [input.deviceId])[0];
      if (!dev2) throw new Error('جهاز القياس غير موجود.');
      if (dev2.branchId && cp.branchId && dev2.branchId !== cp.branchId) throw new Error('جهاز القياس لا يتبع فرع نقطة المراقبة.');
      if (dev2.branchId) this.branchAccess.requireBranchAccess(dev2.branchId, actor);
    }
    if (input.deviceId && !this.deviceCalibrationValid(input.deviceId)) throw new Error('جهاز القياس غير معاير أو انتهت معايرته — عايره قبل تسجيل القياس.');
    const passed = evaluateHaccpReading(cp, input.value, input.checklistOk);
    const corrective = input.correctiveAction?.trim() || null;
    if (!passed && !corrective) throw new Error('الفحص غير مطابق: سجّل الإجراء التصحيحي.');
    if (!passed && !input.correctiveOwner?.trim()) throw new Error('الفحص غير مطابق: حدّد المسؤول عن الإجراء التصحيحي.');
    const id = `hlg_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    const value = cp.checkType === 'TEMPERATURE' ? Number(input.value) : null;
    const due = !passed ? (input.correctiveDueAt || new Date(Date.now() + 24 * 3600_000).toISOString()) : null;
    const prev = this.db.query<{ rowHash: string | null }>(`SELECT row_hash AS rowHash FROM restaurant_haccp_logs ORDER BY rowid DESC LIMIT 1`)[0]?.rowHash ?? 'GENESIS';
    const payload = [id, cp.id, value ?? '', passed ? 1 : 0, corrective ?? '', actor.id, input.deviceId ?? '', input.lotNumber ?? '', input.supplierName ?? ''].join('|');
    const rowHash = haccpHash(`${prev}|${payload}`);
    this.db.run(
      `INSERT INTO restaurant_haccp_logs (id, checkpoint_id, branch_id, value, passed, notes, corrective_action, recorded_by, device_id, supplier_name, lot_number, warehouse_id, corrective_owner, corrective_due_at, evidence_ref, prev_hash, row_hash)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, cp.id, cp.branchId, value, passed ? 1 : 0, input.notes?.trim() || null, corrective, actor.id, input.deviceId || null, input.supplierName?.trim() || null, input.lotNumber?.trim() || null, input.warehouseId || null, input.correctiveOwner?.trim() || null, due, input.evidenceRef?.trim() || null, prev, rowHash],
    );
    if (!passed) this.audit(actor, 'فحص HACCP غير مطابق', id, { checkpoint: cp.name, value, corrective, owner: input.correctiveOwner, due });
    return this.getLogs({ checkpointId: cp.id, limit: 1 })[0];
  }

  /** Close the corrective action with evidence (photo/ref). Approval remains a separate step. */
  public completeCorrective(logId: string, evidenceRef?: string): HaccpLog {
    const actor = this.requirePermission('restaurant.kitchen.manage');
    const row = this.db.query<any>(`SELECT * FROM restaurant_haccp_logs WHERE id = ?`, [logId])[0];
    if (!row) throw new Error('سجل الفحص غير موجود.');
    if (row.branch_id) this.branchAccess.requireBranchAccess(row.branch_id, actor);
    if (row.passed === 1) throw new Error('هذا الفحص مطابق ولا يحتاج إجراءً تصحيحيًا.');
    if (row.corrective_completed_at) throw new Error('الإجراء التصحيحي مكتمل بالفعل — بانتظار الاعتماد.');
    this.db.run(`UPDATE restaurant_haccp_logs SET corrective_completed_at = CURRENT_TIMESTAMP, corrective_completed_by = ?, evidence_ref = COALESCE(?, evidence_ref) WHERE id = ?`, [actor.id, evidenceRef?.trim() || null, logId]);
    this.audit(actor, 'إكمال إجراء تصحيحي HACCP', logId, { evidenceRef: evidenceRef ?? null });
    return this.getLogs({ checkpointId: row.checkpoint_id }).find((l) => l.id === logId) ?? this.getLogs({ onlyFailed: true })[0];
  }

  /** Approve closure of a violation — requires settings permission and a different approver than recorder/completer. */
  public approveLog(logId: string): HaccpLog {
    const actor = this.requirePermission('restaurant.settings.manage');
    const row = this.db.query<any>(`SELECT * FROM restaurant_haccp_logs WHERE id = ?`, [logId])[0];
    if (!row) throw new Error('سجل الفحص غير موجود.');
    if (row.branch_id) this.branchAccess.requireBranchAccess(row.branch_id, actor);
    if (row.passed === 1) throw new Error('الفحص مطابق ولا يحتاج اعتمادًا.');
    if (!row.corrective_completed_at) throw new Error('لا اعتماد قبل اكتمال الإجراء التصحيحي الموثق.');
    if (row.approved_at) throw new Error('تم اعتماد هذا السجل بالفعل.');
    if (actor.id === row.recorded_by || actor.id === row.corrective_completed_by) throw new Error('لا يجوز اعتماد الفحص من مسجّله أو منفّذ التصحيح نفسه.');
    this.db.run(`UPDATE restaurant_haccp_logs SET approved_by = ?, approved_at = CURRENT_TIMESTAMP WHERE id = ?`, [actor.id, logId]);
    this.audit(actor, 'اعتماد إغلاق مخالفة HACCP', logId, {});
    return this.getLogs({ onlyFailed: true }).find((l) => l.id === logId)!;
  }

  public getOpenViolations(limit = 100): HaccpLog[] {
    return this.getLogs({ onlyFailed: true, limit }).filter((l) => l.isOpenViolation);
  }

  /** Tamper-evidence: recompute the hash chain in insertion order. */
  public verifyChain(): { valid: boolean; brokenAtLogId: string | null; checked: number } {
    let rows: any[] = [];
    try { rows = this.db.query<any>(`SELECT id, checkpoint_id AS checkpointId, value, passed, corrective_action AS correctiveAction, recorded_by AS recordedBy, device_id AS deviceId, lot_number AS lotNumber, supplier_name AS supplierName, prev_hash AS prevHash, row_hash AS rowHash FROM restaurant_haccp_logs ORDER BY rowid ASC`); } catch { return { valid: true, brokenAtLogId: null, checked: 0 }; }
    let prev = 'GENESIS';
    for (const r of rows) {
      if (!r.rowHash) continue; // pre-439 legacy rows are outside the chain
      const payload = [r.id, r.checkpointId, r.value ?? '', r.passed, r.correctiveAction ?? '', r.recordedBy ?? '', r.deviceId ?? '', r.lotNumber ?? '', r.supplierName ?? ''].join('|');
      if (r.prevHash !== prev || haccpHash(`${prev}|${payload}`) !== r.rowHash) return { valid: false, brokenAtLogId: r.id, checked: rows.length };
      prev = r.rowHash;
    }
    return { valid: true, brokenAtLogId: null, checked: rows.length };
  }

  public getComplianceReport(): HaccpComplianceReport {
    const actor = this.requirePermission('restaurant.view');
    const scope = this.branchAccess.sqlScope('branch_id', undefined, actor);
    const logs = this.db.query<any>(`SELECT passed, COUNT(*) AS n FROM restaurant_haccp_logs WHERE ${scope.clause} GROUP BY passed`, scope.params);
    const total = logs.reduce((s, r) => s + n0(r.n), 0); const passed = n0(logs.find((r) => r.passed === 1)?.n);
    const failed = total - passed;
    const cps = this.getCheckpoints();
    const open = this.getOpenViolations(500);
    let devicesDue = 0; try { devicesDue = this.getDevices().filter((d) => !d.calibrationValid).length; } catch { /* optional */ }
    const chain = this.verifyChain();
    return {
      totalChecks: total, passed, failed, passRate: total ? Math.round((passed / total) * 10000) / 100 : 100,
      openViolations: open.length, overdueCorrective: open.filter((l) => l.isCorrectiveOverdue).length,
      overdueCheckpoints: cps.filter((c) => c.overdue).length, ccpCount: cps.filter((c) => c.isCcp).length,
      ccpFailed: cps.filter((c) => c.isCcp && c.lastPassed === false).length, devicesDueCalibration: devicesDue,
      chainValid: chain.valid, brokenAtLogId: chain.brokenAtLogId,
    };
  }

  /** Live analytics snapshot for operational dashboards and the HACCP review page. */
  public getAnalyticsSnapshot(): {
    score: number;
    totalChecks: number;
    failedChecks: number;
    openViolations: number;
    overdueCheckpoints: number;
    devicesDueCalibration: number;
  } {
    const report = this.getComplianceReport();
    const score = report.totalChecks === 0
      ? 100
      : Math.round((report.passed / report.totalChecks) * 1000) / 10;
    return {
      score,
      totalChecks: report.totalChecks,
      failedChecks: report.failed,
      openViolations: report.openViolations,
      overdueCheckpoints: report.overdueCheckpoints,
      devicesDueCalibration: report.devicesDueCalibration,
    };
  }

  // ── Devices & calibration ──
  public getDevices(): HaccpDevice[] {
    const actor = this.requirePermission('restaurant.view');
    const scope = this.branchAccess.sqlScope('d.branch_id', undefined, actor);
    const rows = this.db.query<any>(`SELECT d.id, d.name, d.device_type AS deviceType, d.serial_number AS serialNumber FROM restaurant_haccp_devices d WHERE ${scope.clause} ORDER BY d.name`, scope.params);
    return rows.map((d) => {
      const cal = this.db.query<{ calibratedAt: string; dueAt: string; result: string }>(`SELECT calibrated_at AS calibratedAt, due_at AS dueAt, result FROM restaurant_haccp_calibrations WHERE device_id = ? ORDER BY calibrated_at DESC LIMIT 1`, [d.id])[0];
      return { id: d.id, name: d.name, deviceType: d.deviceType ?? null, serialNumber: d.serialNumber ?? null, lastCalibrationAt: cal?.calibratedAt ?? null, calibrationDueAt: cal?.dueAt ?? null, calibrationValid: !!cal && cal.result === 'PASS' && Date.parse(cal.dueAt) >= Date.now() };
    });
  }

  public saveDevice(input: { id?: string; name: string; deviceType?: string; serialNumber?: string }): string {
    const actor = this.requirePermission('restaurant.settings.manage');
    if (!input.name?.trim()) throw new Error('اسم الجهاز مطلوب.');
    if (input.id) { const dev = this.db.query<{ branchId: string | null }>(`SELECT branch_id AS branchId FROM restaurant_haccp_devices WHERE id = ?`, [input.id])[0]; if (!dev) throw new Error('جهاز القياس غير موجود.'); if (dev.branchId) this.branchAccess.requireBranchAccess(dev.branchId, actor); this.db.run(`UPDATE restaurant_haccp_devices SET name=?, device_type=?, serial_number=? WHERE id=?`, [input.name.trim(), input.deviceType?.trim() || null, input.serialNumber?.trim() || null, input.id]); this.audit(actor, 'تعديل جهاز قياس HACCP', input.id, { name: input.name }); return input.id; }
    const id = `hdev_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    this.db.run(`INSERT INTO restaurant_haccp_devices (id, branch_id, name, device_type, serial_number) VALUES (?, ?, ?, ?, ?)`, [id, this.branchAccess.getCurrentBranchId(actor), input.name.trim(), input.deviceType?.trim() || null, input.serialNumber?.trim() || null]);
    this.audit(actor, 'إنشاء جهاز قياس HACCP', id, { name: input.name });
    return id;
  }

  public recordCalibration(input: { deviceId: string; calibratedAt?: string; dueAt: string; result?: 'PASS' | 'FAIL'; notes?: string }): void {
    const actor = this.requirePermission('restaurant.settings.manage');
    const dev = this.db.query<{ branchId: string | null }>(`SELECT branch_id AS branchId FROM restaurant_haccp_devices WHERE id = ?`, [input.deviceId])[0];
    if (!dev) throw new Error('جهاز القياس غير موجود.');
    if (dev.branchId) this.branchAccess.requireBranchAccess(dev.branchId, actor);
    else if (this.branchAccess.getAccessibleBranchIds(actor) !== null) throw new Error('جهاز القياس غير مرتبط بفرع — المعايرة للإدارة المركزية فقط.');
    if (!input.dueAt || Number.isNaN(Date.parse(input.dueAt))) throw new Error('تاريخ انتهاء المعايرة مطلوب.');
    const id = `hcal_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    this.db.run(`INSERT INTO restaurant_haccp_calibrations (id, device_id, calibrated_at, due_at, result, notes, calibrated_by) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [id, input.deviceId, input.calibratedAt || new Date().toISOString().slice(0, 10), input.dueAt, input.result === 'FAIL' ? 'FAIL' : 'PASS', input.notes?.trim() || null, actor.id]);
    this.audit(actor, 'معايرة جهاز HACCP', id, { deviceId: input.deviceId, dueAt: input.dueAt, result: input.result ?? 'PASS' });
  }

  /** Default schedule by equipment/material type (editable afterwards; limits are the common food-code defaults). */
  public seedDefaultCheckpoints(): number {
    this.requirePermission('restaurant.settings.manage');
    const defs: Array<Parameters<RestaurantHaccpService['saveCheckpoint']>[0]> = [
      { name: 'ثلاجة المواد الخام', checkType: 'TEMPERATURE', category: 'FRIDGE', isCcp: true, location: 'ثلاجة', minValue: -2, maxValue: 5, frequencyHours: 4, regulatoryRef: 'حد أقصى 5°م (كود الغذاء)' },
      { name: 'فريزر التجميد', checkType: 'TEMPERATURE', category: 'FREEZER', isCcp: true, location: 'فريزر', maxValue: -18, frequencyHours: 4, regulatoryRef: 'حد أقصى −18°م' },
      { name: 'حرارة الطهي (اللحوم)', checkType: 'TEMPERATURE', category: 'COOKING', isCcp: true, location: 'مطبخ', minValue: 75, frequencyHours: 2, regulatoryRef: 'حد أدنى 75°م عند التشغيل' },
      { name: 'تبريد سريع بعد الطهي', checkType: 'TEMPERATURE', category: 'COOLING', isCcp: true, location: 'مطبخ', maxValue: 5, frequencyHours: 2, regulatoryRef: '≤5°م خلال التبريد' },
      { name: 'فحص استلام الخامات', checkType: 'CHECKLIST', category: 'RECEIVING', isCcp: false, location: 'منطقة استلام', frequencyHours: 8 },
      { name: 'نظافة وتعقيم الأسطح', checkType: 'CHECKLIST', category: 'SANITATION', isCcp: false, location: 'مطبخ', frequencyHours: 4 },
      { name: 'حرارة بوفيه التقديم الساخن', checkType: 'TEMPERATURE', category: 'STORAGE', isCcp: true, location: 'تقديم', minValue: 63, frequencyHours: 2, regulatoryRef: 'حد أدنى 63°م للتقديم الساخن' },
    ];
    let created = 0;
    for (const d of defs) { if (!this.getCheckpoints(true).some((c) => c.name === d.name)) { this.saveCheckpoint(d); created++; } }
    return created;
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
              l.corrective_action AS correctiveAction, u.full_name AS recordedByName, l.recorded_at AS recordedAt,
              l.device_id AS deviceId, l.supplier_name AS supplierName, l.lot_number AS lotNumber, l.warehouse_id AS warehouseId,
              l.corrective_owner AS correctiveOwner, l.corrective_due_at AS correctiveDueAt,
              l.corrective_completed_at AS correctiveCompletedAt, l.corrective_completed_by AS correctiveCompletedBy,
              l.approved_by AS approvedBy, l.approved_at AS approvedAt, l.evidence_ref AS evidenceRef
       FROM restaurant_haccp_logs l JOIN restaurant_haccp_checkpoints c ON c.id = l.checkpoint_id
       LEFT JOIN users u ON u.id = l.recorded_by
       WHERE ${clauses.join(' AND ')} ORDER BY l.recorded_at DESC, l.rowid DESC LIMIT ${limit}`, params
    ).map((r) => {
      const passed = r.passed === 1;
      const now = Date.now();
      const dueMs = r.correctiveDueAt ? Date.parse(String(r.correctiveDueAt).replace(' ', 'T')) : null;
      return {
        ...r, passed,
        isOpenViolation: !passed && !r.approvedAt,
        isCorrectiveOverdue: !passed && !r.correctiveCompletedAt && dueMs != null && dueMs < now,
      };
    });
  }
}
