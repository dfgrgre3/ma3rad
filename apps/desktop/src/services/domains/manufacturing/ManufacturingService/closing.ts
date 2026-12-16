import { v4 as uuidv4 } from 'uuid';
import { ManufacturingContext } from './context';
import { postLedgerEntry } from '../../../../database/repositories/ledger';
import { localDateString } from '../../../../utils/shared/date';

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
  /** No BLOCK check failed and the order is COMPLETED and not already closed. */
  canClose: boolean;
  /** At least one WARN failed: closing then requires a variance note. */
  needsVarianceNote: boolean;
  closure: OrderCloseRecord | null;
  isClosed: boolean;
}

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

  /** Pre-close validation: blocking gates + warnings, with material variance. */
  public getCloseReadiness(orderId: string): CloseReadiness {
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

    const closure = this.latestClosure(orderId);
    const isClosed = closure?.status === 'CLOSED';
    const blockFailed = checks.some((c) => c.severity === 'BLOCK' && !c.ok);
    return {
      orderId, orderNumber: order.order_number, productName: order.productName,
      orderStatus: order.status, quantity, producedQty: produced, checks, variances,
      canClose: !blockFailed && !isClosed,
      needsVarianceNote: checks.some((c) => c.severity === 'WARN' && !c.ok),
      closure, isClosed,
    };
  }

  public async closeOrder(orderId: string, input: { varianceNote?: string } = {}): Promise<CloseReadiness> {
    const actor = this.ctx.requireAny(['manufacturing.orders.execute', 'manufacturing.manage']);
    this.ctx.guardWrites();
    const readiness = this.getCloseReadiness(orderId);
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
        [id, orderId, JSON.stringify({ checks: readiness.checks, variances: readiness.variances }), note || null, actor.id, now]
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
          lines: [
            { accountCode: '5101', debit: residual, credit: 0 },
            { accountCode: '1205', debit: 0, credit: residual },
          ],
        });
      }
    });
    this.ctx.audit('PRODUCTION_ORDER_CLOSED', orderId, { varianceNote: note || null });
    return this.getCloseReadiness(orderId);
  }

  public reopenOrder(orderId: string, reason: string): CloseReadiness {
    const actor = this.ctx.requireAny(['manufacturing.manage']);
    this.ctx.guardWrites();
    this.loadOrder(orderId);
    if (!reason?.trim()) throw new Error('سبب إعادة الفتح مطلوب.');
    const latest = this.ctx.db.query<any>(
      `SELECT id, status FROM production_order_closures WHERE order_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1`,
      [orderId])[0];
    if (!latest || latest.status !== 'CLOSED') throw new Error('الأمر غير مغلق.');
    this.ctx.db.run(
      `UPDATE production_order_closures SET status = 'REOPENED', reopened_by = ?, reopened_at = ?, reopen_reason = ? WHERE id = ?`,
      [actor.id, new Date().toISOString(), reason.trim(), latest.id]);
    this.ctx.audit('PRODUCTION_ORDER_REOPENED', orderId, { reason: reason.trim() });
    return this.getCloseReadiness(orderId);
  }
}
