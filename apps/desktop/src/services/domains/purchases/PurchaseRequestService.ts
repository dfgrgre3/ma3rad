import { SodEngine } from '../security/SodEngine';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { v4 as uuidv4 } from 'uuid';
import { AuthService } from '../auth/AuthService';
import { PermissionService } from '../auth/PermissionService';
import { localDateString } from '../../../utils/shared/date';
import { round2 } from '../finance/financials';
import { unscaleMoneyRow } from '../../../utils/money';
import { BranchAccessService } from '../auth/BranchAccessService';
import { ProjectService } from '../projects/ProjectService';
import { PurchaseOrderService, type PurchaseOrderRow } from './PurchaseOrderService';

export type PurchaseRequestStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'ORDERED' | 'CANCELLED';
export type RequestPriority = 'LOW' | 'NORMAL' | 'HIGH' | 'URGENT';

export interface PurchaseRequest {
  id: string;
  requestNumber: string;
  date: string;
  branchId?: string | null;
  projectId?: string | null;
  branchName?: string;
  warehouseId?: string | null;
  warehouseName?: string;
  requestedBy: string;
  requesterName?: string;
  neededBy?: string | null;
  priority: RequestPriority;
  status: PurchaseRequestStatus;
  decidedBy?: string | null;
  decidedByName?: string;
  decidedAt?: string | null;
  notes?: string | null;
  itemsCount?: number;
  estimatedTotal?: number;
  createdAt: string;
}

export interface PurchaseRequestItemInput {
  productId: string;
  quantityM2: number;
  estimatedUnitCost?: number;
  notes?: string;
  suggestedSupplierId?: string;
}

export class PurchaseRequestService {
  private db = DatabaseManager.getInstance();
  private branchAccess = new BranchAccessService();

  private buildRequestsQuery(actor: ReturnType<typeof AuthService.requireAuth>, search: string, status: string): { sql: string; params: any[] } {
    const scope = this.branchAccess.sqlScope('pr.branch_id', undefined, actor);
    let sql = `
      SELECT pr.*, u.full_name AS requester_name, du.full_name AS decided_by_name,
        b.name AS branch_name, w.name AS warehouse_name,
        (SELECT COUNT(*) FROM purchase_request_items pri WHERE pri.request_id = pr.id) AS items_count,
        (SELECT COALESCE(SUM(pri.quantity_m2 * pri.estimated_unit_cost), 0) / 100.0
           FROM purchase_request_items pri WHERE pri.request_id = pr.id) AS estimated_total
      FROM purchase_requests pr
      LEFT JOIN users u ON u.id = pr.requested_by
      LEFT JOIN users du ON du.id = pr.decided_by
      LEFT JOIN branches b ON b.id = pr.branch_id
      LEFT JOIN warehouses w ON w.id = pr.warehouse_id
      WHERE ${scope.clause}`;
    const params: any[] = [...scope.params];
    if (status !== 'ALL') { sql += ` AND pr.status = ?`; params.push(status); }
    if (search.trim()) {
      sql += ` AND (pr.request_number LIKE ? OR u.full_name LIKE ? OR pr.notes LIKE ?)`;
      const term = `%${search.trim()}%`;
      params.push(term, term, term);
    }
    sql += ` ORDER BY pr.date DESC, pr.created_at DESC`;
    return { sql, params };
  }

  public getRequests(search = '', status = 'ALL'): PurchaseRequest[] {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'ui.purchases.requests.view');
    const { sql, params } = this.buildRequestsQuery(actor, search, status);
    return this.db.query<PurchaseRequest>(sql, params);
  }

  public async getRequestsAsync(search = '', status = 'ALL'): Promise<PurchaseRequest[]> {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'ui.purchases.requests.view');
    const { sql, params } = this.buildRequestsQuery(actor, search, status);
    return this.db.queryAsync<PurchaseRequest>(sql, params);
  }

  public getRequest(id: string): PurchaseRequest | null {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'ui.purchases.requests.view');
    const scope = this.branchAccess.sqlScope('pr.branch_id', undefined, actor);
    return this.db.query<PurchaseRequest>(
      `SELECT pr.*, u.full_name AS requester_name, du.full_name AS decided_by_name,
        b.name AS branch_name, w.name AS warehouse_name,
        (SELECT COUNT(*) FROM purchase_request_items pri WHERE pri.request_id = pr.id) AS items_count,
        (SELECT COALESCE(SUM(pri.quantity_m2 * pri.estimated_unit_cost), 0) / 100.0
           FROM purchase_request_items pri WHERE pri.request_id = pr.id) AS estimated_total
       FROM purchase_requests pr
       LEFT JOIN users u ON u.id = pr.requested_by
       LEFT JOIN users du ON du.id = pr.decided_by
       LEFT JOIN branches b ON b.id = pr.branch_id
       LEFT JOIN warehouses w ON w.id = pr.warehouse_id
       WHERE pr.id = ? AND ${scope.clause}`,
      [id, ...scope.params]
    )[0] || null;
  }

  public getProjectRequests(projectId: string): PurchaseRequest[] {
    if (!new ProjectService().getProjectById(projectId)) throw new Error('المشروع غير موجود أو لا تملك صلاحية الوصول إليه.');
    return this.getRequests().filter((request) => request.projectId === projectId);
  }

  private buildRequestItemsQueries(requestId: string, actor: ReturnType<typeof AuthService.requireAuth>): { accessSql: string; accessParams: any[]; itemsSql: string; itemsParams: any[] } {
    const scope = this.branchAccess.sqlScope('pr.branch_id', undefined, actor);
    return {
      accessSql: `SELECT pr.id FROM purchase_requests pr WHERE pr.id = ? AND ${scope.clause}`,
      accessParams: [requestId, ...scope.params],
      itemsSql: `SELECT pri.*, p.sku, p.product_type AS productType, p.base_unit AS baseUnit, p.custom_unit AS customUnit
       FROM purchase_request_items pri LEFT JOIN products p ON p.id = pri.product_id WHERE pri.request_id = ?`,
      itemsParams: [requestId],
    };
  }

  public getItems(requestId: string): any[] {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'ui.purchases.requests.view');
    const { accessSql, accessParams, itemsSql, itemsParams } = this.buildRequestItemsQueries(requestId, actor);
    if (!this.db.query(accessSql, accessParams).length) {
      throw new Error('طلب الشراء غير موجود أو خارج نطاق الفروع المصرح به.');
    }
    return this.db.query(itemsSql, itemsParams)
      .map((row) => unscaleMoneyRow(row, ['estimated_unit_cost']));
  }

  public async getItemsAsync(requestId: string): Promise<any[]> {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'ui.purchases.requests.view');
    const { accessSql, accessParams, itemsSql, itemsParams } = this.buildRequestItemsQueries(requestId, actor);
    const [accessRows, items] = await Promise.all([
      this.db.queryAsync(accessSql, accessParams),
      this.db.queryAsync(itemsSql, itemsParams),
    ]);
    if (!accessRows.length) {
      throw new Error('طلب الشراء غير موجود أو خارج نطاق الفروع المصرح به.');
    }
    return items.map((row) => unscaleMoneyRow(row as Record<string, any>, ['estimated_unit_cost']));
  }

  public async createRequest(input: {
    warehouseId?: string;
    branchId?: string;
    neededBy?: string;
    priority?: RequestPriority;
    notes?: string;
    projectId?: string;
    items: PurchaseRequestItemInput[];
  }): Promise<PurchaseRequest> {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'ui.purchases.requests.create');
    const items = input.items.filter((i) => i.quantityM2 > 0);
    if (items.length === 0) throw new Error('أضف صنفاً واحداً على الأقل بكمية أكبر من صفر.');

    let branchId = input.branchId;
    if (input.projectId && !new ProjectService().getProjectById(input.projectId)) {
      throw new Error('المشروع غير موجود أو لا تملك صلاحية الوصول إليه.');
    }
    if (input.warehouseId) {
      const warehouseBranchId = this.branchAccess.requireWarehouseAccess(input.warehouseId, actor);
      if (branchId && branchId !== warehouseBranchId) {
        throw new Error('فرع الطلب لا يطابق فرع المخزن المحدد.');
      }
      branchId = warehouseBranchId;
    }
    branchId = branchId || this.branchAccess.getDefaultAccessibleBranchId(actor);
    this.branchAccess.requireBranchAccess(branchId, actor);

    const id = `prq_${uuidv4().substring(0, 8)}`;
    return this.db.executeDurableTransaction(async (db) => {
      const requestNumber = db.nextNumber('PRQ');
      db.run(
        `INSERT INTO purchase_requests (id, request_number, date, branch_id, warehouse_id, requested_by,
          needed_by, priority, status, notes, project_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', ?, ?)`,
        [
          id, requestNumber, localDateString(), branchId,
          input.warehouseId || null, actor.id, input.neededBy || null,
          input.priority || 'NORMAL', input.notes || null, input.projectId || null,
        ]
      );
      for (const item of items) {
        const p = db.query<any>(`SELECT name FROM products WHERE id = ?`, [item.productId])[0];
        if (!p?.name) throw new Error('صنف غير موجود.');
        db.run(
          `INSERT INTO purchase_request_items (id, request_id, product_id, product_name, quantity_m2,
            estimated_unit_cost, notes, suggested_supplier_id)
           VALUES (?, ?, ?, ?, ?, ROUND(?*100), ?, ?)`,
          [
            `pri_${uuidv4().substring(0, 8)}`, id, item.productId, p.name,
            item.quantityM2, round2(item.estimatedUnitCost || 0), item.notes || null, item.suggestedSupplierId || null,
          ]
        );
      }
      const estimatedTotal = items.reduce((sum, item) => sum + (Number(item.quantityM2) || 0) * (Number(item.estimatedUnitCost) || 0), 0);
      new SodEngine().recordDuty('PURCHASE_REQUEST', id, 'CREATE', actor, round2(estimatedTotal));
      return this.getRequests().find((r) => r.id === id)!;
    });
  }

  public decide(id: string, status: 'APPROVED' | 'REJECTED' | 'ORDERED' | 'CANCELLED', options: { sodOverrideReason?: string } = {}): void {
    const actor = AuthService.requireAuth();
    const requiredPermission = status === 'APPROVED' || status === 'ORDERED'
      ? 'ui.purchases.requests.approve'
      : status === 'REJECTED'
        ? 'ui.purchases.requests.reject'
        : 'ui.purchases.requests.cancel_request';
    PermissionService.require(actor, requiredPermission);
    const scope = this.branchAccess.sqlScope('branch_id', undefined, actor);
    const req = this.db.query<{ status: string; requestedBy: string }>(
      `SELECT status, requested_by AS requestedBy FROM purchase_requests WHERE id = ? AND ${scope.clause}`,
      [id, ...scope.params]
    )[0];
    if (!req) throw new Error('الطلب غير موجود.');
    if (req.status !== 'PENDING' && !(req.status === 'APPROVED' && status === 'ORDERED')) {
      throw new Error('لا يمكن تعديل طلب مغلق أو تنفيذ هذا الانتقال من حالته الحالية.');
    }
    const sod = new SodEngine();
    if (status === 'APPROVED') {
      const total = Number(this.db.query<{ t: number }>(
        `SELECT COALESCE(SUM(quantity_m2 * estimated_unit_cost), 0) / 100.0 AS t FROM purchase_request_items WHERE request_id = ?`, [id])[0]?.t) || 0;
      sod.evaluate({
        recordType: 'PURCHASE_REQUEST', recordId: id, duty: 'APPROVE', actor, magnitude: round2(total),
        priors: [{ duty: 'CREATE', userId: req.requestedBy }], overrideReason: options.sodOverrideReason,
      });
    }
    this.db.run(
      `UPDATE purchase_requests SET status = ?, decided_by = ?, decided_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [status, actor.id, id]
    );
    if (status === 'APPROVED') sod.recordDuty('PURCHASE_REQUEST', id, 'APPROVE', actor);
  }

  /**
   * Edit a PENDING request (header + full item list). Only the requester, or a user
   * allowed to approve requests, may edit; approved/closed requests are immutable.
   */
  public async updateRequest(id: string, input: {
    warehouseId?: string;
    neededBy?: string;
    priority?: RequestPriority;
    notes?: string;
    items: PurchaseRequestItemInput[];
  }): Promise<PurchaseRequest> {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'ui.purchases.requests.create');
    const items = input.items.filter((i) => i.productId && i.quantityM2 > 0);
    if (items.length === 0) throw new Error('أضف صنفاً واحداً على الأقل بكمية أكبر من صفر.');
    const scope = this.branchAccess.sqlScope('branch_id', undefined, actor);
    const req = this.db.query<{ status: string; requestedBy: string }>(
      `SELECT status, requested_by AS requestedBy FROM purchase_requests WHERE id = ? AND ${scope.clause}`,
      [id, ...scope.params]
    )[0];
    if (!req) throw new Error('الطلب غير موجود.');
    if (req.status !== 'PENDING') throw new Error('لا يمكن تعديل الطلب إلا وهو بانتظار الاعتماد.');
    if (req.requestedBy !== actor.id && !PermissionService.can(actor, 'ui.purchases.requests.approve')) {
      throw new Error('يمكن لمقدّم الطلب أو المعتمِد فقط تعديل الطلب.');
    }
    let branchId: string | null = null;
    if (input.warehouseId) branchId = this.branchAccess.requireWarehouseAccess(input.warehouseId, actor);

    return this.db.executeDurableTransaction(async (db) => {
      db.run(
        `UPDATE purchase_requests SET warehouse_id = ?, branch_id = COALESCE(?, branch_id), needed_by = ?, priority = ?, notes = ?
         WHERE id = ? AND status = 'PENDING'`,
        [input.warehouseId || null, branchId, input.neededBy || null, input.priority || 'NORMAL', input.notes || null, id]
      );
      db.run(`DELETE FROM purchase_request_items WHERE request_id = ?`, [id]);
      for (const item of items) {
        const p = db.query<any>(`SELECT name FROM products WHERE id = ?`, [item.productId])[0];
        if (!p?.name) throw new Error('صنف غير موجود.');
        db.run(
          `INSERT INTO purchase_request_items (id, request_id, product_id, product_name, quantity_m2, estimated_unit_cost, notes)
           VALUES (?, ?, ?, ?, ?, ROUND(?*100), ?)`,
          [`pri_${uuidv4().substring(0, 8)}`, id, item.productId, p.name, item.quantityM2,
            round2(item.estimatedUnitCost || 0), item.notes || null]
        );
      }
      return this.getRequest(id)!;
    });
  }

  /**
   * Converts an APPROVED request into a real DRAFT purchase order (items, quantities and
   * estimated costs copied, linked through request_id) and marks the request ORDERED.
   */
  public async convertToOrder(id: string, input: { supplierId: string; warehouseId?: string }): Promise<PurchaseOrderRow> {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'ui.purchases.requests.approve');
    PermissionService.require(actor, 'ui.purchases.orders.create');
    if (!input.supplierId) throw new Error('اختر المورد لإنشاء أمر الشراء.');
    const request = this.getRequest(id);
    if (!request) throw new Error('الطلب غير موجود.');
    if (request.status !== 'APPROVED') throw new Error('لا يمكن التحويل إلى أمر شراء إلا بعد اعتماد الطلب.');
    const warehouseId = request.warehouseId || input.warehouseId;
    if (!warehouseId) throw new Error('حدد المخزن المستلم لأمر الشراء.');
    const items = this.getItems(id);
    if (items.length === 0) throw new Error('الطلب لا يحتوي على أصناف.');

    const order = await new PurchaseOrderService().createOrder({
      supplierId: input.supplierId,
      warehouseId,
      requestId: id,
      expectedDate: request.neededBy || undefined,
      notes: `من طلب شراء ${request.requestNumber}${request.notes ? ` — ${request.notes}` : ''}`,
      items: items.map((i) => ({
        productId: i.product_id,
        quantityM2: Number(i.quantity_m2),
        unitCost: Number(i.estimated_unit_cost) || 0,
      })),
    });
    await this.db.runAsync(
      `UPDATE purchase_requests SET status = 'ORDERED' WHERE id = ? AND status = 'APPROVED'`,
      [id]
    );
    return order;
  }
}
