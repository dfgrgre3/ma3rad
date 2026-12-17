import { v4 as uuidv4 } from 'uuid';
import { AuthService } from '../../auth/AuthService';
import type { ManufacturingContext } from './context';

/** حالة العينة الأولى. */
export type FaiStatus = 'PENDING' | 'PASSED' | 'FAILED' | 'CONDITIONAL' | 'CANCELLED';

/** نتيجة قياس خاصية واحدة. */
export type FaiMeasurementResult = 'PENDING' | 'PASS' | 'FAIL';

/** قياس خاصية واحدة ضمن العينة. */
export interface FaiMeasurement {
  id: string;
  inspectionId: string;
  characteristic: string;
  specification: string | null;
  nominal: number | null;
  tolerancePlus: number | null;
  toleranceMinus: number | null;
  measured: number | null;
  result: FaiMeasurementResult;
  note: string | null;
  createdAt?: string;
}

/** ملخص العينة الأولى (بدون صفوف القياس). */
export interface FaiSummary {
  id: string;
  inspectionNumber: string;
  status: FaiStatus;
  productionOrderId: string;
  operationId: string | null;
  productId: string;
  sampleSize: number;
  inspectedBy: string | null;
  inspectedAt: string | null;
  decisionNote: string | null;
  requestNote: string | null;
  siteId: string | null;
  branchId: string;
  companyId: string | null;
  version: number;
  createdAt: string | null;
  updatedAt: string | null;
  /** اسم/رقم أمر الإنتاج للعرض. */
  orderNumber?: string | null;
  /** اسم المنتج للعرض. */
  productName?: string | null;
  /** اسم الفاحص للعرض. */
  inspectedByName?: string | null;
  measurementCount?: number;
  failedCount?: number;
}

/** العينة الأولى مع قياساتها. */
export interface Fai extends FaiSummary {
  measurements: FaiMeasurement[];
}

/** مدخلات قياس خاصية عند الإنشاء أو التسجيل. */
export interface FaiMeasurementInput {
  characteristic: string;
  specification?: string;
  nominal?: number;
  tolerancePlus?: number;
  toleranceMinus?: number;
  measured?: number;
  note?: string;
}

export interface CreateFaiDTO {
  /** Stable key for a submit attempt: retries return the same FAI instead of duplicating it. */
  idempotencyKey?: string;
  productionOrderId: string;
  productId?: string;
  operationId?: string;
  sampleSize?: number;
  requestNote?: string;
  siteId?: string;
  measurements?: FaiMeasurementInput[];
}

type Db = ManufacturingContext['db'];

/** شرط القراءة الموحّد لهذه الوحدة. */
const READ_PERMISSIONS = ['manufacturing.view', 'manufacturing.quality.view'];
/** شرط الكتابة الموحّد لهذه الوحدة. */
const WRITE_PERMISSIONS = ['manufacturing.manage', 'manufacturing.quality.manage'];

const FAI_STATUSES: FaiStatus[] = ['PENDING', 'PASSED', 'FAILED', 'CONDITIONAL', 'CANCELLED'];
const DECISIONS: Array<'PASSED' | 'FAILED' | 'CONDITIONAL'> = ['PASSED', 'FAILED', 'CONDITIONAL'];

/**
 * العينة الأولى (First Article Inspection): إنشاء العينة من أمر إنتاج،
 * تسجيل خصائصها وقياساتها المحسوبة آلياً مقابل التفاوتات، ثم اعتمادها.
 */
export class FirstArticleModule {
  private readonly ctx: ManufacturingContext;
  constructor(ctx: ManufacturingContext) { this.ctx = ctx; }

  // ─── قراءة ────────────────────────────────────────────────────────────────

  public getFirstArticles(filter?: { status?: string; productionOrderId?: string; siteId?: string; limit?: number }): FaiSummary[] {
    this.ctx.requireAny(READ_PERMISSIONS);
    const where: string[] = [];
    const params: any[] = [];
    if (filter?.status) {
      if (!FAI_STATUSES.includes(filter.status as FaiStatus)) throw new Error('حالة العينة غير صالحة.');
      where.push('f.status = ?');
      params.push(filter.status);
    }
    if (filter?.productionOrderId) {
      where.push('f.production_order_id = ?');
      params.push(filter.productionOrderId);
    }
    const site = this.ctx.siteFilter(filter?.siteId, 'f', true);
    if (site.clause) {
      where.push(site.clause.replace(/^\s*AND\s*/i, ''));
      params.push(...site.params);
    }
    const limitRaw = Number(filter?.limit ?? 200);
    const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(Math.floor(limitRaw), 500) : 200;
    const sql = `${FAI_SELECT}
      ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
      ORDER BY f.created_at DESC, f.inspection_number DESC
      LIMIT ?`;
    return this.ctx.db.query<any>(sql, [...params, limit]).map((row) => this.mapSummary(row));
  }

  public getFirstArticle(id: string): Fai | null {
    this.ctx.requireAny(READ_PERMISSIONS);
    if (!id) return null;
    const row = this.ctx.db.query<any>(`${FAI_SELECT} WHERE f.id = ?`, [id])[0];
    if (!row) return null;
    return { ...this.mapSummary(row), measurements: this.loadMeasurements(id) };
  }

  public getOrderFirstArticleStatus(productionOrderId: string): { required: boolean; status: FaiStatus | null; inspectionNumber: string | null } {
    this.ctx.requireAny(READ_PERMISSIONS);
    if (!productionOrderId) return { required: false, status: null, inspectionNumber: null };
    const row = this.ctx.db.query<{ status: FaiStatus | null; inspectionNumber: string | null }>(
      `SELECT status, inspection_number AS inspectionNumber
       FROM manufacturing_first_articles
       WHERE production_order_id = ?
       ORDER BY created_at DESC, inspection_number DESC
       LIMIT 1`,
      [productionOrderId]
    )[0];
    if (!row) return { required: false, status: null, inspectionNumber: null };
    return { required: true, status: row.status ?? null, inspectionNumber: row.inspectionNumber ?? null };
  }

  // ─── كتابة ────────────────────────────────────────────────────────────────

  public createFirstArticle(input: CreateFaiDTO): Fai {
    this.ctx.guardWrites();
    this.ctx.requireAny(WRITE_PERMISSIONS);
    const prior = this.ctx.idempotentPrior('FAI_CREATE', input.idempotencyKey);
    if (prior) return this.getFirstArticle(prior)!;
    const productionOrderId = input?.productionOrderId?.trim();
    if (!productionOrderId) throw new Error('أمر الإنتاج مطلوب.');
    const order = this.ctx.db.query<any>(`SELECT * FROM production_orders WHERE id = ?`, [productionOrderId])[0];
    if (!order) throw new Error('أمر الإنتاج غير موجود.');
    if (order.status === 'CANCELLED') throw new Error('لا يمكن إنشاء عينة أولى لأمر إنتاج ملغى.');

    const productId = (input.productId?.trim() || order.productId || '').trim();
    if (!productId) throw new Error('المنتج مطلوب لإنشاء العينة.');
    const product = this.ctx.db.query<{ id: string }>(`SELECT id FROM products WHERE id = ?`, [productId])[0];
    if (!product) throw new Error('المنتج المحدد غير موجود.');

    let operationId: string | null = null;
    if (input.operationId) {
      const op = this.ctx.db.query<{ id: string }>(
        `SELECT id FROM production_order_operations WHERE id = ? AND order_id = ?`,
        [input.operationId, productionOrderId]
      )[0];
      if (!op) throw new Error('العملية المحددة لا تتبع أمر الإنتاج.');
      operationId = op.id;
    }

    const sampleSize = this.normalizeSampleSize(input.sampleSize);
    const branchId: string = order.branchId;
    if (!branchId) throw new Error('أمر الإنتاج غير مرتبط بفرع.');
    const siteId = input.siteId?.trim() || order.siteId || this.ctx.siteIdForBranch(branchId);
    const companyId = order.companyId ?? null;
    const requestNote = input.requestNote === undefined ? null : (input.requestNote?.trim() || null);

    const id = `fai_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    const inspectionNumber = this.nextInspectionNumber();
    const now = new Date().toISOString();

    this.ctx.db.executeTransaction((db) => {
      db.run(
        `INSERT INTO manufacturing_first_articles
          (id, inspection_number, status, production_order_id, operation_id, product_id, sample_size,
           inspected_by, inspected_at, decision_note, request_note, site_id, branch_id, company_id,
           version, created_at, updated_at)
         VALUES (?, ?, 'PENDING', ?, ?, ?, ?, NULL, NULL, NULL, ?, ?, ?, ?, 1, ?, ?)`,
        [id, inspectionNumber, productionOrderId, operationId, productId, sampleSize,
          requestNote, siteId, branchId, companyId, now, now]
      );
      this.insertMeasurements(db, id, input.measurements);
      this.ctx.rememberIdempotent('FAI_CREATE', input.idempotencyKey, id);
    });

    this.ctx.audit('إنشاء عينة أولى', id, { inspectionNumber, productionOrderId, productId, sampleSize });
    return this.getFirstArticle(id)!;
  }

  public recordFirstArticleMeasurements(
    id: string,
    measurements: Array<FaiMeasurementInput>
  ): Fai {
    this.ctx.guardWrites();
    this.ctx.requireAny(WRITE_PERMISSIONS);
    const article = this.requireArticle(id);
    if (article.status !== 'PENDING') {
      throw new Error('يمكن تسجيل القياسات فقط لعينة قيد الانتظار.');
    }
    if (!Array.isArray(measurements) || measurements.length === 0) {
      throw new Error('لا توجد قياسات لتسجيلها.');
    }
    const now = new Date().toISOString();
    this.ctx.db.executeTransaction((db) => {
      const inserted = this.insertMeasurements(db, id, measurements);
      if (inserted === 0) throw new Error('كل القياسات مسجلة بالفعل لهذه العينة.');
      db.run(
        `UPDATE manufacturing_first_articles
         SET updated_at = ?, version = version + 1
         WHERE id = ?`,
        [now, id]
      );
    });
    this.ctx.audit('تسجيل قياسات العينة الأولى', id, { count: measurements.length });
    return this.getFirstArticle(id)!;
  }

  public decideFirstArticle(
    id: string,
    input: { decision: 'PASSED' | 'FAILED' | 'CONDITIONAL'; note?: string }
  ): FaiSummary {
    this.ctx.guardWrites();
    this.ctx.requireAny(WRITE_PERMISSIONS);
    const article = this.requireArticle(id);
    if (article.status !== 'PENDING') {
      throw new Error('لا يمكن اتخاذ قرار لعينة تم اعتمادها أو إلغاؤها.');
    }
    const decision = input?.decision;
    if (!decision || !DECISIONS.includes(decision)) throw new Error('قرار العينة غير صالح.');
    if (decision === 'PASSED') {
      const failed = this.ctx.db.query<{ id: string }>(
        `SELECT id FROM manufacturing_first_article_measurements
         WHERE inspection_id = ? AND result = 'FAIL' LIMIT 1`,
        [id]
      )[0];
      if (failed) throw new Error('لا يمكن اعتماد عينة بها قياسات راسبة.');
    }
    const actor = AuthService.requireAuth();
    const note = input.note === undefined ? null : (input.note?.trim() || null);
    const now = new Date().toISOString();
    this.ctx.db.run(
      `UPDATE manufacturing_first_articles
       SET status = ?, decision_note = ?, inspected_by = ?, inspected_at = ?,
           updated_at = ?, version = version + 1
       WHERE id = ?`,
      [decision, note, actor.id, now, now, id]
    );
    this.ctx.audit('اعتماد العينة الأولى', id, { decision, note });
    return this.requireArticle(id);
  }

  public cancelFirstArticle(id: string, reason: string): FaiSummary {
    this.ctx.guardWrites();
    this.ctx.requireAny(WRITE_PERMISSIONS);
    const article = this.requireArticle(id);
    if (article.status === 'CANCELLED') throw new Error('العينة ملغاة بالفعل.');
    if (article.status !== 'PENDING') throw new Error('لا يمكن إلغاء عينة تم اعتمادها أو رفضها.');
    const note = reason?.trim();
    if (!note) throw new Error('سبب الإلغاء مطلوب.');
    const now = new Date().toISOString();
    this.ctx.db.run(
      `UPDATE manufacturing_first_articles
       SET status = 'CANCELLED', decision_note = ?, updated_at = ?, version = version + 1
       WHERE id = ?`,
      [note, now, id]
    );
    this.ctx.audit('إلغاء العينة الأولى', id, { reason: note });
    return this.requireArticle(id);
  }

  // ─── مساعدات داخلية ──────────────────────────────────────────────────────

  /** رقم فحص تسلسلي بالشكل FAI-YYYY-NNNN. */
  private nextInspectionNumber(): string {
    const prefix = `FAI-${new Date().getFullYear()}-`;
    let next = 1;
    try {
      const row = this.ctx.db.query<{ n: string | null }>(
        `SELECT MAX(inspection_number) AS n FROM manufacturing_first_articles WHERE inspection_number LIKE ?`,
        [`${prefix}%`]
      )[0];
      const parsed = row?.n ? Number(String(row.n).slice(prefix.length)) : NaN;
      if (Number.isFinite(parsed)) next = Math.floor(parsed) + 1;
    } catch {
      next = 1;
    }
    for (let i = 0; i < 200; i++) {
      const candidate = `${prefix}${String(next).padStart(4, '0')}`;
      const exists = this.ctx.db.query<{ id: string }>(
        `SELECT id FROM manufacturing_first_articles WHERE inspection_number = ?`,
        [candidate]
      )[0];
      if (!exists) return candidate;
      next += 1;
    }
    return `${prefix}${String(Date.now()).slice(-4)}`;
  }

  private normalizeSampleSize(value: number | undefined): number {
    const raw = Number(value ?? 1);
    if (!Number.isFinite(raw) || raw < 1) throw new Error('حجم العينة يجب أن يكون عدداً صحيحاً أكبر من صفر.');
    return Math.floor(raw);
  }

  /** يُحمّل العينة أو يرمي رسالة عربية واضحة. */
  private requireArticle(id: string): FaiSummary {
    const row = this.ctx.db.query<any>(`${FAI_SELECT} WHERE f.id = ?`, [id])[0];
    if (!row) throw new Error('العينة الأولى غير موجودة.');
    return this.mapSummary(row);
  }

  private mapSummary(row: any): FaiSummary {
    return {
      id: row.id,
      inspectionNumber: row.inspectionNumber,
      status: row.status,
      productionOrderId: row.productionOrderId,
      operationId: row.operationId ?? null,
      productId: row.productId,
      sampleSize: Number(row.sampleSize ?? 1),
      inspectedBy: row.inspectedBy ?? null,
      inspectedAt: row.inspectedAt ?? null,
      decisionNote: row.decisionNote ?? null,
      requestNote: row.requestNote ?? null,
      siteId: row.siteId ?? null,
      branchId: row.branchId,
      companyId: row.companyId ?? null,
      version: Number(row.version ?? 1),
      createdAt: row.createdAt ?? null,
      updatedAt: row.updatedAt ?? null,
      orderNumber: row.orderNumber ?? null,
      productName: row.productName ?? null,
      inspectedByName: row.inspectedByName ?? null,
      measurementCount: Number(row.measurementCount ?? 0),
      failedCount: Number(row.failedCount ?? 0),
    };
  }

  private loadMeasurements(inspectionId: string): FaiMeasurement[] {
    return this.ctx.db.query<any>(
      `SELECT id, inspection_id AS inspectionId, characteristic, specification,
              nominal, tolerance_plus AS tolerancePlus, tolerance_minus AS toleranceMinus,
              measured, result, note, created_at AS createdAt
       FROM manufacturing_first_article_measurements
       WHERE inspection_id = ?
       ORDER BY created_at, characteristic`,
      [inspectionId]
    ).map((row) => ({
      id: row.id,
      inspectionId: row.inspectionId,
      characteristic: row.characteristic,
      specification: row.specification ?? null,
      nominal: row.nominal === null || row.nominal === undefined ? null : Number(row.nominal),
      tolerancePlus: row.tolerancePlus === null || row.tolerancePlus === undefined ? null : Number(row.tolerancePlus),
      toleranceMinus: row.toleranceMinus === null || row.toleranceMinus === undefined ? null : Number(row.toleranceMinus),
      measured: row.measured === null || row.measured === undefined ? null : Number(row.measured),
      result: (row.result ?? 'PENDING') as FaiMeasurementResult,
      note: row.note ?? null,
      createdAt: row.createdAt ?? undefined,
    }));
  }

  /**
   * يُدرج صفوف القياس (مع تجاهل التكرار الحرفي لنفس characteristic+specification+measured)
   * ويُعيد عدد الصفوف المُدرجة فعلياً.
   */
  private insertMeasurements(
    db: Pick<Db, 'run' | 'query'>,
    inspectionId: string,
    measurements?: FaiMeasurementInput[]
  ): number {
    if (!Array.isArray(measurements) || measurements.length === 0) return 0;
    const existing = new Set(
      db.query<any>(
        `SELECT characteristic, specification, measured
         FROM manufacturing_first_article_measurements WHERE inspection_id = ?`,
        [inspectionId]
      ).map((row) => this.measurementKey(row.characteristic, row.specification, row.measured))
    );
    const now = new Date().toISOString();
    let inserted = 0;
    for (const measurement of measurements) {
      const characteristic = measurement?.characteristic?.trim();
      if (!characteristic) throw new Error('اسم الخاصية مطلوب في كل قياس.');
      const specification = measurement.specification === undefined ? null : (measurement.specification?.trim() || null);
      const nominal = this.optionalNumber(measurement.nominal, 'القيمة الاسمية');
      const tolerancePlus = this.optionalNumber(measurement.tolerancePlus, 'التفاوت الأعلى');
      const toleranceMinus = this.optionalNumber(measurement.toleranceMinus, 'التفاوت الأدنى');
      const measured = this.optionalNumber(measurement.measured, 'قيمة القياس');
      const key = this.measurementKey(characteristic, specification, measured);
      if (existing.has(key)) continue;
      existing.add(key);
      db.run(
        `INSERT INTO manufacturing_first_article_measurements
          (id, inspection_id, characteristic, specification, nominal, tolerance_plus, tolerance_minus,
           measured, result, note, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          `faim_${uuidv4().replace(/-/g, '').slice(0, 12)}`, inspectionId, characteristic, specification,
          nominal, tolerancePlus, toleranceMinus, measured,
          this.evaluateMeasurement(nominal, measured, tolerancePlus, toleranceMinus),
          measurement.note === undefined ? null : (measurement.note?.trim() || null),
          now,
        ]
      );
      inserted += 1;
    }
    return inserted;
  }

  private measurementKey(characteristic: unknown, specification: unknown, measured: unknown): string {
    return [
      String(characteristic ?? '').trim(),
      String(specification ?? '').trim(),
      measured === null || measured === undefined ? '' : String(Number(measured)),
    ].join('|');
  }

  /** نتيجة القياس: PASS داخل [nominal - minus, nominal + plus] وإلا FAIL، وبلا الاسمي ⇒ PENDING. */
  private evaluateMeasurement(
    nominal: number | null,
    measured: number | null,
    tolerancePlus: number | null,
    toleranceMinus: number | null
  ): FaiMeasurementResult {
    if (nominal === null || measured === null) return 'PENDING';
    const lower = nominal - (toleranceMinus ?? 0);
    const upper = nominal + (tolerancePlus ?? 0);
    return measured >= lower && measured <= upper ? 'PASS' : 'FAIL';
  }

  private optionalNumber(value: number | undefined, label: string): number | null {
    if (value === undefined || value === null) return null;
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) throw new Error(`${label} غير صالح.`);
    return parsed;
  }
}

/** استعلام العينة الموحّد مع أسماء العرض. */
const FAI_SELECT = `SELECT f.*,
    o.order_number AS orderNumber,
    p.name AS productName,
    u.full_name AS inspectedByName,
    (SELECT COUNT(*) FROM manufacturing_first_article_measurements m WHERE m.inspection_id = f.id) AS measurementCount,
    (SELECT COUNT(*) FROM manufacturing_first_article_measurements m WHERE m.inspection_id = f.id AND m.result = 'FAIL') AS failedCount
  FROM manufacturing_first_articles f
  LEFT JOIN production_orders o ON o.id = f.production_order_id
  LEFT JOIN products p ON p.id = f.product_id
  LEFT JOIN users u ON u.id = f.inspected_by`;
