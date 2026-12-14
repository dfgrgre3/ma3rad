import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { v4 as uuidv4 } from 'uuid';
import { AuthService } from '../auth/AuthService';
import { PermissionService } from '../auth/PermissionService';
import { localDateString } from '../../../utils/shared/date';
import { round2 } from '../finance/financials';
import { unscaleMoneyRow } from '../../../utils/money';
import { PurchaseService } from './PurchaseService';
import { CustomerSupplyService } from '../customers/CustomerSupplyService';
import { BusinessRecordSyncService } from '../../../sync/BusinessRecordSyncService';
import { UnitConsistencyService } from '../products/UnitConsistencyService';
import type { PaymentType, PurchaseInvoice } from '../../../types';

export type PurchaseOrderStatus = 'DRAFT' | 'SENT' | 'CONFIRMED' | 'PARTIAL' | 'RECEIVED' | 'CANCELLED';

const PO_MONEY_FIELDS = ['subtotal', 'discount_amount', 'tax_amount', 'shipping_cost', 'total_amount'] as const;

export interface PurchaseOrderRelatedDocument {
  kind: 'REQUEST' | 'INVOICE';
  id: string;
  number: string;
  label: string;
  status?: string | null;
}

export interface PurchaseOrderRow {
  id: string;
  orderNumber: string;
  date: string;
  supplierId: string;
  supplierName?: string;
  supplierPhone?: string | null;
  supplierAddress?: string | null;
  warehouseId: string;
  warehouseName?: string;
  requestId?: string | null;
  expectedDate?: string | null;
  paymentTerms?: string | null;
  subtotal: number;
  discountAmount: number;
  taxAmount: number;
  shippingCost: number;
  totalAmount: number;
  status: PurchaseOrderStatus;
  notes?: string | null;
  createdByName?: string;
  createdAt: string;
  itemsCount?: number;
}

export interface PurchaseOrderItem {  id: string;
  purchaseOrderId: string;
  productId: string;
  productName: string;
  quantityM2: number;
  boxesCount: number;
  receivedM2: number;
  unitCost: number;
  totalCost: number;
  productCode?: string;
  barcode?: string | null;
  grade?: string;
  size?: string;
  brandName?: string | null;
  categoryName?: string | null;
  unit?: string;
  productType?: 'CERAMIC' | 'GENERAL';
  baseUnit?: string;
  customUnit?: string;
}

export interface CreatePurchaseOrderDTO {
  supplierId: string;
  warehouseId: string;
  expectedDate?: string;
  requestId?: string;
  discountAmount?: number;
  taxAmount?: number;
  shippingCost?: number;
  paymentTerms?: string;
  notes?: string;
  items: { productId: string; quantityM2: number; boxesCount?: number; unitCost: number }[];
}

export class PurchaseOrderService {
  private db = DatabaseManager.getInstance();

  private buildOrdersQuery(search: string, status: 'ALL' | PurchaseOrderStatus): { sql: string; params: any[] } {
    let sql = `
      SELECT po.*, s.name AS supplierName, s.phone AS supplierPhone, s.address AS supplierAddress, w.name AS warehouseName, u.full_name AS createdByName,
        (SELECT COUNT(*) FROM purchase_order_items i WHERE i.purchase_order_id = po.id) AS itemsCount
      FROM purchase_orders po
      JOIN suppliers s ON s.id = po.supplier_id
      JOIN warehouses w ON w.id = po.warehouse_id
      LEFT JOIN users u ON u.id = po.created_by
      WHERE 1 = 1
    `;
    const params: any[] = [];
    if (status !== 'ALL') { sql += ` AND po.status = ?`; params.push(status); }
    if (search.trim()) {
      sql += ` AND (po.order_number LIKE ? OR s.name LIKE ? OR po.notes LIKE ?)`;
      const term = `%${search.trim()}%`;
      params.push(term, term, term);
    }
    sql += ` ORDER BY po.created_at DESC`;
    return { sql, params };
  }

  public getAllOrders(search = '', status: 'ALL' | PurchaseOrderStatus = 'ALL'): PurchaseOrderRow[] {
    const { sql, params } = this.buildOrdersQuery(search, status);
    return this.db.query<PurchaseOrderRow>(sql, params).map((row) => unscaleMoneyRow(row, PO_MONEY_FIELDS));
  }

  public async getAllOrdersAsync(search = '', status: 'ALL' | PurchaseOrderStatus = 'ALL'): Promise<PurchaseOrderRow[]> {
    const { sql, params } = this.buildOrdersQuery(search, status);
    const rows = await this.db.queryAsync<PurchaseOrderRow>(sql, params);
    return rows.map((row) => unscaleMoneyRow(row, PO_MONEY_FIELDS));
  }

  private buildOrderByIdQueries(id: string): { orderSql: string; orderParams: any[]; itemsSql: string; itemsParams: any[] } {
    return {
      orderSql: `
      SELECT po.*, s.name AS supplierName, s.phone AS supplierPhone, s.address AS supplierAddress, w.name AS warehouseName, u.full_name AS createdByName
      FROM purchase_orders po
      JOIN suppliers s ON s.id = po.supplier_id
      JOIN warehouses w ON w.id = po.warehouse_id
      LEFT JOIN users u ON u.id = po.created_by
      WHERE po.id = ?
    `,
      orderParams: [id],
      itemsSql: `
      SELECT i.id, i.purchase_order_id AS purchaseOrderId, i.product_id AS productId,
             i.product_name AS productName, i.quantity_m2 AS quantityM2, i.boxes_count AS boxesCount,
             i.received_m2 AS receivedM2, i.unit_cost / 100.0 AS unitCost, i.total_cost / 100.0 AS totalCost,
             p.sku AS productCode, p.barcode, p.grade, p.size, b.name AS brandName, c.name AS categoryName,
             p.product_type AS productType, p.base_unit AS baseUnit, p.custom_unit AS customUnit,
             COALESCE(NULLIF(p.custom_unit,''),p.base_unit) AS unit
      FROM purchase_order_items i LEFT JOIN products p ON p.id=i.product_id
      LEFT JOIN brands b ON b.id=p.brand_id LEFT JOIN categories c ON c.id=p.category_id
      WHERE i.purchase_order_id = ?
    `,
      itemsParams: [id],
    };
  }

  private mapOrderById(row: PurchaseOrderRow | undefined, items: PurchaseOrderItem[]): (PurchaseOrderRow & { items: PurchaseOrderItem[] }) | null {
    if (!row) return null;
    return { ...row, items };
  }

  /** Create a new DRAFT order copying this order's supplier/items/totals. */
  public async duplicateOrder(id: string): Promise<PurchaseOrderRow> {
    const source = this.getOrderById(id);
    if (!source) throw new Error('أمر الشراء غير موجود.');
    return this.createOrder({
      supplierId: source.supplierId,
      warehouseId: source.warehouseId,
      expectedDate: source.expectedDate || undefined,
      paymentTerms: source.paymentTerms || undefined,
      notes: source.notes ? `نسخة من ${source.orderNumber}: ${source.notes}` : `نسخة من ${source.orderNumber}`,
      discountAmount: source.discountAmount,
      taxAmount: source.taxAmount,
      shippingCost: source.shippingCost,
      items: (source.items || []).map((i) => ({
        productId: i.productId,
        quantityM2: i.quantityM2,
        boxesCount: i.boxesCount,
        unitCost: i.unitCost,
      })),
    });
  }

  public getOrderById(id: string): (PurchaseOrderRow & { items: PurchaseOrderItem[] }) | null {
    const { orderSql, orderParams, itemsSql, itemsParams } = this.buildOrderByIdQueries(id);
    const row = this.db.query<PurchaseOrderRow>(orderSql, orderParams).map((r) => unscaleMoneyRow(r, PO_MONEY_FIELDS))[0];
    const items = this.db.query<PurchaseOrderItem>(itemsSql, itemsParams);
    return this.mapOrderById(row, items);
  }

  public async getOrderByIdAsync(id: string): Promise<(PurchaseOrderRow & { items: PurchaseOrderItem[] }) | null> {
    const { orderSql, orderParams, itemsSql, itemsParams } = this.buildOrderByIdQueries(id);
    const [orderRows, items] = await Promise.all([
      this.db.queryAsync<PurchaseOrderRow>(orderSql, orderParams),
      this.db.queryAsync<PurchaseOrderItem>(itemsSql, itemsParams),
    ]);
    const row = orderRows.map((r) => unscaleMoneyRow(r, PO_MONEY_FIELDS))[0];
    return this.mapOrderById(row, items);
  }

  /** Validates order lines against the catalogue and computes per-line / subtotal costs. */
  private prepareLines(db: DatabaseManager, lines: CreatePurchaseOrderDTO['items']) {
    let subtotal = 0;
    const unitGuard = new UnitConsistencyService();
    const prepared = lines.map((line) => {
      const product = db.query<any>(
        `SELECT name, grade, product_type AS productType, base_unit AS baseUnit, custom_unit AS customUnit,
                sell_unit AS sellUnit, meters_per_box AS metersPerBox, pieces_per_box AS piecesPerBox
         FROM products WHERE id = ?`,
        [line.productId]
      )[0];
      if (!product) throw new Error('أحد الأصناف غير موجود.');
      // منع اختلاف الوحدات: كمية أمر الشراء تُسجّل دائماً بوحدة الصنف المعتمدة.
      unitGuard.assertCompatible('أمر الشراء', product, unitGuard.productUnit(product), product.name);
      const totalCost = round2(Number(line.quantityM2) * Number(line.unitCost));
      subtotal = round2(subtotal + totalCost);
      return {
        id: `poitem_${uuidv4().substring(0, 8)}`,
        productId: line.productId,
        productName: product.name,
        quantityM2: Number(line.quantityM2),
        boxesCount: line.boxesCount || round2(Number(line.quantityM2) / (Number(product.metersPerBox) || 1.44)),
        unitCost: Number(line.unitCost),
        totalCost,
      };
    });
    return { prepared, subtotal };
  }

  /** Edit a DRAFT order: header fields and the full item list are replaced. */
  public async updateOrder(id: string, dto: CreatePurchaseOrderDTO): Promise<PurchaseOrderRow> {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'ui.purchases.orders.update');
    if (!dto.supplierId) throw new Error('يجب اختيار المورد.');
    if (!dto.warehouseId) throw new Error('يجب اختيار المخزن.');
    const lines = (dto.items || []).filter((i) => i.productId && Number(i.quantityM2) > 0);
    if (lines.length === 0) throw new Error('يجب إضافة صنف واحد على الأقل.');
    const current = this.db.query<{ status: string }>(`SELECT status FROM purchase_orders WHERE id = ?`, [id])[0];
    if (!current) throw new Error('أمر الشراء غير موجود.');
    if (current.status !== 'DRAFT') throw new Error('لا يمكن تعديل أمر الشراء إلا وهو مسودة.');

    return this.db.executeDurableTransaction(async (db) => {
      const { prepared, subtotal } = this.prepareLines(db, lines);
      const discount = round2(dto.discountAmount || 0);
      const tax = round2(dto.taxAmount || 0);
      const shipping = round2(dto.shippingCost || 0);
      const total = round2(subtotal - discount + tax + shipping);
      db.run(`
        UPDATE purchase_orders SET supplier_id = ?, warehouse_id = ?, expected_date = ?, payment_terms = ?, notes = ?,
          subtotal = ROUND(?*100), discount_amount = ROUND(?*100), tax_amount = ROUND(?*100),
          shipping_cost = ROUND(?*100), total_amount = ROUND(?*100)
        WHERE id = ? AND status = 'DRAFT'
      `, [dto.supplierId, dto.warehouseId, dto.expectedDate || null, dto.paymentTerms?.trim() || null, dto.notes || null,
        subtotal, discount, tax, shipping, total, id]);
      db.run(`DELETE FROM purchase_order_items WHERE purchase_order_id = ?`, [id]);
      for (const item of prepared) {
        db.run(`
          INSERT INTO purchase_order_items (
            id, purchase_order_id, product_id, product_name, quantity_m2,
            boxes_count, received_m2, unit_cost, total_cost
          ) VALUES (?, ?, ?, ?, ?, ?, 0, ROUND(?*100), ROUND(?*100))
        `, [item.id, id, item.productId, item.productName, item.quantityM2, item.boxesCount, item.unitCost, item.totalCost]);
      }
      db.run(`
        INSERT INTO audit_logs (id, user_id, user_name, action, module, record_id, new_values)
        VALUES (?, ?, ?, 'تعديل أمر شراء', 'PURCHASES', ?, ?)
      `, [`aud_${uuidv4().substring(0, 8)}`, actor.id, actor.fullName, id, JSON.stringify({ total })]);
      new BusinessRecordSyncService(db).capture(db, 'purchase_order', id, 'UPDATE');
      return this.getOrderById(id)!;
    });
  }

  public async createOrder(dto: CreatePurchaseOrderDTO): Promise<PurchaseOrderRow> {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'ui.purchases.orders.create');
    if (!dto.supplierId) throw new Error('يجب اختيار المورد.');
    if (!dto.warehouseId) throw new Error('يجب اختيار المخزن.');
    const lines = (dto.items || []).filter((i) => i.productId && Number(i.quantityM2) > 0);
    if (lines.length === 0) throw new Error('يجب إضافة صنف واحد على الأقل.');

    const orderId = `po_${uuidv4().substring(0, 8)}`;
    const today = localDateString();

    return this.db.executeDurableTransaction(async (db) => {
      const orderNumber = db.nextNumber('PO');
      const { prepared, subtotal } = this.prepareLines(db, lines);

      const discount = round2(dto.discountAmount || 0);
      const tax = round2(dto.taxAmount || 0);
      const shipping = round2(dto.shippingCost || 0);
      const total = round2(subtotal - discount + tax + shipping);

      db.run(`
        INSERT INTO purchase_orders (
          id, order_number, date, supplier_id, warehouse_id, request_id, expected_date, payment_terms,
          subtotal, discount_amount, tax_amount, shipping_cost, total_amount, status, notes, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ROUND(?*100), ROUND(?*100), ROUND(?*100), ROUND(?*100), ROUND(?*100), 'DRAFT', ?, ?)
      `, [
        orderId, orderNumber, today, dto.supplierId, dto.warehouseId, dto.requestId || null,
        dto.expectedDate || null, dto.paymentTerms?.trim() || null, subtotal, discount, tax, shipping, total, dto.notes || null, actor.id,
      ]);

      for (const item of prepared) {
        db.run(`
          INSERT INTO purchase_order_items (
            id, purchase_order_id, product_id, product_name, quantity_m2,
            boxes_count, received_m2, unit_cost, total_cost
          ) VALUES (?, ?, ?, ?, ?, ?, 0, ROUND(?*100), ROUND(?*100))
        `, [
          item.id, orderId, item.productId, item.productName, item.quantityM2,
          item.boxesCount, item.unitCost, item.totalCost,
        ]);
      }

      db.run(`
        INSERT INTO audit_logs (id, user_id, user_name, action, module, record_id, new_values)
        VALUES (?, ?, ?, 'إنشاء أمر شراء', 'PURCHASES', ?, ?)
      `, [`aud_${uuidv4().substring(0, 8)}`, actor.id, actor.fullName, orderId, JSON.stringify({ orderNumber, total })]);

      new BusinessRecordSyncService(db).capture(db, 'purchase_order', orderId, 'CREATE');
      return this.getOrderById(orderId)!;
    });
  }

  public async updateStatus(id: string, status: PurchaseOrderStatus): Promise<void> {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'ui.purchases.orders.update');
    const order = this.db.query<any>(`SELECT status FROM purchase_orders WHERE id = ?`, [id])[0];
    if (!order) throw new Error('أمر الشراء غير موجود.');
    if (order.status === 'RECEIVED') throw new Error('أمر الشراء مستلم بالفعل.');
    if (order.status === 'CANCELLED') throw new Error('أمر الشراء ملغي.');
    if (status === 'RECEIVED') throw new Error('استخدم زر الاستلام لترحيل الفاتورة تلقائيًا.');

    await this.db.executeDurableTransaction(async (db) => {
      db.run(`UPDATE purchase_orders SET status = ? WHERE id = ?`, [status, id]);
      db.run(`
        INSERT INTO audit_logs (id, user_id, user_name, action, module, record_id, new_values)
        VALUES (?, ?, ?, 'تحديث حالة أمر شراء', 'PURCHASES', ?, ?)
      `, [`aud_${uuidv4().substring(0, 8)}`, actor.id, actor.fullName, id, JSON.stringify({ status })]);
      new BusinessRecordSyncService(db).capture(db, 'purchase_order', id, 'UPDATE');
    });
  }

  public async receiveOrder(id: string): Promise<PurchaseInvoice> {
    const order = this.getOrderById(id);
    if (!order) throw new Error('أمر الشراء غير موجود.');
    return this.receiveQuantities(id, Object.fromEntries(order.items.map((item) => [item.id, round2(item.quantityM2 - item.receivedM2)])));
  }

  /** Post only quantities physically received; stock, invoice and receipt history commit atomically. */
  public async receiveQuantities(id: string, requested: Record<string, number>, notes = ''): Promise<PurchaseInvoice> {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'ui.purchases.orders.create');
    const order = this.getOrderById(id);
    if (!order) throw new Error('أمر الشراء غير موجود.');
    if (order.status === 'RECEIVED' || order.status === 'CANCELLED') throw new Error('لا يمكن استلام هذا الأمر.');
    const lines = order.items.map((item) => ({ item, quantity: round2(Number(requested[item.id]) || 0) })).filter((line) => line.quantity > 0);
    if (!lines.length) throw new Error('أدخل كمية مستلمة واحدة على الأقل.');
    const unitGuard = new UnitConsistencyService();
    for (const { item, quantity } of lines) {
      if (quantity > round2(item.quantityM2 - item.receivedM2) + 0.001) throw new Error(`الكمية أكبر من المتبقي للصنف ${item.productName}.`);
      // الاستلام يجب أن يتم بوحدة الصنف نفسها المُثبتة في أمر الشراء.
      unitGuard.assertCompatible('استلام أمر الشراء', item, item.unit ?? item.baseUnit ?? item.customUnit, item.productName);
    }
    const remainingValue = order.items.reduce((sum, item) => sum + Math.max(0, item.quantityM2 - item.receivedM2) * item.unitCost, 0);
    const receiptValue = lines.reduce((sum, line) => sum + line.quantity * line.item.unitCost, 0);
    const ratio = remainingValue > 0 ? receiptValue / remainingValue : 1;
    const invoice = await this.db.executeDurableTransaction(async (db) => {
      const prevReceipts = db.query<{ count: number }>(
        `SELECT COUNT(*) AS count FROM purchase_order_receipts WHERE purchase_order_id = ?`,
        [id]
      )[0]?.count || 0;
      const receiptInvoiceNumber = prevReceipts > 0 ? `${order.orderNumber}-R${prevReceipts + 1}` : order.orderNumber;

      const created = await new PurchaseService().createPurchase({
        supplierId: order.supplierId,
        supplierInvoiceNumber: receiptInvoiceNumber,
        isNoNumberSupplier: true,
        purchaseOrderId: id,
        warehouseId: order.warehouseId,
        items: lines.map(({ item, quantity }) => ({
          productId: item.productId,
          quantityM2: quantity,
          boxesCount: item.quantityM2 > 0 ? round2(item.boxesCount * quantity / item.quantityM2) : 0,
          unitCost: item.unitCost
        })),
        discountAmount: round2(order.discountAmount * ratio),
        taxAmount: round2(order.taxAmount * ratio),
        shippingCost: round2(order.shippingCost * ratio),
        paidAmount: 0,
        paymentType: 'CREDIT' as PaymentType,
        notes: `استلام أمر شراء ${order.orderNumber}${notes ? ` — ${notes}` : ''}`,
      });
      const receiptId = `por_${uuidv4().substring(0, 8)}`;
      db.run(`INSERT INTO purchase_order_receipts (id, purchase_order_id, purchase_invoice_id, notes, created_by) VALUES (?, ?, ?, ?, ?)`, [receiptId, id, created.id, notes || null, actor.id]);
      for (const { item, quantity } of lines) {
        db.run(`UPDATE purchase_order_items SET received_m2 = received_m2 + ? WHERE id = ?`, [quantity, item.id]);
        db.run(`INSERT INTO purchase_order_receipt_items (id, receipt_id, order_item_id, quantity_m2) VALUES (?, ?, ?, ?)`, [`pori_${uuidv4().substring(0, 8)}`, receiptId, item.id, quantity]);
      }
      const left = db.query<{ remaining: number }>(`SELECT COALESCE(SUM(quantity_m2 - received_m2), 0) AS remaining FROM purchase_order_items WHERE purchase_order_id = ?`, [id])[0]?.remaining || 0;
      db.run(`UPDATE purchase_orders SET status = ? WHERE id = ?`, [left <= 0.001 ? 'RECEIVED' : 'PARTIAL', id]);
      db.run(`INSERT INTO audit_logs (id, user_id, user_name, action, module, record_id, new_values) VALUES (?, ?, ?, 'استلام أمر شراء', 'PURCHASES', ?, ?)`,
        [`aud_${uuidv4().substring(0, 8)}`, actor.id, actor.fullName, id, JSON.stringify({ orderNumber: order.orderNumber, invoiceId: created.id, lines })]);
      new BusinessRecordSyncService(db).capture(db, 'purchase_order', id, 'UPDATE');
      for (const { item, quantity } of lines) {
        new CustomerSupplyService().allocateReceivedQuantity(order.warehouseId, item.productId, quantity, db);
      }
      return created;
    });

    return invoice;
  }

  public getReceiptHistory(orderId: string): Array<{ id: string; invoiceNumber: string; receivedAt: string; notes: string | null; productName: string; quantity: number; productType?: 'CERAMIC' | 'GENERAL'; baseUnit?: string; customUnit?: string }> {
    return this.db.query(`SELECT r.id, pi.invoice_number AS invoiceNumber, r.received_at AS receivedAt, r.notes,
      poi.product_name AS productName, ri.quantity_m2 AS quantity,
      p.product_type AS productType, p.base_unit AS baseUnit, p.custom_unit AS customUnit
      FROM purchase_order_receipts r
      JOIN purchase_invoices pi ON pi.id = r.purchase_invoice_id JOIN purchase_order_receipt_items ri ON ri.receipt_id = r.id
      JOIN purchase_order_items poi ON poi.id = ri.order_item_id
      LEFT JOIN products p ON p.id = poi.product_id
      WHERE r.purchase_order_id = ? ORDER BY r.created_at DESC`, [orderId]);
  }

  public async updateFollowUp(id: string, expectedDate: string | null, notes: string): Promise<void> {
    const actor = AuthService.requireAuth(); PermissionService.require(actor, 'purchases.update');
    const order = this.getOrderById(id);
    if (!order || ['RECEIVED','CANCELLED'].includes(order.status)) throw new Error('لا يمكن تحديث متابعة هذا الطلب.');
    await this.db.executeDurableTransaction(async (db) => {
      db.run(`UPDATE purchase_orders SET expected_date=?,notes=? WHERE id=?`, [expectedDate || null, notes || null, id]);
      db.run(`INSERT INTO audit_logs (id,user_id,user_name,action,module,record_id,old_values,new_values) VALUES (?,?,?,?,?,?,?,?)`,
        [`aud_${uuidv4().slice(0,8)}`,actor.id,actor.fullName,'تحديث متابعة توريد','PURCHASES',id,JSON.stringify({expectedDate:order.expectedDate,notes:order.notes}),JSON.stringify({expectedDate,notes})]);
      new BusinessRecordSyncService(db).capture(db, 'purchase_order', id, 'UPDATE');
    });
  }
  public async cancelOrder(id: string): Promise<void> {
    await this.updateStatus(id, 'CANCELLED');
  }

  /** Audit trail for the order detail page history tab. */
  public getAuditTrail(orderId: string): Array<{ id: string; action: string; userName: string | null; details: string | null; createdAt: string }> {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'purchases.view');
    return this.db.query<any>(
      `SELECT id, action, user_name AS userName, new_values AS details, created_at AS createdAt
       FROM audit_logs WHERE module = 'PURCHASES' AND record_id = ?
       ORDER BY created_at ASC, rowid ASC`,
      [orderId]
    ).map((r) => ({
      id: r.id,
      action: r.action,
      userName: r.userName ?? null,
      details: r.details ?? null,
      createdAt: r.createdAt,
    }));
  }

  /** Linked business documents: source purchase request + posted invoices. */
  public getRelatedDocuments(orderId: string): PurchaseOrderRelatedDocument[] {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'purchases.view');
    const related: PurchaseOrderRelatedDocument[] = [];

    const request = this.db.query<any>(
      `SELECT pr.id, pr.request_number, pr.status FROM purchase_orders po
       JOIN purchase_requests pr ON pr.id = po.request_id WHERE po.id = ?`,
      [orderId]
    )[0];
    if (request) {
      related.push({
        kind: 'REQUEST', id: request.id, number: request.request_number,
        label: `طلب شراء ${request.request_number}`, status: request.status ?? null,
      });
    }

    for (const inv of this.db.query<any>(
      `SELECT DISTINCT pi.id, pi.invoice_number, pi.payment_status
       FROM purchase_order_receipts r
       JOIN purchase_invoices pi ON pi.id = r.purchase_invoice_id
       WHERE r.purchase_order_id = ? ORDER BY pi.invoice_number`,
      [orderId]
    )) {
      related.push({
        kind: 'INVOICE', id: inv.id, number: inv.invoice_number,
        label: `فاتورة توريد ${inv.invoice_number}`, status: inv.payment_status ?? null,
      });
    }

    return related;
  }
}
