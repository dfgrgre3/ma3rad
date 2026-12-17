import { v4 as uuidv4 } from 'uuid';
import type { ManufacturingContext } from './context';
import {
  DOWNTIME_TYPES, SIX_BIG_LOSSES,
  type ClassifyDowntimeDTO, type CorrectiveActionStatus, type CreateDowntimeDTO,
  type DowntimeAnalytics, type DowntimeAutoSettings, type DowntimeCorrectiveAction,
  type DowntimeCorrectiveActionInput, type DowntimeFilter, type DowntimeParetoRow,
  type DowntimePart, type DowntimePartInput, type DowntimeReasonCode, type DowntimeRecord,
  type DowntimeReportRow, type DowntimeScheduleImpact, type DowntimeType,
  type SaveDowntimeReasonCodeDTO, type SixBigLoss, type UpdateDowntimeDTO,
} from './types';

type Db = ManufacturingContext['db'];
const schemaReadyDbs = new WeakSet<object>();

/** Default hierarchical reason codes seeded once (parent codes carry the loss bucket). */
const SEED_REASON_CODES: Array<{ code: string; name: string; parent?: string; loss: SixBigLoss; type: DowntimeType }> = [
  { code: 'MECH', name: 'أعطال ميكانيكية', loss: 'BREAKDOWN', type: 'BREAKDOWN' },
  { code: 'MECH-BEARING', name: 'تلف رولمان/محامل', parent: 'MECH', loss: 'BREAKDOWN', type: 'BREAKDOWN' },
  { code: 'MECH-BELT', name: 'قطع سير/جنزير', parent: 'MECH', loss: 'BREAKDOWN', type: 'BREAKDOWN' },
  { code: 'ELEC', name: 'أعطال كهربائية', loss: 'BREAKDOWN', type: 'BREAKDOWN' },
  { code: 'ELEC-MOTOR', name: 'عطل موتور', parent: 'ELEC', loss: 'BREAKDOWN', type: 'BREAKDOWN' },
  { code: 'SETUP', name: 'تجهيز وتغيير', loss: 'SETUP_ADJUSTMENT', type: 'CHANGEOVER' },
  { code: 'SETUP-PRODUCT', name: 'تغيير صنف', parent: 'SETUP', loss: 'SETUP_ADJUSTMENT', type: 'CHANGEOVER' },
  { code: 'SETUP-TOOL', name: 'تغيير عدة/قالب', parent: 'SETUP', loss: 'SETUP_ADJUSTMENT', type: 'CHANGEOVER' },
  { code: 'WAIT', name: 'انتظار وتوقفات صغيرة', loss: 'MINOR_STOPS', type: 'OPERATOR' },
  { code: 'WAIT-MATERIAL', name: 'انتظار خامات', parent: 'WAIT', loss: 'MINOR_STOPS', type: 'OPERATOR' },
  { code: 'WAIT-OPERATOR', name: 'غياب/انتظار عامل', parent: 'WAIT', loss: 'MINOR_STOPS', type: 'OPERATOR' },
  { code: 'JAM', name: 'انحشار/توقف مؤقت', parent: 'WAIT', loss: 'MINOR_STOPS', type: 'OTHER' },
  { code: 'QHOLD', name: 'وقف جودة', loss: 'PRODUCTION_REJECTS', type: 'QUALITY' },
  { code: 'STARTUP', name: 'فاقد بدء التشغيل', loss: 'STARTUP_REJECTS', type: 'OTHER' },
];

const DOWNTIME_STATUSES = ['OPEN', 'PENDING_CLASSIFICATION', 'CONFIRMED', 'CANCELLED'] as const;
const DOWNTIME_SOURCES = ['MANUAL', 'AUTO', 'MAINTENANCE', 'TELEMETRY'] as const;
const PLANNED_SOURCES = ['NONE', 'MAINTENANCE', 'SCHEDULE'] as const;
const ACTION_STATUSES: CorrectiveActionStatus[] = ['OPEN', 'IN_PROGRESS', 'DONE', 'VERIFIED', 'CANCELLED'];
const DAILY_CAPACITY_MINUTES = 8 * 60;
const AUTO_SETTING_KEYS = {
  enabled: 'downtime_auto_enabled',
  threshold: 'downtime_auto_threshold_minutes',
  lookback: 'downtime_auto_lookback_hours',
} as const;

const newId = (prefix: string) => `${prefix}_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
const round2 = (n: number) => Math.round(n * 100) / 100;
const diffMinutes = (from?: string | null, to?: string | null): number | null => {
  if (!from || !to) return null;
  const a = Date.parse(from);
  const b = Date.parse(to);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, (b - a) / 60000);
};
const dayString = (value?: string | null): string => {
  if (!value) return new Date().toISOString().slice(0, 10);
  const t = Date.parse(value);
  return Number.isFinite(t) ? new Date(t).toISOString().slice(0, 10) : String(value).slice(0, 10);
};

/**
 * Seeds default reason codes after the versioned migration creates the OEE
 * tables. Schema changes belong in migrations, not service initialization.
 */
export function ensureOeeDepthSchema(db: Db): void {
  if (schemaReadyDbs.has(db as object)) return;
  const count = db.query<{ n: number }>(`SELECT COUNT(*) AS n FROM downtime_reason_codes`)[0]?.n || 0;
  if (count === 0) {
    const now = new Date().toISOString();
    const ids = new Map<string, string>();
    SEED_REASON_CODES.forEach((seed, index) => {
      const id = `drc_${seed.code.toLowerCase().replace(/[^a-z0-9]/g, '')}`;
      ids.set(seed.code, id);
      db.run(
        `INSERT OR IGNORE INTO downtime_reason_codes (id, parent_id, code, name, loss_category, downtime_type, is_active, sort_order, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)`,
        [id, seed.parent ? ids.get(seed.parent) || null : null, seed.code, seed.name, seed.loss, seed.type, index, now]
      );
    });
  }
  schemaReadyDbs.add(db as object);
}

/**
 * Shop-floor downtime events (unplanned breakdowns, planned maintenance
 * windows, changeovers) with a full incident workflow: detection/response/
 * repair timeline, reason classification, used parts, corrective actions and
 * OEE / schedule-impact analytics.
 */
export class DowntimeModule {
  private readonly ctx: ManufacturingContext;
  constructor(ctx: ManufacturingContext) { this.ctx = ctx; }

  public getReasonCodes(includeInactive = false): DowntimeReasonCode[] {
    this.ctx.requireAny(['manufacturing.view', 'manufacturing.maintenance.view']);
    ensureOeeDepthSchema(this.ctx.db);
    return this.ctx.db.query<any>(
      `SELECT id, parent_id AS parentId, code, name, loss_category AS lossCategory,
              downtime_type AS downtimeType, is_active AS isActive, sort_order AS sortOrder
       FROM downtime_reason_codes ${includeInactive ? '' : 'WHERE is_active = 1'}
       ORDER BY sort_order, code`
    ).map((r: any) => ({ ...r, isActive: !!r.isActive }));
  }

  public async saveReasonCode(input: SaveDowntimeReasonCodeDTO): Promise<DowntimeReasonCode> {
    this.ctx.guardWrites();
    this.ctx.requireAny(['manufacturing.manage', 'manufacturing.maintenance.manage']);
    ensureOeeDepthSchema(this.ctx.db);
    const code = input.code?.trim();
    const name = input.name?.trim();
    if (!code || !name) throw new Error('رمز واسم سبب التوقف مطلوبان.');
    if (input.lossCategory && !SIX_BIG_LOSSES.includes(input.lossCategory)) throw new Error('تصنيف الفاقد غير صالح.');
    if (input.downtimeType && !DOWNTIME_TYPES.includes(input.downtimeType)) throw new Error('نوع التوقف غير صالح.');
    const parentId = input.parentId || null;
    if (parentId) {
      if (parentId === input.id) throw new Error('لا يمكن أن يكون السبب أباً لنفسه.');
      const parent = this.ctx.db.query<{ id: string; parentId: string | null }>(
        `SELECT id, parent_id AS parentId FROM downtime_reason_codes WHERE id = ?`, [parentId])[0];
      if (!parent) throw new Error('السبب الأب غير موجود.');
      let cursor: string | null = parent.parentId;
      for (let i = 0; cursor && i < 20; i++) {
        if (cursor === input.id) throw new Error('علاقة أب/ابن دائرية غير مسموحة.');
        cursor = this.ctx.db.query<{ p: string | null }>(`SELECT parent_id AS p FROM downtime_reason_codes WHERE id = ?`, [cursor])[0]?.p ?? null;
      }
    }
    const dup = this.ctx.db.query<{ id: string }>(`SELECT id FROM downtime_reason_codes WHERE code = ? AND id != ?`, [code, input.id || ''])[0];
    if (dup) throw new Error('رمز السبب مستخدم بالفعل.');
    const id = input.id || newId('drc');
    const existing = this.ctx.db.query<{ id: string }>(`SELECT id FROM downtime_reason_codes WHERE id = ?`, [id])[0];
    await this.ctx.db.executeDurableTransaction(async (db) => {
      if (existing) {
        db.run(
          `UPDATE downtime_reason_codes SET parent_id = ?, code = ?, name = ?, loss_category = ?, downtime_type = ?, is_active = ?, sort_order = ? WHERE id = ?`,
          [parentId, code, name, input.lossCategory || null, input.downtimeType || null, input.isActive === false ? 0 : 1, input.sortOrder ?? 0, id]
        );
      } else {
        db.run(
          `INSERT INTO downtime_reason_codes (id, parent_id, code, name, loss_category, downtime_type, is_active, sort_order, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [id, parentId, code, name, input.lossCategory || null, input.downtimeType || null, input.isActive === false ? 0 : 1, input.sortOrder ?? 0, new Date().toISOString()]
        );
      }
      this.ctx.audit('حفظ سبب توقف', id, { code, name, parentId });
    });
    return this.getReasonCodes(true).find((r) => r.id === id)!;
  }

  // ── Reads ─────────────────────────────────────────────────────────────────

  private baseSelect(): string {
    return `SELECT d.id, d.work_center_id AS workCenterId, w.name AS workCenterName,
                   d.production_line_id AS productionLineId, l.name AS productionLineName,
                   d.machine_id AS machineId, m.name AS machineName,
                   d.operation_id AS operationId, d.production_order_id AS productionOrderId,
                   po.order_number AS orderNumber, d.minutes, d.reason, d.downtime_type AS downtimeType,
                   d.reason_code_id AS reasonCodeId, c.name AS reasonCodeName,
                   d.sub_reason_code_id AS subReasonCodeId, sc.name AS subReasonCodeName,
                   d.cmms_breakdown_id AS cmmsBreakdownId, d.maintenance_id AS maintenanceId,
                   mm.equipment_name AS maintenanceTitle,
                   d.started_at AS startedAt, d.ended_at AS endedAt,
                   d.detected_at AS detectedAt, d.responded_at AS respondedAt, d.repaired_at AS repairedAt,
                   d.planned, d.planned_source AS plannedSource, d.source, d.status,
                   d.responsible_user_id AS responsibleUserId, d.responsible_name AS responsibleName,
                   d.lost_quantity AS lostQuantity, d.lost_quantity_unit AS lostQuantityUnit,
                   d.shift_name AS shiftName, d.shift_date AS shiftDate,
                   d.classification_requested_at AS classificationRequestedAt,
                   d.classified_by AS classifiedBy, d.classified_at AS classifiedAt,
                   d.notes, d.branch_id AS branchId, d.created_by AS createdBy, d.created_at AS createdAt
            FROM manufacturing_downtime d
            LEFT JOIN work_centers w ON w.id = d.work_center_id
            LEFT JOIN work_centers m ON m.id = d.machine_id
            LEFT JOIN production_lines l ON l.id = d.production_line_id
            LEFT JOIN production_orders po ON po.id = d.production_order_id
            LEFT JOIN downtime_reason_codes c ON c.id = d.reason_code_id
            LEFT JOIN downtime_reason_codes sc ON sc.id = d.sub_reason_code_id
            LEFT JOIN manufacturing_maintenance mm ON mm.id = d.maintenance_id`;
  }

  private normalize(row: any): DowntimeRecord {
    return {
      ...row,
      minutes: Number(row.minutes) || 0,
      planned: Number(row.planned) === 1,
      lostQuantity: row.lostQuantity == null ? undefined : Number(row.lostQuantity),
    } as DowntimeRecord;
  }

  private filterParts(filter: DowntimeFilter | undefined, actor: ReturnType<ManufacturingContext['requireAny']>, alias = 'd') {
    const scope = this.ctx.branchAccess.sqlScope(`${alias}.branch_id`, undefined, actor);
    const where: string[] = [scope.clause];
    const params: Array<string | number> = [...scope.params];
    if (filter?.workCenterId) { where.push(`${alias}.work_center_id = ?`); params.push(filter.workCenterId); }
    if (filter?.productionLineId) { where.push(`${alias}.production_line_id = ?`); params.push(filter.productionLineId); }
    if (filter?.machineId) { where.push(`${alias}.machine_id = ?`); params.push(filter.machineId); }
    if (filter?.productionOrderId) { where.push(`${alias}.production_order_id = ?`); params.push(filter.productionOrderId); }
    if (filter?.from) { where.push(`COALESCE(${alias}.started_at, ${alias}.created_at) >= ?`); params.push(`${filter.from}T00:00:00`); }
    if (filter?.to) { where.push(`COALESCE(${alias}.started_at, ${alias}.created_at) <= ?`); params.push(`${filter.to}T23:59:59`); }
    if (filter?.shiftName) { where.push(`${alias}.shift_name = ?`); params.push(filter.shiftName); }
    if (filter?.planned !== undefined) { where.push(`${alias}.planned = ?`); params.push(filter.planned ? 1 : 0); }
    if (filter?.status) { where.push(`${alias}.status = ?`); params.push(filter.status); }
    else { where.push(`${alias}.status != 'CANCELLED'`); }
    if (filter?.source) { where.push(`${alias}.source = ?`); params.push(filter.source); }
    const site = this.ctx.siteScope(filter?.siteId, alias);
    if (site) { where.push(site.clause); params.push(...site.params); }
    return { where: where.join(' AND '), params };
  }

  public getDowntimeRecords(filter?: DowntimeFilter): DowntimeRecord[] {
    const actor = this.ctx.requireAny(['manufacturing.view', 'manufacturing.maintenance.view']);
    const { where, params } = this.filterParts(filter, actor);
    return this.ctx.db.query<any>(
      `${this.baseSelect()} WHERE ${where} ORDER BY COALESCE(d.started_at, d.created_at) DESC`,
      params
    ).map((r) => this.normalize(r));
  }

  private getDowntimeRecord(id: string): DowntimeRecord {
    return this.normalize(this.ctx.db.query<any>(`${this.baseSelect()} WHERE d.id = ?`, [id])[0]);
  }

  // ── Record / update / classify ───────────────────────────────────────────

  private validateHierarchy(mainId?: string | null, subId?: string | null): void {
    if (mainId) {
      const main = this.ctx.db.query<{ id: string }>('SELECT id FROM downtime_reason_codes WHERE id = ?', [mainId])[0];
      if (!main) throw new Error('السبب الرئيسي غير موجود.');
    }
    if (subId) {
      const sub = this.ctx.db.query<{ id: string; parentId: string | null }>(
        'SELECT id, parent_id AS parentId FROM downtime_reason_codes WHERE id = ?', [subId])[0];
      if (!sub) throw new Error('السبب الفرعي غير موجود.');
      if (mainId) {
        let cursor: string | null = sub.parentId;
        let found = sub.id === mainId;
        for (let i = 0; cursor && !found && i < 20; i++) {
          if (cursor === mainId) { found = true; break; }
          cursor = this.ctx.db.query<{ p: string | null }>('SELECT parent_id AS p FROM downtime_reason_codes WHERE id = ?', [cursor])[0]?.p ?? null;
        }
        if (!found) throw new Error('السبب الفرعي لا يتبع السبب الرئيسي المحدد.');
      }
    }
  }

  private resolveTimes(input: { startedAt?: string; endedAt?: string; minutes?: number }) {
    let minutes = Number(input.minutes);
    if (input.startedAt && input.endedAt) {
      const computed = diffMinutes(input.startedAt, input.endedAt);
      if (computed == null) throw new Error('وقت البداية أو النهاية غير صالح.');
      minutes = computed;
    }
    if (!Number.isFinite(minutes) || minutes <= 0) {
      throw new Error('مدة التوقف يجب أن تكون رقماً أكبر من صفر (أو أدخل وقت بداية ونهاية صالحين).');
    }
    return round2(minutes);
  }

  private assertChronology(values: Array<[string, string | null | undefined]>): void {
    const present = values.filter(([, v]) => !!v).map(([k, v]) => [k, Date.parse(v!)] as const);
    for (let i = 1; i < present.length; i++) {
      if (present[i][1] < present[i - 1][1]) {
        throw new Error(`ترتيب الأوقات غير صحيح: ${present[i][0]} قبل ${present[i - 1][0]}.`);
      }
    }
  }

  public async recordDowntime(input: CreateDowntimeDTO): Promise<DowntimeRecord> {
    this.ctx.guardWrites();
    ensureOeeDepthSchema(this.ctx.db);
    const actor = this.ctx.requireAny(['manufacturing.manage', 'manufacturing.maintenance.manage']);
    const minutes = this.resolveTimes(input);
    let downtimeType = input.downtimeType || 'OTHER';
    let reason = input.reason?.trim() || null;
    this.validateHierarchy(input.reasonCodeId, input.subReasonCodeId);
    if (input.reasonCodeId) {
      const codeRow = this.ctx.db.query<{ id: string; name: string; downtimeType: DowntimeType | null }>(
        `SELECT id, name, downtime_type AS downtimeType FROM downtime_reason_codes WHERE id = ?`, [input.reasonCodeId])[0];
      if (!codeRow) throw new Error('سبب التوقف المختار غير موجود.');
      if (!input.downtimeType && codeRow.downtimeType) downtimeType = codeRow.downtimeType;
      if (!reason) reason = codeRow.name;
    }
    if (!DOWNTIME_TYPES.includes(downtimeType)) throw new Error('نوع التوقف غير صالح.');
    const source = input.source ?? 'MANUAL';
    if (!DOWNTIME_SOURCES.includes(source as never)) throw new Error('مصدر التوقف غير صالح.');
    const status = input.status ?? 'CONFIRMED';
    if (!DOWNTIME_STATUSES.includes(status as never)) throw new Error('حالة التوقف غير صالحة.');
    if (input.cmmsBreakdownId) {
      const breakdown = this.ctx.db.query<{ id: string }>(`SELECT id FROM cmms_breakdowns WHERE id = ?`, [input.cmmsBreakdownId])[0];
      if (!breakdown) throw new Error('بلاغ العطل في نظام الصيانة غير موجود.');
    }
    if (input.maintenanceId) {
      const maintenance = this.ctx.db.query<{ id: string }>(`SELECT id FROM manufacturing_maintenance WHERE id = ?`, [input.maintenanceId])[0];
      if (!maintenance) throw new Error('أمر الصيانة المرتبط غير موجود.');
    }
    if (input.lostQuantity != null && (!Number.isFinite(Number(input.lostQuantity)) || Number(input.lostQuantity) < 0)) {
      throw new Error('الكمية المفقودة يجب أن تكون رقماً غير سالب.');
    }
    this.assertChronology([
      ['الاكتشاف', input.detectedAt || input.startedAt],
      ['الاستجابة', input.respondedAt],
      ['الإصلاح', input.repairedAt],
      ['النهاية', input.endedAt],
    ]);

    // Resolve branch scope from the linked entities, falling back to input/default.
    let branchId: string | null = input.branchId || null;
    if (input.workCenterId) {
      const wc = this.ctx.db.query<{ branchId: string | null }>(`SELECT branch_id AS branchId FROM work_centers WHERE id = ?`, [input.workCenterId])[0];
      if (!wc) throw new Error('مركز العمل غير موجود.');
      branchId = branchId || wc.branchId;
    }
    if (input.machineId) {
      const machine = this.ctx.db.query<{ branchId: string | null }>(`SELECT branch_id AS branchId FROM work_centers WHERE id = ?`, [input.machineId])[0];
      if (!machine) throw new Error('الماكينة غير موجودة.');
      branchId = branchId || machine.branchId;
    }
    if (input.productionLineId) {
      const line = this.ctx.db.query<{ branchId: string | null }>(`SELECT branch_id AS branchId FROM production_lines WHERE id = ?`, [input.productionLineId])[0];
      if (!line) throw new Error('خط الإنتاج غير موجود.');
      branchId = branchId || line.branchId;
    }
    if (input.operationId) {
      const op = this.ctx.db.query<{ branchId: string | null }>(
        `SELECT o.branch_id AS branchId FROM production_order_operations pop
         JOIN production_orders o ON o.id = pop.order_id WHERE pop.id = ?`, [input.operationId])[0];
      if (!op) throw new Error('العملية غير موجودة.');
      branchId = branchId || op.branchId;
    }
    if (input.productionOrderId) {
      const order = this.ctx.db.query<{ branchId: string | null }>(
        `SELECT branch_id AS branchId FROM production_orders WHERE id = ?`, [input.productionOrderId])[0];
      if (!order) throw new Error('أمر الإنتاج غير موجود.');
      branchId = branchId || order.branchId;
    }
    if (!branchId) branchId = this.ctx.branchAccess.getDefaultAccessibleBranchId(actor);
    this.ctx.branchAccess.requireBranchAccess(branchId, actor);
    const prior = this.ctx.idempotentPrior('DOWNTIME_RECORD', input.idempotencyKey);
    if (prior) return this.getDowntimeRecord(prior);

    let siteId = this.ctx.siteIdForWorkCenter(input.machineId || input.workCenterId);
    if (!siteId && input.productionOrderId) {
      const orderSite = this.ctx.db.query<{ siteId: string | null }>(
        `SELECT site_id AS siteId FROM production_orders WHERE id = ?`, [input.productionOrderId])[0];
      siteId = orderSite?.siteId ?? null;
    }
    siteId = siteId || this.ctx.siteIdForBranch(branchId);

    const planned = input.planned ?? (downtimeType === 'PLANNED_MAINTENANCE' || downtimeType === 'CHANGEOVER');
    const plannedSource = input.plannedSource
      ?? (planned ? (input.maintenanceId || input.cmmsBreakdownId ? 'MAINTENANCE' : 'SCHEDULE') : 'NONE');
    if (!PLANNED_SOURCES.includes(plannedSource as never)) throw new Error('مصدر التخطيط غير صالح.');

    const startedAt = input.startedAt || null;
    const shiftDate = input.shiftDate || dayString(startedAt);
    const id = newId('dt');
    const now = new Date().toISOString();
    await this.ctx.db.executeDurableTransaction(async (db) => {
      db.run(
        `INSERT INTO manufacturing_downtime
          (id, work_center_id, production_line_id, machine_id, operation_id, production_order_id, minutes, reason,
           downtime_type, cmms_breakdown_id, maintenance_id, started_at, ended_at, detected_at, responded_at, repaired_at,
           planned, planned_source, source, status, responsible_user_id, responsible_name, lost_quantity, lost_quantity_unit,
           shift_name, shift_date, reason_code_id, sub_reason_code_id, classification_requested_at, notes,
           branch_id, site_id, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id, input.workCenterId || null, input.productionLineId || null, input.machineId || null,
          input.operationId || null, input.productionOrderId || null, minutes, reason,
          downtimeType, input.cmmsBreakdownId || null, input.maintenanceId || null,
          startedAt, input.endedAt || null, input.detectedAt || startedAt, input.respondedAt || null, input.repairedAt || null,
          planned ? 1 : 0, plannedSource, source, status,
          input.responsibleUserId || null, input.responsibleName?.trim() || null,
          input.lostQuantity ?? null, input.lostQuantityUnit?.trim() || null,
          input.shiftName?.trim() || null, shiftDate,
          input.reasonCodeId || null, input.subReasonCodeId || null,
          status === 'PENDING_CLASSIFICATION' ? now : null, input.notes?.trim() || null,
          branchId, siteId, actor.id, now,
        ]
      );
      this.ctx.audit('تسجيل توقف إنتاج', id, {
        workCenterId: input.workCenterId || null, machineId: input.machineId || null,
        minutes, reason, planned, source, status,
      }, {
        entityType: 'DOWNTIME',
        siteId,
        source: source === 'AUTO' || source === 'TELEMETRY' ? 'DEVICE' : 'USER',
        after: { minutes, reason, planned, status },
      });
      this.ctx.rememberIdempotent('DOWNTIME_RECORD', input.idempotencyKey, id);
    });
    return this.getDowntimeRecord(id);
  }

  private scopedDowntime(id: string, actor: ReturnType<ManufacturingContext['requireAny']>) {
    const scope = this.ctx.branchAccess.sqlScope('d.branch_id', undefined, actor);
    const row = this.ctx.db.query<any>(
      `SELECT * FROM manufacturing_downtime d WHERE d.id = ? AND ${scope.clause}`, [id, ...scope.params])[0];
    if (!row) throw new Error('سجل التوقف غير موجود أو خارج نطاق الفرع.');
    return row;
  }

  public updateDowntime(id: string, input: UpdateDowntimeDTO): DowntimeRecord {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(['manufacturing.manage', 'manufacturing.maintenance.manage']);
    const row = this.scopedDowntime(id, actor);
    if (row.status === 'CANCELLED') throw new Error('التوقف ملغى ولا يمكن تعديله.');
    if (input.maintenanceId) {
      const maintenance = this.ctx.db.query<{ id: string }>(`SELECT id FROM manufacturing_maintenance WHERE id = ?`, [input.maintenanceId])[0];
      if (!maintenance) throw new Error('أمر الصيانة المرتبط غير موجود.');
    }
    if (input.cmmsBreakdownId) {
      const breakdown = this.ctx.db.query<{ id: string }>(`SELECT id FROM cmms_breakdowns WHERE id = ?`, [input.cmmsBreakdownId])[0];
      if (!breakdown) throw new Error('بلاغ العطل في نظام الصيانة غير موجود.');
    }
    const startedAt = row.started_at as string | null;
    const endedAt = input.endedAt !== undefined ? input.endedAt : row.ended_at;
    let minutes = input.minutes;
    if (minutes == null && startedAt && endedAt) {
      const computed = diffMinutes(startedAt, endedAt);
      if (computed != null) minutes = computed;
    }
    if (minutes != null && (!Number.isFinite(Number(minutes)) || Number(minutes) <= 0)) throw new Error('مدة التوقف غير صالحة.');
    if (input.lostQuantity != null && (!Number.isFinite(Number(input.lostQuantity)) || Number(input.lostQuantity) < 0)) {
      throw new Error('الكمية المفقودة يجب أن تكون رقماً غير سالب.');
    }
    const sets: string[] = [];
    const params: any[] = [];
    const push = (column: string, value: unknown) => { sets.push(`${column} = ?`); params.push(value); };
    if (input.endedAt !== undefined) push('ended_at', input.endedAt);
    if (minutes != null) push('minutes', round2(Number(minutes)));
    if (input.reason !== undefined) push('reason', input.reason?.trim() || null);
    if (input.downtimeType !== undefined) {
      if (!DOWNTIME_TYPES.includes(input.downtimeType)) throw new Error('نوع التوقف غير صالح.');
      push('downtime_type', input.downtimeType);
    }
    if (input.responsibleUserId !== undefined) push('responsible_user_id', input.responsibleUserId);
    if (input.responsibleName !== undefined) push('responsible_name', input.responsibleName?.trim() || null);
    if (input.respondedAt !== undefined) push('responded_at', input.respondedAt);
    if (input.repairedAt !== undefined) push('repaired_at', input.repairedAt);
    if (input.detectedAt !== undefined) push('detected_at', input.detectedAt);
    if (input.lostQuantity !== undefined) push('lost_quantity', input.lostQuantity);
    if (input.lostQuantityUnit !== undefined) push('lost_quantity_unit', input.lostQuantityUnit?.trim() || null);
    if (input.maintenanceId !== undefined) push('maintenance_id', input.maintenanceId);
    if (input.cmmsBreakdownId !== undefined) push('cmms_breakdown_id', input.cmmsBreakdownId);
    if (input.notes !== undefined) push('notes', input.notes?.trim() || null);
    if (sets.length) {
      this.ctx.db.run(`UPDATE manufacturing_downtime SET ${sets.join(', ')} WHERE id = ?`, [...params, id]);
      this.ctx.audit('تعديل سجل توقف', id, { fields: sets.map((s) => s.split(' ')[0]) });
    }
    return this.getDowntimeRecord(id);
  }

  public classifyDowntime(id: string, input: ClassifyDowntimeDTO): DowntimeRecord {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(['manufacturing.manage', 'manufacturing.maintenance.manage']);
    const row = this.scopedDowntime(id, actor);
    if (row.status === 'CANCELLED') throw new Error('التوقف ملغى.');
    if (!input.reasonCodeId && !input.reason?.trim() && !row.reason_code_id) throw new Error('اختر سبب التوقف الرئيسي قبل الاعتماد.');
    this.validateHierarchy(input.reasonCodeId ?? row.reason_code_id, input.subReasonCodeId);
    let downtimeType = input.downtimeType;
    let reason = input.reason?.trim() || null;
    if (input.reasonCodeId) {
      const code = this.ctx.db.query<{ name: string; downtimeType: DowntimeType | null }>(
        'SELECT name, downtime_type AS downtimeType FROM downtime_reason_codes WHERE id = ?', [input.reasonCodeId])[0];
      if (!code) throw new Error('السبب الرئيسي غير موجود.');
      downtimeType = downtimeType || code.downtimeType || undefined;
      reason = reason || code.name;
    }
    const planned = input.planned ?? Number(row.planned) === 1;
    const plannedSource = input.plannedSource ?? (planned ? (row.maintenance_id ? 'MAINTENANCE' : 'SCHEDULE') : 'NONE');
    if (!PLANNED_SOURCES.includes(plannedSource as never)) throw new Error('مصدر التخطيط غير صالح.');
    if (input.lostQuantity != null && (!Number.isFinite(input.lostQuantity) || input.lostQuantity < 0)) throw new Error('الكمية المفقودة غير صالحة.');
    this.ctx.db.run(
      `UPDATE manufacturing_downtime
       SET reason_code_id = ?, sub_reason_code_id = ?, reason = COALESCE(?, reason),
           downtime_type = COALESCE(?, downtime_type), planned = ?, planned_source = ?,
           responsible_user_id = COALESCE(?, responsible_user_id),
           responsible_name = COALESCE(?, responsible_name),
           lost_quantity = COALESCE(?, lost_quantity), lost_quantity_unit = COALESCE(?, lost_quantity_unit),
           status = 'CONFIRMED', classified_by = ?, classified_at = ?
       WHERE id = ?`,
      [input.reasonCodeId ?? row.reason_code_id ?? null, input.subReasonCodeId ?? null, reason,
       downtimeType ?? null, planned ? 1 : 0, plannedSource,
       input.responsibleUserId ?? null, input.responsibleName?.trim() || null,
       input.lostQuantity ?? null, input.lostQuantityUnit?.trim() || null,
       actor.id, new Date().toISOString(), id]
    );
    this.ctx.audit('اعتماد تصنيف توقف', id, { reasonCodeId: input.reasonCodeId ?? null, planned });
    return this.getDowntimeRecord(id);
  }

  public requestClassification(id: string): DowntimeRecord {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(['manufacturing.manage', 'manufacturing.maintenance.manage']);
    this.scopedDowntime(id, actor);
    this.ctx.db.run(
      `UPDATE manufacturing_downtime SET status = 'PENDING_CLASSIFICATION', classification_requested_at = COALESCE(classification_requested_at, ?) WHERE id = ?`,
      [new Date().toISOString(), id]
    );
    return this.getDowntimeRecord(id);
  }

  public cancelDowntime(id: string, reason: string): DowntimeRecord {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(['manufacturing.manage', 'manufacturing.maintenance.manage']);
    if (!reason?.trim()) throw new Error('سبب الإلغاء مطلوب.');
    this.scopedDowntime(id, actor);
    this.ctx.db.run(
      `UPDATE manufacturing_downtime SET status = 'CANCELLED', notes = COALESCE(notes, '') || ? WHERE id = ?`,
      [` | إلغاء: ${reason.trim()}`, id]
    );
    this.ctx.audit('إلغاء توقف', id, { reason: reason.trim() });
    return this.getDowntimeRecord(id);
  }

  public linkDowntimeToMaintenance(downtimeId: string, maintenanceId: string | null): DowntimeRecord {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(['manufacturing.manage', 'manufacturing.maintenance.manage']);
    this.scopedDowntime(downtimeId, actor);
    if (maintenanceId) {
      const maintenance = this.ctx.db.query<{ id: string }>(`SELECT id FROM manufacturing_maintenance WHERE id = ?`, [maintenanceId])[0];
      if (!maintenance) throw new Error('أمر الصيانة غير موجود.');
    }
    this.ctx.db.run(
      `UPDATE manufacturing_downtime
       SET maintenance_id = ?, planned = CASE WHEN ? IS NULL THEN planned ELSE 1 END,
           planned_source = CASE WHEN ? IS NULL THEN planned_source ELSE 'MAINTENANCE' END
       WHERE id = ?`,
      [maintenanceId, maintenanceId, maintenanceId, downtimeId]
    );
    this.ctx.audit('ربط توقف بأمر صيانة', downtimeId, { maintenanceId });
    return this.getDowntimeRecord(downtimeId);
  }

  // ── Parts ─────────────────────────────────────────────────────────────────

  public getDowntimeParts(downtimeId: string): DowntimePart[] {
    const actor = this.ctx.requireAny(['manufacturing.view', 'manufacturing.maintenance.view']);
    this.scopedDowntime(downtimeId, actor);
    return this.ctx.db.query<any>(
      `SELECT id, downtime_id AS downtimeId, product_id AS productId, part_name AS partName,
              quantity, unit, unit_cost AS unitCost, notes, created_at AS createdAt
       FROM downtime_parts WHERE downtime_id = ? ORDER BY created_at`, [downtimeId]
    ).map((r) => ({ ...r, quantity: Number(r.quantity) || 0, unitCost: r.unitCost == null ? undefined : Number(r.unitCost) }));
  }

  public replaceDowntimeParts(downtimeId: string, parts: DowntimePartInput[]): DowntimePart[] {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(['manufacturing.manage', 'manufacturing.maintenance.manage']);
    this.scopedDowntime(downtimeId, actor);
    parts.forEach((p) => {
      if (!p.partName?.trim()) throw new Error('اسم القطعة مطلوب.');
      if (!Number.isFinite(Number(p.quantity)) || Number(p.quantity) <= 0) throw new Error(`كمية «${p.partName}» يجب أن تكون أكبر من صفر.`);
      if (p.unitCost != null && (!Number.isFinite(Number(p.unitCost)) || Number(p.unitCost) < 0)) throw new Error('تكلفة القطعة غير صالحة.');
    });
    this.ctx.db.executeTransaction(() => {
      this.ctx.db.run('DELETE FROM downtime_parts WHERE downtime_id = ?', [downtimeId]);
      for (const p of parts) {
        this.ctx.db.run(
          `INSERT INTO downtime_parts (id, downtime_id, product_id, part_name, quantity, unit, unit_cost, notes, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [newId('dtp'), downtimeId, p.productId || null, p.partName.trim(), Number(p.quantity),
           p.unit?.trim() || null, p.unitCost ?? null, p.notes?.trim() || null, new Date().toISOString()]
        );
      }
    });
    this.ctx.audit('حفظ قطع توقف مستخدمة', downtimeId, { parts: parts.length });
    return this.getDowntimeParts(downtimeId);
  }

  // ── Corrective actions ───────────────────────────────────────────────────

  public getCorrectiveActions(downtimeId?: string): DowntimeCorrectiveAction[] {
    const actor = this.ctx.requireAny(['manufacturing.view', 'manufacturing.maintenance.view']);
    const scope = this.ctx.branchAccess.sqlScope('d.branch_id', undefined, actor);
    const conditions = [scope.clause];
    const params: any[] = [...scope.params];
    if (downtimeId) { conditions.push('a.downtime_id = ?'); params.push(downtimeId); }
    return this.ctx.db.query<any>(
      `SELECT a.id, a.downtime_id AS downtimeId, a.description, a.owner_user_id AS ownerUserId,
              a.owner_name AS ownerName, a.due_date AS dueDate, a.status, a.completed_at AS completedAt,
              a.verified_by AS verifiedBy, a.verified_at AS verifiedAt, a.notes,
              a.created_at AS createdAt, a.updated_at AS updatedAt
       FROM downtime_corrective_actions a
       JOIN manufacturing_downtime d ON d.id = a.downtime_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY CASE a.status WHEN 'OPEN' THEN 0 WHEN 'IN_PROGRESS' THEN 1 WHEN 'DONE' THEN 2 WHEN 'VERIFIED' THEN 3 ELSE 4 END,
                a.due_date, a.created_at`,
      params
    );
  }

  public replaceCorrectiveActions(downtimeId: string, actions: DowntimeCorrectiveActionInput[]): DowntimeCorrectiveAction[] {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(['manufacturing.manage', 'manufacturing.maintenance.manage']);
    this.scopedDowntime(downtimeId, actor);
    actions.forEach((a, i) => {
      if (!a.description?.trim()) throw new Error(`وصف الإجراء التصحيحي ${i + 1} مطلوب.`);
      if (a.dueDate && !/^\d{4}-\d{2}-\d{2}$/.test(a.dueDate)) throw new Error('تاريخ استحقاق الإجراء غير صالح.');
    });
    const now = new Date().toISOString();
    this.ctx.db.executeTransaction(() => {
      this.ctx.db.run(`DELETE FROM downtime_corrective_actions WHERE downtime_id = ? AND status IN ('OPEN','IN_PROGRESS')`, [downtimeId]);
      for (const a of actions) {
        this.ctx.db.run(
          `INSERT INTO downtime_corrective_actions
            (id, downtime_id, description, owner_user_id, owner_name, due_date, status, notes, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, 'OPEN', ?, ?, ?)`,
          [newId('dca'), downtimeId, a.description.trim(), a.ownerUserId || null,
           a.ownerName?.trim() || null, a.dueDate || null, a.notes?.trim() || null, now, now]
        );
      }
    });
    this.ctx.audit('إضافة إجراءات تصحيحية لتوقف', downtimeId, { actions: actions.length });
    return this.getCorrectiveActions(downtimeId);
  }

  public updateCorrectiveActionStatus(actionId: string, status: CorrectiveActionStatus, notes?: string): DowntimeCorrectiveAction {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(['manufacturing.manage', 'manufacturing.maintenance.manage']);
    if (!ACTION_STATUSES.includes(status)) throw new Error('حالة الإجراء التصحيحي غير صالحة.');
    const scope = this.ctx.branchAccess.sqlScope('d.branch_id', undefined, actor);
    const row = this.ctx.db.query<any>(
      `SELECT a.* FROM downtime_corrective_actions a JOIN manufacturing_downtime d ON d.id = a.downtime_id
       WHERE a.id = ? AND ${scope.clause}`, [actionId, ...scope.params])[0];
    if (!row) throw new Error('الإجراء التصحيحي غير موجود أو خارج نطاق الفرع.');
    if (row.status === 'VERIFIED' && status !== 'VERIFIED') throw new Error('الإجراء الموثق لا يمكن إعادة فتحه.');
    const now = new Date().toISOString();
    this.ctx.db.run(
      `UPDATE downtime_corrective_actions
       SET status = ?, notes = COALESCE(?, notes),
           completed_at = CASE WHEN ? IN ('DONE','VERIFIED') THEN COALESCE(completed_at, ?) ELSE completed_at END,
           verified_by = CASE WHEN ? = 'VERIFIED' THEN ? ELSE verified_by END,
           verified_at = CASE WHEN ? = 'VERIFIED' THEN ? ELSE verified_at END,
           updated_at = ?
       WHERE id = ?`,
      [status, notes?.trim() || null, status, now, status, actor.id, status, now, now, actionId]
    );
    this.ctx.audit('تحديث إجراء تصحيحي', row.downtime_id, { actionId, status });
    return this.getCorrectiveActions(row.downtime_id).find((a) => a.id === actionId)!;
  }

  // ── Analytics / Pareto / reports ─────────────────────────────────────────

  public getDowntimePareto(filter?: DowntimeFilter): DowntimeParetoRow[] {
    const actor = this.ctx.requireAny(['manufacturing.view', 'manufacturing.maintenance.view']);
    const { where, params } = this.filterParts(filter, actor);
    const rows = this.ctx.db.query<any>(
      `SELECT COALESCE(d.reason_code_id, d.reason, '') AS key,
              c.code AS code, COALESCE(c.name, d.reason, 'بدون سبب') AS label,
              SUM(d.minutes) AS minutes, COUNT(*) AS events,
              COALESCE(SUM(d.lost_quantity), 0) AS lostQuantity
       FROM manufacturing_downtime d
       LEFT JOIN downtime_reason_codes c ON c.id = d.reason_code_id
       WHERE ${where}
       GROUP BY COALESCE(d.reason_code_id, d.reason, '')
       ORDER BY minutes DESC`, params);
    const total = rows.reduce((sum, r) => sum + (Number(r.minutes) || 0), 0) || 1;
    let cumulative = 0;
    return rows.map((r) => {
      const minutes = Number(r.minutes) || 0;
      cumulative += minutes;
      return {
        key: String(r.key || ''), code: r.code ?? null, label: r.label,
        minutes: round2(minutes), events: Number(r.events) || 0,
        lostQuantity: round2(Number(r.lostQuantity) || 0),
        percent: round2((minutes / total) * 100), cumulativePercent: round2((cumulative / total) * 100),
      };
    });
  }

  /** Reasons that recur at least `minEvents` times in the period (repeat-failure watch list). */
  public getRecurringDowntimeReasons(minEvents = 3, filter?: DowntimeFilter): DowntimeParetoRow[] {
    const rows = this.getDowntimePareto(filter);
    return rows.filter((r) => r.events >= Math.max(2, minEvents));
  }

  public getDowntimeAnalytics(filter?: DowntimeFilter): DowntimeAnalytics {
    const records = this.getDowntimeRecords(filter);
    const totalMinutes = records.reduce((s, r) => s + r.minutes, 0);
    const plannedMinutes = records.filter((r) => r.planned).reduce((s, r) => s + r.minutes, 0);
    const mttaValues = records.map((r) => diffMinutes(r.detectedAt || r.startedAt, r.respondedAt)).filter((v): v is number => v != null);
    const mttrValues = records.map((r) => diffMinutes(r.detectedAt || r.startedAt, r.repairedAt)).filter((v): v is number => v != null);
    const group = <T>(key: (r: DowntimeRecord) => string, map: (r: DowntimeRecord, k: string) => T) => {
      const bag = new Map<string, { minutes: number; events: number; sample: T }>();
      for (const r of records) {
        const k = key(r);
        const cur = bag.get(k);
        if (cur) { cur.minutes += r.minutes; cur.events += 1; }
        else bag.set(k, { minutes: r.minutes, events: 1, sample: map(r, k) });
      }
      return [...bag.values()].map((v) => ({ ...v.sample, minutes: round2(v.minutes), events: v.events } as T & { minutes: number; events: number }));
    };
    return {
      totalMinutes: round2(totalMinutes),
      plannedMinutes: round2(plannedMinutes),
      unplannedMinutes: round2(totalMinutes - plannedMinutes),
      events: records.length,
      pendingClassification: records.filter((r) => r.status === 'PENDING_CLASSIFICATION').length,
      maintenanceLinked: records.filter((r) => r.maintenanceId || r.cmmsBreakdownId).length,
      lostQuantity: round2(records.reduce((s, r) => s + (r.lostQuantity || 0), 0)),
      mttaMinutes: mttaValues.length ? round2(mttaValues.reduce((a, b) => a + b, 0) / mttaValues.length) : null,
      mttrMinutes: mttrValues.length ? round2(mttrValues.reduce((a, b) => a + b, 0) / mttrValues.length) : null,
      byType: group((r) => r.downtimeType, (r, k) => ({ type: k })),
      byMachine: group((r) => r.machineId || r.workCenterId || '', (r, k) => ({ machineId: k || null, machineName: r.machineName || r.workCenterName || 'غير محدد' })),
      byLine: group((r) => r.productionLineId || '', (r, k) => ({ lineId: k || null, lineName: r.productionLineName || 'غير محدد' })),
      byShift: group((r) => r.shiftName || 'غير محدد', (r, k) => ({ shift: k })),
    };
  }

  /** Per-shift / per-line / per-machine report. */
  public getDowntimeReport(filter?: DowntimeFilter): DowntimeReportRow[] {
    const actor = this.ctx.requireAny(['manufacturing.view', 'manufacturing.maintenance.view']);
    const { where, params } = this.filterParts(filter, actor);
    return this.ctx.db.query<any>(
      `SELECT COALESCE(d.shift_date, substr(COALESCE(d.started_at, d.created_at), 1, 10)) AS shiftDate,
              COALESCE(d.shift_name, '') AS shiftName,
              d.production_line_id AS productionLineId, COALESCE(l.name, '') AS productionLineName,
              d.machine_id AS machineId, COALESCE(m.name, '') AS machineName,
              d.work_center_id AS workCenterId, COALESCE(w.name, '') AS workCenterName,
              COUNT(*) AS events,
              COALESCE(SUM(d.minutes), 0) AS totalMinutes,
              COALESCE(SUM(CASE WHEN d.planned = 1 THEN d.minutes ELSE 0 END), 0) AS plannedMinutes,
              COALESCE(SUM(CASE WHEN d.planned = 0 THEN d.minutes ELSE 0 END), 0) AS unplannedMinutes,
              COALESCE(SUM(CASE WHEN d.status = 'PENDING_CLASSIFICATION' THEN 1 ELSE 0 END), 0) AS pendingClassification,
              COALESCE(SUM(d.lost_quantity), 0) AS lostQuantity
       FROM manufacturing_downtime d
       LEFT JOIN work_centers w ON w.id = d.work_center_id
       LEFT JOIN work_centers m ON m.id = d.machine_id
       LEFT JOIN production_lines l ON l.id = d.production_line_id
       WHERE ${where}
       GROUP BY shiftDate, shiftName, d.production_line_id, d.machine_id, d.work_center_id
       ORDER BY shiftDate DESC, productionLineName, machineName`,
      params
    ).map((r) => ({
      ...r, events: Number(r.events) || 0, totalMinutes: round2(Number(r.totalMinutes) || 0),
      plannedMinutes: round2(Number(r.plannedMinutes) || 0), unplannedMinutes: round2(Number(r.unplannedMinutes) || 0),
      pendingClassification: Number(r.pendingClassification) || 0, lostQuantity: round2(Number(r.lostQuantity) || 0),
    }));
  }

  public getScheduleImpact(downtimeId: string): DowntimeScheduleImpact | null {
    const actor = this.ctx.requireAny(['manufacturing.view', 'manufacturing.maintenance.view']);
    const row = this.scopedDowntime(downtimeId, actor);
    if (!row.production_order_id) return null;
    const order = this.ctx.db.query<{ id: string; orderNumber: string; dueDate: string | null }>(
      `SELECT id, order_number AS orderNumber, due_date AS dueDate FROM production_orders WHERE id = ?`,
      [row.production_order_id])[0];
    if (!order) return null;
    const remaining = Number(this.ctx.db.query<any>(
      `SELECT COALESCE(SUM(CASE WHEN status IN ('PENDING','IN_PROGRESS')
                               THEN MAX(planned_minutes - actual_minutes, 0) ELSE 0 END), 0) AS minutes
       FROM production_order_operations WHERE order_id = ?`, [order.id])[0]?.minutes) || 0;
    const downtimeMinutes = Number(row.minutes) || 0;
    const daysNeeded = Math.ceil((remaining + downtimeMinutes) / DAILY_CAPACITY_MINUTES);
    const projected = new Date(Date.now() + daysNeeded * 86400000).toISOString().slice(0, 10);
    const delayDays = order.dueDate ? Math.max(0, Math.ceil((Date.parse(projected) - Date.parse(order.dueDate)) / 86400000)) : 0;
    return {
      downtimeId, productionOrderId: order.id, orderNumber: order.orderNumber, dueDate: order.dueDate,
      downtimeMinutes: round2(downtimeMinutes), remainingPlannedMinutes: round2(remaining),
      projectedFinishDate: projected, delayDays, atRisk: delayDays > 0,
    };
  }

  // ── Automatic detection ─────────────────────────────────────────────────

  public getAutoSettings(): DowntimeAutoSettings {
    this.ctx.requireAny(['manufacturing.view', 'manufacturing.maintenance.view']);
    const rows = this.ctx.db.query<{ key: string; value: string }>(
      `SELECT key, value FROM manufacturing_oee_settings WHERE key IN (?, ?, ?)`,
      [AUTO_SETTING_KEYS.enabled, AUTO_SETTING_KEYS.threshold, AUTO_SETTING_KEYS.lookback]);
    const map = new Map(rows.map((r) => [r.key, r.value]));
    return {
      enabled: map.get(AUTO_SETTING_KEYS.enabled) !== '0',
      thresholdMinutes: Math.max(1, Number(map.get(AUTO_SETTING_KEYS.threshold)) || 15),
      lookbackHours: Math.max(1, Number(map.get(AUTO_SETTING_KEYS.lookback)) || 24),
    };
  }

  public saveAutoSettings(input: Partial<DowntimeAutoSettings>): DowntimeAutoSettings {
    this.ctx.guardWrites();
    this.ctx.requireAny(['manufacturing.manage', 'manufacturing.maintenance.manage']);
    const current = this.getAutoSettings();
    const next: DowntimeAutoSettings = {
      enabled: input.enabled ?? current.enabled,
      thresholdMinutes: Math.max(1, Number(input.thresholdMinutes ?? current.thresholdMinutes) || 15),
      lookbackHours: Math.max(1, Number(input.lookbackHours ?? current.lookbackHours) || 24),
    };
    this.ctx.db.executeTransaction(() => {
      for (const [key, value] of [
        [AUTO_SETTING_KEYS.enabled, next.enabled ? '1' : '0'],
        [AUTO_SETTING_KEYS.threshold, String(next.thresholdMinutes)],
        [AUTO_SETTING_KEYS.lookback, String(next.lookbackHours)],
      ]) {
        this.ctx.db.run(
          `INSERT INTO manufacturing_oee_settings (key, value) VALUES (?, ?)
           ON CONFLICT(key) DO UPDATE SET value = excluded.value`, [key, value]);
      }
    });
    this.ctx.audit('حفظ إعدادات الكشف التلقائي للتوقفات', 'downtime_auto', next);
    return next;
  }

  /**
   * Detect a stop when a machine has not sent a running signal for the
   * configured threshold. Events are created as PENDING_CLASSIFICATION so an
   * operator must classify the reason before they enter the final report.
   * Re-running extends the same open automatic event instead of duplicating it.
   */
  public async detectAutomaticDowntime(options: { workCenterId?: string } = {}): Promise<DowntimeRecord[]> {
    this.ctx.guardWrites();
    this.ctx.requireAny(['manufacturing.manage', 'manufacturing.maintenance.manage']);
    const settings = this.getAutoSettings();
    if (!settings.enabled) throw new Error('الكشف التلقائي للتوقفات غير مفعّل في الإعدادات.');
    const centers = options.workCenterId
      ? this.ctx.db.query<{ id: string }>(`SELECT id FROM work_centers WHERE id = ?`, [options.workCenterId])
      : this.ctx.db.query<{ id: string }>(`SELECT id FROM work_centers WHERE is_active = 1`);
    if (options.workCenterId && centers.length === 0) throw new Error('مركز العمل غير موجود.');
    const nowMs = Date.now();
    const now = new Date(nowMs).toISOString();
    const created: DowntimeRecord[] = [];
    for (const wc of centers) {
      const live = this.ctx.db.query<{ status: string | null; lastSeenAt: string | null; lastEventAt: string | null; currentOrderId: string | null }>(
        `SELECT status, last_seen_at AS lastSeenAt, last_event_at AS lastEventAt, current_order_id AS currentOrderId
         FROM machine_live_states WHERE work_center_id = ?`, [wc.id])[0];
      const lastTelemetry = this.ctx.db.query<{ at: string | null }>(
        `SELECT MAX(COALESCE(occurred_at, received_at)) AS at FROM machine_telemetry_events WHERE work_center_id = ?`, [wc.id])[0]?.at ?? null;
      const signals = [live?.lastSeenAt, live?.lastEventAt, lastTelemetry].filter(Boolean) as string[];
      if (signals.length === 0) continue;
      const lastSignalMs = Math.max(...signals.map((s) => Date.parse(s)).filter(Number.isFinite));
      if (!Number.isFinite(lastSignalMs)) continue;
      if (live?.status === 'RUNNING') continue;
      const idleMinutes = (nowMs - lastSignalMs) / 60000;
      if (idleMinutes < settings.thresholdMinutes) continue;
      const existing = this.ctx.db.query<{ id: string }>(
        `SELECT id FROM manufacturing_downtime
         WHERE work_center_id = ? AND source IN ('AUTO','TELEMETRY')
           AND status IN ('OPEN','PENDING_CLASSIFICATION')
         ORDER BY created_at DESC LIMIT 1`, [wc.id])[0];
      if (existing) {
        this.ctx.db.run(
          `UPDATE manufacturing_downtime
           SET ended_at = ?, minutes = ?, detected_at = COALESCE(detected_at, started_at),
               status = 'PENDING_CLASSIFICATION', classification_requested_at = COALESCE(classification_requested_at, ?)
           WHERE id = ?`,
          [now, round2(idleMinutes), now, existing.id]
        );
        created.push(this.getDowntimeRecord(existing.id));
      } else {
        const planned = live?.status === 'MAINTENANCE';
        created.push(await this.recordDowntime({
          workCenterId: wc.id, machineId: wc.id, productionOrderId: live?.currentOrderId || undefined,
          minutes: idleMinutes, reason: 'توقف تلقائي: لا توجد إشارة تشغيل من الماكينة',
          downtimeType: planned ? 'PLANNED_MAINTENANCE' : 'OTHER', startedAt: new Date(lastSignalMs).toISOString(),
          endedAt: now, detectedAt: new Date(lastSignalMs).toISOString(),
          planned, plannedSource: planned ? 'SCHEDULE' : 'NONE', source: 'AUTO', status: 'PENDING_CLASSIFICATION',
          notes: `كشف تلقائي بعد ${settings.thresholdMinutes} دقيقة بلا إشارة تشغيل.`,
        }));
      }
    }
    return created;
  }
}
