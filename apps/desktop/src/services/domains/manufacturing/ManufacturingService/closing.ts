import { v4 as uuidv4 } from 'uuid';
import { ManufacturingContext } from './context';
import { postLedgerEntry } from '../../../../database/repositories/ledger';
import { localDateString } from '../../../../utils/shared/date';
import { MANUFACTURING_ACTION_PERMISSIONS as MFG_PERM, MANUFACTURING_SOD as MFG_SOD } from './manufacturingPermissions';

/**
 * MES-15 — production order close review.
 *
 * "Closed" is tracked in production_order_closures (NOT in
 * production_orders.status) so the existing status lifecycle and its CHECK
 * constraint stay untouched. An order is closed while its latest closure row
 * has status = 'CLOSED'; reopening flips that row to 'REOPENED'.
 */

export type CloseCheckSeverity = 'BLOCK' | 'WARN';

export interface CloseCheck {
  key: string;
  label: string;
  severity: CloseCheckSeverity;
  ok: boolean;
  detail: string;
}

export interface CloseMaterialVariance {
  productId: string;
  productName: string;
  expectedQty: number;
  netConsumedQty: number;
  variancePct: number;
}

export interface OrderCloseRecord {
  id: string;
  status: 'CLOSED' | 'REOPENED';
  varianceNote: string | null;
  closedBy: string | null;
  closedAt: string | null;
  reopenedBy: string | null;
  reopenedAt: string | null;
  reopenReason: string | null;
  reopenRequestedBy?: string | null;
  reopenRequestedAt?: string | null;
  reopenRequestReason?: string | null;
  reopenApprovedBy?: string | null;
  reopenApprovedAt?: string | null;
}

export interface CloseReadiness {
  orderId: string;
  orderNumber: string;
  productName: string;
  orderStatus: string;
  quantity: number;
  producedQty: number;
  checks: CloseCheck[];
  variances: CloseMaterialVariance[];
  /** Actual vs standard cost for the final settlement review. */
  costSummary: CloseCostSummary;
  /** The checklist that applied to this order (configured or built-in default). */
  checklist: CloseChecklist | null;
  /** No BLOCK check failed and the order is COMPLETED and not already closed. */
  canClose: boolean;
  /** At least one WARN failed: closing then requires a variance note. */
  needsVarianceNote: boolean;
  closure: OrderCloseRecord | null;
  isClosed: boolean;
}

export interface CloseCostSummary {
  materialActual: number;
  materialStandard: number;
  materialVariance: number;
  laborActual: number;
  laborStandard: number;
  laborVariance: number;
  wipValue: number;
  actualCost: number;
  standardCost: number;
  totalVariance: number;
}

export type CloseChecklistItemKind = 'AUTO' | 'ATTEST';

export interface CloseChecklistItem {
  key: string;
  label: string;
  severity: CloseCheckSeverity;
  kind: CloseChecklistItemKind;
  required: boolean;
}

export interface CloseChecklist {
  id: string;
  name: string;
  plantType: string | null;
  productCategoryId: string | null;
  isActive: boolean;
  items: CloseChecklistItem[];
  createdAt: string;
  updatedAt: string;
}

/** Every checklist item the system can evaluate, with its default label/kind. */
export const AVAILABLE_CLOSING_CHECKS: Array<{ key: string; label: string; kind: CloseChecklistItemKind }> = [
  { key: 'materialsCustody', label: 'تسوية عهدة الخامات المصروفة/المرتجعة', kind: 'AUTO' },
  { key: 'receipt', label: 'استلام الإنتاج التام مسجّل', kind: 'AUTO' },
  { key: 'batchTrace', label: 'الدفعات المرتبطة بالأمر موجودة', kind: 'AUTO' },
  { key: 'serialTrace', label: 'الأرقام المسلسلة المطلوبة مسجلة', kind: 'AUTO' },
  { key: 'scrapSettled', label: 'الهالك وإعادة التشغيل مسوّاة', kind: 'AUTO' },
  { key: 'laborHours', label: 'ساعات العمالة مسجلة', kind: 'AUTO' },
  { key: 'machineHours', label: 'ساعات الماكينات مسجلة', kind: 'AUTO' },
  { key: 'overheadLoaded', label: 'المصاريف غير المباشرة محمّلة', kind: 'ATTEST' },
  { key: 'costReviewed', label: 'مراجعة فروق التكلفة معتمدة', kind: 'ATTEST' },
  { key: 'qualityCertificate', label: 'شهادة الجودة/الإفراج مرفقة', kind: 'ATTEST' },
];

const DEFAULT_CLOSING_CHECKLIST: CloseChecklist = {
  id: 'builtin', name: 'قائمة الإغلاق الافتراضية', plantType: null, productCategoryId: null,
  isActive: true, createdAt: '', updatedAt: '',
  items: [
    { key: 'materialsCustody', label: 'تسوية عهدة الخامات المصروفة/المرتجعة', severity: 'WARN', kind: 'AUTO', required: false },
    { key: 'receipt', label: 'استلام الإنتاج التام مسجّل', severity: 'WARN', kind: 'AUTO', required: false },
    { key: 'batchTrace', label: 'الدفعات المرتبطة بالأمر موجودة', severity: 'WARN', kind: 'AUTO', required: false },
    { key: 'scrapSettled', label: 'الهالك وإعادة التشغيل مسوّاة', severity: 'WARN', kind: 'AUTO', required: false },
    { key: 'laborHours', label: 'ساعات العمالة مسجلة', severity: 'WARN', kind: 'AUTO', required: false },
    { key: 'machineHours', label: 'ساعات الماكينات مسجلة', severity: 'WARN', kind: 'AUTO', required: false },
  ],
};

export interface CloseCandidateRow {
  orderId: string;
  orderNumber: string;
  productName: string;
  quantity: number;
  producedQty: number;
  completedAt: string | null;
  isClosed: boolean;
}

const VARIANCE_TOLERANCE_PCT = 5;

export class ProductionCloseService {
  private ctx: ManufacturingContext;

  constructor(ctx: ManufacturingContext = new ManufacturingContext()) {
    this.ctx = ctx;
  }

  private viewActor() {
    return this.ctx.requireAny(['manufacturing.view', 'manufacturing.orders.view', 'manufacturing.orders.execute']);
  }

  private loadOrder(orderId: string) {
    const actor = this.viewActor();
    const scope = this.ctx.branchAccess.sqlScope('po.branch_id', undefined, actor);
    const row = this.ctx.db.query<any>(
      `SELECT po.*, p.name AS productName FROM production_orders po
       JOIN products p ON p.id = po.product_id
       WHERE po.id = ? AND ${scope.clause}`, [orderId, ...scope.params])[0];
    if (!row) throw new Error('أمر الإنتاج غير موجود أو خارج نطاق صلاحياتك.');
    return row;
  }

  private mapClosure(r: any): OrderCloseRecord | null {
    if (!r) return null;
    return {
      id: r.id, status: r.status, varianceNote: r.variance_note ?? null,
      closedBy: r.closed_by ?? null, closedAt: r.closed_at ?? null,
      reopenedBy: r.reopened_by ?? null, reopenedAt: r.reopened_at ?? null,
      reopenReason: r.reopen_reason ?? null,
      reopenRequestedBy: r.reopen_requested_by ?? null, reopenRequestedAt: r.reopen_requested_at ?? null,
      reopenRequestReason: r.reopen_request_reason ?? null,
      reopenApprovedBy: r.reopen_approved_by ?? null, reopenApprovedAt: r.reopen_approved_at ?? null,
    };
  }

  private latestClosure(orderId: string): OrderCloseRecord | null {
    const r = this.ctx.db.query<any>(
      `SELECT * FROM production_order_closures WHERE order_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1`,
      [orderId])[0];
    return this.mapClosure(r);
  }

  /** COMPLETED production orders with their closed/open review state. */
  public getCloseCandidates(siteId?: string): CloseCandidateRow[] {
    const actor = this.viewActor();
    const scope = this.ctx.branchAccess.sqlScope('po.branch_id', undefined, actor);
    const site = this.ctx.siteScope(siteId, 'po');
    const siteClause = site ? ` AND ${site.clause}` : '';
    const rows = this.ctx.db.query<any>(
      `SELECT po.id, po.order_number, po.quantity, po.produced_qty, po.completed_at, p.name AS productName,
              (SELECT c.status FROM production_order_closures c WHERE c.order_id = po.id
               ORDER BY c.created_at DESC, c.rowid DESC LIMIT 1) AS closureStatus
       FROM production_orders po JOIN products p ON p.id = po.product_id
       WHERE po.status = 'COMPLETED' AND ${scope.clause}${siteClause}
       ORDER BY po.completed_at DESC, po.created_at DESC LIMIT 300`, [...scope.params, ...(site?.params ?? [])]);
    return rows.map((r) => ({
      orderId: r.id, orderNumber: r.order_number, productName: r.productName,
      quantity: Number(r.quantity) || 0, producedQty: Number(r.produced_qty) || 0,
      completedAt: r.completed_at ?? null, isClosed: r.closureStatus === 'CLOSED',
    }));
  }

  // ── Configurable closing checklist ─────────────────────────────────────────

  private mapChecklist(row: any): CloseChecklist {
    let items: CloseChecklistItem[] = [];
    try { items = JSON.parse(row.items_json ?? '[]'); } catch { items = []; }
    return {
      id: row.id, name: row.name, plantType: row.plant_type ?? null,
      productCategoryId: row.product_category_id ?? null,
      isActive: Number(row.is_active) === 1,
      items: Array.isArray(items) ? items : [],
      createdAt: row.created_at ?? '', updatedAt: row.updated_at ?? '',
    };
  }

  public getCloseChecklists(filter: { includeInactive?: boolean } = {}): CloseChecklist[] {
    this.viewActor();
    return this.ctx.db.query<any>(
      `SELECT * FROM manufacturing_close_checklists WHERE (? = 1 OR is_active = 1) ORDER BY is_active DESC, name`,
      [filter.includeInactive ? 1 : 0],
    ).map((row) => this.mapChecklist(row));
  }

  public saveCloseChecklist(input: {
    id?: string; name: string; plantType?: string | null; productCategoryId?: string | null;
    isActive?: boolean; items: CloseChecklistItem[];
  }): CloseChecklist {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(['manufacturing.manage']);
    const name = input.name?.trim();
    if (!name) throw new Error('اسم قائمة التحقق مطلوب.');
    if (!Array.isArray(input.items) || input.items.length === 0) throw new Error('أضف بندًا واحدًا على الأقل لقائمة التحقق.');
    const seen = new Set<string>();
    const items = input.items.map((item) => {
      const known = AVAILABLE_CLOSING_CHECKS.find((c) => c.key === item.key);
      if (!known) throw new Error(`بند تحقق غير معروف: ${item.key}`);
      if (seen.has(item.key)) throw new Error(`بند مكرر: ${known.label}`);
      seen.add(item.key);
      return {
        key: item.key, label: item.label?.trim() || known.label,
        severity: item.severity === 'BLOCK' ? 'BLOCK' as const : 'WARN' as const,
        kind: known.kind, required: Boolean(item.required),
      };
    });
    const now = new Date().toISOString();
    const id = input.id?.trim() || `clc_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    if (input.id?.trim()) {
      const existing = this.ctx.db.query<{ id: string }>('SELECT id FROM manufacturing_close_checklists WHERE id = ?', [id])[0];
      if (!existing) throw new Error('قائمة التحقق غير موجودة.');
      this.ctx.db.run(
        `UPDATE manufacturing_close_checklists SET name = ?, plant_type = ?, product_category_id = ?, is_active = ?, items_json = ?, updated_at = ? WHERE id = ?`,
        [name, input.plantType?.trim() || null, input.productCategoryId?.trim() || null, input.isActive === false ? 0 : 1, JSON.stringify(items), now, id],
      );
    } else {
      this.ctx.db.run(
        `INSERT INTO manufacturing_close_checklists (id, name, plant_type, product_category_id, is_active, items_json, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, name, input.plantType?.trim() || null, input.productCategoryId?.trim() || null, input.isActive === false ? 0 : 1, JSON.stringify(items), actor.id, now, now],
      );
    }
    this.ctx.audit(input.id ? 'تعديل قائمة تحقق الإغلاق' : 'إنشاء قائمة تحقق الإغلاق', id, { name, items: items.length });
    return this.getCloseChecklists({ includeInactive: true }).find((c) => c.id === id)!;
  }

  public deactivateCloseChecklist(id: string): void {
    this.ctx.guardWrites();
    this.ctx.requireAny(['manufacturing.manage']);
    const row = this.ctx.db.query<{ id: string }>('SELECT id FROM manufacturing_close_checklists WHERE id = ?', [id])[0];
    if (!row) throw new Error('قائمة التحقق غير موجودة.');
    this.ctx.db.run('UPDATE manufacturing_close_checklists SET is_active = 0, updated_at = ? WHERE id = ?', [new Date().toISOString(), id]);
    this.ctx.audit('تعطيل قائمة تحقق الإغلاق', id);
  }

  /** Most specific active checklist for the order, else the built-in default. */
  private resolveChecklistForOrder(order: any): CloseChecklist {
    const plantType = order.site_id
      ? this.ctx.db.query<{ plantType: string | null }>('SELECT plant_type AS plantType FROM sites WHERE id = ?', [order.site_id])[0]?.plantType ?? null
      : null;
    const categoryId = this.ctx.db.query<{ categoryId: string | null }>('SELECT category_id AS categoryId FROM products WHERE id = ?', [order.product_id])[0]?.categoryId ?? null;
    const rows = this.ctx.db.query<any>(
      `SELECT * FROM manufacturing_close_checklists WHERE is_active = 1
       ORDER BY ((plant_type IS NOT NULL) + (product_category_id IS NOT NULL)) DESC, name`,
    );
    const match = rows.find((row) =>
      (!row.plant_type || row.plant_type === plantType) && (!row.product_category_id || row.product_category_id === categoryId));
    return match ? this.mapChecklist(match) : DEFAULT_CLOSING_CHECKLIST;
  }

  /** AUTO checklist items evaluated from real data (never trusts the UI). */
  private evaluateAutoCheck(key: string, orderId: string): { ok: boolean; detail: string } {
    const db = this.ctx.db;
    const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
    switch (key) {
      case 'materialsCustody': {
        const rows = db.query<any>(
          `SELECT movement_type AS type, COALESCE(SUM(quantity), 0) AS q
           FROM production_material_movements WHERE order_id = ? GROUP BY movement_type`, [orderId]);
        if (!rows.length) {
          const q = num(db.query<any>(`SELECT COALESCE(SUM(consumed_qty - COALESCE(returned_qty, 0)), 0) AS q FROM production_order_materials WHERE order_id = ?`, [orderId])[0]?.q);
          return { ok: q <= 1e-6, detail: q <= 1e-6 ? 'لا عهدة مفتوحة' : `${q} عهدة دون تسوية` };
        }
        const issued = rows.filter((r) => ['ISSUE', 'BACKFLUSH'].includes(r.type)).reduce((t, r) => t + num(r.q), 0);
        const settled = rows.filter((r) => ['RETURN', 'DAMAGE', 'LOSS'].includes(r.type)).reduce((t, r) => t + num(r.q), 0);
        const open = Math.round((issued - settled) * 1e6) / 1e6;
        return { ok: open <= 1e-6, detail: open <= 1e-6 ? 'كل العهدة مسوّاة' : `${open} كمية عهدة غير مسوّاة/مرتجعة` };
      }
      case 'receipt':
      case 'batchTrace': {
        const n = num(db.query<any>(`SELECT COUNT(*) AS n FROM product_batches WHERE production_order_id = ?`, [orderId])[0]?.n);
        return { ok: n > 0, detail: n > 0 ? `${n} دفعة مستلمة` : 'لا استلام إنتاج مسجّل' };
      }
      case 'serialTrace': {
        const n = num(db.query<any>(`SELECT COUNT(*) AS n FROM manufacturing_serial_numbers WHERE production_order_id = ?`, [orderId])[0]?.n);
        const produced = num(db.query<any>(`SELECT produced_qty FROM production_orders WHERE id = ?`, [orderId])[0]?.produced_qty);
        return { ok: n > 0 || produced <= 0, detail: n > 0 ? `${n} رقم مسلسل` : 'لا أرقام مسلسلة مسجلة' };
      }
      case 'scrapSettled': {
        const n = num(db.query<any>(
          `SELECT COUNT(*) AS n FROM manufacturing_quality_checks
           WHERE production_order_id = ? AND quantity_rejected > 0 AND (disposition IS NULL OR disposition = '')`, [orderId])[0]?.n);
        return { ok: n === 0, detail: n === 0 ? 'لا هوالك معلقة' : `${n} فحص بهالك دون معالجة` };
      }
      case 'laborHours':
      case 'machineHours': {
        const m = num(db.query<any>(`SELECT COALESCE(SUM(actual_minutes), 0) AS m FROM production_order_operations WHERE order_id = ?`, [orderId])[0]?.m);
        return { ok: m > 0, detail: m > 0 ? `${Math.round(m)} دقيقة مسجلة` : 'لا ساعات مسجلة' };
      }
      default:
        return { ok: false, detail: 'بند غير معروف — يتطلب تأكيدًا يدويًا' };
    }
  }

  /** Actual vs standard cost (materials + labor) for the settlement review. */
  private buildCostSummary(order: any): CloseCostSummary {
    const round2 = (v: number) => Math.round(v * 100) / 100;
    const mats = this.ctx.db.query<any>(
      `SELECT m.planned_qty, m.consumed_qty, COALESCE(m.returned_qty, 0) AS returned_qty, COALESCE(p.cost_price, 0) / 100.0 AS unitCost
       FROM production_order_materials m JOIN products p ON p.id = m.product_id WHERE m.order_id = ?`, [order.id]);
    const materialActual = round2(mats.reduce((t, m) => t + (Number(m.consumed_qty) - Number(m.returned_qty)) * Number(m.unitCost), 0));
    const materialStandard = round2(mats.reduce((t, m) => t + Number(m.planned_qty) * Number(m.unitCost), 0));
    const ops = this.ctx.db.query<any>(
      `SELECT op.planned_minutes, op.actual_minutes, COALESCE(wc.cost_per_hour, 0) / 100.0 AS rate
       FROM production_order_operations op LEFT JOIN work_centers wc ON wc.id = op.work_center_id WHERE op.order_id = ?`, [order.id]);
    const laborActual = round2(ops.reduce((t, o) => t + (Number(o.actual_minutes) / 60) * Number(o.rate), 0));
    const laborStandard = round2(ops.reduce((t, o) => t + (Number(o.planned_minutes) / 60) * Number(o.rate), 0));
    const actualCost = round2(materialActual + laborActual);
    const standardCost = round2(materialStandard + laborStandard);
    return {
      materialActual, materialStandard, materialVariance: round2(materialActual - materialStandard),
      laborActual, laborStandard, laborVariance: round2(laborActual - laborStandard),
      wipValue: actualCost, actualCost, standardCost, totalVariance: round2(actualCost - standardCost),
    };
  }

  /** Pre-close validation: blocking gates + warnings, with material variance. */
  public getCloseReadiness(orderId: string, attestations: string[] = []): CloseReadiness {
    const order = this.loadOrder(orderId);
    const db = this.ctx.db;
    const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
    const quantity = num(order.quantity);
    const produced = num(order.produced_qty);
    const checks: CloseCheck[] = [];
    const push = (key: string, label: string, severity: CloseCheckSeverity, ok: boolean, detail: string) =>
      checks.push({ key, label, severity, ok, detail });

    push('status', 'الأمر مكتمل', 'BLOCK', order.status === 'COMPLETED',
      order.status === 'COMPLETED' ? 'مكتمل' : `الحالة الحالية: ${order.status}`);

    const openOps = num(db.query<any>(
      `SELECT COUNT(*) AS n FROM production_order_operations WHERE order_id = ? AND status IN ('PENDING','IN_PROGRESS')`,
      [orderId])[0]?.n);
    push('operations', 'كل العمليات منتهية أو متخطاة', 'BLOCK', openOps === 0,
      openOps === 0 ? 'لا توجد عمليات مفتوحة' : `${openOps} عملية مفتوحة`);

    const held = num(db.query<any>(
      `SELECT COALESCE(SUM(quantity_m2), 0) AS q FROM production_qc_holds WHERE production_order_id = ? AND status = 'HELD'`,
      [orderId])[0]?.q);
    push('qcHold', 'لا كميات محجوزة للجودة', 'BLOCK', held === 0,
      held === 0 ? 'لا حجز' : `${held} محجوزة بانتظار الفحص النهائي`);

    const pendingQc = num(db.query<any>(
      `SELECT COUNT(*) AS n FROM manufacturing_quality_checks WHERE production_order_id = ? AND result = 'PENDING'`,
      [orderId])[0]?.n);
    push('qcChecks', 'لا فحوص جودة معلقة', 'BLOCK', pendingQc === 0,
      pendingQc === 0 ? 'لا فحوص معلقة' : `${pendingQc} فحص بانتظار النتيجة`);

    const openRework = num(db.query<any>(
      `SELECT COUNT(*) AS n FROM production_orders WHERE rework_of_order_id = ? AND status NOT IN ('COMPLETED','CANCELLED')`,
      [orderId])[0]?.n);
    push('rework', 'لا أوامر إعادة تشغيل مفتوحة', 'BLOCK', openRework === 0,
      openRework === 0 ? 'لا أوامر مفتوحة' : `${openRework} أمر إعادة تشغيل مفتوح`);

    const openDowntime = num(db.query<any>(
      `SELECT COUNT(*) AS n FROM manufacturing_downtime WHERE production_order_id = ? AND started_at IS NOT NULL AND ended_at IS NULL`,
      [orderId])[0]?.n);
    push('downtime', 'لا توقفات مفتوحة', 'BLOCK', openDowntime === 0,
      openDowntime === 0 ? 'لا توقفات' : `${openDowntime} توقف لم يُنهَ`);

    const shortage = num(db.query<any>(
      `SELECT COUNT(*) AS n FROM production_order_materials WHERE order_id = ? AND status = 'SHORTAGE'`,
      [orderId])[0]?.n);
    push('shortage', 'لا مواد بحالة نقص', 'BLOCK', shortage === 0,
      shortage === 0 ? 'لا نقص' : `${shortage} مادة بحالة نقص`);

    const shortfall = quantity > 0 && produced < quantity - 1e-6;
    push('output', 'الناتج يغطي الكمية المخططة', 'WARN', !shortfall,
      `المنتَج ${produced} من ${quantity}`);

    const ratio = quantity > 0 && produced > 0 ? produced / quantity : 1;
    const mats = db.query<any>(
      `SELECT m.product_id, m.planned_qty, m.consumed_qty, COALESCE(m.returned_qty, 0) AS returned_qty, p.name AS productName
       FROM production_order_materials m JOIN products p ON p.id = m.product_id
       WHERE m.order_id = ?`, [orderId]);
    const variances: CloseMaterialVariance[] = mats.map((m) => {
      const expected = num(m.planned_qty) * ratio;
      const net = num(m.consumed_qty) - num(m.returned_qty);
      const pct = expected > 0 ? ((net - expected) / expected) * 100 : (net > 0 ? 100 : 0);
      return {
        productId: m.product_id, productName: m.productName,
        expectedQty: Math.round(expected * 1000) / 1000, netConsumedQty: Math.round(net * 1000) / 1000,
        variancePct: Math.round(pct * 10) / 10,
      };
    });
    const outOfTol = variances.filter((v) => Math.abs(v.variancePct) > VARIANCE_TOLERANCE_PCT);
    push('variance', `انحراف الاستهلاك ضمن ±${VARIANCE_TOLERANCE_PCT}%`, 'WARN', outOfTol.length === 0,
      outOfTol.length === 0 ? 'ضمن الحدود' : `${outOfTol.length} مادة خارج الحد`);

    // Configurable checklist: the most specific active checklist for this
    // plant type / product category (or the built-in default).
    const checklist = this.resolveChecklistForOrder(order);
    for (const item of checklist.items) {
      const severity: CloseCheckSeverity = item.required ? (item.severity ?? 'BLOCK') : 'WARN';
      if (item.kind === 'ATTEST') {
        const ok = attestations.includes(item.key);
        push(`cl:${item.key}`, item.label, severity, ok, ok ? 'مؤكَّد من المراجع' : 'يتطلب تأكيدًا صريحًا عند الإغلاق');
      } else {
        const result = this.evaluateAutoCheck(item.key, orderId);
        push(`cl:${item.key}`, item.label, severity, result.ok, result.detail);
      }
    }

    const costSummary = this.buildCostSummary(order);
    const closure = this.latestClosure(orderId);
    const isClosed = closure?.status === 'CLOSED';
    const blockFailed = checks.some((c) => c.severity === 'BLOCK' && !c.ok);
    return {
      orderId, orderNumber: order.order_number, productName: order.productName,
      orderStatus: order.status, quantity, producedQty: produced, checks, variances,
      costSummary, checklist,
      canClose: !blockFailed && !isClosed,
      needsVarianceNote: checks.some((c) => c.severity === 'WARN' && !c.ok),
      closure, isClosed,
    };
  }

  public async closeOrder(orderId: string, input: { varianceNote?: string; attestations?: string[] } = {}): Promise<CloseReadiness> {
    const actor = this.ctx.requireAction(MFG_PERM.close);
    this.ctx.guardWrites();
    const readiness = this.getCloseReadiness(orderId, input.attestations ?? []);
    if (readiness.isClosed) throw new Error('الأمر مغلق بالفعل.');
    const failed = readiness.checks.filter((c) => c.severity === 'BLOCK' && !c.ok);
    if (failed.length > 0) {
      throw new Error(`لا يمكن الإغلاق قبل معالجة: ${failed.map((c) => c.label).join('، ')}`);
    }
    const note = input.varianceNote?.trim() || '';
    if (readiness.needsVarianceNote && !note) {
      throw new Error('توجد فروقات (ناتج أو استهلاك)؛ اكتب مبرر الفروقات لاعتماد الإغلاق.');
    }
    const id = `poc_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    const now = new Date().toISOString();
    const orderRow = this.loadOrder(orderId);
    await this.ctx.db.executeDurableTransaction(async (db) => {
      db.run(
        `INSERT INTO production_order_closures (id, order_id, status, checks_json, variance_note, closed_by, closed_at)
         VALUES (?, ?, 'CLOSED', ?, ?, ?, ?)`,
        [id, orderId, JSON.stringify({ checks: readiness.checks, variances: readiness.variances, checklistId: readiness.checklist?.id ?? null, attestations: input.attestations ?? [], costSummary: readiness.costSummary }), note || null, actor.id, now]
      );

      // Settle residual WIP (1205) to production cost (5101) on close. The
      // balance is derived from the ledger itself — material issues, receipts,
      // scrap/rework postings AND prior PRODUCTION_CLOSE settlements (so a
      // reopen→re-close cycle nets to zero instead of double-posting).
      const residual = Number(db.query<{ residual: number }>(
        `SELECT COALESCE(SUM(jel.debit - jel.credit), 0) / 100.0 AS residual
         FROM journal_entry_lines jel
         JOIN journal_entries je ON je.id = jel.entry_id
         JOIN chart_of_accounts coa ON coa.id = jel.account_id
         WHERE coa.code = '1205' AND je.is_posted = 1 AND (
           (je.reference_type IN ('PRODUCTION_ISSUE', 'PRODUCTION_RECEIPT')
             AND je.reference_id IN (
               SELECT id FROM inventory_transactions
               WHERE reference_type = 'PRODUCTION_ORDER' AND reference_id = ?))
           OR (je.reference_type = 'QUALITY_SCRAP'
             AND je.reference_id IN (
               SELECT id FROM manufacturing_quality_checks WHERE production_order_id = ?))
           OR (je.reference_type = 'QUALITY_REWORK'
             AND je.reference_id IN (
               SELECT id || ':REWORK' FROM manufacturing_quality_checks WHERE production_order_id = ?))
           OR (je.reference_type = 'PRODUCTION_MATERIAL_RETURN'
             AND je.reference_id IN (
               SELECT id FROM inventory_transactions
               WHERE reference_type = 'PRODUCTION_MATERIAL_RETURN' AND reference_id = ?))
           OR (je.reference_type = 'PRODUCTION_CLOSE'
             AND je.reference_id IN (
               SELECT id FROM production_order_closures WHERE order_id = ?))
         )`,
        [orderId, orderId, orderId, orderId, orderId]
      )[0]?.residual || 0);
      if (residual > 0.004) {
        postLedgerEntry(db.getDatabase(), {
          date: localDateString(),
          description: `تسوية أعمال تحت التنفيذ عند إقفال أمر إنتاج ${readiness.orderNumber}`,
          referenceType: 'PRODUCTION_CLOSE',
          referenceId: id,
          createdBy: actor.id,
          branchId: orderRow.branch_id ?? orderRow.branchId ?? null,
          companyId: orderRow.company_id ?? orderRow.companyId ?? undefined,
          accountMappingScope: this.ctx.db.query<{ siteId: string | null; productCategoryId: string | null }>(
            `SELECT po.site_id AS siteId, p.category_id AS productCategoryId
             FROM production_orders po JOIN products p ON p.id = po.product_id WHERE po.id = ?`,
            [orderId]
          )[0],
          lines: [
            { accountCode: '5101', debit: residual, credit: 0 },
            { accountCode: '1205', debit: 0, credit: residual },
          ],
        });
      }
    });
    this.ctx.audit('PRODUCTION_ORDER_CLOSED', orderId, { varianceNote: note || null }, {
      entityType: 'PRODUCTION_ORDER',
      siteId: orderRow.site_id ?? null,
      before: { closureStatus: 'OPEN' },
      after: { closureStatus: 'CLOSED', closureId: id },
      reason: note || undefined,
    });
    return this.getCloseReadiness(orderId);
  }

  public reopenOrder(orderId: string, reason: string): CloseReadiness {
    const actor = this.ctx.requireAction(MFG_PERM.reopen);
    this.ctx.guardWrites();
    this.loadOrder(orderId);
    if (!reason?.trim()) throw new Error('سبب إعادة الفتح مطلوب.');
    const latest = this.ctx.db.query<any>(
      `SELECT id, status, closed_by AS closedBy FROM production_order_closures WHERE order_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1`,
      [orderId])[0];
    if (!latest || latest.status !== 'CLOSED') throw new Error('الأمر غير مغلق.');
    this.ctx.enforceSod({
      recordType: MFG_SOD.orderReopen.recordType,
      recordId: orderId,
      duty: MFG_SOD.orderReopen.duty,
      priors: [{ duty: MFG_SOD.orderClose.duty, userId: latest.closedBy }],
      overrideReason: reason.trim(),
    });
    this.ctx.db.run(
      `UPDATE production_order_closures SET status = 'REOPENED', reopened_by = ?, reopened_at = ?, reopen_reason = ? WHERE id = ?`,
      [actor.id, new Date().toISOString(), reason.trim(), latest.id]);
    this.ctx.audit('PRODUCTION_ORDER_REOPENED', orderId, { reason: reason.trim() }, {
      entityType: 'PRODUCTION_ORDER',
      before: { closureStatus: 'CLOSED', closureId: latest.id },
      after: { closureStatus: 'REOPENED' },
      reason: reason.trim(),
      approvalReference: `REOPEN:${latest.id}`,
    });
    return this.getCloseReadiness(orderId);
  }

  // ── Two-person reopen approval ────────────────────────────────────────────

  /** Step 1: a manager requests reopening with a reason (nothing changes yet). */
  public requestReopenOrder(orderId: string, reason: string): CloseReadiness {
    const actor = this.ctx.requireAction(MFG_PERM.reopen);
    this.ctx.guardWrites();
    this.loadOrder(orderId);
    const text = reason?.trim();
    if (!text) throw new Error('سبب إعادة الفتح مطلوب.');
    const latest = this.ctx.db.query<any>(
      `SELECT * FROM production_order_closures WHERE order_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1`, [orderId],
    )[0];
    if (!latest || latest.status !== 'CLOSED') throw new Error('الأمر غير مغلق.');
    if (latest.reopen_requested_at && latest.status === 'CLOSED') {
      throw new Error('يوجد طلب إعادة فتح معلق بالفعل — يلزم اعتماده أو رفضه.');
    }
    this.ctx.db.run(
      `UPDATE production_order_closures SET reopen_requested_by = ?, reopen_requested_at = ?, reopen_request_reason = ? WHERE id = ?`,
      [actor.id, new Date().toISOString(), text, latest.id],
    );
    this.ctx.audit('PRODUCTION_ORDER_REOPEN_REQUESTED', orderId, { reason: text });
    return this.getCloseReadiness(orderId);
  }

  /** Step 2: a DIFFERENT user with the reopen permission approves the request. */
  public approveReopenOrder(orderId: string, note?: string): CloseReadiness {
    const actor = this.ctx.requireAction(MFG_PERM.reopen);
    this.ctx.guardWrites();
    this.loadOrder(orderId);
    const latest = this.ctx.db.query<any>(
      `SELECT * FROM production_order_closures WHERE order_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1`, [orderId],
    )[0];
    if (!latest || latest.status !== 'CLOSED') throw new Error('الأمر غير مغلق.');
    if (!latest.reopen_requested_at) throw new Error('لا يوجد طلب إعادة فتح معلق.');
    if (latest.reopen_requested_by && latest.reopen_requested_by === actor.id) {
      throw new Error('لا يجوز أن يعتمد طلب إعادة الفتح نفس من قدّمه — يلزم مستخدم آخر (فصل واجبات).');
    }
    const now = new Date().toISOString();
    const reason = [latest.reopen_request_reason, note?.trim()].filter(Boolean).join(' · ');
    this.ctx.db.run(
      `UPDATE production_order_closures
       SET status = 'REOPENED', reopened_by = ?, reopened_at = ?, reopen_reason = ?,
           reopen_approved_by = ?, reopen_approved_at = ?
       WHERE id = ?`,
      [actor.id, now, reason || 'إعادة فتح معتمدة', actor.id, now, latest.id],
    );
    this.ctx.audit('PRODUCTION_ORDER_REOPENED', orderId, {
      requestedBy: latest.reopen_requested_by, approvedBy: actor.id, reason: reason || null,
    });
    return this.getCloseReadiness(orderId);
  }

  // ── Persisted official closure report ────────────────────────────────────

  /** Stores the official closure report payload once per closure (hash-sealed). */
  public saveClosureReport(orderId: string, payloadHtml?: string): { id: string; createdAt: string; contentHash: string } {
    const actor = this.ctx.requireAny(['manufacturing.orders.execute', 'manufacturing.manage']);
    this.ctx.guardWrites();
    const readiness = this.getCloseReadiness(orderId);
    const closure = readiness.closure;
    if (!closure || closure.status !== 'CLOSED') throw new Error('لا يمكن حفظ تقرير رسمي قبل الإغلاق.');
    const existing = this.ctx.db.query<{ id: string; createdAt: string; contentHash: string }>(
      `SELECT id, created_at AS createdAt, content_hash AS contentHash FROM production_closure_reports WHERE closure_id = ?`, [closure.id],
    )[0];
    if (existing) return existing;
    const payload = JSON.stringify({
      orderId, orderNumber: readiness.orderNumber, productName: readiness.productName,
      closure, checks: readiness.checks, variances: readiness.variances,
      costSummary: readiness.costSummary, checklist: readiness.checklist,
      generatedAt: new Date().toISOString(), generatedBy: actor.id, html: payloadHtml ?? null,
    });
    let hash = 0x811c9dc5;
    for (let i = 0; i < payload.length; i += 1) { hash ^= payload.charCodeAt(i); hash = Math.imul(hash, 0x01000193) >>> 0; }
    const contentHash = hash.toString(16);
    const id = `pcr_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    const now = new Date().toISOString();
    this.ctx.db.run(
      `INSERT INTO production_closure_reports (id, closure_id, order_id, payload_json, content_hash, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [id, closure.id, orderId, payload, contentHash, actor.id, now],
    );
    this.ctx.audit('PRODUCTION_CLOSURE_REPORT_SAVED', orderId, { closureId: closure.id, contentHash });
    return { id, createdAt: now, contentHash };
  }

  public getClosureReports(orderId: string): Array<{ id: string; contentHash: string; createdAt: string; createdBy: string | null }> {
    this.viewActor();
    return this.ctx.db.query<any>(
      `SELECT id, content_hash AS contentHash, created_at AS createdAt, created_by AS createdBy
       FROM production_closure_reports WHERE order_id = ? ORDER BY created_at DESC`, [orderId],
    );
  }
}
