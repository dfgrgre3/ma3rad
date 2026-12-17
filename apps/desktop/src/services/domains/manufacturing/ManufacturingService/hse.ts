import { v4 as uuidv4 } from 'uuid';
import { localDateString } from '../../../../utils/shared/date';
import type { ManufacturingContext } from './context';
import { assertDate } from './shared';

export interface HseIncident {
  id: string; branchId: string | null; incidentDate: string;
  incidentType: string; severity: string; description: string;
  location: string | null; workCenterId: string | null; workCenterName?: string | null;
  productionOrderId: string | null; injuredEmployeeId: string | null;
  injuredEmployeeName?: string | null;
  lostTimeHours: number; correctiveAction: string | null;
  status: 'OPEN' | 'INVESTIGATING' | 'CLOSED';
  reportedBy: string | null; createdAt: string; updatedAt: string;
}

export interface HsePermit {
  id: string; branchId: string; permitNumber: string; permitType: string;
  title: string; location: string | null; workCenterId: string | null;
  validFrom: string; validTo: string;
  status: 'REQUESTED' | 'APPROVED' | 'ACTIVE' | 'EXPIRED' | 'CANCELLED' | 'CLOSED';
  requestedBy: string | null; approvedBy: string | null; approvedAt: string | null;
  conditions: string | null; createdAt: string; updatedAt: string;
}

export interface HseInspection {
  id: string; branchId: string | null; inspectionDate: string;
  area: string; inspectionType: string; result: 'PASS' | 'FAIL' | 'CONDITIONAL';
  findings: string | null; correctiveAction: string | null;
  inspectorId: string | null; inspectorName?: string | null;
  workCenterId: string | null; workCenterName?: string | null;
  createdAt: string;
}

export interface HseTraining {
  id: string; branchId: string | null; employeeId: string;
  employeeName?: string | null; trainingName: string; provider: string | null;
  trainingDate: string; expiryDate: string | null;
  certificateRef: string | null;
  status: 'SCHEDULED' | 'COMPLETED' | 'EXPIRED' | 'CANCELLED';
  notes: string | null; createdAt: string;
}

const INCIDENT_TYPES = ['INJURY', 'NEAR_MISS', 'PROPERTY_DAMAGE', 'ENVIRONMENTAL', 'ILLNESS', 'OTHER'];
const SEVERITIES = ['MINOR', 'MODERATE', 'SERIOUS', 'CRITICAL'];
const PERMIT_TYPES = ['HOT_WORK', 'CONFINED_SPACE', 'HEIGHT', 'ELECTRICAL', 'EXCAVATION', 'OTHER'];
const INSPECTION_TYPES = ['GENERAL', 'FIRE', 'ELECTRICAL', 'HOUSEKEEPING', 'PPE', 'MACHINERY', 'ENVIRONMENTAL', 'OTHER'];
const TRAINING_STATUSES = ['SCHEDULED', 'COMPLETED', 'EXPIRED', 'CANCELLED'];

/**
 * HSE records: incidents, work permits, safety inspections and training.
 * Read access mirrors maintenance viewers; writes need manage-level rights.
 */
export class HseModule {
  private readonly ctx: ManufacturingContext;
  constructor(ctx: ManufacturingContext) { this.ctx = ctx; }

  private requireView() {
    return this.ctx.requireAny(['manufacturing.view', 'manufacturing.maintenance.view', 'manufacturing.orders.view']);
  }
  private requireManage() {
    return this.ctx.requireAny(['manufacturing.manage', 'manufacturing.maintenance.manage']);
  }
  private branchOrDefault(actor: any, branchId?: string | null): string {
    const branch = branchId || this.ctx.branchAccess.getDefaultAccessibleBranchId(actor);
    this.ctx.branchAccess.requireBranchAccess(branch, actor);
    return branch;
  }

  // ── Incidents ────────────────────────────────────────────────────────────

  public getHseIncidents(filter?: { status?: string; branchId?: string; siteId?: string }): HseIncident[] {
    const actor = this.requireView();
    const scope = this.ctx.branchAccess.sqlScope('i.branch_id', undefined, actor);
    const conditions = [scope.clause];
    const params: Array<string> = [...scope.params];
    if (filter?.status) { conditions.push('i.status = ?'); params.push(filter.status); }
    if (filter?.branchId) { conditions.push('i.branch_id = ?'); params.push(filter.branchId); }
    const site = this.ctx.siteScope(filter?.siteId, 'i');
    if (site) { conditions.push(site.clause); params.push(...site.params); }
    return this.ctx.db.query<HseIncident>(
      `SELECT i.*, wc.name AS workCenterName, emp.full_name AS injuredEmployeeName
       FROM hse_incidents i
       LEFT JOIN work_centers wc ON wc.id = i.work_center_id
       LEFT JOIN employees emp ON emp.id = i.injured_employee_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY i.incident_date DESC, i.created_at DESC`,
      params
    );
  }

  public async createHseIncident(input: {
    incidentDate: string; incidentType?: string; severity?: string; description: string;
    location?: string; workCenterId?: string; productionOrderId?: string;
    injuredEmployeeId?: string; lostTimeHours?: number; correctiveAction?: string;
    branchId?: string;
    /** Stable key for a submit attempt: retries return the same incident instead of duplicating it. */
    idempotencyKey?: string;
  }): Promise<HseIncident> {
    this.ctx.guardWrites();
    const actor = this.requireManage();
    const prior = this.ctx.idempotentPrior('HSE_INCIDENT_CREATE', input.idempotencyKey);
    if (prior) return this.getHseIncidents().find((row) => row.id === prior)!;
    if (!input.description?.trim()) throw new Error('وصف الحادث مطلوب.');
    assertDate(input.incidentDate, 'تاريخ الحادث');
    const incidentType = input.incidentType || 'INJURY';
    const severity = input.severity || 'MINOR';
    if (!INCIDENT_TYPES.includes(incidentType)) throw new Error('نوع الحادث غير صالح.');
    if (!SEVERITIES.includes(severity)) throw new Error('درجة الخطورة غير صالحة.');
    const branchId = this.branchOrDefault(actor, input.branchId);
    const id = `hsi_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    const now = new Date().toISOString();
    const siteId = this.ctx.siteIdForWorkCenter(input.workCenterId) || this.ctx.siteIdForBranch(branchId);
    await this.ctx.db.executeDurableTransaction(async (db) => {
      db.run(
        `INSERT INTO hse_incidents
          (id, branch_id, site_id, incident_date, incident_type, severity, description, location,
           work_center_id, production_order_id, injured_employee_id, lost_time_hours,
           corrective_action, status, reported_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'OPEN', ?, ?, ?)`,
        [
          id, branchId, siteId, input.incidentDate, incidentType, severity, input.description.trim(),
          input.location?.trim() || null, input.workCenterId || null, input.productionOrderId || null,
          input.injuredEmployeeId || null, Number(input.lostTimeHours) || 0,
          input.correctiveAction?.trim() || null, actor.id, now, now,
        ]
      );
      this.ctx.audit('تسجيل حادث سلامة', id, { incidentType, severity });
      this.ctx.rememberIdempotent('HSE_INCIDENT_CREATE', input.idempotencyKey, id);
    });
    return this.getHseIncidents().find((row) => row.id === id)!;
  }

  public async updateHseIncidentStatus(id: string, status: 'OPEN' | 'INVESTIGATING' | 'CLOSED', correctiveAction?: string): Promise<HseIncident> {
    this.ctx.guardWrites();
    const actor = this.requireManage();
    const row = this.ctx.db.query<any>(`SELECT * FROM hse_incidents WHERE id = ?`, [id])[0];
    if (!row) throw new Error('الحادث غير موجود.');
    if (row.branch_id) this.ctx.branchAccess.requireBranchAccess(row.branch_id, actor);
    if (!['OPEN', 'INVESTIGATING', 'CLOSED'].includes(status)) throw new Error('حالة الحادث غير صالحة.');
    await this.ctx.db.executeDurableTransaction(async (db) => {
      db.run(
        `UPDATE hse_incidents SET status = ?, corrective_action = COALESCE(?, corrective_action), updated_at = ? WHERE id = ?`,
        [status, correctiveAction?.trim() || null, new Date().toISOString(), id]
      );
      this.ctx.audit('تحديث حالة حادث سلامة', id, { status });
    });
    return this.getHseIncidents().find((item) => item.id === id)!;
  }

  // ── Permits ──────────────────────────────────────────────────────────────

  public getHsePermits(filter?: { status?: string; siteId?: string }): HsePermit[] {
    const actor = this.requireView();
    const scope = this.ctx.branchAccess.sqlScope('p.branch_id', undefined, actor);
    const conditions = [scope.clause];
    const params: Array<string> = [...scope.params];
    if (filter?.status) { conditions.push('p.status = ?'); params.push(filter.status); }
    const site = this.ctx.siteScope(filter?.siteId, 'p');
    if (site) { conditions.push(site.clause); params.push(...site.params); }
    return this.ctx.db.query<HsePermit>(
      `SELECT p.* FROM hse_permits p WHERE ${conditions.join(' AND ')}
       ORDER BY p.valid_to, p.created_at DESC`,
      params
    );
  }

  public async createHsePermit(input: {
    permitType?: string; title: string; location?: string; workCenterId?: string;
    validFrom: string; validTo: string; conditions?: string; branchId?: string;
  }): Promise<HsePermit> {
    this.ctx.guardWrites();
    const actor = this.requireManage();
    if (!input.title?.trim()) throw new Error('عنوان التصريح مطلوب.');
    assertDate(input.validFrom, 'بداية السريان');
    assertDate(input.validTo, 'نهاية السريان');
    if (input.validTo < input.validFrom) throw new Error('نهاية السريان يجب أن تكون بعد البداية.');
    const permitType = input.permitType || 'HOT_WORK';
    if (!PERMIT_TYPES.includes(permitType)) throw new Error('نوع التصريح غير صالح.');
    const branchId = this.branchOrDefault(actor, input.branchId);
    const id = `hsp_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    const siteId = this.ctx.siteIdForWorkCenter(input.workCenterId) || this.ctx.siteIdForBranch(branchId);
    const permitNumber = `HSE-${new Date().getFullYear()}-${String(this.ctx.db.query<{ c: number }>(
      `SELECT COUNT(*) AS c FROM hse_permits WHERE branch_id = ?`, [branchId]
    )[0]?.c || 0 + 1).padStart(4, '0')}`;
    const now = new Date().toISOString();
    await this.ctx.db.executeDurableTransaction(async (db) => {
      db.run(
        `INSERT INTO hse_permits
          (id, branch_id, site_id, permit_number, permit_type, title, location, work_center_id,
           valid_from, valid_to, status, requested_by, conditions, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'REQUESTED', ?, ?, ?, ?)`,
        [
          id, branchId, siteId, permitNumber, permitType, input.title.trim(),
          input.location?.trim() || null, input.workCenterId || null,
          input.validFrom, input.validTo, actor.id,
          input.conditions?.trim() || null, now, now,
        ]
      );
      this.ctx.audit('طلب تصريح عمل خطرة', id, { permitType });
    });
    return this.getHsePermits().find((row) => row.id === id)!;
  }

  public async approveHsePermit(id: string, conditions?: string): Promise<HsePermit> {
    this.ctx.guardWrites();
    const actor = this.requireManage();
    const row = this.ctx.db.query<any>(`SELECT * FROM hse_permits WHERE id = ?`, [id])[0];
    if (!row) throw new Error('التصريح غير موجود.');
    this.ctx.branchAccess.requireBranchAccess(row.branch_id, actor);
    if (row.status !== 'REQUESTED') throw new Error('لا يمكن اعتماد تصريح ليس في حالة طلب.');
    const now = new Date().toISOString();
    await this.ctx.db.executeDurableTransaction(async (db) => {
      db.run(
        `UPDATE hse_permits SET status = 'ACTIVE', approved_by = ?, approved_at = ?,
          conditions = COALESCE(?, conditions), updated_at = ? WHERE id = ?`,
        [actor.id, now, conditions?.trim() || null, now, id]
      );
      this.ctx.audit('اعتماد تصريح عمل خطرة', id, {});
    });
    return this.getHsePermits().find((item) => item.id === id)!;
  }

  public async cancelHsePermit(id: string): Promise<HsePermit> {
    this.ctx.guardWrites();
    const actor = this.requireManage();
    const row = this.ctx.db.query<any>(`SELECT * FROM hse_permits WHERE id = ?`, [id])[0];
    if (!row) throw new Error('التصريح غير موجود.');
    this.ctx.branchAccess.requireBranchAccess(row.branch_id, actor);
    if (['CLOSED', 'CANCELLED'].includes(row.status)) throw new Error('التصريح مغلق أو ملغى بالفعل.');
    await this.ctx.db.executeDurableTransaction(async (db) => {
      db.run(
        `UPDATE hse_permits SET status = 'CANCELLED', updated_at = ? WHERE id = ?`,
        [new Date().toISOString(), id]
      );
      this.ctx.audit('إلغاء تصريح عمل خطرة', id, {});
    });
    return this.getHsePermits().find((item) => item.id === id)!;
  }

  /** Permits expiring within N days plus already-expired ACTIVE ones. */
  public getHsePermitAlerts(withinDays = 7, siteId?: string): { expiring: HsePermit[]; expired: HsePermit[] } {
    const actor = this.requireView();
    const today = localDateString();
    const horizon = new Date(`${today}T00:00:00Z`);
    horizon.setUTCDate(horizon.getUTCDate() + withinDays);
    const horizonStr = horizon.toISOString().slice(0, 10);
    const scope = this.ctx.branchAccess.sqlScope('p.branch_id', undefined, actor);
    const site = this.ctx.siteScope(siteId, 'p');
    const siteClause = site ? ` AND ${site.clause}` : '';
    const rows = this.ctx.db.query<HsePermit>(
      `SELECT p.* FROM hse_permits p
       WHERE ${scope.clause} AND p.status IN ('REQUESTED','ACTIVE','APPROVED')
         AND p.valid_to <= ?${siteClause}
       ORDER BY p.valid_to`,
      [...scope.params, horizonStr, ...(site?.params ?? [])]
    );
    return {
      expired: rows.filter((row) => row.validTo < today),
      expiring: rows.filter((row) => row.validTo >= today),
    };
  }

  // ── Inspections ──────────────────────────────────────────────────────────

  public getHseInspections(filter?: { result?: string; siteId?: string }): HseInspection[] {
    const actor = this.requireView();
    const scope = this.ctx.branchAccess.sqlScope('i.branch_id', undefined, actor);
    const conditions = [scope.clause];
    const params: Array<string> = [...scope.params];
    if (filter?.result) { conditions.push('i.result = ?'); params.push(filter.result); }
    const site = this.ctx.siteScope(filter?.siteId, 'i');
    if (site) { conditions.push(site.clause); params.push(...site.params); }
    return this.ctx.db.query<HseInspection>(
      `SELECT i.*, emp.full_name AS inspectorName, wc.name AS workCenterName
       FROM hse_inspections i
       LEFT JOIN employees emp ON emp.id = i.inspector_id
       LEFT JOIN work_centers wc ON wc.id = i.work_center_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY i.inspection_date DESC, i.created_at DESC`,
      params
    );
  }

  public async createHseInspection(input: {
    inspectionDate: string; area: string; inspectionType?: string; result?: string;
    findings?: string; correctiveAction?: string; inspectorId?: string;
    workCenterId?: string; branchId?: string;
  }): Promise<HseInspection> {
    this.ctx.guardWrites();
    const actor = this.requireManage();
    if (!input.area?.trim()) throw new Error('منطقة الفحص مطلوبة.');
    assertDate(input.inspectionDate, 'تاريخ الفحص');
    const inspectionType = input.inspectionType || 'GENERAL';
    const result = input.result || 'PASS';
    if (!INSPECTION_TYPES.includes(inspectionType)) throw new Error('نوع الفحص غير صالح.');
    if (!['PASS', 'FAIL', 'CONDITIONAL'].includes(result)) throw new Error('نتيجة الفحص غير صالحة.');
    const branchId = this.branchOrDefault(actor, input.branchId);
    const id = `hse_i_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    const siteId = this.ctx.siteIdForWorkCenter(input.workCenterId) || this.ctx.siteIdForBranch(branchId);
    await this.ctx.db.executeDurableTransaction(async (db) => {
      db.run(
        `INSERT INTO hse_inspections
          (id, branch_id, site_id, inspection_date, area, inspection_type, result, findings,
           corrective_action, inspector_id, work_center_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id, branchId, siteId, input.inspectionDate, input.area.trim(), inspectionType, result,
          input.findings?.trim() || null, input.correctiveAction?.trim() || null,
          input.inspectorId || null, input.workCenterId || null, new Date().toISOString(),
        ]
      );
      this.ctx.audit('تسجيل فحص سلامة', id, { result });
    });
    return this.getHseInspections().find((row) => row.id === id)!;
  }

  // ── Trainings ────────────────────────────────────────────────────────────

  public getHseTrainings(filter?: { employeeId?: string; expiringWithinDays?: number; siteId?: string }): HseTraining[] {
    const actor = this.requireView();
    const scope = this.ctx.branchAccess.sqlScope('t.branch_id', undefined, actor);
    const conditions = [scope.clause];
    const params: Array<string> = [...scope.params];
    if (filter?.employeeId) { conditions.push('t.employee_id = ?'); params.push(filter.employeeId); }
    const site = this.ctx.siteScope(filter?.siteId, 't');
    if (site) { conditions.push(site.clause); params.push(...site.params); }
    if (filter?.expiringWithinDays) {
      const horizon = new Date(`${localDateString()}T00:00:00Z`);
      horizon.setUTCDate(horizon.getUTCDate() + filter.expiringWithinDays);
      conditions.push(`t.expiry_date IS NOT NULL AND t.expiry_date <= ? AND t.status = 'COMPLETED'`);
      params.push(horizon.toISOString().slice(0, 10));
    }
    return this.ctx.db.query<HseTraining>(
      `SELECT t.*, emp.full_name AS employeeName
       FROM hse_trainings t
       JOIN employees emp ON emp.id = t.employee_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY t.expiry_date IS NULL, t.expiry_date, t.training_date DESC`,
      params
    );
  }

  public async createHseTraining(input: {
    employeeId: string; trainingName: string; provider?: string; trainingDate: string;
    expiryDate?: string; certificateRef?: string; status?: string; notes?: string; branchId?: string;
  }): Promise<HseTraining> {
    this.ctx.guardWrites();
    const actor = this.requireManage();
    if (!input.trainingName?.trim()) throw new Error('اسم التدريب مطلوب.');
    assertDate(input.trainingDate, 'تاريخ التدريب');
    assertDate(input.expiryDate, 'تاريخ الانتهاء');
    const employee = this.ctx.db.query<{ id: string }>(`SELECT id FROM employees WHERE id = ?`, [input.employeeId])[0];
    if (!employee) throw new Error('الموظف المحدد غير موجود.');
    const status = input.status || 'COMPLETED';
    if (!TRAINING_STATUSES.includes(status)) throw new Error('حالة التدريب غير صالحة.');
    const branchId = this.branchOrDefault(actor, input.branchId);
    const id = `hst_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    const siteId = this.ctx.siteIdForBranch(branchId);
    await this.ctx.db.executeDurableTransaction(async (db) => {
      db.run(
        `INSERT INTO hse_trainings
          (id, branch_id, site_id, employee_id, training_name, provider, training_date,
           expiry_date, certificate_ref, status, notes, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id, branchId, siteId, input.employeeId, input.trainingName.trim(),
          input.provider?.trim() || null, input.trainingDate,
          input.expiryDate || null, input.certificateRef?.trim() || null,
          status, input.notes?.trim() || null, new Date().toISOString(),
        ]
      );
      this.ctx.audit('تسجيل تدريب سلامة', id, { trainingName: input.trainingName });
    });
    return this.getHseTrainings().find((row) => row.id === id)!;
  }

  // ── Risk register / JSA ─────────────────────────────────────────────────

  private mapRisk(r: any) {
    return {
      id: r.id, area: r.area, productionLineId: r.production_line_id ?? null, workCenterId: r.work_center_id ?? null,
      workCenterName: r.workCenterName ?? null, lineName: r.lineName ?? null,
      hazard: r.hazard, category: r.category,
      likelihood: Number(r.likelihood) || 1, severity: Number(r.severity) || 1, riskScore: Number(r.risk_score) || 0,
      controls: r.controls ?? null,
      residualLikelihood: r.residual_likelihood == null ? null : Number(r.residual_likelihood),
      residualSeverity: r.residual_severity == null ? null : Number(r.residual_severity),
      residualScore: r.residual_score == null ? null : Number(r.residual_score),
      ownerName: r.owner_name ?? null, reviewDate: r.review_date ?? null, status: r.status,
      branchId: r.branch_id ?? null, siteId: r.site_id ?? null, createdAt: r.created_at, updatedAt: r.updated_at,
    };
  }

  public getRiskRegister(filter?: { siteId?: string; workCenterId?: string; productionLineId?: string; status?: string }) {
    const actor = this.requireView();
    const scope = this.ctx.branchAccess.sqlScope('r.branch_id', undefined, actor);
    const conditions = [scope.clause];
    const params: any[] = [...scope.params];
    if (filter?.workCenterId) { conditions.push('r.work_center_id = ?'); params.push(filter.workCenterId); }
    if (filter?.productionLineId) { conditions.push('r.production_line_id = ?'); params.push(filter.productionLineId); }
    if (filter?.status) { conditions.push('r.status = ?'); params.push(filter.status); }
    const site = this.ctx.siteScope(filter?.siteId, 'r');
    if (site) { conditions.push(site.clause); params.push(...site.params); }
    return this.ctx.db.query<any>(
      `SELECT r.*, wc.name AS workCenterName, pl.name AS lineName
       FROM hse_risk_register r
       LEFT JOIN work_centers wc ON wc.id = r.work_center_id
       LEFT JOIN production_lines pl ON pl.id = r.production_line_id
       WHERE ${conditions.join(' AND ')} ORDER BY r.risk_score DESC, r.created_at DESC`, params
    ).map((r) => this.mapRisk(r));
  }

  public saveRisk(input: {
    id?: string; area: string; productionLineId?: string; workCenterId?: string; hazard: string; category?: string;
    likelihood: number; severity: number; controls?: string; residualLikelihood?: number; residualSeverity?: number;
    ownerName?: string; reviewDate?: string; status?: string;
  }) {
    this.ctx.guardWrites();
    const actor = this.requireManage();
    if (!input.area?.trim() || !input.hazard?.trim()) throw new Error('المنطقة ووصف الخطر مطلوبان.');
    const likelihood = Number(input.likelihood);
    const severity = Number(input.severity);
    if (!Number.isInteger(likelihood) || likelihood < 1 || likelihood > 5) throw new Error('احتمالية الخطر يجب أن تكون من 1 إلى 5.');
    if (!Number.isInteger(severity) || severity < 1 || severity > 5) throw new Error('شدة الخطر يجب أن تكون من 1 إلى 5.');
    if (input.residualLikelihood != null && (input.residualLikelihood < 1 || input.residualLikelihood > 5)) throw new Error('احتمالية الخطر المتبقي غير صالحة.');
    if (input.residualSeverity != null && (input.residualSeverity < 1 || input.residualSeverity > 5)) throw new Error('شدة الخطر المتبقي غير صالحة.');
    if (input.workCenterId && !this.ctx.db.query<any>('SELECT id FROM work_centers WHERE id = ?', [input.workCenterId])[0]) throw new Error('مركز العمل غير موجود.');
    if (input.productionLineId && !this.ctx.db.query<any>('SELECT id FROM production_lines WHERE id = ?', [input.productionLineId])[0]) throw new Error('خط الإنتاج غير موجود.');
    const branchId = this.ctx.branchAccess.getCurrentBranchId(actor) || this.ctx.branchAccess.getDefaultAccessibleBranchId(actor);
    const siteId = this.ctx.siteIdForWorkCenter(input.workCenterId) || this.ctx.siteIdForBranch(branchId);
    const riskScore = likelihood * severity;
    const residualScore = input.residualLikelihood != null && input.residualSeverity != null
      ? input.residualLikelihood * input.residualSeverity : null;
    const existing = input.id ? this.ctx.db.query<any>('SELECT * FROM hse_risk_register WHERE id = ?', [input.id])[0] : null;
    if (input.id && !existing) throw new Error('سجل الخطر غير موجود.');
    const id = input.id || `risk_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    const now = new Date().toISOString();
    if (existing) {
      this.ctx.db.run(
        `UPDATE hse_risk_register SET area=?, production_line_id=?, work_center_id=?, hazard=?, category=?, likelihood=?, severity=?,
           risk_score=?, controls=?, residual_likelihood=?, residual_severity=?, residual_score=?, owner_name=?, review_date=?,
           status=?, updated_at=? WHERE id=?`,
        [input.area.trim(), input.productionLineId || null, input.workCenterId || null, input.hazard.trim(),
         input.category || existing.category, likelihood, severity, riskScore, input.controls?.trim() || null,
         input.residualLikelihood ?? null, input.residualSeverity ?? null, residualScore,
         input.ownerName?.trim() || null, input.reviewDate || null, input.status || existing.status, now, id]);
    } else {
      this.ctx.db.run(
        `INSERT INTO hse_risk_register
          (id, area, production_line_id, work_center_id, hazard, category, likelihood, severity, risk_score, controls,
           residual_likelihood, residual_severity, residual_score, owner_name, review_date, status, branch_id, site_id, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, input.area.trim(), input.productionLineId || null, input.workCenterId || null, input.hazard.trim(),
         input.category || 'MECHANICAL', likelihood, severity, riskScore, input.controls?.trim() || null,
         input.residualLikelihood ?? null, input.residualSeverity ?? null, residualScore,
         input.ownerName?.trim() || null, input.reviewDate || null, input.status || 'OPEN', branchId, siteId,
         actor.id, now, now]);
    }
    this.ctx.audit('حفظ خطر HSE', id, { hazard: input.hazard, riskScore });
    return this.getRiskRegister().find((r) => r.id === id)!;
  }

  public getJsa(riskId?: string) {
    this.requireView();
    return this.ctx.db.query<any>(
      `SELECT id, risk_id AS riskId, job_title AS jobTitle, work_center_id AS workCenterId, steps_json AS stepsJson,
              ppe, tools, prepared_by AS preparedBy, approved_by AS approvedBy, approved_at AS approvedAt, created_at AS createdAt
       FROM hse_jsa ${riskId ? 'WHERE risk_id = ?' : ''} ORDER BY created_at DESC`, riskId ? [riskId] : []
    ).map((r) => ({ ...r, steps: (() => { try { const v = JSON.parse(r.stepsJson); return Array.isArray(v) ? v : []; } catch { return []; } })() }));
  }

  public saveJsa(input: { riskId?: string; jobTitle: string; workCenterId?: string; steps: Array<{ step: string; hazard?: string; control?: string }>; ppe?: string; tools?: string }) {
    this.ctx.guardWrites();
    const actor = this.requireManage();
    if (!input.jobTitle?.trim()) throw new Error('عنوان العمل مطلوب.');
    if (!Array.isArray(input.steps) || input.steps.length === 0) throw new Error('أضف خطوة واحدة على الأقل لتحليل سلامة العمل.');
    if (input.riskId && !this.ctx.db.query<any>('SELECT id FROM hse_risk_register WHERE id = ?', [input.riskId])[0]) throw new Error('سجل الخطر المرتبط غير موجود.');
    const id = `jsa_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    this.ctx.db.run(
      `INSERT INTO hse_jsa (id, risk_id, job_title, work_center_id, steps_json, ppe, tools, prepared_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, input.riskId || null, input.jobTitle.trim(), input.workCenterId || null, JSON.stringify(input.steps),
       input.ppe?.trim() || null, input.tools?.trim() || null, actor.id, new Date().toISOString()]);
    this.ctx.audit('تحليل سلامة عمل JSA', id, { jobTitle: input.jobTitle, steps: input.steps.length });
    return this.getJsa(input.riskId).find((j) => j.id === id)!;
  }

  // ── Permit isolation / LOTO / PPE / contractors ─────────────────────────

  public setWorkCenterPermitRequirement(workCenterId: string, permitType: string | null, riskLevel: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL') {
    this.ctx.guardWrites();
    const actor = this.requireManage();
    const wc = this.ctx.db.query<any>('SELECT id, branch_id AS branchId, name FROM work_centers WHERE id = ?', [workCenterId])[0];
    if (!wc) throw new Error('مركز العمل غير موجود.');
    this.ctx.branchAccess.requireBranchAccess(wc.branchId, actor);
    if (permitType && !PERMIT_TYPES.includes(permitType)) throw new Error('نوع التصريح المطلوب غير صالح.');
    if (!['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].includes(riskLevel)) throw new Error('مستوى الخطر غير صالح.');
    this.ctx.db.run('UPDATE work_centers SET requires_permit = ?, risk_level = ? WHERE id = ?', [permitType, riskLevel, workCenterId]);
    this.ctx.audit('تحديد متطلب تصريح لمركز عمل', workCenterId, { permitType, riskLevel });
    return { workCenterId, permitType, riskLevel };
  }

  public getLockoutTags(workCenterId?: string) {
    this.requireView();
    return this.ctx.db.query<any>(
      `SELECT l.*, wc.name AS workCenterName, p.permit_number AS permitNumber
       FROM hse_lockout_tags l LEFT JOIN work_centers wc ON wc.id = l.work_center_id LEFT JOIN hse_permits p ON p.id = l.permit_id
       ${workCenterId ? 'WHERE l.work_center_id = ?' : ''} ORDER BY l.applied_at DESC`, workCenterId ? [workCenterId] : [])
      .map((r) => ({
        id: r.id, workCenterId: r.work_center_id, workCenterName: r.workCenterName ?? null, permitId: r.permit_id,
        permitNumber: r.permitNumber ?? null, equipment: r.equipment, isolationType: r.isolation_type,
        lockNumber: r.lock_number, tagNumber: r.tag_number, appliedBy: r.applied_by, appliedAt: r.applied_at,
        removedBy: r.removed_by, removedAt: r.removed_at, status: r.status, notes: r.notes,
      }));
  }

  public applyLockoutTag(input: { workCenterId: string; permitId?: string; equipment: string; isolationType?: string; lockNumber?: string; tagNumber?: string }) {
    this.ctx.guardWrites();
    const actor = this.requireManage();
    if (!input.equipment?.trim()) throw new Error('المعدة/العزل مطلوب.');
    const wc = this.ctx.db.query<any>('SELECT branch_id AS branchId FROM work_centers WHERE id = ?', [input.workCenterId])[0];
    if (!wc) throw new Error('مركز العمل غير موجود.');
    this.ctx.branchAccess.requireBranchAccess(wc.branchId, actor);
    if (input.permitId && !this.ctx.db.query<any>('SELECT id FROM hse_permits WHERE id = ?', [input.permitId])[0]) throw new Error('التصريح المرتبط غير موجود.');
    const id = `loto_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    this.ctx.db.run(
      `INSERT INTO hse_lockout_tags (id, work_center_id, permit_id, equipment, isolation_type, lock_number, tag_number, applied_by, applied_at, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'APPLIED')`,
      [id, input.workCenterId, input.permitId || null, input.equipment.trim(), input.isolationType || 'ELECTRICAL',
       input.lockNumber?.trim() || null, input.tagNumber?.trim() || null, actor.id, new Date().toISOString()]);
    this.ctx.audit('تركيب قفل/لافتة عزل LOTO', id, { workCenterId: input.workCenterId, permitId: input.permitId || null });
    return this.getLockoutTags(input.workCenterId).find((l) => l.id === id)!;
  }

  public removeLockoutTag(id: string, notes?: string) {
    this.ctx.guardWrites();
    const actor = this.requireManage();
    const row = this.ctx.db.query<any>('SELECT * FROM hse_lockout_tags WHERE id = ?', [id])[0];
    if (!row) throw new Error('قفل العزل غير موجود.');
    if (row.status !== 'APPLIED') throw new Error('تم إزالة قفل العزل بالفعل.');
    this.ctx.db.run(
      `UPDATE hse_lockout_tags SET status = 'REMOVED', removed_by = ?, removed_at = ?, notes = COALESCE(?, notes) WHERE id = ?`,
      [actor.id, new Date().toISOString(), notes?.trim() || null, id]);
    this.ctx.audit('إزالة قفل/لافتة عزل LOTO', id, { workCenterId: row.work_center_id });
    return this.getLockoutTags(row.work_center_id).find((l) => l.id === id)!;
  }

  public getPpeItems() {
    this.requireView();
    return this.ctx.db.query<any>(
      `SELECT id, code, name, category, size, unit, stock_qty AS stockQty, min_stock AS minStock,
              unit_cost AS unitCost, expiry_date AS expiryDate, status, branch_id AS branchId, notes, created_at AS createdAt
       FROM hse_ppe_items ORDER BY name, size`).map((r) => ({ ...r, stockQty: Number(r.stockQty) || 0, minStock: Number(r.minStock) || 0, unitCost: Number(r.unitCost) || 0 }));
  }

  public savePpeItem(input: { code: string; name: string; category?: string; size?: string; unit?: string; stockQty?: number; minStock?: number; unitCost?: number; expiryDate?: string; status?: string; notes?: string }) {
    this.ctx.guardWrites();
    const actor = this.requireManage();
    if (!input.code?.trim() || !input.name?.trim()) throw new Error('كود واسم معدات الوقاية مطلوبان.');
    if (input.stockQty != null && input.stockQty < 0) throw new Error('الرصيد غير صالح.');
    const dup = this.ctx.db.query<any>('SELECT id FROM hse_ppe_items WHERE code = ?', [input.code.trim()])[0];
    if (dup) throw new Error('كود معدات الوقاية مستخدم بالفعل.');
    const id = `ppe_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    const branchId = this.ctx.branchAccess.getCurrentBranchId(actor) || this.ctx.branchAccess.getDefaultAccessibleBranchId(actor);
    this.ctx.db.run(
      `INSERT INTO hse_ppe_items (id, code, name, category, size, unit, stock_qty, min_stock, unit_cost, expiry_date, status, branch_id, notes, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, input.code.trim(), input.name.trim(), input.category?.trim() || null, input.size?.trim() || null,
       input.unit || 'PCS', Number(input.stockQty) || 0, Number(input.minStock) || 0, Number(input.unitCost) || 0,
       input.expiryDate || null, input.status || 'ACTIVE', branchId, input.notes?.trim() || null, new Date().toISOString()]);
    this.ctx.audit('إضافة معدات وقاية', id, { code: input.code, name: input.name });
    return this.getPpeItems().find((p) => p.id === id)!;
  }

  public issuePpe(input: { ppeId: string; employeeId?: string; contractorId?: string; quantity: number; expiresAt?: string; notes?: string }) {
    this.ctx.guardWrites();
    const actor = this.requireManage();
    if (!Number.isFinite(input.quantity) || input.quantity <= 0) throw new Error('كمية الصرف يجب أن تكون أكبر من صفر.');
    const ppe = this.ctx.db.query<any>('SELECT * FROM hse_ppe_items WHERE id = ?', [input.ppeId])[0];
    if (!ppe) throw new Error('معدات الوقاية غير موجودة.');
    if (Number(ppe.stock_qty) < input.quantity) throw new Error('رصيد معدات الوقاية غير كافٍ.');
    if (!input.employeeId && !input.contractorId) throw new Error('حدد الموظف أو المقاول.');
    if (input.employeeId && !this.ctx.db.query<any>('SELECT id FROM employees WHERE id = ?', [input.employeeId])[0]) throw new Error('الموظف غير موجود.');
    const id = `ppei_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    const now = new Date().toISOString();
    this.ctx.db.executeTransaction(() => {
      this.ctx.db.run('UPDATE hse_ppe_items SET stock_qty = stock_qty - ? WHERE id = ?', [input.quantity, input.ppeId]);
      this.ctx.db.run(
        `INSERT INTO hse_ppe_issues (id, ppe_id, employee_id, contractor_id, quantity, issued_at, expires_at, issued_by, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, input.ppeId, input.employeeId || null, input.contractorId || null, input.quantity, now,
         input.expiresAt || null, actor.id, input.notes?.trim() || null]);
    });
    this.ctx.audit('صرف معدات وقاية', id, { ppeId: input.ppeId, quantity: input.quantity });
    return { id, ppeId: input.ppeId, employeeId: input.employeeId ?? null, quantity: input.quantity, issuedAt: now, expiresAt: input.expiresAt ?? null };
  }

  public getPpeIssues(employeeId?: string) {
    this.requireView();
    return this.ctx.db.query<any>(
      `SELECT i.id, i.ppe_id AS ppeId, p.name AS ppeName, i.employee_id AS employeeId, emp.full_name AS employeeName,
              i.quantity, i.issued_at AS issuedAt, i.expires_at AS expiresAt, i.returned_at AS returnedAt
       FROM hse_ppe_issues i JOIN hse_ppe_items p ON p.id = i.ppe_id
       LEFT JOIN employees emp ON emp.id = i.employee_id
       ${employeeId ? 'WHERE i.employee_id = ?' : ''} ORDER BY i.issued_at DESC`, employeeId ? [employeeId] : []);
  }

  public getPpeAlerts(withinDays = 30) {
    const horizon = new Date(Date.now() + withinDays * 86400000).toISOString().slice(0, 10);
    const today = localDateString();
    return {
      lowStock: this.getPpeItems().filter((p) => p.stockQty <= p.minStock),
      expiring: this.getPpeItems().filter((p) => p.expiryDate && p.expiryDate >= today && p.expiryDate <= horizon),
      expired: this.getPpeItems().filter((p) => p.expiryDate && p.expiryDate < today),
      employeeExpiring: this.getPpeIssues().filter((i) => i.expiresAt && i.expiresAt <= horizon && !i.returnedAt),
    };
  }

  // ── Contractors / visitors / emergency / environment / violations ──────

  public getContractors() {
    this.requireView();
    return this.ctx.db.query<any>('SELECT * FROM hse_contractors ORDER BY name').map((r) => ({
      id: r.id, name: r.name, contactName: r.contact_name, phone: r.phone, licenseRef: r.license_ref,
      safetyInductionAt: r.safety_induction_at, safetyScore: r.safety_score == null ? null : Number(r.safety_score),
      status: r.status, validTo: r.valid_to, branchId: r.branch_id, notes: r.notes, createdAt: r.created_at,
    }));
  }

  public saveContractor(input: { id?: string; name: string; contactName?: string; phone?: string; licenseRef?: string; safetyInductionAt?: string; safetyScore?: number; status?: string; validTo?: string; notes?: string }) {
    this.ctx.guardWrites();
    const actor = this.requireManage();
    if (!input.name?.trim()) throw new Error('اسم المقاول مطلوب.');
    if (input.safetyScore != null && (input.safetyScore < 0 || input.safetyScore > 100)) throw new Error('تقييم سلامة المقاول يجب أن يكون 0-100.');
    const existing = input.id ? this.ctx.db.query<any>('SELECT * FROM hse_contractors WHERE id = ?', [input.id])[0] : null;
    if (input.id && !existing) throw new Error('المقاول غير موجود.');
    const id = input.id || `ctr_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    const branchId = existing?.branch_id ?? (this.ctx.branchAccess.getCurrentBranchId(actor) || this.ctx.branchAccess.getDefaultAccessibleBranchId(actor));
    if (existing) {
      this.ctx.db.run(
        `UPDATE hse_contractors SET name=?, contact_name=?, phone=?, license_ref=?, safety_induction_at=?, safety_score=?, status=?, valid_to=?, notes=? WHERE id=?`,
        [input.name.trim(), input.contactName?.trim() || null, input.phone?.trim() || null, input.licenseRef?.trim() || null,
         input.safetyInductionAt || null, input.safetyScore ?? null, input.status || 'ACTIVE', input.validTo || null,
         input.notes?.trim() || null, id]);
    } else {
      this.ctx.db.run(
        `INSERT INTO hse_contractors (id, name, contact_name, phone, license_ref, safety_induction_at, safety_score, status, valid_to, branch_id, notes, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, input.name.trim(), input.contactName?.trim() || null, input.phone?.trim() || null,
         input.licenseRef?.trim() || null, input.safetyInductionAt || null, input.safetyScore ?? null,
         input.status || 'ACTIVE', input.validTo || null, branchId, input.notes?.trim() || null, new Date().toISOString()]);
    }
    this.ctx.audit('حفظ مقاول HSE', id, { name: input.name });
    return this.getContractors().find((c) => c.id === id)!;
  }

  public getVisitors(openOnly = false) {
    this.requireView();
    return this.ctx.db.query<any>(
      `SELECT id, visitor_name AS visitorName, company, id_number AS idNumber, host_employee_id AS hostEmployeeId,
              purpose, area, entry_at AS entryAt, exit_at AS exitAt, ppe_provided AS ppeProvided, induction_done AS inductionDone
       FROM hse_visitors ${openOnly ? 'WHERE exit_at IS NULL' : ''} ORDER BY entry_at DESC`
    ).map((r) => ({ ...r, ppeProvided: !!r.ppeProvided, inductionDone: !!r.inductionDone }));
  }

  public checkInVisitor(input: { visitorName: string; company?: string; idNumber?: string; hostEmployeeId?: string; purpose?: string; area?: string; ppeProvided?: boolean; inductionDone?: boolean }) {
    this.ctx.guardWrites();
    const actor = this.requireManage();
    if (!input.visitorName?.trim()) throw new Error('اسم الزائر مطلوب.');
    const id = `vis_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    const branchId = this.ctx.branchAccess.getCurrentBranchId(actor) || this.ctx.branchAccess.getDefaultAccessibleBranchId(actor);
    this.ctx.db.run(
      `INSERT INTO hse_visitors (id, visitor_name, company, id_number, host_employee_id, purpose, area, entry_at, ppe_provided, induction_done, branch_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, input.visitorName.trim(), input.company?.trim() || null, input.idNumber?.trim() || null,
       input.hostEmployeeId || null, input.purpose?.trim() || null, input.area?.trim() || null,
       new Date().toISOString(), input.ppeProvided ? 1 : 0, input.inductionDone ? 1 : 0, branchId]);
    return this.getVisitors().find((v) => v.id === id)!;
  }

  public checkOutVisitor(id: string) {
    this.ctx.guardWrites();
    this.requireManage();
    const row = this.ctx.db.query<any>('SELECT * FROM hse_visitors WHERE id = ?', [id])[0];
    if (!row) throw new Error('الزائر غير موجود.');
    if (row.exit_at) throw new Error('تم تسجيل خروج الزائر بالفعل.');
    this.ctx.db.run('UPDATE hse_visitors SET exit_at = ? WHERE id = ?', [new Date().toISOString(), id]);
    return this.getVisitors().find((v) => v.id === id)!;
  }

  public getEmergencyPlans() {
    this.requireView();
    return this.ctx.db.query<any>(
      `SELECT id, plan_name AS planName, site_id AS siteId, area, plan_type AS planType, content,
              drill_frequency_days AS drillFrequencyDays, last_drill_at AS lastDrillAt, next_drill_at AS nextDrillAt, status
       FROM hse_emergency_plans ORDER BY plan_name`).map((r) => ({ ...r, drillFrequencyDays: Number(r.drillFrequencyDays) || 180 }));
  }

  public saveEmergencyPlan(input: { id?: string; planName: string; siteId?: string; area?: string; planType?: string; content?: string; drillFrequencyDays?: number; lastDrillAt?: string; nextDrillAt?: string; status?: string }) {
    this.ctx.guardWrites();
    const actor = this.requireManage();
    if (!input.planName?.trim()) throw new Error('اسم خطة الطوارئ مطلوب.');
    const existing = input.id ? this.ctx.db.query<any>('SELECT * FROM hse_emergency_plans WHERE id = ?', [input.id])[0] : null;
    if (input.id && !existing) throw new Error('خطة الطوارئ غير موجودة.');
    const id = input.id || `emp_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    const nextDue = input.nextDrillAt || (input.lastDrillAt ? new Date(Date.parse(input.lastDrillAt) + (input.drillFrequencyDays ?? 180) * 86400000).toISOString().slice(0, 10) : null);
    if (existing) {
      this.ctx.db.run(
        `UPDATE hse_emergency_plans SET plan_name=?, site_id=?, area=?, plan_type=?, content=?, drill_frequency_days=?, last_drill_at=?, next_drill_at=?, status=?, updated_at=? WHERE id=?`,
        [input.planName.trim(), input.siteId || null, input.area?.trim() || null, input.planType || 'EVACUATION',
         input.content?.trim() || null, input.drillFrequencyDays ?? 180, input.lastDrillAt || null, nextDue, input.status || 'ACTIVE', new Date().toISOString(), id]);
    } else {
      this.ctx.db.run(
        `INSERT INTO hse_emergency_plans (id, plan_name, site_id, area, plan_type, content, drill_frequency_days, last_drill_at, next_drill_at, status, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, input.planName.trim(), input.siteId || null, input.area?.trim() || null, input.planType || 'EVACUATION',
         input.content?.trim() || null, input.drillFrequencyDays ?? 180, input.lastDrillAt || null, nextDue,
         input.status || 'ACTIVE', actor.id, new Date().toISOString(), new Date().toISOString()]);
    }
    this.ctx.audit('حفظ خطة طوارئ', id, { planName: input.planName });
    return this.getEmergencyPlans().find((p) => p.id === id)!;
  }

  public getFireSystemTests() {
    this.requireView();
    return this.ctx.db.query<any>(
      `SELECT id, system_type AS systemType, tested_at AS testedAt, result, next_due_at AS nextDueAt, performed_by AS performedBy, notes, site_id AS siteId
       FROM hse_fire_system_tests ORDER BY tested_at DESC`);
  }

  public saveFireSystemTest(input: { systemType: string; testedAt: string; result?: string; nextDueAt?: string; performedBy?: string; notes?: string }) {
    this.ctx.guardWrites();
    const actor = this.requireManage();
    assertDate(input.testedAt, 'تاريخ الاختبار');
    if (input.nextDueAt && input.nextDueAt < input.testedAt) throw new Error('تاريخ الاختبار القادم قبل تاريخ الاختبار.');
    if (!['PASS', 'FAIL', 'CONDITIONAL'].includes(input.result || 'PASS')) throw new Error('نتيجة اختبار نظام الحريق غير صالحة.');
    const id = `fst_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    const siteId = this.ctx.siteIdForBranch(this.ctx.branchAccess.getCurrentBranchId(actor) || this.ctx.branchAccess.getDefaultAccessibleBranchId(actor));
    this.ctx.db.run(
      `INSERT INTO hse_fire_system_tests (id, system_type, tested_at, result, next_due_at, performed_by, notes, site_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, input.systemType, input.testedAt, input.result || 'PASS', input.nextDueAt || null,
       input.performedBy?.trim() || actor.id, input.notes?.trim() || null, siteId, new Date().toISOString()]);
    this.ctx.audit('اختبار نظام إنذار/مكافحة حريق', id, { systemType: input.systemType, result: input.result || 'PASS' });
    return this.getFireSystemTests().find((t) => t.id === id)!;
  }

  public getEnvironmentalReadings(filter?: { readingType?: string; from?: string; to?: string }) {
    this.requireView();
    const conditions: string[] = [];
    const params: string[] = [];
    if (filter?.readingType) { conditions.push('reading_type = ?'); params.push(filter.readingType); }
    if (filter?.from) { conditions.push('reading_at >= ?'); params.push(filter.from); }
    if (filter?.to) { conditions.push('reading_at <= ?'); params.push(filter.to); }
    return this.ctx.db.query<any>(
      `SELECT id, reading_type AS readingType, area, value, unit, limit_value AS limitValue, reading_at AS readingAt,
              status, source, notes, site_id AS siteId
       FROM hse_environmental_readings ${conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''} ORDER BY reading_at DESC`, params
    ).map((r) => ({ ...r, value: Number(r.value) || 0, limitValue: r.limitValue == null ? null : Number(r.limitValue) }));
  }

  public saveEnvironmentalReading(input: { readingType: string; area?: string; value: number; unit?: string; limitValue?: number; readingAt: string; source?: string; notes?: string }) {
    this.ctx.guardWrites();
    const actor = this.requireManage();
    if (!['EMISSIONS', 'WASTE', 'WATER', 'ENERGY'].includes(input.readingType)) throw new Error('نوع القراءة البيئية غير صالح.');
    if (!Number.isFinite(input.value) || input.value < 0) throw new Error('قيمة القراءة البيئية غير صالحة.');
    assertDate(input.readingAt.slice(0, 10), 'تاريخ القراءة');
    const status = input.limitValue != null && input.value > input.limitValue ? 'EXCEEDED' : 'NORMAL';
    const id = `env_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    const siteId = this.ctx.siteIdForBranch(this.ctx.branchAccess.getCurrentBranchId(actor) || this.ctx.branchAccess.getDefaultAccessibleBranchId(actor));
    this.ctx.db.run(
      `INSERT INTO hse_environmental_readings (id, reading_type, area, value, unit, limit_value, reading_at, status, source, notes, site_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, input.readingType, input.area?.trim() || null, input.value, input.unit?.trim() || null,
       input.limitValue ?? null, input.readingAt, status, input.source?.trim() || null, input.notes?.trim() || null,
       siteId, new Date().toISOString()]);
    this.ctx.audit('تسجيل قراءة بيئية', id, { readingType: input.readingType, value: input.value, status });
    return this.getEnvironmentalReadings().find((r) => r.id === id)!;
  }

  public getViolations(status?: string) {
    this.requireView();
    return this.ctx.db.query<any>(
      `SELECT v.*, wc.name AS workCenterName, emp.full_name AS employeeName, c.name AS contractorName
       FROM hse_violations v LEFT JOIN work_centers wc ON wc.id = v.work_center_id
       LEFT JOIN employees emp ON emp.id = v.employee_id LEFT JOIN hse_contractors c ON c.id = v.contractor_id
       ${status ? 'WHERE v.status = ?' : ''} ORDER BY v.violation_date DESC`, status ? [status] : []
    ).map((r) => ({
      id: r.id, violationDate: r.violation_date, area: r.area, workCenterId: r.work_center_id,
      workCenterName: r.workCenterName ?? null, employeeId: r.employee_id, employeeName: r.employeeName ?? null,
      contractorId: r.contractor_id, contractorName: r.contractorName ?? null, description: r.description,
      severity: r.severity, actionTaken: r.action_taken, fineAmount: Number(r.fine_amount) || 0,
      status: r.status, createdBy: r.created_by, createdAt: r.created_at,
    }));
  }

  public saveViolation(input: { violationDate: string; area?: string; workCenterId?: string; employeeId?: string; contractorId?: string; description: string; severity?: string; actionTaken?: string; fineAmount?: number; status?: string }) {
    this.ctx.guardWrites();
    const actor = this.requireManage();
    if (!input.description?.trim()) throw new Error('وصف المخالفة مطلوب.');
    assertDate(input.violationDate, 'تاريخ المخالفة');
    if (input.fineAmount != null && input.fineAmount < 0) throw new Error('قيمة الغرامة غير صالحة.');
    const id = `vio_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    this.ctx.db.run(
      `INSERT INTO hse_violations (id, violation_date, area, work_center_id, employee_id, contractor_id, description, severity, action_taken, fine_amount, status, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, input.violationDate, input.area?.trim() || null, input.workCenterId || null, input.employeeId || null,
       input.contractorId || null, input.description.trim(), input.severity || 'MEDIUM',
       input.actionTaken?.trim() || null, Number(input.fineAmount) || 0, input.status || 'OPEN', actor.id, new Date().toISOString()]);
    this.ctx.audit('تسجيل مخالفة سلامة', id, { severity: input.severity || 'MEDIUM' });
    return this.getViolations().find((v) => v.id === id)!;
  }

  // ── Incident investigation / KPIs / work authorization ─────────────────

  public updateIncidentInvestigation(id: string, input: { rootCause?: string; fiveWhys?: string[]; injuryClass?: string; lostDays?: number; notes?: string }) {
    this.ctx.guardWrites();
    const actor = this.requireManage();
    const row = this.ctx.db.query<any>('SELECT * FROM hse_incidents WHERE id = ?', [id])[0];
    if (!row) throw new Error('الحادث غير موجود.');
    if (row.branch_id) this.ctx.branchAccess.requireBranchAccess(row.branch_id, actor);
    if (input.lostDays != null && input.lostDays < 0) throw new Error('أيام الفقد غير صالحة.');
    this.ctx.db.run(
      `UPDATE hse_incidents SET root_cause = COALESCE(?, root_cause), five_whys_json = COALESCE(?, five_whys_json),
         injury_class = COALESCE(?, injury_class), lost_days = COALESCE(?, lost_days),
         investigation_notes = COALESCE(?, investigation_notes), status = CASE WHEN status = 'OPEN' THEN 'INVESTIGATING' ELSE status END,
         updated_at = ? WHERE id = ?`,
      [input.rootCause?.trim() || null, input.fiveWhys ? JSON.stringify(input.fiveWhys) : null,
       input.injuryClass || null, input.lostDays ?? null, input.notes?.trim() || null, new Date().toISOString(), id]);
    this.ctx.audit('تحديث تحقيق حادث سلامة', id, { injuryClass: input.injuryClass ?? null });
    return this.getHseIncidents().find((i) => i.id === id)!;
  }

  public approveIncidentClosure(id: string, decision: 'APPROVED' | 'REJECTED', notes?: string) {
    this.ctx.guardWrites();
    const actor = this.requireManage();
    const row = this.ctx.db.query<any>('SELECT * FROM hse_incidents WHERE id = ?', [id])[0];
    if (!row) throw new Error('الحادث غير موجود.');
    if (row.branch_id) this.ctx.branchAccess.requireBranchAccess(row.branch_id, actor);
    if (!['APPROVED', 'REJECTED'].includes(decision)) throw new Error('قرار الإغلاق غير صالح.');
    if (decision === 'APPROVED' && !row.root_cause) throw new Error('السبب الجذري مطلوب قبل اعتماد إغلاق الحادث.');
    const now = new Date().toISOString();
    this.ctx.db.run(
      `UPDATE hse_incidents SET approval_status = ?, approved_by = ?, approved_at = ?,
         status = CASE WHEN ? = 'APPROVED' THEN 'CLOSED' ELSE status END,
         investigation_notes = COALESCE(?, investigation_notes), updated_at = ? WHERE id = ?`,
      [decision, actor.id, now, decision, notes?.trim() || null, now, id]);
    this.ctx.audit('اعتماد إغلاق حادث سلامة', id, { decision });
    return this.getHseIncidents().find((i) => i.id === id)!;
  }

  public getHseKpis(siteId?: string, hoursWorked?: number) {
    const incidents = this.getHseIncidents({ siteId });
    const employees = Number(this.ctx.db.query<any>(`SELECT COUNT(*) AS n FROM employees`)[0]?.n) || 0;
    const hours = hoursWorked && hoursWorked > 0 ? hoursWorked : Math.max(1, employees * 2000);
    const recordable = incidents.filter((i) => i.incidentType === 'INJURY' || i.incidentType === 'ILLNESS' || Number(i.lostTimeHours) > 0).length;
    const lostTime = incidents.filter((i) => Number(i.lostTimeHours) > 0 || ((i as any).injuryClass === 'LTI')).length;
    const nearMiss = incidents.filter((i) => i.incidentType === 'NEAR_MISS').length;
    const lostDays = incidents.reduce((sum, i) => sum + Number((i as any).lostDays || 0), 0);
    const permits = this.getHsePermits({ siteId });
    const today = localDateString();
    const inspectionsOverdue = this.ctx.db.query<any>(
      `SELECT COUNT(*) AS n FROM hse_inspections i WHERE (i.result = 'FAIL' OR i.result = 'CONDITIONAL')`)[0]?.n || 0;
    const trainingsExpiring = this.getHseTrainings({ expiringWithinDays: 30, siteId }).length;
    return {
      hoursWorked: hours, hoursEstimated: !hoursWorked,
      incidents: incidents.length, recordable, lostTime, nearMiss, lostDays,
      ltifr: Math.round((lostTime * 1000000 / hours) * 100) / 100,
      trir: Math.round((recordable * 200000 / hours) * 100) / 100,
      severityRate: Math.round((lostDays * 1000 / hours) * 100) / 100,
      nearMissRatio: incidents.length ? Math.round((nearMiss / incidents.length) * 100) / 100 : 0,
      openIncidents: incidents.filter((i) => i.status !== 'CLOSED').length,
      activePermits: permits.filter((p) => p.status === 'ACTIVE' && p.validFrom <= today && p.validTo >= today).length,
      expiredPermits: permits.filter((p) => p.status !== 'CANCELLED' && p.status !== 'CLOSED' && p.validTo < today).length,
      inspectionsWithFindings: Number(inspectionsOverdue) || 0,
      trainingsExpiring,
      highRisks: this.getRiskRegister({ siteId, status: 'OPEN' }).filter((r) => r.riskScore >= 15).length,
      openViolations: this.getViolations('OPEN').length,
    };
  }
}

/**
 * Safety gate before starting work on a work center that requires a permit:
 * active permit + (for electrical/confined space) an applied LOTO lock +
 * valid employee safety training. Centers without a permit requirement are
 * unaffected.
 */
export function assertHseWorkAuthorization(
  ctx: ManufacturingContext,
  input: { workCenterId?: string | null; employeeId?: string | null; permitType?: string },
): void {
  if (!input.workCenterId) return;
  const center = ctx.db.query<any>(
    `SELECT id, name, requires_permit AS requiresPermit FROM work_centers WHERE id = ?`, [input.workCenterId])[0];
  if (!center?.requiresPermit) return;
  const permitType = input.permitType || String(center.requiresPermit);
  const today = localDateString();
  const permit = ctx.db.query<any>(
    `SELECT id, permit_number AS permitNumber FROM hse_permits
     WHERE work_center_id = ? AND permit_type = ? AND status = 'ACTIVE'
       AND valid_from <= ? AND valid_to >= ? ORDER BY valid_to DESC LIMIT 1`,
    [input.workCenterId, permitType, today, today])[0];
  if (!permit) {
    throw new Error(`العمل غير مصرح: مركز العمل «${center.name}» يتطلب تصريح ${permitType} ساريًا ومفعّلًا قبل بدء العمل.`);
  }
  if (['ELECTRICAL', 'CONFINED_SPACE'].includes(permitType)) {
    const applied = Number(ctx.db.query<any>(
      `SELECT COUNT(*) AS n FROM hse_lockout_tags WHERE work_center_id = ? AND permit_id = ? AND status = 'APPLIED'`,
      [input.workCenterId, permit.id])[0]?.n) || 0;
    if (applied === 0) throw new Error('العمل غير مؤهل: يجب تركيب قفل/لافتة عزل LOTO قبل بدء العمل.');
  }
  if (input.employeeId) {
    const validTraining = Number(ctx.db.query<any>(
      `SELECT COUNT(*) AS n FROM hse_trainings
       WHERE employee_id = ? AND status = 'COMPLETED' AND (expiry_date IS NULL OR expiry_date >= ?)`,
      [input.employeeId, today])[0]?.n) || 0;
    if (validTraining === 0) throw new Error('العامل غير مؤهل: لا يوجد تدريب سلامة سارٍ للموظف المحدد.');
  }
}
