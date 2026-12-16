import { v4 as uuidv4 } from 'uuid';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { postLedgerEntry } from '../../../database/repositories/ledger';
import { AuthService } from '../auth/AuthService';
import { PermissionService } from '../auth/PermissionService';
import { BranchAccessService } from '../auth/BranchAccessService';
import { localDateString } from '../../../utils/shared/date';
import type { User } from '../../../types';
import { BusinessRecordSyncService } from '../../../sync/BusinessRecordSyncService';

export type IntercompanyStatus =
  | 'DRAFT' | 'SUBMITTED' | 'APPROVED' | 'REJECTED'
  | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';

export type IntercompanyPricing = 'COST' | 'LIST' | 'MANUAL';

export interface IntercompanyRequestItem {
  id: string;
  requestId: string;
  productId: string;
  productName: string;
  quantityM2: number;
  unitPrice: number;
  totalPrice: number;
  notes: string | null;
}

export interface IntercompanyRequest {
  id: string;
  requestNumber: string;
  fromCompanyId: string;
  toCompanyId: string;
  fromCompanyName: string | null;
  toCompanyName: string | null;
  fromWarehouseId: string;
  toWarehouseId: string;
  fromWarehouseName: string | null;
  toWarehouseName: string | null;
  status: IntercompanyStatus;
  pricingType: IntercompanyPricing;
  currency: string | null;
  totalValue: number;
  notes: string | null;
  rejectionReason: string | null;
  requestedBy: string | null;
  requesterName: string | null;
  approvedBy: string | null;
  approvedAt: string | null;
  transferId: string | null;
  transferStatus: string | null;
  journalEntrySellerId: string | null;
  journalEntryBuyerId: string | null;
  settledAt: string | null;
  createdAt: string;
  updatedAt: string;
  items: IntercompanyRequestItem[];
}

export interface IntercompanyBalance {
  companyId: string;
  companyName: string | null;
  accountCode: string;
  accountName: string | null;
  netBalance: number;
}

interface WarehouseScope {
  id: string;
  name: string;
  companyId: string | null;
  branchId: string | null;
}

const TERMINAL_TRANSFER_STATUSES = new Set(['RECEIVED_FULL', 'COMPLETED']);
const IC_ACCOUNTS = {
  receivable: '1310',
  payable: '2310',
  revenue: '4150',
  purchaseCost: '5150',
} as const;

/**
 * Interaction layer for supply between two companies of the same group.
 *
 * Lifecycle: DRAFT → SUBMITTED → APPROVED → (stock transfer created)
 * IN_PROGRESS → COMPLETED (transfer received + pair journal entries posted).
 *
 * The stock movement itself reuses the regular transfer pipeline (transit
 * warehouse, batch tracking, FIFO layers); this service only owns the
 * commercial request, its approval and the intercompany ledger postings.
 * Journals are pair entries — seller: Dr 1310 / Cr 4150, buyer:
 * Dr 5150 / Cr 2310 — so consolidation can eliminate them symmetrically.
 */
export class IntercompanySupplyService {
  private db = DatabaseManager.getInstance();
  private access = new BranchAccessService();

  // ─── Reads ────────────────────────────────────────────────────────────────

  public getRequests(filters: { status?: IntercompanyStatus; companyId?: string } = {}): IntercompanyRequest[] {
    const actor = this.requireView();
    const { clause, params } = this.requestScope(actor);
    const conditions = [clause];
    if (filters.status) {
      conditions.push('r.status = ?');
      params.push(filters.status);
    }
    if (filters.companyId) {
      this.access.requireCompanyAccess(filters.companyId, actor);
      conditions.push('(r.from_company_id = ? OR r.to_company_id = ?)');
      params.push(filters.companyId, filters.companyId);
    }
    const rows = this.db.query<any>(
      `SELECT r.*, fc.name AS fromCompanyName, tc.name AS toCompanyName,
              fw.name AS fromWarehouseName, tw.name AS toWarehouseName,
              u.full_name AS requesterName, t.status AS transferStatus
       FROM intercompany_requests r
       LEFT JOIN companies fc ON fc.id = r.from_company_id
       LEFT JOIN companies tc ON tc.id = r.to_company_id
       LEFT JOIN warehouses fw ON fw.id = r.from_warehouse_id
       LEFT JOIN warehouses tw ON tw.id = r.to_warehouse_id
       LEFT JOIN users u ON u.id = r.requested_by
       LEFT JOIN stock_transfers t ON t.id = r.transfer_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY r.created_at DESC
       LIMIT 500`,
      params
    );
    return rows.map((row) => this.mapRequest(row));
  }

  public async getRequest(id: string): Promise<IntercompanyRequest> {
    const actor = this.requireView();
    const { clause, params } = this.requestScope(actor);
    const row = this.db.query<any>(
      `SELECT r.*, fc.name AS fromCompanyName, tc.name AS toCompanyName,
              fw.name AS fromWarehouseName, tw.name AS toWarehouseName,
              u.full_name AS requesterName, t.status AS transferStatus
       FROM intercompany_requests r
       LEFT JOIN companies fc ON fc.id = r.from_company_id
       LEFT JOIN companies tc ON tc.id = r.to_company_id
       LEFT JOIN warehouses fw ON fw.id = r.from_warehouse_id
       LEFT JOIN warehouses tw ON tw.id = r.to_warehouse_id
       LEFT JOIN users u ON u.id = r.requested_by
       LEFT JOIN stock_transfers t ON t.id = r.transfer_id
       WHERE r.id = ? AND ${clause}`,
      [id, ...params]
    )[0];
    if (!row) throw new Error('طلب التوريد الداخلي غير موجود أو خارج نطاق صلاحيتك.');
    const request = this.mapRequest(row);
    request.items = this.getRequestItems(id);
    await this.syncStatus(request);
    return request;
  }

  public getRequestItems(requestId: string): IntercompanyRequestItem[] {
    return this.db.query<any>(
      `SELECT id, request_id AS requestId, product_id AS productId, product_name AS productName,
              quantity_m2 AS quantityM2, unit_price / 100.0 AS unitPrice,
              total_price / 100.0 AS totalPrice, notes
       FROM intercompany_request_items WHERE request_id = ? ORDER BY rowid`,
      [requestId]
    ).map((row) => ({
      id: row.id,
      requestId: row.requestId,
      productId: row.productId,
      productName: row.productName,
      quantityM2: Number(row.quantityM2),
      unitPrice: Number(row.unitPrice),
      totalPrice: Number(row.totalPrice),
      notes: row.notes ?? null,
    }));
  }

  /**
   * أرصدة الذمم المتبادلة بين شركات المجموعة من القيود المرحّلة — الأساس الذي
   * تُبنى عليه استبعادات التجميع (consolidation eliminations) في Release 3.
   * يعيد صافي كل حساب ذمم لكل شركة (مدين موجب / دائن سالب بالنقاط).
   */
  public getIntercompanyBalances(): IntercompanyBalance[] {
    const actor = this.requireView();
    const allowed = this.access.getAccessibleCompanyIds(actor);
    const conditions = [
      `e.reference_type IN ('INTERCOMPANY_SALE', 'INTERCOMPANY_PURCHASE')`,
      'e.is_posted = 1',
    ];
    const params: string[] = [];
    if (allowed !== null) {
      if (!allowed.length) return [];
      conditions.push(`e.company_id IN (${allowed.map(() => '?').join(', ')})`);
      params.push(...allowed);
    }
    return this.db.query<any>(
      `SELECT e.company_id AS companyId, c.name AS companyName,
              a.code AS accountCode, a.name AS accountName,
              ROUND(SUM(l.debit - l.credit) / 100.0, 2) AS netBalance
       FROM journal_entry_lines l
       JOIN journal_entries e ON e.id = l.entry_id
       JOIN chart_of_accounts a ON a.id = l.account_id
       LEFT JOIN companies c ON c.id = e.company_id
       WHERE ${conditions.join(' AND ')}
       GROUP BY e.company_id, a.code
       HAVING ABS(SUM(l.debit - l.credit)) > 0.004
       ORDER BY c.name ASC, a.code ASC`,
      params
    ).map((row) => ({
      companyId: row.companyId,
      companyName: row.companyName ?? null,
      accountCode: row.accountCode,
      accountName: row.accountName ?? null,
      netBalance: Number(row.netBalance),
    }));
  }

  /** شركات نشطة يمكن للممثل رؤيتها — لملء قوائم إنشاء الطلب. */
  public getEligibleCompanies(): Array<{ id: string; code: string; name: string; currency: string | null }> {
    const actor = this.requireView();
    const allowed = this.access.getAccessibleCompanyIds(actor);
    const conditions = ['c.is_active = 1'];
    const params: string[] = [];
    if (allowed !== null) {
      if (!allowed.length) return [];
      conditions.push(`c.id IN (${allowed.map(() => '?').join(', ')})`);
      params.push(...allowed);
    }
    return this.db.query<any>(
      `SELECT c.id, c.code, c.name, c.currency FROM companies c
       WHERE ${conditions.join(' AND ')} ORDER BY c.name ASC`,
      params
    ).map((row) => ({ id: row.id, code: row.code, name: row.name, currency: row.currency ?? null }));
  }

  /** مخازن نشطة تابعة لشركة محددة. */
  public getCompanyWarehouses(companyId: string): WarehouseScope[] {
    const actor = this.requireView();
    this.access.requireCompanyAccess(companyId, actor);
    return this.db.query<any>(
      `SELECT w.id, w.name, COALESCE(w.company_id, b.company_id) AS companyId, w.branch_id AS branchId
       FROM warehouses w
       LEFT JOIN branches b ON b.id = w.branch_id
       WHERE w.is_active = 1
         AND COALESCE(w.company_id, b.company_id) = ?
       ORDER BY w.name ASC`,
      [companyId]
    ).map((row) => ({
      id: row.id,
      name: row.name,
      companyId: row.companyId ?? null,
      branchId: row.branchId ?? null,
    }));
  }

  // ─── Lifecycle ────────────────────────────────────────────────────────────

  public async createRequest(input: {
    fromCompanyId: string;
    toCompanyId: string;
    fromWarehouseId: string;
    toWarehouseId: string;
    pricingType?: IntercompanyPricing;
    currency?: string;
    notes?: string;
    items: Array<{ productId: string; quantityM2: number; unitPrice?: number; notes?: string }>;
  }): Promise<IntercompanyRequest> {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'ui.companies.intercompany.create');

    if (!input.fromCompanyId || !input.toCompanyId) throw new Error('يجب تحديد الشركتين المورّد والمستلم.');
    if (input.fromCompanyId === input.toCompanyId) {
      throw new Error('لا يمكن إنشاء طلب توريد داخلي بين نفس الشركة.');
    }
    this.access.requireCompanyAccess(input.fromCompanyId, actor);
    this.access.requireCompanyAccess(input.toCompanyId, actor);

    const fromWarehouse = this.resolveWarehouse(input.fromWarehouseId);
    const toWarehouse = this.resolveWarehouse(input.toWarehouseId);
    if (fromWarehouse.companyId !== input.fromCompanyId) {
      throw new Error('المخزن المورّد لا يتبع الشركة المورّدة المحددة.');
    }
    if (toWarehouse.companyId !== input.toCompanyId) {
      throw new Error('المخزن المستلم لا يتبع الشركة المستلمة المحددة.');
    }
    if (fromWarehouse.id === toWarehouse.id) throw new Error('لا يمكن التحويل لنفس المخزن.');

    const pricingType: IntercompanyPricing = input.pricingType ?? 'COST';
    if (!['COST', 'LIST', 'MANUAL'].includes(pricingType)) throw new Error('نوع التسعير غير صالح.');
    if (!Array.isArray(input.items) || input.items.length === 0) {
      throw new Error('يجب إضافة صنف واحد على الأقل للطلب.');
    }

    const id = `icr_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    const requestNumber = `ICR-${Date.now().toString(36).toUpperCase()}${id.slice(-4).toUpperCase()}`;

    await this.db.executeDurableTransaction(async (db) => {
      let totalCents = 0;
      const prepared: Array<{ productId: string; name: string; qty: number; unitCents: number; totalCents: number; notes: string | null }> = [];

      for (const item of input.items) {
        const qty = Number(item.quantityM2);
        if (!Number.isFinite(qty) || qty <= 0) throw new Error('كمية الصنف يجب أن تكون أكبر من صفر.');
        const product = db.query<{ id: string; name: string; costPrice: number; isActive: number }>(
          'SELECT id, name, cost_price / 100.0 AS costPrice, is_active AS isActive FROM products WHERE id = ?',
          [item.productId]
        )[0];
        if (!product || product.isActive !== 1) throw new Error(`الصنف ${item.productId} غير موجود أو غير نشط.`);

        let unitPrice: number;
        if (pricingType === 'MANUAL') {
          unitPrice = Number(item.unitPrice);
          if (!Number.isFinite(unitPrice) || unitPrice < 0) throw new Error('سعر التحويل اليدوي يجب أن يكون رقمًا غير سالب.');
        } else {
          // COST: تكلفة الصنف الحالية. LIST: نفس التكلفة حاليًا — قائمة أسعار
          // مخصصة بين الشركات تُضاف مع سياسات التسعير في مرحلة لاحقة.
          unitPrice = Number(product.costPrice) || 0;
        }
        const unitCents = Math.round(unitPrice * 100);
        const totalCentsItem = Math.round(qty * unitCents);
        totalCents += totalCentsItem;
        prepared.push({
          productId: product.id,
          name: product.name,
          qty,
          unitCents,
          totalCents: totalCentsItem,
          notes: item.notes?.trim() || null,
        });
      }

      db.run(
        `INSERT INTO intercompany_requests (
           id, request_number, from_company_id, to_company_id,
           from_warehouse_id, to_warehouse_id, status, pricing_type,
           currency, total_value, notes, requested_by, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, 'DRAFT', ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
        [
          id, requestNumber, input.fromCompanyId, input.toCompanyId,
          fromWarehouse.id, toWarehouse.id, pricingType,
          input.currency?.trim() || null, totalCents, input.notes?.trim() || null, actor.id,
        ]
      );
      for (const item of prepared) {
        db.run(
          `INSERT INTO intercompany_request_items (
             id, request_id, product_id, product_name, quantity_m2, unit_price, total_price, notes
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            `icri_${uuidv4().replace(/-/g, '').slice(0, 12)}`, id, item.productId, item.name,
            item.qty, item.unitCents, item.totalCents, item.notes,
          ]
        );
      }
    });

    return await this.getRequest(id);
  }

  public async submitRequest(id: string): Promise<IntercompanyRequest> {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'ui.companies.intercompany.submit');
    this.requireRequest(id);
    this.transition(id, ['DRAFT'], 'SUBMITTED');
    return await this.getRequest(id);
  }

  public async approveRequest(id: string): Promise<IntercompanyRequest> {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'ui.companies.intercompany.approve');
    const request = this.requireRequest(id);
    this.access.requireCompanyAccess(request.toCompanyId, actor);
    if (request.requestedBy === actor.id) {
      throw new Error('لا يمكن اعتماد طلب أنشأته بنفسك.');
    }
    this.db.run(
      `UPDATE intercompany_requests
       SET status = 'APPROVED', approved_by = ?, approved_at = CURRENT_TIMESTAMP,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = ? AND status = 'SUBMITTED'`,
      [actor.id, id]
    );
    if (!this.changedRows()) throw new Error('تم تحديث حالة الطلب من مستخدم آخر؛ أعد تحميله.');
    return await this.getRequest(id);
  }

  public async rejectRequest(id: string, reason?: string): Promise<IntercompanyRequest> {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'ui.companies.intercompany.approve');
    const request = this.requireRequest(id);
    this.access.requireCompanyAccess(request.toCompanyId, actor);
    this.db.run(
      `UPDATE intercompany_requests
       SET status = 'REJECTED', rejection_reason = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ? AND status IN ('DRAFT', 'SUBMITTED')`,
      [reason?.trim() || null, id]
    );
    if (!this.changedRows()) throw new Error('لا يمكن رفض طلب ليس في حالة طلب/مسودة.');
    return await this.getRequest(id);
  }

  public async cancelRequest(id: string): Promise<IntercompanyRequest> {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'ui.companies.intercompany.update');
    const request = this.requireRequest(id);
    if (request.transferId) {
      throw new Error('يوجد تحويل مخزني مرتبط بالطلب؛ ألغِ التحويل من شاشة التحويلات أولاً.');
    }
    this.transition(id, ['DRAFT', 'SUBMITTED', 'APPROVED'], 'CANCELLED');
    return await this.getRequest(id);
  }

  /**
   * ينشئ تحويل المخزون المعتمد ويحوّل الطلب إلى IN_PROGRESS. Movements itself
   * follows the standard dispatch → transit → receive pipeline; warehouse
   * staff of each side then ship and receive through the transfers screen.
   */
  public async executeRequest(id: string): Promise<IntercompanyRequest> {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'ui.companies.intercompany.execute');
    const request = this.requireRequest(id);
    this.access.requireCompanyAccess(request.fromCompanyId, actor);
    if (request.status !== 'APPROVED') {
      throw new Error('لا يمكن تنفيذ طلب ليس معتمدًا.');
    }

    await this.db.executeDurableTransaction(async (db) => {
      const current = db.query<{ status: string; transferId: string | null }>(
        'SELECT status, transfer_id AS transferId FROM intercompany_requests WHERE id = ?', [id]
      )[0];
      if (!current || current.status !== 'APPROVED' || current.transferId) {
        throw new Error('تم تحديث حالة الطلب أو إنشاء التحويل بالفعل.');
      }

      const transferId = `trf_${uuidv4().substring(0, 8)}`;
      const transferNumber = db.nextNumber('TRF');
      const items = db.query<any>(
        'SELECT * FROM intercompany_request_items WHERE request_id = ?', [id]
      );
      if (!items.length) throw new Error('الطلب بدون أصناف.');

      const sourceCostCents = db.query<{ totalCents: number }>(
        `SELECT COALESCE(SUM(i.quantity_m2 * p.cost_price), 0) AS totalCents
         FROM intercompany_request_items i
         JOIN products p ON p.id = i.product_id
         WHERE i.request_id = ?`,
        [id]
      )[0]?.totalCents ?? 0;

      db.run(
        `INSERT INTO stock_transfers (
           id, transfer_number, date, from_warehouse_id, to_warehouse_id,
           status, total_quantity_m2, total_cost, total_shipped_m2, total_received_m2,
           total_lost_m2, notes, intercompany_request_id, created_by, created_at
         ) VALUES (?, ?, ?, ?, ?, 'APPROVED', ?, ?, 0, 0, 0, ?, ?, ?, CURRENT_TIMESTAMP)`,
        [
          transferId, transferNumber, localDateString(),
          request.fromWarehouseId, request.toWarehouseId,
          items.reduce((sum, item) => sum + Number(item.quantityM2), 0),
          Math.round(Number(sourceCostCents)),
          `تحويل بين الشركات — طلب ${request.requestNumber}`,
          id, actor.id,
        ]
      );
      for (const item of items) {
        const product = db.query<{ metersPerBox: number; productType: string; baseUnit: string }>(
          'SELECT meters_per_box AS metersPerBox, product_type AS productType, base_unit AS baseUnit FROM products WHERE id = ?',
          [item.productId]
        )[0];
        const qty = Number(item.quantityM2);
        const boxes = product?.productType === 'GENERAL'
          ? product.baseUnit === 'BOX' ? qty : 0
          : Number((qty / (Number(product?.metersPerBox) || 1.44)).toFixed(2));
        const unitCostCents = Math.round(Number(item.unitPrice) * 100);
        db.run(
          `INSERT INTO stock_transfer_items (
             id, transfer_id, product_id, product_name, quantity_m2,
             boxes_count, shipped_m2, received_m2, lost_m2, damaged_m2,
             unit_cost, total_cost, item_notes
           ) VALUES (?, ?, ?, ?, ?, ?, 0, 0, 0, 0, ?, ?, ?)`,
          [
            `trfi_${uuidv4().substring(0, 8)}`, transferId, item.productId, item.productName,
            qty, boxes, unitCostCents, qty * unitCostCents, item.notes,
          ]
        );
      }
      db.run(
        `UPDATE intercompany_requests
         SET status = 'IN_PROGRESS', transfer_id = ?, updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [transferId, id]
      );
      new BusinessRecordSyncService(db).capture(db, 'stock_transfer', transferId, 'CREATE');
    });

    return await this.getRequest(id);
  }

  /**
   * يرحّل القيدين المتقابلين (بائع/مشترٍ) عند اكتمال استلام التحويل.
   * Idempotent: postLedgerEntry يتجاهل تكرار reference_type+reference_id،
   * والأعمدة journal_entry_*_id تمنع الترحيل المزدوج حتى لو استُدعي مجددًا.
   */
  public async settleRequest(id: string): Promise<IntercompanyRequest> {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'ui.companies.intercompany.execute');
    const request = this.requireRequest(id);
    if (!request.transferId) throw new Error('لا يوجد تحويل مرتبط بالطلب بعد.');
    if (request.journalEntrySellerId && request.journalEntryBuyerId) return request;

    const transfer = this.db.query<{ status: string }>(
      'SELECT status FROM stock_transfers WHERE id = ?', [request.transferId]
    )[0];
    if (!transfer || !TERMINAL_TRANSFER_STATUSES.has(transfer.status)) {
      throw new Error('لا يمكن التسوية قبل اكتمال استلام التحويل بالكامل.');
    }

    const amount = Number(request.totalValue) || 0;
    if (amount <= 0) throw new Error('قيمة الطلب صفرية؛ لا يوجد قيد_intercompany للترحيل.');

    const description = `توريد داخلي بين الشركات — ${request.requestNumber} (${request.fromCompanyName ?? ''} ← ${request.toCompanyName ?? ''})`;
    const date = localDateString();
    let sellerEntryId = '';
    let buyerEntryId = '';

    await this.db.executeDurableTransaction(async (db) => {
      sellerEntryId = postLedgerEntry(db.getDatabase(), {
        date,
        description: `مبيعات داخلية ${description}`,
        referenceType: 'INTERCOMPANY_SALE',
        referenceId: request.id,
        createdBy: actor.id,
        branchId: this.branchForCompany(request.fromCompanyId, request.fromWarehouseId),
        companyId: request.fromCompanyId,
        lines: [
          { accountCode: IC_ACCOUNTS.receivable, debit: amount, credit: 0, description: `ذمة ${request.toCompanyName ?? ''}` },
          { accountCode: IC_ACCOUNTS.revenue, debit: 0, credit: amount, description: description },
        ],
      });
      buyerEntryId = postLedgerEntry(db.getDatabase(), {
        date,
        description: `مشتريات داخلية ${description}`,
        referenceType: 'INTERCOMPANY_PURCHASE',
        referenceId: request.id,
        createdBy: actor.id,
        branchId: this.branchForCompany(request.toCompanyId, request.toWarehouseId),
        companyId: request.toCompanyId,
        lines: [
          { accountCode: IC_ACCOUNTS.purchaseCost, debit: amount, credit: 0, description: description },
          { accountCode: IC_ACCOUNTS.payable, debit: 0, credit: amount, description: `ذمة ${request.fromCompanyName ?? ''}` },
        ],
      });
      db.run(
        `UPDATE intercompany_requests
         SET status = 'COMPLETED', journal_entry_seller_id = ?, journal_entry_buyer_id = ?,
             settled_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [sellerEntryId, buyerEntryId, request.id]
      );
    });

    return await this.getRequest(id);
  }

  // ─── Internals ────────────────────────────────────────────────────────────

  private requireView(): User {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'ui.companies.intercompany.view');
    return actor;
  }

  private requestScope(actor: User): { clause: string; params: string[] } {
    const allowed = this.access.getAccessibleCompanyIds(actor);
    if (allowed === null) return { clause: '1 = 1', params: [] };
    if (!allowed.length) return { clause: '1 = 0', params: [] };
    const placeholders = allowed.map(() => '?').join(', ');
    return {
      clause: `(r.from_company_id IN (${placeholders}) OR r.to_company_id IN (${placeholders}))`,
      params: [...allowed, ...allowed],
    };
  }

  private requireRequest(id: string): IntercompanyRequest {
    const actor = AuthService.requireAuth();
    const { clause, params } = this.requestScope(actor);
    const row = this.db.query<any>(
      `SELECT r.*, fc.name AS fromCompanyName, tc.name AS toCompanyName,
              fw.name AS fromWarehouseName, tw.name AS toWarehouseName,
              u.full_name AS requesterName, t.status AS transferStatus
       FROM intercompany_requests r
       LEFT JOIN companies fc ON fc.id = r.from_company_id
       LEFT JOIN companies tc ON tc.id = r.to_company_id
       LEFT JOIN warehouses fw ON fw.id = r.from_warehouse_id
       LEFT JOIN warehouses tw ON tw.id = r.to_warehouse_id
       LEFT JOIN users u ON u.id = r.requested_by
       LEFT JOIN stock_transfers t ON t.id = r.transfer_id
       WHERE r.id = ? AND ${clause}`,
      [id, ...params]
    )[0];
    if (!row) throw new Error('طلب التوريد الداخلي غير موجود أو خارج نطاق صلاحيتك.');
    const request = this.mapRequest(row);
    request.items = this.getRequestItems(id);
    return request;
  }

  private resolveWarehouse(warehouseId: string): WarehouseScope {
    const warehouse = this.db.query<WarehouseScope>(
      `SELECT w.id, w.name, COALESCE(w.company_id, b.company_id) AS companyId, w.branch_id AS branchId
       FROM warehouses w
       LEFT JOIN branches b ON b.id = w.branch_id
       WHERE w.id = ? AND w.is_active = 1`,
      [warehouseId]
    )[0];
    if (!warehouse) throw new Error('أحد المخازن المحددة غير موجود أو غير نشط.');
    if (!warehouse.companyId) throw new Error('المخزن غير مرتبط بشركة — عيّن company_id أو branch_id له أولاً.');
    return warehouse;
  }

  private transition(id: string, from: IntercompanyStatus[], to: IntercompanyStatus): void {
    const placeholders = from.map(() => '?').join(', ');
    this.db.run(
      `UPDATE intercompany_requests SET status = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ? AND status IN (${placeholders})`,
      [to, id, ...from]
    );
    if (!this.changedRows()) throw new Error('لا يمكن تغيير حالة الطلب في حالته الحالية.');
  }

  private changedRows(): boolean {
    const row = this.db.query<{ changed: number }>('SELECT changes() AS changed')[0];
    return Number(row?.changed ?? 0) > 0;
  }

  /** يعكس حالة الطلب المخزّنة مع حالة التحويل الفعلية (دفاعيًا). */
  private async syncStatus(request: IntercompanyRequest): Promise<void> {
    if (!request.transferId || request.status === 'COMPLETED' || request.status === 'CANCELLED') return;
    if (request.transferStatus === 'RECEIVED_FULL' || request.transferStatus === 'COMPLETED') {
      try {
        await this.settleRequest(request.id);
      } catch { /* tryAutoSettle semantics — surfaced on explicit settle */ }
      return;
    }
    if (request.status === 'IN_PROGRESS' && request.transferStatus === 'CANCELLED') {
      this.db.run(
        `UPDATE intercompany_requests SET status = 'CANCELLED', updated_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'IN_PROGRESS'`,
        [request.id]
      );
    }
  }

  /** فرع يُنسب إليه القيد — فرع المخزن، وإلا أول فرع نشط للشركة. */
  private branchForCompany(companyId: string, warehouseId: string): string {
    const warehouseBranch = this.db.query<{ branchId: string | null }>(
      'SELECT branch_id AS branchId FROM warehouses WHERE id = ?', [warehouseId]
    )[0]?.branchId;
    if (warehouseBranch) return warehouseBranch;
    const companyBranch = this.db.query<{ id: string }>(
      `SELECT id FROM branches WHERE company_id = ? AND is_active = 1 ORDER BY is_main DESC, id LIMIT 1`,
      [companyId]
    )[0]?.id;
    return companyBranch ?? 'br_main';
  }

  private mapRequest(row: any): IntercompanyRequest {
    return {
      id: row.id,
      requestNumber: row.requestNumber ?? row.request_number,
      fromCompanyId: row.fromCompanyId ?? row.from_company_id,
      toCompanyId: row.toCompanyId ?? row.to_company_id,
      fromCompanyName: row.fromCompanyName ?? row.from_company_name ?? null,
      toCompanyName: row.toCompanyName ?? row.to_company_name ?? null,
      fromWarehouseId: row.fromWarehouseId ?? row.from_warehouse_id,
      toWarehouseId: row.toWarehouseId ?? row.to_warehouse_id,
      fromWarehouseName: row.fromWarehouseName ?? row.from_warehouse_name ?? null,
      toWarehouseName: row.toWarehouseName ?? row.to_warehouse_name ?? null,
      status: (row.status ?? 'DRAFT') as IntercompanyStatus,
      pricingType: (row.pricingType ?? row.pricing_type ?? 'COST') as IntercompanyPricing,
      currency: row.currency ?? null,
      totalValue: Number(row.totalValue ?? row.total_value ?? 0) / 100,
      notes: row.notes ?? null,
      rejectionReason: row.rejectionReason ?? row.rejection_reason ?? null,
      requestedBy: row.requestedBy ?? row.requested_by ?? null,
      requesterName: row.requesterName ?? row.requester_name ?? null,
      approvedBy: row.approvedBy ?? row.approved_by ?? null,
      approvedAt: row.approvedAt ?? row.approved_at ?? null,
      transferId: row.transferId ?? row.transfer_id ?? null,
      transferStatus: row.transferStatus ?? row.transfer_status ?? null,
      journalEntrySellerId: row.journalEntrySellerId ?? row.journal_entry_seller_id ?? null,
      journalEntryBuyerId: row.journalEntryBuyerId ?? row.journal_entry_buyer_id ?? null,
      settledAt: row.settledAt ?? row.settled_at ?? null,
      createdAt: row.createdAt ?? row.created_at,
      updatedAt: row.updatedAt ?? row.updated_at,
      items: [],
    };
  }
}
