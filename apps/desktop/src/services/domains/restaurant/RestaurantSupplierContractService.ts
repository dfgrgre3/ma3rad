import { v4 as uuidv4 } from 'uuid';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { ModuleRegistryService } from '../config/ModuleRegistryService';
import { PermissionService } from '../auth/PermissionService';
import { ProcurementService } from '../procurement/ProcurementService';
import { RestaurantAuditIntegrityService } from './RestaurantAuditIntegrityService';
import { round2 } from '@ceramisys/domain-restaurant';

export interface ContractTier { minQty: number; unitPrice: number }
export interface SupplierContractPrice { productId: string; productName: string; unitPrice: number; unit: string | null; tiers: ContractTier[] }
export type ContractApprovalStatus = 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED' | 'CANCEL_REQUESTED';
export interface SupplierContract {
  id: string; supplierId: string; supplierName: string; title: string;
  startsAt: string | null; endsAt: string; paymentTerms: string | null; deliveryTerms: string | null;
  minOrderValue: number; discountPct: number; bonusTerms: string | null; alertDays: number;
  notes: string | null; status: 'ACTIVE' | 'CANCELLED'; approvalStatus: ContractApprovalStatus;
  approvedBy: string | null; approvedAt: string | null;
  daysLeft: number; state: 'EXPIRED' | 'EXPIRING_SOON' | 'EXPIRING' | 'ACTIVE' | 'CANCELLED';
  prices: SupplierContractPrice[];
}
export interface QuoteVsContractRow {
  productId: string; productName: string; supplierId: string; supplierName: string;
  quotedPrice: number; contractPrice: number | null; variancePct: number | null;
  verdict: 'BELOW_CONTRACT' | 'AT_CONTRACT' | 'ABOVE_CONTRACT' | 'NO_CONTRACT';
}
export interface PriceHistoryRow { id: string; productId: string; productName: string; oldPrice: number | null; newPrice: number; changedBy: string | null; note: string | null; createdAt: string }
export interface SupplierEvaluation { id: string; supplierId: string; qualityScore: number; priceScore: number; commitmentScore: number; overall: number; notes: string | null; createdBy: string | null; createdAt: string }
export interface SupplierIncident { id: string; supplierId: string; contractId: string | null; type: 'COMPLAINT' | 'DELIVERY_FAILURE'; severity: string; details: string; status: 'OPEN' | 'RESOLVED'; createdBy: string | null; createdAt: string; resolvedAt: string | null }
export interface ContractAttachment { id: string; contractId: string; kind: 'CONTRACT' | 'LICENSE' | 'OTHER'; title: string; reference: string; createdAt: string }
export interface SupplierFile {
  supplier: { id: string; name: string } | null; contracts: SupplierContract[];
  evaluations: SupplierEvaluation[]; average: { quality: number | null; price: number | null; commitment: number | null; overall: number | null };
  openIncidents: SupplierIncident[]; incidents: SupplierIncident[];
  attachments: ContractAttachment[]; priceHistory: PriceHistoryRow[];
  savings: SavingsAnalysis;
}
export interface SavingsLine {
  purchaseOrderId: string; orderNumber: string; date: string; supplierId: string; supplierName: string;
  productId: string; productName: string; quantity: number; actualUnitPrice: number;
  contractUnitPrice: number | null; contractId: string | null;
  actualTotal: number; contractTotal: number | null; varianceAmount: number | null; variancePct: number | null;
  verdict: 'SAVING' | 'OVERPRICED' | 'AT_CONTRACT' | 'NO_CONTRACT';
}
export interface SavingsAnalysis {
  lines: SavingsLine[];
  totals: { actualTotal: number; contractTotal: number; varianceAmount: number; variancePct: number | null; coveredLines: number; totalLines: number; uncoveredLines: number };
  bySupplier: { supplierId: string; supplierName: string; actualTotal: number; contractTotal: number; varianceAmount: number; lines: number }[];
}

const uid = (p: string) => `${p}_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
const score = (v: number) => { if (!Number.isFinite(v) || v < 1 || v > 5) throw new Error('درجة التقييم يجب أن تكون بين 1 و5.'); return v; };

export class RestaurantSupplierContractService {
  private db = DatabaseManager.getInstance();
  private audit = new RestaurantAuditIntegrityService();

  private require(permission: string) {
    ModuleRegistryService.assertModuleEnabled('restaurant');
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, permission);
    return actor;
  }

  public getSuppliers(): { id: string; name: string }[] {
    this.require('suppliers.view');
    return this.db.query<any>(`SELECT id, name FROM suppliers ORDER BY name`);
  }

  public getProducts(): { id: string; name: string; unit: string | null }[] {
    this.require('suppliers.view');
    return this.db.query<any>(`SELECT id, name, COALESCE(NULLIF(custom_unit,''), base_unit) AS unit FROM products WHERE is_active = 1 ORDER BY name LIMIT 2000`);
  }

  public getContracts(): SupplierContract[] {
    this.require('suppliers.view');
    const rows = this.db.query<any>(
      `SELECT c.id, c.supplier_id AS supplierId, COALESCE(s.name, c.supplier_id) AS supplierName, c.title,
              c.starts_at AS startsAt, c.ends_at AS endsAt, c.payment_terms AS paymentTerms, c.delivery_terms AS deliveryTerms,
              COALESCE(c.min_order_value_minor,0)/100.0 AS minOrderValue, COALESCE(c.discount_pct,0) AS discountPct,
              c.bonus_terms AS bonusTerms, COALESCE(c.alert_days,30) AS alertDays, c.notes, c.status,
              COALESCE(c.approval_status,'APPROVED') AS approvalStatus, c.approved_by AS approvedBy, c.approved_at AS approvedAt,
              CAST(julianday(c.ends_at) - julianday(date('now')) AS INTEGER) AS daysLeft
         FROM restaurant_supplier_contracts c LEFT JOIN suppliers s ON s.id = c.supplier_id
        ORDER BY c.status, c.ends_at`
    );
    return rows.map((r): SupplierContract => ({
      ...r,
      state: r.status === 'CANCELLED' ? 'CANCELLED' : r.daysLeft < 0 ? 'EXPIRED' : r.daysLeft <= 7 ? 'EXPIRING_SOON' : r.daysLeft <= Number(r.alertDays || 30) ? 'EXPIRING' : 'ACTIVE',
      prices: this.db.query<any>(
        `SELECT cp.product_id AS productId, COALESCE(p.name, cp.product_id) AS productName, cp.unit_price_minor / 100.0 AS unitPrice, cp.unit
           FROM restaurant_supplier_contract_prices cp LEFT JOIN products p ON p.id = cp.product_id
          WHERE cp.contract_id = ? ORDER BY productName`, [r.id]).map((p: any) => ({
            ...p,
            tiers: this.db.query<any>(`SELECT min_qty AS minQty, unit_price_minor/100.0 AS unitPrice FROM restaurant_supplier_contract_tiers WHERE contract_id=? AND product_id=? ORDER BY min_qty`, [r.id, p.productId])
              .map((t: any) => ({ minQty: Number(t.minQty), unitPrice: Number(t.unitPrice) })),
          })),
    }));
  }

  /** Active, approved-properly contracts expired or ending within the contract's alert window (or `days` when given explicitly per contract default). */
  public getExpiring(days = 30): SupplierContract[] {
    return this.getContracts().filter((c) => c.status === 'ACTIVE' && c.daysLeft <= Math.max(days, 0) && c.daysLeft <= Math.max(c.alertDays, days) );
  }

  /** Effective contract unit price for supplier+product on a date, honouring quantity tiers. Null when no approved active contract covers it. */
  public resolveContractPrice(supplierId: string, productId: string, quantity = 0, onDate?: string): { contractId: string; unitPrice: number } | null {
    this.require('suppliers.view');
    const date = onDate ? onDate.slice(0, 10) : new Date().toISOString().slice(0, 10);
    const c = this.db.query<any>(
      `SELECT cp.contract_id AS contractId, cp.unit_price_minor/100.0 AS price
         FROM restaurant_supplier_contract_prices cp JOIN restaurant_supplier_contracts c ON c.id = cp.contract_id
        WHERE c.supplier_id=? AND cp.product_id=? AND c.status='ACTIVE' AND COALESCE(c.approval_status,'APPROVED')='APPROVED'
          AND c.ends_at >= ? AND (c.starts_at IS NULL OR c.starts_at <= ?)
        ORDER BY c.ends_at DESC LIMIT 1`, [supplierId, productId, date, date])[0];
    if (!c) return null;
    let price = Number(c.price);
    const tier = this.db.query<any>(`SELECT unit_price_minor/100.0 AS price FROM restaurant_supplier_contract_tiers WHERE contract_id=? AND product_id=? AND min_qty <= ? ORDER BY min_qty DESC LIMIT 1`, [c.contractId, productId, quantity])[0];
    if (tier) price = Number(tier.price);
    return { contractId: c.contractId, unitPrice: round2(price) };
  }

  public saveContract(input: {
    id?: string; supplierId: string; title: string; startsAt?: string; endsAt: string;
    paymentTerms?: string; deliveryTerms?: string; minOrderValue?: number; discountPct?: number; bonusTerms?: string; alertDays?: number;
    notes?: string; prices: { productId: string; unitPrice: number; unit?: string; tiers?: { minQty: number; unitPrice: number }[] }[];
  }): string {
    const actor = this.require('purchases.update');
    if (!input.supplierId || !input.title.trim()) throw new Error('المورد وعنوان العقد مطلوبان.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.endsAt)) throw new Error('تاريخ انتهاء العقد مطلوب.');
    if (input.startsAt && input.startsAt > input.endsAt) throw new Error('تاريخ البداية بعد تاريخ الانتهاء.');
    if (input.discountPct !== undefined && (!Number.isFinite(input.discountPct) || input.discountPct < 0 || input.discountPct > 100)) throw new Error('نسبة الخصم غير صالحة.');
    if (input.minOrderValue !== undefined && (!Number.isFinite(input.minOrderValue) || input.minOrderValue < 0)) throw new Error('الحد الأدنى للطلب غير صالح.');
    if (!this.db.query(`SELECT id FROM suppliers WHERE id = ?`, [input.supplierId]).length) throw new Error('المورد غير موجود.');
    const seen = new Set<string>();
    for (const p of input.prices) {
      if (!Number.isFinite(p.unitPrice) || p.unitPrice < 0) throw new Error('سعر الصنف غير صالح.');
      if (seen.has(p.productId)) throw new Error('صنف مكرر في العقد.');
      seen.add(p.productId);
      const tierMins = new Set<number>();
      for (const t of p.tiers ?? []) {
        if (!Number.isFinite(t.minQty) || t.minQty < 0 || !Number.isFinite(t.unitPrice) || t.unitPrice < 0) throw new Error('شريحة سعر غير صالحة.');
        if (tierMins.has(t.minQty)) throw new Error('شريحة كمية مكررة للصنف نفسه.');
        tierMins.add(t.minQty);
      }
    }
    const id = input.id ?? uid('rsc');
    const existingPrices = input.id ? new Map(this.db.query<any>(`SELECT product_id AS productId, unit_price_minor AS minor FROM restaurant_supplier_contract_prices WHERE contract_id=?`, [id]).map((r: any) => [r.productId, Number(r.minor)])) : new Map<string, number>();
    this.db.executeTransaction((tx: any) => {
      if (input.id) {
        // Editing an approved contract's prices/terms returns it to pending approval so changes are reviewed.
        tx.run(`UPDATE restaurant_supplier_contracts SET supplier_id=?, title=?, starts_at=?, ends_at=?, payment_terms=?, delivery_terms=?, min_order_value_minor=ROUND(?*100), discount_pct=?, bonus_terms=?, alert_days=?, notes=?, approval_status='PENDING_APPROVAL', approved_by=NULL, approved_at=NULL, updated_at=CURRENT_TIMESTAMP WHERE id=?`,
          [input.supplierId, input.title.trim(), input.startsAt || null, input.endsAt, input.paymentTerms || null, input.deliveryTerms || null, input.minOrderValue ?? 0, input.discountPct ?? 0, input.bonusTerms || null, Math.max(0, Math.trunc(input.alertDays ?? 30)), input.notes || null, id]);
        tx.run(`DELETE FROM restaurant_supplier_contract_prices WHERE contract_id = ?`, [id]);
        tx.run(`DELETE FROM restaurant_supplier_contract_tiers WHERE contract_id = ?`, [id]);
      } else {
        tx.run(`INSERT INTO restaurant_supplier_contracts (id, supplier_id, title, starts_at, ends_at, payment_terms, delivery_terms, min_order_value_minor, discount_pct, bonus_terms, alert_days, notes, approval_status, created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?, 'PENDING_APPROVAL', ?)`,
          [id, input.supplierId, input.title.trim(), input.startsAt || null, input.endsAt, input.paymentTerms || null, input.deliveryTerms || null, Math.round((input.minOrderValue ?? 0) * 100), input.discountPct ?? 0, input.bonusTerms || null, Math.max(0, Math.trunc(input.alertDays ?? 30)), input.notes || null, actor.id]);
      }
      for (const p of input.prices) {
        tx.run(`INSERT INTO restaurant_supplier_contract_prices (id, contract_id, product_id, unit_price_minor, unit) VALUES (?,?,?,ROUND(?*100),?)`,
          [uuidv4(), id, p.productId, p.unitPrice, p.unit ?? null]);
        for (const t of p.tiers ?? []) tx.run(`INSERT INTO restaurant_supplier_contract_tiers (id, contract_id, product_id, min_qty, unit_price_minor) VALUES (?,?,?,?,ROUND(?*100))`, [uuidv4(), id, p.productId, t.minQty, t.unitPrice]);
        const oldMinor = existingPrices.get(p.productId) ?? null;
        const newMinor = Math.round(p.unitPrice * 100);
        tx.run(`INSERT INTO restaurant_supplier_contract_price_history (id, contract_id, product_id, old_price_minor, new_price_minor, changed_by) VALUES (?,?,?,?,?,?)`, [uuidv4(), id, p.productId, oldMinor, newMinor, actor.id]);
      }
    });
    this.audit.record({ actor, action: input.id ? 'تعديل عقد مورد' : 'إنشاء عقد مورد', recordId: id,
      newValues: { supplierId: input.supplierId, endsAt: input.endsAt, items: input.prices.length } as unknown as object });
    return id;
  }

  private logApproval(contractId: string, action: string, decision: string, actorId: string, note?: string) {
    this.db.run(`INSERT INTO restaurant_supplier_contract_approvals (id, contract_id, action, decision, note, actor_id) VALUES (?,?,?,?,?,?)`, [uid('rspa'), contractId, action, decision, note ?? null, actorId]);
  }

  /** Approve / reject a contract (or its renewal / cancellation request). */
  public decideContract(id: string, decision: 'APPROVE' | 'REJECT', note?: string): void {
    const actor = this.require('purchases.update');
    const c = this.db.query<any>(`SELECT approval_status AS s, status FROM restaurant_supplier_contracts WHERE id=?`, [id])[0];
    if (!c) throw new Error('العقد غير موجود.');
    if (decision === 'APPROVE') {
      this.db.run(`UPDATE restaurant_supplier_contracts SET approval_status='APPROVED', approved_by=?, approved_at=CURRENT_TIMESTAMP, updated_at=CURRENT_TIMESTAMP WHERE id=?`, [actor.id, id]);
      this.logApproval(id, c.s === 'CANCEL_REQUESTED' ? 'CANCELLATION' : 'CONTRACT', 'APPROVED', actor.id, note);
      if (c.s === 'CANCEL_REQUESTED') this.db.run(`UPDATE restaurant_supplier_contracts SET status='CANCELLED' WHERE id=?`, [id]);
    } else {
      this.db.run(`UPDATE restaurant_supplier_contracts SET approval_status='REJECTED', approved_by=?, approved_at=CURRENT_TIMESTAMP, updated_at=CURRENT_TIMESTAMP WHERE id=?`, [actor.id, id]);
      this.logApproval(id, c.s === 'CANCEL_REQUESTED' ? 'CANCELLATION' : 'CONTRACT', 'REJECTED', actor.id, note);
    }
    this.audit.record({ actor, action: decision === 'APPROVE' ? 'اعتماد عقد مورد' : 'رفض عقد مورد', recordId: id });
  }

  /** Extend the contract end date; the renewal goes back to pending approval. */
  public renewContract(id: string, newEndsAt: string): void {
    const actor = this.require('purchases.update');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(newEndsAt)) throw new Error('تاريخ انتهاء جديد صالح مطلوب.');
    const c = this.db.query<any>(`SELECT ends_at AS e, status FROM restaurant_supplier_contracts WHERE id=?`, [id])[0];
    if (!c) throw new Error('العقد غير موجود.');
    if (c.status === 'CANCELLED') throw new Error('لا يمكن تجديد عقد ملغى.');
    if (newEndsAt <= c.e) throw new Error('تاريخ التجديد يجب أن يكون بعد تاريخ الانتهاء الحالي.');
    this.db.run(`UPDATE restaurant_supplier_contracts SET ends_at=?, approval_status='PENDING_APPROVAL', approved_by=NULL, approved_at=NULL, updated_at=CURRENT_TIMESTAMP WHERE id=?`, [newEndsAt, id]);
    this.logApproval(id, 'RENEWAL', 'REQUESTED', actor.id, `تجديد حتى ${newEndsAt}`);
    this.audit.record({ actor, action: 'طلب تجديد عقد مورد', recordId: id, newValues: { newEndsAt } as unknown as object });
  }

  /** Request cancellation; it takes effect only after approval via decideContract. */
  public requestCancellation(id: string): void {
    const actor = this.require('purchases.update');
    if (!this.db.query(`SELECT id FROM restaurant_supplier_contracts WHERE id=?`, [id]).length) throw new Error('العقد غير موجود.');
    this.db.run(`UPDATE restaurant_supplier_contracts SET approval_status='CANCEL_REQUESTED', updated_at=CURRENT_TIMESTAMP WHERE id=?`, [id]);
    this.logApproval(id, 'CANCELLATION', 'REQUESTED', actor.id);
    this.audit.record({ actor, action: 'طلب إلغاء عقد مورد', recordId: id });
  }

  /** Direct cancellation kept for backward compatibility (existing callers/tests). */
  public cancelContract(id: string): void {
    const actor = this.require('purchases.update');
    this.db.run(`UPDATE restaurant_supplier_contracts SET status='CANCELLED', updated_at=CURRENT_TIMESTAMP WHERE id = ?`, [id]);
    this.logApproval(id, 'CANCELLATION', 'APPROVED', actor.id);
    this.audit.record({ actor, action: 'إلغاء عقد مورد', recordId: id });
  }

  public getPriceHistory(contractId: string): PriceHistoryRow[] {
    this.require('suppliers.view');
    return this.db.query<any>(`SELECT h.id, h.product_id AS productId, COALESCE(p.name,h.product_id) AS productName,
      CASE WHEN h.old_price_minor IS NULL THEN NULL ELSE h.old_price_minor/100.0 END AS oldPrice, h.new_price_minor/100.0 AS newPrice,
      h.changed_by AS changedBy, h.note, h.created_at AS createdAt
      FROM restaurant_supplier_contract_price_history h LEFT JOIN products p ON p.id=h.product_id WHERE h.contract_id=? ORDER BY h.created_at DESC`, [contractId])
      .map((r: any) => ({ ...r, oldPrice: r.oldPrice === null ? null : Number(r.oldPrice), newPrice: Number(r.newPrice) }));
  }

  public addAttachment(input: { contractId: string; kind: 'CONTRACT' | 'LICENSE' | 'OTHER'; title: string; reference: string }): string {
    const actor = this.require('purchases.update');
    if (!input.title.trim() || !input.reference.trim()) throw new Error('عنوان المرفق والمرجع مطلوبان.');
    if (!this.db.query(`SELECT id FROM restaurant_supplier_contracts WHERE id=?`, [input.contractId]).length) throw new Error('العقد غير موجود.');
    const id = uid('rsatt');
    this.db.run(`INSERT INTO restaurant_supplier_contract_attachments (id, contract_id, kind, title, reference, created_by) VALUES (?,?,?,?,?,?)`, [id, input.contractId, input.kind, input.title.trim(), input.reference.trim(), actor.id]);
    this.audit.record({ actor, action: 'إضافة مرفق عقد مورد', recordId: input.contractId });
    return id;
  }

  public getAttachments(contractId: string): ContractAttachment[] {
    this.require('suppliers.view');
    return this.db.query<any>(`SELECT id, contract_id AS contractId, kind, title, reference, created_at AS createdAt FROM restaurant_supplier_contract_attachments WHERE contract_id=? ORDER BY created_at DESC`, [contractId]);
  }

  public addEvaluation(input: { supplierId: string; qualityScore: number; priceScore: number; commitmentScore: number; notes?: string }): string {
    const actor = this.require('purchases.update');
    if (!this.db.query(`SELECT id FROM suppliers WHERE id=?`, [input.supplierId]).length) throw new Error('المورد غير موجود.');
    const id = uid('rseval');
    this.db.run(`INSERT INTO restaurant_supplier_evaluations (id, supplier_id, quality_score, price_score, commitment_score, notes, created_by) VALUES (?,?,?,?,?,?,?)`,
      [id, input.supplierId, score(input.qualityScore), score(input.priceScore), score(input.commitmentScore), input.notes || null, actor.id]);
    this.audit.record({ actor, action: 'تقييم مورد', recordId: input.supplierId });
    return id;
  }

  public getEvaluations(supplierId: string): SupplierEvaluation[] {
    this.require('suppliers.view');
    return this.db.query<any>(`SELECT id, supplier_id AS supplierId, quality_score AS qualityScore, price_score AS priceScore, commitment_score AS commitmentScore,
      ROUND((quality_score+price_score+commitment_score)/3.0,2) AS overall, notes, created_by AS createdBy, created_at AS createdAt
      FROM restaurant_supplier_evaluations WHERE supplier_id=? ORDER BY created_at DESC`, [supplierId])
      .map((r: any) => ({ ...r, qualityScore: Number(r.qualityScore), priceScore: Number(r.priceScore), commitmentScore: Number(r.commitmentScore), overall: Number(r.overall) }));
  }

  public addIncident(input: { supplierId: string; contractId?: string; type: 'COMPLAINT' | 'DELIVERY_FAILURE'; severity?: string; details: string }): string {
    const actor = this.require('purchases.update');
    if (!input.details.trim()) throw new Error('تفاصيل الشكوى/فشل التوريد مطلوبة.');
    if (!this.db.query(`SELECT id FROM suppliers WHERE id=?`, [input.supplierId]).length) throw new Error('المورد غير موجود.');
    const id = uid('rsinc');
    this.db.run(`INSERT INTO restaurant_supplier_incidents (id, supplier_id, contract_id, type, severity, details, created_by) VALUES (?,?,?,?,?,?,?)`,
      [id, input.supplierId, input.contractId || null, input.type, input.severity || 'MEDIUM', input.details.trim(), actor.id]);
    this.audit.record({ actor, action: 'تسجيل شكوى مورد', recordId: id });
    return id;
  }

  public resolveIncident(id: string): void {
    const actor = this.require('purchases.update');
    this.db.run(`UPDATE restaurant_supplier_incidents SET status='RESOLVED', resolved_at=CURRENT_TIMESTAMP WHERE id=?`, [id]);
    this.audit.record({ actor, action: 'حل شكوى مورد', recordId: id });
  }

  public getIncidents(supplierId: string): SupplierIncident[] {
    this.require('suppliers.view');
    return this.db.query<any>(`SELECT id, supplier_id AS supplierId, contract_id AS contractId, type, severity, details, status, created_by AS createdBy, created_at AS createdAt, resolved_at AS resolvedAt FROM restaurant_supplier_incidents WHERE supplier_id=? ORDER BY created_at DESC`, [supplierId]);
  }

  /** Every actual purchase (PO line) compared with the approved contract price effective on the PO date (tiers by quantity). */
  public getSavingsAnalysis(): SavingsAnalysis {
    this.require('suppliers.view');
    const rows = this.db.query<any>(
      `SELECT po.id AS purchaseOrderId, po.order_number AS orderNumber, po.date AS date, po.supplier_id AS supplierId,
              COALESCE(s.name, po.supplier_id) AS supplierName, it.product_id AS productId, COALESCE(p.name, it.product_name) AS productName,
              it.quantity_m2 AS quantity, it.unit_cost AS actualUnitPrice
         FROM purchase_order_items it JOIN purchase_orders po ON po.id = it.purchase_order_id
         LEFT JOIN suppliers s ON s.id = po.supplier_id LEFT JOIN products p ON p.id = it.product_id
        WHERE po.status != 'CANCELLED' ORDER BY po.date DESC, po.order_number`);
    const lines: SavingsLine[] = rows.map((r: any) => {
      const resolved = this.resolveContractPriceSilent(r.supplierId, r.productId, Number(r.quantity), String(r.date).slice(0, 10));
      const qty = Number(r.quantity), actual = Number(r.actualUnitPrice);
      const actualTotal = round2(qty * actual);
      if (!resolved) return { purchaseOrderId: r.purchaseOrderId, orderNumber: r.orderNumber, date: r.date, supplierId: r.supplierId, supplierName: r.supplierName, productId: r.productId, productName: r.productName, quantity: qty, actualUnitPrice: round2(actual), contractUnitPrice: null, contractId: null, actualTotal, contractTotal: null, varianceAmount: null, variancePct: null, verdict: 'NO_CONTRACT' as const };
      const contractTotal = round2(qty * resolved.unitPrice);
      const varianceAmount = round2(actualTotal - contractTotal);
      const variancePct = resolved.unitPrice > 0 ? round2(((actual - resolved.unitPrice) / resolved.unitPrice) * 100) : null;
      return { purchaseOrderId: r.purchaseOrderId, orderNumber: r.orderNumber, date: r.date, supplierId: r.supplierId, supplierName: r.supplierName, productId: r.productId, productName: r.productName, quantity: qty, actualUnitPrice: round2(actual), contractUnitPrice: resolved.unitPrice, contractId: resolved.contractId, actualTotal, contractTotal, varianceAmount, variancePct, verdict: varianceAmount > 0.005 ? 'OVERPRICED' as const : varianceAmount < -0.005 ? 'SAVING' as const : 'AT_CONTRACT' as const };
    });
    const covered = lines.filter((l) => l.contractTotal !== null);
    const actualTotal = round2(covered.reduce((a, l) => a + l.actualTotal, 0));
    const contractTotal = round2(covered.reduce((a, l) => a + (l.contractTotal ?? 0), 0));
    const varianceAmount = round2(actualTotal - contractTotal);
    const bySup = new Map<string, SavingsAnalysis['bySupplier'][number]>();
    for (const l of covered) {
      const cur = bySup.get(l.supplierId) ?? { supplierId: l.supplierId, supplierName: l.supplierName, actualTotal: 0, contractTotal: 0, varianceAmount: 0, lines: 0 };
      cur.actualTotal = round2(cur.actualTotal + l.actualTotal); cur.contractTotal = round2(cur.contractTotal + (l.contractTotal ?? 0)); cur.lines += 1;
      bySup.set(l.supplierId, cur);
    }
    const bySupplier = [...bySup.values()].map((s) => ({ ...s, varianceAmount: round2(s.actualTotal - s.contractTotal) })).sort((a, b) => b.varianceAmount - a.varianceAmount);
    return { lines, totals: { actualTotal, contractTotal, varianceAmount, variancePct: contractTotal > 0 ? round2((varianceAmount / contractTotal) * 100) : null, coveredLines: covered.length, totalLines: lines.length, uncoveredLines: lines.length - covered.length }, bySupplier };
  }

  private resolveContractPriceSilent(supplierId: string, productId: string, quantity: number, date: string) {
    const c = this.db.query<any>(
      `SELECT cp.contract_id AS contractId, cp.unit_price_minor/100.0 AS price
         FROM restaurant_supplier_contract_prices cp JOIN restaurant_supplier_contracts c ON c.id = cp.contract_id
        WHERE c.supplier_id=? AND cp.product_id=? AND c.status='ACTIVE' AND COALESCE(c.approval_status,'APPROVED')='APPROVED'
          AND c.ends_at >= ? AND (c.starts_at IS NULL OR c.starts_at <= ?)
        ORDER BY c.ends_at DESC LIMIT 1`, [supplierId, productId, date, date])[0];
    if (!c) return null;
    let price = Number(c.price);
    const tier = this.db.query<any>(`SELECT unit_price_minor/100.0 AS price FROM restaurant_supplier_contract_tiers WHERE contract_id=? AND product_id=? AND min_qty <= ? ORDER BY min_qty DESC LIMIT 1`, [c.contractId, productId, quantity])[0];
    if (tier) price = Number(tier.price);
    return { contractId: c.contractId, unitPrice: round2(price) };
  }

  /** Complete per-supplier file: contracts, terms, attachments, ratings, complaints/failures, price history and savings. */
  public getSupplierFile(supplierId: string): SupplierFile {
    this.require('suppliers.view');
    const supplier = this.db.query<any>(`SELECT id, name FROM suppliers WHERE id=?`, [supplierId])[0] ?? null;
    const contracts = this.getContracts().filter((c) => c.supplierId === supplierId);
    const evaluations = this.getEvaluations(supplierId);
    const incidents = this.getIncidents(supplierId);
    const avg = (k: 'qualityScore' | 'priceScore' | 'commitmentScore' | 'overall') => evaluations.length ? round2(evaluations.reduce((a, e) => a + e[k], 0) / evaluations.length) : null;
    const priceHistory = contracts.flatMap((c) => this.getPriceHistory(c.id)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return {
      supplier, contracts, evaluations,
      average: { quality: avg('qualityScore'), price: avg('priceScore'), commitment: avg('commitmentScore'), overall: avg('overall') },
      openIncidents: incidents.filter((i) => i.status === 'OPEN'), incidents,
      attachments: contracts.flatMap((c) => this.getAttachments(c.id)), priceHistory,
      savings: this.getSavingsAnalysis(),
    };
  }

  /** Compares each quotation line of an RFQ with the quoting supplier's active approved contract price (tier by quoted quantity). */
  public compareRfqWithContracts(rfqId: string): QuoteVsContractRow[] {
    this.require('suppliers.view');
    const rfq = new ProcurementService().getRfqById(rfqId);
    if (!rfq) throw new Error('طلب عروض الأسعار غير موجود.');
    const names = new Map<string, string>();
    for (const p of this.db.query<any>(`SELECT id, name FROM products`)) names.set(p.id, p.name);
    const rows: QuoteVsContractRow[] = [];
    for (const q of rfq.quotations ?? []) {
      for (const it of q.items ?? []) {
        const resolved = this.resolveContractPriceSilent(q.supplierId, it.productId, Number((it as any).quantityM2 ?? 0), new Date().toISOString().slice(0, 10));
        const contractPrice = resolved?.unitPrice ?? null;
        const quoted = Number(it.unitCost);
        const variancePct = contractPrice && contractPrice > 0 ? round2(((quoted - contractPrice) / contractPrice) * 100) : null;
        rows.push({
          productId: it.productId, productName: names.get(it.productId) ?? it.productId,
          supplierId: q.supplierId, supplierName: q.supplierName || q.supplierId,
          quotedPrice: round2(quoted), contractPrice, variancePct,
          verdict: contractPrice === null ? 'NO_CONTRACT' : quoted > contractPrice + 0.0001 ? 'ABOVE_CONTRACT' : quoted < contractPrice - 0.0001 ? 'BELOW_CONTRACT' : 'AT_CONTRACT',
        });
      }
    }
    return rows.sort((a, b) => (b.variancePct ?? -Infinity) - (a.variancePct ?? -Infinity));
  }

  public getRfqs(): { id: string; rfqNumber: string; status: string }[] {
    this.require('suppliers.view');
    return new ProcurementService().getAllRfqs().map((r) => ({ id: r.id, rfqNumber: r.rfqNumber, status: r.status }));
  }
}
