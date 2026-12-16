import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { v4 as uuidv4 } from 'uuid';
import { AuthService } from '../auth/AuthService';
import { PermissionService } from '../auth/PermissionService';
import { BranchAccessService } from '../auth/BranchAccessService';
import { localDateString } from '../../../utils/shared/date';
import { postLedgerEntry } from '../../../database/repositories/ledger';
import { round2 } from '../finance/financials';
import { InventoryCostingService } from '../inventory/InventoryCostingService';
import { InventoryLocationStockService } from '../inventory/InventoryLocationStockService';
import { BusinessRecordSyncService } from '../../../sync/BusinessRecordSyncService';
import { getProductUnitLabel } from '../../../utils/products/productUnits';
import { unscaleMoneyRow } from '../../../utils/money';

const PURCHASE_RETURN_MONEY_FIELDS = ['total_amount', 'refunded_amount', 'remaining_to_balance'] as const;
const PURCHASE_RETURN_ITEM_MONEY_FIELDS = ['unit_cost', 'total_refund'] as const;
const PURCHASE_INVOICE_MONEY_FIELDS = [
  'subtotal', 'discount_amount', 'tax_amount', 'shipping_cost', 'total_amount',
  'paid_amount', 'remaining_amount',
] as const;

export interface ReturnablePurchaseItem {
  productId: string;
  productName: string;
  grade: string;
  unitCost: number;
  purchasedM2: number;
  returnedM2: number;
  returnableM2: number;
  metersPerBox: number;
  productType: 'CERAMIC' | 'GENERAL';
  baseUnit?: string;
  customUnit?: string;
}

export type PurchaseRefundMethod = 'CASH' | 'BALANCE';

export interface PurchaseReturnRow {
  id: string;
  returnNumber: string;
  originalPurchaseId: string;
  originalInvoiceNumber: string;
  supplierId: string;
  supplierName?: string;
  warehouseId: string;
  warehouseName?: string;
  date: string;
  totalAmount: number;
  refundedAmount: number;
  remainingToBalance: number;
  /** مستخلص من refunded_amount: نقدي إن وُجد مبلغ مردود وإلا خصم من حساب المورد. */
  refundMethod: PurchaseRefundMethod;
  reason: string;
  createdByName?: string;
  createdAt: string;
  itemsCount?: number;
}

export interface PurchaseReturnStats {
  count: number;
  totalAmount: number;
  cashRefunded: number;
  creditedToBalance: number;
  todayCount: number;
  todayAmount: number;
}

type RawReturnRow = Omit<PurchaseReturnRow, 'refundMethod'>;

export interface CreatePurchaseReturnDTO {
  purchaseId: string;
  reason: string;
  refundMethod: 'CASH' | 'BALANCE';
  items: { productId: string; quantityM2: number; boxesCount?: number }[];
  idempotencyKey?: string;
}

type PreparedPurchaseReturnItem = Pick<
  ReturnablePurchaseItem,
  'productId' | 'productName' | 'grade' | 'unitCost'
> & {
  quantityM2: number;
  boxesCount: number;
  totalRefund: number;
};

export class PurchaseReturnService {
  private db = DatabaseManager.getInstance();
  private branchAccess = new BranchAccessService();

  private requirePurchasesView(): ReturnType<typeof AuthService.requireAuth> {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'ui.purchases.returns.view');
    return actor;
  }

  private purchaseScope(actor: ReturnType<typeof AuthService.requireAuth>) {
    return {
      branch: this.branchAccess.sqlScope('pi.branch_id', 'w.branch_id', actor),
      company: this.branchAccess.companyScope('COALESCE(pi.company_id, b.company_id)', actor),
    };
  }

  private readReturnableItems(purchaseId: string): ReturnablePurchaseItem[] {
    return this.db.query<any>(`
      SELECT pii.product_id AS productId, pii.product_name AS productName, pii.grade,
        pii.unit_cost / 100.0 AS unitCost, pii.quantity_m2 AS purchasedM2,
        COALESCE(SUM(pri.quantity_m2), 0) AS returnedM2,
        COALESCE(p.meters_per_box, 1.44) AS metersPerBox,
        COALESCE(p.product_type, 'CERAMIC') AS productType,
        p.base_unit AS baseUnit, p.custom_unit AS customUnit
      FROM purchase_invoice_items pii
      LEFT JOIN products p ON p.id = pii.product_id
      LEFT JOIN purchase_returns pr ON pr.original_purchase_id = pii.purchase_id
      LEFT JOIN purchase_return_items pri ON pri.return_id = pr.id AND pri.product_id = pii.product_id
      WHERE pii.purchase_id = ?
      GROUP BY pii.id
    `, [purchaseId]).map((row) => {
      const purchasedM2 = Number(row.purchasedM2) || 0;
      const returnedM2 = Number(row.returnedM2) || 0;
      const metersPerBox = Number(row.metersPerBox) || 1.44;
      return {
        ...row,
        purchasedM2,
        returnedM2,
        metersPerBox,
        returnableM2: round2(Math.max(0, purchasedM2 - returnedM2)),
      };
    });
  }

  /** طريقة التسوية مستخلصة من المبلغ المردود فعليًا (نقدي) أو المرحّل لحساب المورد. */
  private inferRefundMethod(row: { refundedAmount: number }): PurchaseRefundMethod {
    return Number(row.refundedAmount) > 0 ? 'CASH' : 'BALANCE';
  }

  private buildReturnsQuery(
    actor: ReturnType<typeof AuthService.requireAuth>,
    search: string,
    dateFrom?: string,
    dateTo?: string
  ): { sql: string; params: any[] } {
    const scope = this.purchaseScope(actor);
    let sql = `
      SELECT pr.*, s.name AS supplierName, w.name AS warehouseName, u.full_name AS createdByName,
        (SELECT COUNT(*) FROM purchase_return_items i WHERE i.return_id = pr.id) AS itemsCount
      FROM purchase_returns pr
      JOIN suppliers s ON s.id = pr.supplier_id
      JOIN warehouses w ON w.id = pr.warehouse_id
      JOIN purchase_invoices pi ON pi.id = pr.original_purchase_id
      LEFT JOIN branches b ON b.id = COALESCE(pi.branch_id, w.branch_id)
      LEFT JOIN users u ON u.id = pr.created_by
      WHERE ${scope.branch.clause} AND ${scope.company.clause}
    `;
    const params: any[] = [...scope.branch.params, ...scope.company.params];
    if (search.trim()) {
      sql += ` AND (pr.return_number LIKE ? OR pr.original_invoice_number LIKE ? OR s.name LIKE ? OR pr.reason LIKE ?)`;
      const term = `%${search.trim()}%`;
      params.push(term, term, term, term);
    }
    if (dateFrom) {
      sql += ` AND pr.date >= ?`;
      params.push(dateFrom);
    }
    if (dateTo) {
      sql += ` AND pr.date <= ?`;
      params.push(dateTo);
    }
    sql += ` ORDER BY pr.date DESC, pr.created_at DESC`;
    return { sql, params };
  }

  private mapReturnRows(rows: RawReturnRow[]): PurchaseReturnRow[] {
    return rows.map((row) => {
      const unscaled = unscaleMoneyRow(row, PURCHASE_RETURN_MONEY_FIELDS);
      return { ...unscaled, refundMethod: this.inferRefundMethod(unscaled) };
    });
  }

  public getAllReturns(search = '', dateFrom?: string, dateTo?: string): PurchaseReturnRow[] {
    const actor = this.requirePurchasesView();
    const { sql, params } = this.buildReturnsQuery(actor, search, dateFrom, dateTo);
    return this.mapReturnRows(this.db.query<RawReturnRow>(sql, params));
  }

  public async getAllReturnsAsync(search = '', dateFrom?: string, dateTo?: string): Promise<PurchaseReturnRow[]> {
    const actor = this.requirePurchasesView();
    const { sql, params } = this.buildReturnsQuery(actor, search, dateFrom, dateTo);
    return this.mapReturnRows(await this.db.queryAsync<RawReturnRow>(sql, params));
  }

  private readReturnById(
    id: string,
    actor: ReturnType<typeof AuthService.requireAuth>
  ): (PurchaseReturnRow & { items: any[] }) | null {
    const scope = this.purchaseScope(actor);
    const row = this.db.query<RawReturnRow>(`
      SELECT pr.*, s.name AS supplierName, w.name AS warehouseName, u.full_name AS createdByName
      FROM purchase_returns pr
      JOIN suppliers s ON s.id = pr.supplier_id
      JOIN warehouses w ON w.id = pr.warehouse_id
      JOIN purchase_invoices pi ON pi.id = pr.original_purchase_id
      LEFT JOIN branches b ON b.id = COALESCE(pi.branch_id, w.branch_id)
      LEFT JOIN users u ON u.id = pr.created_by
      WHERE pr.id = ? AND ${scope.branch.clause} AND ${scope.company.clause}
    `, [id, ...scope.branch.params, ...scope.company.params])[0];
    if (!row) return null;
    const unscaledRow = unscaleMoneyRow(row, PURCHASE_RETURN_MONEY_FIELDS);
    const items = this.db.query(`
      SELECT pri.id, pri.product_id AS productId, pri.product_name AS productName, pri.grade,
             pri.quantity_m2 AS quantityM2, pri.boxes_count AS boxesCount,
             pri.unit_cost / 100.0 AS unitCost, pri.total_refund / 100.0 AS totalRefund,
             COALESCE(p.product_type, 'CERAMIC') AS productType,
             p.base_unit AS baseUnit, p.custom_unit AS customUnit
      FROM purchase_return_items pri
      LEFT JOIN products p ON p.id = pri.product_id
      WHERE pri.return_id = ?
    `, [id]);
    return { ...unscaledRow, refundMethod: this.inferRefundMethod(unscaledRow), items };
  }

  private async readReturnByIdAsync(
    id: string,
    actor: ReturnType<typeof AuthService.requireAuth>
  ): Promise<(PurchaseReturnRow & { items: any[] }) | null> {
    const scope = this.purchaseScope(actor);
    const [rows, items] = await Promise.all([
      this.db.queryAsync<RawReturnRow>(`
      SELECT pr.*, s.name AS supplierName, w.name AS warehouseName, u.full_name AS createdByName
      FROM purchase_returns pr
      JOIN suppliers s ON s.id = pr.supplier_id
      JOIN warehouses w ON w.id = pr.warehouse_id
      JOIN purchase_invoices pi ON pi.id = pr.original_purchase_id
      LEFT JOIN branches b ON b.id = COALESCE(pi.branch_id, w.branch_id)
      LEFT JOIN users u ON u.id = pr.created_by
      WHERE pr.id = ? AND ${scope.branch.clause} AND ${scope.company.clause}
    `, [id, ...scope.branch.params, ...scope.company.params]),
      this.db.queryAsync(`
      SELECT pri.id, pri.product_id AS productId, pri.product_name AS productName, pri.grade,
             pri.quantity_m2 AS quantityM2, pri.boxes_count AS boxesCount,
             pri.unit_cost / 100.0 AS unitCost, pri.total_refund / 100.0 AS totalRefund,
             COALESCE(p.product_type, 'CERAMIC') AS productType,
             p.base_unit AS baseUnit, p.custom_unit AS customUnit
      FROM purchase_return_items pri
      LEFT JOIN products p ON p.id = pri.product_id
      WHERE pri.return_id = ?
    `, [id]),
    ]);
    const row = rows[0];
    if (!row) return null;
    const unscaledRow = unscaleMoneyRow(row, PURCHASE_RETURN_MONEY_FIELDS);
    return { ...unscaledRow, refundMethod: this.inferRefundMethod(unscaledRow), items };
  }

  public getReturnById(id: string): (PurchaseReturnRow & { items: any[] }) | null {
    return this.readReturnById(id, this.requirePurchasesView());
  }

  public async getReturnByIdAsync(id: string): Promise<(PurchaseReturnRow & { items: any[] }) | null> {
    return this.readReturnByIdAsync(id, this.requirePurchasesView());
  }

  public getReturnableItems(purchaseId: string): ReturnablePurchaseItem[] {
    const actor = this.requirePurchasesView();
    const scope = this.purchaseScope(actor);
    const purchase = this.db.query<{ id: string }>(`
      SELECT pi.id
      FROM purchase_invoices pi
      JOIN warehouses w ON w.id = pi.warehouse_id
      LEFT JOIN branches b ON b.id = COALESCE(pi.branch_id, w.branch_id)
      WHERE pi.id = ? AND ${scope.branch.clause} AND ${scope.company.clause}
    `, [purchaseId, ...scope.branch.params, ...scope.company.params])[0];
    return purchase ? this.readReturnableItems(purchaseId) : [];
  }

  private prepareReturnItems(
    items: CreatePurchaseReturnDTO['items'],
    returnable: ReturnablePurchaseItem[],
    warehouseId: string,
  ): { items: PreparedPurchaseReturnItem[]; total: number } {
    const prepared: PreparedPurchaseReturnItem[] = [];
    let total = 0;

    for (const line of items) {
      const source = returnable.find((item) => item.productId === line.productId);
      if (!source) throw new Error('صنف غير موجود في فاتورة الشراء.');
      const qty = Number(line.quantityM2) || 0;
      if (qty <= 0) continue;
      if (qty > source.returnableM2 + 0.009) {
        const unitLabel = getProductUnitLabel(source);
        throw new Error(`الكمية المرتجعة من "${source.productName}" تتجاوز المتاح (${source.returnableM2} ${unitLabel}).`);
      }

      const stock = this.db.query<any>(
        `SELECT quantity_m2 AS quantityM2 FROM warehouse_stock WHERE product_id = ? AND warehouse_id = ?`,
        [line.productId, warehouseId]
      )[0];
      if (!stock || Number(stock.quantityM2) + 0.009 < qty) {
        throw new Error(`رصيد المخزن غير كافٍ لارتجاع "${source.productName}".`);
      }

      const amount = round2(qty * Number(source.unitCost));
      total = round2(total + amount);
      prepared.push({
        productId: source.productId,
        productName: source.productName,
        grade: source.grade,
        quantityM2: qty,
        boxesCount: line.boxesCount ?? (source.productType === 'GENERAL'
          ? source.baseUnit === 'BOX' ? qty : 0
          : round2(qty / (source.metersPerBox || 1.44))),
        unitCost: Number(source.unitCost),
        totalRefund: amount,
      });
    }

    return { items: prepared, total };
  }

  public async createReturn(dto: CreatePurchaseReturnDTO): Promise<PurchaseReturnRow> {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'ui.purchases.returns.return');
    if (!dto.items || dto.items.length === 0) throw new Error('يجب تحديد أصناف للمرتجع.');
    if (!dto.reason.trim()) throw new Error('يجب إدخال سبب المرتجع.');

    const scope = this.purchaseScope(actor);
    const purchase = this.db.query<any>(`
      SELECT pi.id, pi.invoice_number AS invoiceNumber, pi.supplier_id AS supplierId,
        pi.warehouse_id AS warehouseId, pi.branch_id AS branchId,
        pi.subtotal / 100.0 AS subtotal, pi.discount_amount / 100.0 AS discountAmount, pi.tax_amount / 100.0 AS taxAmount,
        w.branch_id AS warehouseBranchId
      FROM purchase_invoices pi
      JOIN warehouses w ON w.id = pi.warehouse_id
      LEFT JOIN branches b ON b.id = COALESCE(pi.branch_id, w.branch_id)
      WHERE pi.id = ? AND ${scope.branch.clause} AND ${scope.company.clause}
    `, [dto.purchaseId, ...scope.branch.params, ...scope.company.params])[0];
    if (!purchase) throw new Error('فاتورة الشراء غير موجودة.');
    const branchId = this.branchAccess.requireWarehouseAccess(purchase.warehouseId, actor);
    const registerId = dto.refundMethod === 'CASH'
      ? this.branchAccess.getDefaultRegisterId(branchId, actor)
      : undefined;

    const idempotencyKey = dto.idempotencyKey;
    if (idempotencyKey) {
      const prior = this.db.query<any>(`
        SELECT id, return_number, original_purchase_id, original_invoice_number, supplier_id,
               warehouse_id, date, total_amount, refunded_amount, remaining_to_balance, reason,
               created_by, created_at, idempotency_key
        FROM purchase_returns WHERE idempotency_key = ?
      `, [idempotencyKey])[0];
      if (prior) {
        if (prior.original_purchase_id !== dto.purchaseId) {
          throw new Error('The purchase return idempotency key was already used for a different purchase.');
        }
        return {
          id: prior.id,
          returnNumber: prior.return_number,
          originalPurchaseId: prior.original_purchase_id,
          originalInvoiceNumber: prior.original_invoice_number,
          supplierId: prior.supplier_id,
          warehouseId: prior.warehouse_id,
          date: prior.date,
          totalAmount: Number(prior.total_amount) / 100,
          refundedAmount: Number(prior.refunded_amount) / 100,
          remainingToBalance: Number(prior.remaining_to_balance) / 100,
          refundMethod: Number(prior.refunded_amount) > 1 ? 'CASH' : 'BALANCE',
          reason: prior.reason,
          createdAt: prior.created_at,
        };
      }
    }

    const { items: prepared, total: itemSubtotal } = this.prepareReturnItems(
      dto.items,
      this.readReturnableItems(dto.purchaseId),
      purchase.warehouseId
    );

    if (prepared.length === 0 || itemSubtotal <= 0) throw new Error('لم يتم تحديد كميات صحيحة للمرتجع.');

    const invoiceSubtotal = Number(purchase.subtotal) || 0;
    const invoiceDiscount = Math.max(0, Number(purchase.discountAmount) || 0);
    const taxableBase = Math.max(0, invoiceSubtotal - invoiceDiscount);
    const discountFactor = invoiceSubtotal > 0 ? taxableBase / invoiceSubtotal : 1;
    let netReturnAmount = 0;
    let taxReturnAmount = 0;
    for (const item of prepared) {
      const netItemAmount = round2(item.totalRefund * discountFactor);
      const itemTax = taxableBase > 0
        ? round2(netItemAmount * Math.max(0, Number(purchase.taxAmount) || 0) / taxableBase)
        : 0;
      item.totalRefund = round2(netItemAmount + itemTax);
      netReturnAmount = round2(netReturnAmount + netItemAmount);
      taxReturnAmount = round2(taxReturnAmount + itemTax);
    }
    const total = round2(netReturnAmount + taxReturnAmount);

    const returnId = `pret_${uuidv4().substring(0, 8)}`;
    const today = localDateString();
    const isCash = dto.refundMethod === 'CASH';

    return this.db.executeDurableTransaction(async (db) => {
      const returnNumber = db.nextNumber('PRET');
      db.run(`
        INSERT INTO purchase_returns (
          id, return_number, original_purchase_id, original_invoice_number, supplier_id,
          warehouse_id, date, total_amount, refunded_amount, remaining_to_balance, reason, created_by, idempotency_key
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ROUND(?*100), ROUND(?*100), ROUND(?*100), ?, ?, ?)
      `, [
        returnId, returnNumber, purchase.id, purchase.invoiceNumber, purchase.supplierId,
        purchase.warehouseId, today, total, isCash ? total : 0, isCash ? 0 : total, dto.reason.trim(), actor.id, dto.idempotencyKey || null,
      ]);

      for (const item of prepared) {
        db.run(`
          INSERT INTO purchase_return_items (
            id, return_id, product_id, product_name, grade, quantity_m2,
            boxes_count, unit_cost, total_refund
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ROUND(?*100), ROUND(?*100))
        `, [
          `pritem_${uuidv4().substring(0, 8)}`, returnId, item.productId, item.productName,
          item.grade, item.quantityM2, item.boxesCount, item.unitCost, item.totalRefund,
        ]);

        db.run(`
          UPDATE warehouse_stock SET quantity_m2 = quantity_m2 - ?, last_updated = CURRENT_TIMESTAMP
          WHERE product_id = ? AND warehouse_id = ?
        `, [item.quantityM2, item.productId, purchase.warehouseId]);

        InventoryLocationStockService.release(db, {
          warehouseId: purchase.warehouseId,
          productId: item.productId,
          quantity: item.quantityM2,
          actorId: actor.id,
          reason: `مرتجع مشتريات بموجب ${returnNumber}`,
        });

        const returnTransactionId = `tx_${uuidv4().substring(0, 8)}`;
        const fifoPlan = InventoryCostingService.costingMethod(db) === 'FIFO'
          ? InventoryCostingService.getSourceLayerPlan(db, item.productId, purchase.warehouseId, 'PURCHASE', purchase.id, item.quantityM2)
          : null;
        db.run(`
          INSERT INTO inventory_transactions (
            id, transaction_number, type, product_id, warehouse_id, quantity_m2, boxes_count,
            unit_cost, total_cost, reference_type, reference_id, notes, performed_by
          ) VALUES (?, ?, 'PURCHASE_RETURN', ?, ?, ?, ?, ROUND(?*100), ROUND(?*100), 'PURCHASE_RETURN', ?, ?, ?)
        `, [
          returnTransactionId, db.nextNumber('TX-PRET'), item.productId,
          purchase.warehouseId, -item.quantityM2, -item.boxesCount, item.unitCost,
          round2(item.quantityM2 * item.unitCost),
          returnId, `مرتجع مشتريات بموجب ${returnNumber}`, actor.id,
        ]);
        new BusinessRecordSyncService(db).capture(db, 'inventory_transaction', returnTransactionId, 'CREATE');
        if (fifoPlan) InventoryCostingService.consumeFifo(db, returnTransactionId, fifoPlan);
      }

      if (isCash) {
        db.run(`UPDATE cash_registers SET current_balance = current_balance + ROUND(?*100) WHERE id = ?`, [total, registerId]);
      } else {
        db.run(`
          UPDATE suppliers SET current_balance = current_balance - ROUND(?*100), total_purchases = total_purchases - ROUND(?*100),
            updated_at = CURRENT_TIMESTAMP WHERE id = ?
        `, [total, total, purchase.supplierId]);
      }

      postLedgerEntry(db.getDatabase(), {
        date: today,
        description: `Purchase return ${returnNumber}`,
        referenceType: 'PURCHASE_RETURN',
        referenceId: returnId,
        createdBy: actor.id,
        lines: [
          { accountCode: isCash ? '1101' : '2101', debit: total, credit: 0 },
          ...(taxReturnAmount > 0 ? [{ accountCode: '1201', debit: 0, credit: taxReturnAmount }] : []),
          { accountCode: '1104', debit: 0, credit: itemSubtotal },
          ...(itemSubtotal > netReturnAmount
            ? [{ accountCode: '5201', debit: round2(itemSubtotal - netReturnAmount), credit: 0 }]
            : []),
        ],
      });

      db.run(`
        INSERT INTO audit_logs (id, user_id, user_name, action, module, record_id, new_values)
        VALUES (?, ?, ?, 'تسجيل مرتجع مشتريات', 'PURCHASES', ?, ?)
      `, [
        `aud_${uuidv4().substring(0, 8)}`, actor.id, actor.fullName, returnId,
        JSON.stringify({ returnNumber, total, refundMethod: dto.refundMethod }),
      ]);

      new BusinessRecordSyncService(db).capture(db, 'purchase_return', returnId, 'CREATE');

      return this.readReturnById(returnId, actor)!;
    });
  }

  private buildStatsQuery(actor: ReturnType<typeof AuthService.requireAuth>): { sql: string; params: any[] } {
    const scope = this.purchaseScope(actor);
    const today = localDateString();
    return {
      sql: `
      SELECT COUNT(*) AS count,
             COALESCE(SUM(pr.total_amount), 0) / 100.0 AS totalAmount,
             COALESCE(SUM(pr.refunded_amount), 0) / 100.0 AS cashRefunded,
             COALESCE(SUM(pr.remaining_to_balance), 0) / 100.0 AS creditedToBalance,
             COALESCE(SUM(CASE WHEN pr.date = ? THEN 1 ELSE 0 END), 0) AS todayCount,
             COALESCE(SUM(CASE WHEN pr.date = ? THEN pr.total_amount ELSE 0 END), 0) / 100.0 AS todayAmount
      FROM purchase_returns pr
      JOIN purchase_invoices pi ON pi.id = pr.original_purchase_id
      JOIN warehouses w ON w.id = pr.warehouse_id
      LEFT JOIN branches b ON b.id = COALESCE(pi.branch_id, w.branch_id)
      WHERE ${scope.branch.clause} AND ${scope.company.clause}`,
      params: [today, today, ...scope.branch.params, ...scope.company.params],
    };
  }

  private mapStatsRow(row: any): PurchaseReturnStats {
    return {
      count: Number(row.count) || 0,
      totalAmount: Number(row.totalAmount) || 0,
      cashRefunded: Number(row.cashRefunded) || 0,
      creditedToBalance: Number(row.creditedToBalance) || 0,
      todayCount: Number(row.todayCount) || 0,
      todayAmount: Number(row.todayAmount) || 0,
    };
  }

  public getStats(): PurchaseReturnStats {
    const actor = this.requirePurchasesView();
    const { sql, params } = this.buildStatsQuery(actor);
    const row = this.db.query<any>(sql, params)[0] || {};
    return this.mapStatsRow(row);
  }

  public async getStatsAsync(): Promise<PurchaseReturnStats> {
    const actor = this.requirePurchasesView();
    const { sql, params } = this.buildStatsQuery(actor);
    const rows = await this.db.queryAsync<any>(sql, params);
    return this.mapStatsRow(rows[0] || {});
  }

  private buildTopReasonsQuery(actor: ReturnType<typeof AuthService.requireAuth>, limit: number): { sql: string; params: any[] } {
    const scope = this.purchaseScope(actor);
    return {
      sql: `
      SELECT pr.reason, COUNT(*) AS count, COALESCE(SUM(pr.total_amount), 0) / 100.0 AS amount
      FROM purchase_returns pr
      JOIN purchase_invoices pi ON pi.id = pr.original_purchase_id
      JOIN warehouses w ON w.id = pr.warehouse_id
      LEFT JOIN branches b ON b.id = COALESCE(pi.branch_id, w.branch_id)
      WHERE ${scope.branch.clause} AND ${scope.company.clause}
      GROUP BY pr.reason
      ORDER BY count DESC, amount DESC
      LIMIT ?`,
      params: [...scope.branch.params, ...scope.company.params, Math.max(1, Math.min(20, limit))],
    };
  }

  private mapTopReasons(rows: any[]): { reason: string; count: number; amount: number }[] {
    return rows.map((row) => ({
      reason: row.reason || 'غير محدد',
      count: Number(row.count) || 0,
      amount: Number(row.amount) || 0,
    }));
  }

  /** أكثر أسباب الإرجاع تكرارًا لقيمة أكبر أثر مالي. */
  public getTopReturnReasons(limit = 5): { reason: string; count: number; amount: number }[] {
    const actor = this.requirePurchasesView();
    const { sql, params } = this.buildTopReasonsQuery(actor, limit);
    return this.mapTopReasons(this.db.query<any>(sql, params));
  }

  public async getTopReturnReasonsAsync(limit = 5): Promise<{ reason: string; count: number; amount: number }[]> {
    const actor = this.requirePurchasesView();
    const { sql, params } = this.buildTopReasonsQuery(actor, limit);
    return this.mapTopReasons(await this.db.queryAsync<any>(sql, params));
  }
}
