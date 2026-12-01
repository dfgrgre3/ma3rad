import { v4 as uuidv4 } from 'uuid';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { postLedgerEntry } from '../../../database/repositories/ledger';
import { localDateString } from '../../../utils/shared/date';
import { round2 } from '../finance/financials';
import { AuthService } from '../auth/AuthService';
import { PermissionService } from '../auth/PermissionService';
import { ModuleRegistryService } from '../config/ModuleRegistryService';
import { InventoryCostingService } from './InventoryCostingService';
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
    this.requireView();
    const where: string[] = ['1=1'];
    const params: unknown[] = [];

    if (filters?.warehouseId) {
      where.push('mi.warehouse_id = ?');
      params.push(filters.warehouseId);
    }
    if (filters?.status) {
      where.push('mi.status = ?');
      params.push(filters.status);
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
    this.requireView();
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
      WHERE mi.id = ?
    `, [id])[0];

    if (!issue) return null;

    return {
      ...issue,
      totalValue: round2(issue.totalValue),
      items: this.getIssueItems(issue.id),
    };
  }

  public createIssue(input: {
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
  }): MaterialIssue {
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

    this.db.executeFinancialTransaction((txDb) => {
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

  public approveIssue(issueId: string): void {
    const actor = this.requireApprove();
    const issue = this.getIssueById(issueId);
    if (!issue) throw new Error('إذن الصرف غير موجود.');
    if (issue.status !== 'DRAFT' || issue.approvalStatus !== 'PENDING') {
      throw new Error('إذن الصرف ليس بانتظار الاعتماد.');
    }
    if (issue.createdBy === actor.id) {
      throw new Error('لا يمكن لمنشئ الإذن اعتماده.');
    }

    this.db.executeFinancialTransaction((txDb) => {
      txDb.run(`
        UPDATE material_issues
        SET approval_status = 'APPROVED', approved_by = ?, approved_at = CURRENT_TIMESTAMP
        WHERE id = ? AND approval_status = 'PENDING'
      `, [actor.id, issueId]);
    });
  }

  public rejectIssue(issueId: string, reason?: string): void {
    const actor = this.requireApprove();
    const issue = this.getIssueById(issueId);
    if (!issue) throw new Error('إذن الصرف غير موجود.');
    if (issue.status !== 'DRAFT' || issue.approvalStatus !== 'PENDING') {
      throw new Error('إذن الصرف ليس بانتظار الاعتماد.');
    }

    this.db.executeFinancialTransaction((txDb) => {
      txDb.run(`
        UPDATE material_issues
        SET approval_status = 'REJECTED', status = 'CANCELLED',
            rejected_by = ?, rejected_at = CURRENT_TIMESTAMP, rejection_reason = ?
        WHERE id = ? AND approval_status = 'PENDING'
      `, [actor.id, reason || null, issueId]);
    });
  }

  public postIssue(issueId: string): void {
    const actor = this.requireManage();
    const issue = this.getIssueById(issueId);
    if (!issue) throw new Error('إذن الصرف غير موجود.');
    if (issue.status !== 'DRAFT' || issue.approvalStatus !== 'APPROVED') {
      throw new Error('إذن الصرف غير معتمد.');
    }

    this.db.executeFinancialTransaction((txDb) => {
      // Re-validate stock availability
      for (const item of issue.items) {
        const stock = txDb.query<any>(
          `SELECT quantity_m2 - COALESCE(reserved_m2, 0) AS available
           FROM warehouse_stock
           WHERE product_id = ? AND warehouse_id = ?`,
          [item.productId, issue.warehouseId]
        )[0];

        const available = Number(stock?.available || 0);
        if (available < item.quantityM2) {
          throw new Error(`الرصيد المتاح غير كافٍ للصنف ${item.productName}.`);
        }
      }

      // Create inventory transactions and update stock
      for (const item of issue.items) {
        const transactionId = `tx_${uuidv4().substring(0, 8)}`;
        const transactionNumber = txDb.nextNumber('TX-ISSUE');

        // Update warehouse stock
        txDb.run(`
          UPDATE warehouse_stock
          SET quantity_m2 = quantity_m2 - ?, updated_at = CURRENT_TIMESTAMP
          WHERE product_id = ? AND warehouse_id = ?
        `, [item.quantityM2, item.productId, issue.warehouseId]);

        // Create inventory transaction
        txDb.run(`
          INSERT INTO inventory_transactions (
            id, transaction_number, type, product_id, warehouse_id, quantity_m2,
            boxes_count, unit_cost, total_cost, reference_type, reference_id,
            notes, performed_by, created_at
          ) VALUES (?, ?, 'MATERIAL_ISSUE', ?, ?, ?, ?, ?, ?, 'MATERIAL_ISSUE', ?, ?, ?, CURRENT_TIMESTAMP)
        `, [
          transactionId, transactionNumber, item.productId, issue.warehouseId,
          -item.quantityM2, -item.quantityBoxes, item.unitCost * 100, item.totalValue * 100,
          issueId, `صرف مواد - ${issue.issueNumber}`, actor.id
        ]);

        new BusinessRecordSyncService(txDb).capture(txDb, 'inventory_transaction', transactionId, 'CREATE');

        // Handle FIFO costing
        const fifoEnabled = InventoryCostingService.costingMethod(txDb) === 'FIFO';
        if (fifoEnabled) {
          const fifoPlan = InventoryCostingService.planFifo(txDb, item.productId, issue.warehouseId, item.quantityM2);
          if (fifoPlan) {
            InventoryCostingService.consumeFifo(txDb, transactionId, fifoPlan);
          }
        }

        // Post ledger entry
        postLedgerEntry(txDb.getDatabase(), {
          date: issue.date,
          description: `Material issue ${issue.issueNumber}: ${item.productName}`,
          referenceType: 'MATERIAL_ISSUE',
          referenceId: issueId,
          createdBy: actor.id,
          lines: [
            { accountCode: '5201', debit: item.totalValue, credit: 0 }, // Cost of goods sold
            { accountCode: '1104', debit: 0, credit: item.totalValue }, // Inventory
          ],
        });
      }

      // Update issue status
      txDb.run(`
        UPDATE material_issues
        SET status = 'POSTED', posted_by = ?, posted_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `, [actor.id, issueId]);
    });
  }

  public cancelIssue(issueId: string, reason?: string): void {
    const actor = this.requireManage();
    const issue = this.getIssueById(issueId);
    if (!issue) throw new Error('إذن الصرف غير موجود.');
    if (issue.status === 'POSTED') {
      throw new Error('لا يمكن إلغاء إذن صرف مرحّل.');
    }
    if (issue.status === 'CANCELLED') {
      throw new Error('إذن الصرف ملغى بالفعل.');
    }

    this.db.executeFinancialTransaction((txDb) => {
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
    this.requireView();
    const today = localDateString();

    const stats = this.db.query<any>(`
      SELECT 
        COUNT(*) AS totalIssues,
        SUM(CASE WHEN approval_status = 'PENDING' AND status = 'DRAFT' THEN 1 ELSE 0 END) AS pendingApproval,
        SUM(CASE WHEN status = 'POSTED' AND date = ? THEN 1 ELSE 0 END) AS postedToday,
        SUM(CASE WHEN status = 'POSTED' THEN total_value ELSE 0 END) / 100.0 AS totalValue
      FROM material_issues
    `, [today])[0];

    return {
      totalIssues: Number(stats?.totalIssues || 0),
      pendingApproval: Number(stats?.pendingApproval || 0),
      postedToday: Number(stats?.postedToday || 0),
      totalValue: round2(Number(stats?.totalValue || 0)),
    };
  }
}
