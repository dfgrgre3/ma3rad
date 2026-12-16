import { v4 as uuidv4 } from 'uuid';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { postLedgerEntry } from '../../../database/repositories/ledger';
import { localDateString } from '../../../utils/shared/date';
import { round2 } from '../finance/financials';
import { AuthService } from '../auth/AuthService';
import { BranchAccessService } from '../auth/BranchAccessService';
import { PermissionService } from '../auth/PermissionService';
import { ModuleRegistryService } from '../config/ModuleRegistryService';
import { InventoryCostingService } from './InventoryCostingService';
import { ExpiryService } from './ExpiryService';
import { BusinessRecordSyncService } from '../../../sync/BusinessRecordSyncService';

export interface MaterialIssueItem {
  id: string;
  issueId: string;
  productId: string;
  productName: string;
  productSku: string;
  quantityM2: number;
  quantityBoxes: number;
  unitCost: number;
  totalValue: number;
  warehouseLocation: string | null;
  lotNumber: string | null;
  notes: string | null;
}

export interface MaterialIssue {
  id: string;
  issueNumber: string;
  requestorType: 'PRODUCTION' | 'MAINTENANCE' | 'SALES' | 'MANUAL';
  requestorId: string | null;
  requestorName: string;
  warehouseId: string;
  warehouseName: string;
  date: string;
  status: 'DRAFT' | 'APPROVED' | 'POSTED' | 'CANCELLED';
  approvalStatus: 'PENDING' | 'APPROVED' | 'REJECTED' | null;
  items: MaterialIssueItem[];
  totalQuantity: number;
  totalValue: number;
  issuedBy: string;
  issuedByName: string;
  approvedBy: string | null;
  approvedByName: string | null;
  postedBy: string | null;
  postedByName: string | null;
  notes: string | null;
  createdAt: string;
  createdBy: string;
}

export class MaterialIssueService {
  private db = DatabaseManager.getInstance();
  private branchAccess = new BranchAccessService();

  /** SQL scope limiting material issues to warehouses in branches/companies the actor can access. */
  private issueScope(actor: NonNullable<ReturnType<typeof AuthService.requireAuth>>): { clause: string; params: unknown[] } {
    const branch = this.branchAccess.warehouseBranchScope('w', undefined, actor);
    const company = this.branchAccess.companyScope('w.company_id', actor);
    return { clause: `${branch.clause} AND ${company.clause}`, params: [...branch.params, ...company.params] };
  }

  private requireView() {
    ModuleRegistryService.assertModuleEnabled('inventory');
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'inventory.view');
    return actor;
  }

  private requireManage() {
    ModuleRegistryService.assertModuleEnabled('inventory');
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'inventory.issue');
    return actor;
  }

  private requireApprove() {
    ModuleRegistryService.assertModuleEnabled('inventory');
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'inventory.issue.approve');
    return actor;
  }

  public getAllIssues(filters?: {
    warehouseId?: string;
    status?: string;
    requestorType?: string;
    dateFrom?: string;
    dateTo?: string;
  }): MaterialIssue[] {
    const actor = this.requireView();
    const scope = this.issueScope(actor);
    const where: string[] = ['1=1', scope.clause];
    const params: unknown[] = [...scope.params];

    if (filters?.warehouseId) {
      where.push('mi.warehouse_id = ?');
      params.push(filters.warehouseId);
    }
    if (filters?.status) {
      if (filters.status === 'PENDING' || filters.status === 'APPROVED') {
        where.push(`(mi.status = ? OR (mi.status = 'DRAFT' AND mi.approval_status = ?))`);
        params.push(filters.status, filters.status);
      } else {
        where.push('mi.status = ?');
        params.push(filters.status);
      }
    }
    if (filters?.requestorType) {
      where.push('mi.requestor_type = ?');
      params.push(filters.requestorType);
    }
    if (filters?.dateFrom) {
      where.push('mi.date >= ?');
      params.push(filters.dateFrom);
    }
    if (filters?.dateTo) {
      where.push('mi.date <= ?');
      params.push(filters.dateTo);
    }

    const issues = this.db.query<any>(`
      SELECT 
        mi.id,
        mi.issue_number AS issueNumber,
        mi.requestor_type AS requestorType,
        mi.requestor_id AS requestorId,
        mi.requestor_name AS requestorName,
        mi.warehouse_id AS warehouseId,
        w.name AS warehouseName,
        mi.date,
        mi.status,
        mi.approval_status AS approvalStatus,
        mi.total_quantity AS totalQuantity,
        mi.total_value / 100.0 AS totalValue,
        u_issued.full_name AS issuedByName,
        u_approved.full_name AS approvedByName,
        u_posted.full_name AS postedByName,
        mi.notes,
        mi.created_at AS createdAt,
        mi.created_by AS createdBy
      FROM material_issues mi
      JOIN warehouses w ON mi.warehouse_id = w.id
      LEFT JOIN users u_issued ON mi.issued_by = u_issued.id
      LEFT JOIN users u_approved ON mi.approved_by = u_approved.id
      LEFT JOIN users u_posted ON mi.posted_by = u_posted.id
      WHERE ${where.join(' AND ')}
      ORDER BY mi.date DESC, mi.issue_number DESC
    `, params);

    return issues.map((issue) => ({
      ...issue,
      items: this.getIssueItems(issue.id),
    }));
  }

  private getIssueItems(issueId: string): MaterialIssueItem[] {
    return this.db.query<any>(`
      SELECT 
        id,
        issue_id AS issueId,
        product_id AS productId,
        product_name AS productName,
        product_sku AS productSku,
        quantity_m2 AS quantityM2,
        quantity_boxes AS quantityBoxes,
        unit_cost / 100.0 AS unitCost,
        total_value / 100.0 AS totalValue,
        warehouse_location AS warehouseLocation,
        lot_number AS lotNumber,
        notes
      FROM material_issue_items
      WHERE issue_id = ?
      ORDER BY created_at
    `, [issueId]).map((item) => ({
      ...item,
      unitCost: round2(item.unitCost),
      totalValue: round2(item.totalValue),
    }));
  }

  public getIssueById(id: string): MaterialIssue | null {
    const actor = this.requireView();
    const scope = this.issueScope(actor);
    const issue = this.db.query<any>(`
      SELECT 
        mi.id,
        mi.issue_number AS issueNumber,
        mi.requestor_type AS requestorType,
        mi.requestor_id AS requestorId,
        mi.requestor_name AS requestorName,
        mi.warehouse_id AS warehouseId,
        w.name AS warehouseName,
        mi.date,
        mi.status,
        mi.approval_status AS approvalStatus,
        mi.total_quantity AS totalQuantity,
        mi.total_value / 100.0 AS totalValue,
        u_issued.full_name AS issuedByName,
        u_approved.full_name AS approvedByName,
        u_posted.full_name AS postedByName,
        mi.notes,
        mi.created_at AS createdAt,
        mi.created_by AS createdBy
      FROM material_issues mi
      JOIN warehouses w ON mi.warehouse_id = w.id
      LEFT JOIN users u_issued ON mi.issued_by = u_issued.id
      LEFT JOIN users u_approved ON mi.approved_by = u_approved.id
      LEFT JOIN users u_posted ON mi.posted_by = u_posted.id
      WHERE mi.id = ? AND ${scope.clause}
    `, [id, ...scope.params])[0];

    if (!issue) return null;

    return {
      ...issue,
      totalValue: round2(issue.totalValue),
      items: this.getIssueItems(issue.id),
    };
  }

  public async createIssue(input: {
    requestorType: 'PRODUCTION' | 'MAINTENANCE' | 'SALES' | 'MANUAL';
    requestorId?: string;
    requestorName: string;
    warehouseId: string;
    items: Array<{
      productId: string;
      productName: string;
      productSku: string;
      quantityM2: number;
      quantityBoxes?: number;
      warehouseLocation?: string;
      lotNumber?: string;
      notes?: string;
    }>;
    notes?: string;
  }): Promise<MaterialIssue> {
    this.requireManage();
    const actor = AuthService.requireAuth();

    if (!input.requestorName.trim()) {
      throw new Error('اسم الجهة الطالبة مطلوب.');
    }
    if (!input.warehouseId) {
      throw new Error('المخزن مطلوب.');
    }
    if (!input.items.length) {
      throw new Error('يجب إضافة صنف واحد على الأقل.');
    }

    // نفس ضوابط المستودعات المستخدمة في بقية خدمات المخزون: فرع + شركة.
    this.branchAccess.requireWarehouseAuthorization(input.warehouseId, actor);
    const whCompany = this.db.query<{ companyId: string | null }>(
      `SELECT company_id AS companyId FROM warehouses WHERE id = ?`,
      [input.warehouseId]
    )[0];
    if (whCompany?.companyId) this.branchAccess.requireCompanyAccess(whCompany.companyId, actor);

    // Validate stock availability
    for (const item of input.items) {
      const stock = this.db.query<any>(
        `SELECT quantity_m2 - COALESCE(reserved_m2, 0) AS available
         FROM warehouse_stock
         WHERE product_id = ? AND warehouse_id = ?`,
        [item.productId, input.warehouseId]
      )[0];

      const available = Number(stock?.available || 0);
      if (available < item.quantityM2) {
        throw new Error(`الرصيد المتاح غير كافٍ للصنف ${item.productName}. المتاح: ${available}, المطلوب: ${item.quantityM2}`);
      }
    }

    const issueId = `mi_${uuidv4().substring(0, 8)}`;
    const issueNumber = this.db.nextNumber('MI');
    const date = localDateString();

    await this.db.executeDurableTransaction(async (txDb) => {
      let totalQuantity = 0;
      let totalValue = 0;

      // Calculate totals
      for (const item of input.items) {
        const product = this.db.query<any>(
          `SELECT cost_price FROM products WHERE id = ?`,
          [item.productId]
        )[0];
        const unitCost = Number(product?.cost_price || 0) / 100;
        const itemValue = round2(item.quantityM2 * unitCost);
        totalQuantity += item.quantityM2;
        totalValue += itemValue;
      }

      // Insert issue header
      txDb.run(`
        INSERT INTO material_issues (
          id, issue_number, requestor_type, requestor_id, requestor_name,
          warehouse_id, date, status, approval_status, total_quantity, total_value,
          notes, issued_by, created_by, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'DRAFT', 'PENDING', ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
      `, [
        issueId, issueNumber, input.requestorType, input.requestorId || null,
        input.requestorName, input.warehouseId, date, totalQuantity, totalValue * 100,
        input.notes || null, actor.id, actor.id
      ]);

      // Insert items
      for (const item of input.items) {
        const product = this.db.query<any>(
          `SELECT cost_price, sku FROM products WHERE id = ?`,
          [item.productId]
        )[0];
        const unitCost = Number(product?.cost_price || 0) / 100;
        const itemValue = round2(item.quantityM2 * unitCost);
        const itemId = `mii_${uuidv4().substring(0, 8)}`;

        txDb.run(`
          INSERT INTO material_issue_items (
            id, issue_id, product_id, product_name, product_sku,
            quantity_m2, quantity_boxes, unit_cost, total_value,
            warehouse_location, lot_number, notes
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `, [
          itemId, issueId, item.productId, item.productName, product?.sku || '',
          item.quantityM2, item.quantityBoxes || 0, unitCost * 100, itemValue * 100,
          item.warehouseLocation || null, item.lotNumber || null, item.notes || null
        ]);
      }

    });

    return this.getIssueById(issueId)!;
  }

  public async approveIssue(issueId: string): Promise<void> {
    const actor = this.requireApprove();
    const issue = this.getIssueById(issueId);
    if (!issue) throw new Error('إذن الصرف غير موجود.');
    if (issue.status !== 'DRAFT' || issue.approvalStatus !== 'PENDING') {
      throw new Error('إذن الصرف ليس بانتظار الاعتماد.');
    }
    if (issue.createdBy === actor.id) {
      throw new Error('لا يمكن لمنشئ الإذن اعتماده.');
    }

    await this.db.executeDurableTransaction(async (txDb) => {
      txDb.run(`
        UPDATE material_issues
        SET approval_status = 'APPROVED', approved_by = ?, approved_at = CURRENT_TIMESTAMP
        WHERE id = ? AND approval_status = 'PENDING'
      `, [actor.id, issueId]);
    });
  }

  public async rejectIssue(issueId: string, reason?: string): Promise<void> {
    const actor = this.requireApprove();
    const issue = this.getIssueById(issueId);
    if (!issue) throw new Error('إذن الصرف غير موجود.');
    if (issue.status !== 'DRAFT' || issue.approvalStatus !== 'PENDING') {
      throw new Error('إذن الصرف ليس بانتظار الاعتماد.');
    }

    await this.db.executeDurableTransaction(async (txDb) => {
      txDb.run(`
        UPDATE material_issues
        SET approval_status = 'REJECTED', status = 'CANCELLED',
            rejected_by = ?, rejected_at = CURRENT_TIMESTAMP, rejection_reason = ?
        WHERE id = ? AND approval_status = 'PENDING'
      `, [actor.id, reason || null, issueId]);
    });
  }

  public async postIssue(issueId: string): Promise<void> {
    const actor = this.requireManage();
    const issue = this.getIssueById(issueId);
    if (!issue) throw new Error('إذن الصرف غير موجود.');
    if (issue.status !== 'DRAFT' || issue.approvalStatus !== 'APPROVED') {
      throw new Error('إذن الصرف غير معتمد.');
    }

    await this.db.executeDurableTransaction(async (txDb) => {
      this.applyIssuePosting(txDb, issue, actor);

      // Update issue status
      txDb.run(`
        UPDATE material_issues
        SET status = 'POSTED', posted_by = ?, posted_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `, [actor.id, issueId]);
    });
  }

  /**
   * Stock + costing + ledger effects of posting an issue. Shared by the approval workflow (`postIssue`)
   * and by policy-approved system issues (`postSystemIssue`).
   */
  private applyIssuePosting(
    txDb: DatabaseManager,
    issue: { id: string; issueNumber: string; date: string; warehouseId: string; items: MaterialIssueItem[] },
    actor: { id: string },
    reservationCredit?: Map<string, number>
  ): void {
    const issueId = issue.id;
    const holdFor = (productId: string, reserved: number) => {
      const credit = reservationCredit?.get(productId) ?? 0;
      return Math.min(Math.max(0, credit), Math.max(0, reserved));
    };
    // Re-validate stock availability. A system issue may cover its own active reservation.
    for (const item of issue.items) {
      const stock = txDb.query<{ quantity: number; reserved: number }>(
        `SELECT quantity_m2 AS quantity, COALESCE(reserved_m2, 0) AS reserved
         FROM warehouse_stock
         WHERE product_id = ? AND warehouse_id = ?`,
        [item.productId, issue.warehouseId]
      )[0];
      const onHand = Number(stock?.quantity || 0);
      const reserved = Number(stock?.reserved || 0);
      const hold = holdFor(item.productId, reserved);
      const available = onHand - reserved + hold;
      if (available + (hold > 0 ? 1e-6 : 0) < item.quantityM2) {
        throw new Error(`الرصيد المتاح غير كافٍ للصنف ${item.productName}.`);
      }
    }

    const whRow = txDb.query<{ branch_id: string | null }>(
      `SELECT branch_id FROM warehouses WHERE id = ?`,
      [issue.warehouseId]
    )[0];
    const branchId = whRow?.branch_id ?? undefined;

    // Create inventory transactions and update stock
    const credited = new Set<string>();
    for (const item of issue.items) {
      const transactionId = `tx_${uuidv4().substring(0, 8)}`;
      const transactionNumber = txDb.nextNumber('TX-ISSUE');
      let hold = 0;
      if ((reservationCredit?.get(item.productId) ?? 0) > 0 && !credited.has(item.productId)) {
        const reserved = Number(txDb.query<{ reserved: number }>(
          `SELECT COALESCE(reserved_m2, 0) AS reserved FROM warehouse_stock WHERE product_id = ? AND warehouse_id = ?`,
          [item.productId, issue.warehouseId]
        )[0]?.reserved || 0);
        hold = holdFor(item.productId, reserved);
        credited.add(item.productId);
      }

      // Update warehouse stock. The reserved share belongs to this issue and is consumed with it.
      txDb.run(`
        UPDATE warehouse_stock
        SET quantity_m2 = quantity_m2 - ?, reserved_m2 = MAX(0, reserved_m2 - ?), last_updated = CURRENT_TIMESTAMP
        WHERE product_id = ? AND warehouse_id = ?
      `, [item.quantityM2, hold, item.productId, issue.warehouseId]);

      // Create inventory transaction
      txDb.run(`
        INSERT INTO inventory_transactions (
          id, transaction_number, type, product_id, warehouse_id, quantity_m2,
          boxes_count, unit_cost, total_cost, reference_type, reference_id,
          notes, performed_by, created_at
        ) VALUES (?, ?, 'ADJUSTMENT_SUB', ?, ?, ?, ?, ?, ?, 'MATERIAL_ISSUE', ?, ?, ?, CURRENT_TIMESTAMP)
      `, [
        transactionId, transactionNumber, item.productId, issue.warehouseId,
        -item.quantityM2, -(item.quantityBoxes ?? 0), item.unitCost * 100, item.totalValue * 100,
        issueId, `صرف مواد - ${issue.issueNumber}`, actor.id
      ]);

      new BusinessRecordSyncService(txDb).capture(txDb, 'inventory_transaction', transactionId, 'CREATE');

      // Handle FIFO costing
      const fifoEnabled = InventoryCostingService.costingMethod(txDb) === 'FIFO';
      if (fifoEnabled) {
        try {
          const fifoPlan = InventoryCostingService.planFifo(txDb, item.productId, issue.warehouseId, item.quantityM2);
          if (fifoPlan) {
            InventoryCostingService.consumeFifo(txDb, transactionId, fifoPlan);
          }
        } catch (e) {
          const layerCount = txDb.query<{ c: number }>(
            `SELECT COUNT(*) AS c FROM inventory_cost_layers WHERE product_id = ? AND warehouse_id = ?`,
            [item.productId, issue.warehouseId]
          )[0]?.c ?? 0;
          if (layerCount > 0) throw e;
        }
      }

      // Deplete expiry lots FEFO so tracked shelf-life stock actually runs down.
      ExpiryService.consumeFefoOn(txDb, item.productId, item.quantityM2, issue.warehouseId);

      // Post ledger entry
      postLedgerEntry(txDb.getDatabase(), {
        date: issue.date,
        description: `Material issue ${issue.issueNumber}: ${item.productName}`,
        referenceType: 'MATERIAL_ISSUE',
        referenceId: issueId,
        branchId,
        createdBy: actor.id,
        lines: [
          { accountCode: '5201', debit: item.totalValue, credit: 0 }, // Cost of goods sold
          { accountCode: '1104', debit: 0, credit: item.totalValue }, // Inventory
        ],
      });
    }

  }

  /**
   * Create AND post a material issue in one transaction without the manual approval step.
   * Only for system-triggered consumption that was authorised by configuration
   * (e.g. a restaurant recipe flagged "deduct stock on billing"); the issue is stamped APPROVED by SYSTEM.
   * Requires only an authenticated user with access to the warehouse — not the inventory.issue permission.
   */
  public async postSystemIssue(input: {
    requestorType: 'SALES' | 'PRODUCTION';
    requestorId: string;
    requestorName: string;
    warehouseId: string;
    items: Array<{ productId: string; quantity: number; notes?: string }>;
    notes?: string;
    /** Active stock_reservations rows this issue is allowed to consume (same order and warehouse). */
    coveredReservationIds?: string[];
  }): Promise<MaterialIssue> {
    ModuleRegistryService.assertModuleEnabled('inventory');
    const actor = AuthService.requireAuth();
    if (!input.items.length) throw new Error('لا توجد أصناف للصرف.');
    this.branchAccess.requireWarehouseAuthorization(input.warehouseId, actor);

    const issueId = `mi_${uuidv4().substring(0, 8)}`;
    const issueNumber = this.db.nextNumber('MI');
    const date = localDateString();

    // Merge duplicate products so stock validation is exact.
    const merged = new Map<string, { quantity: number; notes?: string }>();
    for (const it of input.items) {
      if (!(it.quantity > 0)) continue;
      const cur = merged.get(it.productId);
      merged.set(it.productId, { quantity: (cur?.quantity ?? 0) + it.quantity, notes: it.notes ?? cur?.notes });
    }
    if (merged.size === 0) throw new Error('كميات الصرف غير صالحة.');

    await this.db.executeDurableTransaction(async (txDb) => {
      const rows: MaterialIssueItem[] = [];
      let totalQuantity = 0;
      let totalValue = 0;
      for (const [productId, line] of merged) {
        const product = txDb.query<any>(`SELECT name, sku, cost_price FROM products WHERE id = ?`, [productId])[0];
        if (!product) throw new Error(`المنتج ${productId} غير موجود.`);
        const unitCost = Number(product.cost_price || 0) / 100;
        const itemValue = round2(line.quantity * unitCost);
        totalQuantity += line.quantity;
        totalValue += itemValue;
        rows.push({
          id: `mii_${uuidv4().substring(0, 8)}`, issueId, productId, productName: product.name, productSku: product.sku || '',
          quantityM2: line.quantity, quantityBoxes: 0, unitCost, totalValue: itemValue,
          warehouseLocation: null, lotNumber: null, notes: line.notes ?? null,
        });
      }

      txDb.run(`
        INSERT INTO material_issues (
          id, issue_number, requestor_type, requestor_id, requestor_name,
          warehouse_id, date, status, approval_status, total_quantity, total_value,
          notes, issued_by, created_by, approved_by, approved_at, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'DRAFT', 'APPROVED', ?, ?, ?, ?, ?, NULL, NULL, CURRENT_TIMESTAMP)
      `, [issueId, issueNumber, input.requestorType, input.requestorId, input.requestorName, input.warehouseId, date,
        totalQuantity, totalValue * 100, input.notes || null, actor.id, actor.id]);

      for (const r of rows) {
        txDb.run(`
          INSERT INTO material_issue_items (
            id, issue_id, product_id, product_name, product_sku,
            quantity_m2, quantity_boxes, unit_cost, total_value,
            warehouse_location, lot_number, notes
          ) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, NULL, NULL, ?)
        `, [r.id, issueId, r.productId, r.productName, r.productSku, r.quantityM2, r.unitCost * 100, r.totalValue * 100, r.notes]);
      }

      const credit = new Map<string, number>();
      const consumedIds: string[] = [];
      if (input.coveredReservationIds?.length) {
        const placeholders = input.coveredReservationIds.map(() => '?').join(',');
        const held = txDb.query<{ id: string; productId: string; quantity: number }>(
          `SELECT id, product_id AS productId, quantity_m2 AS quantity
           FROM stock_reservations
           WHERE id IN (${placeholders}) AND status = 'ACTIVE'
             AND reference_type = 'ORDER' AND reference_id = ? AND warehouse_id = ?`,
          [...input.coveredReservationIds, input.requestorId, input.warehouseId]
        );
        for (const row of held) {
          credit.set(row.productId, (credit.get(row.productId) ?? 0) + Number(row.quantity));
          consumedIds.push(row.id);
        }
      }
      for (const [productId, quantity] of [...credit]) {
        if (merged.has(productId)) continue;
        txDb.run(
          `UPDATE warehouse_stock SET reserved_m2 = MAX(0, reserved_m2 - ?), last_updated = CURRENT_TIMESTAMP
           WHERE product_id = ? AND warehouse_id = ?`,
          [quantity, productId, input.warehouseId]
        );
        credit.delete(productId);
      }

      this.applyIssuePosting(txDb, { id: issueId, issueNumber, date, warehouseId: input.warehouseId, items: rows }, actor, credit);

      if (consumedIds.length) {
        const now = new Date().toISOString();
        for (const id of consumedIds) {
          txDb.run(
            `UPDATE stock_reservations SET status = 'CONSUMED', released_at = ? WHERE id = ? AND status = 'ACTIVE'`,
            [now, id]
          );
        }
      }

      txDb.run(`
        UPDATE material_issues SET status = 'POSTED', posted_by = ?, posted_at = CURRENT_TIMESTAMP WHERE id = ?
      `, [actor.id, issueId]);
    });

    return this.getIssueById(issueId)!;
  }

  /**
   * Put (part of) the stock of a POSTED issue back, in one transaction: warehouse stock, an ADJUSTMENT_ADD movement at the
   * original cost, FIFO layer restoration and the reversing ledger entry (Dr inventory / Cr cost of goods).
   * Never restores more than was issued minus what was already restored. Expiry-lot balances are NOT re-created.
   */
  public async postSystemReturn(input: {
    issueId: string;
    lines: Array<{ productId: string; quantity: number }>;
    notes?: string;
  }): Promise<void> {
    ModuleRegistryService.assertModuleEnabled('inventory');
    const actor = AuthService.requireAuth();
    const issue = this.getIssueById(input.issueId);
    if (!issue) throw new Error('إذن الصرف غير موجود.');
    if (issue.status !== 'POSTED') throw new Error('لا يمكن رد مكونات من إذن صرف غير مرحّل.');
    this.branchAccess.requireWarehouseAuthorization(issue.warehouseId, actor);

    const merged = new Map<string, number>();
    for (const l of input.lines) if (l.quantity > 0) merged.set(l.productId, (merged.get(l.productId) ?? 0) + l.quantity);
    if (merged.size === 0) throw new Error('كميات الرد غير صالحة.');

    await this.db.executeDurableTransaction(async (txDb) => {
      const whRow = txDb.query<{ branch_id: string | null }>(`SELECT branch_id FROM warehouses WHERE id = ?`, [issue.warehouseId])[0];
      const branchId = whRow?.branch_id ?? undefined;
      for (const [productId, quantity] of merged) {
        const out = txDb.query<any>(
          `SELECT id, quantity_m2, unit_cost FROM inventory_transactions
           WHERE reference_type = 'MATERIAL_ISSUE' AND reference_id = ? AND product_id = ? AND type = 'ADJUSTMENT_SUB' LIMIT 1`,
          [input.issueId, productId]
        )[0];
        if (!out) throw new Error('لم يُعثر على حركة الصرف الأصلية لأحد المكونات.');
        const issued = Math.abs(Number(out.quantity_m2));
        const restored = Number(txDb.query<any>(
          `SELECT COALESCE(SUM(quantity_m2), 0) AS q FROM inventory_transactions
           WHERE reference_type = 'MATERIAL_ISSUE_RETURN' AND reference_id = ? AND product_id = ?`,
          [input.issueId, productId]
        )[0]?.q) || 0;
        if (quantity > issued - restored + 0.0005) {
          throw new Error(`كمية الرد تتجاوز المصروف الأصلي للمكوّن (المصروف ${issued}، المردود سابقًا ${restored}).`);
        }

        const unitCostMinor = Number(out.unit_cost);
        const valueMajor = round2(quantity * (unitCostMinor / 100));
        const transactionId = `tx_${uuidv4().substring(0, 8)}`;
        txDb.run(
          `UPDATE warehouse_stock SET quantity_m2 = quantity_m2 + ?, last_updated = CURRENT_TIMESTAMP WHERE product_id = ? AND warehouse_id = ?`,
          [quantity, productId, issue.warehouseId]
        );
        txDb.run(
          `INSERT INTO inventory_transactions (
             id, transaction_number, type, product_id, warehouse_id, quantity_m2, boxes_count, unit_cost, total_cost,
             reference_type, reference_id, notes, performed_by, created_at
           ) VALUES (?, ?, 'ADJUSTMENT_ADD', ?, ?, ?, 0, ?, ?, 'MATERIAL_ISSUE_RETURN', ?, ?, ?, CURRENT_TIMESTAMP)`,
          [transactionId, txDb.nextNumber('TX-ISSUE-RET'), productId, issue.warehouseId, quantity, unitCostMinor,
            Math.round(valueMajor * 100), input.issueId, input.notes || `رد مواد - ${issue.issueNumber}`, actor.id]
        );
        new BusinessRecordSyncService(txDb).capture(txDb, 'inventory_transaction', transactionId, 'CREATE');

        if (InventoryCostingService.costingMethod(txDb) === 'FIFO') {
          InventoryCostingService.restoreIssue(txDb, out.id, quantity);
        }

        postLedgerEntry(txDb.getDatabase(), {
          date: localDateString(),
          description: `Material issue return ${issue.issueNumber}: ${productId}`,
          referenceType: 'MATERIAL_ISSUE_RETURN',
          referenceId: input.issueId,
          branchId,
          createdBy: actor.id,
          lines: [
            { accountCode: '1104', debit: valueMajor, credit: 0 }, // Inventory
            { accountCode: '5201', debit: 0, credit: valueMajor }, // Cost of goods sold
          ],
        });
      }
    });
  }

  public async cancelIssue(issueId: string, reason?: string): Promise<void> {
    const actor = this.requireManage();
    const issue = this.getIssueById(issueId);
    if (!issue) throw new Error('إذن الصرف غير موجود.');
    if (issue.status === 'POSTED') {
      throw new Error('لا يمكن إلغاء إذن صرف مرحّل.');
    }
    if (issue.status === 'CANCELLED') {
      throw new Error('إذن الصرف ملغى بالفعل.');
    }

    await this.db.executeDurableTransaction(async (txDb) => {
      txDb.run(`
        UPDATE material_issues
        SET status = 'CANCELLED', cancelled_by = ?, cancelled_at = CURRENT_TIMESTAMP, cancellation_reason = ?
        WHERE id = ?
      `, [actor.id, reason || null, issueId]);
    });
  }

  public getIssueStats(): {
    totalIssues: number;
    pendingApproval: number;
    postedToday: number;
    totalValue: number;
  } {
    const actor = this.requireView();
    const scope = this.issueScope(actor);
    const today = localDateString();

    const stats = this.db.query<any>(`
      SELECT
        COUNT(*) AS totalIssues,
        SUM(CASE WHEN mi.approval_status = 'PENDING' AND mi.status = 'DRAFT' THEN 1 ELSE 0 END) AS pendingApproval,
        SUM(CASE WHEN mi.status = 'POSTED' AND mi.date = ? THEN 1 ELSE 0 END) AS postedToday,
        SUM(CASE WHEN mi.status = 'POSTED' THEN mi.total_value ELSE 0 END) / 100.0 AS totalValue
      FROM material_issues mi
      JOIN warehouses w ON mi.warehouse_id = w.id
      WHERE ${scope.clause}
    `, [today, ...scope.params])[0];

    return {
      totalIssues: Number(stats?.totalIssues || 0),
      pendingApproval: Number(stats?.pendingApproval || 0),
      postedToday: Number(stats?.postedToday || 0),
      totalValue: round2(Number(stats?.totalValue || 0)),
    };
  }
}
