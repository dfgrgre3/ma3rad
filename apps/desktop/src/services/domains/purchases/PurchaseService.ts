import { DatabaseManager } from '../../../database/repositories/databaseManager';
import type { PurchaseInvoice, PurchaseInvoiceItem, PaymentType, PaymentStatus } from '../../../types';
import { v4 as uuidv4 } from 'uuid';
import { AuthService } from '../auth/AuthService';
import { PermissionService } from '../auth/PermissionService';
import { BranchAccessService } from '../auth/BranchAccessService';
import { computeWeightedAverageCost, round2 } from '../finance/financials';
import { CustomerSupplyService } from '../customers/CustomerSupplyService';
import { localDateString } from '../../../utils/shared/date';
import { paymentAccountCode, postLedgerEntry } from '../../../database/repositories/ledger';
import { InventoryCostingService } from '../inventory/InventoryCostingService';
import { InventoryLocationStockService } from '../inventory/InventoryLocationStockService';
import { ProductSerialService } from '../inventory/ProductSerialService';
import { SettingsService } from '../config/SettingsService';
import { ModuleRegistryService } from '../config/ModuleRegistryService';
import { BusinessRecordSyncService } from '../../../sync/BusinessRecordSyncService';
import { isServiceProduct } from '../../../utils/products/productUnits';
import { unscaleMoneyRow } from '../../../utils/money';

const PURCHASE_INVOICE_MONEY_FIELDS = [
  'subtotal', 'discount_amount', 'tax_amount', 'shipping_cost', 'total_amount',
  'paid_amount', 'remaining_amount', 'landed_freight', 'landed_loading',
  'landed_customs_taxes', 'landed_insurance', 'landed_other',
  'price_variance_amount', 'qty_variance_amount',
] as const;
const PURCHASE_ITEM_MONEY_FIELDS = [
  'unit_cost', 'total_cost', 'landed_cost_share', 'effective_unit_cost', 'ordered_unit_cost',
] as const;

export interface CreatePurchaseDTO {
  supplierId: string;
  supplierInvoiceNumber?: string;
  warehouseId: string;
  items: {
    productId: string;
    quantityM2: number;
    boxesCount: number;
    unitCost: number;
    orderedUnitCost?: number;
    grnAcceptedQty?: number;
    serialNumbers?: string[];
  }[];
  discountAmount?: number;
  taxAmount?: number;
  shippingCost?: number;
  paidAmount: number;
  paymentType: PaymentType;
  notes?: string;
  performedBy?: string;
  // Enhancements for 5.3:
  grnId?: string;
  purchaseOrderId?: string;
  landedFreight?: number;
  landedLoading?: number;
  landedCustomsTaxes?: number;
  landedInsurance?: number;
  landedOther?: number;
  landedAllocationMethod?: 'VALUE' | 'QUANTITY' | 'WEIGHT';
  isNoNumberSupplier?: boolean;
}

export class PurchaseService {
  private db = DatabaseManager.getInstance();
  private branchAccess = new BranchAccessService();

  private costingMethod(): string {
    return SettingsService.getSettings().costingMethod;
  }

  public getAllPurchases(search?: string): PurchaseInvoice[] {
    this.requirePurchasesView();
    return this.fetchPurchases(search);
  }

  public async getAllPurchasesAsync(search?: string): Promise<PurchaseInvoice[]> {
    this.requirePurchasesView();
    return this.fetchPurchasesAsync(search);
  }

  public getPurchaseById(id: string): (PurchaseInvoice & { items: PurchaseInvoiceItem[] }) | null {
    this.requirePurchasesView();
    return this.readPurchaseById(id);
  }

  public async getPurchaseByIdAsync(id: string): Promise<(PurchaseInvoice & { items: PurchaseInvoiceItem[] }) | null> {
    this.requirePurchasesView();
    return this.readPurchaseByIdAsync(id);
  }

  private requirePurchasesView(): void {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'ui.purchases.invoices.view');
  }

  private buildPurchasesQuery(search?: string): { sql: string; params: any[] } {
    AuthService.requireAuth();
    const scope = this.branchAccess.sqlScope('pi.branch_id', 'w.branch_id');
    const companyScope = this.branchAccess.companyScope('pi.company_id');
    let sql = `
      SELECT pi.*, s.name as supplierName, w.name as warehouseName, u.full_name as createdByName
      FROM purchase_invoices pi
      JOIN suppliers s ON pi.supplier_id = s.id
      JOIN warehouses w ON pi.warehouse_id = w.id
      LEFT JOIN users u ON pi.created_by = u.id
      WHERE ${scope.clause} AND ${companyScope.clause}
    `;
    const params: any[] = [...scope.params, ...companyScope.params];

    if (search && search.trim()) {
      sql += ` AND (pi.invoice_number LIKE ? OR s.name LIKE ? OR pi.supplier_invoice_number LIKE ?)`;
      const term = `%${search.trim()}%`;
      params.push(term, term, term);
    }

    sql += ` ORDER BY pi.created_at DESC`;
    return { sql, params };
  }

  private fetchPurchases(search?: string): PurchaseInvoice[] {
    const { sql, params } = this.buildPurchasesQuery(search);
    return this.db.query<PurchaseInvoice>(sql, params)
      .map((row) => unscaleMoneyRow(row, PURCHASE_INVOICE_MONEY_FIELDS));
  }

  private async fetchPurchasesAsync(search?: string): Promise<PurchaseInvoice[]> {
    const { sql, params } = this.buildPurchasesQuery(search);
    const rows = await this.db.queryAsync<PurchaseInvoice>(sql, params);
    return rows.map((row) => unscaleMoneyRow(row, PURCHASE_INVOICE_MONEY_FIELDS));
  }

  private buildPurchaseByIdQueries(id: string): { invoiceSql: string; invoiceParams: any[]; itemsSql: string; itemsParams: any[] } {
    AuthService.requireAuth();
    const scope = this.branchAccess.sqlScope('pi.branch_id', 'w.branch_id');
    const companyScope = this.branchAccess.companyScope('pi.company_id');
    return {
      invoiceSql: `
      SELECT pi.*, s.name as supplierName, s.phone as supplierPhone, w.name as warehouseName, u.full_name as createdByName
      FROM purchase_invoices pi
      JOIN suppliers s ON pi.supplier_id = s.id
      JOIN warehouses w ON pi.warehouse_id = w.id
      LEFT JOIN users u ON pi.created_by = u.id
      WHERE pi.id = ? AND ${scope.clause} AND ${companyScope.clause}
    `,
      invoiceParams: [id, ...scope.params, ...companyScope.params],
      itemsSql: `
      SELECT pii.*, pii.quantity_m2 AS quantityM2, pii.unit_cost AS unitCost,
             pii.landed_cost_share AS landedCostShare, pii.total_cost AS totalCost,
             pii.effective_unit_cost AS effectiveUnitCost, p.name AS productName,
             p.product_type AS productType, p.base_unit AS baseUnit, p.custom_unit AS customUnit
      FROM purchase_invoice_items pii
      LEFT JOIN products p ON p.id = pii.product_id
      WHERE pii.purchase_id = ?
    `,
      itemsParams: [id],
    };
  }

  private mapPurchaseById(invoiceRows: PurchaseInvoice[], itemsRows: PurchaseInvoiceItem[]): (PurchaseInvoice & { items: PurchaseInvoiceItem[] }) | null {
    if (invoiceRows.length === 0) return null;
    const inv = unscaleMoneyRow(invoiceRows[0], PURCHASE_INVOICE_MONEY_FIELDS);
    const items = itemsRows.map((row) => unscaleMoneyRow(row, PURCHASE_ITEM_MONEY_FIELDS));
    const raw = invoiceRows[0] as any;
    return {
      ...inv,
      purchaseOrderId: raw.purchase_order_id ?? raw.purchaseOrderId ?? null,
      items,
    };
  }

  /** Internal read used by mutations; public reads additionally require `purchases.view`. */
  private readPurchaseById(id: string): (PurchaseInvoice & { items: PurchaseInvoiceItem[] }) | null {
    const { invoiceSql, invoiceParams, itemsSql, itemsParams } = this.buildPurchaseByIdQueries(id);
    const rows = this.db.query<PurchaseInvoice>(invoiceSql, invoiceParams);
    const items = this.db.query<PurchaseInvoiceItem>(itemsSql, itemsParams);
    return this.mapPurchaseById(rows, items);
  }

  private async readPurchaseByIdAsync(id: string): Promise<(PurchaseInvoice & { items: PurchaseInvoiceItem[] }) | null> {
    const { invoiceSql, invoiceParams, itemsSql, itemsParams } = this.buildPurchaseByIdQueries(id);
    const [rows, items] = await Promise.all([
      this.db.queryAsync<PurchaseInvoice>(invoiceSql, invoiceParams),
      this.db.queryAsync<PurchaseInvoiceItem>(itemsSql, itemsParams),
    ]);
    return this.mapPurchaseById(rows, items);
  }

  private preparePurchaseItems(sqliteDb: any, purchaseId: string, items: CreatePurchaseDTO['items']): { subtotal: number; preparedItems: any[] } {
    let subtotal = 0;
    const preparedItems: any[] = [];

    for (const item of items) {
      const prod = sqliteDb.query(`SELECT name, grade, product_type, base_unit, meters_per_box, pieces_per_box, cost_price, track_serials FROM products WHERE id = ?`, [item.productId])[0] as any;
      if (!prod) throw new Error(`المنتج ${item.productId} غير موجود.`);

      const lineTotalCost = round2(item.quantityM2 * item.unitCost);
      subtotal = round2(subtotal + lineTotalCost);

      preparedItems.push({
        id: `pitem_${uuidv4().substring(0, 8)}`,
        purchaseId,
        productId: item.productId,
        productName: prod.name,
        grade: prod.grade,
        quantityM2: item.quantityM2,
        boxesCount: prod.productType === 'GENERAL'
          ? prod.baseUnit === 'BOX' ? item.quantityM2 : 0
          : item.boxesCount,
        productType: prod.productType,
        unitCost: item.unitCost,
        totalCost: lineTotalCost,
        metersPerBox: prod.metersPerBox || 1.44,
        piecesPerBox: prod.piecesPerBox || 4,
        orderedUnitCost: item.orderedUnitCost || item.unitCost,
        grnAcceptedQty: item.grnAcceptedQty || item.quantityM2,
        serialNumbers: item.serialNumbers || [],
        trackSerials: Number(prod.trackSerials) === 1,
        landedCostShare: 0,
        effectiveUnitCost: item.unitCost,
      });
    }

    return { subtotal, preparedItems };
  }

  private distributeLandedCosts(preparedItems: any[], dto: CreatePurchaseDTO) {
    const landedFreight = Number(dto.landedFreight ?? dto.shippingCost ?? 0);
    const landedLoading = Number(dto.landedLoading || 0);
    const landedCustoms = Number(dto.landedCustomsTaxes || 0);
    const landedInsurance = Number(dto.landedInsurance || 0);
    const landedOther = Number(dto.landedOther || 0);
    const totalLanded = round2(landedFreight + landedLoading + landedCustoms + landedInsurance + landedOther);
    const allocMethod = dto.landedAllocationMethod || 'VALUE';

    let denominator = 0;
    for (const item of preparedItems) {
      denominator += allocMethod === 'QUANTITY' ? item.quantityM2 : item.totalCost;
    }
    if (denominator <= 0) denominator = 1;

    let allocatedShareSum = 0;
    preparedItems.forEach((item, index) => {
      const value = allocMethod === 'QUANTITY' ? item.quantityM2 : item.totalCost;
      const share = index === preparedItems.length - 1
        ? round2(totalLanded - allocatedShareSum)
        : round2(totalLanded * (value / denominator));
      allocatedShareSum = round2(allocatedShareSum + share);
      item.landedCostShare = share;
      item.effectiveUnitCost = item.quantityM2 > 0 ? round2((item.totalCost + share) / item.quantityM2) : item.unitCost;
    });

    return { landedFreight, landedLoading, landedCustoms, landedInsurance, landedOther, totalLanded, allocMethod };
  }

  private calculateMatchingVariance(preparedItems: any[]) {
    let priceVarianceAmount = 0;
    let qtyVarianceAmount = 0;

    for (const item of preparedItems) {
      const priceDiff = round2(item.unitCost - item.orderedUnitCost);
      const qtyDiff = round2(item.quantityM2 - item.grnAcceptedQty);
      priceVarianceAmount = round2(priceVarianceAmount + priceDiff * item.quantityM2);
      qtyVarianceAmount = round2(qtyVarianceAmount + qtyDiff * item.unitCost);
    }

    let matchingStatus = 'MATCHED';
    if (Math.abs(priceVarianceAmount) > 0.01 && Math.abs(qtyVarianceAmount) > 0.01) {
      matchingStatus = 'BOTH_VARIANCE';
    } else if (Math.abs(priceVarianceAmount) > 0.01) {
      matchingStatus = 'PRICE_VARIANCE';
    } else if (Math.abs(qtyVarianceAmount) > 0.01) {
      matchingStatus = 'QTY_VARIANCE';
    }

    return { matchingStatus, priceVarianceAmount, qtyVarianceAmount };
  }

  private persistPurchaseItems(
    sqliteDb: any,
    dto: CreatePurchaseDTO,
    purchaseId: string,
    invoiceNumber: string,
    preparedItems: any[],
    performedBy: string,
    today: string,
    alreadyReceivedInGrn: boolean,
    method: string,
    trackInventory: boolean
  ) {
    for (const item of preparedItems) {
      sqliteDb.run(`
        INSERT INTO purchase_invoice_items (
          id, purchase_id, product_id, product_name, grade, quantity_m2, boxes_count,
          unit_cost, total_cost, meters_per_box, pieces_per_box,
          landed_cost_share, effective_unit_cost, ordered_unit_cost, grn_accepted_qty
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ROUND(?*100), ROUND(?*100), ?, ?, ROUND(?*100), ROUND(?*100), ROUND(?*100), ?)
      `, [
        item.id, item.purchaseId, item.productId, item.productName, item.grade,
        item.quantityM2, item.boxesCount, item.unitCost, item.totalCost,
        item.metersPerBox, item.piecesPerBox,
        item.landedCostShare, item.effectiveUnitCost, item.orderedUnitCost, item.grnAcceptedQty,
      ]);

      const stockRow = sqliteDb.query(`SELECT quantity_m2 FROM warehouse_stock WHERE product_id = ? AND warehouse_id = ?`, [item.productId, dto.warehouseId])[0] as any;
      if (!trackInventory) {
        // No stock ledger for this business: keep the last purchase cost on the
        // product as an expense reference, but never create stock or cost layers.
        sqliteDb.run(`UPDATE products SET cost_price = ROUND(?*100), updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [round2(item.effectiveUnitCost), item.productId]);
        continue;
      }
      if (!alreadyReceivedInGrn) {
        if (stockRow) {
          sqliteDb.run(`
            UPDATE warehouse_stock
            SET quantity_m2 = quantity_m2 + ?, last_updated = CURRENT_TIMESTAMP
            WHERE product_id = ? AND warehouse_id = ?
          `, [item.quantityM2, item.productId, dto.warehouseId]);
        } else {
          sqliteDb.run(`
            INSERT INTO warehouse_stock (id, warehouse_id, product_id, quantity_m2, reserved_m2)
            VALUES (?, ?, ?, ?, 0)
          `, [`stk_${uuidv4().substring(0, 8)}`, dto.warehouseId, item.productId, item.quantityM2]);
        }
        InventoryLocationStockService.receive(sqliteDb, {
          warehouseId: dto.warehouseId,
          productId: item.productId,
          quantity: item.quantityM2,
          actorId: performedBy,
          reason: `شراء توريد بموجب فاتورة ${invoiceNumber}`,
        });
      }

      const prevQty = stockRow ? Number(stockRow.quantityM2) : 0;
      const prevCost = Number(sqliteDb.query(`SELECT cost_price / 100.0 AS cost_price FROM products WHERE id = ?`, [item.productId])[0]?.costPrice || 0);
      const grnQuantityAlreadyInStock = alreadyReceivedInGrn ? Math.min(prevQty, item.grnAcceptedQty) : 0;
      const newCost = method === 'FIFO'
        ? round2(item.effectiveUnitCost)
        : computeWeightedAverageCost(
          prevQty - grnQuantityAlreadyInStock,
          prevCost,
          alreadyReceivedInGrn ? item.grnAcceptedQty : item.quantityM2,
          item.effectiveUnitCost
        );
      sqliteDb.run(`UPDATE products SET cost_price = ROUND(?*100), updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [newCost, item.productId]);

      if (!alreadyReceivedInGrn) {
        const inventoryTransactionId = `tx_${uuidv4().substring(0, 8)}`;
        sqliteDb.run(`
          INSERT INTO inventory_transactions (
            id, transaction_number, type, product_id, warehouse_id,
            quantity_m2, boxes_count, unit_cost, total_cost, reference_type,
            reference_id, notes, performed_by
          ) VALUES (?, ?, 'PURCHASE', ?, ?, ?, ?, ROUND(?*100), ROUND(?*100), 'PURCHASE', ?, ?, ?)
        `, [
          inventoryTransactionId, sqliteDb.nextNumber('TX-PUR'),
          item.productId, dto.warehouseId, item.quantityM2, item.boxesCount, item.effectiveUnitCost,
          round2(item.quantityM2 * item.effectiveUnitCost), purchaseId, `شراء توريد سيراميك بموجب فاتورة ${invoiceNumber}`, performedBy,
        ]);
        new BusinessRecordSyncService(sqliteDb).capture(sqliteDb, 'inventory_transaction', inventoryTransactionId, 'CREATE');
        InventoryCostingService.addLayer(sqliteDb, {
          productId: item.productId, warehouseId: dto.warehouseId,
          sourceTransactionId: inventoryTransactionId, sourceType: 'PURCHASE', sourceId: purchaseId,
          purchaseInvoiceId: purchaseId, supplierId: dto.supplierId,
          date: today, quantity: item.quantityM2, unitCost: item.effectiveUnitCost,
        });
      }

      // Serial/IMEI-tracked products: register each received unit inside the
      // same transaction so a duplicate or invalid serial rolls back the invoice.
      if (trackInventory && item.trackSerials && item.serialNumbers?.length) {
        ProductSerialService.registerSerialsInTransaction(sqliteDb, {
          productId: item.productId,
          warehouseId: dto.warehouseId,
          serialNumbers: item.serialNumbers,
          purchaseInvoiceId: purchaseId,
          notes: `فاتورة شراء ${invoiceNumber}`,
          actorId: performedBy,
        });
      }
    }
  }

  private linkGoodsReceiptCostLayers(
    db: DatabaseManager,
    grnId: string,
    purchaseId: string,
    dto: CreatePurchaseDTO,
    preparedItems: any[],
  ): void {
    const receipt = db.query<{ supplierId: string; warehouseId: string }>(`
      SELECT supplier_id AS supplierId, warehouse_id AS warehouseId
      FROM goods_receipt_notes WHERE id = ?
    `, [grnId])[0];
    if (!receipt || receipt.supplierId !== dto.supplierId || receipt.warehouseId !== dto.warehouseId) {
      throw new Error('إذن الاستلام لا يطابق المورد أو المخزن في فاتورة الشراء.');
    }
    const alreadyInvoiced = db.query<{ id: string }>(`
      SELECT id FROM purchase_invoices WHERE grn_id = ? AND id != ? LIMIT 1
    `, [grnId, purchaseId])[0];
    if (alreadyInvoiced) throw new Error('إذن الاستلام مرتبط مسبقاً بفاتورة شراء أخرى.');

    const expectedByProduct = new Map<string, { quantity: number; effectiveCost: number }>();
    for (const item of preparedItems) {
      const product = db.query<{ productType: string; baseUnit: string }>(
        `SELECT product_type AS productType, base_unit AS baseUnit FROM products WHERE id = ?`,
        [item.productId],
      )[0];
      if (!product || isServiceProduct(product)) continue;
      const acceptedQuantity = Number(item.grnAcceptedQty);
      const current = expectedByProduct.get(item.productId) || { quantity: 0, effectiveCost: 0 };
      current.quantity = round2(current.quantity + acceptedQuantity);
      current.effectiveCost = round2(current.effectiveCost + acceptedQuantity * Number(item.effectiveUnitCost));
      expectedByProduct.set(item.productId, current);
    }

    for (const [productId, expected] of expectedByProduct) {
      const layers = db.query<{
        id: string;
        quantityReceived: number;
        unitCost: number;
        originalUnitCost: number | null;
      }>(`
        SELECT id, quantity_received AS quantityReceived, unit_cost / 100.0 AS unitCost,
               original_unit_cost / 100.0 AS originalUnitCost
        FROM inventory_cost_layers
        WHERE goods_receipt_id = ? AND product_id = ? AND warehouse_id = ?
          AND purchase_invoice_id IS NULL
        ORDER BY received_at, created_at, rowid
      `, [grnId, productId, dto.warehouseId]);
      const layerQuantity = round2(layers.reduce((sum, layer) => sum + Number(layer.quantityReceived), 0));
      if (!layers.length || Math.abs(layerQuantity - expected.quantity) > 0.009) {
        throw new Error(`طبقات التكلفة في إذن الاستلام غير مطابقة لكمية الصنف ${productId} في الفاتورة.`);
      }

      // The purchase invoice is the authoritative landed-cost document: the
      // receipt layer must end up carrying the invoice unit cost (purchase
      // price + allocated freight/loading/customs/insurance/other), otherwise
      // FIFO issues keep using the pre-landed receipt cost.
      const targetTotal = round2(expected.effectiveCost);
      let distributed = 0;
      const layerUpdates = layers.map((layer, index) => {
        const quantity = Number(layer.quantityReceived);
        const isLast = index === layers.length - 1;
        const value = isLast ? round2(targetTotal - distributed) : round2(targetTotal * (quantity / layerQuantity));
        distributed = round2(distributed + value);
        const newUnitCost = quantity > 0 ? round2(value / quantity) : Number(layer.unitCost);
        const originalUnitCost = layer.originalUnitCost ?? Number(layer.unitCost);
        const landedShare = round2((newUnitCost - originalUnitCost) * quantity);
        return { id: layer.id, newUnitCost, originalUnitCost, landedShare };
      });

      for (const layer of layerUpdates) {
        db.run(`
          UPDATE inventory_cost_layers
          SET source_type = 'PURCHASE', source_id = ?, purchase_invoice_id = ?,
              original_unit_cost = COALESCE(original_unit_cost, ROUND(?*100)),
              unit_cost = ROUND(?*100), landed_cost_share = ROUND(?*100), cost_updated_at = CURRENT_TIMESTAMP
          WHERE id = ?
        `, [
          purchaseId, purchaseId, layer.originalUnitCost,
          layer.newUnitCost, layer.landedShare, layer.id,
        ]);
      }
    }
  }

  public async createPurchase(dto: CreatePurchaseDTO): Promise<PurchaseInvoice> {
    if (!dto.items || dto.items.length === 0) {
      throw new Error('لا يمكن إنشاء فاتورة توريد بدون أصناف.');
    }
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'ui.purchases.invoices.create');
    ModuleRegistryService.assertModuleEnabled('purchasing');
    const branchId = this.branchAccess.requireWarehouseAccess(dto.warehouseId, actor);
    const warehouseCompany = (await this.db.queryAsync<{ companyId: string | null }>(
      `SELECT b.company_id AS companyId FROM branches b JOIN warehouses w ON w.branch_id = b.id WHERE w.id = ?`,
      [dto.warehouseId]
    ))[0];
    if (!warehouseCompany) throw new Error('المخزن المحدد غير موجود.');
    const companyId = warehouseCompany.companyId;
    const branchRegisterId = this.branchAccess.getDefaultRegisterId(branchId, actor);

    if (!dto.isNoNumberSupplier && dto.supplierInvoiceNumber && dto.supplierInvoiceNumber.trim()) {
      const existing = (await this.db.queryAsync<any>(
        `SELECT invoice_number, date FROM purchase_invoices WHERE supplier_id = ? AND supplier_invoice_number = ? AND is_no_number_supplier = 0`,
        [dto.supplierId, dto.supplierInvoiceNumber.trim()]
      ))[0];
      if (existing) {
        throw new Error(`رقم فاتورة المورد (${dto.supplierInvoiceNumber}) مكرر ومسجل بالفعل بالفاتورة ${existing.invoice_number} بتاريخ ${existing.date}.`);
      }
    }

    const purchaseId = `pur_${uuidv4().substring(0, 8)}`;
    const today = localDateString();
    const performedBy = actor.id;
    const supplierTerms = (await this.db.queryAsync<{ paymentTermsDays: number; isActive: number }>(
      'SELECT payment_terms_days AS paymentTermsDays, is_active AS isActive FROM suppliers WHERE id = ?',
      [dto.supplierId]
    ))[0];
    if (!supplierTerms) throw new Error('المورد المحدد غير موجود.');
    if (Number(supplierTerms.isActive) !== 1) throw new Error('المورد المحدد معطل ولا يمكن إنشاء فاتورة توريد له.');
    const paymentTermsDays = Number(supplierTerms.paymentTermsDays);
    if (!Number.isInteger(paymentTermsDays) || paymentTermsDays < 0) {
      throw new Error('مدة السداد المسجلة للمورد غير صالحة.');
    }
    const dueDate = new Date(`${today}T00:00:00`);
    dueDate.setDate(dueDate.getDate() + paymentTermsDays);
    const dueDateString = localDateString(dueDate);

    const invoice = await this.db.executeDurableTransaction(async (sqliteDb) => {
      const trackInventory = ModuleRegistryService.isInventoryTracked();
      const invoiceNumber = sqliteDb.nextNumber('PUR');
      const { subtotal, preparedItems } = this.preparePurchaseItems(sqliteDb, purchaseId, dto.items);
      const discountAmount = round2(dto.discountAmount || 0);
      const taxAmount = round2(dto.taxAmount || 0);
      const { landedFreight, landedLoading, landedCustoms, landedInsurance, landedOther, totalLanded, allocMethod } = this.distributeLandedCosts(preparedItems, dto);
      const { matchingStatus, priceVarianceAmount, qtyVarianceAmount } = this.calculateMatchingVariance(preparedItems);
      const shippingCost = round2(landedFreight);
      const totalAmount = round2(subtotal - discountAmount + taxAmount + totalLanded);
      const remainingAmount = round2(Math.max(0, totalAmount - dto.paidAmount));
      const paymentStatus: PaymentStatus = remainingAmount <= 0 ? 'PAID' : (dto.paidAmount > 0 ? 'PARTIAL' : 'UNPAID');

      // بُعدا المبلغ والنطاق على إجمالي فاتورة الشراء الفعلي.
      PermissionService.require(actor, 'ui.purchases.invoices.create', undefined, {
        branchId,
        warehouseId: dto.warehouseId,
        amount: totalAmount,
        operation: 'ui.purchases.invoices.create',
      });

      sqliteDb.run(`
        INSERT INTO purchase_invoices (
          id, invoice_number, supplier_invoice_number, date, due_date, supplier_id, warehouse_id, branch_id, company_id,
          subtotal, discount_amount, tax_amount, shipping_cost, total_amount,
          paid_amount, remaining_amount, payment_type, payment_status, notes, created_by,
          grn_id, purchase_order_id, landed_freight, landed_loading, landed_customs_taxes,
          landed_insurance, landed_other, landed_allocation_method, is_no_number_supplier,
          matching_status, price_variance_amount, qty_variance_amount
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ROUND(?*100), ROUND(?*100), ROUND(?*100), ROUND(?*100), ROUND(?*100), ROUND(?*100), ROUND(?*100), ?, ?, ?, ?, ?, ?, ROUND(?*100), ROUND(?*100), ROUND(?*100), ROUND(?*100), ROUND(?*100), ?, ?, ?, ROUND(?*100), ROUND(?*100))
      `, [
        purchaseId, invoiceNumber, dto.supplierInvoiceNumber || null, today, dueDateString, dto.supplierId, dto.warehouseId, branchId, companyId,
        subtotal, discountAmount, taxAmount, shippingCost, totalAmount,
        dto.paidAmount, remainingAmount, dto.paymentType, paymentStatus, dto.notes || null, performedBy,
        dto.grnId || null, dto.purchaseOrderId || null, landedFreight, landedLoading, landedCustoms,
        landedInsurance, landedOther, allocMethod, dto.isNoNumberSupplier ? 1 : 0,
        matchingStatus, priceVarianceAmount, qtyVarianceAmount,
      ]);

      const method = this.costingMethod();
      const alreadyReceivedInGrn = Boolean(dto.grnId);
      this.persistPurchaseItems(sqliteDb, dto, purchaseId, invoiceNumber, preparedItems, performedBy, today, alreadyReceivedInGrn, method, trackInventory);
      if (trackInventory && dto.grnId) {
        this.linkGoodsReceiptCostLayers(sqliteDb, dto.grnId, purchaseId, dto, preparedItems);
      }

      sqliteDb.run(`
        UPDATE suppliers SET
          total_purchases = total_purchases + ROUND(?*100),
          current_balance = current_balance + ROUND(?*100),
          updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `, [totalAmount, remainingAmount, dto.supplierId]);

      if (dto.paidAmount > 0 && dto.paymentType === 'CASH') {
        sqliteDb.run(`
          UPDATE cash_registers SET current_balance = current_balance - ROUND(?*100) WHERE id = ?
        `, [dto.paidAmount, branchRegisterId]);
      }

      if (dto.paidAmount > 0 && dto.paymentType !== 'CREDIT') {
        const paymentId = `spay_${uuidv4().substring(0, 8)}`;
        const receiptNumber = sqliteDb.nextNumber('PAY');
        sqliteDb.run(`
          INSERT INTO supplier_payments (id, receipt_number, supplier_id, amount, payment_type, date, register_id, branch_id, notes, performed_by)
          VALUES (?, ?, ?, ROUND(?*100), ?, ?, ?, ?, ?, ?)
        `, [
          paymentId,
          receiptNumber,
          dto.supplierId,
          dto.paidAmount,
          dto.paymentType,
          today,
          branchRegisterId,
          branchId,
          `دفعة مع فاتورة توريد ${invoiceNumber}`,
          performedBy,
        ]);
        sqliteDb.run(`INSERT INTO supplier_payment_allocations (id,payment_id,purchase_invoice_id,amount) VALUES (?,?,?,ROUND(?*100))`,
          [`spa_${uuidv4().substring(0, 8)}`, paymentId, purchaseId, dto.paidAmount]);
        postLedgerEntry(sqliteDb.getDatabase(), {
          date: today,
          description: `Supplier payment ${receiptNumber}`,
          referenceType: 'SUPPLIER_PAYMENT',
          referenceId: paymentId,
          createdBy: performedBy,
          lines: [
            { accountCode: '2101', debit: dto.paidAmount, credit: 0 },
            { accountCode: paymentAccountCode(dto.paymentType), debit: 0, credit: dto.paidAmount },
          ],
        });
        new BusinessRecordSyncService(sqliteDb).capture(sqliteDb, 'supplier_payment', paymentId, 'CREATE');
      }

      const inventoryCost = trackInventory
        ? round2(preparedItems.reduce((sum, item) => sum + Number(item.totalCost), 0))
        : 0;
      const purchaseAdjustment = round2(totalAmount - inventoryCost - taxAmount);
      postLedgerEntry(sqliteDb.getDatabase(), {
        date: today,
        description: `Purchase ${invoiceNumber}`,
        referenceType: 'PURCHASE_INVOICE',
        referenceId: purchaseId,
        createdBy: performedBy,
        lines: [
          ...(inventoryCost > 0 ? [{ accountCode: '1104', debit: inventoryCost, credit: 0 }] : []),
          ...(taxAmount > 0 ? [{ accountCode: '1201', debit: taxAmount, credit: 0 }] : []),
          ...(purchaseAdjustment > 0.009
            ? [{ accountCode: '5201', debit: purchaseAdjustment, credit: 0 }]
            : purchaseAdjustment < -0.009
              ? [{ accountCode: '5201', debit: 0, credit: -purchaseAdjustment }]
              : []),
          { accountCode: '2101', debit: 0, credit: totalAmount },
        ],
      });

      sqliteDb.run(`
        INSERT INTO audit_logs (id, user_id, user_name, action, module, record_id, new_values)
        VALUES (?, ?, ?, 'إدخال فاتورة مشتريات وتوريد', 'PURCHASES', ?, ?)
      `, [`aud_${uuidv4().substring(0, 8)}`, performedBy, actor.fullName, purchaseId, JSON.stringify({ invoiceNumber, totalAmount })]);

      if (trackInventory) {
        for (const item of dto.items) {
          new CustomerSupplyService().allocateReceivedQuantity(dto.warehouseId, item.productId, item.quantityM2, sqliteDb);
        }
      }

      new BusinessRecordSyncService(sqliteDb).capture(sqliteDb, 'purchase_invoice', purchaseId, 'CREATE');

      return {
        id: purchaseId,
        invoiceNumber,
        supplierInvoiceNumber: dto.supplierInvoiceNumber,
        date: today,
        supplierId: dto.supplierId,
        warehouseId: dto.warehouseId,
        subtotal,
        discountAmount,
        taxAmount,
        shippingCost,
        totalAmount,
        paidAmount: dto.paidAmount,
        remainingAmount,
        paymentType: dto.paymentType,
        paymentStatus,
        notes: dto.notes,
        createdBy: performedBy,
        createdAt: new Date().toISOString(),
        items: preparedItems,
      };
    });

    return invoice;
  }

  public async recordPayment(
    purchaseId: string,
    amount: number,
    paymentType: PaymentType = 'CASH',
    registerId = 'cr_main',
    notes = '',
    idempotencyKey?: string
  ): Promise<{ id: string; receiptNumber: string; amount: number }> {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'ui.suppliers.supplier_detail.payment');
    ModuleRegistryService.assertModuleEnabled('purchasing');
    const invoice = await this.readPurchaseByIdAsync(purchaseId);
    if (!invoice) throw new Error('فاتورة الشراء غير موجودة.');
    if (invoice.remainingAmount <= 0) throw new Error('الفاتورة مسددة بالكامل بالفعل.');
    const invoiceBranchId = invoice.branchId || this.branchAccess.requireWarehouseAccess(invoice.warehouseId, actor);
    const branchId = this.branchAccess.requireRegisterAccess(registerId, actor, invoiceBranchId);

    const value = round2(Math.min(Math.max(0, amount || 0), invoice.remainingAmount));
    if (value <= 0) throw new Error('أدخل مبلغًا صحيحًا أكبر من صفر.');

    const today = localDateString();
    const paymentId = `spay_${uuidv4().substring(0, 8)}`;

    return this.db.executeDurableTransaction(async (db) => {
      if (idempotencyKey) {
        const prior = db.query<any>(
          `SELECT * FROM supplier_payments WHERE idempotency_key = ?`,
          [idempotencyKey]
        ).map((row) => unscaleMoneyRow(row, ['amount']))[0];
        if (prior) {
          const alloc = db.query<{ purchaseInvoiceId: string }>(
            `SELECT purchase_invoice_id AS purchaseInvoiceId FROM supplier_payment_allocations WHERE payment_id = ?`,
            [prior.id]
          )[0];
          if (!alloc || alloc.purchaseInvoiceId !== purchaseId || round2(Number(prior.amount)) !== value) {
            throw new Error('The idempotency key was already used for a different payment.');
          }
          return { id: prior.id, receiptNumber: prior.receiptNumber, amount: prior.amount };
        }
      }
      // بُعدا المبلغ والنطاق داخل المعاملة — استهلاك اعتماد المبلغ ذرّي
      // مع قيد سند الصرف.
      PermissionService.require(actor, 'ui.suppliers.supplier_detail.payment', undefined, {
        branchId,
        amount: value,
        operation: 'ui.suppliers.supplier_detail.payment',
      });
      const receiptNumber = db.nextNumber('PAY');
      const newPaid = round2(invoice.paidAmount + value);
      const newRemaining = round2(Math.max(0, invoice.remainingAmount - value));
      const status = newRemaining <= 0 ? 'PAID' : newPaid > 0 ? 'PARTIAL' : 'UNPAID';

      db.run(
        `INSERT INTO supplier_payments (id, receipt_number, supplier_id, amount, payment_type, date, register_id, branch_id, notes, performed_by, idempotency_key)
         VALUES (?, ?, ?, ROUND(?*100), ?, ?, ?, ?, ?, ?, ?)`,
        [paymentId, receiptNumber, invoice.supplierId, value, paymentType, today, registerId, branchId, notes || `سداد دفعة على فاتورة توريد ${invoice.invoiceNumber}`, actor.id, idempotencyKey || null]
      );
      db.run(`INSERT INTO supplier_payment_allocations (id,payment_id,purchase_invoice_id,amount) VALUES (?,?,?,ROUND(?*100))`,
        [`spa_${uuidv4().substring(0, 8)}`, paymentId, purchaseId, value]);
      db.run(
        `UPDATE purchase_invoices SET paid_amount = ROUND(?*100), remaining_amount = ROUND(?*100), payment_status = ? WHERE id = ?`,
        [newPaid, newRemaining, status, purchaseId]
      );
      db.run(
        `UPDATE suppliers SET current_balance = current_balance - ROUND(?*100), updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
        [value, invoice.supplierId]
      );
      if (paymentType === 'CASH') {
        db.run(`UPDATE cash_registers SET current_balance = current_balance - ROUND(?*100) WHERE id = ?`, [value, registerId]);
      }
      postLedgerEntry(db.getDatabase(), {
        date: today,
        description: `Supplier payment ${receiptNumber}`,
        referenceType: 'SUPPLIER_PAYMENT',
        referenceId: paymentId,
        createdBy: actor.id,
        lines: [
          { accountCode: '2101', debit: value, credit: 0 },
          { accountCode: paymentAccountCode(paymentType), debit: 0, credit: value },
        ],
      });
      const businessRecords = new BusinessRecordSyncService(db);
      businessRecords.capture(db, 'supplier_payment', paymentId, 'CREATE');
      businessRecords.capture(db, 'purchase_invoice', purchaseId, 'UPDATE');
      db.run(
        `INSERT INTO audit_logs (id, user_id, user_name, action, module, record_id, new_values)
         VALUES (?, ?, ?, 'سداد دفعة لمورد', 'PURCHASES', ?, ?)`,
        [`aud_${uuidv4().substring(0, 8)}`, actor.id, actor.fullName, purchaseId, JSON.stringify({
          receiptNumber, invoiceNumber: invoice.invoiceNumber, amount: value, paymentType,
        })]
      );

      return { id: paymentId, receiptNumber, amount: value };
    });
  }

  public async deletePurchase(purchaseId: string, reason: string): Promise<void> {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'ui.purchases.invoices.delete');
    ModuleRegistryService.assertModuleEnabled('purchasing');
    const invoice = await this.readPurchaseByIdAsync(purchaseId);
    if (!invoice) throw new Error('فاتورة الشراء غير موجودة.');
    const invoiceBranchId = invoice.branchId || this.branchAccess.requireWarehouseAccess(invoice.warehouseId, actor);
    if (!reason || !reason.trim()) throw new Error('سبب الحذف مطلوب.');

    await this.ensurePurchaseHasNoReturns(purchaseId);

    await this.db.executeDurableTransaction(async (db) => {
      const trackInventory = ModuleRegistryService.isInventoryTracked();
      if (trackInventory) {
        this.validatePurchaseInventoryDeletion(db, purchaseId, invoice);
        this.reversePurchaseInventory(db, purchaseId, invoice, reason, actor.id);
      }
      db.run(
        `UPDATE suppliers SET
           current_balance = current_balance - ROUND(?*100),
           total_purchases = total_purchases - ROUND(?*100),
           updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [invoice.remainingAmount, invoice.totalAmount, invoice.supplierId]
      );

      this.reversePurchasePayments(db, invoice, invoiceBranchId, actor);
      this.postPurchaseVoidLedger(db, purchaseId, invoice, actor.id, trackInventory);
      db.run('DELETE FROM purchase_invoice_items WHERE purchase_id = ?', [purchaseId]);
      db.run('DELETE FROM purchase_invoices WHERE id = ?', [purchaseId]);
      new BusinessRecordSyncService(db).capture(db, 'purchase_invoice', purchaseId, 'DELETE');
      this.logPurchaseDeletion(db, purchaseId, invoice, reason, actor.id, actor.fullName);
    });
  }

  private async ensurePurchaseHasNoReturns(purchaseId: string): Promise<void> {
    const returnsCount = (await this.db.queryAsync<{ count: number }>(
      'SELECT COUNT(*) AS count FROM purchase_returns WHERE original_purchase_id = ?',
      [purchaseId]
    ))[0]?.count ?? 0;
    if (returnsCount > 0) throw new Error('لا يمكن حذف فاتورة لها مرتجعات مسجلة. احذف المرتجعات أولًا.');
  }

  private validatePurchaseInventoryDeletion(
    db: DatabaseManager,
    purchaseId: string,
    invoice: PurchaseInvoice & { items: PurchaseInvoiceItem[] }
  ): void {
    if (InventoryCostingService.costingMethod(db) === 'FIFO') {
      const hasCostLayer = db.query<{ id: string }>(
        `SELECT id FROM inventory_cost_layers WHERE source_type='PURCHASE' AND source_id=? LIMIT 1`,
        [purchaseId]
      ).length > 0;
      if (!hasCostLayer) {
        throw new Error('This legacy purchase has no traceable FIFO lot. Do not delete it while FIFO is active; reconcile the stock through a documented inventory adjustment.');
      }
      InventoryCostingService.removeUnusedSource(db, 'PURCHASE', purchaseId);
      return;
    }

    invoice.items.forEach((item) => this.ensurePurchaseItemStockIsAvailable(db, item, invoice.warehouseId));
  }

  private ensurePurchaseItemStockIsAvailable(
    db: DatabaseManager,
    item: PurchaseInvoiceItem,
    warehouseId: string
  ): void {
    const stockRow = db.query<{ quantityM2: number }>(
      `SELECT quantity_m2 AS quantityM2 FROM warehouse_stock WHERE product_id = ? AND warehouse_id = ?`,
      [item.productId, warehouseId]
    )[0];
    const currentQuantity = stockRow ? Number(stockRow.quantityM2) : 0;
    if (currentQuantity >= item.quantityM2) return;

    const product = db.query<{ productType: string; baseUnit: string; customUnit?: string }>(
      `SELECT product_type, base_unit, custom_unit FROM products WHERE id = ?`,
      [item.productId]
    )[0];
    const unit = product?.productType === 'GENERAL'
      ? product.customUnit || ({ M2: 'م²', LINEAR_METER: 'متر طولي', BOX: 'كرتونة', PIECE: 'قطعة', KG: 'كجم', TON: 'طن', SET: 'طقم' } as Record<string, string>)[product.baseUnit] || 'وحدة'
      : 'م²';
    throw new Error(`لا يمكن حذف فاتورة التوريد. الرصيد الحالي للصنف (${currentQuantity} ${unit}) أقل من كمية الفاتورة (${item.quantityM2} ${unit}). تم استخدام جزء من الكمية في مبيعات. استخدم مرتجع بدلاً من الحذف.`);
  }

  private reversePurchaseInventory(
    db: DatabaseManager,
    purchaseId: string,
    invoice: PurchaseInvoice & { items: PurchaseInvoiceItem[] },
    reason: string,
    actorId: string
  ): void {
    for (const item of invoice.items) {
      db.run(
        `UPDATE warehouse_stock
         SET quantity_m2 = quantity_m2 - ?, last_updated = CURRENT_TIMESTAMP
         WHERE product_id = ? AND warehouse_id = ?`,
        [item.quantityM2, item.productId, invoice.warehouseId]
      );
      InventoryLocationStockService.release(db, {
        warehouseId: invoice.warehouseId,
        productId: item.productId,
        quantity: item.quantityM2,
        actorId,
        reason: `حذف فاتورة توريد ${invoice.invoiceNumber}`,
      });
      const voidTransactionId = `tx_${uuidv4().substring(0, 8)}`;
      db.run(
        `INSERT INTO inventory_transactions (
           id, transaction_number, type, product_id, warehouse_id,
           quantity_m2, boxes_count, unit_cost, total_cost, reference_type,
           reference_id, notes, performed_by
         ) VALUES (?, ?, 'VOID', ?, ?, ?, ?, ROUND(?*100), ROUND(?*100), 'PURCHASE_DELETE', ?, ?, ?)`,
        [
          voidTransactionId, db.nextNumber('TX-VOID'),
          item.productId, invoice.warehouseId, -item.quantityM2, item.boxesCount,
          item.unitCost, round2(-item.quantityM2 * item.unitCost), purchaseId,
          `حذف فاتورة توريد ${invoice.invoiceNumber}: ${reason.trim()}`, actorId,
        ]
      );
      new BusinessRecordSyncService(db).capture(db, 'inventory_transaction', voidTransactionId, 'CREATE');
    }
  }

  private reversePurchasePayments(
    db: DatabaseManager,
    invoice: PurchaseInvoice,
    invoiceBranchId: string,
    actor: ReturnType<typeof AuthService.requireAuth>
  ): void {
    const relatedPayments = db.query<any>(
      `SELECT id, amount / 100.0 AS amount, payment_type, register_id FROM supplier_payments
       WHERE supplier_id = ? AND branch_id = ? AND notes LIKE ?`,
      [invoice.supplierId, invoiceBranchId, `%${invoice.invoiceNumber}%`]
    );
    for (const payment of relatedPayments) {
      postLedgerEntry(db.getDatabase(), {
        date: localDateString(),
        description: `Reverse supplier payment ${payment.id}`,
        referenceType: 'SUPPLIER_PAYMENT_VOID',
        referenceId: payment.id,
        createdBy: actor.id,
        lines: [
          { accountCode: paymentAccountCode(payment.payment_type), debit: Number(payment.amount), credit: 0 },
          { accountCode: '2101', debit: 0, credit: Number(payment.amount) },
        ],
      });
      if (payment.payment_type === 'CASH' && payment.register_id) {
        db.run('UPDATE cash_registers SET current_balance = current_balance + ROUND(?*100) WHERE id = ?', [payment.amount, payment.register_id]);
      }
      db.run('DELETE FROM supplier_payments WHERE id = ?', [payment.id]);
      new BusinessRecordSyncService(db).capture(db, 'supplier_payment', payment.id, 'DELETE');
    }
    if (relatedPayments.length === 0 && invoice.paidAmount > 0 && invoice.paymentType === 'CASH') {
      const registerId = this.branchAccess.getDefaultRegisterId(invoiceBranchId, actor);
      db.run(`UPDATE cash_registers SET current_balance = current_balance + ROUND(?*100) WHERE id = ?`, [invoice.paidAmount, registerId]);
    }
  }

  private postPurchaseVoidLedger(
    db: DatabaseManager,
    purchaseId: string,
    invoice: PurchaseInvoice & { items: PurchaseInvoiceItem[] },
    actorId: string,
    trackInventory: boolean
  ): void {
    const inventoryCost = trackInventory
      ? round2(invoice.items.reduce((sum, item) => sum + Number(item.totalCost), 0))
      : 0;
    const purchaseAdjustment = round2(invoice.totalAmount - inventoryCost - invoice.taxAmount);
    postLedgerEntry(db.getDatabase(), {
      date: localDateString(),
      description: `Void purchase ${invoice.invoiceNumber}`,
      referenceType: 'PURCHASE_VOID',
      referenceId: purchaseId,
      createdBy: actorId,
      lines: [
        { accountCode: '2101', debit: invoice.totalAmount, credit: 0 },
        ...(inventoryCost > 0 ? [{ accountCode: '1104', debit: 0, credit: inventoryCost }] : []),
        ...(invoice.taxAmount > 0 ? [{ accountCode: '1201', debit: 0, credit: invoice.taxAmount }] : []),
        ...(purchaseAdjustment > 0.009
          ? [{ accountCode: '5201', debit: 0, credit: purchaseAdjustment }]
          : purchaseAdjustment < -0.009
            ? [{ accountCode: '5201', debit: -purchaseAdjustment, credit: 0 }]
            : []),
      ],
    });
  }

  public getPurchaseAuditTrail(id: string): Array<{ id: string; action: string; userName: string | null; details: string | null; createdAt: string }> {
    this.requirePurchasesView();
    return this.db.query<any>(
      `SELECT id, action, user_name AS userName, new_values AS details, created_at AS createdAt
       FROM audit_logs WHERE module = 'PURCHASES' AND record_id = ?
       ORDER BY created_at ASC, rowid ASC`,
      [id]
    ).map((r) => ({
      id: r.id,
      action: r.action,
      userName: r.userName ?? null,
      details: r.details ?? null,
      createdAt: r.createdAt,
    }));
  }

  public getPurchasePayments(id: string): Array<{ id: string; receiptNumber: string; date: string; paymentType: string; amount: number; notes: string | null; performedByName: string | null }> {
    this.requirePurchasesView();
    return this.db.query<any>(
      `SELECT sp.id, sp.receipt_number AS receiptNumber, sp.date, sp.payment_type AS paymentType,
              spa.amount, sp.notes, u.full_name AS performedByName
       FROM supplier_payment_allocations spa
       JOIN supplier_payments sp ON sp.id = spa.payment_id
       LEFT JOIN users u ON u.id = sp.performed_by
       WHERE spa.purchase_invoice_id = ?
       ORDER BY sp.date DESC, sp.created_at DESC`,
      [id]
    ).map((r) => ({
      ...unscaleMoneyRow(r, ['amount']),
    }));
  }

  public getPurchaseRelatedDocuments(id: string): Array<{ kind: 'order' | 'return'; id: string; label: string; status?: string | null }> {
    this.requirePurchasesView();
    const docs: Array<{ kind: 'order' | 'return'; id: string; label: string; status?: string | null }> = [];
    const invoice = this.db.query<any>(
      `SELECT pi.purchase_order_id AS orderId, po.order_number AS orderNumber
       FROM purchase_invoices pi
       LEFT JOIN purchase_orders po ON po.id = pi.purchase_order_id
       WHERE pi.id = ?`,
      [id]
    )[0];
    if (invoice?.orderId) {
      docs.push({ kind: 'order', id: invoice.orderId, label: `أمر الشراء ${invoice.orderNumber || ''}`, status: null });
    }
    const returns = this.db.query<any>(
      `SELECT id, return_number AS returnNumber, date, total_amount AS totalAmount
       FROM purchase_returns WHERE original_purchase_id = ?
       ORDER BY date DESC`,
      [id]
    );
    for (const ret of returns) {
      docs.push({ kind: 'return', id: ret.id, label: `مرتجع شراء ${ret.returnNumber || ''}`, status: null });
    }
    return docs;
  }

  private logPurchaseDeletion(
    db: DatabaseManager,
    purchaseId: string,
    invoice: PurchaseInvoice,
    reason: string,
    actorId: string,
    actorName: string
  ): void {
    db.run(
      `INSERT INTO audit_logs (id, user_id, user_name, action, module, record_id, old_values, new_values)
       VALUES (?, ?, ?, 'حذف فاتورة توريد', 'PURCHASES', ?, ?, ?)`,
      [
        `aud_${uuidv4().substring(0, 8)}`, actorId, actorName, purchaseId,
        JSON.stringify({ invoiceNumber: invoice.invoiceNumber, total: invoice.totalAmount, paid: invoice.paidAmount }),
        JSON.stringify({ reason: reason.trim() }),
      ]
    );
  }
}
