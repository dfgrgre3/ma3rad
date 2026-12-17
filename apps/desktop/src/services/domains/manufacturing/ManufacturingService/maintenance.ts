import { v4 as uuidv4 } from 'uuid';
import { localDateString } from '../../../../utils/shared/date';
import { postLedgerEntry } from '../../../../database/repositories/ledger';
import { AuthService } from '../../auth/AuthService';
import type { ManufacturingContext } from './context';
import type {
  CreateMaintenanceDTO,
  MaintenanceCostRow,
  MaintenanceContract,
  MaintenancePart,
  MaintenancePlan,
  MaintenancePlanDueRow,
  MaintenanceRcmPriorityRow,
  MaintenanceRecord,
  MaintenanceRecurringFailureRow,
  MaintenanceReliabilityRow,
  MaintenanceScheduleConflictRow,
  MaintenanceTechnician,
  SaveMaintenanceContractDTO,
  SaveMaintenancePartDTO,
  SaveMaintenancePlanDTO,
  SaveMaintenanceTechnicianDTO,
  UpdateMaintenanceDTO,
} from './types';

const newId = (prefix: string) => `${prefix}_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
const round2 = (n: number) => Math.round(n * 100) / 100;
const minutesBetween = (from?: string | null, to?: string | null): number | null => {
  if (!from || !to) return null;
  const a = Date.parse(from); const b = Date.parse(to);
  return Number.isFinite(a) && Number.isFinite(b) ? Math.max(0, (b - a) / 60000) : null;
};

/** Equipment maintenance queries. Extracted verbatim from ManufacturingService. */
export class MaintenanceModule {
  private readonly ctx: ManufacturingContext;
  constructor(ctx: ManufacturingContext) { this.ctx = ctx; }

  public createMaintenance(input: CreateMaintenanceDTO): MaintenanceRecord {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(['manufacturing.manage', 'manufacturing.maintenance.manage']);
    const prior = this.ctx.idempotentPrior('MAINTENANCE_CREATE', input.idempotencyKey);
    if (prior) return this.getMaintenance(prior);
    if (!input?.equipmentName?.trim()) throw new Error('اسم المعدة مطلوب.');
    let branchId = input.branchId;
    if (input.workCenterId) {
      const wc = this.ctx.db.query<any>(`SELECT branch_id AS branchId FROM work_centers WHERE id = ?`, [input.workCenterId])[0];
      if (!wc) throw new Error('مركز العمل غير موجود.');
      if (branchId && branchId !== wc.branchId) throw new Error('مركز العمل لا يتبع هذا الفرع.');
      branchId = branchId || wc.branchId;
    }
    branchId = branchId || this.ctx.branchAccess.getDefaultAccessibleBranchId(actor);
    this.ctx.branchAccess.requireBranchAccess(branchId, actor);

    const maintenanceType = input.maintenanceType || 'PREVENTIVE';
    if (!['PREVENTIVE', 'CORRECTIVE', 'PREDICTIVE'].includes(maintenanceType)) {
      throw new Error('نوع الصيانة غير صالح.');
    }
    if (input.scheduledDate) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(input.scheduledDate)) throw new Error('تاريخ الجدولة غير صالح.');
    }

    const recurrence = input.recurrenceIntervalDays ?? null;
    if (recurrence !== null && (!Number.isInteger(recurrence) || recurrence < 1 || recurrence > 3650)) {
      throw new Error('فترة تكرار الصيانة يجب أن تكون بين 1 و 3650 يوماً.');
    }
    if (maintenanceType !== 'PREVENTIVE' && recurrence !== null) {
      throw new Error('التكرار متاح للسجلات الوقائية فقط.');
    }

    if (input.assetId) {
      const asset = this.ctx.db.query<any>('SELECT id FROM cmms_assets WHERE id = ?', [input.assetId])[0];
      if (!asset) throw new Error('الأصل المحدد غير موجود.');
    }
    if (input.planId && !this.ctx.db.query<any>('SELECT id FROM manufacturing_maintenance_plans WHERE id = ?', [input.planId])[0]) {
      throw new Error('خطة الصيانة المحددة غير موجودة.');
    }
    if (input.contractId && !this.ctx.db.query<any>('SELECT id FROM manufacturing_maintenance_contracts WHERE id = ?', [input.contractId])[0]) {
      throw new Error('عقد الصيانة المحدد غير موجود.');
    }
    const id = `mnt_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    const now = new Date().toISOString();
    const notes = input.notes === undefined ? null : (input.notes?.trim() || null);
    const siteId = this.ctx.siteIdForWorkCenter(input.workCenterId) || this.ctx.siteIdForBranch(branchId);
    const year = new Date().getFullYear();
    const woCount = Number(this.ctx.db.query<any>(
      `SELECT COUNT(*) AS n FROM manufacturing_maintenance WHERE work_order_number LIKE ?`, [`MWO-${year}-%`])[0]?.n) || 0;
    const workOrderNumber = `MWO-${year}-${String(woCount + 1).padStart(4, '0')}`;
    this.ctx.db.run(
      `INSERT INTO manufacturing_maintenance
        (id, work_center_id, asset_id, work_order_number, plan_id, equipment_name, maintenance_type, status, priority,
         scheduled_date, cost, notes, performed_by, technician_id, technician_name, skills_required, tools_required,
         problem_description, symptoms, cause, contract_id, branch_id, site_id, recurrence_interval_days, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'SCHEDULED', ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, input.workCenterId || null, input.assetId || null, workOrderNumber, input.planId || null,
       input.equipmentName.trim(), maintenanceType, input.priority || 'NORMAL', input.scheduledDate || null, notes,
       actor.id, input.technicianId || null, input.technicianName?.trim() || null,
       input.skillsRequired?.trim() || null, input.toolsRequired?.trim() || null,
       input.problemDescription?.trim() || null, input.symptoms?.trim() || null, input.cause?.trim() || null,
       input.contractId || null, branchId, siteId, recurrence, now, now]
    );
    this.ctx.audit('جدولة صيانة', id, { equipmentName: input.equipmentName.trim(), maintenanceType, workOrderNumber });
    this.ctx.rememberIdempotent('MAINTENANCE_CREATE', input.idempotencyKey, id);
    return this.getMaintenance(id);
  }

  public getMaintenance(id: string): MaintenanceRecord {
    const actor = this.ctx.requireAny(['manufacturing.view', 'manufacturing.maintenance.view']);
    const row = this.ctx.db.query<any>(`SELECT * FROM manufacturing_maintenance WHERE id = ?`, [id])[0];
    if (!row) throw new Error('سجل الصيانة غير موجود.');
    if (row.branchId) this.ctx.branchAccess.requireBranchAccess(row.branchId, actor);
    return this.mapMaintenance(row);
  }

  public getMaintenanceRecords(filters?: { status?: string; workCenterId?: string; siteId?: string }): MaintenanceRecord[] {
    const actor = this.ctx.requireAny(['manufacturing.view', 'manufacturing.maintenance.view']);
    const conditions: string[] = [];
    const params: Array<string> = [];
    if (filters?.status) {
      conditions.push('m.status = ?');
      params.push(filters.status);
    }
    if (filters?.workCenterId) {
      conditions.push('m.work_center_id = ?');
      params.push(filters.workCenterId);
    }
    const scope = this.ctx.branchAccess.sqlScope('m.branch_id', undefined, actor);
    conditions.push(scope.clause);
    params.push(...scope.params);
    const site = this.ctx.siteScope(filters?.siteId, 'm');
    if (site) {
      conditions.push(site.clause);
      params.push(...site.params);
    }
    const rows = this.ctx.db.query<any>(
      `SELECT m.* FROM manufacturing_maintenance m
       ${conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''}
       ORDER BY m.created_at DESC`,
      params
    );
    return rows.map((row) => this.mapMaintenance(row));
  }

  public async updateMaintenance(id: string, input: UpdateMaintenanceDTO): Promise<MaintenanceRecord> {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(['manufacturing.manage', 'manufacturing.maintenance.manage']);
    const existing = this.ctx.db.query<any>(`SELECT * FROM manufacturing_maintenance WHERE id = ?`, [id])[0];
    if (!existing) throw new Error('سجل الصيانة غير موجود.');
    if (existing.branchId) this.ctx.branchAccess.requireBranchAccess(existing.branchId, actor);

    const updates: string[] = [];
    const params: Array<any> = [];
    if (input.maintenanceType !== undefined) {
      if (!['PREVENTIVE', 'CORRECTIVE', 'PREDICTIVE'].includes(input.maintenanceType)) throw new Error('نوع الصيانة غير صالح.');
      updates.push('maintenance_type = ?'); params.push(input.maintenanceType);
    }
    if (input.recurrenceIntervalDays !== undefined) {
      const recurrence = input.recurrenceIntervalDays ?? null;
      if (recurrence !== null && (!Number.isInteger(recurrence) || recurrence < 1 || recurrence > 3650)) {
        throw new Error('فترة تكرار الصيانة يجب أن تكون بين 1 و 3650 يوماً.');
      }
      updates.push('recurrence_interval_days = ?'); params.push(recurrence);
    }
    if (input.status !== undefined) {
      if (!['SCHEDULED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'].includes(input.status)) throw new Error('حالة الصيانة غير صالحة.');
      updates.push('status = ?'); params.push(input.status);
      if (input.status === 'COMPLETED' && !input.completedDate) {
        updates.push('completed_date = ?'); params.push(localDateString());
      }
    }
    if (input.completedDate !== undefined) {
      if (input.completedDate && !/^\d{4}-\d{2}-\d{2}$/.test(input.completedDate)) throw new Error('تاريخ الإكمال غير صالح.');
      updates.push('completed_date = ?'); params.push(input.completedDate || null);
    }
    if (input.cost !== undefined) {
      const v = Number(input.cost);
      if (!Number.isFinite(v) || v < 0) throw new Error('التكلفة غير صالحة.');
      updates.push('cost = ROUND(?*100)'); params.push(v);
    }
    if (input.notes !== undefined) {
      updates.push('notes = ?');
      params.push(input.notes === null ? null : (input.notes?.trim() || null));
    }
    if (input.priority !== undefined) {
      if (!['LOW', 'NORMAL', 'HIGH', 'URGENT'].includes(input.priority)) throw new Error('أولوية الصيانة غير صالحة.');
      updates.push('priority = ?'); params.push(input.priority);
    }
    for (const [field, column] of [
      ['problemDescription', 'problem_description'], ['symptoms', 'symptoms'], ['cause', 'cause'],
      ['technicianId', 'technician_id'], ['technicianName', 'technician_name'],
      ['skillsRequired', 'skills_required'], ['toolsRequired', 'tools_required'],
      ['startedAt', 'started_at'], ['respondedAt', 'responded_at'], ['repairedAt', 'repaired_at'],
      ['contractId', 'contract_id'],
    ] as const) {
      const value = input[field];
      if (value === undefined) continue;
      updates.push(`${column} = ?`); params.push(typeof value === 'string' ? value.trim() || null : value);
    }
    if (input.effectivenessScore !== undefined) {
      if (input.effectivenessScore != null && (!Number.isFinite(input.effectivenessScore) || input.effectivenessScore < 0 || input.effectivenessScore > 100)) {
        throw new Error('تقييم أثر الإصلاح يجب أن يكون بين 0 و100.');
      }
      updates.push('effectiveness_score = ?'); params.push(input.effectivenessScore);
    }
    if (input.repairedAt !== undefined && existing.started_at) {
      const repair = minutesBetween(existing.started_at, input.repairedAt);
      if (repair != null) { updates.push('repair_minutes = ?'); params.push(round2(repair)); }
    }
    if (updates.length === 0) return this.getMaintenance(id);
    updates.push('updated_at = ?');
    params.push(new Date().toISOString());
    params.push(id);
    await this.ctx.db.executeDurableTransaction(async (db) => {
      db.run(`UPDATE manufacturing_maintenance SET ${updates.join(', ')} WHERE id = ?`, params);
      // Post the maintenance cost to the ledger once, on completion:
      // Dr 5204 (maintenance expense) / Cr 2104 (accrued liabilities).
      // postLedgerEntry is idempotent on (referenceType, referenceId), so a
      // repeated completion or cost edit cannot double-post.
      const completing = input.status === 'COMPLETED' && existing.status !== 'COMPLETED';
      // Auto-schedule the next occurrence when a recurring PREVENTIVE record
      // completes: next scheduled_date = completion date + interval days.
      const effectiveType = input.maintenanceType ?? existing.maintenanceType;
      const effectiveRecurrence = input.recurrenceIntervalDays !== undefined
        ? input.recurrenceIntervalDays
        : (existing.recurrenceIntervalDays ?? null);
      if (completing && effectiveType === 'PREVENTIVE' && effectiveRecurrence) {
        const baseDate = input.completedDate || localDateString();
        const base = new Date(`${baseDate}T00:00:00Z`);
        if (!Number.isNaN(base.getTime())) {
          base.setUTCDate(base.getUTCDate() + Number(effectiveRecurrence));
          const nextDate = base.toISOString().slice(0, 10);
          db.run(
            `INSERT INTO manufacturing_maintenance
              (id, work_center_id, equipment_name, maintenance_type, status, scheduled_date, cost, notes, performed_by, branch_id, site_id, recurrence_interval_days, created_at, updated_at)
             VALUES (?, ?, ?, 'PREVENTIVE', 'SCHEDULED', ?, 0, ?, NULL, ?, ?, ?, ?, ?)`,
            [
              `mnt_${uuidv4().replace(/-/g, '').slice(0, 12)}`,
              existing.workCenterId || existing.work_center_id || null,
              existing.equipmentName || existing.equipment_name,
              nextDate,
              existing.notes ? `تكرار تلقائي — ${existing.notes}` : 'تكرار تلقائي',
              existing.branchId || existing.branch_id || null,
              existing.siteId || existing.site_id || this.ctx.siteIdForBranch(existing.branchId || existing.branch_id),
              effectiveRecurrence,
              new Date().toISOString(), new Date().toISOString(),
            ]
          );
        }
      }
      // input.cost is in major units; the stored column is in piastres.
      const ledgerMajor = completing
        ? (input.cost !== undefined ? Number(input.cost) : Number(existing.cost || 0) / 100)
        : 0;
      if (ledgerMajor > 0) {
        const major = ledgerMajor;
        postLedgerEntry(db.getDatabase(), {
          date: localDateString(),
          description: `صيانة مكتملة - ${existing.equipmentName || id}`,
          referenceType: 'MAINTENANCE',
          referenceId: id,
          createdBy: actor.id,
          branchId: existing.branchId || null,
          accountMappingScope: { siteId: existing.siteId || existing.site_id || undefined },
          lines: [
            { accountCode: '5204', debit: major, credit: 0 },
            { accountCode: '2104', debit: 0, credit: major },
          ],
        });
      }
    });
    this.ctx.audit('تحديث صيانة', id, { status: input.status });
    return this.getMaintenance(id);
  }

  /** Preventive-maintenance alerts: overdue and due-within-N-days schedules. */
  public getMaintenanceAlerts(withinDays = 7, siteId?: string): { overdue: MaintenanceRecord[]; dueSoon: MaintenanceRecord[] } {
    this.ctx.requireAny(['manufacturing.view', 'manufacturing.maintenance.view']);
    const records = this.getMaintenanceRecords({ status: 'SCHEDULED', siteId })
      .filter((record) => record.maintenanceType === 'PREVENTIVE' && record.scheduledDate);
    const today = localDateString();
    const horizon = new Date(`${today}T00:00:00`);
    horizon.setDate(horizon.getDate() + withinDays);
    const horizonString = horizon.toISOString().slice(0, 10);
    return {
      overdue: records.filter((record) => record.scheduledDate! < today),
      dueSoon: records.filter((record) => record.scheduledDate! >= today && record.scheduledDate! <= horizonString),
    };
  }

  // ── Maintenance plans (calendar / runtime / sensor) ─────────────────────

  private mapPlan(row: any): MaintenancePlan {
    let tasks: string[] = [];
    try { const parsed = row.tasks_json ? JSON.parse(row.tasks_json) : []; if (Array.isArray(parsed)) tasks = parsed.map(String); } catch { tasks = []; }
    return {
      id: row.id, planNumber: row.plan_number, assetId: row.asset_id ?? null, workCenterId: row.work_center_id ?? null,
      name: row.name, frequencyType: row.frequency_type, intervalValue: Number(row.interval_value) || 1,
      runtimeIntervalHours: row.runtime_interval_hours == null ? null : Number(row.runtime_interval_hours),
      sensorId: row.sensor_id ?? null, sensorCondition: row.sensor_condition ?? null, tasks,
      priority: row.priority, lastPerformedAt: row.last_performed_at ?? null, nextDueAt: row.next_due_at ?? null,
      nextDueHours: row.next_due_hours == null ? null : Number(row.next_due_hours), isActive: Number(row.is_active) === 1,
      branchId: row.branch_id ?? null, siteId: row.site_id ?? null, createdBy: row.created_by ?? null,
      createdAt: row.created_at, updatedAt: row.updated_at,
    };
  }

  public getMaintenancePlans(siteId?: string): MaintenancePlan[] {
    this.ctx.requireAny(['manufacturing.view', 'manufacturing.maintenance.view']);
    const actor = AuthService.requireAuth();
    const scope = this.ctx.branchAccess.sqlScope('p.branch_id', undefined, actor);
    const site = this.ctx.siteScope(siteId, 'p');
    return this.ctx.db.query<any>(
      `SELECT * FROM manufacturing_maintenance_plans p WHERE ${scope.clause}${site ? ` AND ${site.clause}` : ''}
       ORDER BY p.is_active DESC, p.next_due_at, p.name`, [...scope.params, ...(site?.params ?? [])]
    ).map((r) => this.mapPlan(r));
  }

  public saveMaintenancePlan(input: SaveMaintenancePlanDTO): MaintenancePlan {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(['manufacturing.manage', 'manufacturing.maintenance.manage']);
    if (!input.name?.trim()) throw new Error('اسم خطة الصيانة مطلوب.');
    const frequencyType = input.frequencyType ?? 'MONTHLY';
    if (!['DAILY', 'WEEKLY', 'MONTHLY', 'RUNTIME_HOURS', 'SENSOR'].includes(frequencyType)) throw new Error('نوع تكرار الخطة غير صالح.');
    if (!Number.isFinite(input.intervalValue ?? 1) || Number(input.intervalValue ?? 1) < 1) throw new Error('فترة التكرار يجب أن تكون 1 على الأقل.');
    if (frequencyType === 'RUNTIME_HOURS' && (!Number.isFinite(input.runtimeIntervalHours) || Number(input.runtimeIntervalHours) <= 0)) throw new Error('فترة ساعات التشغيل مطلوبة.');
    if (frequencyType === 'SENSOR') {
      if (!input.sensorId) throw new Error('الحساس المحدد مطلوب.');
      const sensor = this.ctx.db.query<any>('SELECT id FROM machine_sensors WHERE id = ?', [input.sensorId])[0];
      if (!sensor) throw new Error('الحساس غير موجود.');
    }
    if (input.workCenterId && !this.ctx.db.query<any>('SELECT id FROM work_centers WHERE id = ?', [input.workCenterId])[0]) throw new Error('مركز العمل غير موجود.');
    if (input.assetId && !this.ctx.db.query<any>('SELECT id FROM cmms_assets WHERE id = ?', [input.assetId])[0]) throw new Error('الأصل غير موجود.');
    const existing = input.id ? this.ctx.db.query<any>('SELECT * FROM manufacturing_maintenance_plans WHERE id = ?', [input.id])[0] : null;
    if (input.id && !existing) throw new Error('خطة الصيانة غير موجودة.');
    const id = input.id || newId('mpl');
    const branchId = existing?.branch_id ?? (this.ctx.branchAccess.getCurrentBranchId(actor) || this.ctx.branchAccess.getDefaultAccessibleBranchId(actor));
    const siteId = existing?.site_id ?? this.ctx.siteIdForWorkCenter(input.workCenterId) ?? this.ctx.siteIdForBranch(branchId);
    const count = Number(this.ctx.db.query<any>('SELECT COUNT(*) AS n FROM manufacturing_maintenance_plans')[0]?.n) || 0;
    const planNumber = existing?.plan_number || `MPL-${String(count + 1).padStart(4, '0')}`;
    const nextDueAt = input.nextDueAt ?? existing?.next_due_at ?? null;
    const nextDueHours = input.nextDueHours ?? existing?.next_due_hours ?? null;
    if (existing) {
      this.ctx.db.run(
        `UPDATE manufacturing_maintenance_plans SET asset_id=?, work_center_id=?, name=?, frequency_type=?, interval_value=?,
           runtime_interval_hours=?, sensor_id=?, sensor_condition=?, tasks_json=?, priority=?, last_performed_at=?,
           next_due_at=?, next_due_hours=?, is_active=?, updated_at=? WHERE id=?`,
        [input.assetId || null, input.workCenterId || null, input.name.trim(), frequencyType, input.intervalValue ?? 1,
         input.runtimeIntervalHours ?? null, input.sensorId || null, input.sensorCondition?.trim() || null,
         input.tasks ? JSON.stringify(input.tasks) : existing.tasks_json, input.priority || existing.priority,
         input.lastPerformedAt ?? existing.last_performed_at, nextDueAt, nextDueHours,
         input.isActive === false ? 0 : 1, new Date().toISOString(), id]);
    } else {
      this.ctx.db.run(
        `INSERT INTO manufacturing_maintenance_plans
          (id, plan_number, asset_id, work_center_id, name, frequency_type, interval_value, runtime_interval_hours,
           sensor_id, sensor_condition, tasks_json, priority, last_performed_at, next_due_at, next_due_hours,
           is_active, branch_id, site_id, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, planNumber, input.assetId || null, input.workCenterId || null, input.name.trim(), frequencyType,
         input.intervalValue ?? 1, input.runtimeIntervalHours ?? null, input.sensorId || null,
         input.sensorCondition?.trim() || null, input.tasks ? JSON.stringify(input.tasks) : null,
         input.priority || 'NORMAL', input.lastPerformedAt || null, nextDueAt, nextDueHours,
         input.isActive === false ? 0 : 1, branchId, siteId, actor.id, new Date().toISOString(), new Date().toISOString()]);
    }
    this.ctx.audit('حفظ خطة صيانة', id, { planNumber, frequencyType });
    return this.getMaintenancePlans().find((p) => p.id === id)!;
  }

  public deactivateMaintenancePlan(id: string): void {
    this.ctx.guardWrites();
    this.ctx.requireAny(['manufacturing.manage', 'manufacturing.maintenance.manage']);
    this.ctx.db.run('UPDATE manufacturing_maintenance_plans SET is_active = 0, updated_at = ? WHERE id = ?', [new Date().toISOString(), id]);
  }

  /** Plans whose calendar date, runtime hours or sensor condition has been reached. */
  public getDueMaintenancePlans(siteId?: string): MaintenancePlanDueRow[] {
    const plans = this.getMaintenancePlans(siteId).filter((p) => p.isActive);
    const today = localDateString();
    const rows: MaintenancePlanDueRow[] = [];
    for (const plan of plans) {
      const asset = plan.assetId
        ? this.ctx.db.query<any>('SELECT a.name, a.code, a.runtime_hours AS runtimeHours FROM cmms_assets a WHERE a.id = ?', [plan.assetId])[0]
        : plan.workCenterId
          ? this.ctx.db.query<any>('SELECT name, code, 0 AS runtimeHours FROM work_centers WHERE id = ?', [plan.workCenterId])[0]
          : null;
      const assetName = asset ? `${asset.code || ''} ${asset.name || ''}`.trim() : '—';
      if (plan.frequencyType === 'RUNTIME_HOURS') {
        const runtime = Number(asset?.runtimeHours) || 0;
        if (plan.nextDueHours != null && runtime >= plan.nextDueHours) {
          rows.push({ planId: plan.id, planName: plan.name, assetId: plan.assetId, assetName, frequencyType: plan.frequencyType, reason: 'RUNTIME', dueAt: null, currentValue: runtime, targetValue: plan.nextDueHours, priority: plan.priority });
        }
        continue;
      }
      if (plan.frequencyType === 'SENSOR') {
        const sensor = plan.sensorId ? this.ctx.db.query<any>('SELECT last_value AS lastValue, last_status AS lastStatus, alarm_high AS alarmHigh, alarm_low AS alarmLow FROM machine_sensors WHERE id = ?', [plan.sensorId])[0] : null;
        if (!sensor) continue;
        const condition = String(plan.sensorCondition || 'ALARM').trim();
        let hit = sensor.lastStatus === 'ALARM';
        const hasNumber = /\d/.test(condition);
        const numeric = Number(condition.replace(/[^0-9.-]/g, ''));
        if (hasNumber && Number.isFinite(numeric) && sensor.lastValue != null) {
          if (condition.startsWith('>')) hit = Number(sensor.lastValue) > numeric;
          else if (condition.startsWith('<')) hit = Number(sensor.lastValue) < numeric;
          else hit = Number(sensor.lastValue) === numeric;
        }
        if (hit) rows.push({ planId: plan.id, planName: plan.name, assetId: plan.assetId, assetName, frequencyType: plan.frequencyType, reason: 'SENSOR', dueAt: null, currentValue: sensor.lastValue == null ? null : Number(sensor.lastValue), targetValue: numeric || null, priority: plan.priority });
        continue;
      }
      if (plan.nextDueAt && plan.nextDueAt <= today) {
        rows.push({ planId: plan.id, planName: plan.name, assetId: plan.assetId, assetName, frequencyType: plan.frequencyType, reason: 'DATE', dueAt: plan.nextDueAt, currentValue: null, targetValue: null, priority: plan.priority });
      }
    }
    return rows.sort((a, b) => (a.priority === b.priority ? 0 : a.priority === 'URGENT' ? -1 : 1));
  }

  /** Converts a due plan into a scheduled work order and advances its next due. */
  public generateWorkOrderFromPlan(planId: string): MaintenanceRecord {
    const plan = this.getMaintenancePlans().find((p) => p.id === planId);
    if (!plan) throw new Error('خطة الصيانة غير موجودة.');
    const assetName = plan.assetId
      ? this.ctx.db.query<any>('SELECT name FROM cmms_assets WHERE id = ?', [plan.assetId])[0]?.name
      : plan.workCenterId ? this.ctx.db.query<any>('SELECT name FROM work_centers WHERE id = ?', [plan.workCenterId])[0]?.name : null;
    const record = this.createMaintenance({
      workCenterId: plan.workCenterId || undefined, assetId: plan.assetId || undefined,
      equipmentName: assetName || plan.name, maintenanceType: plan.frequencyType === 'SENSOR' ? 'PREDICTIVE' : 'PREVENTIVE',
      scheduledDate: localDateString(), planId: plan.id, priority: plan.priority as any,
      notes: plan.tasks.length ? plan.tasks.join(' | ') : plan.name,
    });
    const nextDate = new Date();
    if (plan.frequencyType === 'DAILY') nextDate.setDate(nextDate.getDate() + plan.intervalValue);
    else if (plan.frequencyType === 'WEEKLY') nextDate.setDate(nextDate.getDate() + plan.intervalValue * 7);
    else if (plan.frequencyType === 'MONTHLY') nextDate.setMonth(nextDate.getMonth() + plan.intervalValue);
    this.ctx.db.run(
      `UPDATE manufacturing_maintenance_plans SET last_performed_at = ?, next_due_at = ?, next_due_hours = ?, updated_at = ? WHERE id = ?`,
      [new Date().toISOString(), ['DAILY', 'WEEKLY', 'MONTHLY'].includes(plan.frequencyType) ? nextDate.toISOString().slice(0, 10) : plan.nextDueAt,
       plan.frequencyType === 'RUNTIME_HOURS' ? (Number(this.ctx.db.query<any>('SELECT runtime_hours AS h FROM cmms_assets WHERE id = ?', [plan.assetId])[0]?.h) || 0) + Number(plan.runtimeIntervalHours || 0) : plan.nextDueHours,
       new Date().toISOString(), plan.id]);
    return record;
  }

  // ── Parts / technicians / contracts ─────────────────────────────────────

  public getMaintenanceParts(maintenanceId: string): MaintenancePart[] {
    this.ctx.requireAny(['manufacturing.view', 'manufacturing.maintenance.view']);
    return this.ctx.db.query<any>(
      `SELECT id, maintenance_id AS maintenanceId, spare_part_id AS sparePartId, product_id AS productId,
              part_name AS partName, quantity, issued_qty AS issuedQty, unit, status,
              requested_by AS requestedBy, requested_at AS requestedAt, issued_by AS issuedBy, issued_at AS issuedAt, notes
       FROM manufacturing_maintenance_parts WHERE maintenance_id = ? ORDER BY requested_at`, [maintenanceId]
    ).map((r) => ({ ...r, quantity: Number(r.quantity) || 0, issuedQty: Number(r.issuedQty) || 0 }));
  }

  public requestMaintenancePart(input: SaveMaintenancePartDTO): MaintenancePart {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(['manufacturing.manage', 'manufacturing.maintenance.manage']);
    if (!input.partName?.trim()) throw new Error('اسم القطعة مطلوب.');
    if (!Number.isFinite(input.quantity) || input.quantity <= 0) throw new Error('كمية القطعة يجب أن تكون أكبر من صفر.');
    const record = this.ctx.db.query<any>('SELECT * FROM manufacturing_maintenance WHERE id = ?', [input.maintenanceId])[0];
    if (!record) throw new Error('أمر الصيانة غير موجود.');
    if (record.branch_id) this.ctx.branchAccess.requireBranchAccess(record.branch_id, actor);
    if (input.sparePartId && !this.ctx.db.query<any>('SELECT id FROM cmms_spare_parts WHERE id = ?', [input.sparePartId])[0]) throw new Error('قطعة الغيار غير موجودة.');
    const id = newId('mnp');
    const now = new Date().toISOString();
    this.ctx.db.run(
      `INSERT INTO manufacturing_maintenance_parts (id, maintenance_id, spare_part_id, product_id, part_name, quantity, unit, status, requested_by, requested_at, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'REQUESTED', ?, ?, ?)`,
      [id, input.maintenanceId, input.sparePartId || null, input.productId || null, input.partName.trim(),
       input.quantity, input.unit?.trim() || null, actor.id, now, input.notes?.trim() || null]);
    this.ctx.audit('طلب صرف قطعة غيار', id, { maintenanceId: input.maintenanceId, partName: input.partName, quantity: input.quantity });
    return this.getMaintenanceParts(input.maintenanceId).find((p) => p.id === id)!;
  }

  public issueMaintenancePart(partId: string, issuedQty?: number): MaintenancePart {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(['manufacturing.manage', 'manufacturing.maintenance.manage']);
    const part = this.ctx.db.query<any>('SELECT * FROM manufacturing_maintenance_parts WHERE id = ?', [partId])[0];
    if (!part) throw new Error('طلب القطعة غير موجود.');
    if (part.status !== 'REQUESTED') throw new Error('تم صرف هذه القطعة بالفعل.');
    const qty = issuedQty ?? Number(part.quantity);
    if (!Number.isFinite(qty) || qty <= 0 || qty > Number(part.quantity)) throw new Error('الكمية المصروفة غير صالحة.');
    const record = this.ctx.db.query<any>('SELECT * FROM manufacturing_maintenance WHERE id = ?', [part.maintenance_id])[0];
    if (record?.branch_id) this.ctx.branchAccess.requireBranchAccess(record.branch_id, actor);
    this.ctx.db.executeTransaction(() => {
      if (part.spare_part_id) {
        const spare = this.ctx.db.query<any>('SELECT stock_qty AS stockQty FROM cmms_spare_parts WHERE id = ?', [part.spare_part_id])[0];
        if (!spare || Number(spare.stockQty) < qty) throw new Error('رصيد قطعة الغيار غير كافٍ في المخزن.');
        this.ctx.db.run('UPDATE cmms_spare_parts SET stock_qty = stock_qty - ?, updated_at = ? WHERE id = ?', [qty, new Date().toISOString(), part.spare_part_id]);
      }
      this.ctx.db.run(
        `UPDATE manufacturing_maintenance_parts SET issued_qty = ?, status = 'ISSUED', issued_by = ?, issued_at = ? WHERE id = ?`,
        [qty, actor.id, new Date().toISOString(), partId]);
    });
    this.ctx.audit('صرف قطعة غيار لصيانة', partId, { issuedQty: qty });
    return this.getMaintenanceParts(part.maintenance_id).find((p) => p.id === partId)!;
  }

  public getMaintenanceTechnicians(maintenanceId: string): MaintenanceTechnician[] {
    this.ctx.requireAny(['manufacturing.view', 'manufacturing.maintenance.view']);
    return this.ctx.db.query<any>(
      `SELECT id, maintenance_id AS maintenanceId, employee_id AS employeeId, employee_name AS employeeName, role, minutes
       FROM manufacturing_maintenance_technicians WHERE maintenance_id = ?`, [maintenanceId]
    ).map((r) => ({ ...r, minutes: Number(r.minutes) || 0 }));
  }

  public addMaintenanceTechnician(input: SaveMaintenanceTechnicianDTO): MaintenanceTechnician {
    this.ctx.guardWrites();
    this.ctx.requireAny(['manufacturing.manage', 'manufacturing.maintenance.manage']);
    if (!input.employeeId && !input.employeeName?.trim()) throw new Error('الفني مطلوب.');
    if (input.minutes != null && (!Number.isFinite(input.minutes) || input.minutes < 0)) throw new Error('دقائق الفني غير صالحة.');
    if (!this.ctx.db.query<any>('SELECT id FROM manufacturing_maintenance WHERE id = ?', [input.maintenanceId])[0]) throw new Error('أمر الصيانة غير موجود.');
    const id = newId('mntch');
    this.ctx.db.run(
      `INSERT INTO manufacturing_maintenance_technicians (id, maintenance_id, employee_id, employee_name, role, minutes)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [id, input.maintenanceId, input.employeeId || null, input.employeeName?.trim() || null, input.role?.trim() || null, input.minutes ?? 0]);
    return this.getMaintenanceTechnicians(input.maintenanceId).find((t) => t.id === id)!;
  }

  public getMaintenanceContracts(): MaintenanceContract[] {
    this.ctx.requireAny(['manufacturing.view', 'manufacturing.maintenance.view']);
    return this.ctx.db.query<any>('SELECT * FROM manufacturing_maintenance_contracts ORDER BY end_date, contract_number').map((r) => ({
      id: r.id, contractNumber: r.contract_number, supplierId: r.supplier_id ?? null, supplierName: r.supplier_name ?? null,
      scope: r.scope ?? null, startDate: r.start_date ?? null, endDate: r.end_date ?? null,
      contractValue: Number(r.contract_value) || 0, status: r.status, notes: r.notes ?? null,
      branchId: r.branch_id ?? null, createdBy: r.created_by ?? null, createdAt: r.created_at, updatedAt: r.updated_at,
    }));
  }

  public saveMaintenanceContract(input: SaveMaintenanceContractDTO): MaintenanceContract {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(['manufacturing.manage', 'manufacturing.maintenance.manage']);
    if (!input.contractNumber?.trim()) throw new Error('رقم العقد مطلوب.');
    if (input.contractValue != null && (!Number.isFinite(input.contractValue) || input.contractValue < 0)) throw new Error('قيمة العقد غير صالحة.');
    if (input.startDate && input.endDate && input.endDate < input.startDate) throw new Error('تاريخ نهاية العقد قبل بدايته.');
    const existing = input.id ? this.ctx.db.query<any>('SELECT * FROM manufacturing_maintenance_contracts WHERE id = ?', [input.id])[0] : null;
    if (input.id && !existing) throw new Error('عقد الصيانة غير موجود.');
    const dup = this.ctx.db.query<any>('SELECT id FROM manufacturing_maintenance_contracts WHERE contract_number = ? AND id != ?', [input.contractNumber.trim(), input.id || ''])[0];
    if (dup) throw new Error('رقم العقد مستخدم بالفعل.');
    const id = input.id || newId('mctr');
    const branchId = existing?.branch_id ?? (this.ctx.branchAccess.getCurrentBranchId(actor) || this.ctx.branchAccess.getDefaultAccessibleBranchId(actor));
    const now = new Date().toISOString();
    if (existing) {
      this.ctx.db.run(
        `UPDATE manufacturing_maintenance_contracts SET contract_number=?, supplier_id=?, supplier_name=?, scope=?, start_date=?, end_date=?,
           contract_value=?, status=?, notes=?, updated_at=? WHERE id=?`,
        [input.contractNumber.trim(), input.supplierId || null, input.supplierName?.trim() || null, input.scope?.trim() || null,
         input.startDate || null, input.endDate || null, Number(input.contractValue) || 0, input.status || 'ACTIVE',
         input.notes?.trim() || null, now, id]);
    } else {
      this.ctx.db.run(
        `INSERT INTO manufacturing_maintenance_contracts
          (id, contract_number, supplier_id, supplier_name, scope, start_date, end_date, contract_value, status, notes, branch_id, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, input.contractNumber.trim(), input.supplierId || null, input.supplierName?.trim() || null,
         input.scope?.trim() || null, input.startDate || null, input.endDate || null, Number(input.contractValue) || 0,
         input.status || 'ACTIVE', input.notes?.trim() || null, branchId, actor.id, now, now]);
    }
    this.ctx.audit('حفظ عقد صيانة', id, { contractNumber: input.contractNumber });
    return this.getMaintenanceContracts().find((c) => c.id === id)!;
  }

  // ── Completion approval / production hand-back ──────────────────────────

  public approveMaintenanceCompletion(
    id: string,
    input: { releaseToProduction?: boolean; releaseCheckResult?: 'PASS' | 'CONDITIONAL' | 'FAIL'; effectivenessScore?: number; notes?: string },
  ): MaintenanceRecord {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(['manufacturing.manage', 'manufacturing.maintenance.manage']);
    const row = this.ctx.db.query<any>('SELECT * FROM manufacturing_maintenance WHERE id = ?', [id])[0];
    if (!row) throw new Error('سجل الصيانة غير موجود.');
    if (row.branch_id) this.ctx.branchAccess.requireBranchAccess(row.branch_id, actor);
    if (row.status !== 'COMPLETED') throw new Error('لا يمكن اعتماد الإنهاء قبل إكمال أمر الصيانة.');
    if (row.approval_status === 'APPROVED') throw new Error('أمر الصيانة معتمد بالفعل.');
    if (row.performed_by && row.performed_by === actor.id) throw new Error('لا يمكن اعتماد الإنهاء بواسطة نفس المنفذ (فصل مهام).');
    if (input.effectivenessScore != null && (!Number.isFinite(input.effectivenessScore) || input.effectivenessScore < 0 || input.effectivenessScore > 100)) throw new Error('تقييم أثر الإصلاح غير صالح.');
    const check = input.releaseCheckResult ?? (input.releaseToProduction ? 'PASS' : undefined);
    if (input.releaseToProduction && !check) throw new Error('نتيجة فحص إعادة التسليم مطلوبة.');
    if (input.releaseToProduction && check === 'FAIL') throw new Error('لا يمكن إعادة تسليم الماكينة للإنتاج بنتيجة فحص فاشلة.');
    if (input.releaseToProduction) {
      const openDowntime = Number(this.ctx.db.query<any>(
        `SELECT COUNT(*) AS n FROM manufacturing_downtime WHERE work_center_id = ? AND status IN ('OPEN','PENDING_CLASSIFICATION')`,
        [row.work_center_id])[0]?.n) || 0;
      if (openDowntime > 0) throw new Error('توجد توقفات مفتوحة على الماكينة — صنّفها وأغلقها قبل إعادة التسليم.');
    }
    const now = new Date().toISOString();
    this.ctx.db.run(
      `UPDATE manufacturing_maintenance
       SET approval_status = 'APPROVED', approved_by = ?, approved_at = ?, effectiveness_score = COALESCE(?, effectiveness_score),
           release_check_result = COALESCE(?, release_check_result),
           release_to_production_by = CASE WHEN ? = 1 THEN ? ELSE release_to_production_by END,
           release_to_production_at = CASE WHEN ? = 1 THEN ? ELSE release_to_production_at END,
           notes = CASE WHEN ? IS NULL THEN notes ELSE COALESCE(notes, '') || ? END
       WHERE id = ?`,
      [actor.id, now, input.effectivenessScore ?? null, check ?? null,
       input.releaseToProduction ? 1 : 0, actor.id, input.releaseToProduction ? 1 : 0, now,
       input.notes?.trim() || null, input.notes?.trim() ? ` | اعتماد: ${input.notes.trim()}` : '', id]);
    this.ctx.audit('اعتماد إنهاء صيانة', id, { released: !!input.releaseToProduction, check, effectivenessScore: input.effectivenessScore ?? null });
    return this.getMaintenance(id);
  }

  // ── Reliability / cost / recurring / RCM / schedule conflict ────────────

  public getReliabilityMetrics(siteId?: string): MaintenanceReliabilityRow[] {
    const actor = this.ctx.requireAny(['manufacturing.view', 'manufacturing.maintenance.view']);
    const scope = this.ctx.branchAccess.sqlScope('wc.branch_id', undefined, actor);
    const site = this.ctx.siteScope(siteId, 'wc');
    return this.ctx.db.query<any>(
      `SELECT wc.id AS workCenterId, a.id AS assetId, COALESCE(a.name, wc.name) AS name,
              COALESCE(a.runtime_hours, 0) AS runtimeHours,
              (SELECT COUNT(*) FROM cmms_breakdowns b WHERE b.work_center_id = wc.id OR b.asset_id = a.id) AS breakdowns,
              (SELECT COALESCE(SUM(d.minutes), 0) FROM manufacturing_downtime d WHERE d.work_center_id = wc.id AND d.status != 'CANCELLED') AS downtimeMinutes,
              (SELECT AVG((julianday(b.resolved_at) - julianday(b.reported_at)) * 1440) FROM cmms_breakdowns b WHERE (b.work_center_id = wc.id OR b.asset_id = a.id) AND b.resolved_at IS NOT NULL) AS mttrMinutes,
              (SELECT COALESCE(SUM(wo.total_cost), 0) FROM cmms_work_orders wo WHERE wo.work_center_id = wc.id OR wo.asset_id = a.id) AS maintenanceCost
       FROM work_centers wc
       LEFT JOIN cmms_assets a ON a.work_center_id = wc.id
       WHERE ${scope.clause}${site ? ` AND ${site.clause}` : ''}
       GROUP BY wc.id, a.id
       ORDER BY wc.code`, [...scope.params, ...(site?.params ?? [])]
    ).map((r) => {
      const runtime = Number(r.runtimeHours) || 0;
      const downtimeHours = (Number(r.downtimeMinutes) || 0) / 60;
      const breakdowns = Number(r.breakdowns) || 0;
      return {
        workCenterId: r.workCenterId, assetId: r.assetId ?? null, name: r.name,
        breakdowns, downtimeMinutes: round2(Number(r.downtimeMinutes) || 0), runtimeHours: runtime,
        mtbfHours: breakdowns > 0 && runtime > 0 ? round2(runtime / breakdowns) : null,
        mttrMinutes: r.mttrMinutes == null ? null : round2(Number(r.mttrMinutes)),
        availabilityPercent: runtime + downtimeHours > 0 ? round2((runtime / (runtime + downtimeHours)) * 100) : null,
        maintenanceCost: round2(Number(r.maintenanceCost) || 0),
      };
    });
  }

  public getMaintenanceCosts(siteId?: string): MaintenanceCostRow[] {
    const actor = this.ctx.requireAny(['manufacturing.view', 'manufacturing.maintenance.view']);
    const scope = this.ctx.branchAccess.sqlScope('m.branch_id', undefined, actor);
    const site = this.ctx.siteScope(siteId, 'm');
    const rows = this.ctx.db.query<any>(
      `SELECT m.work_center_id AS workCenterId, wc.name AS workCenterName, wc.production_line_id AS lineId, pl.name AS lineName,
              COUNT(*) AS orders, COALESCE(SUM(m.cost), 0) / 100.0 AS laborCost,
              (SELECT COALESCE(SUM(sp.issued_qty * COALESCE(ssp.unit_price, 0)), 0)
               FROM manufacturing_maintenance_parts sp LEFT JOIN cmms_spare_parts ssp ON ssp.id = sp.spare_part_id
               WHERE sp.maintenance_id = m.id) AS partsCost
       FROM manufacturing_maintenance m
       LEFT JOIN work_centers wc ON wc.id = m.work_center_id
       LEFT JOIN production_lines pl ON pl.id = wc.production_line_id
       WHERE ${scope.clause}${site ? ` AND ${site.clause}` : ''}
       GROUP BY m.work_center_id, wc.production_line_id`,
      [...scope.params, ...(site?.params ?? [])]);
    const out: MaintenanceCostRow[] = [];
    for (const r of rows) {
      out.push({ scope: 'MACHINE', id: r.workCenterId ?? null, name: r.workCenterName || 'غير محدد', orders: Number(r.orders) || 0, laborCost: round2(Number(r.laborCost) || 0), partsCost: round2(Number(r.partsCost) || 0), totalCost: round2((Number(r.laborCost) || 0) + (Number(r.partsCost) || 0)) });
      if (r.lineId) out.push({ scope: 'LINE', id: r.lineId, name: r.lineName || 'غير محدد', orders: Number(r.orders) || 0, laborCost: round2(Number(r.laborCost) || 0), partsCost: round2(Number(r.partsCost) || 0), totalCost: round2((Number(r.laborCost) || 0) + (Number(r.partsCost) || 0)) });
    }
    const merged = new Map<string, MaintenanceCostRow>();
    for (const row of out) {
      const key = `${row.scope}|${row.id || ''}`;
      const cur = merged.get(key);
      if (cur) { cur.orders += row.orders; cur.laborCost = round2(cur.laborCost + row.laborCost); cur.partsCost = round2(cur.partsCost + row.partsCost); cur.totalCost = round2(cur.totalCost + row.totalCost); }
      else merged.set(key, row);
    }
    return [...merged.values()].sort((a, b) => b.totalCost - a.totalCost);
  }

  public getRecurringFailures(siteId?: string): MaintenanceRecurringFailureRow[] {
    const actor = this.ctx.requireAny(['manufacturing.view', 'manufacturing.maintenance.view']);
    const scope = this.ctx.branchAccess.sqlScope('b.branch_id', undefined, actor);
    const site = this.ctx.siteScope(siteId, 'wc');
    return this.ctx.db.query<any>(
      `SELECT b.asset_id AS assetId, COALESCE(a.name, b.work_center_id) AS assetName,
              COALESCE(b.fault_type, 'غير محدد') AS faultType, COUNT(*) AS occurrences,
              COALESCE(SUM(CASE WHEN b.resolved_at IS NOT NULL THEN (julianday(b.resolved_at)-julianday(b.reported_at))*1440 ELSE 0 END), 0) AS totalDowntimeMinutes,
              MAX(b.reported_at) AS lastOccurredAt
       FROM cmms_breakdowns b LEFT JOIN cmms_assets a ON a.id = b.asset_id
       LEFT JOIN work_centers wc ON wc.id = b.work_center_id
       WHERE ${scope.clause}${site ? ` AND ${site.clause}` : ''}
       GROUP BY b.asset_id, COALESCE(b.fault_type, 'غير محدد')
       HAVING COUNT(*) >= 2
       ORDER BY occurrences DESC, totalDowntimeMinutes DESC`, [...scope.params, ...(site?.params ?? [])]
    ).map((r) => ({ ...r, occurrences: Number(r.occurrences) || 0, totalDowntimeMinutes: round2(Number(r.totalDowntimeMinutes) || 0) }));
  }

  /** Reliability-Centered Maintenance priority: consequence × probability. */
  public getRcmPriorities(siteId?: string): MaintenanceRcmPriorityRow[] {
    const actor = this.ctx.requireAny(['manufacturing.view', 'manufacturing.maintenance.view']);
    const scope = this.ctx.branchAccess.sqlScope('a.branch_id', undefined, actor);
    const site = this.ctx.siteScope(siteId, 'a');
    return this.ctx.db.query<any>(
      `SELECT a.id AS assetId, a.name AS assetName, COALESCE(a.criticality, 'MEDIUM') AS criticality,
              a.condition_score AS conditionScore,
              (SELECT COUNT(*) FROM cmms_breakdowns b WHERE b.asset_id = a.id) AS breakdowns,
              (SELECT COALESCE(SUM(d.minutes), 0) FROM manufacturing_downtime d WHERE d.work_center_id = a.work_center_id) AS downtimeMinutes,
              (SELECT COUNT(*) FROM machine_sensors s WHERE s.asset_id = a.id AND s.last_status = 'ALARM') AS sensorAlarms
       FROM cmms_assets a WHERE ${scope.clause}${site ? ` AND ${site.clause}` : ''}
       ORDER BY a.code`, [...scope.params, ...(site?.params ?? [])]
    ).map((r) => {
      const consequenceScore = r.criticality === 'CRITICAL' ? 100 : r.criticality === 'HIGH' ? 80 : r.criticality === 'LOW' ? 25 : 55;
      const probabilityScore = Math.min(100, (Number(r.breakdowns) || 0) * 10 + (Number(r.sensorAlarms) || 0) * 12
        + Math.min(30, (Number(r.downtimeMinutes) || 0) / 60)
        + (r.conditionScore != null ? Math.max(0, 100 - Number(r.conditionScore)) / 4 : 0));
      const rcmScore = round2(consequenceScore * 0.5 + probabilityScore * 0.5);
      const priority: MaintenanceRcmPriorityRow['priority'] = rcmScore >= 80 ? 'CRITICAL' : rcmScore >= 60 ? 'HIGH' : rcmScore >= 35 ? 'MEDIUM' : 'LOW';
      return {
        assetId: r.assetId, assetName: r.assetName, criticality: r.criticality,
        consequenceScore, probabilityScore: round2(probabilityScore), rcmScore, priority,
        recommendedStrategy: priority === 'CRITICAL' ? 'صيانة تنبؤية/حسب الحالة مع فحص أسبوعي'
          : priority === 'HIGH' ? 'صيانة وقائية مكثفة + مراقبة حساسات'
            : priority === 'MEDIUM' ? 'صيانة وقائية دورية'
              : 'تشغيل حتى الفشل مع مراقبة عامة',
      };
    }).sort((a, b) => b.rcmScore - a.rcmScore);
  }

  public getMaintenanceScheduleConflicts(from: string, to: string, siteId?: string): MaintenanceScheduleConflictRow[] {
    const actor = this.ctx.requireAny(['manufacturing.view', 'manufacturing.maintenance.view']);
    if (!from || !to || from > to) throw new Error('نطاق التاريخ غير صالح.');
    const scope = this.ctx.branchAccess.sqlScope('m.branch_id', undefined, actor);
    const site = this.ctx.siteScope(siteId, 'm');
    const rows = this.ctx.db.query<any>(
      `SELECT m.id AS maintenanceId, m.work_order_number AS workOrderNumber, m.work_center_id AS workCenterId,
              wc.name AS workCenterName, m.scheduled_date AS scheduledDate,
              po.id AS productionOrderId, po.order_number AS productionOrderNumber, p.name AS productName,
              COALESCE(SUM(MAX(pop.planned_minutes - pop.actual_minutes, 0)), 0) AS plannedMinutes
       FROM manufacturing_maintenance m
       LEFT JOIN work_centers wc ON wc.id = m.work_center_id
       JOIN production_order_operations pop ON pop.work_center_id = m.work_center_id AND pop.status IN ('PENDING','IN_PROGRESS')
       JOIN production_orders po ON po.id = pop.order_id AND po.status IN ('RELEASED','IN_PROGRESS')
       JOIN products p ON p.id = po.product_id
       WHERE ${scope.clause}${site ? ` AND ${site.clause}` : ''}
         AND m.status IN ('SCHEDULED','IN_PROGRESS') AND m.scheduled_date BETWEEN ? AND ?
         AND (po.start_date IS NULL OR po.start_date <= m.scheduled_date)
         AND (po.due_date IS NULL OR po.due_date >= m.scheduled_date)
       GROUP BY m.id, po.id`,
      [...scope.params, ...(site?.params ?? []), from, to]);
    return rows.map((r) => ({
      maintenanceId: r.maintenanceId, workOrderNumber: r.workOrderNumber ?? null,
      workCenterId: r.workCenterId ?? null, workCenterName: r.workCenterName || '—',
      scheduledDate: r.scheduledDate ?? null, productionOrderId: r.productionOrderId,
      productionOrderNumber: r.productionOrderNumber, productName: r.productName,
      overlapMinutes: Math.min(480, Number(r.plannedMinutes) || 0),
    }));
  }

  private mapMaintenance(row: any): MaintenanceRecord {
    const pick = (camel: string, snake: string) => row[camel] ?? row[snake];
    return {
      id: row.id,
      workCenterId: pick('workCenterId', 'work_center_id') ?? null,
      assetId: pick('assetId', 'asset_id') ?? null,
      workOrderNumber: pick('workOrderNumber', 'work_order_number') ?? null,
      planId: pick('planId', 'plan_id') ?? null,
      equipmentName: pick('equipmentName', 'equipment_name'),
      maintenanceType: pick('maintenanceType', 'maintenance_type'),
      status: row.status,
      priority: pick('priority', 'priority') ?? 'NORMAL',
      scheduledDate: pick('scheduledDate', 'scheduled_date') ?? null,
      completedDate: pick('completedDate', 'completed_date') ?? null,
      cost: Number(row.cost || 0) / 100,
      notes: row.notes ?? null,
      performedBy: pick('performedBy', 'performed_by') ?? null,
      problemDescription: pick('problemDescription', 'problem_description') ?? null,
      symptoms: row.symptoms ?? null,
      cause: row.cause ?? null,
      technicianId: pick('technicianId', 'technician_id') ?? null,
      technicianName: pick('technicianName', 'technician_name') ?? null,
      skillsRequired: pick('skillsRequired', 'skills_required') ?? null,
      toolsRequired: pick('toolsRequired', 'tools_required') ?? null,
      downtimeId: pick('downtimeId', 'downtime_id') ?? null,
      startedAt: pick('startedAt', 'started_at') ?? null,
      respondedAt: pick('respondedAt', 'responded_at') ?? null,
      repairedAt: pick('repairedAt', 'repaired_at') ?? null,
      repairMinutes: pick('repairMinutes', 'repair_minutes') == null ? null : Number(pick('repairMinutes', 'repair_minutes')),
      approvalStatus: pick('approvalStatus', 'approval_status') ?? 'NONE',
      approvedBy: pick('approvedBy', 'approved_by') ?? null,
      approvedAt: pick('approvedAt', 'approved_at') ?? null,
      releaseToProductionBy: pick('releaseToProductionBy', 'release_to_production_by') ?? null,
      releaseToProductionAt: pick('releaseToProductionAt', 'release_to_production_at') ?? null,
      releaseCheckResult: pick('releaseCheckResult', 'release_check_result') ?? null,
      effectivenessScore: pick('effectivenessScore', 'effectiveness_score') == null ? null : Number(pick('effectivenessScore', 'effectiveness_score')),
      contractId: pick('contractId', 'contract_id') ?? null,
      branchId: pick('branchId', 'branch_id') ?? null,
      recurrenceIntervalDays: pick('recurrenceIntervalDays', 'recurrence_interval_days') ?? null,
      createdAt: pick('createdAt', 'created_at'),
      updatedAt: pick('updatedAt', 'updated_at'),
    };
  }
}
