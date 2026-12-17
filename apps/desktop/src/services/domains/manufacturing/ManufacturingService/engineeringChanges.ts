import { v4 as uuidv4 } from 'uuid';
import { ConcurrencyConflictError, parseEtag } from '../../../shared/optimisticLock';
import type { ManufacturingContext } from './context';

/** حالات ملف هندسة التغيير. */
export type EcnStatus = 'DRAFT' | 'SUBMITTED' | 'APPROVED' | 'REJECTED' | 'IMPLEMENTED' | 'CANCELLED';

/** أنواع بنود التغيير على مكوّنات قائمة المواد. */
export type EcnChangeType = 'ADD' | 'REMOVE' | 'REPLACE' | 'UPDATE';

export const ECN_STATUSES: EcnStatus[] = [
  'DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED', 'IMPLEMENTED', 'CANCELLED',
];

export const ECN_CHANGE_TYPES: EcnChangeType[] = ['ADD', 'REMOVE', 'REPLACE', 'UPDATE'];

export const ECN_STATUS_LABELS: Record<EcnStatus, string> = {
  DRAFT: 'مسودة',
  SUBMITTED: 'مُقدَّم للاعتماد',
  APPROVED: 'معتمد',
  REJECTED: 'مرفوض',
  IMPLEMENTED: 'منفَّذ',
  CANCELLED: 'ملغى',
};

const CHANGE_TYPE_LABELS: Record<EcnChangeType, string> = {
  ADD: 'إضافة',
  REMOVE: 'إزالة',
  REPLACE: 'استبدال',
  UPDATE: 'تحديث',
};

/**
 * الانتقالات المسموحة: لكل حالة هدف، الحالات التي يجوز الانتقال منها.
 * الحالتان النهائيتان (IMPLEMENTED / CANCELLED) بلا انتقالات صادرة.
 */
const ALLOWED_FROM: Record<EcnStatus, EcnStatus[]> = {
  DRAFT: [],
  SUBMITTED: ['DRAFT'],
  APPROVED: ['SUBMITTED'],
  REJECTED: ['SUBMITTED'],
  IMPLEMENTED: ['APPROVED'],
  CANCELLED: ['DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED'],
};

const READ_PERMS = ['manufacturing.view', 'manufacturing.bom.view', 'manufacturing.manage'];
const WRITE_PERMS = ['manufacturing.manage', 'manufacturing.bom.manage'];

/** صف موجز من ملف هندسة التغيير (قائمة/بطاقة). */
export interface EcnSummary {
  id: string;
  ecnNumber: string;
  title: string;
  reason: string;
  status: EcnStatus;
  productId: string | null;
  productName?: string | null;
  bomId: string | null;
  bomName?: string | null;
  routeId: string | null;
  routeName?: string | null;
  siteId: string | null;
  branchId: string;
  companyId: string | null;
  effectiveDate: string | null;
  requestedBy: string | null;
  requesterName?: string | null;
  approvedBy: string | null;
  approverName?: string | null;
  approvedAt: string | null;
  implementationNote: string | null;
  implementedAt: string | null;
  /** نسخة BOM الناتجة عن تنفيذ التغيير (إن وُجدت). */
  resultingBomId: string | null;
  /** نسخة مسار التصنيع الناتجة عن تنفيذ التغيير (إن وُجدت). */
  resultingRouteId: string | null;
  /** رقم الإصدار (ETag) للتحكم في التزامن. */
  version: number;
  createdAt: string;
  updatedAt: string;
}

/** بند تغيير واحد على مكوّن في قائمة المواد. */
export interface EcnLine {
  id: string;
  ecnId: string;
  changeType: EcnChangeType;
  bomItemId: string | null;
  componentProductId: string | null;
  componentName?: string | null;
  quantityBefore: number | null;
  quantityAfter: number | null;
  unitBefore: string | null;
  unitAfter: string | null;
  note: string | null;
  createdAt: string;
}

/** ملف هندسة تغيير كامل مع بنوده. */
export interface Ecn extends EcnSummary {
  lines: EcnLine[];
}

/** إدخال بند تغيير في DTO الإنشاء/التعديل. */
export interface EcnLineInput {
  changeType: EcnChangeType;
  bomItemId?: string | null;
  componentProductId?: string | null;
  quantityBefore?: number | null;
  quantityAfter?: number | null;
  unitBefore?: string | null;
  unitAfter?: string | null;
  note?: string | null;
}

export interface EcnImpactItem { id: string; name: string; meta?: string | null }
export interface EcnImpactPayload {
  product: { id: string; name: string } | null;
  affectedProducts: EcnImpactItem[];
  affectedBoms: EcnImpactItem[];
  affectedRoutes: EcnImpactItem[];
  affectedWorkInstructions: EcnImpactItem[];
  affectedQualitySpecs: EcnImpactItem[];
  affectedMachines: EcnImpactItem[];
  affectedMaterials: EcnImpactItem[];
  affectedSuppliers: EcnImpactItem[];
  openProductionOrders: EcnImpactItem[];
  inventory: { productStock: number; wipQty: number; wipValue: number };
  analysis: { costDelta: number; qualityRisk: number; timeRiskDays: number | null; affectedOrders: number };
}
export interface EcnImpact {
  id: string; ecnId: string; ecnVersion: number; computedAt: string;
  computedBy: string | null; impactHash: string | null; payload: EcnImpactPayload;
}
export interface EcnDepartmentApproval {
  id: string; ecnId: string;
  department: 'TECHNICAL' | 'PRODUCTION' | 'QUALITY' | 'PURCHASING';
  decision: 'APPROVED' | 'REJECTED'; note: string | null;
  signedBy: string | null; signedByName: string | null; signedAt: string;
}
/** Sections every stored impact snapshot must contain before an ECN may be approved. */
const ECN_IMPACT_SECTIONS = [
  'product', 'affectedProducts', 'affectedBoms', 'affectedRoutes', 'affectedWorkInstructions',
  'affectedQualitySpecs', 'affectedMachines', 'affectedMaterials', 'affectedSuppliers',
  'openProductionOrders', 'inventory', 'analysis',
] as const;

export interface CreateEcnDTO {
  /** Stable key for a submit attempt: retries return the same ECN instead of duplicating it. */
  idempotencyKey?: string;
  title: string;
  reason: string;
  productId?: string | null;
  bomId?: string | null;
  routeId?: string | null;
  siteId?: string | null;
  branchId?: string | null;
  /** التاريخ المخطط لتطبيق التغيير (YYYY-MM-DD). */
  effectiveDate?: string | null;
  lines?: EcnLineInput[];
}

export interface UpdateEcnDTO {
  title?: string;
  reason?: string;
  productId?: string | null;
  bomId?: string | null;
  routeId?: string | null;
  siteId?: string | null;
  effectiveDate?: string | null;
  /** ملاحظة التنفيذ (أو سبب الرفض/الإلغاء بعد انتقال الحالة). */
  implementationNote?: string | null;
  /** عند تمريره يستبدل بنود التغيير بالكامل. */
  lines?: EcnLineInput[];
}

/**
 * ملفات هندسة التغيير (ECN).
 *
 * الوحدة مستند اعتماد وتتبّع فقط: لا تعدّل أي BOM أو مسار تصنيع بنفسها.
 * التنفيذ (implement) يسجّل معرّفات النسخة الناتجة التي أنشأها المستخدم في
 * وحدة BOM/المسارات، فيبقى أثر كل تغيير موثّقاً ومربوطاً بالنسخة التي طبّقته.
 */
export class EngineeringChangesModule {
  private readonly ctx: ManufacturingContext;
  constructor(ctx: ManufacturingContext) { this.ctx = ctx; }

  // ── تحميل داخلي ───────────────────────────────────────────────────────────

  private loadSummary(id: string): EcnSummary | null {
    return this.ctx.db.query<EcnSummary>(
      `SELECT e.id, e.ecn_number AS ecnNumber, e.title, e.reason, e.status,
              e.product_id AS productId, p.name AS productName,
              e.bom_id AS bomId, b.name AS bomName,
              e.route_id AS routeId, r.name AS routeName,
              e.site_id AS siteId, e.branch_id AS branchId, e.company_id AS companyId,
              e.effective_date AS effectiveDate,
              e.requested_by AS requestedBy, ru.full_name AS requesterName,
              e.approved_by AS approvedBy, au.full_name AS approverName, e.approved_at AS approvedAt,
              e.implementation_note AS implementationNote, e.implemented_at AS implementedAt,
              e.resulting_bom_id AS resultingBomId, e.resulting_route_id AS resultingRouteId,
              e.version, e.created_at AS createdAt, e.updated_at AS updatedAt
       FROM manufacturing_engineering_changes e
       LEFT JOIN products p ON p.id = e.product_id
       LEFT JOIN bills_of_materials b ON b.id = e.bom_id
       LEFT JOIN manufacturing_routes r ON r.id = e.route_id
       LEFT JOIN users ru ON ru.id = e.requested_by
       LEFT JOIN users au ON au.id = e.approved_by
       WHERE e.id = ?`,
      [id]
    )[0] || null;
  }

  private loadLines(ecnId: string): EcnLine[] {
    return this.ctx.db.query<EcnLine>(
      `SELECT l.id, l.ecn_id AS ecnId, l.change_type AS changeType,
              l.bom_item_id AS bomItemId, l.component_product_id AS componentProductId,
              p.name AS componentName,
              l.quantity_before AS quantityBefore, l.quantity_after AS quantityAfter,
              l.unit_before AS unitBefore, l.unit_after AS unitAfter, l.note,
              l.created_at AS createdAt
       FROM manufacturing_ecn_lines l
       LEFT JOIN products p ON p.id = l.component_product_id
       WHERE l.ecn_id = ?
       ORDER BY l.created_at, l.id`,
      [ecnId]
    );
  }

  private loadEcn(id: string): Ecn | null {
    const row = this.loadSummary(id);
    if (!row) return null;
    return { ...row, lines: this.loadLines(id) };
  }

  private requireEcn(id: string): Ecn {
    const key = id?.trim();
    if (!key) throw new Error('معرّف ملف هندسة التغيير مطلوب.');
    const row = this.loadEcn(key);
    if (!row) throw new Error('ملف هندسة التغيير غير موجود.');
    return row;
  }

  // ── أدوات مساعدة ──────────────────────────────────────────────────────────

  /** رقم ملف تسلسلي آمن داخل المعاملة: ECN-YYYY-0001. */
  private nextEcnNumber(db: ManufacturingContext['db']): string {
    const year = new Date().getFullYear();
    for (let attempt = 0; attempt < 5; attempt++) {
      let raw = '';
      try {
        raw = db.nextNumber('ECN');
      } catch {
        raw = '';
      }
      const parts = raw.split('-');
      const seq = Number(parts[parts.length - 1]);
      if (!Number.isFinite(seq) || seq <= 0) break; // لا يوجد مولّد أرقام لهذا الرمز — ننتقل للاحتياطي.
      const candidate = `ECN-${year}-${String(seq).padStart(4, '0')}`;
      const taken = this.ctx.db.query<{ id: string }>(
        'SELECT id FROM manufacturing_engineering_changes WHERE ecn_number = ?', [candidate]
      )[0];
      if (!taken) return candidate;
    }
    // احتياطي: أول رقم غير مستخدم في السنة الحالية.
    const prefix = `ECN-${year}-`;
    const rows = this.ctx.db.query<{ ecnNumber: string }>(
      'SELECT ecn_number AS ecnNumber FROM manufacturing_engineering_changes WHERE ecn_number LIKE ?',
      [`${prefix}%`]
    );
    let max = 0;
    for (const row of rows) {
      const n = Number(String(row.ecnNumber).slice(prefix.length));
      if (Number.isFinite(n) && n > max) max = n;
    }
    return `${prefix}${String(max + 1).padStart(4, '0')}`;
  }

  /** التحكم في التزامن (BR-027) على عمود version. */
  private assertVersion(id: string, current: number, expected: number | string | null | undefined): void {
    if (expected === undefined || expected === null || expected === '') return;
    const wanted = parseEtag(expected);
    if (wanted === null) throw new Error('رقم إصدار السجل غير صالح.');
    const currentVersion = Number(current) || 1;
    if (currentVersion !== wanted) {
      throw new ConcurrencyConflictError('manufacturing_engineering_changes', id, wanted, currentVersion);
    }
  }

  private assertTransition(from: EcnStatus, to: EcnStatus): void {
    if (ALLOWED_FROM[to].includes(from)) return;
    if (from === to) {
      throw new Error(`ملف هندسة التغيير في حالة «${ECN_STATUS_LABELS[from]}» بالفعل.`);
    }
    throw new Error(
      `انتقال غير صحيح لملف هندسة التغيير: من «${ECN_STATUS_LABELS[from]}» إلى «${ECN_STATUS_LABELS[to]}».`
    );
  }

  private assertStatus(value: string, label = 'حالة ملف هندسة التغيير'): EcnStatus {
    const status = value?.trim() as EcnStatus;
    if (!ECN_STATUSES.includes(status)) {
      throw new Error(`${label} غير صالحة — القيم المسموحة: ${ECN_STATUSES.join(', ')}.`);
    }
    return status;
  }

  private validateDate(value: string | null | undefined, label: string): string | null {
    const date = value?.trim();
    if (!date) return null;
    if (!/^\d{4}-\d{2}-\d{2}/.test(date)) {
      throw new Error(`${label} غير صالح — استخدم صيغة YYYY-MM-DD.`);
    }
    return date;
  }

  private requireProduct(productId: string, label = 'الصنف'): void {
    const product = this.ctx.db.query<{ id: string }>('SELECT id FROM products WHERE id = ?', [productId])[0];
    if (!product) throw new Error(`${label} المحدد غير موجود.`);
  }

  private requireBom(bomId: string, label = 'قائمة المواد'): void {
    const bom = this.ctx.db.query<{ id: string }>('SELECT id FROM bills_of_materials WHERE id = ?', [bomId])[0];
    if (!bom) throw new Error(`${label} المحددة غير موجودة.`);
  }

  private requireRoute(routeId: string, label = 'مسار التصنيع'): void {
    const route = this.ctx.db.query<{ id: string }>('SELECT id FROM manufacturing_routes WHERE id = ?', [routeId])[0];
    if (!route) throw new Error(`${label} المحدد غير موجود.`);
  }

  /** تحقق من الصنف/القائمة/المسار عند تمريرها (كلها اختيارية في المستند). */
  private validateRefs(refs: { productId?: string | null; bomId?: string | null; routeId?: string | null }): void {
    if (refs.productId) this.requireProduct(refs.productId);
    if (refs.bomId) this.requireBom(refs.bomId);
    if (refs.routeId) this.requireRoute(refs.routeId);
  }

  private normalizeLines(lines: EcnLineInput[] | undefined): EcnLineInput[] {
    if (lines === undefined) return [];
    if (!Array.isArray(lines)) throw new Error('بنود التغيير غير صالحة.');
    return lines.map((line) => {
      const changeType = line?.changeType;
      if (!ECN_CHANGE_TYPES.includes(changeType)) {
        throw new Error(`نوع التغيير غير صالح — القيم المسموحة: ${ECN_CHANGE_TYPES.join(', ')}.`);
      }
      const label = `بند «${CHANGE_TYPE_LABELS[changeType]}»`;
      const bomItemId = line.bomItemId?.trim() || null;
      const componentProductId = line.componentProductId?.trim() || null;

      if (!bomItemId && !componentProductId) {
        throw new Error(`${label}: يجب تحديد المكوّن (معرّف بند قائمة المواد أو الصنف).`);
      }
      if (bomItemId) {
        const item = this.ctx.db.query<{ id: string }>('SELECT id FROM bom_items WHERE id = ?', [bomItemId])[0];
        if (!item) throw new Error(`${label}: بند قائمة المواد المحدد غير موجود.`);
      }
      if (componentProductId) this.requireProduct(componentProductId, `${label}: الصنف`);

      const before = line.quantityBefore === undefined || line.quantityBefore === null
        ? null : Number(line.quantityBefore);
      const after = line.quantityAfter === undefined || line.quantityAfter === null
        ? null : Number(line.quantityAfter);
      if (before !== null && (!Number.isFinite(before) || before < 0)) {
        throw new Error(`${label}: الكمية قبل التغيير يجب أن تكون رقماً غير سالب.`);
      }
      if (after !== null && (!Number.isFinite(after) || after < 0)) {
        throw new Error(`${label}: الكمية بعد التغيير يجب أن تكون رقماً غير سالب.`);
      }
      if (changeType === 'ADD' && (after === null || after <= 0)) {
        throw new Error(`${label}: الكمية بعد التغيير مطلوبة ويجب أن تكون أكبر من صفر.`);
      }
      if ((changeType === 'UPDATE' || changeType === 'REPLACE') && before === null && after === null) {
        throw new Error(`${label}: يجب تحديد الكمية قبل أو بعد التغيير.`);
      }
      if (changeType === 'REPLACE' && !componentProductId) {
        throw new Error(`${label}: يجب تحديد الصنف البديل.`);
      }

      return {
        changeType,
        bomItemId,
        componentProductId,
        quantityBefore: before,
        quantityAfter: after,
        unitBefore: line.unitBefore?.trim() || null,
        unitAfter: line.unitAfter?.trim() || null,
        note: line.note?.trim() || null,
      };
    });
  }

  private insertLines(
    db: ManufacturingContext['db'],
    ecnId: string,
    lines: EcnLineInput[],
    now: string
  ): void {
    for (const line of lines) {
      db.run(
        `INSERT INTO manufacturing_ecn_lines
           (id, ecn_id, change_type, bom_item_id, component_product_id,
            quantity_before, quantity_after, unit_before, unit_after, note, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          `ecnl_${uuidv4().replace(/-/g, '').slice(0, 12)}`, ecnId, line.changeType,
          line.bomItemId || null, line.componentProductId || null,
          line.quantityBefore ?? null, line.quantityAfter ?? null,
          line.unitBefore || null, line.unitAfter || null, line.note || null, now,
        ]
      );
    }
  }

  // ── قراءة ─────────────────────────────────────────────────────────────────

  public getEcns(filter?: {
    status?: string;
    productId?: string;
    siteId?: string;
    limit?: number;
  }): EcnSummary[] {
    const actor = this.ctx.requireAny(READ_PERMS);
    const scope = this.ctx.branchAccess.sqlScope('e.branch_id', undefined, actor);
    const conditions: string[] = [scope.clause];
    const params: Array<string | number> = [...scope.params];

    if (filter?.status) {
      conditions.push('e.status = ?');
      params.push(this.assertStatus(filter.status));
    }
    if (filter?.productId) { conditions.push('e.product_id = ?'); params.push(filter.productId); }
    const site = this.ctx.siteScope(filter?.siteId, 'e');
    if (site) { conditions.push(site.clause); params.push(...site.params); }

    const limit = Math.min(Math.max(Math.floor(Number(filter?.limit) || 200), 1), 1000);
    params.push(limit);

    return this.ctx.db.query<EcnSummary>(
      `SELECT e.id, e.ecn_number AS ecnNumber, e.title, e.reason, e.status,
              e.product_id AS productId, p.name AS productName,
              e.bom_id AS bomId, b.name AS bomName,
              e.route_id AS routeId, r.name AS routeName,
              e.site_id AS siteId, e.branch_id AS branchId, e.company_id AS companyId,
              e.effective_date AS effectiveDate,
              e.requested_by AS requestedBy, ru.full_name AS requesterName,
              e.approved_by AS approvedBy, au.full_name AS approverName, e.approved_at AS approvedAt,
              e.implementation_note AS implementationNote, e.implemented_at AS implementedAt,
              e.resulting_bom_id AS resultingBomId, e.resulting_route_id AS resultingRouteId,
              e.version, e.created_at AS createdAt, e.updated_at AS updatedAt
       FROM manufacturing_engineering_changes e
       LEFT JOIN products p ON p.id = e.product_id
       LEFT JOIN bills_of_materials b ON b.id = e.bom_id
       LEFT JOIN manufacturing_routes r ON r.id = e.route_id
       LEFT JOIN users ru ON ru.id = e.requested_by
       LEFT JOIN users au ON au.id = e.approved_by
       WHERE ${conditions.join(' AND ')}
       ORDER BY e.created_at DESC, e.ecn_number DESC
       LIMIT ?`,
      params
    );
  }

  public getEcn(id: string): Ecn | null {
    this.ctx.requireAny(READ_PERMS);
    const key = id?.trim();
    if (!key) return null;
    return this.loadEcn(key);
  }

  // ── كتابة ─────────────────────────────────────────────────────────────────

  public async createEcn(input: CreateEcnDTO): Promise<Ecn> {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(WRITE_PERMS);
    const prior = this.ctx.idempotentPrior('ECN_CREATE', input.idempotencyKey);
    if (prior) return this.requireEcn(prior);

    const title = input.title?.trim();
    if (!title) throw new Error('عنوان ملف هندسة التغيير مطلوب.');
    const reason = input.reason?.trim();
    if (!reason) throw new Error('سبب التغيير مطلوب.');

    const productId = input.productId?.trim() || null;
    const bomId = input.bomId?.trim() || null;
    const routeId = input.routeId?.trim() || null;
    this.validateRefs({ productId, bomId, routeId });

    const effectiveDate = this.validateDate(input.effectiveDate, 'تاريخ التطبيق المخطط');
    const lines = this.normalizeLines(input.lines);

    // نطاق الفرع: من المدخل، ثم من قائمة المواد، ثم الفرع الافتراضي للمستخدم.
    let branchId = input.branchId?.trim() || null;
    if (!branchId && bomId) {
      branchId = this.ctx.db.query<{ branchId: string | null }>(
        'SELECT branch_id AS branchId FROM bills_of_materials WHERE id = ?', [bomId]
      )[0]?.branchId ?? null;
    }
    if (!branchId) branchId = this.ctx.branchAccess.getDefaultAccessibleBranchId(actor);
    this.ctx.branchAccess.requireBranchAccess(branchId, actor);

    let siteId: string | null = input.siteId?.trim() || null;
    if (siteId) {
      const site = this.ctx.db.query<{ id: string }>('SELECT id FROM sites WHERE id = ?', [siteId])[0];
      if (!site) throw new Error('المصنع المحدد غير موجود.');
    }
    siteId = siteId || this.ctx.siteIdForBranch(branchId);

    const companyId = this.ctx.db.query<{ companyId: string | null }>(
      'SELECT company_id AS companyId FROM branches WHERE id = ?', [branchId]
    )[0]?.companyId ?? null;

    const id = `ecn_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    const now = new Date().toISOString();

    await this.ctx.db.executeDurableTransaction(async (db) => {
      const ecnNumber = this.nextEcnNumber(db);
      db.run(
        `INSERT INTO manufacturing_engineering_changes
           (id, ecn_number, title, reason, status, product_id, bom_id, route_id,
            site_id, branch_id, company_id, effective_date, requested_by,
            version, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'DRAFT', ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
        [
          id, ecnNumber, title, reason, productId, bomId, routeId,
          siteId, branchId, companyId, effectiveDate, actor.id, now, now,
        ]
      );
      this.insertLines(db, id, lines, now);
      this.ctx.rememberIdempotent('ECN_CREATE', input.idempotencyKey, id);
    });

    this.ctx.audit('إنشاء ملف هندسة تغيير', id, {
      title,
      productId,
      bomId,
      routeId,
      lines: lines.length,
    });
    return this.requireEcn(id);
  }

  public async updateEcn(id: string, input: UpdateEcnDTO, expectedVersion?: number): Promise<Ecn> {
    this.ctx.guardWrites();
    this.ctx.requireAny(WRITE_PERMS);
    const current = this.requireEcn(id);
    this.assertVersion(current.id, current.version, expectedVersion);
    if (current.status !== 'DRAFT') {
      throw new Error('لا يمكن تعديل ملف هندسة التغيير إلا وهو مسودة.');
    }

    const updates: string[] = [];
    const params: Array<string | number | null> = [];

    if (input.title !== undefined) {
      const title = input.title?.trim();
      if (!title) throw new Error('عنوان ملف هندسة التغيير مطلوب.');
      updates.push('title = ?'); params.push(title);
    }
    if (input.reason !== undefined) {
      const reason = input.reason?.trim();
      if (!reason) throw new Error('سبب التغيير مطلوب.');
      updates.push('reason = ?'); params.push(reason);
    }

    const nextProductId = input.productId === undefined ? current.productId : (input.productId?.trim() || null);
    const nextBomId = input.bomId === undefined ? current.bomId : (input.bomId?.trim() || null);
    const nextRouteId = input.routeId === undefined ? current.routeId : (input.routeId?.trim() || null);
    if (input.productId !== undefined || input.bomId !== undefined || input.routeId !== undefined) {
      this.validateRefs({ productId: nextProductId, bomId: nextBomId, routeId: nextRouteId });
      updates.push('product_id = ?'); params.push(nextProductId);
      updates.push('bom_id = ?'); params.push(nextBomId);
      updates.push('route_id = ?'); params.push(nextRouteId);
    }

    if (input.siteId !== undefined) {
      const siteId = input.siteId?.trim() || null;
      if (siteId) {
        const site = this.ctx.db.query<{ id: string }>('SELECT id FROM sites WHERE id = ?', [siteId])[0];
        if (!site) throw new Error('المصنع المحدد غير موجود.');
      }
      updates.push('site_id = ?'); params.push(siteId);
    }
    if (input.effectiveDate !== undefined) {
      updates.push('effective_date = ?');
      params.push(this.validateDate(input.effectiveDate, 'تاريخ التطبيق المخطط'));
    }
    if (input.implementationNote !== undefined) {
      updates.push('implementation_note = ?'); params.push(input.implementationNote?.trim() || null);
    }

    const lines = input.lines !== undefined ? this.normalizeLines(input.lines) : null;
    const now = new Date().toISOString();

    await this.ctx.db.executeDurableTransaction(async (db) => {
      updates.push('version = version + 1');
      updates.push('updated_at = ?');
      params.push(now);
      params.push(current.id);
      db.run(`UPDATE manufacturing_engineering_changes SET ${updates.join(', ')} WHERE id = ?`, params);
      if (lines) {
        db.run('DELETE FROM manufacturing_ecn_lines WHERE ecn_id = ?', [current.id]);
        this.insertLines(db, current.id, lines, now);
      }
    });

    this.ctx.audit('تعديل ملف هندسة تغيير', current.id, {
      fields: Object.keys(input),
      linesChanged: lines !== null,
    });
    return this.requireEcn(current.id);
  }

  /** تقديم الملف للاعتماد: DRAFT → SUBMITTED. */
  public submitEcn(id: string): EcnSummary {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(WRITE_PERMS);
    const current = this.requireEcn(id);
    this.assertTransition(current.status, 'SUBMITTED');
    this.ctx.branchAccess.requireBranchAuthorization(current.branchId, actor);
    if (current.lines.length === 0) {
      throw new Error('لا يمكن تقديم ملف هندسة تغيير بدون بنود — أضف بنداً واحداً على الأقل.');
    }

    const now = new Date().toISOString();
    this.ctx.db.run(
      `UPDATE manufacturing_engineering_changes
       SET status = 'SUBMITTED', version = version + 1, updated_at = ?
       WHERE id = ?`,
      [now, current.id]
    );
    // Snapshot the complete affected-items list at submission so the approver
    // always sees at least one full analysis (re-run after any later edit).
    if (!this.latestImpactRow(current.id)) {
      try { this.analyzeEcnImpact(current.id); } catch (e) { console.warn('[ECN] automatic impact analysis failed:', e); }
    }
    this.ctx.audit('تقديم ملف هندسة تغيير للاعتماد', current.id, { lines: current.lines.length });
    return this.requireEcn(current.id);
  }

  // ── Impact analysis, departmental approvals, controlled rollback ─────────

  private safeQ<T>(sql: string, params: any[] = []): T[] {
    try { return this.ctx.db.query<T>(sql, params); } catch (e) { console.warn('[ECN] impact query skipped:', e); return []; }
  }

  private latestImpactRow(ecnId: string): any | null {
    return this.safeQ<any>('SELECT * FROM manufacturing_ecn_impacts WHERE ecn_id = ? ORDER BY computed_at DESC, rowid DESC LIMIT 1', [ecnId])[0] ?? null;
  }

  /**
   * Computes and stores the complete affected-items snapshot of an ECN:
   * products, BOMs, routing, work instructions, quality specs, machines/tooling,
   * materials/suppliers, open production orders and inventory/WIP, plus a
   * cost/quality/time impact summary. Approval reads this snapshot.
   */
  public analyzeEcnImpact(id: string): EcnImpact {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(WRITE_PERMS);
    const ecn = this.requireEcn(id);
    this.ctx.branchAccess.requireBranchAuthorization(ecn.branchId, actor);
    const full = this.getEcn(id)!;
    const productId = ecn.productId;
    const bomId = ecn.bomId;

    const product = productId ? this.safeQ<{ id: string; name: string }>('SELECT id, name FROM products WHERE id = ?', [productId])[0] ?? null : null;
    const componentIds = new Set<string>();
    if (productId) componentIds.add(productId);
    for (const line of full.lines) if (line.componentProductId) componentIds.add(line.componentProductId);
    if (bomId) for (const item of this.safeQ<{ componentProductId: string }>('SELECT component_product_id AS componentProductId FROM bom_items WHERE bom_id = ?', [bomId])) {
      if (item.componentProductId) componentIds.add(item.componentProductId);
    }
    const productIds = [...componentIds];
    const inList = productIds.length ? productIds.map(() => '?').join(', ') : `''`;

    const affectedProducts = productIds.length
      ? this.safeQ<{ id: string; name: string }>(`SELECT DISTINCT id, name FROM products WHERE id IN (${inList}) ORDER BY name`, productIds)
        .map((p) => ({ id: p.id, name: p.name, meta: p.id === productId ? 'المنتج الأساسي' : 'مكوّن' }))
      : [];

    const affectedBoms = this.safeQ<{ id: string; name: string; status: string }>(
      `SELECT id, name, status FROM bills_of_materials WHERE ${productId ? 'product_id = ? OR ' : ''}id = ? ORDER BY created_at DESC`,
      productId ? [productId, bomId ?? ''] : [bomId ?? ''],
    ).map((row) => ({ id: row.id, name: row.name, meta: row.status }));

    const affectedRoutes = this.safeQ<{ id: string; name: string }>(
      `SELECT id, name FROM manufacturing_routes WHERE ${productId ? 'product_id = ? OR ' : ''}id = ?`,
      productId ? [productId, ecn.routeId ?? ''] : [ecn.routeId ?? ''],
    ).map((row) => ({ id: row.id, name: row.name, meta: null }));

    const affectedWorkInstructions = this.safeQ<{ id: string; title: string }>(
      `SELECT id, title FROM manufacturing_work_instructions
       WHERE ${productId ? 'product_id = ? OR ' : ''}bom_id IN (SELECT id FROM bills_of_materials WHERE ${productId ? 'product_id = ? OR ' : ''}id = ?)`,
      productId ? [productId, productId, bomId ?? ''] : [bomId ?? ''],
    ).map((row) => ({ id: row.id, name: row.title, meta: null }));

    const affectedQualitySpecs = this.safeQ<{ id: string; name: string | null; qcPoints: string | null }>(
      `SELECT id, operation_name AS name, qc_points AS qcPoints FROM bom_operations
       WHERE bom_id IN (SELECT id FROM bills_of_materials WHERE ${productId ? 'product_id = ? OR ' : ''}id = ?)
         AND qc_points IS NOT NULL AND TRIM(qc_points) <> ''`,
      productId ? [productId, bomId ?? ''] : [bomId ?? ''],
    ).map((row) => ({ id: row.id, name: row.name ?? row.qcPoints ?? row.id, meta: row.qcPoints }));

    const affectedMachines = this.safeQ<{ id: string; name: string; tools: string | null }>(
      `SELECT DISTINCT bo.machine_id AS id, COALESCE(a.name, bo.machine_id) AS name, bo.tools
       FROM bom_operations bo LEFT JOIN cmms_assets a ON a.id = bo.machine_id
       WHERE bo.bom_id IN (SELECT id FROM bills_of_materials WHERE ${productId ? 'product_id = ? OR ' : ''}id = ?)
         AND (bo.machine_id IS NOT NULL OR (bo.tools IS NOT NULL AND TRIM(bo.tools) <> ''))`,
      productId ? [productId, bomId ?? ''] : [bomId ?? ''],
    ).map((row) => ({ id: row.id ?? `tool:${row.tools}`, name: row.name ?? 'قالب/أداة', meta: row.tools }));

    const affectedMaterials = this.safeQ<{ id: string; name: string; quantity: number }>(
      `SELECT bi.component_product_id AS id, p.name, bi.quantity
       FROM bom_items bi JOIN products p ON p.id = bi.component_product_id
       WHERE ${bomId ? 'bi.bom_id = ?' : `bi.component_product_id IN (${inList})`}`,
      bomId ? [bomId] : productIds,
    ).map((row) => ({ id: row.id, name: row.name, meta: `كمية ${row.quantity}` }));

    const affectedSuppliers = productIds.length
      ? this.safeQ<{ id: string; name: string }>(
        `SELECT DISTINCT s.id, s.name FROM supplier_items si JOIN suppliers s ON s.id = si.supplier_id
         WHERE si.product_id IN (${inList}) ORDER BY s.name`, productIds,
      ).map((row) => ({ id: row.id, name: row.name, meta: null }))
      : [];

    const openProductionOrders = productId
      ? this.safeQ<{ id: string; orderNumber: string; status: string; quantity: number }>(
        `SELECT id, order_number AS orderNumber, status, quantity FROM production_orders
         WHERE product_id = ? AND status NOT IN ('COMPLETED', 'CANCELLED') ORDER BY created_at DESC LIMIT 200`, [productId],
      ).map((row) => ({ id: row.id, name: row.orderNumber, meta: `${row.status} · ${row.quantity}` }))
      : [];

    const productStock = productIds.length
      ? (() => {
        for (const [table, qtyColumn] of [['stock_balances', 'quantity'], ['warehouse_stock', 'quantity_m2']] as const) {
          const rows = this.safeQ<{ qty: number }>(`SELECT COALESCE(SUM(${qtyColumn}), 0) AS qty FROM ${table} WHERE product_id IN (${inList})`, productIds);
          if (rows.length) return Number(rows[0].qty) || 0;
        }
        return 0;
      })()
      : 0;
    const wip = productId
      ? this.safeQ<{ qty: number; value: number }>(
        `SELECT COALESCE(SUM(o.quantity), 0) AS qty,
                COALESCE((SELECT SUM(m.planned_qty * (pr.cost_price / 100.0)) FROM production_order_materials m
                          JOIN production_orders o2 ON o2.id = m.order_id JOIN products pr ON pr.id = m.product_id
                          WHERE o2.product_id = ? AND o2.status IN ('RELEASED', 'IN_PROGRESS')), 0) AS value
         FROM production_orders o WHERE o.product_id = ? AND o.status IN ('RELEASED', 'IN_PROGRESS')`,
        [productId, productId],
      )[0]
      : null;

    const unitCost = (componentId: string | null): number => componentId
      ? (Number(this.safeQ<{ cost: number }>('SELECT cost_price AS cost FROM products WHERE id = ?', [componentId])[0]?.cost) || 0) / 100
      : 0;
    const costDelta = Math.round(full.lines.reduce(
      (sum, line) => sum + ((Number(line.quantityAfter) || 0) - (Number(line.quantityBefore) || 0)) * unitCost(line.componentProductId), 0,
    ) * 100) / 100;
    const daysUntilEffective = ecn.effectiveDate
      ? Math.round((Date.parse(`${String(ecn.effectiveDate).slice(0, 10)}T00:00:00Z`) - Date.now()) / 86_400_000)
      : null;

    const payload: EcnImpactPayload = {
      product, affectedProducts, affectedBoms, affectedRoutes, affectedWorkInstructions,
      affectedQualitySpecs, affectedMachines, affectedMaterials, affectedSuppliers,
      openProductionOrders,
      inventory: { productStock, wipQty: Number(wip?.qty) || 0, wipValue: Math.round((Number(wip?.value) || 0) * 100) / 100 },
      analysis: { costDelta, qualityRisk: affectedQualitySpecs.length, timeRiskDays: daysUntilEffective, affectedOrders: openProductionOrders.length },
    };
    const payloadJson = JSON.stringify(payload);
    let hash = 0x811c9dc5;
    for (let i = 0; i < payloadJson.length; i += 1) { hash ^= payloadJson.charCodeAt(i); hash = Math.imul(hash, 0x01000193) >>> 0; }
    const impactHash = hash.toString(16);
    this.ctx.db.run(
      `INSERT INTO manufacturing_ecn_impacts (id, ecn_id, ecn_version, computed_at, computed_by, impact_hash, payload_json)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [`ecni_${uuidv4().replace(/-/g, '').slice(0, 12)}`, ecn.id, ecn.version, new Date().toISOString(), actor.id, impactHash, payloadJson],
    );
    this.ctx.audit('تحليل أثر تغيير هندسي', ecn.id, {
      impactHash, affectedProducts: affectedProducts.length, openOrders: openProductionOrders.length,
      suppliers: affectedSuppliers.length, costDelta,
    });
    return this.getEcnImpact(ecn.id)!;
  }

  public getEcnImpact(ecnId: string): EcnImpact | null {
    this.ctx.requireAny(READ_PERMS);
    const row = this.latestImpactRow(ecnId);
    if (!row) return null;
    return {
      id: row.id, ecnId: row.ecn_id, ecnVersion: Number(row.ecn_version) || 1,
      computedAt: row.computed_at, computedBy: row.computed_by ?? null, impactHash: row.impact_hash ?? null,
      payload: JSON.parse(row.payload_json) as EcnImpactPayload,
    };
  }

  public getEcnApprovals(ecnId: string): EcnDepartmentApproval[] {
    this.ctx.requireAny(READ_PERMS);
    return this.safeQ<any>(
      `SELECT a.id, a.ecn_id AS ecnId, a.department, a.decision, a.note, a.signed_by AS signedBy,
              u.full_name AS signedByName, a.signed_at AS signedAt
       FROM manufacturing_ecn_approvals a LEFT JOIN users u ON u.id = a.signed_by
       WHERE a.ecn_id = ? ORDER BY a.department`, [ecnId],
    );
  }

  public signEcnApproval(ecnId: string, input: { department: 'TECHNICAL' | 'PRODUCTION' | 'QUALITY' | 'PURCHASING'; decision: 'APPROVED' | 'REJECTED'; note?: string }): EcnDepartmentApproval[] {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(WRITE_PERMS);
    const ecn = this.requireEcn(ecnId);
    this.ctx.branchAccess.requireBranchAuthorization(ecn.branchId, actor);
    if (!['TECHNICAL', 'PRODUCTION', 'QUALITY', 'PURCHASING'].includes(input.department)) throw new Error('القسم غير صالح.');
    if (!['APPROVED', 'REJECTED'].includes(input.decision)) throw new Error('القرار غير صالح.');
    if (input.decision === 'REJECTED' && !input.note?.trim()) throw new Error('سبب الرفض من القسم مطلوب.');
    this.ctx.db.run(
      `INSERT INTO manufacturing_ecn_approvals (id, ecn_id, department, decision, note, signed_by, signed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(ecn_id, department) DO UPDATE SET
         decision = excluded.decision, note = excluded.note, signed_by = excluded.signed_by, signed_at = excluded.signed_at`,
      [`ecna_${uuidv4().replace(/-/g, '').slice(0, 12)}`, ecnId, input.department, input.decision, input.note?.trim() || null, actor.id, new Date().toISOString()],
    );
    this.ctx.audit('توقيع قسم على تغيير هندسي', ecnId, { department: input.department, decision: input.decision });
    return this.getEcnApprovals(ecnId);
  }

  /** العودة من IMPLEMENTED إلى APPROVED وفق ضوابط: مبرر + عدم استخدام النسخة الناتجة في أوامر جديدة. */
  public rollbackEcn(id: string, note: string): EcnSummary {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(WRITE_PERMS);
    const current = this.requireEcn(id);
    this.ctx.branchAccess.requireBranchAuthorization(current.branchId, actor);
    if (current.status !== 'IMPLEMENTED') throw new Error('لا يمكن التراجع إلا عن تغيير منفَّذ.');
    const reason = note?.trim();
    if (!reason) throw new Error('مبرر التراجع مطلوب.');
    if (current.resultingBomId) {
      const used = this.safeQ<{ n: number }>(
        `SELECT COUNT(*) AS n FROM production_orders WHERE bom_id = ? AND created_at > ?`,
        [current.resultingBomId, current.implementedAt ?? ''],
      )[0];
      if (Number(used?.n) > 0) throw new Error('لا يمكن التراجع: أُنشئت أوامر إنتاج على النسخة الناتجة بعد التنفيذ — أغلقها أو حوّلها أولًا.');
    }
    const now = new Date().toISOString();
    this.ctx.db.run(
      `UPDATE manufacturing_engineering_changes
       SET status = 'APPROVED', rollback_at = ?, rollback_by = ?, rollback_note = ?, version = version + 1, updated_at = ?
       WHERE id = ?`,
      [now, actor.id, reason, now, current.id],
    );
    this.ctx.audit('تراجع عن تنفيذ تغيير هندسي', current.id, { note: reason });
    return this.requireEcn(current.id);
  }

  /**
   * اعتماد الملف: SUBMITTED → APPROVED.
   * فصل الواجبات: من قدّم الملف لا يجوز له اعتماده (يلزم مستخدم آخر).
   */
  public approveEcn(id: string): EcnSummary {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(WRITE_PERMS);
    const current = this.requireEcn(id);
    this.assertTransition(current.status, 'APPROVED');
    this.ctx.branchAccess.requireBranchAuthorization(current.branchId, actor);
    if (current.requestedBy && current.requestedBy === actor.id) {
      throw new Error('لا يجوز اعتماد ملف هندسة تغيير قدّمته بنفسك — يلزم اعتماده بواسطة مستخدم آخر.');
    }
    // Strong gate: approve only with a complete stored impact snapshot and no
    // departmental rejection (products, orders, inventory and suppliers listed).
    const impactRow = this.latestImpactRow(current.id);
    if (!impactRow) {
      throw new Error('لا يمكن اعتماد ECN قبل تحليل الأثر الكامل للعناصر المتأثرة (المنتجات، أوامر الإنتاج، المخزون، الموردون). افتح الملف ونفّذ «تحليل الأثر».');
    }
    let impactPayload: Record<string, unknown>;
    try { impactPayload = JSON.parse(impactRow.payload_json); } catch { throw new Error('تحليل الأثر المحفوظ تالف — أعد التحليل.'); }
    const missing = ECN_IMPACT_SECTIONS.filter((section) => !(section in impactPayload));
    if (missing.length) throw new Error(`تحليل الأثر غير مكتمل (${missing.join('، ')}) — أعد التحليل.`);
    const rejected = this.ctx.db.query<any>(
      `SELECT department, note FROM manufacturing_ecn_approvals WHERE ecn_id = ? AND decision = 'REJECTED'`, [current.id],
    );
    if (rejected.length) {
      throw new Error(`ملف هندسة التغيير مرفوض من قسم (${rejected.map((row) => row.department).join('، ')}) — عالج الاعتراضات قبل الاعتماد.`);
    }

    const now = new Date().toISOString();
    this.ctx.db.run(
      `UPDATE manufacturing_engineering_changes
       SET status = 'APPROVED', approved_by = ?, approved_at = ?, version = version + 1, updated_at = ?
       WHERE id = ?`,
      [actor.id, now, now, current.id]
    );
    this.ctx.audit('اعتماد ملف هندسة تغيير', current.id, { approvedBy: actor.id });
    return this.requireEcn(current.id);
  }

  /** رفض الملف: SUBMITTED → REJECTED (سبب الرفض إلزامي). */
  public rejectEcn(id: string, reason: string): EcnSummary {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(WRITE_PERMS);
    const current = this.requireEcn(id);
    this.assertTransition(current.status, 'REJECTED');
    this.ctx.branchAccess.requireBranchAuthorization(current.branchId, actor);
    const rejectionReason = reason?.trim();
    if (!rejectionReason) throw new Error('سبب الرفض مطلوب.');

    const now = new Date().toISOString();
    this.ctx.db.run(
      `UPDATE manufacturing_engineering_changes
       SET status = 'REJECTED', approved_by = ?, approved_at = ?, implementation_note = ?,
           version = version + 1, updated_at = ?
       WHERE id = ?`,
      [actor.id, now, `سبب الرفض: ${rejectionReason}`, now, current.id]
    );
    this.ctx.audit('رفض ملف هندسة تغيير', current.id, { reason: rejectionReason });
    return this.requireEcn(current.id);
  }

  /**
   * تنفيذ التغيير المعتمد: APPROVED → IMPLEMENTED.
   * يسجّل معرّفات نسخة BOM/المسار الناتجة ويتحقق من وجودها إن مُرّرت؛
   * ولا ينشئ نسخة بنفسه — الإنشاء يبقى في وحدتي BOM/المسارات.
   */
  public implementEcn(
    id: string,
    input: { resultingBomId?: string; resultingRouteId?: string; note?: string }
  ): EcnSummary {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(WRITE_PERMS);
    const current = this.requireEcn(id);
    this.assertTransition(current.status, 'IMPLEMENTED');
    this.ctx.branchAccess.requireBranchAuthorization(current.branchId, actor);

    const resultingBomId = input?.resultingBomId?.trim() || null;
    const resultingRouteId = input?.resultingRouteId?.trim() || null;
    if (resultingBomId) this.requireBom(resultingBomId, 'نسخة قائمة المواد الناتجة');
    if (resultingRouteId) this.requireRoute(resultingRouteId, 'نسخة مسار التصنيع الناتجة');
    if (!resultingBomId && !resultingRouteId && !current.bomId && !current.routeId) {
      throw new Error('لا يمكن تنفيذ التغيير: حدّد النسخة الناتجة من قائمة المواد أو مسار التصنيع.');
    }

    const note = input?.note?.trim() || current.implementationNote || null;
    const now = new Date().toISOString();
    this.ctx.db.run(
      `UPDATE manufacturing_engineering_changes
       SET status = 'IMPLEMENTED', implemented_at = ?, implementation_note = ?,
           resulting_bom_id = ?, resulting_route_id = ?, version = version + 1, updated_at = ?
       WHERE id = ?`,
      [now, note, resultingBomId, resultingRouteId, now, current.id]
    );
    this.ctx.audit('تنفيذ ملف هندسة تغيير', current.id, { resultingBomId, resultingRouteId, note });
    return this.requireEcn(current.id);
  }

  /** إلغاء الملف في أي حالة عدا «منفَّذ». */
  public cancelEcn(id: string, reason?: string): EcnSummary {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(WRITE_PERMS);
    const current = this.requireEcn(id);
    if (current.status === 'IMPLEMENTED') {
      throw new Error('لا يمكن إلغاء ملف هندسة تغيير منفَّذ — التغيير مطبَّق بالفعل.');
    }
    if (current.status === 'CANCELLED') {
      throw new Error('ملف هندسة التغيير ملغى بالفعل.');
    }
    this.ctx.branchAccess.requireBranchAuthorization(current.branchId, actor);

    const cancelReason = reason?.trim() || null;
    const note = cancelReason
      ? `سبب الإلغاء: ${cancelReason}`
      : current.implementationNote;
    const now = new Date().toISOString();
    this.ctx.db.run(
      `UPDATE manufacturing_engineering_changes
       SET status = 'CANCELLED', implementation_note = ?, version = version + 1, updated_at = ?
       WHERE id = ?`,
      [note, now, current.id]
    );
    this.ctx.audit('إلغاء ملف هندسة تغيير', current.id, {
      fromStatus: current.status,
      reason: cancelReason,
    });
    return this.requireEcn(current.id);
  }
}
