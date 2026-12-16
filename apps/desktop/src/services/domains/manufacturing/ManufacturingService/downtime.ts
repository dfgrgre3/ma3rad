import { v4 as uuidv4 } from 'uuid';
import type { ManufacturingContext } from './context';
import {
  DOWNTIME_TYPES, SIX_BIG_LOSSES,
  type CreateDowntimeDTO, type DowntimeRecord, type DowntimeReasonCode, type DowntimeType,
  type SaveDowntimeReasonCodeDTO, type SixBigLoss,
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

/**
 * Idempotent schema bootstrap for the OEE-depth tables (ideal cycle master,
 * OEE settings, hierarchical downtime reason codes). Created lazily so no
 * migration ordering is needed; failures are swallowed (read-only replicas).
 */
export function ensureOeeDepthSchema(db: Db): void {
  if (schemaReadyDbs.has(db as object)) return;
  try {
    db.run(`CREATE TABLE IF NOT EXISTS ideal_cycle_times (
      id TEXT PRIMARY KEY,
      product_id TEXT NOT NULL,
      work_center_id TEXT NOT NULL,
      ideal_cycle_minutes REAL NOT NULL CHECK(ideal_cycle_minutes > 0),
      updated_at TEXT,
      UNIQUE(product_id, work_center_id)
    )`);
    db.run(`CREATE TABLE IF NOT EXISTS manufacturing_oee_settings (
      key TEXT PRIMARY KEY,
      value TEXT
    )`);
    db.run(`CREATE TABLE IF NOT EXISTS downtime_reason_codes (
      id TEXT PRIMARY KEY,
      parent_id TEXT,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      loss_category TEXT,
      downtime_type TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT
    )`);
    const cols = db.query<{ name: string }>(`PRAGMA table_info(manufacturing_downtime)`);
    if (cols.length > 0 && !cols.some((c) => c.name === 'reason_code_id')) {
      db.run(`ALTER TABLE manufacturing_downtime ADD COLUMN reason_code_id TEXT`);
    }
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
  } catch {
    // Read-only or restricted database: features degrade to defaults.
  }
}

/**
 * Shop-floor downtime events (unplanned breakdowns, planned maintenance
 * windows, changeovers). They feed capacity load and OEE-style analytics.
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
      // Prevent cycles: walk up from the parent.
      let cursor: string | null = parent.parentId;
      for (let i = 0; cursor && i < 20; i++) {
        if (cursor === input.id) throw new Error('علاقة أب/ابن دائرية غير مسموحة.');
        cursor = this.ctx.db.query<{ p: string | null }>(`SELECT parent_id AS p FROM downtime_reason_codes WHERE id = ?`, [cursor])[0]?.p ?? null;
      }
    }
    const dup = this.ctx.db.query<{ id: string }>(`SELECT id FROM downtime_reason_codes WHERE code = ? AND id != ?`, [code, input.id || ''])[0];
    if (dup) throw new Error('رمز السبب مستخدم بالفعل.');
    const id = input.id || `drc_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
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

  public async recordDowntime(input: CreateDowntimeDTO): Promise<DowntimeRecord> {
    this.ctx.guardWrites();
    ensureOeeDepthSchema(this.ctx.db);
    const actor = this.ctx.requireAny(['manufacturing.manage', 'manufacturing.maintenance.manage']);
    const minutes = Number(input.minutes);
    if (!Number.isFinite(minutes) || minutes <= 0) {
      throw new Error('مدة التوقف يجب أن تكون رقماً أكبر من صفر.');
    }
    let downtimeType = input.downtimeType || 'OTHER';
    let reason = input.reason?.trim() || null;
    if (input.reasonCodeId) {
      const codeRow = this.ctx.db.query<{ id: string; name: string; downtimeType: DowntimeType | null }>(
        `SELECT id, name, downtime_type AS downtimeType FROM downtime_reason_codes WHERE id = ?`, [input.reasonCodeId])[0];
      if (!codeRow) throw new Error('سبب التوقف المختار غير موجود.');
      if (!input.downtimeType && codeRow.downtimeType) downtimeType = codeRow.downtimeType;
      if (!reason) reason = codeRow.name;
    }
    if (!DOWNTIME_TYPES.includes(downtimeType)) {
      throw new Error('نوع التوقف غير صالح.');
    }
    if (input.cmmsBreakdownId) {
      const breakdown = this.ctx.db.query<{ id: string }>(
        `SELECT id FROM cmms_breakdowns WHERE id = ?`, [input.cmmsBreakdownId]
      )[0];
      if (!breakdown) throw new Error('بلاغ العطل في نظام الصيانة غير موجود.');
    }

    // Resolve branch scope from the linked entities, falling back to input/default.
    let branchId: string | null = input.branchId || null;
    if (input.workCenterId) {
      const wc = this.ctx.db.query<{ branchId: string | null }>(
        `SELECT branch_id AS branchId FROM work_centers WHERE id = ?`, [input.workCenterId]
      )[0];
      if (!wc) throw new Error('مركز العمل غير موجود.');
      branchId = branchId || wc.branchId;
    }
    if (input.operationId) {
      const op = this.ctx.db.query<{ branchId: string | null }>(
        `SELECT o.branch_id AS branchId FROM production_order_operations pop
         JOIN production_orders o ON o.id = pop.order_id WHERE pop.id = ?`,
        [input.operationId]
      )[0];
      if (!op) throw new Error('العملية غير موجودة.');
      branchId = branchId || op.branchId;
    }
    if (input.productionOrderId) {
      const order = this.ctx.db.query<{ branchId: string | null }>(
        `SELECT branch_id AS branchId FROM production_orders WHERE id = ?`, [input.productionOrderId]
      )[0];
      if (!order) throw new Error('أمر الإنتاج غير موجود.');
      branchId = branchId || order.branchId;
    }
    if (!branchId) branchId = this.ctx.branchAccess.getDefaultAccessibleBranchId(actor);
    this.ctx.branchAccess.requireBranchAccess(branchId, actor);

    // Site attribution: prefer the work center's site, then the order's, then
    // the branch's default site so the record lands under the right factory.
    let siteId = this.ctx.siteIdForWorkCenter(input.workCenterId);
    if (!siteId && input.productionOrderId) {
      const orderSite = this.ctx.db.query<{ siteId: string | null }>(
        `SELECT site_id AS siteId FROM production_orders WHERE id = ?`, [input.productionOrderId]
      )[0];
      siteId = orderSite?.siteId ?? null;
    }
    siteId = siteId || this.ctx.siteIdForBranch(branchId);

    const id = `dt_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    const now = new Date().toISOString();
    await this.ctx.db.executeDurableTransaction(async (db) => {
      db.run(
        `INSERT INTO manufacturing_downtime
          (id, work_center_id, operation_id, production_order_id, minutes, reason,
           downtime_type, cmms_breakdown_id, started_at, ended_at, branch_id, site_id, created_by, created_at, reason_code_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id, input.workCenterId || null, input.operationId || null, input.productionOrderId || null,
          minutes, reason,
          downtimeType, input.cmmsBreakdownId || null,
          input.startedAt || null, input.endedAt || null,
          branchId, siteId, actor.id, now, input.reasonCodeId || null,
        ]
      );
      this.ctx.audit('تسجيل توقف إنتاج', id, {
        workCenterId: input.workCenterId || null,
        minutes,
        reason: input.reason || null,
      });
    });
    return this.getDowntimeRecord(id);
  }

  public getDowntimeRecords(filter?: {
    workCenterId?: string;
    productionOrderId?: string;
    siteId?: string;
    from?: string;
    to?: string;
  }): DowntimeRecord[] {
    const actor = this.ctx.requireAny(['manufacturing.view', 'manufacturing.maintenance.view']);
    const scope = this.ctx.branchAccess.sqlScope('d.branch_id', undefined, actor);
    const conditions = [scope.clause];
    const params: Array<string | number> = [...scope.params];
    if (filter?.workCenterId) { conditions.push('d.work_center_id = ?'); params.push(filter.workCenterId); }
    if (filter?.productionOrderId) { conditions.push('d.production_order_id = ?'); params.push(filter.productionOrderId); }
    if (filter?.from) { conditions.push('d.created_at >= ?'); params.push(`${filter.from}T00:00:00`); }
    if (filter?.to) { conditions.push('d.created_at <= ?'); params.push(`${filter.to}T23:59:59`); }
    const site = this.ctx.siteScope(filter?.siteId, 'd');
    if (site) { conditions.push(site.clause); params.push(...site.params); }
    return this.ctx.db.query<DowntimeRecord>(
      `SELECT d.*, w.name AS work_center_name, po.order_number AS order_number
       FROM manufacturing_downtime d
       LEFT JOIN work_centers w ON w.id = d.work_center_id
       LEFT JOIN production_orders po ON po.id = d.production_order_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY d.created_at DESC`,
      params
    );
  }

  private getDowntimeRecord(id: string): DowntimeRecord {
    return this.ctx.db.query<DowntimeRecord>(
      `SELECT d.*, w.name AS work_center_name, po.order_number AS order_number
       FROM manufacturing_downtime d
       LEFT JOIN work_centers w ON w.id = d.work_center_id
       LEFT JOIN production_orders po ON po.id = d.production_order_id
       WHERE d.id = ?`,
      [id]
    )[0];
  }
}
