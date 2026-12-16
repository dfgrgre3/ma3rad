import { v4 as uuidv4 } from 'uuid';
import { ConcurrencyConflictError, parseEtag } from '../../../shared/optimisticLock';
import { round2 } from '../../finance/financials';
import { MaterialIssueService } from '../../inventory/MaterialIssueService';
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
      || new Date().toISOString().slice(0, 10);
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

    const sent = Number(current.quantitySent) || 0;
    const quantityReceived = (Number(current.quantityReceived) || 0) + received;
    const quantityRejected = (Number(current.quantityRejected) || 0) + rejected;
    if (quantityReceived + quantityRejected > sent) {
      const remaining = Math.max(0, sent - (Number(current.quantityReceived) || 0) - (Number(current.quantityRejected) || 0));
      throw new Error(`الكمية المستلمة والمرفوضة تتجاوز الكمية المرسلة (المتبقي ${remaining}).`);
    }

    // اكتمال العقد = استلام ما أُرسل بالكامل (مقبولاً أو مرفوضاً).
    const complete = quantityReceived + quantityRejected >= sent;
    const status: SubcontractStatus = complete ? 'RECEIVED' : 'PARTIAL';
    this.assertTransition(current.status, status);

    const receivedDate = complete
      ? (this.validateDate(payload.receivedDate, 'تاريخ الاستلام') || new Date().toISOString().slice(0, 10))
      : null;
    const unitCost = Number(current.unitCost) || 0;
    const totalCost = Math.round(unitCost * quantityReceived);

    const note = payload.notes?.trim();
    const notes = note ? (current.notes ? `${current.notes}\n${note}` : note) : current.notes;
    const now = new Date().toISOString();

    this.ctx.db.run(
      `UPDATE manufacturing_subcontracts
       SET quantity_received = ?, quantity_rejected = ?, total_cost = ?, status = ?,
           received_date = COALESCE(?, received_date), notes = ?,
           version = version + 1, updated_at = ?
       WHERE id = ?`,
      [quantityReceived, quantityRejected, totalCost, status, receivedDate, notes, now, id]
    );
    this.ctx.audit('استلام تشغيل خارجي', id, {
      quantityReceived, quantityRejected, status, totalCost,
    });
    return this.requireContract(id);
  }

  /** إغلاق العقد بعد اكتمال الاستلام: RECEIVED → CLOSED. */
  public closeSubcontract(id: string): Subcontract {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(WRITE_PERMS);
    const current = this.requireContract(id);
    this.assertTransition(current.status, 'CLOSED');
    this.ctx.branchAccess.requireBranchAuthorization(current.branchId, actor);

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
