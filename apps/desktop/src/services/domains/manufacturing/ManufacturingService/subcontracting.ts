import { v4 as uuidv4 } from 'uuid';
import { ConcurrencyConflictError, parseEtag } from '../../../shared/optimisticLock';
import { round2 } from '../../finance/financials';
import { MaterialIssueService } from '../../inventory/MaterialIssueService';
import { localDateString } from '../../../../utils/shared/date';
import type { ManufacturingContext } from './context';

/** حالات عقد التشغيل الخارجي. */
export type SubcontractStatus = 'DRAFT' | 'SENT' | 'PARTIAL' | 'RECEIVED' | 'CLOSED' | 'CANCELLED';

export const SUBCONTRACT_STATUSES: SubcontractStatus[] = [
  'DRAFT', 'SENT', 'PARTIAL', 'RECEIVED', 'CLOSED', 'CANCELLED',
];

/** الانتقالات المسموحة: لكل حالة هدف، الحالات التي يجوز الانتقال منها. */
const ALLOWED_FROM: Record<SubcontractStatus, SubcontractStatus[]> = {
  DRAFT: [],
  SENT: ['DRAFT'],
  PARTIAL: ['SENT', 'PARTIAL'],
  RECEIVED: ['SENT', 'PARTIAL'],
  CLOSED: ['RECEIVED'],
  CANCELLED: ['DRAFT', 'SENT', 'PARTIAL', 'RECEIVED'],
};

const READ_PERMS = ['manufacturing.view', 'manufacturing.orders.view'];
const WRITE_PERMS = ['manufacturing.manage', 'manufacturing.orders.manage'];

/** صف موجز لعقد تشغيل خارجي (قائمة/بطاقة). */
export interface SubcontractSummary {
  id: string;
  contractNumber: string;
  productionOrderId: string | null;
  orderNumber?: string | null;
  operationId: string | null;
  productId: string;
  productName?: string | null;
  supplierId: string;
  supplierName?: string | null;
  siteId: string | null;
  branchId: string;
  companyId: string | null;
  quantitySent: number;
  quantityReceived: number;
  quantityRejected: number;
  unitCost: number;
  totalCost: number;
  status: SubcontractStatus;
  sentDate: string | null;
  expectedReturnDate: string | null;
  receivedDate: string | null;
  materialIssueId: string | null;
  /** رقم فاتورة صرف المواد المرتبطة بالعقد (إن وُجدت). */
  materialIssueNumber?: string | null;
  /** حالة فاتورة صرف المواد المرتبطة بالعقد (DRAFT/POSTED/...). */
  materialIssueStatus?: string | null;
  /** حالة اعتماد إذن الصرف (PENDING/APPROVED/REJECTED) — الترحيل يشترط APPROVED. */
  materialIssueApprovalStatus?: string | null;
  notes: string | null;
  createdBy: string | null;
  closedBy: string | null;
  closedAt: string | null;
  /** رقم الإصدار (ETag) للتحكم في التزامن. */
  version: number;
  createdAt: string;
  updatedAt: string;
}

/** مادة أُرسلت مع العقد إلى المورّد. */
export interface SubcontractMaterial {
  id: string;
  subcontractId: string;
  productId: string;
  productName?: string | null;
  quantitySent: number;
  quantityReturned: number;
  unit: string | null;
  note: string | null;
  createdAt: string;
}

/** عقد كامل مع مواده. */
export interface Subcontract extends SubcontractSummary {
  materials: SubcontractMaterial[];
}

export interface SubcontractMaterialInput {
  productId: string;
  quantitySent: number;
  quantityReturned?: number;
  unit?: string;
  note?: string;
}

export interface CreateSubcontractDTO {
  /** Stable key for a submit attempt: retries return the same contract instead of duplicating it. */
  idempotencyKey?: string;
  productId: string;
  supplierId: string;
  quantitySent: number;
  /** تكلفة الوحدة بالوحدات الصغرى (قروش). */
  unitCost: number;
  productionOrderId?: string;
  operationId?: string;
  branchId?: string;
  siteId?: string;
  expectedReturnDate?: string;
  notes?: string;
  materials?: SubcontractMaterialInput[];
}

export interface UpdateSubcontractDTO {
  /** رقم الإصدار عند فتح النموذج؛ عدم التطابق يرفض الحفظ. */
  expectedVersion?: number;
  productId?: string;
  supplierId?: string;
  quantitySent?: number;
  unitCost?: number;
  productionOrderId?: string | null;
  operationId?: string | null;
  expectedReturnDate?: string | null;
  notes?: string | null;
  /** عند تمريره يستبدل قائمة المواد المرسلة بالكامل. */
  materials?: SubcontractMaterialInput[];
}

export interface SubcontractStatusBucket {
  status: SubcontractStatus;
  contracts: number;
  quantitySent: number;
  quantityReceived: number;
  quantityRejected: number;
  totalCost: number;
}

export interface SubcontractSupplierStat {
  supplierId: string;
  supplierName: string;
  contracts: number;
  quantitySent: number;
  quantityRejected: number;
  /** قيمة الكميات المرفوضة بالوحدات الصغرى. */
  rejectedCost: number;
}

export interface SubcontractAnalytics {
  period: { from: string | null; to: string | null };
  totalContracts: number;
  totalQuantitySent: number;
  totalQuantityRejected: number;
  totalCost: number;
  statuses: SubcontractStatusBucket[];
  /** قيمة ما أُرسل ولم يُستلم بعد (SENT/PARTIAL) بالوحدات الصغرى. */
  pendingValue: number;
  pendingQuantity: number;
  /** متوسط مدة الإرجاع بالأيام (من الإرسال إلى الاستلام). */
  averageReturnDays: number | null;
  /** عدد العقود التي دخلت في حساب متوسط المدة. */
  returnSampleSize: number;
  suppliers: SubcontractSupplierStat[];
  /** المورّد الأقل مرتجعات مرفوضة. */
  bestSupplier: SubcontractSupplierStat | null;
  /** المورّد الأكثر مرتجعات مرفوضة. */
  worstSupplier: SubcontractSupplierStat | null;
}

/**
 * العمليات المسندة لمورّد (تشغيل خارجي).
 *
 * لا تُنشئ هذه الوحدة أي حركة مخزنية أو قيد محاسبي: صرف المواد وتكلفته
 * يُربطان لاحقاً عبر material_issue_id من وحدة المخازن/المشتريات.
 */
export class SubcontractingModule {
  private readonly ctx: ManufacturingContext;
  constructor(ctx: ManufacturingContext) { this.ctx = ctx; }

  // ── تحميل داخلي ───────────────────────────────────────────────────────────

  private loadSummary(id: string): SubcontractSummary | null {
    return this.ctx.db.query<SubcontractSummary>(
      `SELECT s.*, p.name AS productName, sup.name AS supplierName, po.order_number AS orderNumber,
              mi.issue_number AS materialIssueNumber, mi.status AS materialIssueStatus,
              mi.approval_status AS materialIssueApprovalStatus
       FROM manufacturing_subcontracts s
       LEFT JOIN products p ON p.id = s.product_id
       LEFT JOIN suppliers sup ON sup.id = s.supplier_id
       LEFT JOIN production_orders po ON po.id = s.production_order_id
       LEFT JOIN material_issues mi ON mi.id = s.material_issue_id
       WHERE s.id = ?`,
      [id]
    )[0] || null;
  }

  private loadMaterials(subcontractId: string): SubcontractMaterial[] {
    return this.ctx.db.query<SubcontractMaterial>(
      `SELECT m.*, p.name AS productName
       FROM manufacturing_subcontract_materials m
       LEFT JOIN products p ON p.id = m.product_id
       WHERE m.subcontract_id = ?
       ORDER BY m.created_at, m.id`,
      [subcontractId]
    );
  }

  private loadContract(id: string): Subcontract | null {
    const row = this.loadSummary(id);
    if (!row) return null;
    return { ...row, materials: this.loadMaterials(id) };
  }

  private requireContract(id: string): Subcontract {
    const row = this.loadContract(id);
    if (!row) throw new Error('عقد التشغيل الخارجي غير موجود.');
    return row;
  }

  // ── أدوات مساعدة ──────────────────────────────────────────────────────────

  /** رقم عقد تسلسلي آمن داخل المعاملة: SCO-YYYY-0001. */
  private nextContractNumber(db: ManufacturingContext['db']): string {
    const year = new Date().getFullYear();
    for (let attempt = 0; attempt < 5; attempt++) {
      const raw = db.nextNumber('SCO');
      // قد يُدخل الجهاز رمزاً في المنتصف (SCO-D2-2026-000001) — نأخذ آخر مقطع.
      const parts = raw.split('-');
      const seq = Number(parts[parts.length - 1]);
      if (!Number.isFinite(seq) || seq <= 0) throw new Error('تعذر توليد رقم عقد تشغيل خارجي.');
      const candidate = `SCO-${year}-${String(seq).padStart(4, '0')}`;
      const taken = this.ctx.db.query<{ id: string }>(
        'SELECT id FROM manufacturing_subcontracts WHERE contract_number = ?', [candidate]
      )[0];
      if (!taken) return candidate;
    }
    throw new Error('تعذر توليد رقم عقد فريد للتشغيل الخارجي، حاول مرة أخرى.');
  }

  /** التحكم في التزامن (BR-027) على عمود version. */
  private assertVersion(id: string, current: number, expected: number | string | null | undefined): void {
    if (expected === undefined || expected === null || expected === '') return;
    const wanted = parseEtag(expected);
    if (wanted === null) throw new Error('رقم إصدار السجل غير صالح.');
    const currentVersion = Number(current) || 1;
    if (currentVersion !== wanted) {
      throw new ConcurrencyConflictError('manufacturing_subcontracts', id, wanted, currentVersion);
    }
  }

  private assertTransition(from: SubcontractStatus, to: SubcontractStatus): void {
    if (from === to && to === 'PARTIAL') return;
    if (ALLOWED_FROM[to].includes(from)) return;
    const labels: Record<SubcontractStatus, string> = {
      DRAFT: 'مسودة', SENT: 'مُرسل', PARTIAL: 'استلام جزئي',
      RECEIVED: 'مستلم', CLOSED: 'مغلق', CANCELLED: 'ملغى',
    };
    throw new Error(`انتقال غير صحيح لعقد التشغيل الخارجي: من «${labels[from]}» إلى «${labels[to]}».`);
  }

  private requireProduct(productId: string): void {
    if (!productId) throw new Error('يجب اختيار المنتج المُصنّع خارجياً.');
    const product = this.ctx.db.query<{ id: string }>('SELECT id FROM products WHERE id = ?', [productId])[0];
    if (!product) throw new Error('المنتج المحدد غير موجود.');
  }

  private requireSupplier(supplierId: string): void {
    if (!supplierId) throw new Error('يجب اختيار المورّد.');
    const supplier = this.ctx.db.query<{ id: string }>('SELECT id FROM suppliers WHERE id = ?', [supplierId])[0];
    if (!supplier) throw new Error('المورّد المحدد غير موجود.');
  }

  private validateDate(value: string | undefined | null, label: string): string | null {
    const date = value?.trim();
    if (!date) return null;
    if (!/^\d{4}-\d{2}-\d{2}/.test(date)) throw new Error(`${label} غير صالح — استخدم صيغة YYYY-MM-DD.`);
    return date;
  }

  /**
   * ربط أمر الإنتاج/العملية: العملية إن مُرّرت يجب أن تخص الأمر المُمرَّر،
   * وإن مُرّرت وحدها يُستنتج الأمر منها.
   */
  private resolveOrderLink(
    productionOrderId: string | null,
    operationId: string | null
  ): { productionOrderId: string | null; operationId: string | null; branchId: string | null; siteId: string | null } {
    let orderId = productionOrderId;
    if (operationId) {
      const op = this.ctx.db.query<{ orderId: string }>(
        `SELECT o.id AS orderId
         FROM production_order_operations pop
         JOIN production_orders o ON o.id = pop.order_id
         WHERE pop.id = ?`,
        [operationId]
      )[0];
      if (!op) throw new Error('العملية المحددة غير موجودة.');
      if (orderId && op.orderId !== orderId) throw new Error('العملية المحددة لا تتبع أمر الإنتاج المختار.');
      orderId = orderId || op.orderId;
    }
    if (!orderId) return { productionOrderId: null, operationId, branchId: null, siteId: null };
    const order = this.ctx.db.query<{ branchId: string | null; siteId: string | null }>(
      'SELECT branch_id AS branchId, site_id AS siteId FROM production_orders WHERE id = ?', [orderId]
    )[0];
    if (!order) throw new Error('أمر الإنتاج غير موجود.');
    return { productionOrderId: orderId, operationId, branchId: order.branchId, siteId: order.siteId };
  }

  private normalizeMaterials(materials: SubcontractMaterialInput[]): SubcontractMaterialInput[] {
    if (!Array.isArray(materials)) throw new Error('قائمة المواد المرسلة غير صالحة.');
    return materials.map((item) => {
      this.requireProduct(item.productId);
      const sent = Number(item.quantitySent);
      if (!Number.isFinite(sent) || sent <= 0) throw new Error('كمية المادة المرسلة يجب أن تكون أكبر من صفر.');
      const returned = Number(item.quantityReturned ?? 0);
      if (!Number.isFinite(returned) || returned < 0) throw new Error('كمية المادة المرتجعة يجب أن تكون رقماً غير سالب.');
      return {
        productId: item.productId,
        quantitySent: sent,
        quantityReturned: returned,
        unit: item.unit?.trim() || undefined,
        note: item.note?.trim() || undefined,
      };
    });
  }

  private insertMaterials(db: ManufacturingContext['db'], subcontractId: string, materials: SubcontractMaterialInput[], now: string): void {
    for (const item of materials) {
      db.run(
        `INSERT INTO manufacturing_subcontract_materials
           (id, subcontract_id, product_id, quantity_sent, quantity_returned, unit, note, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          `scm_${uuidv4().replace(/-/g, '').slice(0, 12)}`, subcontractId, item.productId,
          Number(item.quantitySent) || 0, Number(item.quantityReturned) || 0,
          item.unit || null, item.note || null, now,
        ]
      );
    }
  }

  // ── قراءة ─────────────────────────────────────────────────────────────────

  public getSubcontracts(filter?: {
    status?: string;
    supplierId?: string;
    siteId?: string;
    productionOrderId?: string;
    limit?: number;
  }): SubcontractSummary[] {
    const actor = this.ctx.requireAny(READ_PERMS);
    const scope = this.ctx.branchAccess.sqlScope('s.branch_id', undefined, actor);
    const conditions: string[] = [scope.clause];
    const params: Array<string | number> = [...scope.params];
    if (filter?.status) { conditions.push('s.status = ?'); params.push(filter.status); }
    if (filter?.supplierId) { conditions.push('s.supplier_id = ?'); params.push(filter.supplierId); }
    if (filter?.productionOrderId) { conditions.push('s.production_order_id = ?'); params.push(filter.productionOrderId); }
    const site = this.ctx.siteScope(filter?.siteId, 's');
    if (site) { conditions.push(site.clause); params.push(...site.params); }
    const limit = Math.min(Math.max(Math.floor(Number(filter?.limit) || 500), 1), 1000);
    params.push(limit);
    return this.ctx.db.query<SubcontractSummary>(
      `SELECT s.*, p.name AS productName, sup.name AS supplierName, po.order_number AS orderNumber,
              mi.issue_number AS materialIssueNumber, mi.status AS materialIssueStatus,
              mi.approval_status AS materialIssueApprovalStatus
       FROM manufacturing_subcontracts s
       LEFT JOIN products p ON p.id = s.product_id
       LEFT JOIN suppliers sup ON sup.id = s.supplier_id
       LEFT JOIN production_orders po ON po.id = s.production_order_id
       LEFT JOIN material_issues mi ON mi.id = s.material_issue_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY s.created_at DESC, s.contract_number DESC
       LIMIT ?`,
      params
    );
  }

  public getSubcontract(id: string): Subcontract | null {
    this.ctx.requireAny(READ_PERMS);
    if (!id) return null;
    return this.loadContract(id);
  }

  // ── كتابة ─────────────────────────────────────────────────────────────────

  public async createSubcontract(input: CreateSubcontractDTO): Promise<Subcontract> {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(WRITE_PERMS);
    const prior = this.ctx.idempotentPrior('SUBCONTRACT_CREATE', input.idempotencyKey);
    if (prior) return this.requireContract(prior);

    this.requireProduct(input.productId);
    this.requireSupplier(input.supplierId);
    const quantitySent = Number(input.quantitySent);
    if (!Number.isFinite(quantitySent) || quantitySent <= 0) {
      throw new Error('الكمية المرسلة للمورّد يجب أن تكون أكبر من صفر.');
    }
    const rawUnitCost = Number(input.unitCost);
    if (!Number.isFinite(rawUnitCost) || rawUnitCost < 0) {
      throw new Error('تكلفة الوحدة يجب أن تكون رقماً غير سالباً.');
    }
    const unitCost = Math.round(rawUnitCost);
    const expectedReturnDate = this.validateDate(input.expectedReturnDate, 'تاريخ الإرجاع المتوقع');
    const materials = input.materials ? this.normalizeMaterials(input.materials) : [];

    const link = this.resolveOrderLink(
      input.productionOrderId?.trim() || null,
      input.operationId?.trim() || null
    );

    let branchId = input.branchId || link.branchId;
    if (!branchId) branchId = this.ctx.branchAccess.getDefaultAccessibleBranchId(actor);
    this.ctx.branchAccess.requireBranchAccess(branchId, actor);

    let siteId: string | null = null;
    if (input.siteId) {
      const site = this.ctx.db.query<{ id: string }>('SELECT id FROM sites WHERE id = ?', [input.siteId])[0];
      if (!site) throw new Error('المصنع المحدد غير موجود.');
      siteId = input.siteId;
    }
    siteId = siteId || link.siteId || this.ctx.siteIdForBranch(branchId);
    const companyId = this.ctx.db.query<{ companyId: string | null }>(
      'SELECT company_id AS companyId FROM branches WHERE id = ?', [branchId]
    )[0]?.companyId ?? null;

    const id = `sub_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    const now = new Date().toISOString();

    await this.ctx.db.executeDurableTransaction(async (db) => {
      const contractNumber = this.nextContractNumber(db);
      db.run(
        `INSERT INTO manufacturing_subcontracts
           (id, contract_number, production_order_id, operation_id, product_id, supplier_id, site_id, branch_id, company_id,
            quantity_sent, quantity_received, quantity_rejected, unit_cost, total_cost, status,
            expected_return_date, notes, created_by, version, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, 0, 'DRAFT', ?, ?, ?, 1, ?, ?)`,
        [
          id, contractNumber, link.productionOrderId, link.operationId, input.productId, input.supplierId,
          siteId, branchId, companyId, quantitySent, unitCost, expectedReturnDate,
          input.notes?.trim() || null, actor.id, now, now,
        ]
      );
      this.insertMaterials(db, id, materials, now);
      this.ctx.rememberIdempotent('SUBCONTRACT_CREATE', input.idempotencyKey, id);
    });

    this.ctx.audit('إنشاء عقد تشغيل خارجي', id, {
      supplierId: input.supplierId,
      productId: input.productId,
      quantitySent,
      unitCost,
    });
    return this.requireContract(id);
  }

  public async updateSubcontract(id: string, input: UpdateSubcontractDTO): Promise<Subcontract> {
    this.ctx.guardWrites();
    this.ctx.requireAny(WRITE_PERMS);
    const current = this.requireContract(id);
    this.assertVersion(id, current.version, input.expectedVersion);
    if (current.status !== 'DRAFT') {
      throw new Error('لا يمكن تعديل عقد التشغيل الخارجي إلا وهو مسودة.');
    }

    const updates: string[] = [];
    const params: Array<string | number | null> = [];

    if (input.productId !== undefined) {
      this.requireProduct(input.productId);
      updates.push('product_id = ?'); params.push(input.productId);
    }
    if (input.supplierId !== undefined) {
      this.requireSupplier(input.supplierId);
      updates.push('supplier_id = ?'); params.push(input.supplierId);
    }
    if (input.quantitySent !== undefined) {
      const quantitySent = Number(input.quantitySent);
      if (!Number.isFinite(quantitySent) || quantitySent <= 0) {
        throw new Error('الكمية المرسلة للمورّد يجب أن تكون أكبر من صفر.');
      }
      if (quantitySent < Number(current.quantityReceived) + Number(current.quantityRejected)) {
        throw new Error('لا يمكن أن تقل الكمية المرسلة عن الكميات المستلمة والمرفوضة.');
      }
      updates.push('quantity_sent = ?'); params.push(quantitySent);
    }
    if (input.unitCost !== undefined) {
      const unitCost = Number(input.unitCost);
      if (!Number.isFinite(unitCost) || unitCost < 0) {
        throw new Error('تكلفة الوحدة يجب أن تكون رقماً غير سالباً.');
      }
      updates.push('unit_cost = ?'); params.push(Math.round(unitCost));
    }
    if (input.expectedReturnDate !== undefined) {
      updates.push('expected_return_date = ?');
      params.push(this.validateDate(input.expectedReturnDate, 'تاريخ الإرجاع المتوقع'));
    }
    if (input.notes !== undefined) {
      updates.push('notes = ?'); params.push(input.notes?.trim() || null);
    }
    if (input.productionOrderId !== undefined || input.operationId !== undefined) {
      const link = this.resolveOrderLink(
        input.productionOrderId === undefined ? current.productionOrderId : (input.productionOrderId?.trim() || null),
        input.operationId === undefined ? current.operationId : (input.operationId?.trim() || null)
      );
      updates.push('production_order_id = ?'); params.push(link.productionOrderId);
      updates.push('operation_id = ?'); params.push(link.operationId);
    }

    const materials = input.materials !== undefined ? this.normalizeMaterials(input.materials) : null;
    const now = new Date().toISOString();

    await this.ctx.db.executeDurableTransaction(async (db) => {
      updates.push('version = version + 1');
      updates.push('updated_at = ?');
      params.push(now);
      params.push(id);
      db.run(`UPDATE manufacturing_subcontracts SET ${updates.join(', ')} WHERE id = ?`, params);
      if (materials) {
        db.run('DELETE FROM manufacturing_subcontract_materials WHERE subcontract_id = ?', [id]);
        this.insertMaterials(db, id, materials, now);
      }
    });

    this.ctx.audit('تعديل عقد تشغيل خارجي', id, {
      quantitySent: input.quantitySent ?? null,
      unitCost: input.unitCost ?? null,
      materialsChanged: materials !== null,
    });
    return this.requireContract(id);
  }

  /** إرسال العقد للمورّد: DRAFT → SENT. */
  public sendSubcontract(id: string, payload?: { sentDate?: string; materialIssueId?: string }): Subcontract {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(WRITE_PERMS);
    const current = this.requireContract(id);
    this.assertTransition(current.status, 'SENT');
    this.ctx.branchAccess.requireBranchAuthorization(current.branchId, actor);

    const sentDate = this.validateDate(payload?.sentDate, 'تاريخ الإرسال')
      || localDateString();
    const materialIssueId = payload?.materialIssueId?.trim() || null;
    const now = new Date().toISOString();

    this.ctx.db.run(
      `UPDATE manufacturing_subcontracts
       SET status = 'SENT', sent_date = ?, material_issue_id = COALESCE(?, material_issue_id),
           version = version + 1, updated_at = ?
       WHERE id = ?`,
      [sentDate, materialIssueId, now, id]
    );
    this.ctx.audit('إرسال عقد تشغيل خارجي للمورّد', id, { sentDate, materialIssueId });
    return this.requireContract(id);
  }

  /**
   * تسجيل استلام من المورّد: تتراكم الكميات، وتُحدَّث الحالة تلقائياً،
   * وتُعاد تكلفة العقد = تكلفة الوحدة × الكمية المستلمة (بالقروش).
   */
  public recordSubcontractReceipt(id: string, payload: {
    quantityReceived: number;
    quantityRejected?: number;
    receivedDate?: string;
    notes?: string;
    /** Lot/batch of the received goods (traceability). */
    lotRef?: string;
    /** Quality inspection result on arrival. */
    qualityResult?: 'PASS' | 'FAIL' | 'CONDITIONAL';
    /** Quantity returned for rework at the supplier. */
    quantityRework?: number;
    /** Inspection notes (mandatory for FAIL). */
    inspectionNotes?: string;
  }): Subcontract {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(WRITE_PERMS);
    const current = this.requireContract(id);
    if (current.status !== 'SENT' && current.status !== 'PARTIAL') {
      throw new Error('لا يمكن تسجيل استلام إلا لعقد مُرسل أو باستلام جزئي.');
    }
    this.ctx.branchAccess.requireBranchAuthorization(current.branchId, actor);

    const received = Number(payload.quantityReceived);
    if (!Number.isFinite(received) || received <= 0) {
      throw new Error('الكمية المستلمة يجب أن تكون أكبر من صفر.');
    }
    const rejected = Number(payload.quantityRejected ?? 0);
    if (!Number.isFinite(rejected) || rejected < 0) {
      throw new Error('الكمية المرفوضة يجب أن تكون رقماً غير سالب.');
    }
    const rework = Number(payload.quantityRework ?? 0);
    if (!Number.isFinite(rework) || rework < 0) throw new Error('كمية إعادة التشغيل يجب أن تكون غير سالبة.');
    if (payload.qualityResult && !['PASS', 'FAIL', 'CONDITIONAL'].includes(payload.qualityResult)) {
      throw new Error('نتيجة فحص الجودة غير صالحة.');
    }
    if (payload.qualityResult === 'FAIL' && !payload.inspectionNotes?.trim()) {
      throw new Error('نتيجة الفحص «مرفوض» تتطلب ملاحظات فحص موثقة.');
    }

    const sent = Number(current.quantitySent) || 0;
    const quantityReceived = (Number(current.quantityReceived) || 0) + received;
    const quantityRejected = (Number(current.quantityRejected) || 0) + rejected;
    if (quantityReceived + quantityRejected > sent) {
      const remaining = Math.max(0, sent - (Number(current.quantityReceived) || 0) - (Number(current.quantityRejected) || 0));
      throw new Error(`الكمية المستلمة والمرفوضة تتجاوز الكمية المرسلة (المتبقي ${remaining}).`);
    }
    if (quantityReceived + quantityRejected + rework > sent + 1e-6) {
      throw new Error('المستلم + المرفوض + إعادة التشغيل يتجاوز الكمية المرسلة.');
    }

    // اكتمال العقد = استلام ما أُرسل بالكامل (مقبولاً أو مرفوضاً).
    const complete = quantityReceived + quantityRejected >= sent;
    const status: SubcontractStatus = complete ? 'RECEIVED' : 'PARTIAL';
    this.assertTransition(current.status, status);

    const receivedDate = complete
      ? (this.validateDate(payload.receivedDate, 'تاريخ الاستلام') || localDateString())
      : null;
    const unitCost = Number(current.unitCost) || 0;
    const totalCost = Math.round(unitCost * quantityReceived);

    const note = [payload.notes?.trim(), payload.inspectionNotes?.trim() ? `فحص: ${payload.inspectionNotes.trim()}` : null].filter(Boolean).join(' · ');
    const notes = note ? (current.notes ? `${current.notes}\n${note}` : note) : current.notes;
    const now = new Date().toISOString();

    this.ctx.db.run(
      `UPDATE manufacturing_subcontracts
       SET quantity_received = ?, quantity_rejected = ?, quantity_rework = quantity_rework + ?, total_cost = ?, status = ?,
           lot_ref = COALESCE(?, lot_ref), quality_result = COALESCE(?, quality_result),
           received_date = COALESCE(?, received_date), notes = ?,
           version = version + 1, updated_at = ?
       WHERE id = ?`,
      [quantityReceived, quantityRejected, rework, totalCost, status, payload.lotRef?.trim() || null,
        payload.qualityResult ?? null, receivedDate, notes, now, id]
    );
    this.ctx.audit('استلام تشغيل خارجي', id, {
      quantityReceived, quantityRejected, rework, status, totalCost,
      lotRef: payload.lotRef ?? null, qualityResult: payload.qualityResult ?? null,
    });
    return this.requireContract(id);
  }

  // ── Qualified suppliers & operation rate card ─────────────────────────────

  public getSubcontractSuppliers(filter?: { qualification?: string }): Array<Record<string, unknown>> {
    this.ctx.requireAny(READ_PERMS);
    const conditions: string[] = [];
    const params: string[] = [];
    if (filter?.qualification) {
      if (!['PENDING', 'QUALIFIED', 'SUSPENDED', 'DISQUALIFIED'].includes(filter.qualification)) {
        throw new Error('حالة تأهيل المورد غير صالحة.');
      }
      conditions.push('q.qualification = ?');
      params.push(filter.qualification);
    }
    return this.ctx.db.query<any>(
      `SELECT q.id, q.supplier_id AS supplierId, s.name AS supplierName, q.qualification, q.capabilities,
              q.monthly_capacity AS monthlyCapacity, q.lead_time_days AS leadTimeDays, q.notes,
              q.qualified_by AS qualifiedBy, q.qualified_at AS qualifiedAt, q.updated_at AS updatedAt,
              (SELECT COUNT(*) FROM manufacturing_subcontracts c WHERE c.supplier_id = q.supplier_id) AS contracts,
              (SELECT COUNT(*) FROM manufacturing_subcontract_rates r WHERE r.supplier_id = q.supplier_id AND r.is_active = 1) AS rates
       FROM manufacturing_subcontract_suppliers q
       LEFT JOIN suppliers s ON s.id = q.supplier_id
       ${conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''}
       ORDER BY CASE q.qualification WHEN 'QUALIFIED' THEN 0 WHEN 'PENDING' THEN 1 WHEN 'SUSPENDED' THEN 2 ELSE 3 END, s.name`,
      params,
    );
  }

  public saveSubcontractSupplier(input: {
    supplierId: string;
    qualification?: 'PENDING' | 'QUALIFIED' | 'SUSPENDED' | 'DISQUALIFIED';
    capabilities?: string;
    monthlyCapacity?: number | null;
    leadTimeDays?: number | null;
    notes?: string;
  }): void {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(WRITE_PERMS);
    const supplierId = input.supplierId?.trim();
    if (!supplierId) throw new Error('المورد مطلوب.');
    if (!this.ctx.db.query<{ id: string }>('SELECT id FROM suppliers WHERE id = ?', [supplierId])[0]) throw new Error('المورد غير موجود.');
    const qualification = input.qualification ?? 'PENDING';
    if (!['PENDING', 'QUALIFIED', 'SUSPENDED', 'DISQUALIFIED'].includes(qualification)) throw new Error('حالة تأهيل المورد غير صالحة.');
    const capacity = input.monthlyCapacity == null ? null : Number(input.monthlyCapacity);
    if (capacity !== null && (!Number.isFinite(capacity) || capacity < 0)) throw new Error('الطاقة الشهرية غير صالحة.');
    const leadTime = input.leadTimeDays == null ? null : Number(input.leadTimeDays);
    if (leadTime !== null && (!Number.isInteger(leadTime) || leadTime < 0 || leadTime > 365)) throw new Error('زمن التوريد يجب أن يكون 0..365 يومًا.');
    const now = new Date().toISOString();
    this.ctx.db.run(
      `INSERT INTO manufacturing_subcontract_suppliers
        (id, supplier_id, qualification, capabilities, monthly_capacity, lead_time_days, notes, qualified_by, qualified_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(supplier_id) DO UPDATE SET
         qualification = excluded.qualification, capabilities = excluded.capabilities,
         monthly_capacity = excluded.monthly_capacity, lead_time_days = excluded.lead_time_days,
         notes = excluded.notes,
         qualified_by = CASE WHEN excluded.qualification = 'QUALIFIED' THEN excluded.qualified_by ELSE manufacturing_subcontract_suppliers.qualified_by END,
         qualified_at = CASE WHEN excluded.qualification = 'QUALIFIED' THEN excluded.qualified_at ELSE manufacturing_subcontract_suppliers.qualified_at END,
         updated_at = excluded.updated_at`,
      [`sbs_${uuidv4().replace(/-/g, '').slice(0, 12)}`, supplierId, qualification,
        input.capabilities?.trim() || null, capacity, leadTime, input.notes?.trim() || null,
        qualification === 'QUALIFIED' ? actor.id : null, qualification === 'QUALIFIED' ? now : null, now],
    );
    this.ctx.audit('تحديث تأهيل مورد تشغيل خارجي', supplierId, { qualification, capacity, leadTime });
  }

  public getSubcontractRates(supplierId?: string): Array<Record<string, unknown>> {
    this.ctx.requireAny(READ_PERMS);
    return this.ctx.db.query<any>(
      `SELECT r.id, r.supplier_id AS supplierId, s.name AS supplierName, r.operation_name AS operationName,
              r.unit, r.rate, r.is_active AS isActive, r.notes, r.updated_at AS updatedAt
       FROM manufacturing_subcontract_rates r LEFT JOIN suppliers s ON s.id = r.supplier_id
       ${supplierId ? 'WHERE r.supplier_id = ?' : ''}
       ORDER BY s.name, r.operation_name`,
      supplierId ? [supplierId] : [],
    ).map((row) => ({ ...row, isActive: Number(row.isActive) === 1, rate: Number(row.rate) || 0 }));
  }

  public saveSubcontractRate(input: { supplierId: string; operationName: string; unit?: string; rate: number; notes?: string }): void {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(WRITE_PERMS);
    const supplierId = input.supplierId?.trim();
    const operationName = input.operationName?.trim();
    if (!supplierId || !operationName) throw new Error('المورد واسم العملية مطلوبان.');
    if (!this.ctx.db.query<{ id: string }>('SELECT id FROM suppliers WHERE id = ?', [supplierId])[0]) throw new Error('المورد غير موجود.');
    const rate = Number(input.rate);
    if (!Number.isFinite(rate) || rate < 0) throw new Error('سعر التشغيل غير صالح.');
    const now = new Date().toISOString();
    this.ctx.db.run(
      `INSERT INTO manufacturing_subcontract_rates (id, supplier_id, operation_name, unit, rate, notes, updated_by, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(supplier_id, operation_name) DO UPDATE SET
         unit = excluded.unit, rate = excluded.rate, notes = excluded.notes, is_active = 1,
         updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
      [`sbr_${uuidv4().replace(/-/g, '').slice(0, 12)}`, supplierId, operationName, input.unit?.trim() || null,
        Math.round(rate), input.notes?.trim() || null, actor.id, now],
    );
    this.ctx.audit('حفظ سعر عملية تعهيد', `${supplierId}:${operationName}`, { rate });
  }

  public deactivateSubcontractRate(id: string): void {
    this.ctx.guardWrites();
    this.ctx.requireAny(WRITE_PERMS);
    const row = this.ctx.db.query<{ id: string }>('SELECT id FROM manufacturing_subcontract_rates WHERE id = ?', [id])[0];
    if (!row) throw new Error('سعر العملية غير موجود.');
    this.ctx.db.run('UPDATE manufacturing_subcontract_rates SET is_active = 0, updated_at = ? WHERE id = ?', [new Date().toISOString(), id]);
    this.ctx.audit('تعطيل سعر عملية تعهيد', id);
  }

  /** Supplier invoice matching against the service value and received quantities. */
  public matchSupplierInvoice(id: string, input: { invoiceNumber: string; invoiceAmount: number; note?: string }): Subcontract {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(WRITE_PERMS);
    const current = this.requireContract(id);
    this.ctx.branchAccess.requireBranchAuthorization(current.branchId, actor);
    const invoiceNumber = input.invoiceNumber?.trim();
    if (!invoiceNumber) throw new Error('رقم فاتورة المورد مطلوب.');
    const amount = Number(input.invoiceAmount);
    if (!Number.isFinite(amount) || amount < 0) throw new Error('قيمة فاتورة المورد غير صالحة.');
    const serviceValue = Math.round((Number(current.unitCost) || 0) * (Number(current.quantityReceived) || 0));
    if (serviceValue <= 0) throw new Error('لا توجد كمية مستلمة لمطابقتها مع الفاتورة.');
    const difference = Math.round(amount - serviceValue);
    const tolerance = Math.max(1, Math.round(serviceValue * 0.01));
    const status = Math.abs(difference) <= tolerance ? 'MATCHED' : 'VARIANCE';
    if (status === 'VARIANCE' && !input.note?.trim()) throw new Error(`قيمة الفاتورة تختلف عن قيمة الخدمة (${difference}) — اكتب مبررًا للمطابقة.`);
    this.ctx.db.run(
      `UPDATE manufacturing_subcontracts SET supplier_invoice_number = ?, supplier_invoice_amount = ?, invoice_match_status = ?, invoice_matched_at = ?, version = version + 1, updated_at = ? WHERE id = ?`,
      [invoiceNumber, Math.round(amount), status, new Date().toISOString(), new Date().toISOString(), id],
    );
    this.ctx.audit('مطابقة فاتورة مورد تشغيل خارجي', id, { invoiceNumber, amount, serviceValue, difference, status, note: input.note ?? null });
    return this.requireContract(id);
  }

  /** Distinct operation names that can be subcontracted (from BOM routing). */
  public getSubcontractableOperations(): Array<{ operationName: string; workCenterName: string | null }> {
    this.ctx.requireAny(READ_PERMS);
    return this.ctx.db.query<any>(
      `SELECT DISTINCT bo.operation_name AS operationName, wc.name AS workCenterName
       FROM bom_operations bo LEFT JOIN work_centers wc ON wc.id = bo.work_center_id
       WHERE bo.operation_name IS NOT NULL AND TRIM(bo.operation_name) <> ''
       ORDER BY bo.operation_name LIMIT 200`,
    );
  }

  /** Settlement view: service value, invoice match, material custody and traceability refs. */
  public getSubcontractSettlement(id: string): Record<string, unknown> {
    this.ctx.requireAny(READ_PERMS);
    const current = this.requireContract(id);
    const anyRow = current as any;
    const materials = current.materials.map((material: any) => {
      const outstanding = round2(Math.max(0, (Number(material.quantitySent) || 0) - (Number(material.quantityReturned) || 0)));
      const unitCost = (Number(this.ctx.db.query<{ cost: number }>('SELECT cost_price AS cost FROM products WHERE id = ?', [material.productId])[0]?.cost) || 0) / 100;
      return {
        id: material.id, productId: material.productId, productName: material.productName ?? null,
        lotRef: material.lotRef ?? material.lot_ref ?? null,
        quantitySent: Number(material.quantitySent) || 0, quantityReturned: Number(material.quantityReturned) || 0,
        outstanding, unitCost, outstandingValue: round2(outstanding * unitCost),
      };
    });
    const serviceValue = round2((Number(current.unitCost) || 0) * (Number(current.quantityReceived) || 0));
    const invoiceAmount = Number(anyRow.supplierInvoiceAmount ?? anyRow.supplier_invoice_amount ?? 0);
    return {
      contractNumber: current.contractNumber, status: current.status,
      supplierName: current.supplierName ?? null, orderNumber: current.orderNumber ?? null,
      productName: current.productName ?? null,
      lotRef: anyRow.lotRef ?? anyRow.lot_ref ?? null,
      qualityResult: anyRow.qualityResult ?? anyRow.quality_result ?? null,
      quantitySent: Number(current.quantitySent) || 0, quantityReceived: Number(current.quantityReceived) || 0,
      quantityRejected: Number(current.quantityRejected) || 0, quantityRework: Number(anyRow.quantityRework ?? anyRow.quantity_rework ?? 0) || 0,
      unitCost: Number(current.unitCost) || 0, totalCost: Number(current.totalCost) || 0,
      serviceValue,
      invoiceNumber: anyRow.supplierInvoiceNumber ?? anyRow.supplier_invoice_number ?? null,
      invoiceAmount, invoiceMatchStatus: anyRow.invoiceMatchStatus ?? anyRow.invoice_match_status ?? null,
      invoiceDifference: round2(invoiceAmount - serviceValue),
      materials,
      outstandingMaterials: round2(materials.reduce((sum: number, m: any) => sum + m.outstanding, 0)),
      outstandingValue: round2(materials.reduce((sum: number, m: any) => sum + m.outstandingValue, 0)),
      hasOpenCustody: materials.some((m: any) => m.outstanding > 1e-6),
    };
  }

  /**
   * Returns leftover materials from the supplier to stock through the original
   * material-issue voucher (postSystemReturn keeps stock/FIFO/ledger consistent),
   * then updates the custody balance on the contract.
   */
  public async returnSubcontractMaterials(id: string, input: { lines?: Array<{ productId: string; quantity: number }>; notes?: string } = {}): Promise<Subcontract> {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(WRITE_PERMS);
    const current = this.requireContract(id);
    this.ctx.branchAccess.requireBranchAuthorization(current.branchId, actor);
    if (current.status === 'DRAFT' || current.status === 'CANCELLED') throw new Error('لا يمكن إرجاع مواد قبل إرسال العقد أو بعد إلغائه.');
    const issueId = current.materialIssueId;
    if (!issueId) throw new Error('لا توجد فاتورة صرف مواد مرتبطة بالعقد — أنشئها واعتمدها ورحّلها أولًا.');
    const outstandingByProduct = new Map<string, number>();
    for (const material of current.materials) {
      const open = round2((Number(material.quantitySent) || 0) - (Number(material.quantityReturned) || 0));
      if (open > 1e-6) outstandingByProduct.set(material.productId, round2((outstandingByProduct.get(material.productId) ?? 0) + open));
    }
    if (!outstandingByProduct.size) throw new Error('لا توجد مواد تحت عهدة المورّد لإرجاعها.');
    const lines = input.lines?.length ? input.lines : [...outstandingByProduct].map(([productId, quantity]) => ({ productId, quantity }));
    for (const line of lines) {
      const available = outstandingByProduct.get(line.productId) ?? 0;
      if (!(Number(line.quantity) > 0) || Number(line.quantity) > available + 1e-6) {
        throw new Error(`كمية الإرجاع تتجاوز العهدة المتبقية (${available}) للمنتج ${line.productId}.`);
      }
    }
    await new MaterialIssueService().postSystemReturn({
      issueId,
      lines: lines.map((line) => ({ productId: line.productId, quantity: Number(line.quantity) })),
      notes: input.notes?.trim() || `إرجاع مواد متبقية من عقد التشغيل ${current.contractNumber}`,
    });
    for (const line of lines) {
      this.ctx.db.run(
        `UPDATE manufacturing_subcontract_materials SET quantity_returned = COALESCE(quantity_returned, 0) + ?
         WHERE subcontract_id = ? AND product_id = ?`,
        [Number(line.quantity), id, line.productId],
      );
    }
    this.ctx.audit('إرجاع مواد متبقية من تشغيل خارجي', id, { lines: lines.length, notes: input.notes ?? null });
    return this.requireContract(id);
  }

  // ── Persisted supplier evaluation ─────────────────────────────────────────

  /** Scores each subcontract supplier from real contracts and stores the snapshot (A–D). */
  public evaluateSuppliers(period?: { from?: string; to?: string }): Array<Record<string, unknown>> {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(WRITE_PERMS);
    const conditions: string[] = [`s.status NOT IN ('CANCELLED')`];
    const params: string[] = [];
    if (period?.from) { conditions.push('substr(s.created_at, 1, 10) >= ?'); params.push(period.from); }
    if (period?.to) { conditions.push('substr(s.created_at, 1, 10) <= ?'); params.push(period.to); }
    const rows = this.ctx.db.query<any>(
      `SELECT s.supplier_id AS supplierId, sup.name AS supplierName,
              COUNT(*) AS contracts,
              COALESCE(SUM(s.quantity_sent), 0) AS sentQty,
              COALESCE(SUM(s.quantity_received), 0) AS receivedQty,
              COALESCE(SUM(s.quantity_rejected), 0) AS rejectedQty,
              COALESCE(SUM(s.quantity_rework), 0) AS reworkQty,
              SUM(CASE WHEN s.received_date IS NOT NULL AND s.expected_return_date IS NOT NULL AND s.received_date <= s.expected_return_date THEN 1 ELSE 0 END) AS onTime,
              SUM(CASE WHEN s.received_date IS NOT NULL AND s.expected_return_date IS NOT NULL AND s.received_date > s.expected_return_date THEN 1 ELSE 0 END) AS late,
              AVG(CASE WHEN s.sent_date IS NOT NULL AND s.received_date IS NOT NULL THEN julianday(s.received_date) - julianday(s.sent_date) END) AS avgDays,
              SUM(COALESCE(s.unit_cost, 0) * COALESCE(s.quantity_received, 0)) / NULLIF(SUM(CASE WHEN s.quantity_received > 0 THEN s.quantity_received ELSE 0 END), 0) AS avgCost
       FROM manufacturing_subcontracts s
       LEFT JOIN suppliers sup ON sup.id = s.supplier_id
       WHERE ${conditions.join(' AND ')}
       GROUP BY s.supplier_id, sup.name`,
      params,
    );
    const costs = rows.map((row) => Number(row.avgCost) || 0).filter((cost) => cost > 0);
    const bestCost = costs.length ? Math.min(...costs) : 0;
    const now = new Date().toISOString();
    for (const row of rows) {
      const sent = Number(row.sentQty) || 0;
      const defectPercent = sent > 0 ? round2(((Number(row.rejectedQty) || 0) / sent) * 100) : null;
      const onTime = Number(row.onTime) || 0;
      const late = Number(row.late) || 0;
      const onTimePercent = onTime + late > 0 ? round2((onTime / (onTime + late)) * 100) : null;
      const avgCost = Number(row.avgCost) || 0;
      const costScore = bestCost > 0 && avgCost > 0 ? Math.min(100, (bestCost / avgCost) * 100) : 60;
      const score = round2((onTimePercent ?? 60) * 0.4 + (100 - (defectPercent ?? 0)) * 0.4 + costScore * 0.2);
      const grade = score >= 85 ? 'A' : score >= 70 ? 'B' : score >= 55 ? 'C' : 'D';
      this.ctx.db.run(
        `INSERT INTO manufacturing_subcontract_supplier_evaluations
          (id, supplier_id, supplier_name, period_from, period_to, contracts, sent_qty, received_qty, rejected_qty, rework_qty,
           defect_percent, on_time_percent, late_contracts, avg_return_days, avg_unit_cost, score, grade, evaluated_by, evaluated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [`sbe_${uuidv4().replace(/-/g, '').slice(0, 12)}`, row.supplierId, row.supplierName ?? null,
          period?.from ?? null, period?.to ?? null, Number(row.contracts) || 0, sent, Number(row.receivedQty) || 0,
          Number(row.rejectedQty) || 0, Number(row.reworkQty) || 0, defectPercent, onTimePercent, late,
          row.avgDays == null ? null : round2(Number(row.avgDays)), avgCost > 0 ? round2(avgCost) : null,
          score, grade, actor.id, now],
      );
    }
    this.ctx.audit('تقييم موردي التشغيل الخارجي', `${rows.length}`, { suppliers: rows.length, from: period?.from ?? null, to: period?.to ?? null });
    return this.getSupplierEvaluations(undefined, Math.max(1, rows.length));
  }

  public getSupplierEvaluations(supplierId?: string, limit = 100): Array<Record<string, unknown>> {
    this.ctx.requireAny(READ_PERMS);
    const safeLimit = Math.max(1, Math.min(500, Math.floor(limit) || 100));
    return this.ctx.db.query<any>(
      `SELECT id, supplier_id AS supplierId, supplier_name AS supplierName, period_from AS periodFrom, period_to AS periodTo,
              contracts, sent_qty AS sentQty, received_qty AS receivedQty, rejected_qty AS rejectedQty, rework_qty AS reworkQty,
              defect_percent AS defectPercent, on_time_percent AS onTimePercent, late_contracts AS lateContracts,
              avg_return_days AS avgReturnDays, avg_unit_cost AS avgUnitCost, score, grade,
              evaluated_by AS evaluatedBy, evaluated_at AS evaluatedAt
       FROM manufacturing_subcontract_supplier_evaluations
       ${supplierId ? 'WHERE supplier_id = ?' : ''}
       ORDER BY evaluated_at DESC LIMIT ?`,
      supplierId ? [supplierId, safeLimit] : [safeLimit],
    );
  }

  /** إغلاق العقد بعد اكتمال الاستلام: RECEIVED → CLOSED. */
  public closeSubcontract(id: string): Subcontract {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(WRITE_PERMS);
    const current = this.requireContract(id);
    this.assertTransition(current.status, 'CLOSED');
    this.ctx.branchAccess.requireBranchAuthorization(current.branchId, actor);

    // Settlement gate: nothing may stay in the supplier's custody at close.
    // When the full contract quantity is already received/rejected, the sent
    // materials were consumed in producing the received output, so there is no
    // custody left to return. A partial contract still must return its balance.
    const accountedQty = Number(current.quantityReceived || 0) + Number(current.quantityRejected || 0);
    const fullyAccounted = accountedQty >= Number(current.quantitySent || 0) - 1e-6;
    if (!fullyAccounted) {
      const outstanding = this.ctx.db.query<{ q: number }>(
        `SELECT COALESCE(SUM(MAX(0, quantity_sent - COALESCE(quantity_returned, 0))), 0) AS q
         FROM manufacturing_subcontract_materials WHERE subcontract_id = ?`, [id],
      )[0];
      if (Number(outstanding?.q) > 1e-6) {
        throw new Error(`لا يمكن إغلاق التسوية: ${round2(Number(outstanding?.q))} من المواد ما زالت تحت عهدة المورّد — أرجعها للمخزن أولًا.`);
      }
    }

    const now = new Date().toISOString();
    this.ctx.db.run(
      `UPDATE manufacturing_subcontracts
       SET status = 'CLOSED', closed_by = ?, closed_at = ?, version = version + 1, updated_at = ?
       WHERE id = ?`,
      [actor.id, now, now, id]
    );
    this.ctx.audit('إغلاق عقد تشغيل خارجي', id, { closedAt: now });
    return this.requireContract(id);
  }

  /** إلغاء العقد — مسموح من أي حالة عدا المغلق. */
  public cancelSubcontract(id: string, reason?: string): Subcontract {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(WRITE_PERMS);
    const current = this.requireContract(id);
    if (current.status === 'CLOSED') throw new Error('لا يمكن إلغاء عقد تشغيل خارجي مغلق.');
    this.assertTransition(current.status, 'CANCELLED');
    this.ctx.branchAccess.requireBranchAuthorization(current.branchId, actor);

    const note = reason?.trim();
    const notes = note
      ? (current.notes ? `${current.notes}\nسبب الإلغاء: ${note}` : `سبب الإلغاء: ${note}`)
      : current.notes;
    const now = new Date().toISOString();

    this.ctx.db.run(
      `UPDATE manufacturing_subcontracts
       SET status = 'CANCELLED', notes = ?, closed_by = ?, closed_at = ?,
           version = version + 1, updated_at = ?
       WHERE id = ?`,
      [notes, actor.id, now, now, id]
    );
    this.ctx.audit('إلغاء عقد تشغيل خارجي', id, { reason: note || null });
    return this.requireContract(id);
  }

  // ── ربط مخزون التشغيل الخارجي (فاتورة صرف المواد) ─────────────────────────

  /**
   * إنشاء فاتورة صرف مواد حقيقية لعقد تشغيل خارجي وربطها به.
   *
   * لا تُرحَّل الحركة المخزنية هنا: تُنشأ الفاتورة بحالة مسودة/بانتظار الاعتماد،
   * ويتم الترحيل الفعلي (مخزون + تكلفة + قيود) عبر postSubcontractMaterialIssue.
   */
  public async createMaterialIssueForSubcontract(id: string, input: {
    warehouseId: string;
    items?: Array<{ productId: string; quantityM2: number; note?: string }>;
  }): Promise<Subcontract> {
    this.ctx.guardWrites();
    this.ctx.requireAny(WRITE_PERMS);
    const current = this.requireContract(id);

    if (current.status !== 'SENT' && current.status !== 'PARTIAL') {
      throw new Error('لا يمكن صرف مواد لعقد لم يُرسل بعد.');
    }
    if (current.materialIssueId) {
      throw new Error('يوجد فاتورة صرف مواد مرتبطة بهذا العقد بالفعل.');
    }
    const warehouseId = input.warehouseId?.trim();
    if (!warehouseId) throw new Error('يجب اختيار المخزن الذي سيتم الصرف منه.');
    const warehouse = (await this.ctx.db.queryAsync<{ id: string }>(
      'SELECT id FROM warehouses WHERE id = ?', [warehouseId]
    ))[0];
    if (!warehouse) throw new Error('المخزن المحدد غير موجود.');

    // البنود: الممرّرة صراحةً، وإلا مواد العقد، وإلا منتج العقد بكمية الإرسال.
    let source: Array<{ productId: string; quantityM2: number; note?: string | null }>;
    if (Array.isArray(input.items) && input.items.length) {
      source = input.items.map((item) => ({
        productId: item.productId,
        quantityM2: Number(item.quantityM2),
        note: item.note ?? null,
      }));
    } else {
      const materialRows = await this.ctx.db.queryAsync<{ productId: string; quantitySent: number; note: string | null }>(
        `SELECT product_id AS productId, quantity_sent AS quantitySent, note
         FROM manufacturing_subcontract_materials
         WHERE subcontract_id = ? AND quantity_sent > 0
         ORDER BY created_at, id`,
        [id]
      );
      source = materialRows.length
        ? materialRows.map((row) => ({ productId: row.productId, quantityM2: Number(row.quantitySent), note: row.note }))
        : [{ productId: current.productId, quantityM2: Number(current.quantitySent), note: null }];
    }

    const items = await Promise.all(source.map(async (item) => {
      if (!item.productId) throw new Error('يجب تحديد الصنف المصروف.');
      const quantityM2 = Number(item.quantityM2);
      if (!Number.isFinite(quantityM2) || quantityM2 <= 0) {
        throw new Error('كمية الصنف المصروف يجب أن تكون أكبر من صفر.');
      }
      const product = (await this.ctx.db.queryAsync<{ name: string; sku: string | null }>(
        'SELECT name, sku FROM products WHERE id = ?', [item.productId]
      ))[0];
      if (!product) throw new Error('الصنف المحدد في بنود الصرف غير موجود.');
      return {
        productId: item.productId,
        productName: product.name,
        productSku: product.sku || '',
        quantityM2,
        notes: item.note?.trim() || undefined,
      };
    }));

    const supplierName = current.supplierName || current.supplierId;
    const issue = await new MaterialIssueService().createIssue({
      requestorType: 'PRODUCTION',
      requestorId: id,
      requestorName: `تشغيل خارجي — ${supplierName} (${current.contractNumber})`,
      warehouseId,
      items,
      notes: `صرف مواد لعقد تشغيل خارجي ${current.contractNumber}`,
    });

    const now = new Date().toISOString();
    await this.ctx.db.runAsync(
      `UPDATE manufacturing_subcontracts
       SET material_issue_id = ?, version = version + 1, updated_at = ?
       WHERE id = ?`,
      [issue.id, now, id]
    );
    this.ctx.audit('إنشاء صرف مواد لعقد تشغيل خارجي', id, {
      materialIssueId: issue.id,
      issueNumber: issue.issueNumber,
      warehouseId,
      items: items.length,
    });
    return this.requireContract(id);
  }

  /**
   * ترحيل فاتورة صرف المواد المرتبطة بالعقد: المخزون والتكلفة والقيود تُطبَّق
   * فعلياً داخل MaterialIssueService.postIssue.
   */
  public async postSubcontractMaterialIssue(id: string): Promise<Subcontract> {
    this.ctx.guardWrites();
    this.ctx.requireAny(WRITE_PERMS);
    const current = this.requireContract(id);
    const materialIssueId = current.materialIssueId;
    if (!materialIssueId) {
      throw new Error('لا توجد فاتورة صرف مواد مرتبطة بهذا العقد — أنشئ فاتورة الصرف أولاً ثم رحّلها.');
    }

    await new MaterialIssueService().postIssue(materialIssueId);

    const now = new Date().toISOString();
    await this.ctx.db.runAsync(
      `UPDATE manufacturing_subcontracts
       SET version = version + 1, updated_at = ?
       WHERE id = ?`,
      [now, id]
    );
    this.ctx.audit('ترحيل صرف مواد عقد تشغيل خارجي', id, { materialIssueId });
    return this.requireContract(id);
  }

  /**
   * اعتماد فاتورة صرف المواد المرتبطة بالعقد. الفصل بين الواجبات يبقى قائمًا:
   * منشئ إذن الصرف لا يستطيع اعتماده (تحقق MaterialIssueService.approveIssue).
   */
  public async approveSubcontractMaterialIssue(id: string): Promise<Subcontract> {
    this.ctx.guardWrites();
    this.ctx.requireAny(WRITE_PERMS);
    const current = this.requireContract(id);
    const materialIssueId = current.materialIssueId;
    if (!materialIssueId) {
      throw new Error('لا توجد فاتورة صرف مواد مرتبطة بهذا العقد — أنشئ فاتورة الصرف أولاً.');
    }

    await new MaterialIssueService().approveIssue(materialIssueId);

    const now = new Date().toISOString();
    await this.ctx.db.runAsync(
      `UPDATE manufacturing_subcontracts
       SET version = version + 1, updated_at = ?
       WHERE id = ?`,
      [now, id]
    );
    this.ctx.audit('اعتماد صرف مواد عقد تشغيل خارجي', id, { materialIssueId });
    return this.requireContract(id);
  }

  /** تكلفة التشغيل الخارجي المستلمة/المغلقة لأمر إنتاج (بالوحدات الكبرى). */
  public getOrderSubcontractCost(orderId: string): number {
    this.ctx.requireAny(READ_PERMS);
    const target = orderId?.trim();
    if (!target) return 0;
    const row = this.ctx.db.query<{ totalCost: number | null }>(
      `SELECT COALESCE(SUM(s.total_cost), 0) AS totalCost
       FROM manufacturing_subcontracts s
       WHERE s.production_order_id = ? AND s.status IN ('RECEIVED', 'CLOSED')`,
      [target]
    )[0];
    return round2(Number(row?.totalCost || 0) / 100);
  }

  // ── تحليلات ───────────────────────────────────────────────────────────────

  public getSubcontractAnalytics(filter?: { siteId?: string; from?: string; to?: string }): SubcontractAnalytics {
    const actor = this.ctx.requireAny(READ_PERMS);
    const scope = this.ctx.branchAccess.sqlScope('s.branch_id', undefined, actor);
    const conditions: string[] = [scope.clause];
    const params: Array<string | number> = [...scope.params];
    if (filter?.from) { conditions.push('s.created_at >= ?'); params.push(`${filter.from}T00:00:00`); }
    if (filter?.to) { conditions.push('s.created_at <= ?'); params.push(`${filter.to}T23:59:59`); }
    const site = this.ctx.siteScope(filter?.siteId, 's');
    if (site) { conditions.push(site.clause); params.push(...site.params); }
    const where = conditions.join(' AND ');

    const rows = this.ctx.db.query<{
      status: SubcontractStatus; contracts: number; quantitySent: number;
      quantityReceived: number; quantityRejected: number; totalCost: number;
    }>(
      `SELECT s.status, COUNT(*) AS contracts,
              COALESCE(SUM(s.quantity_sent), 0) AS quantitySent,
              COALESCE(SUM(s.quantity_received), 0) AS quantityReceived,
              COALESCE(SUM(s.quantity_rejected), 0) AS quantityRejected,
              COALESCE(SUM(s.total_cost), 0) AS totalCost
       FROM manufacturing_subcontracts s
       WHERE ${where}
       GROUP BY s.status`,
      params
    );

    const byStatus = new Map(rows.map((row) => [row.status, row]));
    const statuses: SubcontractStatusBucket[] = SUBCONTRACT_STATUSES.map((status) => {
      const row = byStatus.get(status);
      return {
        status,
        contracts: Number(row?.contracts || 0),
        quantitySent: Number(row?.quantitySent || 0),
        quantityReceived: Number(row?.quantityReceived || 0),
        quantityRejected: Number(row?.quantityRejected || 0),
        totalCost: Number(row?.totalCost || 0),
      };
    });

    const totalContracts = statuses.reduce((sum, row) => sum + row.contracts, 0);
    const totalQuantitySent = statuses.reduce((sum, row) => sum + row.quantitySent, 0);
    const totalQuantityRejected = statuses.reduce((sum, row) => sum + row.quantityRejected, 0);
    const totalCost = statuses.reduce((sum, row) => sum + row.totalCost, 0);

    // القيمة المعلّقة: كلفة ما أُرسل ولم يُستلم بعد.
    const pending = this.ctx.db.query<{ pendingValue: number; pendingQuantity: number }>(
      `SELECT COALESCE(SUM(s.unit_cost * CASE WHEN s.quantity_sent > s.quantity_received
                                              THEN s.quantity_sent - s.quantity_received ELSE 0 END), 0) AS pendingValue,
              COALESCE(SUM(CASE WHEN s.quantity_sent > s.quantity_received
                                THEN s.quantity_sent - s.quantity_received ELSE 0 END), 0) AS pendingQuantity
       FROM manufacturing_subcontracts s
       WHERE ${where} AND s.status IN ('SENT', 'PARTIAL')`,
      params
    )[0];

    const returns = this.ctx.db.query<{ avgDays: number | null; n: number }>(
      `SELECT AVG(julianday(s.received_date) - julianday(s.sent_date)) AS avgDays, COUNT(*) AS n
       FROM manufacturing_subcontracts s
       WHERE ${where} AND s.sent_date IS NOT NULL AND s.received_date IS NOT NULL`,
      params
    )[0];

    const supplierRows = this.ctx.db.query<{
      supplierId: string; supplierName: string | null; contracts: number;
      quantitySent: number; quantityRejected: number; rejectedCost: number;
    }>(
      `SELECT s.supplier_id AS supplierId, sup.name AS supplierName, COUNT(*) AS contracts,
              COALESCE(SUM(s.quantity_sent), 0) AS quantitySent,
              COALESCE(SUM(s.quantity_rejected), 0) AS quantityRejected,
              COALESCE(SUM(s.unit_cost * s.quantity_rejected), 0) AS rejectedCost
       FROM manufacturing_subcontracts s
       LEFT JOIN suppliers sup ON sup.id = s.supplier_id
       WHERE ${where}
       GROUP BY s.supplier_id
       ORDER BY quantityRejected ASC, contracts DESC, supplierName ASC`,
      params
    );
    const suppliers: SubcontractSupplierStat[] = supplierRows.map((row) => ({
      supplierId: row.supplierId,
      supplierName: row.supplierName || row.supplierId,
      contracts: Number(row.contracts || 0),
      quantitySent: Number(row.quantitySent || 0),
      quantityRejected: Number(row.quantityRejected || 0),
      rejectedCost: Math.round(Number(row.rejectedCost || 0)),
    }));

    const avgDays = returns?.avgDays;
    return {
      period: { from: filter?.from || null, to: filter?.to || null },
      totalContracts,
      totalQuantitySent,
      totalQuantityRejected,
      totalCost,
      statuses,
      pendingValue: Math.round(Number(pending?.pendingValue || 0)),
      pendingQuantity: Number(pending?.pendingQuantity || 0),
      averageReturnDays: avgDays === null || avgDays === undefined ? null : Math.round(Number(avgDays) * 10) / 10,
      returnSampleSize: Number(returns?.n || 0),
      suppliers,
      bestSupplier: suppliers.length ? suppliers[0] : null,
      worstSupplier: suppliers.length ? suppliers[suppliers.length - 1] : null,
    };
  }
}
